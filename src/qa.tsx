import { AUTH_INVALID_CREDENTIALS_MESSAGE } from './lib/authExpiry';
import { MoneyVisibilityToggle } from './components/MoneyVisibilityToggle';
import type { ExpenseAnalysisEdit } from './types';
import { preserveLoanLegacyBaseline } from './lib/loanLegacyBaseline';
import { initializeTheme } from './lib/theme';
import { StrictMode, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell, type PageId } from './components/AppShell';
import type { QuickActionContext } from './components/ContextualQuickAdd';
import { AppSelectInput } from './components/AppSelectInput';
import { AppDateInput } from './components/AppDateInput';
import { DesktopAppLockGate } from './components/DesktopAppLockGate';
import { PageSkeleton } from './components/AppSkeleton';
import { PeriodControl } from './components/PeriodControl';
import { LoginScreen } from './components/LoginScreen';
import { MfaScreen } from './components/MfaScreen';
import { PageErrorBoundary } from './components/PageErrorBoundary';
import { PersistenceNotice } from './components/PersistenceNotice';
import { ReceiptCleanupNotice } from './components/ReceiptCleanupNotice';
import type { QuickPrefill } from './components/QuickAdd';
import type { SharedPurchaseDraft } from './lib/sharedPurchases';
import { financeChangeLabel, useFinance, type ChangeHistoryEntry, type SaveState } from './hooks/useFinance';
import { SaveProgressBar } from './components/SaveProgressBar';
import { ApiError } from './lib/api';
import { useSession } from './hooks/useSession';
import { useReceiptCleanup } from './hooks/useReceiptCleanup';
import type { AttentionItem } from './lib/attention';
import { archiveCardRecord, withCardSecretCleanupPending, withCardSecretCleanupComplete } from './lib/cards';
import type { RankedCommandSearchItem } from './lib/commandSearch';
import { assertScheduledWrite } from './lib/scheduled';
import type { SettingsTabId } from './lib/routing';
import { accountBalances, allAccounts, assertUnlinkedEventEdit, createEvent } from './lib/domain';
import { isSavingsAccount } from './lib/accountSemantics';
import { withLegacyOverride, withLegacyTombstone } from './lib/legacyTransactions';
import { applyTaxonomyOperation, type TaxonomyOperation } from './lib/taxonomyManagement';
import { OWNER_EXPENSE_TREE, OWNER_INCOME_TREE } from './lib/ownerApprovedTaxonomy';
import { applyTransactionRules } from './lib/transactionRules';
import { prepareCreditStatementEvent } from './lib/creditStatements';
import { qaFinanceData } from './qaFixture';
import { DashboardPage } from './pages/DashboardPage';
// Match App.tsx: closed global dialogs do not load or mount during route startup.
const CommandPalette=lazy(()=>import('./components/CommandPalette').then(module=>({default:module.CommandPalette})));
const ContextualQuickAdd=lazy(()=>import('./components/ContextualQuickAdd').then(module=>({default:module.ContextualQuickAdd})));
const ConfirmDialog=lazy(()=>import('./components/ConfirmDialog').then(module=>({default:module.ConfirmDialog})));
const TransactionsPage=lazy(()=>import('./pages/TransactionsPage').then(module=>({default:module.TransactionsPage})));
const SavingsPage=lazy(()=>import('./pages/SavingsPage').then(module=>({default:module.SavingsPage})));
const CardsPage=lazy(()=>import('./pages/CardsPage').then(module=>({default:module.CardsPage})));
const CreditCardPage=lazy(()=>import('./pages/CreditCardPage').then(module=>({default:module.CreditCardPage})));
const LoansPage=lazy(()=>import('./pages/LoansPage').then(module=>({default:module.LoansPage})));
const LendingPage=lazy(()=>import('./pages/LendingPage').then(module=>({default:module.LendingPage})));
const RecurringPage=lazy(()=>import('./pages/RecurringPage').then(module=>({default:module.RecurringPage})));
const PlanningPage=lazy(()=>import('./pages/PlanningPage').then(module=>({default:module.PlanningPage})));
const AttentionPage=lazy(()=>import('./pages/AttentionPage').then(module=>({default:module.AttentionPage})));
const ReportsPage=lazy(()=>import('./pages/ReportsPage').then(module=>({default:module.ReportsPage})));
const SettingsPage=lazy(()=>import('./pages/SettingsPage').then(module=>({default:module.SettingsPage})));
import { NotFoundPage } from './pages/NotFoundPage';
import type { EventKind, FinanceData, FinanceEvent, LegacyTransaction, Loan, MonthlyBudget, PaymentCard, RecurringItem, SavingsGoal, ScheduledTransaction, TextSizePreference } from './types';
import './styles.css';

const QA_SESSION_SIGNAL_SCREEN=new URLSearchParams(location.search).get('screen')==='session-signal';
if(QA_SESSION_SIGNAL_SCREEN){
  const originalFetch=globalThis.fetch.bind(globalThis);
  let mode:'authenticated'|'mfa'='authenticated';
  let holdNextSession=false;
  const heldSessionReads:Array<()=>void>=[];
  const controls=globalThis as typeof globalThis & {
    __myfinhubQaSessionMode?:(next:'authenticated'|'mfa')=>void;
    __myfinhubQaHoldNextSession?:()=>boolean;
    __myfinhubQaHeldSessionCount?:()=>number;
    __myfinhubQaReleaseSession?:()=>boolean;
  };
  controls.__myfinhubQaSessionMode=(next)=>{mode=next};
  controls.__myfinhubQaHoldNextSession=()=>{holdNextSession=true;return true};
  controls.__myfinhubQaHeldSessionCount=()=>heldSessionReads.length;
  controls.__myfinhubQaReleaseSession=()=>{
    const complete=heldSessionReads.shift();
    if(!complete)return false;
    complete();return true;
  };
  globalThis.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
    const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const url=new URL(raw,location.href);
    if(url.pathname==='/api/auth/session'){
      const payload=mode==='mfa'
        ?{authenticated:false,email:'qa@example.invalid',mfaRequired:true,mfaEnrollmentRequired:false}
        :{authenticated:true,email:'qa@example.invalid',mfaRequired:false,mfaEnrollmentRequired:false};
      const fresh=()=>new Response(JSON.stringify(payload),{status:200,headers:{'content-type':'application/json'}});
      if(holdNextSession){
        holdNextSession=false;
        return await new Promise<Response>(resolve=>heldSessionReads.push(()=>resolve(fresh())));
      }
      return fresh();
    }
    return originalFetch(input,init);
  };
}

const QA_PERSISTENCE_PROBE_SCREEN=new URLSearchParams(location.search).get('screen')==='persistence-probe';
// QA-only: exercise the actual finance hook without Production APIs.
const QA_HISTORY_HOOK_PROBE=new URLSearchParams(location.search).get('history-test')==='1';
if(QA_PERSISTENCE_PROBE_SCREEN){
  const originalFetch=globalThis.fetch.bind(globalThis);
  let backend=qaFinanceData();
  let mode:'success'|'offline'|'pending'|'held'|'conflict'='success';
  const heldResponses:Array<()=>void>=[];
  const heldReadResponses:Array<(fail:boolean)=>void>=[];
  let holdNextRead=false;
  let revision=1;
  let putCount=0;
  let historyMoveCount=0;
  let rejectNextHistoryMove=false;
  let rejectHistoryAfterSteps=0;
  let importHistoryCase:'read-failure'|'revision-mismatch'|null=null;
  // Only the isolated hook QA can reject before advancing finance/history.
  let importRejectOnce:'conflict'|'unavailable'|null=null;
  let loseNextImportReceipt=false;
  let importAttempts=0;
  let importCommits=0;
  type QaSnapshot={id:string;parentId:string|null;state:FinanceData['state'];label:string};
  const snapshots:QaSnapshot[]=[{id:'1',parentId:null,state:structuredClone(backend.state),label:'QA persistence baseline'}];
  let cursorIndex=0;
  let nextPointId=1;
  const control=globalThis as typeof globalThis & {
    __myfinhubQaPersistenceMode?:(next:'success'|'offline'|'pending'|'held'|'conflict')=>void;
    __myfinhubQaReleaseSave?:()=>boolean;
    __myfinhubQaPersistencePutCount?:()=>number;
    __myfinhubQaHoldNextRead?:()=>boolean;
    __myfinhubQaReleaseRead?:(fail?:boolean)=>boolean;
    __myfinhubQaHeldReadCount?:()=>number;
    __myfinhubQaHistoryMoveCount?:()=>number;
    __myfinhubQaRejectNextHistoryMove?:()=>boolean;
    __myfinhubQaRejectHistoryAfterSteps?:(steps:number)=>boolean;
    __myfinhubQaImportHistoryCase?:(next:'read-failure'|'revision-mismatch')=>boolean;
    __myfinhubQaRejectNextImport?:(next:'conflict'|'unavailable')=>boolean;
    __myfinhubQaImportAttemptCount?:()=>number;
    __myfinhubQaImportCommitCount?:()=>number;
    __myfinhubQaAdvanceRemoteRevision?:()=>boolean;
    __myfinhubQaLoseNextImportReceipt?:()=>boolean;
  };
  control.__myfinhubQaPersistenceMode=(next)=>{mode=next};
  control.__myfinhubQaReleaseSave=()=>{const release=heldResponses.shift();if(!release)return false;release();return true};
  control.__myfinhubQaPersistencePutCount=()=>putCount;
  control.__myfinhubQaHoldNextRead=()=>{holdNextRead=true;return true};
  control.__myfinhubQaReleaseRead=(fail=false)=>{const release=heldReadResponses.shift();if(!release)return false;release(fail);return true};
  control.__myfinhubQaHeldReadCount=()=>heldReadResponses.length;
  control.__myfinhubQaHistoryMoveCount=()=>historyMoveCount;
  control.__myfinhubQaRejectNextHistoryMove=()=>{rejectNextHistoryMove=true;return true};
  control.__myfinhubQaRejectHistoryAfterSteps=steps=>{rejectHistoryAfterSteps=steps;return true};
  control.__myfinhubQaImportHistoryCase=next=>{importHistoryCase=next;return true};
  control.__myfinhubQaRejectNextImport=next=>{if(!QA_HISTORY_HOOK_PROBE)return false;importRejectOnce=next;return true};
  control.__myfinhubQaImportAttemptCount=()=>importAttempts;
  control.__myfinhubQaImportCommitCount=()=>importCommits;
  control.__myfinhubQaLoseNextImportReceipt=()=>{if(!QA_HISTORY_HOOK_PROBE)return false;loseNextImportReceipt=true;return true};
  // Simulates another accepted session changing the server revision after
  // this hook loaded its current revision, before its import confirmation.
  control.__myfinhubQaAdvanceRemoteRevision=()=>{if(!QA_HISTORY_HOOK_PROBE)return false;revision+=1;return true};
  const history=()=>QA_HISTORY_HOOK_PROBE?({
    available:true,generation:String(revision),financeRevision:String(revision),
    currentPointId:snapshots[cursorIndex]!.id,
    canUndo:cursorIndex>0,canRedo:cursorIndex<snapshots.length-1,
    undoDepth:cursorIndex,redoDepth:snapshots.length-cursorIndex-1,
    points:[...snapshots].reverse().map(point=>({
      id:point.id,parentId:point.parentId,label:point.label,
      createdAt:'2026-08-17T12:00:00.000Z',
      current:point.id===snapshots[cursorIndex]!.id,
    })),
  }):({
    available:true,generation:String(revision),financeRevision:String(revision),currentPointId:String(revision),
    canUndo:false,canRedo:false,undoDepth:0,redoDepth:0,
    points:[{id:String(revision),parentId:null,label:'QA persistence baseline',createdAt:'2026-08-17T12:00:00.000Z',current:true}],
  });
  const savedReceipt=(payload?:{state?:FinanceData['state'];historyLabel?:string})=>{
    if(QA_HISTORY_HOOK_PROBE&&payload?.state){
      const previous=snapshots[cursorIndex]!;
      snapshots.splice(cursorIndex+1); // A successful new write invalidates redo descendants.
      snapshots.push({id:String(++nextPointId),parentId:previous.id,
        state:structuredClone(payload.state),label:payload.historyLabel??'QA finance edit'});
      cursorIndex=snapshots.length-1;
      backend={...backend,state:structuredClone(payload.state)};
    }
    revision+=1;return new Response(JSON.stringify({revision:String(revision),filePath:'QA persistence backend',lastSavedAt:'2026-08-17T12:00:01.000Z',history:history()}),{status:200,headers:{'content-type':'application/json'}})};
  globalThis.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
    const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const url=new URL(raw,location.href);
    if(url.pathname==='/api/data'&&(!init?.method||init.method==='GET')){
      const response=new Response(JSON.stringify({data:backend,revision:String(revision),filePath:'QA persistence backend',lastSavedAt:'2026-08-17T12:00:00.000Z'}),{status:200,headers:{'content-type':'application/json'}});
      if(holdNextRead){
        holdNextRead=false;
        return await new Promise<Response>((resolve,reject)=>heldReadResponses.push(fail=>{
          if(fail)reject(new TypeError('Synthetic stale finance GET failure'));
          else resolve(response);
        }));
      }
      return response;
    }
    if(url.pathname==='/api/import'&&init?.method==='POST'){
      importAttempts+=1;
      const rejected=importRejectOnce;
      importRejectOnce=null;
      if(QA_HISTORY_HOOK_PROBE&&rejected){
        return new Response(JSON.stringify({code:rejected==='conflict'?'REVISION_CONFLICT':'QA_IMPORT_UNAVAILABLE',
          error:rejected==='conflict'?'Synthetic pre-commit revision conflict':'Synthetic pre-commit import unavailable'}),
          {status:rejected==='conflict'?409:503,headers:{'content-type':'application/json'}});
      }
      // Exercise the actual browser If-Match header, not only a forced 409.
      if(QA_HISTORY_HOOK_PROBE&&new Headers(init.headers).get('if-match')!==String(revision)){
        return new Response(JSON.stringify({code:'REVISION_CONFLICT',error:'Synthetic stale import revision'}),
          {status:409,headers:{'content-type':'application/json'}});
      }
      backend=JSON.parse(String(init.body||'{}')) as FinanceData;
      importCommits+=1;
      if(QA_HISTORY_HOOK_PROBE){
        snapshots.splice(0,snapshots.length,{id:String(++nextPointId),parentId:null,
          state:structuredClone(backend.state),label:'QA import baseline'});
        cursorIndex=0; // Fixture reset, not Production import Undo semantics.
      }
      revision+=1;
      if(QA_HISTORY_HOOK_PROBE&&loseNextImportReceipt){
        loseNextImportReceipt=false;
        // The database committed; only the HTTP acknowledgement was lost.
        throw new TypeError('Synthetic network loss after committed import');
      }
      return new Response(JSON.stringify({data:backend,revision:String(revision),filePath:'QA persistence backend',lastSavedAt:'2026-08-17T12:00:02.000Z'}),{status:200,headers:{'content-type':'application/json'}});
    }
    if(url.pathname==='/api/history'&&(!init?.method||init.method==='GET')){
      const caseToSimulate=importHistoryCase;
      importHistoryCase=null;
      if(caseToSimulate==='read-failure')return new Response(JSON.stringify({code:'QA_HISTORY_READ_UNAVAILABLE',error:'Synthetic history read failure after accepted import'}),{status:503,headers:{'content-type':'application/json'}});
      const envelope=history();
      return new Response(JSON.stringify(caseToSimulate==='revision-mismatch'?{...envelope,financeRevision:String(revision+1)}:envelope),{status:200,headers:{'content-type':'application/json'}});
    }
    if(QA_HISTORY_HOOK_PROBE&&url.pathname==='/api/history'&&init?.method==='POST'){
      historyMoveCount+=1;
      const headers=new Headers(init.headers);
      const request=JSON.parse(String(init.body||'{}')) as {action?:string};
      const valid=headers.get('if-match')===String(revision)
        &&headers.get('x-rheomiq-history-generation')===String(revision);
      const destination=request.action==='undo'?cursorIndex-1:request.action==='redo'?cursorIndex+1:-1;
      const forcedFailure=rejectHistoryAfterSteps>0&&--rejectHistoryAfterSteps===0;
      if(rejectNextHistoryMove||forcedFailure||!valid||destination<0||destination>=snapshots.length){
        rejectNextHistoryMove=false;
        return new Response(JSON.stringify({code:'HISTORY_CURSOR_CONFLICT',error:'Synthetic rejected history move'}),
          {status:409,headers:{'content-type':'application/json'}});
      }
      cursorIndex=destination;
      backend={...backend,state:structuredClone(snapshots[cursorIndex]!.state)};
      revision+=1;
      return new Response(JSON.stringify({data:backend,revision:String(revision),
        filePath:'QA persistence backend',lastSavedAt:'2026-08-17T12:00:03.000Z',history:history()}),
        {status:200,headers:{'content-type':'application/json'}});
    }
    if(url.pathname==='/api/data'&&init?.method==='PUT'){
      putCount+=1;
      const payload=QA_HISTORY_HOOK_PROBE
        ?JSON.parse(String(init.body||'{}')) as {state?:FinanceData['state'];historyLabel?:string}
        :undefined;
      if(mode==='offline')throw new TypeError('Synthetic offline finance save');
      if(mode==='pending')return await new Promise<Response>(()=>{});
      if(mode==='held')return await new Promise<Response>(resolve=>heldResponses.push(()=>resolve(savedReceipt(payload))));
      if(mode==='conflict')return new Response(JSON.stringify({code:'REVISION_CONFLICT',error:'QA write conflict'}),{status:409,headers:{'content-type':'application/json'}});
      return savedReceipt(payload);
    }
    return originalFetch(input,init);
  };
}

