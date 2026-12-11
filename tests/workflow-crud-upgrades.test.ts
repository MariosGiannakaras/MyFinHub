import { describe, expect, it } from 'vitest';
import { createEvent, migrateData } from '../src/lib/domain.js';
import { allAttentionItems, attentionDismissDecision, suppressedAttentionItems, visibleAttentionItems } from '../src/lib/attention.js';
import { counterpartyUsageCount, mergeCounterparties, withoutUnusedCounterparty } from '../src/lib/counterparties.js';
import { canDeleteCustomCardBank, withoutUnusedCustomCardBank } from '../src/lib/cards.js';
import { withCopiedBudgetDefinitions } from '../src/lib/budgets.js';
import { buildTransactionsCsv, escapeCsvCell } from '../src/lib/csvExport.js';
import { frequentDescriptions } from '../src/lib/financeProjections.js';
import { isLendingPersonArchived, withLendingPersonArchived, lendingHistory, isSeededLendingPerson, lendingRows, renameLendingPerson } from '../src/lib/lending.js';
import { withConfirmedLendingPlan, withoutConfirmedLendingPlan } from '../src/lib/lendingPlans.js';
import { canDeleteCustomLoan, withoutCustomLoan } from '../src/lib/loans.js';
import { canDeleteRecurringDefinition, withoutRecurringDefinition } from '../src/lib/recurring.js';
import { validateFinanceData } from '../server/validation.js';
import { validateFinanceStateSemantics } from '../server/financeSemanticValidation.js';
import type { CounterpartyRecord, FinanceData, Loan } from '../src/types.js';

