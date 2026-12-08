import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(path,'utf8');
describe('expense analysis owner and privacy',()=>{
  it('uses the existing Reports surface and revisioned finance writer',()=>{
    expect(read('src/pages/ReportsPage.tsx')).toContain('<ExpenseAnalysisPanel data={data} month={month} asOf={asOf} privacyVisible={privacyVisible}');
    expect(read('src/App.tsx')).toContain('await finance.updateDurably(current=>applyExpenseAnalysisEdit(current,edit))');
    expect(read('src/qa.tsx')).toContain('update(current=>applyExpenseAnalysisEdit(current,edit))');
    const rendered=read('scripts/reports-visual-qa.mjs');
    for(const evidence of ['actual analysis totals','analysis undo','analysis redo','uncertain receipt disables replay','category default updates only nonoverridden allocation','reports-analysis-masked-'])expect(rendered).toContain(evidence);
    const panel=read('src/components/ExpenseAnalysisPanel.tsx');
    expect(panel).toContain("expanded&&privacyVisible?");
    expect(panel).toContain("privacyVisible?money.format(value):'•••••• €'");
    expect(panel).toContain("!privacyVisible?'•••%'");
    expect(panel).toContain('if(pending.current||uncertain||!privacyVisible)return');
    expect(panel).toContain('if(!financeWriteDefinitelyRejected(cause))');
    expect(panel).toContain('disabled={busy||uncertain||!row.editable}');
  });
});
