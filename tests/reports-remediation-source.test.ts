import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page=readFileSync(new URL('../src/pages/ReportsPage.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/pages/ReportsPage.css',import.meta.url),'utf8');

describe('Reports post-v1.4 remediation contracts',()=>{
  it('keeps retired Reports and Dashboard composition rules out of their owning stylesheets (#655 M4)',()=>{
    const retired=["report-kpis","useful-report-kpis","report-comparison","account-report-list","category-icon-list","report-pressure-card","dashboard-grid","lower-grid","chart-panel","pie-layout","quick-panel"];
    const owners=["dashboard-panels-insights.css","dashboard-reconciliation-layout.css","expanded-report-layouts.css","finance-icons-account-marks.css","mobile-app-shell.css","mobile-finance-presentations.css","mobile-reports-settings-editors.css","root-responsive-coordination.css","visual-polish-overrides.css"];
    for(const name of owners){
      const source=readFileSync(new URL('../src/styles/'+name,import.meta.url),'utf8');
      for(const token of retired)expect(source, name+' '+token).not.toMatch(new RegExp('\\.'+token+'(?![a-zA-Z0-9_-])'));
    }
    const root=readFileSync(new URL('../src/styles/root-compat.css',import.meta.url),'utf8');
    const theme=readFileSync(new URL('../src/lib/theme.ts',import.meta.url),'utf8');
    expect(root).not.toContain('reports-kpi-base.css');
    expect(existsSync(new URL('../src/styles/reports-kpi-base.css',import.meta.url))).toBe(false);
    expect(theme).not.toContain('.report-kpis>div');
    expect(theme).toContain('.surface-raised,.metric-card,.account-chip,.summary-card{');
    const routeEvidence=readFileSync(new URL('../scripts/ui-ux-visual-evidence-qa.mjs',import.meta.url),'utf8');
    expect(routeEvidence).toContain('document.getElementsByClassName(name).length>0');
    expect(routeEvidence).toContain('Retired workspace composition class mounted');
    for(const token of retired)expect(routeEvidence).toContain(JSON.stringify(token));
  });

  it('preserves source-of-truth period, positive-only distribution and budget management contracts (#649 I14.01/.03/.05)',()=>{
    const visual=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    const budgetQa=readFileSync(new URL('../scripts/budget-rules-qa.mjs',import.meta.url),'utf8');
    expect(page).toContain('operationalReportSnapshot(data,month,asOf)');
    expect(page).toContain('reportingPeriodEndDate(month,asOf)');
    expect(page).toContain('categoryMomentum(data,month,100,asOf)');
    expect(page).toContain('accountBalances(data,periodEndDate)');
    expect(page).toContain('.filter(row=>row.balance>.005)');
    expect(page).toContain('Θετικά υπόλοιπα');
    expect(page).toContain('const budgetRows=useMemo(()=>budgetProgress(data,month,asOf)');
    expect(page).toContain('<BudgetRuleSettings privacyVisible={privacyVisible} data={data} asOf={asOf} budgetMonth={month} budgetRows={budgetRows} onUpsertBudget={onUpsertBudget} onDeleteBudget={onDeleteBudget} onCopyPreviousBudgets={onCopyPreviousBudgets}/>');
    expect(visual).toContain('future-dated expense and savings events do not mutate realized current-month Reports totals');
    expect(visual).toContain('Reports period moves to July 2026');
    expect(budgetQa).toContain('Budget');
  });
  it('protects 320px long Greek labels across category, counterparty, income and account lists (#649 I14.04)',()=>{
    const visual=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(css).toContain('.report-category-list .semantic-list-title{overflow-wrap:anywhere}');
    for(const selector of [':is(.report-counterparty-list,.report-income-list) .report-entry-copy b','.report-account-distribution-list b']){
      expect(css).toContain(selector+'{overflow-wrap:anywhere}');
    }
    expect(visual).toContain('reports-long-greek-labels-mobile-320.png');
    expect(visual).toContain('row.scroll<=row.client+2');
    expect(visual).toContain('longLabels.pageOverflow<=2');
    expect(visual).toContain('Reports 320px long-label screenshot stays clear of sticky headers and bottom navigation');
  });

  it('adapts category-chart and legend tracks to the available card width (#655 FP-085)',()=>{
    const visual=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(css).toContain('.reports-dense .report-category-layout{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))');
    expect(css).not.toContain('.reports-dense .report-category-layout{grid-template-columns:minmax(145px');
    expect(visual).toContain('categoryLayout.words.every(word=>word.lines===1)');
    expect(visual).toContain('categoryLayout.width>=610?categoryLayout.sideBySide:categoryLayout.stacked');
    expect(visual).toContain('reports-category-measure-');
    expect(visual).toContain('[[1281,900,false,\'light\'],[1440,1000,false,\'light\'],[820,1180,false,\'dark\'],[375,812,true,\'dark\'],[2560,1440,false,\'light\']]');
  });

  it('keeps expense total as readable accessible text outside the decorative donut (#655 FP-086)',()=>{
    const visual=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(page).toContain('<p className="report-donut-total"><span>Σύνολο εξόδων</span> <b>{privacyMoney(categoryTotal)}</b></p><div className="report-css-donut" aria-hidden="true"');
    expect(page).not.toContain('className="report-category-chart" aria-hidden="true"');
    expect(page).toContain('role="list" aria-label="Κατανομή εξόδων ανά κατηγορία"');
    expect(css).toContain('.report-donut-total{display:flex;flex-wrap:wrap');
    expect(css).not.toContain('.report-donut-total{pointer-events:none;position:absolute');
    expect(visual).toContain('Accessibility.getFullAXTree');
    expect(visual).toContain('item.backendDOMNodeId===target.backendId&&!item.ignored');
    expect(visual).toContain('categoryTotalAX(maskedTotal.value,true)');
    expect(visual).toContain('target.names.length===0');
    expect(visual).not.toContain('item.backendDOMNodeId===node.backendNodeId&&!item.ignored');
    expect(visual).toContain('revealedTotal.cents===revealedTotal.sum');
    expect(visual).toContain('categoryTotalAX(maskedTotal.value)');
    expect(visual).toContain('categoryTotalAX(revealedTotal.value)');
    expect(visual).toContain('reports-category-total-');
  });

  it('uses compact desktop chart rows without rearranging analytic reading order (#655 FP-087)',()=>{
    const visual=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(css).toContain('@media(1281px<=width<2400px){.report-analytics-grid:has(.report-category-layout){grid-template-columns:minmax(0,1.12fr) minmax(0,2fr)}.report-category-panel:has(.report-category-layout){grid-row:span 2}}');
    expect(visual).toContain('composition.charts.every(chart=>chart.plot.width>=450&&chart.gap<=64)');
    expect(visual).toContain("composition.ordered.join('|')==='category|6μηνη οικονομική ροή|Ταμειακή ροή (σωρευτικά)'");
    expect(visual).toContain('textAlternative.open&&textAlternative.focused&&textAlternative.rows===6');
    expect(visual).toContain("windowsVirtualKeyCode:13,text:'\\r',unmodifiedText:'\\r'");
    expect(visual).toContain('native Enter closes first chart text disclosure and retains focus');
    expect(visual).toContain('row.checkVisibility({checkVisibilityCSS:true})');
    expect(visual).toContain('reports-analytics-composition-');
  });

  it('defers private six-month account-history scans until reveal without losing chart data',()=>{
    expect(page).toContain("const accounts=useMemo(()=>allAccounts(data).filter(account=>account.kind!=='credit'),[data])");
    expect(page).toContain("const accountIds=useMemo(()=>accounts.slice(0,4).map(account=>account.id),[accounts])");
    expect(page).toContain("()=>privacyVisible&&accountIds.length?primaryAccountSeries(data,month,accountIds,6,asOf):[]");
    expect(page).toContain('[data,month,asOf,privacyVisible,accountIds]');
    expect(page).toContain('data={accountSeries}');
    expect(page).toContain('onPrivacyVisibleChange(!privacyVisible)');
  });


  it('restores one executive financial picture while preserving all five canonical KPI values',()=>{
    expect(page).toContain('report-kpi-strip report-financial-picture');
    expect(page).toContain('className={`report-headline-card report-executive-main');
    expect(page).toContain('className="report-headline-card report-executive-rate positive"');
    expect(page.match(/report-headline-card/g)?.length).toBeGreaterThanOrEqual(5);
    expect(page).toContain('<span>Καθαρή ροή</span>');
    expect(page).toContain('<span>Αποταμίευση</span>');
    expect(page).toContain('<span>Συνολικά έσοδα</span>');
    expect(page).toContain('<span>Συνολικά έξοδα</span>');
    expect(page).toContain('<span>Συνολικό budget</span>');
    expect(css).toContain('.report-financial-picture{grid-template-columns:minmax(260px,1.35fr) minmax(210px,.75fr) minmax(360px,1.25fr)!important');
  });

  it('keeps the no-budget state compact with a truthful management path',()=>{
    expect(page).toContain("report-budget-overview ${budgetRows.length?'':'is-empty'}");
    expect(page).toContain("budgetRows.length?'Διαχείριση προϋπολογισμών':'Ορισμός προϋπολογισμού'");
    expect(css).toContain('.report-budget-overview.is-empty{grid-template-columns:minmax(0,1fr) auto');
    expect(css).toContain('.report-budget-overview.is-empty .report-budget-management>summary{min-height:44px');
    const mobile=css.slice(css.indexOf('@media(max-width:680px){'));
    expect(mobile).toContain('.report-budget-overview.is-empty{grid-template-columns:minmax(0,1fr);align-items:stretch}');
    expect(mobile).toContain('.report-budget-overview.is-empty>.report-rules-link{justify-self:stretch;min-width:0;min-height:44px;white-space:normal;overflow-wrap:anywhere}');
    const browser=readFileSync('scripts/reports-visual-qa.mjs','utf8');
    expect(browser).toContain("for(const [width,height] of [[320,740],[375,812]])for(const theme of ['light','dark'])for(const textSize of ['normal','large'])");
    expect(browser).toContain('geometry.copyFull&&geometry.managementFull&&geometry.rulesFull&&geometry.copyTextFits&&geometry.summaryTextFits&&geometry.rulesTextFits');
    expect(browser).toContain('geometry.summaryHeight>=44&&geometry.rulesHeight>=44');
    expect(browser).toContain('empty budget opens actual existing editor');
  });

  it('subordinates secondary analysis without removing existing analytical sections',()=>{
    for(const marker of [
      'report-analytics-grid','report-support-grid-four','report-lower-grid-dense','report-accounts-grid',
      'report-category-panel','report-comparison-panel','report-insights-rail','report-savings-sources',
      'report-counterparties','report-upcoming-card','report-account-distribution'
    ])expect(page).toContain(marker);
    expect(css).toContain(':is(.report-support-grid,.report-lower-grid)>.panel,:is(.report-support-grid,.report-lower-grid)>aside{');
    expect(css).toContain('background:var(--surface-2);border-color:var(--border-subtle);box-shadow:none');
  });

  it('collapses privacy-hidden account history and restores full revealed chart composition',()=>{
    expect(page).toContain("report-account-history ${privacyVisible?'is-revealed':'is-private'}");
    expect(css).toContain('.report-account-history.is-private .private-report-placeholder{min-height:64px');
    expect(css).toContain('.report-account-history.is-revealed{min-height:310px}');
    expect(page).toContain('<ResponsiveContainer width="100%" height={230}>');
  });

  it('bounds wide desktop measure and removes duplicate period chrome',()=>{
    const geometry=readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8');
    expect(geometry).toContain('width:min(100%,1680px);margin-inline:auto');
    expect(geometry).toContain('width:min(100%,2240px)');
    expect(css).toContain('.reports-dense>:is([data-financial-position],[data-expense-analysis]){grid-column:auto;min-width:0}');
    expect(page).toContain('className="report-selected-period"');
    expect(page).toContain('eyebrow="ΑΝΑΦΟΡΕΣ"');
    expect(page).not.toContain('report-period-chip');
    expect(page).not.toContain('ΑΝΑΦΟΡΕΣ ·');
    expect(css).not.toContain('.report-period-chip');
  });

  it('uses shared readable secondary text and semantic chart axis tokens',()=>{
    expect(page).toContain('tick={{fontSize:11,fill:\'var(--text-secondary)\'}}');
    expect(page).toContain('stroke="var(--chart-grid)"');
    expect(css).toContain('color:var(--text-secondary)');
    expect(css).toContain('font-size:var(--ux-dense-label-size)');
  });

  it('guards existing single-card credit summary width using actual Reports geometry',()=>{
    const shared=readFileSync(new URL('../src/styles/expanded-report-layouts.css',import.meta.url),'utf8');
    const rendered=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(shared).toContain('.report-upcoming-card .report-operations-grid.report-credit-portfolio{grid-template-columns:minmax(0,1fr)}');
    expect(rendered).toContain('Reports nested single-credit summary must span its own upcoming panel');
    expect(rendered).toContain('reports-credit-portfolio-fullwidth-desktop.png');
    expect(rendered).toContain('creditPortfolio.cardWidth>=creditPortfolio.outerWidth-2');
    const workflow=readFileSync(new URL('../.github/workflows/fb-focused-rendered-qa.yml',import.meta.url),'utf8');
    expect(workflow).toContain("contains(github.event.pull_request.body, '<!-- run-reports-focused-qa -->')");
    expect(workflow).toContain("'reports-visual'");
    expect(rendered).toContain('reports-credit-portfolio-fullwidth-mobile.png');
    expect(rendered).toContain('375px mobile nested credit summary stays full-width');
    expect(rendered).toContain("darkPrivacy.theme==='dark'");
    expect(rendered).toContain("darkPrivacy.surfaceInset==='#0f1828'");

  });

  it('keeps report section links inside the hash router and expands mobile hidden panels before focusing',()=>{
    const rendered=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(page).toContain('href="#/reports" data-report-section={id}');
    expect(page).toContain("if(sectionId==='report-comparisons')setMobileSupportExpanded(true)");
    expect(page).toContain("target.scrollIntoView({block:'start',behavior:'auto'})");
    expect(page).toContain("target.focus({preventScroll:true})");
    expect(page).not.toContain('href="#report-comparisons"');
    expect(rendered).toContain('reports-mobile-section-nav-comparisons.png');
    expect(rendered).toContain("mobileSectionNav.beforeHash===mobileSectionNav.afterHash");
    expect(rendered).toContain("mobileSectionNav.expanded==='true'");
    expect(rendered).toContain('mobileSectionNav.focused');
    expect(page).toContain("const navBottom=document.querySelector('.report-section-nav')?.getBoundingClientRect().bottom??0");
    expect(page).toContain("window.scrollBy({top:-delta,behavior:'instant'})");
    expect(css).toContain('.report-section-nav{position:sticky;top:84px;');
    expect(css).toContain('.report-section-nav{top:80px}');
    expect(css).toContain('.report-section-nav{top:62px}');
    expect(rendered).toContain('mobileSectionNav.top>=mobileSectionNav.navBottom+7');
  });

  it('requires real hit-testing of sticky Reports section navigation after deep mobile scroll',()=>{
    const rendered=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(rendered).toContain("[[375,812,'375'],[320,720,'320'],[375,4259,'375-long']]");
    expect(rendered).toContain('document.elementFromPoint(x,y)');
    expect(rendered).toContain('nav.contains(hit)');
    expect(rendered).toContain("sticky.withinViewport&&sticky.navHit&&!sticky.documentOverflow");
    expect(rendered).toContain('reports-sticky-section-nav-');
  });

  it('keeps a visible native keyboard focus and activates same-page mobile navigation via Enter',()=>{
    const rendered=readFileSync(new URL('../scripts/reports-visual-qa.mjs',import.meta.url),'utf8');
    expect(css).not.toContain('.report-section-nav a:focus-visible{background:rgba(47,111,237,.08);color:#1e5fd0;outline:none');
    expect(css).toContain('.report-section-nav a:focus-visible{outline:2px solid var(--focus-outline,#2f6fed)}');
    const reportsBase=readFileSync(new URL('../src/styles/reports-dashboard.css',import.meta.url),'utf8');
    expect(reportsBase).not.toContain('var(--green,#187852)');
    expect(reportsBase).not.toContain('var(--red,#b32942)');
    expect(css).not.toContain('var(--ink,#0f1f45)');
    expect(rendered).toContain("keyboardBefore.focusVisible&&keyboardBefore.outlineStyle!=='none'");
    expect(rendered).toContain("Input.dispatchKeyEvent',{type:'keyDown',key:'Enter'");
    expect(rendered).toContain('reports-mobile-section-nav-keyboard-focus-320.png');
    expect(rendered).toContain('reports-mobile-section-nav-keyboard-activation-320.png');
    expect(rendered).toContain("keyboardAfter.top>=keyboardAfter.navBottom+7");
  });

  it('separates top-five positive bank balances from whole-portfolio net worth and card debt (#649 I14.03)',()=>{
    const reports=readFileSync(new URL('../src/lib/reports.ts',import.meta.url),'utf8');
    const domain=readFileSync(new URL('../src/lib/domain.ts',import.meta.url),'utf8');
    expect(page).toContain("allAccounts(data).filter(account=>account.kind!=='credit')");
    expect(page).toContain(".filter(row=>row.balance>.005).sort((a,b)=>b.balance-a.balance).slice(0,5)");
    expect(page).toContain("const accountDistributionTotal=accountDistribution.reduce((sum,row)=>sum+row.balance,0)");
    expect(page).toContain('Μεγαλύτερα θετικά υπόλοιπα');
    expect(page).toContain('έως 5 μη πιστωτικοί λογαριασμοί, όχι καθαρή περιουσία.');
    expect(page).toContain('const creditPercent=privacyVisible&&snapshot.creditLimit>0?snapshot.creditUsage:null');
    expect(page).toContain("!privacyVisible?'•••%':creditPercent===null");
    expect(page).toContain('privacyPercent(card.usage)');
    expect(page).toContain("const budgetRows=useMemo(()=>budgetProgress(data,month,asOf)");
    expect(page).toContain("toLocaleString('el-GR'");
    expect(reports).toContain('const limit=active.reduce((sum,card)=>sum+card.limit,0);');
    expect(reports).toContain('const debt=cards.reduce((sum,card)=>sum+card.debt,0);');
    expect(domain).toContain('export function netWorth(');
  });

  it('does not introduce unsupported export or download decoration',()=>{
    expect(page).not.toMatch(/Εξαγωγή|PDF|CSV|Λήψη|Download/i);
  });
});
