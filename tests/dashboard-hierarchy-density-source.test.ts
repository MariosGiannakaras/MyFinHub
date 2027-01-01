import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

describe('Dashboard hierarchy and painted-chart contracts',()=>{
  it('uses scoped two-factor access copy and avoids duplicate upcoming payment labels',()=>{
    const page=read('src/pages/DashboardPage.tsx');
    const security=read('SECURITY.md');
    const focused=read('scripts/shell-dashboard-hierarchy-qa.mjs');
    expect(security).toContain('email/password authentication plus TOTP MFA (`aal2`)');
    expect(page).toContain('Πρόσβαση με έλεγχο ταυτότητας δύο παραγόντων.');
    expect(page).not.toContain('Τα δεδομένα σας είναι ασφαλή και κρυπτογραφημένα.');
    expect(page).toContain("item.group.trim().toLocaleLowerCase('el-GR')!==item.name.trim().toLocaleLowerCase('el-GR')");
    expect(focused).toContain('Dashboard security copy describes the verified two-factor access boundary');
    expect(focused).toContain('upcoming payment labels do not repeat an identical group and name');
    expect(page).toContain('group:upcomingPaymentGroup(item)');
    expect(page).not.toContain('recurringCategoryByName');
    expect(page).toContain("category:item.source==='loan'?'Δάνειο':item.category");
  });

  it('uses shared readable dense typography and reduces nested Dashboard surface weight on desktop',()=>{
    const css=read('src/styles/dashboard-approved-target.css');
    expect(css).toContain('--dashboard-caption-size:var(--ux-dense-data-size)');
    expect(css).toContain('.dashboard-approved .approved-secondary-panel{background:transparent;border:0;box-shadow:none');
    expect(css).toContain('.dashboard-approved .approved-kpi-strip{gap:0;border:1px solid var(--border-strong)');
    expect(css).toContain('.dashboard-approved .approved-kpi-strip article{min-height:64px;border:0;border-radius:0;background:transparent;box-shadow:none');
    expect(css).toContain('.dashboard-approved .approved-kpi-strip article+article{border-left:1px solid var(--chart-grid)}');
  });

  it('keeps primary account ghost actions subordinate in Dark while preserving secondary-account controls',()=>{
    const dark=read('src/styles/dark-theme-surfaces.css');
    expect(dark).toContain('html[data-theme="dark"] .approved-account-actions button{');
    expect(dark).toContain('background:transparent!important');
    expect(dark).toContain('box-shadow:none!important');
    expect(dark).toContain('html[data-theme="dark"] .approved-secondary-account button{');
    expect(dark).toContain('background:var(--control-bg)!important');
  });

  it('keeps historical-month Dashboard flow-axis values readable and protects visible thousands labels in rendered QA',()=>{
    const chart=read('src/components/DashboardRecharts.tsx');
    const focused=read('scripts/shell-dashboard-hierarchy-qa.mjs');
    expect(chart).toContain('margin={{top:4,right:6,bottom:0,left:12}}');
    expect(chart).toContain('width={80} tickMargin={4}');
    expect(chart).toContain('tickFormatter={flowAxisLabel}');
    expect(chart).toContain('fontSize:10');
    expect(chart).toContain("notation:'compact'");
    expect(focused).toContain("host.querySelectorAll('svg text')");
    expect(focused).toContain("includes('€')");
    expect(focused).toContain('historicalFlowAxis.minLeftInset>=-0.5');
    expect(focused).toContain('historicalFlowAxis.maxValue>=3000');
    expect(focused).toContain('historical-month Dashboard axis tick labels are fully visible');
    expect(focused).toContain('Historical Dashboard flow axis geometry:');
  });

  it('requires actual painted Dashboard chart shapes before focused visual evidence is accepted',()=>{
    const visual=read('scripts/ui-ux-visual-evidence-qa.mjs');
    const focused=read('scripts/shell-dashboard-hierarchy-qa.mjs');
    const store=read('scripts/visual-evidence-store.mjs');
    const final=read('scripts/final-screenshots-qa.mjs');
    // Focused hierarchy cases explicitly use reduced motion and retain
    // their existing visible-shape checks, including historical periods.
    expect(focused).toContain("visibleShape('.approved-bar-wrap .recharts-rectangle')");
    expect(focused).toContain("visibleShape('.summary-donut .recharts-sector')");
    expect(focused).toContain("visibleShape('.approved-category-donut .recharts-sector')");
    // Normal-motion routine and final full-page evidence require complete
    // annuli, every expected sector, nonempty flow and stable geometry.
    expect(store).toContain("ring('.summary-donut .recharts-surface',26,2)");
    expect(store).toContain("ring('.approved-category-donut .recharts-surface',56");
    expect(store).toContain("document.querySelectorAll('.approved-bar-wrap .recharts-rectangle')].filter(visibleShape)");
    expect(store).toContain('path.isPointInFill');
    expect(store).toContain('value.sectors===value.expected');
    expect(store).toContain('value.covered===value.samples');
    expect(store).toContain('stable>=3');
    expect(visual).toContain("return waitForStableDashboardCharts(c,'fully painted desktop Dashboard charts')");
    expect(final).toContain('await captureSettledDashboardFullDocument(c,width,height)');
    expect(store).toContain('Dashboard full-document capture changed settled layout or chart geometry');
    expect(visual).toContain('dashboardChartPaint:dashboardChartPaintProof');
    expect(final).toContain('rowPixelProof,dashboardChartPaint,sha256:');
    expect(focused).toContain('dark Dashboard paints the flow bars and both donut visualizations before evidence capture');
  });
});
