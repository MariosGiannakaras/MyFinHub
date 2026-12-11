import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const app=read('src/App.tsx');
const qa=read('src/qa.tsx');
const page=read('src/pages/TransactionsPage.tsx');
const editor=read('src/components/LegacyTransactionEditor.tsx');
const rendered=read('scripts/legacy-transaction-management-qa.mjs');

describe('Transactions exact finance receipt and non-destructive history contract',()=>{
  it('reuses the canonical revisioned finance boundary for legacy override, tombstone, and current event deletion',()=>{
    expect(app).toContain('const deleteEventDurably=async(id:string,expected:');
    const durableDelete=app.slice(app.indexOf('const deleteEventDurably='),app.indexOf('const editLegacy='));
    expect(durableDelete).toContain('return finance.updateDurably(current=>withoutReviewedEvent(current,id,expected));');
    expect(durableDelete).toContain('withoutReviewedEvent(current,id,expected)');
    expect(app).toContain("const editLegacy=async(transaction:LegacyTransaction,expected:import('./lib/legacyTransactions').LegacyTransactionReview)=>{const {withLegacyOverride}=await import('./lib/legacyTransactions');return finance.updateDurably");
    expect(app).toContain("const deleteLegacy=async(id:string,expected:import('./lib/legacyTransactions').LegacyTransactionReview)=>{const {withLegacyTombstone}=await import('./lib/legacyTransactions');return finance.updateDurably");
    expect(app).toContain('onDeleteEvent={deleteEventDurably}');
    expect(page).toContain('await onDeleteEvent(target.id,target.review)');
    expect(page).toContain('await onDeleteLegacy(target.id,target.review)');
    expect(page).toContain('await onEditLegacy(transaction,editingLegacyReview)');
    expect(page).toContain('error={deleteError} busy={deleteBusy}');
    expect(page).toContain('setDeleteTarget(null)');
    expect(page).toContain('Η διαγραφή της κίνησης αποθηκεύτηκε.');
  });

  it('parses static CDP browser function literals before the expensive rendered matrix',()=>{
    for(const file of [
      'scripts/legacy-transaction-management-qa.mjs',
      'scripts/transactions-scanability-qa.mjs',
      'scripts/ui-ux-hardening-qa.mjs',
      'scripts/receipt-local-ocr-qa.mjs',
      'scripts/credit-statements-qa.mjs',
      'scripts/theme-system-qa.mjs',
      'scripts/taxonomy-management-qa.mjs',
      'scripts/action-center-context-qa.mjs',
    ]){
      const source=read(file);
      let count=0;
      for(const match of source.matchAll(/"(?:\\.|[^"\\])*"/g)){
        let fn:string;
        try{fn=JSON.parse(match[0])}catch{continue}
        if(!/^(?:async )?function\(/.test(fn))continue;
        count++;
        const line=source.slice(0,match.index).split('\n').length;
        // Compile only; never execute browser code in the unit-test process.
        expect(()=>new Script('('+fn+')',{filename:file+':'+line}),file+':'+line).not.toThrow();
      }
      expect(count,file).toBeGreaterThan(0);
    }
  });

  it('leaves the legacy edit draft and confirmation open when a receipt is rejected',()=>{
    expect(editor).toContain('await onSave(normalized)');
    expect(editor).toContain('onRequestClose={()=>{if(!saving)onClose()}}');
    expect(editor).toContain('<div className="form-grid" inert={saving}>');
    expect(qa).toContain("params.get('transaction-save-failure')==='1'");
    expect(qa).toContain("params.get('transaction-save-pending')==='1'");
    expect(rendered).toContain('legacy-transaction-receipt-failure-desktop');
    expect(rendered).toContain('legacy-transaction-receipt-pending-mobile');
    expect(editor).toContain('<div className="entry-body"><div className="form-grid" inert={saving}>');
    expect(editor).not.toContain('className="full"');
    expect(rendered).toContain("editorFit('desktop uncertain receipt')");
    expect(rendered).toContain("editorFit('mobile rejected receipt')");
  });
});
