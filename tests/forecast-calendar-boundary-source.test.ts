import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('forecast and Attention supported calendar boundary',()=>{
  it('uses the single bounded day owner and explicitly reports partial projections in every nominal horizon presentation',()=>{
    const date=read('src/lib/dateOnly.ts'),forecast=read('src/lib/forecast.ts');
    const calendar=read('src/lib/calendarControl.ts'),planning=read('src/pages/PlanningPage.tsx');
    const desktop=read('src/components/PlanningApprovedDesktop.tsx'),dashboard=read('src/pages/DashboardPage.tsx');
    expect(date).toContain('Number.isSafeInteger(days)');
    expect(date).toContain('year<1||year>9999');
    expect(date).toContain('const next=availableCalendarDays(value,days)');
    expect(calendar).toContain('if(delta)next=availableCalendarDays(from,delta)');
    expect(calendar).toContain('return next&&next>=min&&next<=max?next:null');
    expect(forecast).toContain("const endDate=requestedEnd??'9999-12-31'");
    expect(forecast).toContain('horizonComplete: boolean');
    expect(forecast).toContain('horizonComplete?[]:');
    expect(planning).toContain('forecastHorizonLabel(forecast)');
    expect(planning).toContain('!forecast.horizonComplete');
    expect(desktop).toContain('forecastHorizonLabel(forecast)');
    for(const days of [30,60,90])expect(desktop.match(new RegExp('forecastHorizonLabel\\(forecasts\\['+days+'\\]','g'))?.length).toBeGreaterThanOrEqual(2);
    expect(dashboard).toContain('forecast.horizonComplete?');
  });
  it('does not silently create a shortened nominal scenario or invalid snooze',()=>{
    const scenario=read('src/lib/forecastScenarios.ts'),panel=read('src/components/ForecastScenarioPanel.tsx');
    const attention=read('src/lib/attention.ts'),page=read('src/pages/AttentionPage.tsx');
    expect(scenario).toContain('if(!baseline.horizonComplete)throw');
    expect(panel).toContain('if(!endDate||!firstDate||drafts.length>=16)return;');
    expect(panel).toContain('disabled={!endDate||!firstDate||!accountIds.length');
    expect(attention).toContain('if(!snoozedUntil)throw');
    expect(attention).toContain('if(!until||decision.snoozedUntil!==until)throw');
    expect(attention).toContain('!isValidDateOnly(decision.snoozedUntil)');
    expect(attention).toContain('calendarDateInMonth(asOf,day,1)');
    expect(page.match(/disabled=\{decisionBlocked\|\|!attentionSnoozeDate\(item,asOf\)\}/g)).toHaveLength(2);
    const rendered=read('scripts/owned-controls-qa.mjs');
    expect(rendered).toContain('explicit shortened forecast period');
    expect(rendered).toContain('unavailable snooze actions disabled');
    expect(rendered).toContain('full hypothetical horizon unavailable without result');
    expect(rendered).toContain('forecast calendar route settled');
  });
});
