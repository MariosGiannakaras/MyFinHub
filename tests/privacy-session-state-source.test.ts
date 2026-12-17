import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const dashboard=readFileSync(new URL('../src/pages/DashboardPage.tsx',import.meta.url),'utf8');
const lending=readFileSync(new URL('../src/pages/LendingPage.tsx',import.meta.url),'utf8');
const reports=readFileSync(new URL('../src/pages/ReportsPage.tsx',import.meta.url),'utf8');
const attention=readFileSync(new URL('../src/pages/AttentionPage.tsx',import.meta.url),'utf8');
const transactions=readFileSync(new URL('../src/pages/TransactionsPage.tsx',import.meta.url),'utf8');
const savings=readFileSync(new URL('../src/pages/SavingsPage.tsx',import.meta.url),'utf8');
const loans=readFileSync(new URL('../src/pages/LoansPage.tsx',import.meta.url),'utf8');
const toggle=readFileSync(new URL('../src/components/MoneyVisibilityToggle.tsx',import.meta.url),'utf8');
const planning=readFileSync(new URL('../src/pages/PlanningPage.tsx',import.meta.url),'utf8');
const cards=readFileSync(new URL('../src/pages/CardsPage.tsx',import.meta.url),'utf8');
const credit=readFileSync(new URL('../src/pages/CreditCardPage.tsx',import.meta.url),'utf8');
const settings=readFileSync(new URL('../src/pages/SettingsPage.tsx',import.meta.url),'utf8');
const recurring=readFileSync(new URL('../src/pages/RecurringPage.tsx',import.meta.url),'utf8');
const qa=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');

