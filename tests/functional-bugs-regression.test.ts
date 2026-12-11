import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assertUnlinkedEventEdit, createEvent, migrateData } from '../src/lib/domain.js';
import { accountRunningBalances, accountRunningBalancesForDates } from '../src/lib/accountRunningBalances.js';
import { buildLinkedTransferFee, replaceLinkedTransferWithFee } from '../src/lib/linkedFees.js';
import { entryDraftError } from '../src/lib/inputSemantics.js';
import { restoreLegacyVisibility, withLegacyOverride, withLegacyTombstone } from '../src/lib/legacyTransactions.js';
import { loanPaymentEvents } from '../src/lib/loans.js';
import { scheduledToEvent } from '../src/lib/scheduled.js';
import {
  applyTaxonomyOperation,
  taxonomyCategoryId,
  taxonomyIdentityUsageCount,
  taxonomySubcategoryId,
} from '../src/lib/taxonomyManagement.js';
import {
  retiredCategoryIdentities,
  retiredSubcategoryIdentities,
} from '../src/lib/categoryIdentity.js';
import type { FinanceData, LegacyTransaction, Loan, ScheduledTransaction } from '../src/types.js';

const norm = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

function baseFixture(): FinanceData {
  return migrateData({
    app: 'MyFinHub',
    schemaVersion: 3,
    updatedAt: '2026-08-17T00:00:00Z',
    seed: {
      accounts: [
        { id: 'payroll', name: 'Μισθοδοσίας', kind: 'bank', bankAccountCategory: 'payroll', showInQuickChoices: true },
        { id: 'savings', name: 'Αποταμιευτικός', kind: 'savings', bankAccountCategory: 'savings', showInQuickChoices: false },
        { id: 'cash', name: 'Μετρητά', kind: 'cash', cashRole: 'daily', showInQuickChoices: true },
      ],
      months: [],
      transactions: [
        { id: 'leg-1', date: '2026-08-05', type: 'expense', amount: 18.5, note: 'Supermarket', category: 'Τρόφιμα', accountId: 'payroll', source: 'seed' },
      ],
      snapshots: [{ date: '2026-08-01', balances: { payroll: 1000, savings: 3000, cash: 100 } }],
      recurring: [],
      subscriptions: [],
      loans: [],
      lending: [],
      stats: {},
    },
    state: {
      customTransactions: [],
      overrides: {},
      deleted: [],
      recurringCustom: [],
      recurringOverrides: {},
      loanExtra: {},
      loanOverrides: {},
      customLoans: [],
      lendingCustom: [],
      settings: {
        excludedFromAvailable: [],
        accountNames: {},
        customAccounts: [
          { id: 'custom-bank', name: 'Νέα Τράπεζα', kind: 'bank', showInQuickChoices: false },
        ],
        accountOverrides: {},
        expenseCategories: ['Τρόφιμα', 'Μετακίνηση', 'Άλλο'],
        expenseCategoryTree: [
          { name: 'Τρόφιμα', subcategories: ['Σούπερ μάρκετ'] },
          { name: 'Μετακίνηση', subcategories: [] },
          { name: 'Άλλο', subcategories: [] },
        ],
        incomeCategories: ['Μισθός'],
        customPresets: [],
        pinnedPresets: [],
        defaultExpenseAccount: 'payroll',
        defaultIncomeAccount: 'payroll',
        defaultLoanAccount: 'payroll',
      },
      events: [],
      reviewDecisions: {},
    },
  } as FinanceData);
}

