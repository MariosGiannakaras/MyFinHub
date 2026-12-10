import type { ExpenseAnalysisEdit } from './types';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { AppShell, type PageId } from './components/AppShell';
import { AppSkeleton, PageSkeleton } from './components/AppSkeleton';
import { Button } from './components/Button';

import type { QuickActionContext } from './components/ContextualQuickAdd';
import { LoginScreen } from './components/LoginScreen';
import { MfaScreen } from './components/MfaScreen';
import { PageErrorBoundary } from './components/PageErrorBoundary';
import { PeriodControl } from './components/PeriodControl';

import type { QuickPrefill } from './components/QuickAdd';
import type { SharedPurchaseDraft } from './lib/sharedPurchases';
import { useFinance } from './hooks/useFinance';
import { useReceiptCleanup } from './hooks/useReceiptCleanup';
import { useDesktopAutoBackup } from './hooks/useDesktopAutoBackup';
import { useLocalDate } from './hooks/useLocalDate';
import { useSession } from './hooks/useSession';
import type { AttentionItem } from './lib/attention';
import { preserveLoanLegacyBaseline } from './lib/loanLegacyBaseline';
import type { RankedCommandSearchItem } from './lib/commandSearch';
import { assertScheduledWrite } from './lib/scheduled';
import { prepareCreditStatementEvent } from './lib/creditStatementPosting';
import { accountBalances, allAccounts, assertUnlinkedEventEdit } from './lib/domain';
import { isSavingsAccount } from './lib/accountSemantics';
import { reportingMonthForDate } from './lib/localDate';
import { pageHash, resolveHashRoute, settingsHash, type SettingsTabId } from './lib/routing';
import type { TaxonomyOperation } from './lib/taxonomyManagement';
import { applyTransactionRules } from './lib/transactionRules';
import type {
  AttentionDecision,
  CardBank,
  EventKind,
  FinanceData,
  FinanceEvent,
  LegacyTransaction,
  Loan,
  MonthlyBudget,
  PaymentCard,
  RecurringItem,
  ReviewDecision,
  SavingsGoal,
  ScheduledTransaction,
} from './types';

function namedLazy<Module extends object, Name extends keyof Module>(
  load:()=>Promise<Module>, name:Name,
){
  return lazy(()=>load().then(module=>({
    default:module[name] as Extract<Module[Name],ComponentType<any>>,
  })));
}

const NotFoundPage = namedLazy(() => import('./pages/NotFoundPage'), 'NotFoundPage');
const PersistenceNotice = namedLazy(() => import('./components/PersistenceNotice'), 'PersistenceNotice');
const ReceiptCleanupNotice = namedLazy(() => import('./components/ReceiptCleanupNotice'), 'ReceiptCleanupNotice');
const CommandPalette = namedLazy(() => import('./components/CommandPalette'), 'CommandPalette');
const ContextualQuickAdd = namedLazy(() => import('./components/ContextualQuickAdd'), 'ContextualQuickAdd');
const ConfirmDialog = namedLazy(() => import('./components/ConfirmDialog'), 'ConfirmDialog');
const DashboardPage = namedLazy(() => import('./pages/DashboardPage'), 'DashboardPage');
const TransactionsPage = namedLazy(() => import('./pages/TransactionsPage'), 'TransactionsPage');
const SavingsPage = namedLazy(() => import('./pages/SavingsPage'), 'SavingsPage');
const CardsPage = namedLazy(() => import('./pages/CardsPage'), 'CardsPage');
const CreditCardPage = namedLazy(() => import('./pages/CreditCardPage'), 'CreditCardPage');
const LoansPage = namedLazy(() => import('./pages/LoansPage'), 'LoansPage');
const RecurringPage = namedLazy(() => import('./pages/RecurringPage'), 'RecurringPage');
const LendingPage = namedLazy(() => import('./pages/LendingPage'), 'LendingPage');
const PlanningPage = namedLazy(() => import('./pages/PlanningPage'), 'PlanningPage');
const AttentionPage = namedLazy(() => import('./pages/AttentionPage'), 'AttentionPage');
const ReportsPage = namedLazy(() => import('./pages/ReportsPage'), 'ReportsPage');
const SettingsPage = namedLazy(() => import('./pages/SettingsPage'), 'SettingsPage');

const nextFocusKey=(key:number)=>key+1;
const PERIOD_PAGES = new Set<PageId>(['dashboard','transactions','savings','reports']);

function routeFromLocation() {
  const route = resolveHashRoute(location.hash);
  if (route.redirectHash && location.hash !== route.redirectHash) history.replaceState(null, '', route.redirectHash);
  return route;
}