describe('shared session privacy contract',()=>{
  it('owns one non-persisted visibility state in the app and passes it to every sensitive surface',()=>{
    expect(app).toContain('const [privacyVisible,setPrivacyVisible]=useState(false)');
    for(const surface of ['DashboardPage','LendingPage','ReportsPage','AttentionPage','RecurringPage','TransactionsPage','SavingsPage','LoansPage','PlanningPage','CardsPage','CreditCardPage','SettingsPage']){
      const tagStart=app.indexOf('<'+surface);
      expect(tagStart).toBeGreaterThan(-1);
      const tagEnd=app.indexOf('/>',tagStart);
      const tag=app.slice(tagStart,tagEnd+2);
      expect(tag).toContain('privacyVisible={privacyVisible}');
      expect(tag).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
    }
    expect(app).not.toContain('settings:{...current.state.settings,privacyVisible');
  });

  it('makes the migrated page toggles consume the shared prop rather than local privacy state',()=>{
    for(const source of [dashboard,lending,reports,attention,recurring,transactions,savings,loans,planning,cards,credit,settings]){
      expect(source).toContain('privacyVisible');
      expect(source).toContain('onPrivacyVisibleChange');
      expect(source).not.toMatch(/useState\([^\n]*privacy/i);
    }
  });

  it('masks Dashboard money across primary, secondary, activity, summary and category surfaces (#649 I04.02)',()=>{
    expect(dashboard).toContain("data-balance-visibility={privacyVisible?'visible':'masked'}");
    expect(dashboard).toContain('privacyMoney(balances[account.id]??0)');
    expect(dashboard).toContain("privacyVisible?movementAmountLabel(item):'•••••• €'");
    expect(dashboard).toContain('privacyMoney(flow.income)');
    expect(dashboard).toContain('privacyMoney(flow.expense)');
    expect(dashboard).toContain('privacyMoney(category.value)');
    expect(dashboard).toContain('dashboard-private-chart-placeholder');
    // Approved relative balance chart remains visible; numeric aria text
    // is emitted only while explicitly revealed.
    expect(dashboard).toContain('privacyVisible?`Τελικό υπόλοιπο');
  });

  it('masks actual and estimated recurring payments in the shared session',()=>{
    expect(recurring).toContain("privacyVisible?money.format(amount):'••••••\\u00a0€'");
    expect(recurring).toContain('privacyMoney(payment.amount)');
    expect(recurring).toContain('privacyMoney(lastPayment.amount)');
    expect(recurring).toContain('privacyMoney(item.amount)');
    expect(recurring).toContain('privacyVisible={privacyVisible} onPayLoan');
  });

  it('masks structured transaction amounts, running balances, allocations and both nested disclosures',()=>{
    expect(toggle).toContain('aria-pressed={visible}');
    expect(toggle).toContain('onChange(!visible)');
    expect(transactions).toContain('privacyMoney(r.amount)');
    expect(transactions).toContain('privacyMoney(balance)');
    expect(transactions).toContain('privacyMoney(rowBalance(selected) as number)');
    expect(transactions).toContain('privacyMoney(amount)');
    expect(transactions).toContain('privacyVisible?expenseMoneyLabel(flow.expense)');
    expect(transactions).toContain('privacyVisible?signedNetMoneyLabel(flow.net)');
    expect(transactions).toContain('privacyVisible?monthComparisonLabel');
    expect(transactions).toContain('<SharedPurchaseDetails privacyVisible={privacyVisible}');
    expect(transactions).toContain('<TransactionSplitDetails privacyVisible={privacyVisible}');
    const shared=readFileSync(new URL('../src/components/SharedPurchaseDetails.tsx',import.meta.url),'utf8');
    const split=readFileSync(new URL('../src/components/TransactionSplitDetails.tsx',import.meta.url),'utf8');
    expect(shared).toContain('privacyMoney(grossAmount)');
    expect(shared).toContain('privacyMoney(linkedRemaining)');
    expect(split).toContain("privacyVisible?money.format(part.amount):'•••••• €'");
  });

  it('masks Savings and Loan summaries, including chart and goal-projection output',()=>{
    for(const source of [transactions,savings,loans])expect(source).toContain('<MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}');
    expect(savings).toContain('<AnimatedAmount hidden={!privacyVisible} value={flow.saving}');
    const guardedTrend=savings.match(/\{privacyVisible\?<>\s*<article className="savings-trend-card">([\s\S]*?)<\/article>\s*<\/>:null\}/)?.[1];
    // Both numeric axis geometry and the percentage legend must be unmounted
    // while masked; neither can move outside the privacy conditional.
    expect(guardedTrend).toContain('<svg className="savings-trend-chart"');
    expect(guardedTrend).toContain('className="savings-chart-legend"');
    expect(guardedTrend).toContain('formatFinanceAxisEuro(tick)');
    expect(guardedTrend).toContain('Math.round(target*100)');
    expect(savings.match(/className="savings-trend-chart"/g)).toHaveLength(1);
    expect(savings.match(/className="savings-chart-legend"/g)).toHaveLength(1);
    expect(savings).toContain('{!privacyVisible?<div className="empty-state empty-state--compact" role="note">Η εξέλιξη ποσών είναι κρυφή.</div>:null}');
    expect(savings).toContain('<SavingsGoalProjectionPanel privacyVisible={privacyVisible}');
    const projection=readFileSync(new URL('../src/components/SavingsGoalProjectionPanel.tsx',import.meta.url),'utf8');
    expect(projection).toContain('privacyMoney(projection.sharedSavingsBalance)');
    expect(projection).toContain('privacyMoney(scenario.totalAtDeadline)');
    expect(loans).toContain('<AnimatedAmount hidden={!privacyVisible} value={outstanding}');
    expect(loans).toContain('<AnimatedAmount hidden={!privacyVisible} value={principal.principal}');
    for(const surface of ['TransactionsPage','SavingsPage','LoansPage']){
      const tag=qa.slice(qa.indexOf('<'+surface),qa.indexOf('/>',qa.indexOf('<'+surface)));
      expect(tag).toContain('privacyVisible={privacyVisible}');
      expect(tag).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
    }
  });

  it('uses the same visibility state across every routed finance page and nested display',()=>{
    for(const source of [planning,cards,credit,settings,reports])expect(source).toContain('<MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}');
    for(const surface of ['PlanningPage','CardsPage','CreditCardPage','SettingsPage']){
      const tag=qa.slice(qa.indexOf('<'+surface),qa.indexOf('/>',qa.indexOf('<'+surface)));
      expect(tag).toContain('privacyVisible={privacyVisible}');
      expect(tag).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
    }
    const desktop=readFileSync(new URL('../src/components/PlanningApprovedDesktop.tsx',import.meta.url),'utf8');
    const scenario=readFileSync(new URL('../src/components/ForecastScenarioPanel.tsx',import.meta.url),'utf8');
    expect(planning).toContain('<PlanningApprovedDesktop privacyVisible={privacyVisible}');
    expect(planning).toContain('<ForecastScenarioPanel privacyVisible={privacyVisible}');
    expect(planning).toContain('{privacyVisible?<ResponsiveContainer');
    expect(desktop).toContain('{privacyVisible?<ResponsiveContainer');
    expect(desktop).toContain('{privacyVisible?<svg className="planning-account-sparkline"');
    expect(scenario).toContain('privacyMoney(scenario.projectedPortfolio)');
    expect(cards).toContain('privacyMoney(Math.abs(row.amount))');
    expect(credit).toContain('<AnimatedAmount hidden={!privacyVisible} value={debt}');
    expect(credit).toContain('privacyMoney(primaryStatement.remaining)');
    expect(credit).toContain("{privacyVisible?`${Math.round(usage)}%`:'•••%'}");
    expect(credit).toContain('{privacyVisible?<div className={`credit-usage');
    expect(credit).toContain('{privacyVisible&&overLimit?<small');
    expect(settings).toContain('<TransactionRulesWorkspace privacyVisible={privacyVisible}');
    expect(reports).toContain('<BudgetRuleSettings privacyVisible={privacyVisible}');
    expect(reports).toContain('{privacyVisible?<ResponsiveContainer');
    expect(reports).toContain('privacyMoney(row.income)');
  });

  it('masks every financial position amount on both reporting routes',()=>{
    const position=readFileSync(new URL('../src/components/FinancialPositionSummary.tsx',import.meta.url),'utf8');
    for(const source of [dashboard,reports])expect(source).toContain('<FinancialPositionSummary data={data} asOf={periodEndDate} privacyVisible={privacyVisible}/>');
    expect(position).toContain("privacyVisible?money.format(value):'•••••• €'");
    for(const field of ['available','assets','receivables','knownLiabilities','creditDebt','externalPrincipal','knownSubtotal'])expect(position).toContain(`amount(position.${field})`);
    expect(position).toContain('Καθαρή περιουσία · γνωστό μέρος');
    for(const source of [position,readFileSync(new URL('../src/components/ExpenseAnalysisPanel.tsx',import.meta.url),'utf8')]){
      const grid=source.slice(source.indexOf('<dl className="financial-position-grid">'),source.indexOf('</dl>'));
      expect(grid).not.toContain('</dd><small>');
      expect(grid).toContain('</dd><dd><small>');
    }
    const charts=readFileSync(new URL('../src/components/DashboardRecharts.tsx',import.meta.url),'utf8');
    expect(charts.match(/<Pie rootTabIndex=\{\-1\}/g)).toHaveLength(2);
    expect(dashboard).toContain('{privacyVisible?<AccountBalanceChart series={series}');
    expect(dashboard).toContain('{privacyVisible?<Sparkline');
    expect(reports).toContain('style={privacyVisible?{background:categoryDonutBackground}:undefined}');
    expect(reports).toContain('className="report-account-bar">{privacyVisible?<i');
    expect(reports).toContain('privacyPercent(row.ratio)');
  });

  it('resets through the established session and lock unmount boundaries',()=>{
    const gate=readFileSync(new URL('../src/components/DesktopAppLockGate.tsx',import.meta.url),'utf8');
    expect(gate).toContain("const underlay=phase==='unlocked'");
    expect(gate).toContain('<div className="desktop-app-lock-underlay">{children}</div>');
    expect(app).toContain("if (session.state !== 'authenticated') return <LoginScreen");
    expect(app).toContain('const [privacyVisible,setPrivacyVisible]=useState(false)');
  });

  it('keeps the rendered QA harness on the same shared-state contract',()=>{
    expect(qa).toContain('const [privacyVisible,setPrivacyVisible]=useState(false)');
    expect(qa).toContain('privacyVisible={privacyVisible}');
    expect(qa).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
    const attentionTag=qa.slice(qa.indexOf('<AttentionPage'),qa.indexOf('/>',qa.indexOf('<AttentionPage')));
    expect(attentionTag).toContain('privacyVisible={privacyVisible}');
    const recurringTag=qa.slice(qa.indexOf('<RecurringPage'),qa.indexOf('/>',qa.indexOf('<RecurringPage')));
    expect(recurringTag).toContain('privacyVisible={privacyVisible}');
    expect(recurringTag).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
    const browser=readFileSync(new URL('../scripts/real-stack-browser-e2e.ts',import.meta.url),'utf8');
    expect(browser).toContain('stage shared-session-privacy');
    expect(browser).toContain('await waitPrivacy(page,visible)');
    expect(browser).toContain("route.getAttribute('data-workspace-page')===page");
    expect(browser).toContain('Cannot find context with specified id');
    expect(browser).toContain('These are read-only readiness predicates, not action retries.');
    const shell=readFileSync(new URL('../src/components/AppShell.tsx',import.meta.url),'utf8');
    expect(shell).toContain('data-workspace-page={page}');
    const webkit=readFileSync(new URL('../scripts/webkit-smoke.mjs',import.meta.url),'utf8');
    const html=readFileSync(new URL('../qa.html',import.meta.url),'utf8');
    expect(html).toContain("params.get('qaPrivacy')!=='masked'");
    expect(webkit.match(/qaPrivacy=masked/g)).toHaveLength(2);
    expect(readFileSync(new URL('../scripts/shell-dashboard-hierarchy-qa.mjs',import.meta.url),'utf8')).toContain("qaPrivacy:'masked'");
    expect(webkit).toContain('masked Reports does not render financial plots');
    expect(webkit).toContain("await page.locator('.report-chart-frame .recharts-surface').nth(1).waitFor()");
    expect(webkit.match(/await revealReports\(page\)/g)).toHaveLength(2);
    expect(browser).toContain("await waitPrivacy('settings',false)");
    expect(browser).toContain('Privacy toggles or read-only navigation changed finance revision.');
    expect(browser).toContain('logout retires revealed finance workspace');
    expect(browser).toContain("await waitPrivacy('transactions',false)");
    expect(readFileSync(new URL('../scripts/ui-ux-hardening-qa.mjs',import.meta.url),'utf8')).toContain('lock remount resets revealed visibility');
  });
});