describe('Batch 2 confirmed functional bugs regressions', () => {
  it('Bug 1: validates lending_writeoff person requirement, strips accounts on createEvent, and keeps all non-credit accounts in reconciliation', () => {
    expect(entryDraftError('lending_writeoff', { amount: '25', person: '', actualBalance: '', parts: [] })).toContain('πρόσωπο');
    expect(entryDraftError('lending_writeoff', { amount: '25', person: 'Γιάννης', actualBalance: '', parts: [] })).toBeNull();
    const writeoff = createEvent({ kind: 'lending_writeoff', date: '2026-08-17', amount: 25, note: 'Διαγραφή', person: 'Γιάννης' });
    expect(writeoff.receivableDelta).toBe(-25);
    expect(writeoff.legs).toEqual([]);
    expect(writeoff.accountId).toBeUndefined();
    expect(writeoff.fromAccountId).toBeUndefined();
    expect(writeoff.toAccountId).toBeUndefined();
    expect(()=>createEvent({kind:'lending_writeoff',date:'2026-08-17',amount:25,note:'',person:'Γιάννης',accountId:'payroll'})).toThrow();

    const quickAdd = norm('src/components/QuickAdd.tsx');
    expect(quickAdd).toContain("const lendingLike=['lending','repayment','lending_writeoff'].includes(kind);");
    expect(quickAdd).toContain("kind==='reconciliation'?accounts:quickAccounts");
    expect(quickAdd).toContain("kind!=='lending_writeoff'");
  });

  it('Bug 2: preserves subcategory when converting a scheduled transaction to a real event', () => {
    const data = baseFixture();
    const item: ScheduledTransaction = {
      id: 'sched-sub-1',
      kind: 'expense',
      dueDate: '2026-08-17',
      amount: 45,
      note: 'Αγορά γάλακτος',
      category: 'Τρόφιμα',
      subcategory: 'Σούπερ μάρκετ',
      accountId: 'payroll',
      status: 'pending',
      createdAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
    };
    const event = scheduledToEvent(data, item, { date: '2026-08-17', accountId: 'payroll', amount: 45 });
    expect(event.category).toBe('Τρόφιμα');
    expect(event.subcategory).toBe('Σούπερ μάρκετ');
  });

  it('Bug 3: preserves and restores retired category/subcategory identities, including unused ones', () => {
    let data = applyTaxonomyOperation(baseFixture(), { type: 'add-category', kind: 'expense', label: 'Προσωρινή' }, '2026-08-17');
    const tempId = taxonomyCategoryId(data.state.settings, 'expense', 'Προσωρινή')!;
    expect(tempId).toBeTruthy();

    data = applyTaxonomyOperation(data, { type: 'add-subcategory', kind: 'expense', parentId: tempId, label: 'Υπο-Τεστ' }, '2026-08-17');
    const subId = taxonomySubcategoryId(data.state.settings, 'expense', 'Προσωρινή', 'Υπο-Τεστ')!;
    expect(subId).toBeTruthy();

    data = applyTaxonomyOperation(data, { type: 'retire-subcategory', kind: 'expense', identityId: subId }, '2026-08-17');
    data = applyTaxonomyOperation(data, { type: 'retire-category', kind: 'expense', identityId: tempId }, '2026-08-17');
    expect(retiredCategoryIdentities(data.state.settings, 'expense').some((r) => r.id === tempId)).toBe(true);
    expect(retiredSubcategoryIdentities(data.state.settings, 'expense').some((e) => e.record.id === subId)).toBe(true);

    // Restoring subcategory before parent fails with clear guidance
    expect(() => applyTaxonomyOperation(data, { type: 'restore-subcategory', kind: 'expense', identityId: subId }, '2026-08-17')).toThrow(/γονική/);

    // Restore parent & child cleanly
    data = applyTaxonomyOperation(data, { type: 'restore-category', kind: 'expense', identityId: tempId }, '2026-08-17');
    data = applyTaxonomyOperation(data, { type: 'restore-subcategory', kind: 'expense', identityId: subId }, '2026-08-17');
    expect(data.state.settings.expenseCategoryTree?.find((c) => c.name === 'Προσωρινή')?.subcategories).toContain('Υπο-Τεστ');

    // Owner choice A: even unused retired identities remain restorable.
    data = applyTaxonomyOperation(data, { type: 'retire-subcategory', kind: 'expense', identityId: subId }, '2026-08-17');
    expect(taxonomyIdentityUsageCount(data,'expense',subId)).toBe(0);
    data = applyTaxonomyOperation(data, { type: 'retire-category', kind: 'expense', identityId: tempId }, '2026-08-17');
    expect(data.state.settings.categoryIdentities?.[tempId]).toBeDefined();
    expect(data.state.settings.categoryIdentities?.[subId]).toBeDefined();
    data = applyTaxonomyOperation(data,{type:'restore-category',kind:'expense',identityId:tempId},'2026-08-17');
    data = applyTaxonomyOperation(data,{type:'restore-subcategory',kind:'expense',identityId:subId},'2026-08-17');
    expect(taxonomySubcategoryId(data.state.settings,'expense','Προσωρινή','Υπο-Τεστ')).toBe(subId);

    // Used category cannot be permanently deleted after retirement
    const foodId = taxonomyCategoryId(data.state.settings, 'expense', 'Τρόφιμα')!;
    const subFoodId = taxonomySubcategoryId(data.state.settings, 'expense', 'Τρόφιμα', 'Σούπερ μάρκετ')!;
    data = applyTaxonomyOperation(data, { type: 'retire-subcategory', kind: 'expense', identityId: subFoodId }, '2026-08-17');
    data = applyTaxonomyOperation(data, { type: 'retire-category', kind: 'expense', identityId: foodId }, '2026-08-17');
    expect(taxonomyIdentityUsageCount(data, 'expense', foodId)).toBeGreaterThan(0);
    expect(data.state.settings.categoryIdentities?.[foodId]).toBeDefined();
    expect(readFileSync('src/lib/taxonomyManagement.ts','utf8')).not.toContain('delete-unused-category');
    expect(readFileSync('src/lib/categoryIdentity.ts','utf8')).not.toContain('deleteUnusedCategoryIdentity');
  });

  it('Bug 4 & Bug 7: supports linked fee on withdrawal/card_payment, rejects implicit fee removal, and wires credit payment edit + durable delete', () => {
    const quickAdd = norm('src/components/QuickAdd.tsx');
    expect(quickAdd).toContain("const feeEligible=['transfer','withdrawal','card_payment'].includes(kind);");
    const app = norm('src/App.tsx');
    expect(app).toContain("assertUnlinkedEventEdit(current,event)");
    expect(app).toContain("onDeleteEvent={deleteEventDurably}");
    const credit = norm('src/pages/CreditCardPage.tsx');
    expect(credit).toContain("Επεξεργασία αποπληρωμής");
    expect(credit).toContain("onEditEvent(event.id)");
  });

  it('Bug 5: allows editing a legacy transaction override to a custom account', () => {
    const data = baseFixture();
    const updated: LegacyTransaction = {
      ...data.seed.transactions[0],
      accountId: 'custom-bank',
    };
    const next = withLegacyOverride(data, updated);
    expect(next.state.overrides['leg-1']?.accountId).toBe('custom-bank');
  });

  it('keeps retired subcategory identity when hidden original history references it',()=>{
    let data=baseFixture();
    const parent=taxonomyCategoryId(data.state.settings,'expense','Τρόφιμα')!;
    const child=taxonomySubcategoryId(data.state.settings,'expense','Τρόφιμα','Σούπερ μάρκετ')!;
    expect(parent).toBeTruthy();
    expect(child).toBeTruthy();
    data={...data,seed:{...data.seed,transactions:data.seed.transactions.map(tx=>({...tx,subcategory:'Σούπερ μάρκετ'}))},state:{...data.state,deleted:['leg-1']}};
    data=applyTaxonomyOperation(data,{type:'retire-subcategory',kind:'expense',identityId:child},'2026-08-17');
    expect(taxonomyIdentityUsageCount(data,'expense',child)).toBeGreaterThan(0);
    data=applyTaxonomyOperation(data,{type:'restore-subcategory',kind:'expense',identityId:child},'2026-08-17');
    expect(taxonomySubcategoryId(data.state.settings,'expense','Τρόφιμα','Σούπερ μάρκετ')).toBe(child);
  });

  it('Bug 6: matches self-loan repayments by loanId and savings destination even when note is edited, while excluding the outgoing self-loan creation transfer', () => {
    const data = baseFixture();
    const selfLoan: Loan = {
      id: 'self-loan-1',
      name: 'ΒΟΗΘΕΙΑ Ιουλίου',
      kind: 'self-loan',
      source: 'self-loan',
      total: 200,
      installments: 2,
      installment: 100,
    };
    const initialDraw = createEvent({
      kind: 'transfer',
      date: '2026-08-02',
      amount: 200,
      note: 'ΒΟΗΘΕΙΑ: ΒΟΗΘΕΙΑ Ιουλίου',
      fromAccountId: 'savings',
      toAccountId: 'payroll',
      loanId: 'self-loan-1',
    });
    const editedRepay = createEvent({
      kind: 'transfer',
      date: '2026-08-15',
      amount: 100,
      note: 'Διορθωμένη επιστροφή 1ης δόσης',
      fromAccountId: 'payroll',
      toAccountId: 'savings',
      loanId: 'self-loan-1',
    });
    const withEvents: FinanceData = {
      ...data,
      state: {
        ...data.state,
        customLoans: [selfLoan],
        events: [initialDraw, editedRepay],
      },
    };
    const matches = loanPaymentEvents(withEvents, selfLoan, '2026-08-17');
    expect(matches.map((e) => e.id)).toEqual([editedRepay.id]);
    const wrongDirection=createEvent({kind:'transfer',date:'2026-08-16',amount:10,note:'RETURN',fromAccountId:'payroll',toAccountId:'cash',loanId:selfLoan.id});
    const contradictory={...withEvents,state:{...withEvents.state,events:[...withEvents.state.events!,wrongDirection]}};
    expect(loanPaymentEvents(contradictory,selfLoan).map(e=>e.id)).toEqual([editedRepay.id]);
  });
});

