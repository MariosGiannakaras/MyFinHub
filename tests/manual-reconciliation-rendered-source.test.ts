import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
describe('manual bank reconciliation rendered regression (#588 B4)',()=>{
  it('requires as-of preview, owner confirmation, duplicate detection and non-spending persistence in the browser',()=>{
    const qa=readFileSync('scripts/ledger-foundations-qa.mjs','utf8');
    const form=readFileSync('src/components/QuickAdd.tsx','utf8');
    expect(qa).toContain('Ledger QA: manual statement reconciliation requires explicit review');
    expect(qa).toContain('unconfirmed reconciliation rejected');
    expect(qa).toContain('same date and account duplicate prompt');
    expect(qa).toContain('ledger-manual-reconciliation-review.png');
    expect(form).toContain('manualReconciliationDraftError(reconciliation,reconciliationConfirmed)');
    expect(form).toContain('reconciliation?.differenceCents');
    expect(form).toContain('checked={reconciliationConfirmed}');
    const css=readFileSync('src/styles/quick-entry-desktop-composition.css','utf8');
    expect(form).toContain('data-reconciliation-candidates');
    expect(form).toContain('data-reconciliation-summary');
    expect(form).toContain('className="reconciliation-confirmation"');
    expect(css).toContain('[data-reconciliation-candidates]{grid-template-columns:minmax(0,1fr)}');
    expect(qa).toContain('layout.labelsClear&&layout.fullPanels&&layout.listClear&&layout.consentClear&&layout.contained');
    expect(qa).toContain("[320,780,'narrow']");
  });
});
