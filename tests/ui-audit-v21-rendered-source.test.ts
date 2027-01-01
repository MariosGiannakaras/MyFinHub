import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const script=readFileSync(new URL('../scripts/ui-ux-visual-evidence-qa.mjs',import.meta.url),'utf8');
describe('visual evidence QA: privacy and contextual report geometry (#646)',()=>{
  it('verifies privacy on fresh Dashboard load then explicitly reveals before chart readiness checks',()=>{
    expect(script).toContain('const revealDashboardForVisualEvidence=async()=>');
    expect(script).toContain(".summary-income > div > b,.summary-expense > div > b,.summary-net > div:first-child > b");
    expect(script).toContain("last.summary===3&&last.summaryMasked===3");
    expect(script).toContain("last.sectors===2&&last.sectorsMasked===2&&last.charts===0");
    expect(script).toContain("JSON.stringify(last)");
    expect(script).not.toContain("const summary=[...document.querySelectorAll('.summary-income b,.summary-expense b,.summary-net b')]");

    expect(script).toContain("toggle.click();return true");
    expect(script).toContain("if(page==='dashboard'){await revealDashboardForVisualEvidence();const proof=await waitForDashboardSteadyState();if(proof)await assertDashboardChartGuard()}");
    expect(script).toContain("return waitForStableDashboardCharts(c,'fully painted desktop Dashboard charts')");
    expect(script).toContain("const summarySvgSelector='.summary-donut .recharts-surface'");
    const store=readFileSync(new URL('../scripts/visual-evidence-store.mjs',import.meta.url),'utf8');
    expect(store).toContain("ring('.summary-donut .recharts-surface',26,2)");
    expect(store).toContain('path.isPointInFill');
  });
  it('checks the actual nested credit portfolio geometry in each report viewport',()=>{
    expect(script).toContain('const assertReportCreditLayout=async()=>');
    expect(script).toContain('geometry.cardWidth<geometry.gridWidth*.9');
    expect(script).toContain("if(page==='reports')await assertReportCreditLayout()");
  });
});
