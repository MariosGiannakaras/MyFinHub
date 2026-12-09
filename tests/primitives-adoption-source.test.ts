import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const credit=readFileSync(new URL('../src/pages/CreditCardPage.tsx',import.meta.url),'utf8');
const rendered=readFileSync(new URL('../scripts/primitives-adoption-qa.mjs',import.meta.url),'utf8');
const loans=readFileSync(new URL('../src/pages/LoansPage.tsx',import.meta.url),'utf8');
const planning=readFileSync(new URL('../src/pages/PlanningPage.tsx',import.meta.url),'utf8');
const confirmation=readFileSync(new URL('../src/components/LegacyConfirmationPanel.tsx',import.meta.url),'utf8');
const savings=readFileSync(new URL('../src/pages/SavingsPage.tsx',import.meta.url),'utf8');
const settings=readFileSync(new URL('../src/pages/SettingsPage.tsx',import.meta.url),'utf8');
const receipts=readFileSync(new URL('../src/components/ReceiptInbox.tsx',import.meta.url),'utf8');
const quickAdd=readFileSync(new URL('../src/components/QuickAdd.tsx',import.meta.url),'utf8');
const contextualQuickAdd=readFileSync(new URL('../src/components/ContextualQuickAdd.tsx',import.meta.url),'utf8');

function expectNoNativeDialog(source:string){
  expect(source).not.toContain('window.prompt');
  expect(source).not.toContain('window.confirm');
}