function fixture(): FinanceData {
  return migrateData({
    app: 'MyFinHub',
    schemaVersion: 3,
    updatedAt: '2026-08-17T00:00:00Z',
    seed: {
      accounts: [
        { id: 'payroll', name: 'Μισθοδοσίας', kind: 'bank', bankAccountCategory: 'payroll' },
        { id: 'savings', name: 'Αποταμιευτικός', kind: 'savings', bankAccountCategory: 'savings' },
      ],
      months: [],
      transactions: [],
      snapshots: [{ date: '2026-08-01', balances: { payroll: 40, savings: 1000 } }],
      recurring: [],
      subscriptions: [],
      loans: [{ id: 'seed-loan', name: 'Αρχικό δάνειο', total: 500, installments: 5, installment: 100 }],
      lending: [{ person: 'Ιστορικό Άτομο', outstanding: 60, entries: [{ date: '2026-07-01', lent: 80, repaid: 20 }] }],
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
        customAccounts: [],
        accountOverrides: {},
        expenseCategories: ['Τρόφιμα', 'Καφές', 'Άλλο'],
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

describe('Batch 3 safe CRUD & workflow upgrades', () => {
  it('supports complete custom lending lifecycle while protecting seeded and shared-purchase records', () => {
    let data = fixture();
    expect(isSeededLendingPerson(data, 'Ιστορικό Άτομο')).toBe(true);
    const archivedLegacy=withLendingPersonArchived(data,'Ιστορικό Άτομο',true);
    expect(isLendingPersonArchived(archivedLegacy,'Ιστορικό Άτομο')).toBe(true);
    expect(lendingRows(archivedLegacy)).toEqual(lendingRows(data));
    expect(() => renameLendingPerson(data, 'Ιστορικό Άτομο', 'Άλλο')).toThrow();

    const lend1 = createEvent({ kind: 'lending', date: '2026-08-10', amount: 120, note: 'Δάνειο', accountId: 'payroll', person: 'Νίκος' });
    const repay1 = createEvent({ kind: 'repayment', date: '2026-08-12', amount: 20, note: 'Επιστροφή', accountId: 'payroll', person: 'Νίκος' });
    data = { ...data, state: { ...data.state, events: [lend1, repay1] } };
    data = withConfirmedLendingPlan(data, { person: 'Νίκος', asOf: '2026-08-17', firstDueDate: '2026-09-01', amount: 100, installments: 2, everyMonths: 1 }, true);

    data=withLendingPersonArchived(data,'Νίκος',true);
    data = renameLendingPerson(data, 'Νίκος', 'Νίκος Π.');
    expect(isLendingPersonArchived(data,'Νίκος Π.')).toBe(true);
    expect(isLendingPersonArchived(data,'Νίκος')).toBe(false);
    expect(lendingRows(data, '2026-08-17').find((r) => r.person === 'Νίκος Π.')?.outstanding).toBe(100);
    expect(data.state.lendingPlans?.some((p) => p.person === 'Νίκος Π.')).toBe(true);

    data = withoutConfirmedLendingPlan(data, 'Νίκος Π.');
    expect(data.state.lendingPlans).toHaveLength(0);

    const beforeRestore=data;
    data=withLendingPersonArchived(data,'Νίκος Π.',false);
    expect(isLendingPersonArchived(data,'Νίκος Π.')).toBe(false);
    expect(data.state.events).toEqual(beforeRestore.state.events);
    expect(lendingHistory(data)).toEqual(lendingHistory(beforeRestore));
    expect(lendingRows(data, '2026-08-17').find(r=>r.person==='Νίκος Π.')?.outstanding).toBe(100);
    expect(lendingRows(data, '2026-08-17').some((r) => r.person === 'Ιστορικό Άτομο')).toBe(true);

    // Shared purchase linked lending cannot be bulk-deleted from Lending
    const sharedRoot = { ...lend1, id: 'shared-1', sharedPurchaseGroupId: 'shared-1' };
    const withShared: FinanceData = { ...data, state: { ...data.state, events: [sharedRoot] } };
    const archivedShared=withLendingPersonArchived(withShared,'Νίκος',true);
    expect(archivedShared.state.events).toEqual(withShared.state.events);
    expect(lendingRows(archivedShared)).toEqual(lendingRows(withShared));
    expect(lendingHistory(archivedShared)).toEqual(lendingHistory(withShared));
    expect(isLendingPersonArchived(migrateData(JSON.parse(JSON.stringify(archivedShared))),'Νίκος')).toBe(true);
    const validArchive=withLendingPersonArchived(fixture(),'Ιστορικό Άτομο',true);
    expect(()=>validateFinanceData(validArchive)).not.toThrow();
  });

  it('guards custom loan deletion against linked payment events and deletes unused custom loans cleanly', () => {
    const unusedLoan: Loan = { id: 'custom-loan-1', name: 'Κινητό', total: 300, installments: 3, installment: 100 };
    const linkedLoan: Loan = { id: 'custom-loan-2', name: 'Λάπτοπ', total: 600, installments: 6, installment: 100 };
    const linkedPay = createEvent({ kind: 'expense', date: '2026-08-15', amount: 100, note: 'Δόση', category: 'Άλλο', accountId: 'payroll', loanId: 'custom-loan-2' });
    let data = fixture();
    data = { ...data, state: { ...data.state, customLoans: [unusedLoan, linkedLoan], events: [linkedPay] } };

    expect(canDeleteCustomLoan(data, 'seed-loan')).toBe(false);
    expect(canDeleteCustomLoan(data, 'custom-loan-2')).toBe(false);
    expect(() => withoutCustomLoan(data, 'custom-loan-2')).toThrow();
    expect(canDeleteCustomLoan(data, 'custom-loan-1')).toBe(true);
    const paidBaseline={...data,state:{...data.state,customLoans:[{...unusedLoan,paidCount:1},linkedLoan]}};
    expect(canDeleteCustomLoan(paidBaseline,'custom-loan-1')).toBe(false);
    expect(()=>withoutCustomLoan(paidBaseline,'custom-loan-1')).toThrow();

    data = withoutCustomLoan(data, 'custom-loan-1');
    expect(data.state.customLoans?.map((l) => l.id)).toEqual(['custom-loan-2']);
  });

  it('protects recurring definitions referenced by hidden seed rows and review parts',()=>{
    const initial=fixture();
    const item={id:'custom-recurring',name:'Synthetic service',amount:12,accountId:'payroll',category:'Άλλο',active:true};
    const data={...initial,state:{...initial.state,recurringCustom:[item]}};
    expect(canDeleteRecurringDefinition(data,item.id)).toBe(true);
    expect(withoutRecurringDefinition(data,item.id).state.recurringCustom).toEqual([]);
    const historical={...data,seed:{...data.seed,transactions:[{id:'old',date:'2026-08-01',type:'expense' as const,amount:12,note:'Old',accountId:'payroll',recurringId:item.id}]},state:{...data.state,deleted:['old']}};
    expect(canDeleteRecurringDefinition(historical,item.id)).toBe(false);
    expect(()=>withoutRecurringDefinition(historical,item.id)).toThrow();
    const reviewed={...data,state:{...data.state,reviewDecisions:{old:{status:'confirmed' as const,decidedAt:'2026-08-01T00:00:00Z',parts:[{id:'part',label:'Old',category:'Άλλο',amount:12,recurringId:item.id}]}}}};
    expect(canDeleteRecurringDefinition(reviewed,item.id)).toBe(false);
  });

  it('supports safe counterparty deletion and merging with event reassignment and semantic validation', () => {
    const cpA: CounterpartyRecord = { id: 'cp-a', kind: 'merchant', displayName: 'Σκλαβενίτης', aliases: ['SKLAVENITIS'], createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z' };
    const cpB: CounterpartyRecord = { id: 'cp-b', kind: 'merchant', displayName: 'Σκλαβενίτης Express', aliases: [], createdAt: '2026-08-02T00:00:00Z', updatedAt: '2026-08-02T00:00:00Z' };
    const cpUnused: CounterpartyRecord = { id: 'cp-unused', kind: 'merchant', displayName: 'Μη χρησιμοποιημένο', aliases: [], createdAt: '2026-08-03T00:00:00Z', updatedAt: '2026-08-03T00:00:00Z' };
    const ev = { ...createEvent({ kind: 'expense', date: '2026-08-14', amount: 30, note: 'Αγορά', category: 'Τρόφιμα', accountId: 'payroll' }), counterpartyId: 'cp-b' };

    let data = fixture();
    data = { ...data, state: { ...data.state, counterparties: [cpA, cpB, cpUnused], events: [ev] } };

    expect(counterpartyUsageCount(data, 'cp-b')).toBe(1);
    expect(counterpartyUsageCount(data, 'cp-unused')).toBe(0);
    expect(() => withoutUnusedCounterparty(data, 'cp-b')).toThrow();

    data = withoutUnusedCounterparty(data, 'cp-unused');
    expect(data.state.counterparties).toHaveLength(2);

    data = mergeCounterparties(data, 'cp-b', 'cp-a', '2026-08-17T12:00:00Z');
    expect(data.state.counterparties?.map((c) => c.id)).toEqual(['cp-a']);
    expect(data.state.counterparties?.[0].aliases).toContain('Σκλαβενίτης Express');
    expect(data.state.events?.[0].counterpartyId).toBe('cp-a');
    expect(() => validateFinanceStateSemantics(data.state)).not.toThrow();
  });

  it('exports CSV with UTF-8 BOM and neutralizes spreadsheet formula injection', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+SUM(1,2)')).toBe(`"'+SUM(1,2)"`);
    expect(escapeCsvCell('-100')).toBe("'-100");
    expect(escapeCsvCell('@evil')).toBe("'@evil");

    const csv = buildTransactionsCsv([
      {
        date: '2026-08-17',
        typeLabel: 'Έξοδο',
        title: '=HYPERLINK("http://x","Καφές, πρωί")',
        category: 'Καφές',
        accounts: 'Μισθοδοσίας',
        amount: 3.5,
        sourceLabel: 'Καταχώριση',
      },
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""Καφές, πρωί"")"`);
  });

  it('rejects merge before losing an alias and preserves numeric CSV values',()=>{
    const data=fixture();
    const cpA:CounterpartyRecord={id:'cp-a',kind:'merchant',displayName:'Synthetic A',aliases:Array.from({length:16},(_,i)=>'Alias '+i),createdAt:'2026-08-01T00:00:00Z',updatedAt:'2026-08-01T00:00:00Z'};
    const cpB:CounterpartyRecord={id:'cp-b',kind:'merchant',displayName:'Synthetic B',createdAt:'2026-08-01T00:00:00Z',updatedAt:'2026-08-01T00:00:00Z'};
    const withRecords={...data,state:{...data.state,counterparties:[cpA,cpB]}};
    expect(()=>mergeCounterparties(withRecords,cpB.id,cpA.id)).toThrow(/16/);
    expect(withRecords.state.counterparties).toEqual([cpA,cpB]);
    const row={date:'2026-08-01',typeLabel:'Correction',title:'\n=1+1',category:'Other',accounts:'Bank',amount:-12.50,sourceLabel:'Synthetic'};
    expect(buildTransactionsCsv([row])).toContain(',-12.50,');
    expect(escapeCsvCell('  =1+1')).toBe("'  =1+1");
    expect(()=>buildTransactionsCsv([{...row,amount:NaN}])).toThrow();
  });

  it('preserves a worsening forecast alongside current low balance and suppressed attention restore list', () => {
    let data = fixture();
    // Payroll balance is 40 (< LOW_BALANCE_THRESHOLD=100), scheduled expense in 2 days triggers forecast warning (not negative).
    data = {
      ...data,
      state: {
        ...data.state,
        scheduled: [
          { id: 'sch-low', kind: 'expense', dueDate: '2026-08-19', amount: 10, note: 'Χρέωση', category: 'Άλλο', accountId: 'payroll', status: 'pending', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z' },
        ],
      },
    };
    const items = allAttentionItems(data, '2026-08-17');
    expect(items.some((i) => i.id === 'current-balance:payroll')).toBe(true);
    expect(items.some((i) => i.id === 'forecast:payroll' && i.severity === 'warning')).toBe(true);

    const schItem = items.find((i) => i.id === 'scheduled:sch-low')!;
    data = { ...data, state: { ...data.state, attentionDecisions: { [schItem.id]: attentionDismissDecision(schItem) } } };
    expect(visibleAttentionItems(data, '2026-08-17').some((i) => i.id === schItem.id)).toBe(false);
    expect(suppressedAttentionItems(data, '2026-08-17').map((s) => s.item.id)).toContain(schItem.id);
  });

  it('frequent presets keep active subcategory and never use future or retired choices',()=>{const data=fixture();data.state.settings.expenseCategoryTree=[{name:'Καφές',subcategories:['Espresso']}];data.state.settings.expenseCategories=['Καφές'];data.state.events=[createEvent({kind:'expense',date:'2026-08-15',amount:3,note:'Morning coffee',category:'Καφές',subcategory:'Espresso',accountId:'payroll'}),createEvent({kind:'expense',date:'2026-09-01',amount:99,note:'Morning coffee',category:'Καφές',subcategory:'Espresso',accountId:'payroll'}),createEvent({kind:'expense',date:'2026-08-15',amount:7,note:'Retired',category:'Old',accountId:'payroll'})];expect(frequentDescriptions(data,'expense',10,'2026-08-17')).toEqual([expect.objectContaining({label:'Morning coffee',subcategory:'Espresso',lastAmount:3,count:1})]);});
  it('includes recent FinanceEvent expenses in frequentDescriptions while skipping linked transfer fees', () => {
    let data = fixture();
    const coffee1 = createEvent({ kind: 'expense', date: '2026-08-15', amount: 2.5, note: 'Freddo espresso', category: 'Καφές', accountId: 'payroll' });
    const coffee2 = createEvent({ kind: 'expense', date: '2026-08-17', amount: 2.8, note: 'Freddo espresso', category: 'Καφές', accountId: 'payroll' });
    const fee = { ...createEvent({ kind: 'expense', date: '2026-08-17', amount: 1, note: 'Προμήθεια μεταφοράς', category: 'Άλλο', accountId: 'payroll' }), feeForEventId: 'tr-1' };
    data = { ...data, state: { ...data.state, events: [coffee1, coffee2, fee] } };

    const frequent = frequentDescriptions(data, 'expense', 10, '2026-08-17');
    expect(frequent[0]).toMatchObject({ label: 'Freddo espresso', count: 2, lastAmount: 2.8, category: 'Καφές' });
    expect(frequent.some((f) => f.label.includes('Προμήθεια'))).toBe(false);
  });
});

describe('Independent metadata safety guards',()=>{
  it('cannot delete a custom bank used by an archived credit card',()=>{const data=fixture();const bank={id:'custom-1',name:'Custom',order:60,custom:true};const state={...data.state,cardBanks:[bank]};const empty={...data,state};expect(canDeleteCustomCardBank(empty,bank.id)).toBe(true);const used={...data,state:{...state,cards:[{id:'card-x',bankId:bank.id,kind:'credit' as const,network:'visa' as const,nickname:'Card',active:false,createdAt:data.updatedAt,updatedAt:data.updatedAt}]}};expect(canDeleteCustomCardBank(used,bank.id)).toBe(false);expect(()=>withoutUnusedCustomCardBank(used,bank.id)).toThrow();});
  it('copies missing budget scopes atomically without replacing an existing target',()=>{const data=fixture();const old={id:'old',month:'2026-07',scope:'overall' as const,amount:200,createdAt:data.updatedAt,updatedAt:data.updatedAt};const newer={...old,id:'new',month:'2026-08',amount:300};const current={...data,state:{...data.state,budgets:[old,newer]}};expect(()=>withCopiedBudgetDefinitions(current,'2026-07','2026-08')).toThrow();const missing={...data,state:{...data.state,budgets:[old]}};const copied=withCopiedBudgetDefinitions(missing,'2026-07','2026-08');expect(copied.state.budgets?.find(row=>row.month==='2026-08')?.amount).toBe(200);expect(copied.state.budgets?.find(row=>row.month==='2026-07')).toEqual(old);});
});
