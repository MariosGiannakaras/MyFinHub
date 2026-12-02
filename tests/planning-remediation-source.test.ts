import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const component=readFileSync(new URL('../src/components/PlanningApprovedDesktop.tsx',import.meta.url),'utf8');
const target=readFileSync(new URL('../src/styles/planning-approved-target.css',import.meta.url),'utf8');
const refinement=readFileSync(new URL('../src/styles/planning-approved-refinement.css',import.meta.url),'utf8');

describe('Planning post-v1.4 remediation contracts',()=>{
  it('restores one canonical aggregate portfolio trend while retaining 30/60/90 KPIs',()=>{
    expect(component).toContain("const portfolioTrend=forecasts[90].points.map");
    expect(component).toContain('<AreaChart data={portfolioTrend} accessibilityLayer={false}');
    expect(component).toContain('type="stepAfter"');
    expect(component).toContain('dataKey="portfolio"');
    expect(component).toContain("([30,60,90] as const).map");
    expect(component).toContain('isAnimationActive={false}');
  });

  it('keeps current booked cash visible while chart/sparklines show only future projections (#649 I12.02)',()=>{
    expect(component).toContain('cashFlowForecast(data,asOf,30)');
    expect(component).toContain('cashFlowForecast(data,asOf,60)');
    expect(component).toContain('cashFlowForecast(data,asOf,90)');
    expect(component).toContain('Τρέχουσα συνολική ρευστότητα: <b>{money.format(forecasts[30].currentPortfolio)}</b>');
    expect(component).toContain('const portfolioTrend=forecasts[90].points.map(point=>({date:point.date,portfolio:point.portfolio}))');
    expect(component).toContain('Σήμερα</span><strong className={row.current<0');
    expect(component).toContain('sparklinePoints(forecasts[90].points,row.accountId)');
    expect(component).toContain('if(max===min)return values.map((_,index)=>`${(index/denominator)*100},16`).join(\' \');');
    expect(component).toContain('viewBox="0 0 100 32"');
    expect(component).toContain('role="img" aria-label={`Προβολή υπολοίπου');
    expect(component).toContain('accountSummary(forecasts[30],row.accountId)');
    expect(component).toContain('accountSummary(forecasts[60],row.accountId)');
    expect(component).toContain('accountSummary(forecasts[90],row.accountId)');
    expect(target).toContain('.planning-account-sparkline{width:100%;height:38px;align-self:center;overflow:visible}');
  });

  it('uses forecast-state semantics instead of arbitrary list-index tones',()=>{
    expect(component).toContain("type AccountForecastState='negative'|'low'|'declining'|'growing'|'stable'");
    expect(component).toContain('data-forecast-state={state}');
    expect(component).toContain("data-forecast-priority={state==='stable'?'quiet':'material'}");
    expect(component).not.toContain('data-tone={index%4}');
    expect(target).toContain('[data-forecast-state="negative"]');
    expect(target).toContain('[data-forecast-state="growing"]');
    expect(target).toContain('[data-forecast-priority="quiet"]');
  });

  it('removes the false account-card chevron and keeps state communication non-interactive',()=>{
    expect(component).not.toContain('ChevronRight');
    expect(component).toContain('<span className="planning-account-state">{accountStateLabel[state]}</span>');
  });

  it('places forecast assumptions next to the top control and scrolls them into view when opened',()=>{
    const forecast=component.indexOf('planning-approved-forecast');
    const details=component.indexOf('planning-approved-details planning-approved-details-nearby');
    const scheduled=component.indexOf('planning-approved-scheduled');
    expect(forecast).toBeGreaterThanOrEqual(0);
    expect(details).toBeGreaterThan(forecast);
    expect(scheduled).toBeGreaterThan(details);
    expect(component).toContain("scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})");
  });

  it('reproduces compact-desktop last-row scroll and action-menu clipping using browser geometry',()=>{
    const qa=readFileSync(new URL('../scripts/planning-forecast-qa.mjs',import.meta.url),'utf8');
    expect(qa).toContain("await navigate('extreme',1100,720)");
    expect(qa).toContain("Math.abs(scroller.scrollTop-max)<=1");
    expect(qa).toContain('planning-scheduled-last-row-menu-1100');
    expect(qa).toContain('planning-forecast-extreme-compact-desktop');
    expect(qa).toContain('compactForecast.numbersFit');
    expect(component).toContain('onToggle={event=>placeScheduledMenu(event.currentTarget)}');
    expect(component).toContain('Math.min(document.documentElement.clientHeight,bounds.bottom)');
    expect(component).toContain('popup.style.maxHeight=');
    expect(target).toContain('.planning-forecast-summary{grid-template-columns:repeat(3,minmax(0,1fr));padding-inline:12px 10px}');
    expect(qa).toContain('scroller.scrollIntoView({block:');
    expect(qa).toContain('popupVisibility.within&&popupVisibility.withinViewport&&popupVisibility.hitInside');
    expect(qa).toContain('last-row action menu must remain visible and clickable');
    expect(qa).toContain('planning-scheduled-first-row-viewport-scrolled');
    expect(qa).toContain('scrolling the constrained Planning menu keeps page and table in place');
  });

  it('exposes a named keyboard-scrollable scheduled list and distinguishes projections from bookings',()=>{
    const qa=readFileSync(new URL('../scripts/planning-forecast-qa.mjs',import.meta.url),'utf8');
    const mobile=readFileSync(new URL('../src/pages/PlanningPage.tsx',import.meta.url),'utf8');
    expect(component).toContain('className="planning-approved-table-wrap" role="region" aria-labelledby="planning-approved-scheduled-title" tabIndex={0}');
    expect(component).toContain('name="Προβλεπόμενη ρευστότητα"');
    expect(component).toContain('οι εκτιμήσεις παγίων δεν είναι καταχωρισμένες πληρωμές');
    const presentation=readFileSync(new URL('../src/lib/forecastPresentation.ts',import.meta.url),'utf8');
    expect(presentation).toContain('Καταχωρισμένο · μελλοντική ημερομηνία');
    expect(presentation).toContain('counts.dated_event');
    expect(presentation).toContain('event.date>asOf');
    expect(presentation).toContain('event.id===item.completedEventId');
    expect(component).toContain('forecastSourceSummary(forecasts[90].sourceCounts)');
    expect(mobile).toContain('forecastSourceSummary(forecast.sourceCounts)');
    expect(component).toContain('completedScheduledDescription(data,item,asOf)');
    expect(mobile).toContain('completedScheduledDescription(data,item,asOf)');
    expect(qa).toContain('physical wheel reaches earlier scheduled rows');
    expect(qa).toContain('mobile pending expansion focuses first newly available row');
    expect(qa).toContain('keyboard End reaches final scheduled row');
  });

  it('allocates axis width from formatted cash values so large negative signs stay inside the chart',()=>{
    const qa=readFileSync(new URL('../scripts/planning-forecast-qa.mjs',import.meta.url),'utf8');
    expect(component).toContain('const portfolioAxisWidth=Math.max(82');
    expect(component).toContain('money.format(point.portfolio).length');
    expect(component).toContain('<YAxis width={portfolioAxisWidth} tickFormatter={value=>money.format(Number(value))}');
    expect(component).not.toContain('<YAxis width={82} tickFormatter={value=>money.format(Number(value))}');
    expect(qa).toContain('1100px extreme negative portfolio axis must retain visible minus signs without clipping');
    expect(qa).toContain('tick.left>=negativeAxis.rootLeft+8');
    expect(qa).toContain("root.querySelectorAll('svg text')");
    expect(qa).toContain("includes('€')");
  });

  it('keeps actual Planning heading and dense data readable instead of substituting tiny pseudo text',()=>{
    expect(refinement).not.toMatch(/\.page-heading.*::(?:before|after)/);
    expect(refinement).not.toMatch(/font-size:[789](?:\.\d+)?px/);
    expect(refinement).toContain('.planning-approved-table{font-size:var(--ux-dense-data-size)}');
    expect(target).toContain('overflow-wrap:anywhere;font-variant-numeric:tabular-nums');
    expect(readFileSync(new URL('../scripts/planning-forecast-qa.mjs',import.meta.url),'utf8')).toContain('Planning actual Greek heading, description and dense table follow large text roles');
  });

  it('keeps a bounded four-column desktop account rhythm and readable horizon typography',()=>{
    expect(target).toContain('grid-template-columns:repeat(4,minmax(0,1fr))');
    expect(target).toContain('width:min(100%,1320px)');
    expect(target).not.toContain('repeat(auto-fit,minmax(190px,1fr))');
    expect(refinement).toContain('.planning-account-horizons small{font-size:var(--ux-dense-label-size)}');
    expect(refinement).toContain('.planning-account-horizons b{font-size:var(--ux-dense-data-size)}');
    expect(refinement).not.toContain('.planning-account-horizons small{font-size:7px}');
    expect(target).toContain('color:var(--text-secondary)');
  });
});