const QA_PAGES:PageId[]=['dashboard','transactions','savings','cards','credit','loans','lending','recurring','planning','attention','reports','settings'];
const QA_PAGE_HEADINGS:Record<PageId,string>={dashboard:'Οι λογαριασμοί μου',transactions:'Συναλλαγές',savings:'Αποταμίευση',cards:'Κάρτες',credit:'Πιστωτική Κάρτα',loans:'Δόσεις & Δάνεια',lending:'Δανεικά & επιστροφές',recurring:'Πάγια & Συνδρομές',planning:'Προγραμματισμός & πρόβλεψη ρευστότητας',attention:'Έλεγχος',reports:'Αναφορές · Η οικονομική εικόνα του μήνα',settings:'Ρυθμίσεις'};
const quickToken=()=>`qa-quick-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
type DistributiveOmit<T,K extends PropertyKey>=T extends unknown?Omit<T,K>:never;
type SpecialQuickContext=DistributiveOmit<Exclude<QuickActionContext,{mode:'generic'}>,'token'>;

function Crash(): never { throw new Error('synthetic-render-failure'); }
const QA_MISSING_LAZY_RESOURCE='/__myfinhub_missing_lazy_resource__.js';
const LazyResourceFailure=lazy(async()=>{
  await import(/* @vite-ignore */ QA_MISSING_LAZY_RESOURCE);
  return {default:()=>null};
});
function initialSaveState(raw:string|null):SaveState{return raw==='error'||raw==='conflict'||raw==='saving'||raw==='loading'?raw:'saved'}
function initialPage(raw:string|null):PageId{if(raw==='review')return 'attention';return QA_PAGES.includes(raw as PageId)?raw as PageId:'dashboard'}
function initialTextSize(raw:string|null):TextSizePreference{return raw==='compact'||raw==='large'?raw:'normal'}
function buildQaData(params:URLSearchParams){
  const next=qaFinanceData();
  if(params.get('state')==='viva-mark'){
    // Exact synthetic account keeps its canonical payroll role; only provider artwork changes.
    next.state.settings.accountOverrides={
      ...(next.state.settings.accountOverrides??{}),
      ...Object.fromEntries(next.seed.accounts.filter(account=>account.id==='piraeus-payroll').map(account=>[
        account.id,{...account,provider:'viva',providerId:'viva'},
      ])),
    };
  }
  if(params.get('state')==='planning-overdue'){
    next.state.scheduled=next.state.scheduled?.map(item=>item.id==='qa-scheduled-transfer'?{...item,dueDate:'2026-08-16'}:item);
  }
  if(params.get('state')==='approved-icon-taxonomy'){
    next.state.settings.expenseCategoryTree=OWNER_EXPENSE_TREE.map(item=>({...item,subcategories:[...item.subcategories]}));
    next.state.settings.incomeCategoryTree=OWNER_INCOME_TREE.map(item=>({...item,subcategories:[...item.subcategories]}));
    next.state.settings.expenseCategories=OWNER_EXPENSE_TREE.map(item=>item.name);
    next.state.settings.incomeCategories=OWNER_INCOME_TREE.map(item=>item.name);
    next.state.settings.categoryIconPack='lucide';
    next.state.settings.categoryIcons={};next.state.settings.subcategoryIcons={};
    next.state.settings.categoryIconPackSelections={};next.state.settings.subcategoryIconPackSelections={};
  }
  if(params.get('card-vault')==='ready')next.state.cards=(next.state.cards??[]).map(card=>card.id==='qa-debit-card'?{...card,last4:'4242',vaultRef:'qa-debit-card'}:card);
  if(params.get('motion')==='reduced')next.state.settings.motion='reduced';
  next.state.settings.textSize=initialTextSize(params.get('text'));
  next.state.budgets=next.state.budgets??[];next.state.transactionRules=next.state.transactionRules??[];next.state.deletedCards=next.state.deletedCards??[];
  if(params.get('state')==='minimal'){
    next.seed.transactions=next.seed.transactions.slice(0,1);next.seed.recurring=next.seed.recurring.slice(0,1);next.seed.loans=next.seed.loans.slice(0,1);next.seed.lending=next.seed.lending.slice(0,1);
    const debit=(next.state.cards??[]).find(card=>card.kind!=='credit');const credit=(next.state.cards??[]).find(card=>card.kind==='credit');next.state.cards=[debit,credit].filter((card):card is PaymentCard=>Boolean(card));
    const retainedCardIds=new Set((next.state.cards??[]).map(card=>card.id));
    next.state.creditStatements=(next.state.creditStatements??[]).filter(statement=>retainedCardIds.has(statement.cardId)).slice(0,1);
    const retainedStatementIds=new Set((next.state.creditStatements??[]).map(statement=>statement.id));
    const compatibleEvents=(next.state.events??[]).filter(event=>(!event.cardId||retainedCardIds.has(event.cardId))&&(!event.statementId||retainedStatementIds.has(event.statementId)));
    const onePerKind=compatibleEvents.filter((event,index,all)=>all.findIndex(item=>item.kind===event.kind)===index);
    next.state.events=onePerKind.slice(0,8);next.state.scheduled=(next.state.scheduled??[]).slice(0,1);next.state.recurringCustom=(next.state.recurringCustom??[]).slice(0,1);next.state.customLoans=(next.state.customLoans??[]).slice(0,1);next.state.lendingCustom=(next.state.lendingCustom??[]).slice(0,1);
    next.state.budgets=(next.state.budgets??[]).slice(0,1);next.state.savingsGoals=(next.state.savingsGoals??[]).slice(0,1);next.state.transactionRules=(next.state.transactionRules??[]).slice(0,1);
  }
  if(params.get('state')==='split-review'){
    next.seed.transactions=[...next.seed.transactions,{id:'qa-review-split',date:'2026-08-18',type:'expense',accountId:'piraeus-payroll',amount:20,note:'Επιστροφή: 5€\nΑγορά: 15€',category:'Άλλα',source:'qa'}];
  }
  if(params.get('state')==='empty'){
    next.seed.transactions=[];next.seed.recurring=[];next.seed.loans=[];next.seed.lending=[];next.seed.snapshots=next.seed.snapshots.map(snapshot=>({...snapshot,balances:{...snapshot.balances,'piraeus-payroll':1000,'piraeus-savings':1000,cash:1000}}));next.state.events=[];next.state.scheduled=[];next.state.recurringCustom=[];next.state.recurringOverrides={};next.state.customLoans=[];next.state.loanOverrides={};next.state.cards=[];next.state.deletedCards=[];next.state.cardBanks=[];next.state.reviewDecisions={};next.state.attentionDecisions={};next.state.budgets=[];next.state.savingsGoals=[];next.state.transactionRules=[];
  }
  if(params.get('state')==='extreme'){
    next.state.settings.accountNames={...next.state.settings.accountNames,'piraeus-payroll':'Κύριος λογαριασμός μισθοδοσίας με εξαιρετικά μεγάλο όνομα για έλεγχο διάταξης'};
    next.state.events=[...(next.state.events??[]),...Array.from({length:36},(_,index)=>({id:`extreme-${index}`,date:`2026-08-${String((index%17)+1).padStart(2,'0')}`,kind:'expense' as const,amount:index===0?987654.32:10+index,note:index===0?'Πολύ μεγάλη περιγραφή συναλλαγής που ελέγχει αναδίπλωση κειμένου χωρίς να δημιουργεί οριζόντια κύλιση ή επικάλυψη στα κουμπιά και στα ποσά':index===1?`Unicode δοκιμή 👩🏽‍💻 Cafe\u0301 · «ειδικά» / σύμβολα — ${'Α'.repeat(180)}`:'Επαναλαμβανόμενη δοκιμαστική κίνηση',category:'Σταθερά έξοδα',accountId:'piraeus-payroll',legs:[{accountId:'piraeus-payroll',amount:-(index===0?987654.32:10+index)}],source:'user' as const,createdAt:`2026-08-17T12:${String(index%60).padStart(2,'0')}:00.000Z`,updatedAt:`2026-08-17T12:${String(index%60).padStart(2,'0')}:00.000Z`}))];
    next.state.recurringCustom=[...(next.state.recurringCustom??[]),...Array.from({length:18},(_,index)=>({id:`rec-extreme-${index}`,name:`Συνδρομή με μεγάλο όνομα ${index+1}`,amount:10+index,day:(index%28)+1,accountId:'piraeus-payroll',category:'Σταθερά έξοδα',active:true,status:'active' as const,source:'qa'}))];
    next.state.scheduled=[...(next.state.scheduled??[]),...Array.from({length:18},(_,index)=>({id:`scheduled-extreme-${index}`,dueDate:`2026-${String(8+Math.floor((index+1)/28)).padStart(2,'0')}-${String((index%27)+1).padStart(2,'0')}`,kind:'expense' as const,amount:index===0?123456.78:20+index,note:index===0?'Πολύ μεγάλη περιγραφή προγραμματισμένης πληρωμής για έλεγχο αναδίπλωσης χωρίς overlap στα actions και στο ποσό':`Προγραμματισμένη κίνηση ${index+1}`,category:'Σταθερά έξοδα',accountId:'piraeus-payroll',status:'pending' as const,createdAt:'2026-08-10T10:00:00.000Z',updatedAt:'2026-08-10T10:00:00.000Z'}))];
  }
  if(params.get('state')==='large'){
    const stamp='2026-08-17T12:00:00.000Z';
    next.state.events=[...(next.state.events??[]),...Array.from({length:1500},(_,index)=>({
      id:`large-event-${String(index).padStart(4,'0')}`,
      date:`2026-08-${String((index%28)+1).padStart(2,'0')}`,
      kind:'expense' as const,
      amount:1+(index%250)/10,
      note:index===1499?'Large dataset unique search target':`Large dataset transaction ${index+1}`,
      category:index%3===0?'Τρόφιμα':index%3===1?'Μετακινήσεις':'Σταθερά έξοδα',
      accountId:'piraeus-payroll',
      legs:[{accountId:'piraeus-payroll',amount:-(1+(index%250)/10)}],
      source:'user' as const,createdAt:stamp,updatedAt:stamp,
    }))];
    next.state.recurringCustom=[...(next.state.recurringCustom??[]),...Array.from({length:120},(_,index)=>({
      id:`large-recurring-${index}`,name:`Large recurring ${index+1}`,amount:5+(index%25),day:(index%28)+1,
      accountId:'piraeus-payroll',category:'Σταθερά έξοδα',active:true,status:'active' as const,source:'qa',
    }))];
    next.state.scheduled=[...(next.state.scheduled??[]),...Array.from({length:120},(_,index)=>({
      id:`large-scheduled-${index}`,dueDate:`2026-08-${String((index%28)+1).padStart(2,'0')}`,kind:'expense' as const,
      amount:10+(index%40),note:`Large scheduled ${index+1}`,category:'Σταθερά έξοδα',accountId:'piraeus-payroll',
      status:'pending' as const,createdAt:stamp,updatedAt:stamp,
    }))];
    const largeCategories=Array.from({length:80},(_,index)=>`QA Κατηγορία ${String(index+1).padStart(3,'0')}`);
    next.state.settings.expenseCategories=[...new Set([...(next.state.settings.expenseCategories??[]),...largeCategories])];
    next.state.settings.expenseCategoryTree=[
      ...(next.state.settings.expenseCategoryTree??next.state.settings.expenseCategories.filter(name=>!largeCategories.includes(name)).map(name=>({name,subcategories:[]}))),
      ...largeCategories.map(name=>({name,subcategories:[]})),
    ];
    next.state.budgets=[...(next.state.budgets??[]),...largeCategories.map((category,index)=>({
      id:`large-budget-${index}`,month:'2026-08',scope:'category' as const,category,amount:100+(index%20)*5,
      alertThreshold:.8,createdAt:stamp,updatedAt:stamp,
    }))];
    next.state.transactionRules=[...(next.state.transactionRules??[]),...Array.from({length:80},(_,index)=>({
      id:`large-rule-${index}`,name:`Large rule ${index+1}`,enabled:true,priority:index,scopes:['manual' as const],
      match:{description:`large-rule-token-${index}`,mode:'contains' as const},action:{category:largeCategories[index]},
      createdAt:stamp,updatedAt:stamp,
    }))];
  }
  if(params.get('state')==='credit-future-payment'){
    const earlier=(next.state.events??[]).find(event=>event.id==='evt-card-payment-later');
    if(earlier)next.state.events=[...(next.state.events??[]),{
      ...earlier,id:'qa-future-statement-payment',date:'2026-08-20',amount:90,
      creditDelta:90,note:'QA Future Payment',legs:earlier.legs.map(leg=>({...leg,amount:leg.amount*9})),
    }];
  }
  if(params.get('state')==='credit-limit-long')next.state.cards=(next.state.cards??[]).map(card=>card.kind==='credit'?{...card,creditLimit:12345678.90}:card);
  if(params.get('state')==='overlimit')next.state.cards=(next.state.cards??[]).map(card=>card.kind==='credit'?{...card,creditLimit:100}:card);
  if(params.get('state')==='cards-rich'){
    const cards=next.state.cards??[],base=cards.find(card=>card.id==='qa-debit-card');
    if(base){
      const variants=[
        {id:'qa-card-revolut',bankId:'revolut',nickname:'QA Revolut',kind:'debit' as const,designId:'revolut-sage',network:'mastercard' as const,last4:'2202'},
        {id:'qa-card-alpha',bankId:'alpha',nickname:'QA Alpha',kind:'debit' as const,designId:'alpha-bonus',network:'visa' as const,last4:'3303'},
        {id:'qa-card-payzy',bankId:'payzy',nickname:'QA Payzy',kind:'prepaid' as const,designId:'payzy-neo',network:'visa' as const,last4:'4404'},
        {id:'qa-card-viva',bankId:'viva',nickname:'QA Viva',kind:'debit' as const,designId:'viva-cobalt',network:'mastercard' as const,last4:'5505'},
      ];
      next.state.cards=[...cards,...variants.map((item,index)=>({...base,...item,createdAt:`2026-08-${String(3+index).padStart(2,'0')}T07:00:00.000Z`,updatedAt:`2026-08-${String(3+index).padStart(2,'0')}T07:00:00.000Z`}))];
    }
  }
  if(params.get('state')==='credit-greek-nickname'||params.get('state')==='credit-greek-nickname-payzy'){
    const payzy=params.get('state')==='credit-greek-nickname-payzy';
    next.state.cards=(next.state.cards??[]).map(card=>card.kind==='credit'&&card.active!==false?{...card,nickname:'Ύψος ΐΰ',...(payzy?{bankId:'payzy',designId:'payzy-neo'}:{})}:card);
  }
  if(params.get('state')==='credit-first-card')next.state.cards=(next.state.cards??[]).filter(card=>card.kind!=='credit');
  if(params.get('state')==='credit-stack'||params.get('state')==='credit-stack-long'){
    const cards=next.state.cards??[],base=cards.find(card=>card.kind==='credit'&&card.active!==false);
    if(base){
      const providers=['revolut','alpha','payzy','viva','piraeus'] as const;
      const designs=['revolut-sage','alpha-bonus','payzy-neo','viva-cobalt','piraeus-midnight'] as const;
      const total=params.get('state')==='credit-stack-long'?24:6;
      const generated=Array.from({length:Math.max(0,total-1)},(_,index)=>({...base,id:`qa-credit-stack-${index+2}`,bankId:providers[index%providers.length],nickname:`QA Credit ${index+2}`,designId:designs[index%designs.length],network:index%2===0?'mastercard' as const:'visa' as const,last4:String(5100+index).padStart(4,'0'),creditLimit:1500+(index*100),statementClosingDay:undefined,statementDueDay:undefined,statementBoundaryRule:undefined,createdAt:`2026-08-${String((index%20)+2).padStart(2,'0')}T08:00:00.000Z`,updatedAt:`2026-08-${String((index%20)+2).padStart(2,'0')}T08:00:00.000Z`}));
      next.state.cards=[...cards.filter(card=>card.kind!=='credit'||card.active===false),base,...generated];
    }
  }
  if(params.get('card-vault')==='credit-ready')next.state.cards=(next.state.cards??[]).map(card=>card.kind==='credit'&&card.active!==false?{...card,last4:'4242',vaultRef:card.id}:card);
  if(params.get('state')==='loans-liability'){
    next.seed.loans=[];next.state.loanOverrides={};next.state.loanExtra={};
    next.state.customLoans=[{id:'qa-external-liability',name:'QA External Loan',total:120,installment:30,installments:4,kind:'loan',accountingMode:'liability-repayment',principalBaseline:{date:'2026-08-01',principal:100},firstExpectedDate:'2026-08-17',defaultAccountId:'piraeus-payroll'}];
    next.state.events=[];
  }
  if(params.get('state')==='loans-long'||params.get('state')==='loans-future'||params.get('state')==='loans-completed'){
    const longLoan:Loan={id:'qa-loan-120',name:'QA 120 δόσεις',total:12000,installment:100,installments:120,paidCount:params.get('state')==='loans-completed'?120:60,day:'15',provider:'QA Provider',source:'qa',kind:'loan',accountingMode:'expense-per-installment',defaultAccountId:'piraeus-payroll',firstExpectedDate:'2026-01-15',longTermRecurring:true};
    next.seed.loans=[];next.state.customLoans=[longLoan];next.state.loanOverrides={};next.state.loanExtra={};
    if(params.get('state')==='loans-future'){
      const future=createEvent({kind:'expense',date:'2026-08-29',amount:100,note:'Future installment must not count yet',accountId:'piraeus-payroll'});
      future.loanId=longLoan.id;future.id='qa-loan-future-payment';
      next.state.events=[...(next.state.events??[]),future];
    }
  }
  if(params.get('state')==='lending-rich'||params.get('state')==='lending-future'){
    const people=['Άννα Παπαδοπούλου','Γιώργος Νικολάου','Ελένη Δημητρίου','Νίκος Κωνσταντίνου','Μαρία Αντωνίου'];
    const additions=people.flatMap((person,index)=>{
      const lent=createEvent({kind:'lending',date:`2026-08-${String(6+index).padStart(2,'0')}`,amount:80+(index*25),note:`QA δανεικά ${index+1}`,accountId:'piraeus-payroll',person});
      lent.id=`qa-lending-rich-${index}-lent`;lent.createdAt=`2026-08-${String(6+index).padStart(2,'0')}T10:00:00.000Z`;lent.updatedAt=lent.createdAt;
      if(index>1)return [lent];
      const repaid=createEvent({kind:'repayment',date:`2026-08-${String(13+index).padStart(2,'0')}`,amount:20+(index*10),note:`QA επιστροφή ${index+1}`,accountId:'piraeus-payroll',person});
      repaid.id=`qa-lending-rich-${index}-repaid`;repaid.createdAt=`2026-08-${String(13+index).padStart(2,'0')}T10:00:00.000Z`;repaid.updatedAt=repaid.createdAt;
      return [lent,repaid];
    });
    next.state.events=[...(next.state.events??[]),...additions];
    if(params.get('state')==='lending-future'){
      const repayment=createEvent({kind:'repayment',date:'2026-08-29',amount:60,note:'QA future repayment must not settle balance today',person:people[0],accountId:'piraeus-payroll'});
      const lending=createEvent({kind:'lending',date:'2026-08-30',amount:210,note:'QA future loan not yet outstanding',person:people[4],accountId:'piraeus-payroll'});
      repayment.id='qa-lending-future-repaid';lending.id='qa-lending-future-lent';
      next.state.events=[...(next.state.events??[]),repayment,lending];
    }
  }
  if(params.get('state')==='recurring-cycles'){
    // December/January rollover, explicitly linked actual dates, and a known
    // missed November cycle. Synthetic only, isolated from the default fixture.
    next.seed.transactions=[];next.state.customTransactions=[];next.state.overrides={};next.state.deleted=[];
    next.seed.recurring=[];next.seed.subscriptions=[];next.state.recurringOverrides={};
    const base={amount:12,accountId:'piraeus-payroll',category:'Σταθερά έξοδα',active:true,status:'active' as const,source:'qa',recurrenceUnit:'month' as const,recurrenceInterval:1};
    next.state.recurringCustom=[
      {...base,id:'qa-cycle-paid',name:'QA Δεκέμβριος',day:5,firstExpectedDate:'2026-12-05'},
      {...base,id:'qa-cycle-missed',name:'QA Νοέμβριος — Πολύ μεγάλη ελληνική ονομασία επαναλαμβανόμενης υπηρεσίας',day:28,firstExpectedDate:'2026-11-28'},
      {...base,id:'qa-cycle-partial',name:'QA Μεταβλητό',amount:20,amountMode:'variable',estimateMin:15,estimateMax:25,day:3,firstExpectedDate:'2026-12-03'},
      {...base,id:'qa-cycle-undated',name:'QA Άγνωστη ημερομηνία',day:null,firstExpectedDate:null},
      {...base,id:'qa-cycle-unknown-price',name:'QA Άγνωστη τιμή',day:20,firstExpectedDate:'2026-12-20',priceHistory:[{effectiveDate:'2027-02-01',amount:12,amountMode:'fixed' as const}]},
      {...base,id:'qa-cycle-paused',name:'QA Ανενεργό',active:false,status:'paused',day:1,firstExpectedDate:'2026-11-01'},
    ];
    next.state.events=[
      {...createEvent({kind:'expense',date:'2026-12-06',amount:12,note:'QA Paid',category:base.category,accountId:base.accountId,recurringId:'qa-cycle-paid',recurringCycle:{dueDate:'2026-12-05',settled:true}}),id:'qa-dec-paid'},
      {...createEvent({kind:'expense',date:'2026-12-04',amount:5,note:'QA Partial',category:base.category,accountId:base.accountId,recurringId:'qa-cycle-partial',recurringCycle:{dueDate:'2026-12-03',settled:false}}),id:'qa-dec-partial'},
      {...createEvent({kind:'expense',date:'2026-11-02',amount:12,note:'QA Paused history',category:base.category,accountId:base.accountId,recurringId:'qa-cycle-paused',recurringCycle:{dueDate:'2026-11-01',settled:true}}),id:'qa-nov-paid'},
    ];
  }
  if(params.get('state')==='recurring-rich'){
    const categories=['Τηλεπικοινωνίες','Διασκέδαση','Σταθερά έξοδα'];
    next.seed.recurring=[];next.state.recurringOverrides={};
    next.state.recurringCustom=Array.from({length:9},(_,index):RecurringItem=>({id:`qa-recurring-rich-${index+1}`,name:`QA Πάγιο ${index+1}`,amount:12+(index*7),day:(index%24)+1,firstExpectedDate:`2026-08-${String((index%20)+1).padStart(2,'0')}`,endDate:index%3===0?'2027-08-01':null,accountId:'piraeus-payroll',category:categories[index%categories.length],active:true,status:'active',source:'qa',recurrenceUnit:index%4===0?'year':'month',recurrenceInterval:index%4===0?1:(index%3)+1}));
  }
  if(params.get('state')==='recurring-branding'){
    next.seed.recurring=[];next.state.recurringOverrides={};
    next.state.recurringCustom=[
      {id:'qa-service-branded',name:params.has('recurring-branding-long-name')?'QA Streaming — Πολύ μεγάλη ελληνική ονομασία υπηρεσίας με ανανέωση συνδρομής και δοκιμή αναγνωσιμότητας':'QA Streaming',amount:14.99,day:18,firstExpectedDate:'2026-08-18',endDate:null,accountId:'piraeus-payroll',category:'Διασκέδαση',active:true,status:'active',source:'qa',recurrenceUnit:'month',recurrenceInterval:1,logoAssetKey:'service-asset-aaaaaaaaaaaaaaaaaaaaaaaa'},
      {id:'qa-service-fallback',name:'QA Utility',amount:31.20,day:22,firstExpectedDate:'2026-08-22',endDate:null,accountId:'piraeus-payroll',category:'Σταθερά έξοδα',active:true,status:'active',source:'qa',recurrenceUnit:'month',recurrenceInterval:1},
      {id:'qa-service-paused',name:'QA Paused Service',amount:7.50,day:8,firstExpectedDate:'2026-08-08',endDate:null,accountId:'piraeus-payroll',category:'Τηλεπικοινωνίες',active:false,status:'paused',source:'qa',recurrenceUnit:'month',recurrenceInterval:1,logoAssetKey:'service-asset-cccccccccccccccccccccccc'},
    ];
  }
  if(params.get('state')==='forecast-negative')next.state.scheduled=[...(next.state.scheduled??[]),{id:'qa-negative-forecast',dueDate:'2026-08-18',kind:'expense',amount:3000,note:'Μεγάλη γνωστή υποχρέωση',category:'Σταθερά έξοδα',accountId:'piraeus-payroll',status:'pending',createdAt:'2026-08-10T10:00:00.000Z',updatedAt:'2026-08-10T10:00:00.000Z'}];
  if(params.get('state')==='command-transaction'){
    const event=createEvent({kind:'expense',date:'2026-07-15',amount:16,note:'Crossmonth Lookup Entry',category:'Τρόφιμα',accountId:'piraeus-payroll'});
    event.id='qa-crossmonth-command-event';
    next.state.events=[...(next.state.events??[]),event];
  }
  if(params.get('state')==='rules-priority-boundary'){
    const stamp='2026-08-17T12:00:00.000Z';
    next.state.transactionRules=[
      {id:'qa-rule-priority-first',name:'QA Priority First',enabled:true,priority:100,scopes:['manual'],match:{description:'QA Priority',mode:'contains'},action:{category:'Τρόφιμα'},createdAt:stamp,updatedAt:stamp},
      {id:'qa-rule-priority-max',name:'QA Priority Max',enabled:true,priority:1_000_000,scopes:['manual'],match:{description:'QA Priority',mode:'contains'},action:{category:'Άλλο'},createdAt:stamp,updatedAt:stamp},
    ];
  }
  if(params.get('state')==='savings-no-operating-bank'){
    // Every bank is a term deposit in this negative fixture, leaving only
    // cash wallets and savings accounts. Neither can fund a new saving event.
    next.state.settings.accountOverrides={
      ...(next.state.settings.accountOverrides??{}),
      ...Object.fromEntries(next.seed.accounts.filter(account=>account.kind==='bank').map(account=>[
        account.id,{...account,bankAccountCategory:'term' as const},
      ])),
    };
    next.state.settings.defaultExpenseAccount='cash';
    next.state.settings.defaultIncomeAccount='cash';
  }
  if(params.get('state')==='savings-bank-transfer'){
    // Every Savings account in this fixture uses bank taxonomy. A legacy
    // kind=savings fallback must not make the contextual selector proof pass.
    const savingsSeeds=next.seed.accounts.filter(item=>item.kind==='savings');
    next.state.settings.accountOverrides={
      ...(next.state.settings.accountOverrides??{}),
      ...Object.fromEntries(savingsSeeds.map(account=>[account.id,{
        ...account,kind:'bank',bankAccountCategory:'savings' as const,showInQuickChoices:true,
      }])),
    };
    // Exercise fallback even when a configured default points at savings.
    next.state.settings.defaultExpenseAccount='piraeus-savings';
    next.state.settings.defaultIncomeAccount='piraeus-savings';
  }
  if(params.get('state')==='savings-expired-goal'){
    const stamp='2026-08-17T12:00:00.000Z';
    next.state.savingsGoals=[{id:'qa-goal-expired',name:'QA Expired Goal',targetAmount:500,targetDate:'2026-08-01',createdAt:stamp,updatedAt:stamp}];
  }
  if(params.get('state')==='savings-goal-receipts'){
    const stamp='2026-08-17T12:00:00.000Z';
    next.state.savingsGoals=[{id:'qa-goal-receipts',name:'QA Original Goal',targetAmount:500,targetDate:null,createdAt:stamp,updatedAt:stamp}];
  }
  if(params.get('state')==='budget-rules'||params.get('state')==='future-reporting'){
    const stamp='2026-08-17T12:00:00.000Z';
    const event=createEvent({kind:'expense',date:'2026-08-16',amount:90,note:'QA Market Match',category:'Σταθερά έξοδα',accountId:'piraeus-payroll'});event.createdAt=stamp;event.updatedAt=stamp;
    next.state.events=[...(next.state.events??[]),event];
    next.state.budgets=[{id:'budget:2026-08:%CF%83%CF%84%CE%B1%CE%B8%CE%B5%CF%81%CE%AC%20%CE%AD%CE%BE%CE%BF%CE%B4%CE%B1',month:'2026-08',scope:'category',category:'Σταθερά έξοδα',amount:50,alertThreshold:.8,createdAt:stamp,updatedAt:stamp}];
    next.state.transactionRules=[];
    if(params.get('state')==='future-reporting'){
      next.state.events=[...(next.state.events??[]),
        createEvent({kind:'expense',date:'2026-08-28',amount:5000,note:'Future QA Expense',accountId:'piraeus-payroll',category:'Σταθερά έξοδα'}),
        createEvent({kind:'saving_cash_offset',date:'2026-08-29',amount:730,note:'Future QA Saving',fromAccountId:'piraeus-payroll',toAccountId:'piraeus-savings'}),
      ];
    }
  }
  if(params.get('state')==='running-balance'){
    next.seed.transactions=[];next.state.customTransactions=[];next.state.overrides={};next.state.deleted=[];
    next.seed.snapshots=[{date:'2026-08-15',balances:{'piraeus-payroll':200,cash:100}}];
    next.state.events=[
      {...createEvent({kind:'transfer',date:'2026-08-16',amount:20,note:'QA Balance Exchange',fromAccountId:'piraeus-payroll',toAccountId:'cash'}),id:'qa-balance-a'},
      {...createEvent({kind:'expense',date:'2026-08-16',amount:2.01,note:'QA Balance Purchase',category:'Άλλο',accountId:'cash'}),id:'qa-balance-b'},
      {...createEvent({kind:'expense',date:'2026-08-17',amount:3,note:'QA Balance Bank Fee',category:'Άλλο',accountId:'piraeus-payroll'}),id:'qa-balance-c'},
    ];
  }
  if(params.get('state')==='expense-analysis'){
    // Exact synthetic income, actual expense and contribution flows; no historical or forecast mixing.
    next.seed.transactions=[];next.state.customTransactions=[];next.state.overrides={};next.state.deleted=[];
    next.state.reviewDecisions={};
    next.state.settings.categoryIdentities={
      'qa-needs':{id:'qa-needs',kind:'expense',label:'QA Ανάγκες',aliases:['QA Παλιές ανάγκες']},
      'qa-wants':{id:'qa-wants',kind:'expense',label:'QA Επιθυμίες',aliases:[]},
    };
    next.state.settings.expenseAnalysis={categoryDefaults:{'qa-needs':'needs','qa-wants':'wants'},overrides:[]};
    next.state.events=[
      {...createEvent({kind:'income',date:'2026-08-15',amount:1000,note:'QA Income',accountId:'piraeus-payroll'}),id:'qa-analysis-income'},
      {...createEvent({kind:'expense',date:'2026-08-16',amount:600,note:'QA Essential',category:'QA Παλιές ανάγκες',accountId:'piraeus-payroll'}),id:'qa-analysis-needs'},
      {...createEvent({kind:'expense',date:'2026-08-17',amount:250,note:'QA Optional',category:'QA Επιθυμίες',accountId:'piraeus-payroll'}),id:'qa-analysis-wants'},
      {...createEvent({kind:'saving_cash_offset',date:'2026-08-17',amount:150,note:'QA Contribution',fromAccountId:'piraeus-payroll',toAccountId:'piraeus-savings'}),id:'qa-analysis-saving'},
      {...createEvent({kind:'transfer',date:'2026-08-17',amount:25,note:'QA Neutral',fromAccountId:'piraeus-payroll',toAccountId:'cash'}),id:'qa-analysis-neutral'},
      {...createEvent({kind:'expense',date:'2026-08-25',amount:400,note:'QA Future',category:'QA Ανάγκες',accountId:'piraeus-payroll'}),id:'qa-analysis-future'},
    ];
  }
  if(params.get('state')==='budget-enhanced'){
    // Isolated deterministic owner-free budget fixture. No real finance data.
    const stamp='2026-08-17T12:00:00.000Z';
    const tree=next.state.settings.expenseCategoryTree??next.state.settings.expenseCategories.map(name=>({name,subcategories:[]}));
    next.state.settings.expenseCategoryTree=tree.some(item=>item.name==='Τρόφιμα')
      ?tree.map(item=>item.name==='Τρόφιμα'?{...item,subcategories:[...new Set([...item.subcategories,'Σούπερ μάρκετ'])]}:item)
      :[...tree,{name:'Τρόφιμα',subcategories:['Σούπερ μάρκετ']}];
    next.seed.transactions=[];
    next.state.customTransactions=[];
    next.state.overrides={};
    next.state.deleted=[];
    next.seed.recurring=[];
    next.state.recurringCustom=[];
    next.state.events=[
      {...createEvent({kind:'expense',date:'2026-07-09',amount:20,note:'QA July grocery',
        accountId:'piraeus-payroll',category:'Τρόφιμα'}),subcategory:'Σούπερ μάρκετ'},
      {...createEvent({kind:'expense',date:'2026-08-10',amount:20,note:'QA actual grocery',
        accountId:'piraeus-payroll',category:'Τρόφιμα'}),subcategory:'Σούπερ μάρκετ'}
    ];
    next.state.scheduled=[{id:'qa-known-due',kind:'expense',status:'pending',dueDate:'2026-08-20',
      amount:30,note:'QA grocery scheduled',accountId:'piraeus-payroll',
      category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',createdAt:stamp,updatedAt:stamp}];
    next.state.budgets=[{id:'qa-july-subcategory',month:'2026-07',scope:'subcategory',
      category:'Τρόφιμα',subcategory:'Σούπερ μάρκετ',amount:50,carryover:false,
      alertThreshold:.8,createdAt:stamp,updatedAt:stamp}];
  }
  if(params.get('state')==='reviewed-event-deletion'){
    const category=next.state.settings.expenseCategories[0]??'Άλλο';
    const make=(id:string,event:FinanceEvent)=>({...event,id:'qa-reviewed-'+id});
    next.seed.transactions=[];next.seed.lending=[];next.seed.loans=[];next.seed.recurring=[];next.seed.subscriptions=[];
    next.state.customTransactions=[];next.state.reviewDecisions={};next.state.overrides={};next.state.deleted=[];
    next.state.loanOverrides={};next.state.loanExtra={};next.state.recurringOverrides={};next.state.lendingCustom=[];next.state.lendingPlans=[];
    next.state.customLoans=[{id:'qa-reviewed-loan-definition',name:'QA reviewed installment',total:100,installment:25,installments:4,paidCount:0,kind:'installment',accountingMode:'expense-per-installment',defaultAccountId:'piraeus-payroll'}];
    next.state.recurringCustom=[{id:'qa-reviewed-recurring-definition',name:'QA reviewed recurring',amount:12,day:12,firstExpectedDate:'2026-08-12',accountId:'piraeus-payroll',category,active:true,status:'active'}];
    next.state.cards=(next.state.cards??[]).filter(card=>card.kind!=='credit'||card.id==='qa-card');
    next.state.scheduled=[];
    next.state.events=[
      make('control',createEvent({kind:'expense',date:'2026-08-12',amount:10,note:'QA unrelated control',category,accountId:'piraeus-payroll'})),
      make('loan',{...createEvent({kind:'expense',date:'2026-08-12',amount:25,note:'QA reviewed installment payment',category,accountId:'piraeus-payroll'}),loanId:'qa-reviewed-loan-definition',installmentCount:1}),
      make('recurring',{...createEvent({kind:'expense',date:'2026-08-12',amount:12,note:'QA reviewed recurring payment',category,accountId:'piraeus-payroll'}),recurringId:'qa-reviewed-recurring-definition',recurringCycle:{dueDate:'2026-08-12',settled:true}}),
      make('lending',createEvent({kind:'lending',date:'2026-08-12',amount:40,note:'QA reviewed lending',person:'QA isolated reviewed person',accountId:'piraeus-payroll'})),
      make('savings',createEvent({kind:'saving_cash_offset',date:'2026-08-12',amount:15,note:'QA reviewed savings',fromAccountId:'piraeus-payroll',toAccountId:'piraeus-savings'})),
      make('credit',{...createEvent({kind:'card_purchase',date:'2026-08-06',amount:50,note:'QA reviewed purchase',category,cardId:'qa-card'}),statementId:'qa-card:2026-08-12'}),
      make('credit-payment',{...createEvent({kind:'card_payment',date:'2026-08-10',amount:10,note:'QA reviewed credit payment',cardId:'qa-card',fromAccountId:'piraeus-payroll'}),statementId:'qa-card:2026-08-12'}),
    ];
  }
  if(params.get('state')==='entry-edit-provenance'){
    // Synthetic, state-scoped records only. Exercise the actual Transactions
    // edit flow without adding financial data to the shared visual fixture.
    const lending=createEvent({kind:'lending',date:'2026-08-16',amount:42,
      note:'QA lending provenance entry',person:'Νίκος',accountId:'piraeus-payroll',
      expectedReturnDate:'2026-08-25'});
    lending.id='qa-provenance-lending';lending.source='migration';
    const saving=createEvent({kind:'saving_cash_offset',date:'2026-08-15',amount:17,
      note:'QA saving provenance entry',fromAccountId:'piraeus-payroll',toAccountId:'piraeus-savings'});
    saving.id='qa-provenance-saving';saving.source='review';saving.savingSource='pay_and_save';
    const purchase=createEvent({kind:'card_purchase',date:'2026-08-06',amount:23.45,
      note:'QA credit provenance purchase',category:'Τρόφιμα'});
    purchase.id='qa-provenance-card';purchase.cardId='qa-card';
    purchase.statementId='qa-card:2026-08-12';purchase.source='migration';
    next.seed.transactions=[];
    next.state.events=[lending,saving,purchase];
  }
  if(params.get('state')==='account-delete-race'){
    next.state.settings.customAccounts=[...(next.state.settings.customAccounts??[]),{
      id:'qa-account-delete-race',name:'QA λογαριασμός για έλεγχο διαγραφής',kind:'bank',providerId:'alpha',provider:'Alpha Bank',custom:true,showInQuickChoices:true,
    }];
  }
  // The real app reloads previously acknowledged events from its remote ledger.
  // This single *synthetic, opt-in* receipt QA fixture preserves that same event
  // across Page.reload so a later existing-purchase check cannot false-fail.
  if(params.get('receipt-persist-posted-qa')==='1'){
    try{
      const payload=sessionStorage.getItem('myfinhub:qa-receipt-confirmed-event');
      const event=payload?JSON.parse(payload) as FinanceEvent:null;
      if(event?.kind==='expense'&&typeof event.id==='string'&&
        event.date==='2026-08-22'&&event.amount===31.75&&
        typeof event.note==='string'&&event.note.includes('QA CORRECTED MARKET')){
        next.state.events=[...(next.state.events??[]),event];
      }
    }catch{/* Untrusted QA session data never alters real finance persistence. */}
  }
  return next;
}

function QaWorkspace(){
  const params=new URLSearchParams(location.search);
  const [lazyFailure,setLazyFailure]=useState(()=>params.get('failure')==='lazy');
  const [data,setDataState]=useState<FinanceData>(()=>buildQaData(params));
  // Pending receipt closures must read the latest synthetic revision, just
  // as production useFinance does. All data replacements share this owner.
  const dataRef=useRef(data);
  const setData=(incoming:FinanceData|((current:FinanceData)=>FinanceData))=>{const next=typeof incoming==='function'?incoming(dataRef.current):incoming;dataRef.current=next;setDataState(next)};
  useEffect(()=>{
    if(params.get('state')!=='reviewed-event-deletion')return;
    const controls=globalThis as typeof globalThis & {__myfinhubQaReviewedEvent?:(id:string)=>FinanceEvent|null;__myfinhubQaAdvanceReviewedEvent?:(id:string)=>boolean};
    controls.__myfinhubQaReviewedEvent=id=>id.startsWith('qa-reviewed-')?(dataRef.current.state.events??[]).find(row=>row.id===id)??null:null;
    controls.__myfinhubQaAdvanceReviewedEvent=id=>{
      if(!id.startsWith('qa-reviewed-')||!(dataRef.current.state.events??[]).some(row=>row.id===id))return false;
      setData(current=>({...current,state:{...current.state,events:(current.state.events??[]).map(row=>row.id===id?{...row,note:'QA newer concurrent review',updatedAt:'2026-08-17T23:59:59Z'}:row)}}));return true;
    };
    return()=>{delete controls.__myfinhubQaReviewedEvent;delete controls.__myfinhubQaAdvanceReviewedEvent};
  },[data]);
  const entryEditProbe=params.get('state')==='entry-edit-provenance';
  useEffect(()=>{
    if(!entryEditProbe)return;
    // A bounded read-only view of synthetic fixture state for actual React
    // event-edit verification, never a production finance or API backdoor.
    const controls=globalThis as typeof globalThis & {
      __myfinhubQaEntryEditProvenance?:(id:string)=>unknown;
    };
    controls.__myfinhubQaEntryEditProvenance=(id:string)=>{
      const event=(data.state.events??[]).find(item=>item.id===id);
      return event?{id:event.id,kind:event.kind,date:event.date,note:event.note,
        amount:event.amount,source:event.source??null,
        savingSource:event.savingSource??null,expectedReturnDate:event.expectedReturnDate??null,
        createdAt:event.createdAt,legs:event.legs,receivableDelta:event.receivableDelta??null,
        cardId:event.cardId??null,statementId:event.statementId??null,creditDelta:event.creditDelta??null}:null;
    };
    return()=>{delete controls.__myfinhubQaEntryEditProvenance};
  },[data,entryEditProbe]);
  // QA-only graph and stack state to exercise the actual lazy HistoryDialog.
  // Never use this synthetic stack as proof of database Undo/Redo semantics.
  const historyCursorFixture=params.get('state')==='history-cursor';
  const [undoStack,setUndoStack]=useState<FinanceData[]>(()=>historyCursorFixture?[qaFinanceData()]:[]);
  const [redoStack,setRedoStack]=useState<FinanceData[]>(()=>historyCursorFixture?[qaFinanceData()]:[]);
  const [changeHistory,setChangeHistory]=useState<ChangeHistoryEntry[]>(()=>historyCursorFixture?[
    {id:'qa-redo-point',parentId:'qa-current-point',kind:'change',label:'Διόρθωση κατηγορίας · '+('Μεγάλη συνθετική περιγραφή ελέγχου · ').repeat(6),at:'2026-08-17T14:10:00.000Z',current:false},
    {id:'qa-current-point',parentId:'qa-previous-point',kind:'change',label:'Τρέχουσα επιβεβαιωμένη κατάσταση · 123,45 €',at:'2026-08-17T13:00:00.000Z',current:true},
    {id:'qa-previous-point',parentId:null,kind:'change',label:'Προηγούμενη καταχώριση · 100,00 €',at:'2026-08-17T12:00:00.000Z',current:false},
  ]:params.get('state')==='large'
    ?Array.from({length:100},(_,index)=>({id:`qa-large-history-${index+1}`,kind:'change' as const,label:`Large history change ${index+1}`,at:`2026-08-17T${String(11-Math.floor(index/60)).padStart(2,'0')}:${String(59-index%60).padStart(2,'0')}:00.000Z`,current:index===0}))
    :[]);
  const [saveState,setSaveState]=useState<SaveState>(()=>initialSaveState(params.get('save')));
  const [qaCleanupPending,setQaCleanupPending]=useState(()=>params.get('save')==='cleanup-pending'?1:0);
  const receiptCleanup=useReceiptCleanup();
  const [page,setPage]=useState<PageId>(()=>initialPage(params.get('page')));
  const [quickOpen,setQuickOpen]=useState(false);
  const [commandOpen,setCommandOpen]=useState(false);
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
  const [settingsTab,setSettingsTab]=useState<SettingsTabId>('general');
  const [commandLendingPerson,setCommandLendingPerson]=useState<string|null>(null);
  const [commandLendingKey,setCommandLendingKey]=useState(0);
  const [commandLoanId,setCommandLoanId]=useState<string|null>(null);
  const [commandLoanKey,setCommandLoanKey]=useState(0);
  const [commandRecurringId,setCommandRecurringId]=useState<string|null>(null);
  const [commandRecurringKey,setCommandRecurringKey]=useState(0);
  const [commandScheduledId,setCommandScheduledId]=useState<string|null>(null);
  const [commandScheduledKey,setCommandScheduledKey]=useState(0);
  const [recoverOpen,setRecoverOpen]=useState(false);
  const [quickContext,setQuickContext]=useState<QuickActionContext|null>(null);
  const [editing,setEditing]=useState<FinanceEvent|null>(null);
  const [crash,setCrash]=useState(false);
  const [month,setMonth]=useState(params.get('state')==='forecast-calendar-boundary'?'9999-12':params.get('state')==='calendar-reporting-boundary'?'0001-01':params.get('state')==='recurring-cycles'?'2026-12':'2026-08');
  const [privacyVisible,setPrivacyVisible]=useState(['calendar-reporting-boundary','forecast-calendar-boundary'].includes(params.get('state')??''));
  const today=params.get('state')==='forecast-calendar-boundary'?'9999-12-31':params.get('state')==='recurring-cycles'?'2026-12-08':'2026-08-17';
  // Dashboard's account filter expires after leaving the Transactions route.
  useEffect(()=>{if(page!=='transactions')setDashboardAccountId(null)},[page]);

  useEffect(()=>{document.documentElement.dataset.motion='full';return()=>{delete document.documentElement.dataset.motion}},[]);
  useEffect(()=>{document.documentElement.dataset.textSize=data.state.settings.textSize??'normal';return()=>{delete document.documentElement.dataset.textSize}},[data.state.settings.textSize]);

  const recordHistory=(kind:ChangeHistoryEntry['kind'],label:string)=>{const entry:ChangeHistoryEntry={id:`qa-history-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,kind,label,at:new Date().toISOString()};setChangeHistory(items=>[entry,...items].slice(0,20))};
  const update=(recipe:(current:FinanceData)=>FinanceData)=>{const current=dataRef.current;const next=recipe(current);if(next===current)return;setUndoStack(stack=>[...stack.slice(-19),current]);setRedoStack([]);recordHistory('change',financeChangeLabel(current,next));setData(next)};
  // Synthetic race only: simulate another finance writer referencing the
  // deletion candidate after the owner opened the confirmation dialog.
  useEffect(()=>{
    if(params.get('state')!=='account-delete-race')return;
    const control=globalThis as typeof globalThis & {__myfinhubQaInjectAccountReference?:()=>boolean};
    control.__myfinhubQaInjectAccountReference=()=>{
      setData(current=>{
        const event=createEvent({kind:'expense',date:'2026-08-16',amount:1,note:'QA concurrent account reference',accountId:'qa-account-delete-race'});
        event.id='qa-account-delete-reference';
        return {...current,state:{...current.state,events:[...(current.state.events??[]),event]}};
      });
      return true;
    };
    document.documentElement.dataset.qaAccountReferenceApplied=(data.state.events??[]).some(event=>event.id==='qa-account-delete-reference')?'true':'false';
    return()=>{delete control.__myfinhubQaInjectAccountReference;delete document.documentElement.dataset.qaAccountReferenceApplied};
  },[data]);
  const undo=()=>{const previous=undoStack.at(-1);if(!previous)return;setUndoStack(stack=>stack.slice(0,-1));setRedoStack(stack=>[data,...stack].slice(0,20));recordHistory('undo','Αναίρεση τελευταίας αλλαγής');setData(previous)};
  const redo=()=>{const next=redoStack[0];if(!next)return;setRedoStack(stack=>stack.slice(1));setUndoStack(stack=>[...stack.slice(-19),data]);recordHistory('redo','Επαναφορά τελευταίας αναιρεμένης αλλαγής');setData(next)};
  const refresh=()=>{setSaveState('loading');window.setTimeout(()=>setSaveState('saved'),350)};
  const importData=(incoming:FinanceData)=>{setUndoStack(stack=>[...stack.slice(-19),data]);setRedoStack([]);setData(incoming)};
  const addEvent=(event:FinanceEvent,check?:(current:FinanceData)=>void,checkNext?:(current:FinanceData,next:FinanceData)=>void)=>update(current=>{
    check?.(current);
    const events=current.state.events??[],exists=events.some(existing=>existing.id===event.id);
    if(event.sharedPurchaseGroupId||events.some(existing=>existing.id===event.id&&existing.sharedPurchaseGroupId))throw new Error('Η σύνθετη εξυπηρέτηση χρειάζεται επεξεργασία ολόκληρης της κίνησης.');
    assertUnlinkedEventEdit(current,event);
    const ruledEvent=exists?event:applyTransactionRules(current,event);
    const prepared=prepareCreditStatementEvent(current,ruledEvent);
    const next={...current,state:{...current.state,creditStatements:prepared.statements,
      events:exists?events.map(existing=>existing.id===event.id?prepared.event:existing):[...events,prepared.event]}};
    checkNext?.(current,next);return next;
  });
  const saveLendingPlan=async(draft:import('./lib/lendingPlans').LendingSettlementDraft)=>{
    await transactionReceipt();
    const {withConfirmedLendingPlan}=await import('./lib/lendingPlans');
    update(current=>withConfirmedLendingPlan(current,draft,true));
  };
  const addEventDurably=async(event:FinanceEvent,expectedUpdatedAt?:string)=>{
    document.documentElement.dataset.qaQuickEventAttempts=String(Number(document.documentElement.dataset.qaQuickEventAttempts||0)+1);
    const params=new URLSearchParams(location.search);
    if(params.get('quick-event-save-failure')==='1')throw new Error('Η δοκιμαστική αποθήκευση κίνησης απέτυχε.');
    if(params.get('quick-event-save-rejected')==='1')throw new ApiError('Η αναθεώρηση άλλαξε πριν από την αποθήκευση.',409,'REVISION_CONFLICT');
    if(params.get('state')==='recurring-cycles'&&params.get('quick-event-save-pending')==='1')setSaveState('saving');
    if(params.get('quick-event-save-pending')==='1')await new Promise<void>(resolve=>{
      (globalThis as typeof globalThis & {__myfinhubQaCompleteQuickEventReceipt?:()=>void}).__myfinhubQaCompleteQuickEventReceipt=resolve;
    });
    if(event.kind==='loan_payment'){
      const {withExplicitLoanPayment}=await import('./lib/loans');
      update(current=>withExplicitLoanPayment(current,event,expectedUpdatedAt));
    }else{
      const {assertReviewedEvent,assertWriteoffEdit}=await import('./lib/eventEditProvenance');
      const {assertLinkedLoanEdit,assertLoanLiabilityMutation}=await import('./lib/loans');
      addEvent(event,current=>{if(expectedUpdatedAt!==undefined)assertReviewedEvent(current,event.id,expectedUpdatedAt);assertWriteoffEdit(current,event,expectedUpdatedAt);assertLinkedLoanEdit(current,event,(current.state.events??[]).find(row=>row.id===event.id))},(current,next)=>{if((current.state.events??[]).find(row=>row.id===event.id)?.loanId)assertLoanLiabilityMutation(current,next)});
    }
    if(params.get('receipt-persist-posted-qa')==='1'){
      try{sessionStorage.setItem('myfinhub:qa-receipt-confirmed-event',JSON.stringify(event))}
      catch{/* QA-only session may be unavailable; browser read-back will fail closed. */}
    }
    document.documentElement.dataset.qaFinanceWrites=String(Number(document.documentElement.dataset.qaFinanceWrites||0)+1);
    if(params.get('state')==='recurring-cycles')setSaveState(params.get('quick-event-save-ambiguous')==='1'?'error':'saved');
    if(params.get('quick-event-save-ambiguous')==='1')
      throw new ApiError('Η δοκιμαστική απάντηση χάθηκε μετά την οικονομική εγγραφή.',0,'NETWORK_TIMEOUT');
  };
  const addLinkedTransferDurably=async(principal:FinanceEvent,fee:FinanceEvent|null,expected:import('./lib/linkedFees').LinkedFeeExpectation={principalUpdatedAt:null,feeId:null,feeUpdatedAt:null})=>{
    const params=new URLSearchParams(location.search);
    if(params.get('quick-event-save-failure')==='1')throw new Error('Η δοκιμαστική αποθήκευση μεταφοράς απέτυχε.');
    if(params.get('quick-event-save-pending')==='1')await new Promise<void>(resolve=>{
      (globalThis as typeof globalThis & {__myfinhubQaCompleteQuickEventReceipt?:()=>void}).__myfinhubQaCompleteQuickEventReceipt=resolve;
    });
    const {replaceLinkedTransferWithFee}=await import('./lib/linkedFees');
    update(current=>{const prepared=prepareCreditStatementEvent(current,principal);return replaceLinkedTransferWithFee({...current,state:{...current.state,creditStatements:prepared.statements}},prepared.event,fee,expected)});
  };
  const addSharedPurchaseDurably=async(draft:SharedPurchaseDraft,rootId?:string,expectedUpdatedAt?:string)=>{
    document.documentElement.dataset.qaGroupedAttempts=String(Number(document.documentElement.dataset.qaGroupedAttempts||0)+1);
    const params=new URLSearchParams(location.search);
    if(params.get('group-save')==='conflict')throw new ApiError('Η αναθεώρηση άλλαξε πριν από την αποθήκευση.',409,'REVISION_CONFLICT');
    if(params.get('group-save')==='pending')await new Promise<void>(resolve=>{
      (globalThis as typeof globalThis & {__myfinhubQaReleaseGroup?:()=>void}).__myfinhubQaReleaseGroup=resolve;
    });
    await transactionReceipt();
    const {replaceSharedPurchase}=await import('./lib/sharedPurchases');
    update(current=>replaceSharedPurchase(current,draft,rootId,expectedUpdatedAt));
    document.documentElement.dataset.qaGroupedWrites=String(Number(document.documentElement.dataset.qaGroupedWrites||0)+1);
    if(params.get('group-save')==='uncertain')throw new ApiError('Η δοκιμαστική απάντηση χάθηκε μετά την οικονομική εγγραφή.',0,'NETWORK_TIMEOUT');
  };
  const editEvent=(id:string)=>{const events=data.state.events??[];const selected=events.find(item=>item.id===id);const event=selected&&events.find(item=>item.id===(selected.sharedPurchaseGroupId??selected.feeForEventId??id));if(!event)return;setEditing(event);setQuickContext(event.kind==='loan_payment'&&event.loanId?{token:quickToken(),mode:'loan',loanId:event.loanId,editEventId:event.id}:{token:quickToken(),mode:'generic',kind:event.sharedPurchaseGroupId?'expense':event.kind,prefill:null});setQuickOpen(true)};
  const transactionReceipt=async()=>{
    const params=new URLSearchParams(location.search);
    if(params.get('transaction-save-failure')==='1')throw new ApiError('Η δοκιμαστική αποθήκευση συναλλαγής απέτυχε.',409,'REVISION_CONFLICT');
    if(params.get('transaction-save-pending')==='1')await new Promise<void>(resolve=>{
      (globalThis as typeof globalThis & {__myfinhubQaCompleteTransactionReceipt?:()=>void}).__myfinhubQaCompleteTransactionReceipt=resolve;
    });
  };
  const deleteEventDurably=async(id:string,expected:import('./lib/eventDeletionImpact').EventDeletionReview)=>{document.documentElement.dataset.qaReviewedDeleteAttempts=String(Number(document.documentElement.dataset.qaReviewedDeleteAttempts||0)+1);await transactionReceipt();const {withoutReviewedEvent}=await import('./lib/reviewedEventDeletion');update(current=>withoutReviewedEvent(current,id,expected));if(new URLSearchParams(location.search).get('transaction-save-uncertain')==='1')throw new ApiError('Η δοκιμαστική απάντηση χάθηκε μετά την αποθήκευση.',0,'NETWORK_TIMEOUT')};
  const assertTransactionReceipt=()=>{if(new URLSearchParams(location.search).get('transaction-save-uncertain')==='1')throw new ApiError('Η δοκιμαστική απάντηση χάθηκε μετά την αποθήκευση.',0,'NETWORK_TIMEOUT')};
  const editLegacy=async(transaction:LegacyTransaction,expected:import('./lib/legacyTransactions').LegacyTransactionReview)=>{await transactionReceipt();update(current=>withLegacyOverride(current,transaction,expected));assertTransactionReceipt()};
  const deleteLegacy=async(id:string,expected:import('./lib/legacyTransactions').LegacyTransactionReview)=>{await transactionReceipt();update(current=>withLegacyTombstone(current,id,expected));assertTransactionReceipt()};
  const openGeneric=(kind:EventKind='expense',prefill:QuickPrefill|null=null)=>{setEditing(null);setQuickContext({token:quickToken(),mode:'generic',kind,prefill});setQuickOpen(true)};
  const openSpecial=(context:SpecialQuickContext)=>{setEditing(null);setQuickContext({...context,token:quickToken()} as QuickActionContext);setQuickOpen(true)};
  const openCommand=()=>{if(quickOpen)return;setCommandOpen(true)};
  const upsertRecurring=(item:RecurringItem)=>update(current=>{const seeded=current.seed.recurring.some(seed=>seed.id===item.id);if(seeded)return {...current,state:{...current.state,recurringOverrides:{...current.state.recurringOverrides,[item.id]:item}}};return {...current,state:{...current.state,recurringCustom:[...(current.state.recurringCustom??[]).filter(r=>r.id!==item.id),item]}}});
  const withLoan=(current:FinanceData,nextLoan:Loan)=>{const loan=preserveLoanLegacyBaseline(current,nextLoan);if(current.seed.loans.some(item=>item.id===loan.id))return {...current,state:{...current.state,loanOverrides:{...current.state.loanOverrides,[loan.id]:loan}}};return {...current,state:{...current.state,customLoans:[...(current.state.customLoans??[]).filter(item=>item.id!==loan.id),loan]}}};
  const upsertLoan=(loan:Loan)=>update(current=>withLoan(current,loan));
  const upsertLoanDurably=async(loan:Loan,expected:Loan|null)=>{const {assertExplicitLoanMetadataChange}=await import('./lib/loans');update(current=>{const next=withLoan(current,loan);assertExplicitLoanMetadataChange(current,next,loan.id,expected);return next})};
  const createSelfLoan=(loan:Loan,event:FinanceEvent)=>update(current=>{const next=withLoan(current,loan);return {...next,state:{...next.state,events:[...(next.state.events??[]).filter(existing=>existing.id!==event.id),event]}}});
  const upsertCard=(card:PaymentCard)=>update(current=>({...current,state:{...current.state,cards:[...(current.state.cards??[]).filter(item=>item.id!==card.id),card]}}));
  const upsertCardDurably=async(card:PaymentCard)=>{
    const params=new URLSearchParams(location.search);
    if(params.get('card-profile-save-failure')==='1')throw new Error('Η δοκιμαστική αποθήκευση προφίλ απέτυχε.');
    // Explicit synthetic receipt control for the pending rate-editor regression.
    if(params.get('card-profile-save-pending')==='1'){
      document.documentElement.dataset.qaCardProfileWriteAttempts=String(Number(document.documentElement.dataset.qaCardProfileWriteAttempts||0)+1);
      const probe=globalThis as typeof globalThis & {__myfinhubQaCompleteCardProfileReceipt?:(success:boolean)=>void};
      await new Promise<void>((resolve,reject)=>{
        probe.__myfinhubQaCompleteCardProfileReceipt=success=>{
          delete probe.__myfinhubQaCompleteCardProfileReceipt;
          if(success)resolve();else reject(new Error('Η δοκιμαστική αποθήκευση προφίλ απέτυχε.'));
        };
      });
    }
    upsertCard(card)
  };
  const stageNewCard=async(card:PaymentCard)=>{if(!(data.state.cards??[]).some(item=>item.id===card.id))upsertCard({...card,last4:undefined,vaultRef:undefined})};
  const archiveCard=(card:PaymentCard)=>upsertCardDurably(archiveCardRecord(card));
  const deleteCard=async(card:PaymentCard)=>{update(current=>withCardSecretCleanupComplete(withCardSecretCleanupPending(current,card,`${today}T12:00:00.000Z`,today),card.id))};
  const upsertScheduled=(item:ScheduledTransaction,expectedUpdatedAt:string|null)=>update(current=>{assertScheduledWrite(current,item,expectedUpdatedAt);return {...current,state:{...current.state,scheduled:[...(current.state.scheduled??[]).filter(existing=>existing.id!==item.id),item]}}});
  const completeScheduled=(item:ScheduledTransaction,event:FinanceEvent,expectedUpdatedAt:string)=>update(current=>{assertScheduledWrite(current,item,expectedUpdatedAt,event);const nextEvent=applyTransactionRules(current,event);return {...current,state:{...current.state,scheduled:[...(current.state.scheduled??[]).filter(existing=>existing.id!==item.id),item],events:[...(current.state.events??[]).filter(existing=>existing.id!==nextEvent.id),nextEvent]}}});
  const withScheduledReceipt=async(commit:()=>void)=>{
    const params=new URLSearchParams(location.search);
    if(params.get('scheduled-save-failure')==='1')throw new ApiError('Η δοκιμαστική αποθήκευση προγραμματισμένης απέτυχε.',409,'REVISION_CONFLICT');
    if(params.get('scheduled-save-pending')==='1')await new Promise<void>(resolve=>{
      (globalThis as typeof globalThis & {__myfinhubQaCompleteScheduledReceipt?:()=>void}).__myfinhubQaCompleteScheduledReceipt=resolve;
    });
    commit();
  };
  const upsertScheduledDurably=(item:ScheduledTransaction,expectedUpdatedAt:string|null)=>withScheduledReceipt(()=>upsertScheduled(item,expectedUpdatedAt));
  const completeScheduledDurably=(item:ScheduledTransaction,event:FinanceEvent,expectedUpdatedAt:string)=>{
    document.documentElement.dataset.qaScheduledCompletionAttempts=String(Number(document.documentElement.dataset.qaScheduledCompletionAttempts||0)+1);
    return withScheduledReceipt(()=>completeScheduled(item,event,expectedUpdatedAt));
  };
  const editExpenseAnalysis=async(edit:ExpenseAnalysisEdit)=>{
    const mode=new URLSearchParams(location.search).get('analysis-save');
    if(mode==='conflict')throw new ApiError('Η αναθεώρηση άλλαξε πριν από την αποθήκευση.',409,'REVISION_CONFLICT');
    const {applyExpenseAnalysisEdit}=await import('./lib/expenseAnalysis');
    update(current=>applyExpenseAnalysisEdit(current,edit));
    if(mode==='uncertain')throw new ApiError('Η δοκιμαστική απάντηση χάθηκε μετά την αποθήκευση.',0,'NETWORK_TIMEOUT');
  };
  const copyPreviousBudgets=async(fromMonth:string,toMonth:string)=>{const {withCopiedBudgetDefinitions}=await import('./lib/budgets');if(new URLSearchParams(location.search).get('budget-save-failure')==='1')throw new ApiError('Η δοκιμαστική αποθήκευση budget απέτυχε.',409,'REVISION_CONFLICT');update(current=>withCopiedBudgetDefinitions(current,fromMonth,toMonth))};
  const upsertBudget=async(budget:MonthlyBudget,expected:MonthlyBudget|null)=>{
    const params=new URLSearchParams(location.search);
    if(params.get('budget-save-failure')==='1')throw new ApiError('Η δοκιμαστική αποθήκευση budget απέτυχε.',409,'REVISION_CONFLICT');
    if(params.get('budget-save-pending')==='1')await new Promise<void>(resolve=>{(globalThis as typeof globalThis & {__myfinhubQaCompleteBudgetReceipt?:()=>void}).__myfinhubQaCompleteBudgetReceipt=resolve});
    const {withBudgetDefinition}=await import('./lib/budgets');update(current=>withBudgetDefinition(current,budget,expected));
  };
  const deleteBudget=async(expected:MonthlyBudget)=>{
    if(new URLSearchParams(location.search).get('budget-save-failure')==='1')throw new ApiError('Η δοκιμαστική αποθήκευση budget απέτυχε.',409,'REVISION_CONFLICT');
    const {withoutBudgetDefinition}=await import('./lib/budgets');update(current=>withoutBudgetDefinition(current,expected));
  };
  const updateSavingsTarget=async(rate:number)=>{
    const params=new URLSearchParams(location.search);
    if(params.get('savings-target-save-failure')==='1')throw new Error('Η δοκιμαστική αποθήκευση στόχου απέτυχε.');
    if(params.get('savings-target-save-pending')==='1')await new Promise<void>(resolve=>{(globalThis as typeof globalThis & {__myfinhubQaCompleteSavingsReceipt?:()=>void}).__myfinhubQaCompleteSavingsReceipt=resolve});
    update(current=>({...current,state:{...current.state,settings:{...current.state.settings,savingsTargetRate:rate}}}));
  };
  const upsertSavingsGoal=async(goal:SavingsGoal)=>{
    const params=new URLSearchParams(location.search);
    if(params.get('savings-goal-save-failure')==='1')throw new Error('Η δοκιμαστική αποθήκευση προσωπικού στόχου απέτυχε.');
    const optimistic=params.get('savings-goal-optimistic-pending')==='1';
    const applyGoal=()=>update(current=>{const rows=current.state.savingsGoals??[];const exists=rows.some(item=>item.id===goal.id);return {...current,state:{...current.state,savingsGoals:exists?rows.map(item=>item.id===goal.id?goal:item):[...rows,goal]}}});
    // QA-only: reproduce a visible optimistic row while the durable receipt is held.
    if(optimistic)applyGoal();
    if(optimistic||params.get('savings-goal-save-pending')==='1')await new Promise<void>(resolve=>{(globalThis as typeof globalThis & {__myfinhubQaCompleteGoalReceipt?:()=>void}).__myfinhubQaCompleteGoalReceipt=resolve});
    if(!optimistic)applyGoal();
  };
  const deleteSavingsGoal=async(id:string)=>{
    if(new URLSearchParams(location.search).get('savings-goal-save-failure')==='1')throw new Error('Η δοκιμαστική διαγραφή προσωπικού στόχου απέτυχε.');
    update(current=>({...current,state:{...current.state,savingsGoals:(current.state.savingsGoals??[]).filter(item=>item.id!==id)}}));
  };
  const updateTaxonomy=async(operation:TaxonomyOperation)=>{
    const params=new URLSearchParams(location.search);
    if(params.get('taxonomy-save-pending')==='1')await new Promise<void>(resolve=>{(globalThis as typeof globalThis & {__myfinhubQaCompleteTaxonomyReceipt?:()=>void}).__myfinhubQaCompleteTaxonomyReceipt=resolve});
    if(params.get('taxonomy-save-failure')==='1')throw new Error('Η δοκιμαστική αλλαγή ταξινόμησης απορρίφθηκε.');
    document.documentElement.dataset.qaTaxonomyDurableWrites=String(Number(document.documentElement.dataset.qaTaxonomyDurableWrites||0)+1);
    update(current=>applyTaxonomyOperation(current,operation,today));
  };
  const focusRecurringPayment=(id:string)=>{setCommandRecurringId(id);setCommandRecurringKey(k=>k+1);setPage('recurring')};
  const handleAttention=(item:AttentionItem)=>{
    if((item.action==='pay_recurring'||item.action==='open_recurring')&&item.recurringId){focusRecurringPayment(item.recurringId);return}
    if(item.action==='pay_loan'&&item.loanId){openSpecial({mode:'loan',loanId:item.loanId,amount:item.amount,accountId:item.accountId});return}
    if(item.action==='pay_credit'&&item.cardId){openSpecial({mode:'credit',action:'payment',cardId:item.cardId,statementId:item.statementId,amount:item.amount});return}
    if(item.action==='collect_lending'&&item.person){openSpecial({mode:'lending',action:'repay',person:item.person,amount:item.amount,accountId:data.state.settings.defaultIncomeAccount});return}
    if(item.action==='complete_scheduled'&&item.scheduledId){openSpecial({mode:'scheduled',scheduledId:item.scheduledId});return}
    if(item.action==='open_forecast'){setPage('planning');return}
    if(item.action==='open_budgets'){const url=new URL(location.href);url.searchParams.set('reportSection','budgets');history.replaceState(history.state,'',url.toString());setPage('reports')}
  };
  const focusTransaction=(action:Extract<RankedCommandSearchItem['action'],{type:'transaction_focus'}>)=>{
      setDashboardAccountId(null);
      setCommandFocusKey(key=>key+1);
      setMonth(action.date.slice(0,7));
      const url=new URL(location.href);
      url.searchParams.delete('reportSection');
      url.searchParams.set('commandTx',action.id);
      url.searchParams.set('commandSource',action.source);
      url.searchParams.set('commandMonth',action.date.slice(0,7));
      history.replaceState(history.state,'',url.toString());
      setPage('transactions');return;
  };
  const handleCommand=(row:RankedCommandSearchItem)=>{
    setCommandOpen(false);const action=row.action;
    if(action.type==='navigate'){setPage(action.page);return}
    if(action.type==='account_focus'){setCommandAccountId(action.accountId);setCommandAccountKey(key=>key+1);setSettingsTab('accounts');setPage('settings');return}
    if(action.type==='rule_focus'){setCommandRuleId(action.ruleId);setCommandRuleKey(key=>key+1);setSettingsTab('rules');setPage('settings');return}
    if(action.type==='debit_card_focus'){setCommandDebitCardId(action.cardId);setCommandDebitCardKey(key=>key+1);setPage('cards');return}
    if(action.type==='credit_card_focus'){
      setCommandCardId(action.cardId);setCommandCardKey(key=>key+1);setPage('credit');return;
    }
    if(action.type==='loan_focus'){
      setCommandLoanId(action.loanId);setCommandLoanKey(key=>key+1);setPage('loans');return;
    }
    if(action.type==='lending_person_focus'){
      setCommandLendingPerson(action.person);setCommandLendingKey(key=>key+1);setPage('lending');return;
    }
    if(action.type==='recurring_focus'){focusRecurringPayment(action.recurringId);return}
    if(action.type==='transaction_focus'){focusTransaction(action);return}
    if(action.type==='budget_management'){
      setMonth(action.month);
      if(page==='reports'){
        const section=document.getElementById('report-budgets') as HTMLDetailsElement|null;
        if(section){section.open=true;section.scrollIntoView({block:'start',behavior:'auto'});section.querySelector<HTMLElement>('summary')?.focus({preventScroll:true})}
      }else{
        const url=new URL(location.href);url.searchParams.set('reportSection','budgets');history.replaceState(history.state,'',url.toString());setPage('reports')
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
    if(action.type==='scheduled_focus'){setCommandScheduledId(action.scheduledId);setCommandScheduledKey(key=>key+1);setPage('planning');return}
    if(action.type==='scheduled_complete'){openSpecial({mode:'scheduled',scheduledId:action.scheduledId})}
  };
  const content=page==='dashboard'
    ?<DashboardPage data={data} month={month} asOf={today} motionMode="full" privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onQuickAdd={(prefill?:QuickPrefill)=>openGeneric('expense',prefill||null)} onAccountQuickAdd={(accountId,kind)=>kind==='savings'?openSpecial({mode:'savings',toAccountId:accountId,savingSource:'manual_transfer'}):openGeneric('expense',{note:'',amount:0,accountId})} onTransactions={(accountId)=>{setDashboardAccountId(accountId??null);setDashboardAccountFocusKey(key=>key+1);setPage('transactions')}} onTransactionFocus={focusTransaction} onPlanning={()=>setPage('planning')} onAttention={()=>setPage('attention')} onReports={()=>setPage('reports')}/>
    :page==='transactions'?<TransactionsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} month={month} dashboardAccountId={dashboardAccountId} dashboardAccountFocusKey={dashboardAccountFocusKey} commandFocusKey={commandFocusKey} onEditEvent={editEvent} onOpenGeneric={openGeneric} onDeleteEvent={deleteEventDurably} onEditLegacy={editLegacy} onDeleteLegacy={deleteLegacy} onFinanceDurably={async recipe=>{await transactionReceipt();update(recipe);assertTransactionReceipt()}} onOpenCreditCard={id=>{setCommandCardId(id);setCommandCardKey(key=>key+1);setPage('credit')}}/>
    :page==='savings'?<SavingsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} month={month} asOf={today} onCreate={addEventDurably} onQuickAdd={openSpecial} onOpenGeneric={openGeneric} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably} onSavingsTargetChange={updateSavingsTarget} onUpsertGoal={upsertSavingsGoal} onDeleteGoal={deleteSavingsGoal}/>
    :page==='cards'?<CardsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} commandCardId={commandDebitCardId} commandCardKey={commandDebitCardKey} onFinanceDurably={async recipe=>update(recipe)} onUpsertCard={upsertCard} onUpsertCardDurably={upsertCardDurably} onStageNewCard={stageNewCard} onArchiveCard={archiveCard} onDeleteCard={deleteCard}/>
    :page==='credit'?<CreditCardPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} commandCardId={commandCardId} commandCardKey={commandCardKey} onCreateEvent={addEvent} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably} onUpsertCard={upsertCard} onUpsertCardDurably={upsertCardDurably} onStageNewCard={stageNewCard} onArchiveCard={archiveCard} onDeleteCard={deleteCard} onPayCard={cardId=>openSpecial({mode:'credit',action:'payment',cardId})}/>
    :page==='loans'?<LoansPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} commandLoanId={commandLoanId} commandLoanKey={commandLoanKey} onUpsertLoan={upsertLoan} onUpsertLoanDurably={upsertLoanDurably} onFinanceDurably={async recipe=>update(recipe)} onCreateSelfLoan={createSelfLoan} onPayLoan={loanId=>openSpecial({mode:'loan',loanId})} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably}/>
    :page==='lending'?<LendingPage data={data} asOf={today} commandPerson={commandLendingPerson} commandPersonKey={commandLendingKey} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onCreateEvent={addEvent} onQuickAdd={openSpecial} onSaveLendingPlan={saveLendingPlan} onFinanceDurably={async recipe=>update(recipe)} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably}/>
    :page==='recurring'?<RecurringPage data={data} asOf={today} financeState={{saveState,savePending:saveState==='saving'}} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} commandRecurringId={commandRecurringId} commandRecurringKey={commandRecurringKey} onUpsert={upsertRecurring} onUpsertDurably={async item=>{const mode=new URLSearchParams(window.location.search).get('recurring-save-failure');if(mode==='1')throw new ApiError('Η δοκιμαστική έκδοση συγκρούστηκε.',409,'REVISION_CONFLICT');upsertRecurring(item);if(mode==='uncertain')throw new ApiError('Η οικονομική αποθήκευση δεν επιβεβαιώθηκε.',0,'NETWORK_TIMEOUT')}} onFinanceDurably={async recipe=>update(recipe)} onEditEvent={editEvent} onDeleteEvent={deleteEventDurably} onOpenLoans={()=>setPage('loans')} onPayLoan={loanId=>openSpecial({mode:'loan',loanId})} onPayRecurring={recurringId=>openSpecial({mode:'recurring',recurringId})}/>
    :page==='planning'?<PlanningPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} commandScheduledId={commandScheduledId} commandScheduledKey={commandScheduledKey} onUpsertScheduled={upsertScheduledDurably} onCompleteScheduled={completeScheduledDurably}/>
    :page==='attention'?<AttentionPage data={data} asOf={today} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onAction={handleAttention} onFinanceDurably={async recipe=>{const mode=new URLSearchParams(location.search).get('attention-save');if(mode==='conflict')throw new ApiError('Η αναθεώρηση άλλαξε πριν από την αποθήκευση.',409,'REVISION_CONFLICT');update(recipe);if(mode==='uncertain')throw new ApiError('Η δοκιμαστική απάντηση χάθηκε μετά την αποθήκευση.',0,'NETWORK_TIMEOUT')}} onReviewDecision={(id,decision)=>update(current=>({...current,state:{...current.state,reviewDecisions:{...(current.state.reviewDecisions??{}),[id]:decision}}}))}/>
    :page==='reports'?<ReportsPage data={data} month={month} asOf={today} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} onUpsertBudget={upsertBudget} onDeleteBudget={deleteBudget} onCopyPreviousBudgets={copyPreviousBudgets} onExpenseAnalysisEdit={editExpenseAnalysis} onOpenRules={()=>{setSettingsTab('rules');setPage('settings')}} onOpenCreditCard={(cardId)=>{if(cardId){setCommandCardId(cardId);setCommandCardKey(k=>k+1)}setPage('credit')}}/>
    :<SettingsPage data={data} privacyVisible={privacyVisible} onPrivacyVisibleChange={setPrivacyVisible} asOf={today} activeTab={settingsTab} onActiveTabChange={setSettingsTab} accountFocusId={commandAccountId} accountFocusKey={commandAccountKey} ruleFocusId={commandRuleId} ruleFocusKey={commandRuleKey} filePath="Synthetic QA" lastSavedAt={data.updatedAt} onImport={async incoming=>importData(incoming)} onBackup={async()=>{
      // QA-only counter proves a same-turn user double click invokes one backup action.
      document.documentElement.dataset.qaBackupCalls=String(Number(document.documentElement.dataset.qaBackupCalls||0)+1);
      const probe=globalThis as typeof globalThis & {__myfinhubQaLoseNextBackupReceipt?:boolean};
      if(probe.__myfinhubQaLoseNextBackupReceipt){
        probe.__myfinhubQaLoseNextBackupReceipt=false;
        // Synthetic commit may have happened; do not claim rollback.
        throw new ApiError('QA backup reply lost after possible commit',503,'QA_BACKUP_RECEIPT_LOST');
      }
      return {path:'synthetic/backup.json'};
    }} onSettings={settings=>update(current=>({...current,state:{...current.state,settings}}))} onFinanceDurably={async recipe=>{if(new URLSearchParams(location.search).get('account-save-failure')==='1'||new URLSearchParams(location.search).get('rules-save-failure')==='1')throw new Error('Η δοκιμαστική αποθήκευση απέτυχε.');if(new URLSearchParams(location.search).get('account-save-pending')==='1')await new Promise<void>(resolve=>{(globalThis as typeof globalThis & {__myfinhubQaCompleteAccountReceipt?:()=>void}).__myfinhubQaCompleteAccountReceipt=resolve});if(new URLSearchParams(location.search).get('rules-save-pending')==='1')await new Promise<void>(resolve=>{(globalThis as typeof globalThis & {__myfinhubQaCompleteRulesReceipt?:()=>void}).__myfinhubQaCompleteRulesReceipt=resolve});document.documentElement.dataset.qaSettingsDurableWrites=String(Number(document.documentElement.dataset.qaSettingsDurableWrites||0)+1);update(recipe)}} onTaxonomyOperation={updateTaxonomy}/>;
  const periodVisible=['dashboard','transactions','savings','reports'].includes(page);

  return <>
    <AppShell page={page} onPage={next=>{setLazyFailure(false);setCrash(false);setPage(next)}} onQuickAdd={()=>openGeneric()} onCommand={openCommand} onRefresh={refresh} onUndo={undo} onRedo={redo} onNavigateHistory={async pointId=>{if(!historyCursorFixture||!changeHistory.some(item=>item.id===pointId))return false;if(pointId==='qa-previous-point'){const previous=undoStack.at(-1);if(!previous)return false;setUndoStack(stack=>stack.slice(0,-1));setRedoStack(stack=>[data,...stack].slice(0,20));setData(previous)}else if(pointId==='qa-redo-point'){const next=redoStack[0];if(!next)return false;setRedoStack(stack=>stack.slice(1));setUndoStack(stack=>[...stack.slice(-19),data]);setData(next)}else return false;setChangeHistory(items=>items.map(item=>({...item,current:item.id===pointId})));return true}} canUndo={undoStack.length>0&&saveState==='saved'} canRedo={redoStack.length>0&&saveState==='saved'} undoDepth={undoStack.length} redoDepth={redoStack.length} history={changeHistory} saveState={saveState} filePath="Synthetic QA" motionMode="full" userEmail="qa@example.invalid" onLogout={()=>{}}>
      <PersistenceNotice saveState={saveState} onRecover={()=>setRecoverOpen(true)} cleanupPending={qaCleanupPending} cleanupError={qaCleanupPending?'Η δοκιμαστική επανάληψη καθαρισμού εκκρεμεί.':null} onRetryCleanup={()=>setQaCleanupPending(0)}/>
      <ReceiptCleanupNotice pendingCount={receiptCleanup.pending.length} busy={receiptCleanup.busy} onRetry={receiptCleanup.retry}/>
      {periodVisible?<div className="period-row"><PeriodControl month={month} asOf={today} onChange={setMonth}/><button type="button" className="text-button" data-qa-crash onClick={()=>setCrash(true)}>QA render failure</button></div>:<button type="button" className="text-button qa-crash-floating" data-qa-crash onClick={()=>setCrash(true)}>QA render failure</button>}
      {saveState==='loading'?<div className="qa-loading-route"><h1 className="sr-only">{QA_PAGE_HEADINGS[page]}</h1><PageSkeleton/></div>:<PageErrorBoundary resetKey={page} onDashboard={()=>{setLazyFailure(false);setCrash(false);setPage('dashboard')}}><Suspense fallback={<PageSkeleton/>}>{lazyFailure?<LazyResourceFailure/>:crash?<Crash/>:content}</Suspense></PageErrorBoundary>}
    </AppShell>
    {commandOpen ? <Suspense fallback={null}><CommandPalette open={commandOpen} data={data} asOf={today} motionMode="full" onClose={()=>setCommandOpen(false)} onExecute={handleCommand}/></Suspense> : null}
    {quickOpen ? <Suspense fallback={null}><ContextualQuickAdd open={quickOpen} data={data} asOf={today} context={quickContext} initial={editing} motionMode="full" onClose={()=>{setQuickOpen(false);setEditing(null);setQuickContext(null)}} onCreate={addEventDurably} onCreateLinkedTransfer={addLinkedTransferDurably} onCreateSharedPurchase={addSharedPurchaseDurably} onCompleteScheduled={completeScheduledDurably} onReceiptCleanupFailure={receiptCleanup.onFailure} currentBalance={id=>accountBalances(data,today)[id]||0}/></Suspense> : null}
    {recoverOpen ? <Suspense fallback={null}><ConfirmDialog open={recoverOpen} title="Φόρτωση τελευταίας αποθηκευμένης έκδοσης;" description="Η επαναφόρτωση θα απορρίψει τυχόν τοπικές αλλαγές που δεν αποθηκεύτηκαν και θα φορτώσει την τελευταία έκδοση από τη βάση." confirmLabel="Επαναφόρτωση" tone="destructive" motionMode="full" onConfirm={()=>{setRecoverOpen(false);setSaveState('saved')}} onCancel={()=>setRecoverOpen(false)}/></Suspense> : null}
  </>;
}

