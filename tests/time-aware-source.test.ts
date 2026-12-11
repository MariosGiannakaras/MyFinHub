import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/pages/DashboardPage.tsx', import.meta.url), 'utf8');
const planning = readFileSync(new URL('../src/pages/PlanningPage.tsx', import.meta.url), 'utf8');
const planningStyles = readFileSync(new URL('../src/styles/planning-forecast-workspace.css', import.meta.url), 'utf8');
const runner = readFileSync(new URL('../scripts/run-rendered-qa.mjs', import.meta.url), 'utf8');
const qa = readFileSync(new URL('../src/qa.tsx', import.meta.url), 'utf8');

describe('time-aware product integration', () => {
  it('owns a dedicated Planning route in production and synthetic QA', () => {
    expect(shell).toContain("'planning'");
    expect(shell).toContain("label:'Προγραμματισμός'");
    expect(app).toMatch(/page\s*===\s*'planning'/);
    expect(qa).toContain("planning:'Προγραμματισμός & πρόβλεψη ρευστότητας'");
  });

  it('posts scheduled completion and lifecycle updates only after an exact finance receipt', () => {
    expect(app).toMatch(/const\s+completeScheduled\s*=\s*\([^)]*\)\s*=>\s*finance\.updateDurably\(\s*\(current\)\s*=>\s*\{[^]*scheduled:[^]*events:/);
    expect(app).toContain('const upsertScheduled = (item: ScheduledTransaction,expectedUpdatedAt:string|null) => finance.updateDurably');
    expect(planning).toContain('await onCompleteScheduled(completed, event,complete.updatedAt)');
    expect(planning).toContain('await onUpsertScheduled(item,draft.expectedUpdatedAt??null)');
    expect(planning).toContain('await onUpsertScheduled(next,item.updatedAt)');
    expect(planning).toContain('busy={saving} error={lifecycleError}');
    expect(planning).toContain('aria-busy={saving||undefined}');
    expect(qa).toContain("params.get('scheduled-save-failure')==='1'");
    expect(qa).toContain('onCompleteScheduled={completeScheduledDurably}');
    const planningQa=readFileSync(new URL('../scripts/planning-forecast-qa.mjs',import.meta.url),'utf8');
    expect(planningQa).toContain('planning-scheduled-create-receipt-failure-mobile');
    expect(planningQa).toContain('planning-scheduled-complete-receipt-failure-desktop');
    expect(planningQa).toContain('planning-scheduled-skip-receipt-pending-mobile');
  });

  it('keeps scheduled receipts, failed writes, conflicts and one-event lifecycle in the canonical boundary (#649 I12.04)',()=>{
    const finance=readFileSync(new URL('../src/hooks/useFinance.ts',import.meta.url),'utf8');
    const scheduled=readFileSync(new URL('../src/lib/scheduled.ts',import.meta.url),'utf8');
    const quick=readFileSync(new URL('../src/components/ContextualQuickAdd.tsx',import.meta.url),'utf8');
    const mutation=app.slice(app.indexOf('const upsertScheduled ='),app.indexOf('const upsertBudget='));
    expect(mutation).toContain('finance.updateDurably');
    expect(mutation).toContain('assertScheduledWrite(current,item,expectedUpdatedAt,event)');
    expect(qa).toContain('assertScheduledWrite(current,item,expectedUpdatedAt,event)');
    expect(quick).toContain("await onCompleteScheduled(transitionScheduled(scheduled,'completed',event.id),event,scheduled.updatedAt)");
    expect(mutation).toContain('const nextEvent=applyTransactionRules(current,event)');
    expect(mutation).toContain('scheduled: [...scheduled.filter((existing) => existing.id !== item.id), item]');
    expect(mutation).toContain('events: [...events.filter((existing) => existing.id !== nextEvent.id), nextEvent]');
    expect(scheduled).toContain("if (item.status !== 'pending') throw new Error");
    expect(quick).toContain("context.mode==='scheduled'");
    expect(quick).toContain('onCompleteScheduled');
    expect(planning).toContain("await onCompleteScheduled(completed, event,complete.updatedAt)");
    expect(planning).toContain("await onUpsertScheduled(next,item.updatedAt)");
    expect(planning).toContain("catch(cause){if(writeInFlight.current&&!financeWriteDefinitelyRejected(cause))");
    expect(planning).toContain("catch (cause) { if(writeInFlight.current&&!financeWriteDefinitelyRejected(cause))");
    expect(finance).toContain('const updateDurably=useCallback(async(recipe:');
    expect(finance).toContain("throw new Error('Επαναφόρτωσε πριν αποθηκεύσεις.')");
    expect(finance).toContain("setCurrentSaveState('conflict')");
    expect(qa).toContain("params.get('scheduled-save-failure')==='1'");
    expect(qa).toContain("params.get('scheduled-save-pending')==='1'");
    expect(qa).toContain('onCompleteScheduled={completeScheduledDurably}');
  });

  it('keeps deterministic forecast language and an accessible text alternative', () => {
    expect(planning).toContain('ντετερμινιστική προβολή');
    expect(planning).toContain('Πρόβλεψη σε κείμενο');
    expect(planning).toContain('Οι εσωτερικές μεταφορές');
  });

  it('surfaces scheduled items on Dashboard without replacing actual transaction entry', () => {
    const presentation=readFileSync(new URL('../src/lib/forecastPresentation.ts',import.meta.url),'utf8');
    expect(dashboard).toContain('group:upcomingPaymentGroup(item)');
    expect(presentation).toContain("if(item.source==='recurring')");
    expect(presentation).toContain("if(item.source==='loan')return 'Δόσεις / Δάνεια'");
    expect(presentation).toContain("item.source==='dated_event'?'Καταχωρισμένα':'Προγραμματισμένα'");
    expect(dashboard).toContain('dashboardAttentionProjection(data,asOf)');
    expect(dashboard).toContain('return forecast.movements.filter');
    expect(dashboard).toContain('onPlanning');
    expect(dashboard).toContain('Νέα κίνηση');
  });

  it('keeps mobile Planning tooltip actions on the real shared Tooltip wrapper and at least 44px', () => {
    expect(planningStyles).toContain('.scheduled-actions .app-tooltip>button');
    expect(planningStyles).not.toContain('.scheduled-actions .tooltip-trigger>button');
    expect(planningStyles).toMatch(/\.scheduled-actions \.app-tooltip>button\{width:44px;height:44px;min-width:44px;min-height:44px/);
  });

  it('runs the dedicated planning lifecycle browser suite in the rendered QA chain', () => {
    expect(runner).toContain('scripts/planning-forecast-qa.mjs');
  });
});