describe('Independent reconciliation guards',()=>{
  it('preserves corrected historic rows when reversing only deletion',()=>{const data=baseFixture();const corrected=withLegacyOverride(data,{...data.seed.transactions[0],amount:23});const restored=restoreLegacyVisibility(withLegacyTombstone(corrected,'leg-1'),'leg-1');expect(restored.state.overrides?.['leg-1']?.amount).toBe(23);expect(restored.state.deleted).toEqual([])});
  it('calculates selected-day balances identically across months',()=>{const data=baseFixture();const a=createEvent({kind:'expense',date:'2026-08-06',amount:3,note:'',accountId:'payroll',category:'Τρόφιμα'});const b=createEvent({kind:'expense',date:'2026-09-06',amount:5,note:'',accountId:'payroll',category:'Τρόφιμα'});const current={...data,state:{...data.state,events:[a,b]}};const actual=accountRunningBalancesForDates(current,[a.date,b.date]);expect(actual.get('event:'+a.id)).toEqual(accountRunningBalances(current,'2026-08').get('event:'+a.id));expect(actual.get('event:'+b.id)).toEqual(accountRunningBalances(current,'2026-09').get('event:'+b.id));expect(actual.has('event:'+b.id)).toBe(true)});
  it('prevents ordinary edits from deleting linked expenses',()=>{const data=baseFixture();const principal=createEvent({kind:'transfer',date:'2026-08-06',amount:10,note:'',fromAccountId:'payroll',toAccountId:'savings'});const fee=buildLinkedTransferFee(data,principal,{amount:1,category:'Άλλο'})!;const current=replaceLinkedTransferWithFee(data,principal,fee);expect(()=>assertUnlinkedEventEdit(current,principal)).toThrow(/προμήθεια/);expect(current.state.events).toContainEqual(fee)});
});