function QaProtectedLockWorkspace(){
  const [privacyVisible,setPrivacyVisible]=useState(false);
  return <main className="boot-screen" data-desktop-lock-probe="protected"><h1>MyFinHub Windows protected workspace</h1><MoneyVisibilityToggle visible={privacyVisible} onChange={setPrivacyVisible}/><output data-lock-privacy>{privacyVisible?'100,00 €':'•••••• €'}</output></main>;
}
function QaDesktopLockProbe(){
  return <DesktopAppLockGate><QaProtectedLockWorkspace/></DesktopAppLockGate>;
}

function QaPersistenceProbe(){
  const finance=useFinance();
  const [importOutcome,setImportOutcome]=useState('idle');
  if(!finance.data)return <main className="boot-screen" data-persistence-probe="loading">Φόρτωση persistence probe…</main>;
  const budget=finance.data.state.settings.monthlyBudget??0;
  return <><SaveProgressBar saveState={finance.saveState} savePending={finance.savePending} saveReceiptCount={finance.saveReceiptCount}/><main className="boot-screen" data-persistence-probe="ready">
    <h1>Persistence QA probe</h1>
    <output data-persistence-state={finance.saveState}>{finance.saveState}</output>
    <output data-persistence-budget={budget}>{budget}</output>
    <button type="button" data-persistence-mutate onClick={()=>finance.update(current=>({...current,state:{...current.state,settings:{...current.state.settings,monthlyBudget:(current.state.settings.monthlyBudget??0)+1}}}))}>Synthetic finance change</button>
    <button type="button" data-persistence-reload onClick={()=>{void finance.reload()}}>Reload persisted state</button>
    <button type="button" data-persistence-import onClick={()=>{void finance.importData({...finance.data!,state:{...finance.data!.state,settings:{...finance.data!.state.settings,monthlyBudget:budget+13}}}).then(result=>setImportOutcome(result.status)).catch(()=>setImportOutcome('error'))}}>Synthetic import while GET pending</button>
    <output data-persistence-import-outcome>{importOutcome}</output>
    {QA_HISTORY_HOOK_PROBE?<section aria-label="Synthetic history hook">
      <output data-persistence-undo-depth={finance.undoDepth}>{finance.undoDepth}</output>
      <output data-persistence-redo-depth={finance.redoDepth}>{finance.redoDepth}</output>
      <button type="button" data-persistence-undo disabled={!finance.canUndo} onClick={()=>{void finance.undo()}}>QA Undo</button>
      <button type="button" data-persistence-redo disabled={!finance.canRedo} onClick={()=>{void finance.redo()}}>QA Redo</button>
      <button type="button" data-persistence-jump-first disabled={!finance.canUndo} onClick={()=>{const target=finance.changeHistory.at(-1)?.id;if(target)void finance.goToHistoryPoint(target)}}>QA Go to earliest stored point</button>
      <button type="button" data-persistence-jump-last disabled={!finance.canRedo} onClick={()=>{const target=finance.changeHistory[0]?.id;if(target)void finance.goToHistoryPoint(target)}}>QA Go to latest stored point</button>
    </section>:null}
    <PersistenceNotice saveState={finance.saveState} errorMessage={finance.saveErrorMessage} onRecover={()=>{void finance.reload()}}/>
  </main></>;
}