describe('shared primitive adoption',()=>{
  it('proves the credit limit edit by reopening the shared editor instead of expecting obsolete success copy',()=>{
    expect(credit).toContain('onUpsertCard({...card,creditLimit:numeric,updatedAt:');
    expect(credit).toContain('setMessage(`Το νέο όριο της «${card.nickname}» αποθηκεύεται.`)');
    expect(credit).not.toContain('αποθηκεύεται ως ${money.format(numeric)}');
    expect(credit).not.toContain('αποθηκεύεται ως ${privacyMoney(numeric)}');
    expect(rendered).toContain("'credit limit readback in owned editor'");
    expect(rendered).toContain("Number(value.replace(',','.'))===1500.5");
    expect(rendered).not.toContain("document.body.textContent.includes('ενημερώθηκε')");
  });

  it('uses app-owned dialogs and shared editable controls in Credit Card flows',()=>{
    expectNoNativeDialog(credit);
    expect(credit).toContain('<MoneyEditDialog');
    expect(credit).toContain('<ConfirmDialog');
    expect(credit).toContain('<MoneyInput data-autofocus="true"');
    expect(credit).toContain("from '../components/AppTextInput'");
    expect(credit).toContain('<AppTextInput data-autofocus="true" inputMode="numeric" type="number"');
    expect(credit).toContain('<AppTextInput inputMode="numeric" type="number"');
    expect(credit).toContain('<AppTextInput value={note}');
    expect(credit).toContain("from '../components/CategorySelectInput'");
    expect(credit).toContain('<CategorySelectInput settings={data.state.settings} kind="expense"');
    expect(credit).not.toContain('subcategoriesFor');
  });

  it('uses app-owned confirmation and shared generic text controls for Loans',()=>{
    expectNoNativeDialog(loans);
    expect(loans).toContain('<ConfirmDialog');
    expect(loans).not.toMatch(/motionMode=\{[^}]*settings\.motion/);
    expect(loans).toContain('forgivenAmount:Number(current.forgivenAmount||0)+remaining');
    expect(loans).toContain("from '../components/AppTextInput'");
    expect(loans).toContain('<AppTextInput data-autofocus="true" value={edit.name}');
    expect(loans).toContain('<AppTextInput type="number" min="1" step="1"');
    expect(loans).toContain('<AppTextInput value={edit.provider||\'\'}');
    // Both native inputs are explicit checkbox confirmations; ordinary text,
    // money, number, date and selection fields still use shared controls.
    expect(loans.match(/<input\b/g)?.length).toBe(2);
    expect(loans).toContain('<input type="checkbox" checked={principalConfirmed}');
    expect(loans).toContain('<AppDateInput value={principalDate}');
    expect(loans).toContain('<MoneyInput aria-label="Επιβεβαιωμένο κεφάλαιο"');
    expect(loans).toContain('<input type="checkbox" checked={Boolean(edit.longTermRecurring)}');
  });

  it('uses shared confirmation, money and generic text fields in Planning',()=>{
    expectNoNativeDialog(planning);
    expect(planning).toContain('<ConfirmDialog');
    expect(planning).toContain('<MoneyInput data-autofocus="true" value={draft.amount}');
    expect(planning).toContain('<MoneyInput data-autofocus="true" value={actualAmount}');
    expect(planning).toContain("transitionScheduled(item,status)");
    expect(planning).toContain("from '../components/AppTextInput'");
    expect(planning).toContain('<AppTextInput value={draft.note}');
    expect(planning).not.toMatch(/<input\b/);
  });

  it('uses shared text controls throughout Savings while preserving savings semantics',()=>{
    expect(savings).toContain("from '../components/AppTextInput'");
    expect(savings).toContain('<AppTextInput disabled={targetBusy} inputMode="decimal" value={targetText}');
    expect(savings).toContain('await onSavingsTargetChange(numeric/100)');
    expect(savings).toContain('<AppTextInput value={note}');
    expect(savings).toContain('event.savingSource=source');
    expect(savings).not.toMatch(/<input\b/);
  });

  it('uses shared split controls in legacy confirmation without changing the ReviewDecision payload',()=>{
    expect(confirmation).toContain("from './AppTextInput'");
    expect(confirmation).toContain("from './CategorySelectInput'");
    expect(confirmation).toContain("from './MoneyInput'");
    expect(confirmation).toContain('<AppTextInput aria-label={`Περιγραφή μέρους ${index+1}`}');
    expect(confirmation).toContain('<CategorySelectInput settings={data.state.settings} kind="expense"');
    expect(confirmation).toContain('<MoneyInput aria-label={`Ποσό μέρους ${index+1}`}');
    expect(confirmation).toContain("semanticKind:'split',parts,decidedAt:new Date().toISOString()");
    expect(confirmation).not.toMatch(/<input\b/);
  });

  it('keeps JSON import behind the app-owned confirmation without changing the import path',()=>{
    expectNoNativeDialog(settings);
    expect(settings).toContain('<ConfirmDialog');
    expect(settings).toContain('pendingImportFile');
    expect(settings).toContain('await onImport(JSON.parse(await file.text()))');
    expect(settings).toMatch(/file\.size\s*>\s*MAX_FINANCE_DOCUMENT_BYTES/);
  });

  it('uses app-owned local receipt deletion while preserving OCR cancellation ordering',()=>{
    expectNoNativeDialog(receipts);
    expect(receipts).toContain('<ConfirmDialog');
    expect(receipts).toContain("open&&!deleteRequest");
    expect(receipts).toContain('if(scanningId===request.draft.id)await cancelScan()');
    expect(receipts).toContain('if(scanningId&&request.ids.includes(scanningId))await cancelScan()');
    expect(receipts).toContain('await deleteReceiptDrafts(request.ids)');
  });

  it('uses app-owned dirty-close confirmation and shared editable controls in Quick Entry',()=>{
    expectNoNativeDialog(quickAdd);
    expect(quickAdd).toContain('<ConfirmDialog open={discardOpen}');
    expect(quickAdd).toContain('focusActive={!discardOpen&&!externalConfirmationOpen}');
    expect(quickAdd).toContain('<MoneyInput data-autofocus="true" value={amount}');
    expect(quickAdd).toContain('<MoneyInput data-autofocus="true" value={actualBalance}');
    expect(quickAdd).toContain("from './AppTextInput'");
    expect(quickAdd).toContain('<AppTextInput value={person}');
    expect(quickAdd).toContain('<AppTextInput value={note}');
  });

  it('uses shared contextual payment amounts and text controls while preserving a suggested, editable actual installment payment',()=>{
    expectNoNativeDialog(contextualQuickAdd);
    expect(contextualQuickAdd).toContain('<MoneyInput data-autofocus="true"');
    expect(contextualQuickAdd).toContain('value={amount}');
    expect(contextualQuickAdd).not.toContain('readOnly={Boolean(loanPaymentPlan)}');
    expect(contextualQuickAdd).toContain('invalid={amountError}');
    expect(contextualQuickAdd).toContain("onValueChange={value=>{setAmount(value);setWriteoffConfirmed(false);setDirty(true);setError('')}}");
    expect(contextualQuickAdd).toContain('actualLoanPaymentLabel');
    expect(rendered).toContain('actual installment amount remains editable MoneyInput');
    expect(contextualQuickAdd).toContain("from './AppTextInput'");
    expect(contextualQuickAdd).toContain('<AppTextInput value={person}');
    expect(contextualQuickAdd).toContain('<AppTextInput value={note}');
  });

  it('keeps conflict recovery behind an on-demand app-owned confirmation and the existing reload path',()=>{
    expectNoNativeDialog(app);
    expect(app).toContain("const ConfirmDialog = namedLazy(() => import('./components/ConfirmDialog')");
    expect(app).toContain('{recoverOpen ? <Suspense fallback={null}><ConfirmDialog open');
    expect(app).toContain("finance.saveState === 'error' || finance.saveState === 'conflict'");
    expect(app).toContain('const confirmRecover=()=>{setRecoverOpen(false);void finance.reload()}');
  });
});
