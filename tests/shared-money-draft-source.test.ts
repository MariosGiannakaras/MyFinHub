import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
it('validates raw loan amount fields before recalculation and posting, not Number coercion',()=>{
 const loan=readFileSync('src/pages/LoansPage.tsx','utf8');
 expect(loan).toContain('const totalDraft=parseReviewedMoneyInput(editTotalText,editOriginal?.total)');
 expect(loan).toContain('const installmentDraft=parseReviewedMoneyInput(editInstallmentText,editOriginal?.installment)');
 expect(loan).toContain('if(totalDraft===null||totalDraft<=0)');
 expect(loan).toContain('if(installmentDraft===null||installmentDraft<=0)');
 expect(loan).toContain('total:totalDraft,installment:installmentDraft');
 expect(loan).not.toContain("value===''?0:Number(value)");
 const quick=readFileSync('src/components/QuickAdd.tsx','utf8');
 expect(quick).toContain('invalid={Boolean(visibleError)&&(parseMoneyInputAmount(amount)??0)<=0}');
 expect(quick).toContain('statementMovement.trim()&&parseMoneyInputAmount(statementMovement,true)===null');
 const plan=readFileSync('src/pages/PlanningPage.tsx','utf8');
 expect(plan).not.toContain('invalid={Boolean(error&&!draft.note.trim())}');
});
it('keeps both reviewed legacy corrections and original restoration behind one durable lock',()=>{
 const editor=readFileSync('src/components/LegacyTransactionEditor.tsx','utf8'),page=readFileSync('src/pages/TransactionsPage.tsx','utf8');
 expect(page).toContain('const legacyEditMutation=useDurableConfirmation()');
 expect(page).toContain('mutation={legacyEditMutation}');
 expect(page).toContain('if(legacyEditMutation.unverified)');
 expect(editor).toContain('mutation.run(async()=>{await onSave(normalized)}');
 expect(editor).toContain('mutation.run(()=>onRestoreOriginal(transaction.id)');
 expect(editor).toContain('confirmDisabled={mutation.unverified}');
 expect(page).toContain('restoreLegacyOriginal(c,id,editingLegacyReview)');
 expect(page).toContain('restoreLegacyVisibility(c,restoreTarget.id,restoreTarget)');
 expect(page).toContain('await onEditLegacy(transaction,editingLegacyReview)');
 expect(page).toContain('await onDeleteLegacy(target.id,target.review)');
});
