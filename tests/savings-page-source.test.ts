import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source=readFileSync(new URL('../src/pages/SavingsPage.tsx',import.meta.url),'utf8');
const contextual=readFileSync(new URL('../src/components/ContextualQuickAdd.tsx',import.meta.url),'utf8');
const genericQuick=readFileSync(new URL('../src/components/QuickAdd.tsx',import.meta.url),'utf8');
const loans=readFileSync(new URL('../src/pages/LoansPage.tsx',import.meta.url),'utf8');
const ledger=readFileSync(new URL('../src/lib/ledgerFoundations.ts',import.meta.url),'utf8');
const selection=readFileSync(new URL('../src/lib/accountSelection.ts',import.meta.url),'utf8');
const accountSemantics=readFileSync(new URL('../src/lib/accountSemantics.ts',import.meta.url),'utf8');
const commandSearch=readFileSync(new URL('../src/lib/commandSearch.ts',import.meta.url),'utf8');
const dashboard=readFileSync(new URL('../src/pages/DashboardPage.tsx',import.meta.url),'utf8');
const domain=readFileSync(new URL('../src/lib/domain.ts',import.meta.url),'utf8');
const composition=readFileSync(new URL('../src/styles/savings-desktop-composition.css',import.meta.url),'utf8');
const functionalQa=readFileSync(new URL('../scripts/completion-functional-crud-qa.mjs',import.meta.url),'utf8');
const remediationQa=readFileSync(new URL('../scripts/savings-remediation-qa.mjs',import.meta.url),'utf8');
const approvedFixture=readFileSync(new URL('../src/qaApprovedDashboardFixture.ts',import.meta.url),'utf8');