function QaSessionSignalProbe(){
  const session=useSession();
  if(session.state==='loading')return <div className="boot-screen" data-session-probe="loading">Έλεγχος συνεδρίας…</div>;
  if(session.state==='mfa'||session.state==='mfa-enroll')return <MfaScreen mode={session.state==='mfa-enroll'?'enroll':'challenge'} email={session.email} error={session.error} onEnroll={session.enrollMfa} onVerify={session.verifyMfa} onLogout={async()=>{await session.logout()}}/>;
  if(session.state==='authenticated')return <main className="boot-screen" data-session-probe="authenticated"><h1>Authenticated QA shell</h1></main>;
  return <LoginScreen onLogin={session.login} error={session.error}/>;
}

function QaLoginRetryProbe(){
  const [error,setError]=useState('');
  return <LoginScreen error={error} onLogin={async()=>{
    const attempt=Number(document.documentElement.dataset.qaLoginAttempts||'0')+1;
    document.documentElement.dataset.qaLoginAttempts=String(attempt);
    await new Promise(resolve=>setTimeout(resolve,180));
    setError(attempt<=2?AUTH_INVALID_CREDENTIALS_MESSAGE:attempt===3?'Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.':'Η υπηρεσία σύνδεσης δεν είναι προσωρινά διαθέσιμη. Δοκίμασε ξανά.');
    return false;
  }}/>;
}

