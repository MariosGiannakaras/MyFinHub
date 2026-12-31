import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { money, shortDate, formatShortDay, formatMonthLabel, formatShortDayWithYear } from '../src/lib/format.js';

const dashboard=readFileSync(new URL('../src/pages/DashboardPage.tsx',import.meta.url),'utf8');
const recharts=readFileSync(new URL('../src/components/DashboardRecharts.tsx',import.meta.url),'utf8');
const visualEvidence=readFileSync(new URL('../scripts/ui-ux-visual-evidence-qa.mjs',import.meta.url),'utf8');
const shellDashboard=readFileSync(new URL('../scripts/shell-dashboard-hierarchy-qa.mjs',import.meta.url),'utf8');

describe('Dashboard first-paint performance contract',()=>{
  it('initializes the exact EUR formatter only on use and preserves detached formatting',()=>{
    const source=readFileSync(new URL('../src/lib/format.ts',import.meta.url),'utf8');
    expect(source).toContain('let moneyFormatter: Intl.NumberFormat | undefined');
    expect(source).toContain('get format(): Intl.NumberFormat');
    expect(source).toContain('moneyFormatter ??= new Intl.NumberFormat');
    expect(source).not.toContain('export const money = new Intl.NumberFormat');
    const original=new Intl.NumberFormat('el-GR',{style:'currency',currency:'EUR'}).format;
    const detached=money.format;
    expect(money.format).toBe(detached);
    for(const value of [0,-0,1.005,-1.005,999999.99,-1234567.89,Number.MAX_SAFE_INTEGER,Infinity,-Infinity,NaN,1234567890123456789n]){
      expect(detached(value)).toBe(original(value));
    }
  });
  it('reuses fixed UTC formatters while retaining exact Greek date labels across dates and years',()=>{
    for(const date of ['2024-02-29','2026-01-01','2026-09-30','2026-12-31','2027-01-01','2024-02-29']){
      const value=new Date(`${date}T12:00:00Z`);
      const month=date.slice(0,7);
      expect(shortDate(date)).toBe(new Intl.DateTimeFormat('el-GR',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(value));
      expect(formatShortDay(date)).toBe(new Intl.DateTimeFormat('el-GR',{day:'numeric',month:'short',timeZone:'UTC'}).format(value).replace('.',''));
      expect(formatMonthLabel(month)).toBe(new Intl.DateTimeFormat('el-GR',{month:'short',timeZone:'UTC'}).format(new Date(`${month}-01T12:00:00Z`)).replace('.',''));
      expect(formatShortDayWithYear(date)).toBe(new Intl.DateTimeFormat('el-GR',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(value).replace('.',''));
    }
    const format=readFileSync(new URL('../src/lib/format.ts',import.meta.url),'utf8');
    for(const name of ['shortDateFormatter','shortDayFormatter','monthLabelFormatter','shortDayWithYearFormatter']){
      expect(format).toContain(name+' ??= new Intl.DateTimeFormat');
    }
    expect(dashboard).not.toContain('new Intl.DateTimeFormat');
    const upcoming=dashboard.slice(dashboard.indexOf('const upcoming=useMemo'),dashboard.indexOf('},[forecast]);'));
    expect(upcoming).toContain('.sort((a,b)=>(groupRank[a.group]??9)-(groupRank[b.group]??9)).slice(0,4)');
    expect(upcoming.indexOf('.slice(0,4)')).toBeLessThan(upcoming.indexOf('dateLabel:formatShortDay(item.date)'));
  });

  it('keeps date-only labels stable across the supported civil date bounds and does not change timestamp semantics',()=>{
    const formatter=new Intl.DateTimeFormat('el-GR',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
    for(const date of ['0001-01-01','1900-03-01','2000-02-29','2026-03-29','2026-10-25','9999-12-31']){
      expect(shortDate(date)).toBe(formatter.format(new Date(date+'T12:00:00Z')));
    }
    expect(()=>shortDate('not-a-date')).toThrow(RangeError);
    const timestamp=readFileSync(new URL('../src/lib/formatTimestamp.ts',import.meta.url),'utf8');
    expect(timestamp).toContain("new Date(time).toLocaleString('el-GR'");
    expect(timestamp).not.toContain("timeZone:'UTC'");
  });

  it('collects mapped startup CPU evidence only after a failed Lighthouse gate, never as an audit retry',()=>{
    const workflow=readFileSync(new URL('../.github/workflows/performance-smoke.yml',import.meta.url),'utf8');
    const config=readFileSync(new URL('../vite.performance.config.ts',import.meta.url),'utf8');
    const diagnostic=readFileSync(new URL('../scripts/dashboard-cpu-profile.mjs',import.meta.url),'utf8');
    expect(config).toContain("outDir: '.performance-dist'");
    expect(config).toContain("sourcemap: 'hidden'");
    expect(workflow).toContain('performance_failed=$failures');
    expect(workflow).toContain('if [ "$performance_failed" -gt 0 ]; then');
    expect(workflow.indexOf('node scripts/loading-shift-audit.mjs')).toBeLessThan(workflow.indexOf('node scripts/dashboard-cpu-profile.mjs'));
    expect(workflow.indexOf('node scripts/dashboard-cpu-profile.mjs')).toBeLessThan(workflow.indexOf('if [ "$failures" -gt 0 ]; then exit 1; fi'));
    expect(workflow.match(/node scripts\/performance-audit\.mjs/g)?.length).toBe(1);
    expect(diagnostic).toContain("await send('Profiler.start');");
    expect(diagnostic).toContain("await send('Profiler.stop')");
    expect(diagnostic).toContain('findEntry(frame.lineNumber,frame.columnNumber)');
    expect(diagnostic).toContain('mobile-dashboard-cpu-diagnostic.json');
    expect(diagnostic).toContain("url.hostname!=='127.0.0.1'");
  });

  it('matches production global dialog lazy mounting in the shared rendered and performance fixture',()=>{
    const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');
    const config=readFileSync(new URL('../vite.performance.config.ts',import.meta.url),'utf8');
    for(const [component,state] of [['CommandPalette','commandOpen'],['ContextualQuickAdd','quickOpen'],['ConfirmDialog','recoverOpen']]){
      expect(app).toContain(`const ${component} = namedLazy(() => import('./components/${component}'), '${component}');`);
      expect(qa).toContain(`const ${component}=lazy(()=>import('./components/${component}').then(module=>({default:module.${component}})));`);
      for(const source of [app,qa]){
        expect(source).toContain(`{${state} ? <Suspense fallback={null}><${component} open`);
        expect(source).not.toContain(`import { ${component}`);
      }
      expect(qa).toContain(`<${component} open={${state}}`);
    }
    expect(config).toContain('QA global dialog is not production-lazy and conditional');
    expect(config).toContain('return null;');
  });

  it('waits for lazy Quick Entry readiness before the original validation and receipt assertions',()=>{
    const completion=readFileSync(new URL('../scripts/ui-ux-completion-qa.mjs',import.meta.url),'utf8');
    const budget=readFileSync(new URL('../scripts/budget-rules-qa.mjs',import.meta.url),'utf8');
    const savings=completion.slice(completion.indexOf("await navigate({page:'savings'}"),completion.indexOf("await navigate({page:'lending'}"));
    expect(savings).toContain("'Savings contextual Quick Entry ready'");
    expect(savings.indexOf("'Savings contextual Quick Entry ready'")).toBeLessThan(savings.indexOf("await clickText('.contextual-quick-modal .editor-actions button'"));
    expect(savings).toContain("'savings error association'");
    const receipts=budget.slice(budget.indexOf("console.log('Budget/Rules QA: rejected and pending exact Quick Entry receipts')"));
    expect(receipts.indexOf("await waitForGenericQuickEntry('rejected receipt Quick Entry ready')")).toBeLessThan(receipts.indexOf("await setLabelInput('Ποσό','26')"));
    const pending=receipts.slice(receipts.indexOf("quickEntryReceiptUrl('quick-event-save-pending')"));
    expect(pending.indexOf("await waitForGenericQuickEntry('pending receipt Quick Entry ready')")).toBeLessThan(pending.indexOf("await clickText('.generic-quick-modal footer button'"));
    expect(budget).toContain('const waitForGenericQuickEntry=async label=>waitFor(');
    expect(receipts).toContain('rejected finance receipt cannot create a finance write');
    expect(receipts).toContain('generic Quick Entry submitted twice in one browser turn for regression');
    expect(receipts).toContain('pending Quick Entry receipt locks exact finance-save action');
  });

  it('keeps Recharts out of the initial Dashboard route module',()=>{
    expect(dashboard).not.toContain("from 'recharts'");
    expect(dashboard).toContain("lazy(()=>import('../components/DashboardRecharts')");
    expect(recharts).toContain("from 'recharts'");
    expect(recharts).toContain('ResponsiveContainer');
    expect(recharts.match(/<ResponsiveContainer/g)?.length).toBe(3);
    expect(recharts).not.toContain('<PieChart responsive');
    expect(recharts).not.toContain('<BarChart responsive');
  });

  it('does not project hidden chart histories on masked first paint or fabricate a flat history',()=>{
    expect(dashboard).toContain('if(!privacyVisible)return [];const days=');
    expect(dashboard).toContain('()=>privacyVisible?dashboardAccountHistory(');
    expect(dashboard).toContain('()=>privacyVisible?dashboardBalanceChanges(');
    expect(dashboard).toContain('()=>privacyVisible&&savingsAccount?dashboardPreviousMonthValues(');
    expect(dashboard).toContain('accountHistoryStart,periodEndDate,privacyVisible]');
    expect(dashboard).toContain('const historyFlat=privacyVisible&&');
    expect(dashboard).toContain("const changeText=privacyVisible?(change===undefined?'—':");
    expect(dashboard).toContain("change===undefined?'neutral':change<-.005?'negative':change>.005?'positive':'neutral'");
    expect(dashboard).toContain("{privacyVisible&&change!==undefined?(change<-.005?'↓':change>.005?'↑':'→'):null}");
  });

  it('shares the same snapshot forecast across upcoming payments and the active alert count, without recalculating it on local UI updates',()=>{
    const attention=readFileSync(new URL('../src/lib/attention.ts',import.meta.url),'utf8');
    expect(dashboard).toContain('useMemo(()=>dashboardAttentionProjection(data,asOf),[data,asOf])');
    expect(dashboard).toContain('return forecast.movements.filter');
    expect(dashboard).toContain('},[forecast]);');
    expect(dashboard).toContain('useMemo(()=>budgetProgress(data,month,asOf,false),[data,month,asOf])');
    expect(attention).toContain('collectAttentionItems(data,asOf,forecast)');
    expect(attention).toContain('...forecastAttention(data,asOf,forecast)');
    expect(dashboard).toContain('if(!privacyVisible){setRenderDeferredCharts(false);return}');
  });

  it('reuses canonical account selection and one resolved name per visible Dashboard account',()=>{
    expect(dashboard).toContain('const accountChoices=useMemo(()=>financeAccountChoices(data),[data])');
    expect(dashboard).toContain('accountDisplayName(data,account.id,account)');
    expect(dashboard.match(/compactAccountLabel\(account,data\)/g)?.length).toBe(2);
    expect(dashboard).not.toContain('name={compactAccountLabel(account,data)}');
    expect(dashboard).toContain('aria-label={`Συναλλαγές για ${accountLabel}`}');
    expect(shellDashboard).toContain('secondary account names match their transaction action labels');
  });
  it('defers below-the-fold analytics until after the first paint without removing their fixed wrappers',()=>{
    expect(dashboard).toContain('requestAnimationFrame(()=>{secondFrame=requestAnimationFrame(reveal)})');
    expect(dashboard).toContain('window.setTimeout(reveal,700)');
    expect(dashboard).toContain('window.clearTimeout(fallback)');
    expect(dashboard).toContain('mobileAnalyticsChartsReady');
    expect(dashboard).toContain('const fallback=window.setTimeout(reveal,250)');
    expect(dashboard).toContain('secondFrame=requestAnimationFrame(reveal)');
    expect(dashboard).toContain('setMobileAnalyticsChartsReady(true)');
    expect(dashboard).toContain("const heavyChartsReady=renderDeferredCharts&&(!mobileViewport||mobileAnalyticsChartsReady)");
    expect(dashboard).toContain('className="approved-bar-wrap"');
    expect(dashboard).toContain('className="approved-category-donut"');
    expect(dashboard).toContain('className="summary-donut"');
    expect(visualEvidence).toContain('waitForDashboardSteadyState');
    expect(visualEvidence).toContain('collapsed mobile Dashboard analytics');
    expect(visualEvidence).toContain("charts?.classList.contains('mobile-collapsed')");
    expect(visualEvidence).toContain("'.summary-donut .recharts-surface'");
    expect(visualEvidence).toContain('painted desktop Dashboard charts');
    expect(shellDashboard).toContain('waitForMobileDashboardAnalytics');
    expect(shellDashboard).toContain('summaryReady');
    expect(shellDashboard).toContain('flowReady');
    expect(shellDashboard).toContain('categoryTableVisible');
    expect(shellDashboard).toContain('Timed out waiting for mobile Dashboard analytics');
  });
});