function PageLoading() { return <PageSkeleton/>; }
const quickToken = () => `quick-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type SpecialQuickContext = DistributiveOmit<Exclude<QuickActionContext, { mode: 'generic' }>, 'token'>;

function FinanceApp({ userEmail, onLogout }: { userEmail: string | null; onLogout: () => void }) {
  const finance = useFinance();
  useDesktopAutoBackup(finance.saveState);
  const today = useLocalDate();
  const initialRoute = routeFromLocation();
  const [page, setPage] = useState<PageId>(initialRoute.page);
  const [settingsTab,setSettingsTab]=useState<SettingsTabId>(initialRoute.settingsTab??'general');
  const [notFound, setNotFound] = useState(initialRoute.notFound);
  const [quickOpen, setQuickOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandFocusKey,setCommandFocusKey]=useState(0);
  const [dashboardAccountId,setDashboardAccountId]=useState<string|null>(null);
  const [dashboardAccountFocusKey,setDashboardAccountFocusKey]=useState(0);
  const [commandCardId,setCommandCardId]=useState<string|null>(null);
  const [commandCardKey,setCommandCardKey]=useState(0);
  const [commandDebitCardId,setCommandDebitCardId]=useState<string|null>(null);
  const [commandDebitCardKey,setCommandDebitCardKey]=useState(0);
  const [commandAccountId,setCommandAccountId]=useState<string|null>(null);
  const [commandAccountKey,setCommandAccountKey]=useState(0);
  const [commandRuleId,setCommandRuleId]=useState<string|null>(null);
  const [commandRuleKey,setCommandRuleKey]=useState(0);
  const [commandLendingPerson,setCommandLendingPerson]=useState<string|null>(null);
  const [commandLendingKey,setCommandLendingKey]=useState(0);
  const [commandLoanId,setCommandLoanId]=useState<string|null>(null);
  const [commandLoanKey,setCommandLoanKey]=useState(0);
  const [commandRecurringId,setCommandRecurringId]=useState<string|null>(null);
  const [commandRecurringKey,setCommandRecurringKey]=useState(0);
  const [commandScheduledId,setCommandScheduledId]=useState<string|null>(null);
  const [commandScheduledKey,setCommandScheduledKey]=useState(0);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [quickContext, setQuickContext] = useState<QuickActionContext | null>(null);
  const [month, setMonth] = useState(() => today.slice(0,7));
  const [monthIsManual, setMonthIsManual] = useState(false);
  const [recoverOpen,setRecoverOpen]=useState(false);
  const [privacyVisible,setPrivacyVisible]=useState(false);
  const cleanupAttempted=useRef(new Set<string>());
  // Dashboard card selection is scoped to the next Transactions navigation.
  useEffect(()=>{if(page!=='transactions')setDashboardAccountId(null)},[page]);
  const cleanupInFlight=useRef(new Map<string,Promise<void>>());
  const [cleanupBusy,setCleanupBusy]=useState(false);
  const [cleanupFailure,setCleanupFailure]=useState<string|null>(null);
  const receiptCleanup=useReceiptCleanup();

  const navigate = (next: PageId, replace = false) => {
    const hash = pageHash(next);
    if (location.hash !== hash) {
      if (replace) history.replaceState(null, '', hash);
      else history.pushState(null, '', hash);
    }
    setNotFound(false);
    setPage(next);
    if(next==='settings')setSettingsTab('general');
  };
  const navigateSettingsTab=(tab:SettingsTabId)=>{
    const hash=settingsHash(tab);
    if(location.hash!==hash)history.pushState(null,'',hash);
    setNotFound(false);setPage('settings');setSettingsTab(tab);
  };

  useEffect(() => {
    const sync = () => { const next = routeFromLocation(); setPage(next.page); setSettingsTab(next.settingsTab??'general'); setNotFound(next.notFound); };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('popstate', sync); };
  }, []);

  const openGeneric = (kind: EventKind = 'expense', prefill: QuickPrefill | null = null) => {
    setEditingEventId(null);
    setQuickContext({ token: quickToken(), mode: 'generic', kind, prefill });
    setQuickOpen(true);
  };
  const openSpecial = (context: SpecialQuickContext) => {
    setEditingEventId(null);
    setQuickContext({ ...context, token: quickToken() } as QuickActionContext);
    setQuickOpen(true);
  };
  const openCommand = () => {
    if (quickOpen) return;
    setCommandOpen(true);
  };

  useEffect(() => { setMonth((current) => reportingMonthForDate(current, today, monthIsManual)); }, [today, monthIsManual]);

  const data = finance.data;
  // One shared operation for user-initiated, automatic-on-reload and manual
  // retry. Never issue duplicate protected vault deletes for the same marker.
  const runCardCleanup=useCallback((id:string):Promise<void>=>{
    const inFlight=cleanupInFlight.current.get(id);
    if(inFlight)return inFlight;
    cleanupAttempted.current.add(id);
    setCleanupBusy(true);
    setCleanupFailure(null);
    const task=import('./lib/cardSecretDeletion').then(m=>m.finishCardDeletion(id,finance.updateDurably))
      .catch(error=>{
        setCleanupFailure('Το προφίλ έχει διαγραφεί, αλλά εκκρεμεί ο ασφαλής καθαρισμός. Έλεγξε τη σύνδεση ή την επιβεβαίωση δύο παραγόντων και δοκίμασε ξανά.');
        throw error;
      }).finally(()=>{
        cleanupInFlight.current.delete(id);
        setCleanupBusy(cleanupInFlight.current.size>0);
      });
    cleanupInFlight.current.set(id,task);
    return task;
  },[finance.updateDurably]);
  const pendingCleanup=useMemo(()=>data?(data.state.pendingCardSecretDeletes??[]).filter(id=>!(data.state.cards??[]).some(card=>card.id===id)):[],[data]);
  useEffect(()=>{
    if(!data||finance.saveState!=='saved')return;
    const id=pendingCleanup.find(key=>!cleanupAttempted.current.has(key));
    if(!id)return;
    // One automatic attempt per persisted marker and mounted session.
    // Failure retains the marker AND surfaces a recoverable notice.
    void runCardCleanup(id).catch(()=>{});
  },[data,finance.saveState,runCardCleanup,pendingCleanup]);
  const retryCardCleanup=()=>{
    const id=pendingCleanup.find(key=>!cleanupInFlight.current.has(key));
    if(id)void runCardCleanup(id).catch(()=>{});
  };
  const textSize = data?.state.settings.textSize ?? 'normal';
  useEffect(() => { document.documentElement.dataset.motion = 'full'; return () => { delete document.documentElement.dataset.motion; }; }, []);
  useEffect(() => { document.documentElement.dataset.textSize = textSize; return () => { delete document.documentElement.dataset.textSize; }; }, [textSize]);

  if (!data) return <AppSkeleton/>;
  if (notFound) return <Suspense fallback={<PageLoading/>}><NotFoundPage onHome={() => navigate('dashboard', true)} onBack={() => { if (history.length > 1) history.back(); else navigate('dashboard', true); }}/></Suspense>;

  // One identical domain reducer for optimistic page handlers and receipt-aware entry.
  const withEvent=(current:FinanceData,event:FinanceEvent):FinanceData=>{
    const events=current.state.events??[];
    const exists=events.some(existing=>existing.id===event.id);
    if(event.sharedPurchaseGroupId||events.some(existing=>existing.id===event.id&&existing.sharedPurchaseGroupId))
      throw new Error('Η σύνθετη εξυπηρέτηση χρειάζεται επεξεργασία ολόκληρης της κίνησης.');
    assertUnlinkedEventEdit(current,event);
    const ruledEvent=exists?event:applyTransactionRules(current,event);
    const prepared=prepareCreditStatementEvent(current,ruledEvent);
    return {...current,state:{...current.state,creditStatements:prepared.statements,events:exists?events.map(existing=>existing.id===event.id?prepared.event:existing):[...events,prepared.event]}};
  };
  const addEvent=(event:FinanceEvent)=>finance.update(current=>withEvent(current,event));
  const addEventDurably=async(event:FinanceEvent,expectedUpdatedAt?:string)=>{
    if(event.kind==='loan_payment'){
      const {withExplicitLoanPayment}=await import('./lib/loans');
      return finance.updateDurably(current=>withExplicitLoanPayment(current,event,expectedUpdatedAt));
    }
    return finance.updateDurably(current=>withEvent(current,event));
  };
  const saveLendingPlan=async(draft:import('./lib/lendingPlans').LendingSettlementDraft)=>{
    const {withConfirmedLendingPlan}=await import('./lib/lendingPlans');
    await finance.updateDurably(current=>withConfirmedLendingPlan(current,draft,true));
  };
  const addLinkedTransferDurably=async(principal:FinanceEvent,fee:FinanceEvent|null)=>{
    const {replaceLinkedTransferWithFee}=await import('./lib/linkedFees');
    return finance.updateDurably(current=>{const prepared=prepareCreditStatementEvent(current,principal);return replaceLinkedTransferWithFee({...current,state:{...current.state,creditStatements:prepared.statements}},prepared.event,fee)});
  };
  const saveSharedPurchase=async(draft:SharedPurchaseDraft,rootId?:string,expectedUpdatedAt?:string)=>{
    const {replaceSharedPurchase}=await import('./lib/sharedPurchases');
    await finance.updateDurably(current=>replaceSharedPurchase(current,draft,rootId,expectedUpdatedAt));
  };
  const withoutEventGroup=(current:FinanceData,id:string):FinanceData=>{
    const groupId=(current.state.events??[]).find(event=>event.id===id)?.sharedPurchaseGroupId;
    if(groupId&&(current.state.events??[]).some(event=>event.repaymentForEventId===groupId))
      throw new Error('Η προκαταβολή έχει συνδεδεμένες επιστροφές. Διόρθωσε πρώτα αυτές τις κινήσεις.');
    return {...current,state:{...current.state,
      events:(current.state.events??[]).filter(event=>event.id!==id&&event.feeForEventId!==id&&(!groupId||event.sharedPurchaseGroupId!==groupId))
    }};
  };
  const editEvent = (id: string) => {
    const event = (data.state.events ?? []).find((item) => item.id === id);
    setEditingEventId(event?.sharedPurchaseGroupId??event?.feeForEventId??id);
    setQuickContext(event?.kind==='loan_payment'&&event.loanId?{token:quickToken(),mode:'loan',loanId:event.loanId,editEventId:event.id}:{ token: quickToken(), mode: 'generic', kind: event?.sharedPurchaseGroupId?'expense':event?.kind || 'expense', prefill: null });
    setQuickOpen(true);
  };
  // Transactions lifecycle waits for the exact revision/history receipt.
  const deleteEventDurably=async(id:string)=>{
    const {assertLoanLiabilityMutation}=await import('./lib/loans');
    return finance.updateDurably(current=>{
      const event=(current.state.events??[]).find(item=>item.id===id);
      if(!event)throw new Error('Η κίνηση άλλαξε. Ανανέωσε πριν τη διαγράψεις.');
      const next=withoutEventGroup(current,id);
      if(event.loanId)assertLoanLiabilityMutation(current,next);
      return next;
    });
  };
  const editLegacy=async(transaction:LegacyTransaction)=>{const {withLegacyOverride}=await import('./lib/legacyTransactions');return finance.updateDurably(current=>withLegacyOverride(current,transaction))};
  const deleteLegacy=async(id:string)=>{const {withLegacyTombstone}=await import('./lib/legacyTransactions');return finance.updateDurably(current=>withLegacyTombstone(current,id))};
  const withRecurring=(current:FinanceData,item:RecurringItem):FinanceData=>{
    const seeded=current.seed.recurring.some((existing)=>existing.id===item.id);
    if(seeded)return {...current,state:{...current.state,recurringOverrides:{...current.state.recurringOverrides,[item.id]:item}}};
    const custom=current.state.recurringCustom??[];
    const exists=custom.some((existing)=>existing.id===item.id);
    return {...current,state:{...current.state,recurringCustom:exists?custom.map((existing)=>existing.id===item.id?item:existing):[...custom,item]}};
  };
  const upsertRecurring=(item:RecurringItem)=>finance.update(current=>withRecurring(current,item));
  const upsertRecurringDurably=(item:RecurringItem)=>finance.updateDurably(current=>withRecurring(current,item));
  const withLoan = (current: FinanceData, nextLoan: Loan) => {
    const loan=preserveLoanLegacyBaseline(current,nextLoan);
    if (current.seed.loans.some((existing) => existing.id === loan.id)) return { ...current, state: { ...current.state, loanOverrides: { ...current.state.loanOverrides, [loan.id]: loan } } };
    const custom = current.state.customLoans ?? [];
    const exists = custom.some((existing) => existing.id === loan.id);
    return { ...current, state: { ...current.state, customLoans: exists ? custom.map((existing) => existing.id === loan.id ? loan : existing) : [...custom, loan] } };
  };
  const upsertLoan = (loan: Loan) => finance.update((current) => withLoan(current, loan));
  const upsertLoanDurably=async(loan:Loan,expected:Loan|null)=>{
    const {assertExplicitLoanMetadataChange}=await import('./lib/loans');
    return finance.updateDurably(current=>{const next=withLoan(current,loan);assertExplicitLoanMetadataChange(current,next,loan.id,expected);return next});
  };
  const createSelfLoan = (loan: Loan, event: FinanceEvent) => finance.update((current) => {
    const next = withLoan(current, loan);
    const events = next.state.events ?? [];
    return { ...next, state: { ...next.state, events: [...events.filter((existing) => existing.id !== event.id), event] } };
  });
  const upsertBank = (bank: CardBank) => finance.update((current) => {
    const banks = current.state.cardBanks ?? [];
    const exists = banks.some((item) => item.id === bank.id);
    return { ...current, state: { ...current.state, cardBanks: exists ? banks.map((item) => item.id === bank.id ? bank : item) : [...banks, bank] } };
  });
  const withCard=(current:FinanceData,card:PaymentCard)=>{
    const cards=current.state.cards??[];
    return {...current,state:{...current.state,cards:cards.some(item=>item.id===card.id)?cards.map(item=>item.id===card.id?card:item):[...cards,card]}};
  };
  const upsertCard=(card:PaymentCard)=>finance.update(current=>withCard(current,card));
  const upsertCardDurably=(card:PaymentCard)=>finance.updateDurably(current=>withCard(current,card));
  const stageNewCard=(card:PaymentCard)=>finance.updateDurably(current=>
    (current.state.cards??[]).some(item=>item.id===card.id)?current:withCard(current,{...card,last4:undefined,vaultRef:undefined}));
  const archiveCard = async(card: PaymentCard) => {
    const {archiveCardRecord}=await import('./lib/cards');
    return upsertCardDurably(archiveCardRecord(card));
  };
  const deleteCard=async(card:PaymentCard)=>{
    const {canPermanentlyDeleteCreditCard,withCardSecretCleanupPending}=await import('./lib/cards');
    if(card.kind==='credit'&&!canPermanentlyDeleteCreditCard(data,card.id,today))throw new Error('CREDIT_CARD_HAS_OUTSTANDING_BALANCE');
    await finance.updateDurably(current=>withCardSecretCleanupPending(current,card,new Date().toISOString(),today));
    try{
      await runCardCleanup(card.id);
    }catch{
      throw new Error('Το προφίλ διαγράφηκε και αποθηκεύτηκε, αλλά ο καθαρισμός των ασφαλών στοιχείων εκκρεμεί. Θα επαναληφθεί μετά από νέα σύνδεση.');
    }
  };
  const upsertScheduled = (item: ScheduledTransaction,expectedUpdatedAt:string|null) => finance.updateDurably((current) => {
    assertScheduledWrite(current,item,expectedUpdatedAt);
    const items = current.state.scheduled ?? [];
    const exists = items.some((existing) => existing.id === item.id);
    return { ...current, state: { ...current.state, scheduled: exists ? items.map((existing) => existing.id === item.id ? item : existing) : [...items, item] } };
  });
  const completeScheduled = (item: ScheduledTransaction, event: FinanceEvent,expectedUpdatedAt:string) => finance.updateDurably((current) => {
    assertScheduledWrite(current,item,expectedUpdatedAt,event);
    const scheduled = current.state.scheduled ?? [];
    const events = current.state.events ?? [];
    const nextEvent=applyTransactionRules(current,event);
    return { ...current, state: { ...current.state, scheduled: [...scheduled.filter((existing) => existing.id !== item.id), item], events: [...events.filter((existing) => existing.id !== nextEvent.id), nextEvent] } };
  });
  const editExpenseAnalysis=async(edit:ExpenseAnalysisEdit)=>{const {applyExpenseAnalysisEdit}=await import('./lib/expenseAnalysis');await finance.updateDurably(current=>applyExpenseAnalysisEdit(current,edit))};
  const upsertBudget=(budget:MonthlyBudget)=>finance.updateDurably(current=>{const rows=current.state.budgets??[];const exists=rows.some(item=>item.id===budget.id);return {...current,state:{...current.state,budgets:exists?rows.map(item=>item.id===budget.id?budget:item):[...rows,budget]}}});
  const copyPreviousBudgets=async(fromMonth:string,toMonth:string)=>{const {withCopiedBudgetDefinitions}=await import('./lib/budgets');await finance.updateDurably(current=>withCopiedBudgetDefinitions(current,fromMonth,toMonth))};
  const deleteBudget=(id:string)=>finance.updateDurably(current=>({...current,state:{...current.state,budgets:(current.state.budgets??[]).filter(item=>item.id!==id)}}));
  const updateSavingsTarget=(rate:number)=>finance.updateDurably(current=>({...current,state:{...current.state,settings:{...current.state.settings,savingsTargetRate:rate}}}));
  const upsertSavingsGoal=(goal:SavingsGoal)=>finance.updateDurably(current=>{const rows=current.state.savingsGoals??[];const exists=rows.some(item=>item.id===goal.id);return {...current,state:{...current.state,savingsGoals:exists?rows.map(item=>item.id===goal.id?goal:item):[...rows,goal]}}});
  const deleteSavingsGoal=(id:string)=>finance.updateDurably(current=>({...current,state:{...current.state,savingsGoals:(current.state.savingsGoals??[]).filter(item=>item.id!==id)}}));
  const updateTaxonomy=async(operation:TaxonomyOperation)=>{
    const {applyTaxonomyOperation}=await import('./lib/taxonomyManagement');
    await finance.updateDurably(current=>applyTaxonomyOperation(current,operation,today));
  };
  const decide = (id: string, decision: ReviewDecision) => finance.update((current) => ({ ...current, state: { ...current.state, reviewDecisions: { ...(current.state.reviewDecisions ?? {}), [id]: decision } } }));
  const decideAttention = (id: string, decision: AttentionDecision) => finance.update((current) => ({ ...current, state: { ...current.state, attentionDecisions: { ...(current.state.attentionDecisions ?? {}), [id]: decision } } }));

  const focusRecurringPayment=(id:string)=>{
    setCommandRecurringId(id);
    setCommandRecurringKey(nextFocusKey);
    navigate('recurring');
  };
  const handleAttention = (item: AttentionItem) => {
    if ((item.action === 'pay_recurring'||item.action === 'open_recurring') && item.recurringId) { focusRecurringPayment(item.recurringId); return; }
    if (item.action === 'pay_loan' && item.loanId) { openSpecial({ mode: 'loan', loanId: item.loanId, amount: item.amount, accountId: item.accountId }); return; }
    if (item.action === 'pay_credit' && item.cardId) { openSpecial({ mode: 'credit', action: 'payment', cardId: item.cardId, statementId:item.statementId, amount: item.amount }); return; }
    if (item.action === 'collect_lending' && item.person) { openSpecial({ mode: 'lending', action: 'repay', person: item.person, amount: item.amount, accountId: data.state.settings.defaultIncomeAccount }); return; }
    if (item.action === 'complete_scheduled' && item.scheduledId) { openSpecial({ mode: 'scheduled', scheduledId: item.scheduledId }); return; }
    if (item.action === 'open_forecast') { navigate('planning'); return; }
    if (item.action === 'open_budgets') { navigate('reports');const url=new URL(location.href);url.searchParams.set('reportSection','budgets');history.replaceState(history.state,'',url.toString());return; }
  };

  const focusTransaction=(action:Extract<RankedCommandSearchItem['action'],{type:'transaction_focus'}>)=>{
      setDashboardAccountId(null);
      setCommandFocusKey(nextFocusKey);
      setMonth(action.date.slice(0,7));setMonthIsManual(true);
      const url=new URL(location.href);
      url.searchParams.delete('reportSection');
      url.searchParams.set('commandTx',action.id);
      url.searchParams.set('commandSource',action.source);
      url.searchParams.set('commandMonth',action.date.slice(0,7));
      history.replaceState(history.state,'',url.toString());
      navigate('transactions');return;
  };
  const handleCommand=(row:RankedCommandSearchItem)=>{
    setCommandOpen(false);const action=row.action;
    if(action.type==='navigate'){navigate(action.page);return}
    if(action.type==='account_focus'){setCommandAccountId(action.accountId);setCommandAccountKey(nextFocusKey);navigateSettingsTab('accounts');return}
    if(action.type==='rule_focus'){setCommandRuleId(action.ruleId);setCommandRuleKey(nextFocusKey);navigateSettingsTab('rules');return}
    if(action.type==='debit_card_focus'){setCommandDebitCardId(action.cardId);setCommandDebitCardKey(nextFocusKey);navigate('cards');return}
    if(action.type==='credit_card_focus'){
      setCommandCardId(action.cardId);setCommandCardKey(nextFocusKey);navigate('credit');return;
    }
    if(action.type==='loan_focus'){
      setCommandLoanId(action.loanId);setCommandLoanKey(nextFocusKey);navigate('loans');return;
    }
    if(action.type==='lending_person_focus'){
      setCommandLendingPerson(action.person);setCommandLendingKey(nextFocusKey);navigate('lending');return;
    }
    if(action.type==='recurring_focus'){focusRecurringPayment(action.recurringId);return}
    if(action.type==='transaction_focus'){focusTransaction(action);return}
    if(action.type==='budget_management'){
      setMonth(action.month);setMonthIsManual(true);
      if(page==='reports'){
        const section=document.getElementById('report-budgets') as HTMLDetailsElement|null;
        if(section){section.open=true;section.scrollIntoView({block:'start',behavior:'auto'});section.querySelector<HTMLElement>('summary')?.focus({preventScroll:true})}
      }else{
        const url=new URL(location.href);url.searchParams.set('reportSection','budgets');history.replaceState(history.state,'',url.toString());navigate('reports');
      }
      return;
    }
    if(action.type==='quick_add'){
      if(action.accountId){const account=allAccounts(data).find(item=>item.id===action.accountId);if(account&&isSavingsAccount(account)){openSpecial({mode:'savings',toAccountId:action.accountId,savingSource:'manual_transfer'});return}openGeneric(action.kind,{note:'',amount:0,accountId:action.accountId});return}
      openGeneric(action.kind);return;
    }
    if(action.type==='credit_payment'){openSpecial({mode:'credit',action:'payment',cardId:action.cardId});return}
    if(action.type==='loan_payment'){openSpecial({mode:'loan',loanId:action.loanId,accountId:action.accountId});return}
    if(action.type==='lending_repayment'){openSpecial({mode:'lending',action:'repay',person:action.person,accountId:action.accountId??data.state.settings.defaultIncomeAccount});return}
    if(action.type==='recurring_payment'){focusRecurringPayment(action.recurringId);return}
    if(action.type==='scheduled_focus'){setCommandScheduledId(action.scheduledId);setCommandScheduledKey(nextFocusKey);navigate('planning');return}
    if(action.type==='scheduled_complete'){openSpecial({mode:'scheduled',scheduledId:action.scheduledId});}
  };

  const balance = (accountId: string) => accountBalances(data, today)[accountId] || 0;
  const recover = () => {
    if (finance.saveState === 'error' || finance.saveState === 'conflict') { setRecoverOpen(true); return; }
    void finance.reload();
  };
  const confirmRecover=()=>{setRecoverOpen(false);void finance.reload()};

  const content = page === 'dashboard'
    ? <DashboardPage data={data} month={month} asOf={today} motionMode="full" privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onQuickAdd={(prefill?: QuickPrefill) => openGeneric('expense', prefill || null)} onAccountQuickAdd={(accountId, kind) => kind === 'savings' ? openSpecial({ mode: 'savings', toAccountId: accountId, savingSource: 'manual_transfer' }) : openGeneric('expense', { note: '', amount: 0, accountId })} onTransactions={(accountId)=>{setDashboardAccountId(accountId??null);setDashboardAccountFocusKey(nextFocusKey);navigate('transactions')}} onTransactionFocus={focusTransaction} onPlanning={() => navigate('planning')} onAttention={() => navigate('attention')} onReports={()=>navigate('reports')}/>
    : page === 'transactions' ? <TransactionsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} month={month} dashboardAccountId={dashboardAccountId} dashboardAccountFocusKey={dashboardAccountFocusKey} commandFocusKey={commandFocusKey} onEditEvent={editEvent} onOpenGeneric={openGeneric} onDeleteEvent={deleteEventDurably} onEditLegacy={editLegacy} onDeleteLegacy={deleteLegacy} onFinanceDurably={finance.updateDurably} onOpenCreditCard={id=>{setCommandCardId(id);setCommandCardKey(nextFocusKey);navigate('credit')}}/>
    : page === 'savings' ? <SavingsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} month={month} asOf={today} onCreate={addEventDurably} onQuickAdd={openSpecial} onOpenGeneric={openGeneric} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably} onSavingsTargetChange={updateSavingsTarget} onUpsertGoal={upsertSavingsGoal} onDeleteGoal={deleteSavingsGoal}/>
    : page === 'cards' ? <CardsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} commandCardId={commandDebitCardId} commandCardKey={commandDebitCardKey} onUpsertBank={upsertBank} onFinanceDurably={finance.updateDurably} onUpsertCard={upsertCard} onUpsertCardDurably={upsertCardDurably} onStageNewCard={stageNewCard} onArchiveCard={archiveCard} onDeleteCard={deleteCard}/>
    : page === 'credit' ? <CreditCardPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} commandCardId={commandCardId} commandCardKey={commandCardKey} onCreateEvent={addEvent} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably} onUpsertCard={upsertCard} onUpsertCardDurably={upsertCardDurably} onStageNewCard={stageNewCard} onArchiveCard={archiveCard} onDeleteCard={deleteCard} onPayCard={(cardId,statementId)=>openSpecial({mode:'credit',action:'payment',cardId,statementId})}/>
    : page === 'loans' ? <LoansPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} commandLoanId={commandLoanId} commandLoanKey={commandLoanKey} onUpsertLoan={upsertLoan} onUpsertLoanDurably={upsertLoanDurably} onFinanceDurably={finance.updateDurably} onCreateSelfLoan={createSelfLoan} onPayLoan={(loanId)=>openSpecial({mode:'loan',loanId})} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably}/>
    : page === 'lending' ? <LendingPage data={data} asOf={today} commandPerson={commandLendingPerson} commandPersonKey={commandLendingKey} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onCreateEvent={addEvent} onQuickAdd={openSpecial} onSaveLendingPlan={saveLendingPlan} onFinanceDurably={finance.updateDurably} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably}/>
    : page === 'recurring' ? <RecurringPage data={data} asOf={today} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} commandRecurringId={commandRecurringId} commandRecurringKey={commandRecurringKey} financeState={finance} onUpsert={upsertRecurring} onUpsertDurably={upsertRecurringDurably} onFinanceDurably={finance.updateDurably} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably} onOpenLoans={() => navigate('loans')} onPayLoan={(loanId)=>openSpecial({mode:'loan',loanId})} onPayRecurring={(recurringId)=>openSpecial({mode:'recurring',recurringId})}/>
    : page === 'planning' ? <PlanningPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} commandScheduledId={commandScheduledId} commandScheduledKey={commandScheduledKey} onUpsertScheduled={upsertScheduled} onCompleteScheduled={completeScheduled}/>
    : page === 'attention' ? <AttentionPage data={data} asOf={today} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onAction={handleAttention} onDecision={decideAttention} onFinanceDurably={finance.updateDurably} onReviewDecision={decide}/>
    : page === 'reports' ? <ReportsPage data={data} month={month} asOf={today} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onUpsertBudget={upsertBudget} onDeleteBudget={deleteBudget} onCopyPreviousBudgets={copyPreviousBudgets} onExpenseAnalysisEdit={editExpenseAnalysis} onOpenRules={()=>navigateSettingsTab('rules')} onOpenCreditCard={(cardId)=>{if(cardId){setCommandCardId(cardId);setCommandCardKey(nextFocusKey)}navigate('credit')}}/>
    : <SettingsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} accountFocusId={commandAccountId} accountFocusKey={commandAccountKey} ruleFocusId={commandRuleId} ruleFocusKey={commandRuleKey} filePath={finance.filePath} lastSavedAt={finance.lastSavedAt} activeTab={settingsTab} onActiveTabChange={navigateSettingsTab} onImport={finance.importData} onBackup={finance.createBackup} onSettings={(settings) => finance.update((current) => ({ ...current, state: { ...current.state, settings } }))} onFinanceDurably={finance.updateDurably} onTaxonomyOperation={updateTaxonomy}/>;

  return <>
    <AppShell page={page} onPage={navigate} onQuickAdd={() => openGeneric('expense')} onCommand={openCommand} onRefresh={() => { void finance.reload(); }} onUndo={() => { finance.undo(); }} onRedo={() => { finance.redo(); }} onNavigateHistory={finance.goToHistoryPoint} canUndo={finance.canUndo} canRedo={finance.canRedo} undoDepth={finance.undoDepth} redoDepth={finance.redoDepth} historyAvailable={finance.historyAvailable} history={finance.changeHistory} saveState={finance.saveState} savePending={finance.savePending} saveReceiptCount={finance.saveReceiptCount} filePath={finance.filePath} motionMode="full" userEmail={userEmail} onLogout={onLogout}>
      {(finance.saveState==='error'||finance.saveState==='conflict'||pendingCleanup.length>0) ? <Suspense fallback={null}><PersistenceNotice saveState={finance.saveState} errorMessage={finance.saveErrorMessage} onRecover={recover} cleanupPending={pendingCleanup.length} cleanupBusy={cleanupBusy} cleanupError={cleanupFailure} onRetryCleanup={retryCardCleanup}/></Suspense> : null}
      {receiptCleanup.pending.length>0 ? <Suspense fallback={null}><ReceiptCleanupNotice pendingCount={receiptCleanup.pending.length} busy={receiptCleanup.busy} onRetry={receiptCleanup.retry}/></Suspense> : null}
      {PERIOD_PAGES.has(page) ? <div className="period-row"><PeriodControl month={month} asOf={today} onChange={(next) => { setMonth(next); setMonthIsManual(true); }}/><span>Στοιχεία περιόδου</span></div> : null}
      {finance.saveState === 'loading' ? <PageSkeleton/> : <PageErrorBoundary resetKey={page} onDashboard={() => navigate('dashboard')}><Suspense fallback={<PageLoading/>}>{content}</Suspense></PageErrorBoundary>}
    </AppShell>
    {commandOpen ? <Suspense fallback={null}><CommandPalette open={commandOpen} data={data} asOf={today} motionMode="full" onClose={()=>setCommandOpen(false)} onExecute={handleCommand}/></Suspense> : null}
    {quickOpen ? <Suspense fallback={null}><ContextualQuickAdd open={quickOpen} data={data} asOf={today} context={quickContext} motionMode="full" initial={(data.state.events ?? []).find((event) => event.id === editingEventId) || null} onClose={() => { setQuickOpen(false); setEditingEventId(null); setQuickContext(null); }} onCreate={addEventDurably} onCreateLinkedTransfer={addLinkedTransferDurably} onCreateSharedPurchase={saveSharedPurchase} onCompleteScheduled={completeScheduled} onReceiptCleanupFailure={receiptCleanup.onFailure} currentBalance={balance}/></Suspense> : null}
    {recoverOpen ? <Suspense fallback={null}><ConfirmDialog open title="Φόρτωση τελευταίας αποθηκευμένης έκδοσης;" description="Η επαναφόρτωση θα απορρίψει τυχόν τοπικές αλλαγές που δεν αποθηκεύτηκαν και θα φορτώσει την τελευταία έκδοση από τη βάση." confirmLabel="Επαναφόρτωση" tone="destructive" motionMode="full" onConfirm={confirmRecover} onCancel={()=>setRecoverOpen(false)}/></Suspense> : null}
  </>;
}

export default function App() {
  const session = useSession();
  if (session.state === 'loading') return <div className="boot-screen"><img src="/brand/icon-192.png" alt="MyFinHub"/><div className="boot-pulse"/><b>MyFinHub</b><span>Έλεγχος ασφαλούς συνεδρίας…</span></div>;
  if (session.state === 'error') return <div className="boot-screen"><img src="/brand/icon-192.png" alt="MyFinHub"/><b>MyFinHub</b><span>{session.error || 'Δεν ήταν δυνατός ο έλεγχος της συνεδρίας.'}</span><Button variant="secondary" type="button" onClick={() => void session.refresh()}>Δοκιμή ξανά</Button></div>;
  if (session.state === 'mfa' || session.state === 'mfa-enroll') return <MfaScreen mode={session.state === 'mfa-enroll' ? 'enroll' : 'challenge'} email={session.email} error={session.error} onEnroll={session.enrollMfa} onVerify={session.verifyMfa} onLogout={async () => { await session.logout(); }}/>
  if (session.state !== 'authenticated') return <LoginScreen onLogin={session.login} error={session.error}/>;
  return <><FinanceApp userEmail={session.email} onLogout={() => { void session.logout(); }}/>{session.error ? <div className="session-error-banner" role="alert">{session.error}</div> : null}</>;
}