function QaAuthScreen({screen,legacyError}:{screen:string;legacyError:boolean}){
  if(screen==='login-retry')return <QaLoginRetryProbe/>;
  const loginErrors:Record<string,string>={
    'login-error':AUTH_INVALID_CREDENTIALS_MESSAGE,
    'auth-unavailable':'Η υπηρεσία σύνδεσης δεν είναι διαθέσιμη προσωρινά. Δοκίμασε ξανά σε λίγο.',
    'session-expired':'Η συνεδρία έληξε. Συνδέσου ξανά για να συνεχίσεις.',
    'session-revoked':'Η πρόσβαση αυτής της συσκευής έχει ανακληθεί. Συνδέσου ξανά.',
  };
  if(screen==='login'||screen in loginErrors)return <LoginScreen error={screen==='login'&&legacyError?AUTH_INVALID_CREDENTIALS_MESSAGE:loginErrors[screen]??''} onLogin={async()=>false}/>;
  if(screen==='mfa'||screen==='mfa-error'||screen==='mfa-enroll'||screen==='mfa-enroll-error'){
    const enroll=screen.startsWith('mfa-enroll');
    const error=screen==='mfa-error'||(screen==='mfa'&&legacyError)
      ?'Ο κωδικός επαλήθευσης δεν είναι σωστός.'
      :screen==='mfa-enroll-error'
        ?'Δεν ήταν δυνατή η έναρξη ρύθμισης Authenticator. Δοκίμασε ξανά.'
        :'';
    return <MfaScreen mode={enroll?'enroll':'challenge'} email="qa@example.invalid" error={error} onEnroll={async()=>({factorId:'qa-factor',qrCode:'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22120%22 height=%22120%22/%3E',secret:'QA-ONLY-SECRET'})} onVerify={async(_code)=>{document.documentElement.dataset.qaMfaVerifyCount=String(Number(document.documentElement.dataset.qaMfaVerifyCount||'0')+1);return false}} onLogout={async()=>{}}/>;
  }
  return null;
}