describe('Savings page action hierarchy',()=>{
  it('keeps Savings history comments and source labels in a wrapping shared lane',()=>{
    const history=readFileSync(new URL('../src/styles/savings-workflow-history.css',import.meta.url),'utf8');
    expect(history).toContain('.saving-history>div{display:grid;grid-template-columns:max-content minmax(0,1fr) max-content;');
    const mobile=readFileSync(new URL('../src/styles/mobile-finance-domain-layouts.css',import.meta.url),'utf8');
    expect(composition).not.toContain('.savings-recent-compact .saving-history>div{grid-template-columns:');
    expect(mobile).not.toContain('.saving-history>div{grid-template-columns:');
    expect(remediationQa).toContain('dateText.contained&&amountText.contained&&c.left-dateText.right>=4&&amountText.left-c.right>=4');
    expect(history).toContain('.saving-history>div>div{display:grid;gap:2px;overflow-wrap:anywhere}');
    expect(history).toContain('.saving-history small{font-size:9.5px;color:var(--muted)}');
    expect(history).not.toContain('.saving-history small{font-size:9.5px;color:var(--muted);white-space:nowrap');
    expect(remediationQa).toContain('Savings history full label geometry');
    expect(remediationQa).toContain('Savings privacy does not change history identity or label');
  });
  it('renders the actionable savings choices before monthly reporting',()=>{
    const actions=source.indexOf('className="savings-action-section"');
    const hero=source.indexOf('className="savings-hero surface-raised"');
    expect(actions).toBeGreaterThan(-1);
    expect(hero).toBeGreaterThan(actions);
    expect(source).toContain('Πώς θέλεις να αποταμιεύσεις;');
    expect(source).toContain('aria-label={`Νέα αποταμίευση: ${action.title}`}');
  });

  it('makes both direct Savings entry modes receipt-aware without changing manual Quick Entry routing',()=>{
    const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');
    const browser=readFileSync(new URL('../scripts/budget-rules-qa.mjs',import.meta.url),'utf8');
    expect(app).toContain('onCreate={addEventDurably} onQuickAdd={openSpecial}');
    expect(qa).toContain('onCreate={addEventDurably} onQuickAdd={openSpecial}');
    expect(source).toContain('entrySavingRef.current=true;setEntryBusy(true);setError');
    expect(source).toContain('await onCreate(event)');
    expect(source).toContain('aria-busy={entryBusy||undefined}');
    expect(source).toContain('inert={entryBusy}');
    expect(source).toContain('disabled={entryBusy} onClick={close}');
    expect(browser).toContain('savings-pay-save-durable-rejected-mobile');
    expect(browser).toContain('savings-complex-durable-pending-desktop');
  });

  it('keeps user comments empty by default and source metadata separate',()=>{
    expect(source).toContain("note:'',savingSource:'manual_transfer'");
    expect(source).toContain("setNote('')");
    expect(source).not.toContain("setNote(next==='pay_and_save'");
    expect(source).toContain('savingsHistoryPresentation(row)');
    expect(source).toContain('Τύπος: ${presentation.sourceLabel}');
  });

  it('uses semantic savings metadata and the shared dense readability contract',()=>{
    expect(source).toContain('const savingsAccounts=accounts.filter(isSavingsAccount)');
    expect(contextual).toContain('const savingsTargets=accounts.filter(isSavingsAccount)');
    expect(contextual).toContain('const savingsSources=accounts.filter(isSavingContributionSource)');
    expect(source).toContain('const sourceAccounts=accounts.filter(isSavingContributionSource)');
    expect(source).toContain('savingContributionDraftError(data,{fromAccountId:from,toAccountId:to,amount:numeric})');
    expect(accountSemantics).toContain("account.bankAccountCategory==='savings'");
    expect(selection).toContain("export { isSavingsAccount } from './accountSemantics.js'");
    expect(domain).toContain("import { isSavingsAccount } from './accountSemantics.js'");
    expect(commandSearch).toContain('const savings=isSavingsAccount(account)');
    expect(dashboard).toContain('const savingsAccounts=accounts.filter(isSavingsAccount)');
    expect(genericQuick).toContain('savingContributionDraftError(data,');
    expect(genericQuick).toContain('const savingSources=accounts.filter(isSavingContributionSource)');
    expect(genericQuick).toContain("accountOptions(from,kind==='withdrawal'?withdrawal.sources:kind==='saving_cash_offset'?savingSources:cashExchange?.sources??accounts)");
    expect(genericQuick).toContain("accountOptions(to,kind==='withdrawal'?withdrawal.targets:kind==='saving_cash_offset'?savingTargets:cashExchange?.targets??accounts)");
    expect(genericQuick).toContain("initial?.kind==='saving_cash_offset'");
    expect(loans).toContain('const savingsAccounts=accounts.filter(isSavingsAccount)');
    expect(loans).toContain('const selfLoanDestinations=accounts.filter(account=>!isSavingsAccount(account))');
    expect(ledger).toContain('defaultSavingContributionPair(data:FinanceData)');
    const budgetRulesQa=readFileSync(new URL('../scripts/budget-rules-qa.mjs',import.meta.url),'utf8');
    const qaWorkspace=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');
    expect(qaWorkspace).toContain("params.get('state')==='savings-no-operating-bank'");
    expect(budgetRulesQa).toContain('savings-no-operating-bank-rejected-desktop');
    expect(budgetRulesQa).toContain('savings-no-operating-bank-rejected-mobile');
    expect(selection).toContain('const operatingPredicate=(account:Account)=>!isSavingsAccount(account)');
    expect(source).toContain('savingsGoalBalance(data,periodEndDate)');
    expect(source).toContain('accountChoices.dashboardSavings?.id??accountChoices.savings?.id');
    expect(composition).toContain('font-size:var(--ux-dense-data-size)');
    expect(composition).toContain('font-size:var(--ux-dense-label-size)');
  });

  it('adopts the shared money input primitive in the Savings editor',()=>{
    expect(source).toContain("import { MoneyInput } from '../components/MoneyInput'");
    expect(source).toContain('<MoneyInput data-autofocus="true"');
  });

  it('keeps Savings action tones and goal meanings independent of DOM sibling index',()=>{
    expect(source).toContain('data-saving-source={action.source}');
    expect(source).toContain('data-goal-field={field}');
    expect(source).toContain("surface==='desktop'?'sr-only':'savings-goal-label'");
    expect(source).toContain("goalField(surface,'balance',privacyMoney(savingsBalance))");
    expect(source).toContain("goalField(surface,'target',privacyMoney(goal.targetAmount))");
    expect(composition).not.toMatch(/nth-child|nth-of-type/);
    expect(composition).toContain('.savings-action-section{container-type:inline-size}');
    expect(composition).toContain('@container(min-width:780px)');
    expect(composition).toContain('@container savings-workspace (min-width:780px)');
    expect(composition).toContain('.savings-dashboard:not(:has(>.savings-trend-card))');
    expect(source).toContain('empty-state--compact');
    expect(source).toContain('{privacyVisible?<>\n        <article className="savings-trend-card">');
    expect(source).toContain('{breakdown.rows.length?<details data-savings-period-history');
    expect(composition).toContain('[data-saving-source=manual_transfer]');
    expect(composition).toContain('[data-saving-source=cash_offset]');
    expect(composition).toContain('font-variant-numeric:tabular-nums');
    expect(remediationQa).toContain('Savings action identity survives sibling reorder');
    expect(remediationQa).toContain('Savings goal meanings remain actual text after sibling reorder');
  });

  it('keeps the intermediate/200%-equivalent Savings layout shrink-safe',()=>{
    expect(composition).toContain('@media (min-width:681px) and (max-width:820px)');
    expect(composition).toContain('grid-template-columns:minmax(150px,180px) minmax(0,1fr)');
    expect(composition).toContain('.saving-route>span{min-width:0;max-width:100%;overflow:hidden}');
    expect(composition).toContain('text-overflow:ellipsis;white-space:nowrap');
  });

  it('drives manual Savings transfer through the production contextual Quick Entry flow',()=>{
    expect(functionalQa).toContain("document.querySelector('#context-quick-title')?.textContent?.includes('Μεταφορά στην αποταμίευση')");
    expect(functionalQa).toContain("document.querySelectorAll('.contextual-quick-modal input[role=combobox]')");
    expect(functionalQa).toContain("await setByLabel('Σχόλιο','QA Audit Saving')");
    expect(functionalQa).toContain("await clickText('.contextual-quick-modal button','Καταχώριση')");
    expect(functionalQa).toContain("savingsAfter.recent.includes('Μεταφορά στην αποταμίευση')");
  });


  it('uses truthful selected-period wording instead of hard-coding the current month',()=>{
    expect(source).toContain("const selectedMonthIsCurrent=month===asOf.slice(0,7)");
    expect(source).toContain("const selectedPeriodHeading=selectedMonthIsCurrent?'Αυτός ο μήνας':selectedMonthLabel");
    expect(source).toContain('<h2>{selectedPeriodHeading}</h2>');
    expect(source).toContain("selectedMonthIsCurrent?'ΑΥΤΟΣ Ο ΜΗΝΑΣ':selectedMonthLabel.toLocaleUpperCase('el-GR')");
  });

  it('shares desktop width and reserves the real axis label gutter',()=>{
    expect(readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8')).toContain('@media(min-width:1100px){.savings-page,.recurring-approved-page{width:min(100%,1500px);margin-inline:auto}}');
    expect(composition).toContain('grid-template-columns:minmax(0,1fr) minmax(0,1.25fr) minmax(0,.9fr)');
    expect(source).toContain('formatFinanceAxisEuro(tick).length');
    expect(source).toContain('x1={trendLabelGutter}');
    expect(remediationQa).toContain('aligned Savings width and distinct nonoverlapping axis labels');
    expect(source).toContain('parseMoneyInputAmount(goalAmountText)');
    expect(source).toContain('parseMoneyInputAmount(amount)');
    expect(remediationQa).toContain('invalid goal creates no row');
    expect(remediationQa).toContain('aligned mobile Savings width');
    expect(remediationQa).toContain('invalid Savings goal editor visually settled');
    expect(remediationQa).toContain('invalid Savings goal editor has an opaque dialog surface');
    const editorCss=readFileSync(new URL('../src/styles/mobile-finance-domain-layouts.css',import.meta.url),'utf8');
    expect(editorCss).toContain('background:var(--surface-elevated,var(--surface,#fff))!important');
    expect(editorCss).toContain('background:var(--surface-elevated,var(--surface,#fff));padding-bottom:8px');
    expect(editorCss).toContain('linear-gradient(180deg,transparent,var(--surface-elevated,var(--surface,#fff)) 28%)');
    expect(remediationQa).toContain('Savings editor solid theme surface');
    expect(remediationQa).toContain('paint.alpha===255&&paint.headerAlpha===255&&paint.matches');
    expect(remediationQa).toContain('narrow Savings action text and arrow share one readable row');
    const narrowCompletion=readFileSync(new URL('../src/pages/SavingsCompletion.css',import.meta.url),'utf8');
    expect(narrowCompletion).not.toContain('.savings-action strong{width:30px');
    expect(remediationQa).toContain('saved cent-exact Savings goal visible and settled');
  });

  it('masks actual progress values, CSS geometry and accessible values with the shared money visibility state',()=>{
    expect(source).toContain("const privacyPercent=(value:number|null)=>!privacyVisible?'•••%'");
    expect(source).toContain('const rate=flow.income>0?flow.saving/flow.income:null');
    expect(source).toContain('const visibleProgress=privacyVisible?progress:null');
    expect(source).toContain('privacyVisible&&goalProgress!==null?<i style=');
    expect(source).toContain('privacyVisible?<i style={{width:`${personalProgress}%`}}/>:null');
    expect(source).toContain('aria-valuenow={visibleProgress===null?undefined:Math.round(visibleProgress)}');
    expect(source).toContain("'--progress':`${visibleProgress??0}%`");
    expect(remediationQa).toContain('masked Savings contains no numeric progress or geometry');
    expect(remediationQa).toContain('explicit reveal restores actual progress');
  });

  it('uses the selected reporting-period end for balances and personal-goal progress',()=>{
    expect(source).toContain("import { reportingPeriodEndDate } from '../lib/reportingPeriod'");
    expect(source).toContain('const periodEndDate=reportingPeriodEndDate(month,asOf)');
    expect(source).toContain('const balances=accountBalances(data,periodEndDate)');
    expect(source).toContain('const savingsBalance=savingsGoalBalance(data,periodEndDate)');
    expect(source).not.toContain('accountBalances(data,asOf)');
    expect(source).not.toContain('savingsGoalBalance(data,asOf)');
    expect(source).toContain("setDate(asOf)");
    expect(source).toContain('validSavingsGoalDeadline(goalEdit.targetDate,asOf,priorGoal?.targetDate)');
    expect(source).toContain('Η υπάρχουσα προθεσμία έχει παρέλθει');
  });

  it('uses a dedicated approved historical fixture route for Savings evidence',()=>{
    expect(remediationQa).toContain("url.searchParams.set('state','savings-historical')");
    expect(approvedFixture).toContain("params.get('page')==='savings'&&params.get('state')==='savings-historical'");
    expect(approvedFixture).toContain("name:'Ταμείο ασφαλείας'");
    expect(approvedFixture).toContain("date:'2026-07-31'");
  });

  it('proves historical balances and goal progress change and restore in the browser',()=>{
    expect(remediationQa).toContain("savings-selected-period-july");
    expect(remediationQa).toContain("historical Savings route balances change with the selected period end");
    expect(remediationQa).toContain("historical personal-goal balance and progress use the selected period end");
    expect(remediationQa).toContain("Savings current-period balances and goal progress restore after historical browsing");
    expect(remediationQa).toContain('waitForSavingsSnapshot');
    expect(remediationQa).toContain("snapshot.goalBalance===august.goalBalance");
    expect(remediationQa).toContain("snapshot.goalProgress===august.goalProgress");
    expect(remediationQa).toContain('Savings QA values did not settle');
    expect(remediationQa).not.toContain('const restored=await state();');
  });

  it('keeps every personal goal tied to one shared, unreserved savings balance (#649 I06.03)',()=>{
    expect(source).toContain('const savingsBalance=savingsGoalBalance(data,periodEndDate)');
    expect(source).toContain('const goalRows=goals.map(goal=>({goal,progress:savingsGoalProgress(goal,savingsBalance)}))');
    expect(source).toContain('const combinedGoalTargets=goals.reduce((sum,goal)=>sum+goal.targetAmount,0)');
    expect(source).toContain('const combinedGoalGap=Math.max(0,combinedGoalTargets-savingsBalance)');
    expect(source).toContain('Τα χρήματα δεν δεσμεύονται αποκλειστικά σε κάποιον στόχο.');
    expect(source).toContain('data-shared-goal-gap');
  });

  it('covers successful goal CRUD and durable failure/pending states without changing savings money',()=>{
    const receipts=readFileSync(new URL('../scripts/budget-rules-qa.mjs',import.meta.url),'utf8');
    expect(remediationQa).toContain('goal edit replaces same row instead of creating duplicate');
    expect(remediationQa).toContain('confirmed goal deletion restores original count');
    expect(remediationQa).toContain('const waitFor=async(fn,label,args=[])');
    expect(remediationQa).toContain('await c.call(fn,args)');
    expect(remediationQa).toContain('goal deletion changes no actual savings money');
    expect(receipts).toContain('rejected goal edit leaves draft and original row');
    expect(receipts).toContain('pending personal goal freezes inputs and leaves original stored goal');
  });

  it('renders a real no-goal empty state and makes shared-pool semantics explicit',()=>{
    expect(source).toContain('className="empty-state empty-state--compact savings-goals-empty"');
    expect(source).toContain('Το κοινό υπόλοιπο αποταμίευσης είναι {privacyMoney(savingsBalance)}');
    expect(source).toContain("<b>Δεν έχεις προσωπικό στόχο.</b>{' '}<span>Το κοινό υπόλοιπο");
    expect(readFileSync(new URL('../scripts/ui-ux-visual-evidence-qa.mjs',import.meta.url),'utf8')).toContain('Savings no-goal explanation must retain its visible sentence boundary');
    expect(source).toContain('<span>Κοινό υπόλοιπο</span>');
    expect(source).not.toContain('className="savings-goal-row placeholder"');
    expect(composition).toContain('.savings-goals-mobile .savings-goals-empty{margin-top:8px}');
    expect(composition).toContain('.savings-goals-empty{margin-top:6px;text-align:left');
  });

  it('bounds wide desktop measure and removes internal savings-engine jargon',()=>{
    expect(readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8')).toContain('@media(min-width:1100px){.savings-page,.recurring-approved-page{width:min(100%,1500px);margin-inline:auto}}');
    expect(source).toContain('η αποταμίευση μετρά μία φορά στα σύνολα');
    expect(source).not.toContain('canonical savings flow');
    expect(composition).toContain('color:var(--text-secondary)');
  });

});