function QaOwnedControlsDisabledProbe(){
  const [disabled,setDisabled]=useState(false);
  const [account,setAccount]=useState('source');
  const [date,setDate]=useState('2026-08-17');
  return <main data-owned-controls-disabled-probe style={{padding:20,maxWidth:420,margin:'24px auto'}}>
    <h1>Απενεργοποίηση πεδίων κατά την αποθήκευση</h1>
    <button type="button" data-qa-toggle-controls onClick={()=>setDisabled(current=>!current)}>{disabled?'Ενεργοποίηση':'Απενεργοποίηση'}</button>
    <label style={{display:'block',marginTop:16}}>Λογαριασμός
      <AppSelectInput aria-label="QA λογαριασμός" disabled={disabled} value={account} onChange={event=>setAccount(event.target.value)}>
        <option value="source">Αρχικός λογαριασμός</option><option value="target">Νέος λογαριασμός</option>
      </AppSelectInput>
    </label>
    <label style={{display:'block',marginTop:16}}>Ημερομηνία
      <AppDateInput aria-label="QA ημερομηνία" disabled={disabled} value={date} min="2026-08-01" max="2026-08-31" onChange={event=>setDate(event.target.value)}/>
    </label>
    <output data-qa-controls-disabled>{String(disabled)}</output>
    <output data-qa-controls-account>{account}</output>
    <output data-qa-controls-date>{date}</output>
  </main>;
}

function QaCalendarBoundaryProbe({initialDate,min,max}:{initialDate:string;min?:string;max?:string}){
  const [date,setDate]=useState(initialDate);
  return <main data-calendar-boundary-probe style={{padding:20,maxWidth:420,margin:'24px auto'}}>
    <h1>Επιλογή ημερομηνίας</h1>
    <AppDateInput aria-label="QA ημερομηνία ορίου" min={min} max={max} value={date} onChange={event=>setDate(event.target.value)}/>
    <output data-qa-boundary-date>{date}</output>
  </main>;
}

function QaApp(){
  const params=new URLSearchParams(location.search);
  const screen=params.get('screen')??'';
  if(screen==='desktop-lock')return <QaDesktopLockProbe/>;
  if(screen==='owned-controls-disabled')return <QaOwnedControlsDisabledProbe/>;
  if(screen==='calendar-boundary'){
    const edge=params.get('edge');
    if(edge==='keyboard')return <QaCalendarBoundaryProbe initialDate="2024-01-31"/>;
    if(edge==='bounded')return <QaCalendarBoundaryProbe initialDate="2024-02-29" min="2024-02-15" max="2024-03-10"/>;
    return <QaCalendarBoundaryProbe initialDate={edge==='max'?'9999-12-31':'0001-01-01'}/>;
  }
  if(screen==='persistence-probe')return <QaPersistenceProbe/>;
  if(screen==='session-signal')return <QaSessionSignalProbe/>;
  if(screen==='404')return <NotFoundPage onHome={()=>{}} onBack={()=>{}}/>;
  const auth=<QaAuthScreen screen={screen} legacyError={params.get('error')==='1'}/>;
  if(screen.startsWith('login')||screen.startsWith('mfa')||screen==='auth-unavailable'||screen.startsWith('session-'))return auth;
  return <QaWorkspace/>;
}

async function bootstrapQa(){
  // Match main.tsx: resolve the real semantic palette before any fixture renders.
  initializeTheme();
  const params=new URLSearchParams(location.search);
  if(params.get('desktop-titlebar')==='1'){
    document.documentElement.dataset.myfinhubDesktop='true';
    await import('./styles/desktop-titlebar.css');
  }
  if(params.get('screen')==='desktop-lock'){
    document.documentElement.dataset.myfinhubDesktop='true';
    await Promise.all([import('./components/DesktopAppLockGate.css'),import('./styles/desktop-titlebar.css')]);
  }
  createRoot(document.getElementById('root')!).render(<StrictMode><QaApp/></StrictMode>);
}

void bootstrapQa();
