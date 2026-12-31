import { economicColor } from '../lib/financeIcons';
import { ArrowUpDown, Copy, Download, List, MessageSquareText, Pencil, RotateCcw, Search, Trash2, TrendingDown, TrendingUp, WalletCards, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AppDateInput } from '../components/AppDateInput';
import { AppInputShell } from '../components/AppInputShell';
import { AppSelectInput } from '../components/AppSelectInput';
import { AppTextInput } from '../components/AppTextInput';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { MoneyVisibilityToggle } from '../components/MoneyVisibilityToggle';
import { Surface } from '../components/Surface';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { reviewEventDeletion, type EventDeletionReview } from '../lib/eventDeletionImpact';
import { reviewLegacyTransaction, type LegacyTransactionReview } from '../lib/legacyTransactions';
import { FinanceIcon } from '../components/FinanceIcon';
import { IconButton } from '../components/IconButton';
import { LegacyTransactionEditor } from '../components/LegacyTransactionEditor';
import { SortDirectionControl, type SortDirection } from '../components/SortDirectionControl';
import { Tooltip } from '../components/Tooltip';
import { TransactionSplitDetails } from '../components/TransactionSplitDetails';
import { SharedPurchaseDetails } from '../components/SharedPurchaseDetails';
import { sharedPurchaseViews } from '../lib/sharedPurchases';
import { creditCards, legacyCreditOwnerId } from '../lib/cards';
import { categoryPath, categoryTree } from '../lib/categories';
import { accountRunningBalances, accountRunningBalancesForDates } from '../lib/accountRunningBalances';
import { duplicateContext, transactionDuplicateDraft, transactionIdentityKey } from '../lib/transactionDuplicate';
import { allAccounts, effectiveLegacySemantics, effectiveLegacyTransactions, flowImpactEvent, flowImpactLegacy, monthRange } from '../lib/domain';
import { centsToMoney, moneyToCents } from '../lib/money';
import { cleanNote, money, shortDate } from '../lib/format';
import { receivableCashDirection } from '../lib/receivableCashDirection';
import { availableReportingMonth } from '../lib/reportingPeriod';
import { shortcutMatches } from '../lib/shortcuts';
import { selectMonthlyFlow } from '../lib/selectors';
import { accountDisplayName, eventKindLabel, expenseMoneyLabel, monthComparisonLabel, monthComparisonPercent, signedNetMoneyLabel, transactionNoteParts } from '../lib/ui';
import { userErrorMessage } from '../lib/userMessage';
import type { TransactionExportFormat } from '../lib/transactionExport';
import type { QuickPrefill } from '../components/QuickAdd';
import type { EventKind, FinanceData, FinanceEvent, LegacyTransaction, LoanPaymentAllocation, SplitPart } from '../types';
import '../styles/transactions-approved.css';

type PeriodScope='month'|'3m'|'year'|'all';
const stripAccents=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('el-GR');
const scopeBounds=(month:string,scope:PeriodScope)=>{
  const current=monthRange(month);
  if(scope==='3m')return {start:monthRange(availableReportingMonth(month,-2)??'0001-01').start,end:current.end};
  if(scope==='year')return {start:`${month.slice(0,4)}-01-01`,end:`${month.slice(0,4)}-12-31`};
  if(scope==='all')return {start:'',end:''};
  return {start:current.start,end:current.end};
};

type TransactionRow={
  id:string;date:string;note:string;category:string;subcategory?:string;counterpartyName?:string;person?:string;accountIds:string[];kind:string;amount:number;
  creditHistory?:boolean;creditOwnerId?:string;creditOwnerName?:string;
  loanAllocation?:LoanPaymentAllocation;
  funding?:FinanceEvent['funding'];
  eventObj?:FinanceEvent;
  sharedPurchase?:ReturnType<typeof sharedPurchaseViews> extends Map<string,infer T>?T:never;
  impact:{income:number;expense:number;saving:number;refund:number};source:'legacy'|'event';parts:SplitPart[];legacy?:LegacyTransaction;overridden?:boolean;
};
type DeleteTarget={id:string;source:'legacy';review:LegacyTransactionReview}|{id:string;source:'event';review:EventDeletionReview};

// Progressive scrolling, never numeric pagination. Bound the first render so
// large-data durable saves do not synchronously create unused desktop/mobile rows.
const LEDGER_RENDER_BATCH=28;
// Keep the first desktop, semantic and mobile paint compact after a durable save.
// All remaining rows remain scroll-reachable in unchanged 28-row increments.
const LEDGER_INITIAL_ROWS=20;

export function TransactionsPage({
  data,month,privacyVisible,onPrivacyVisibleChange,commandFocusKey,dashboardAccountId,dashboardAccountFocusKey,onEditEvent,onOpenGeneric,onDeleteEvent,onEditLegacy,onDeleteLegacy,onFinanceDurably,onOpenCreditCard,
}:{
  data:FinanceData;month:string;privacyVisible:boolean;onPrivacyVisibleChange:(visible:boolean)=>void;commandFocusKey?:number;
  dashboardAccountId?:string|null;dashboardAccountFocusKey?:number;
  onEditEvent:(id:string)=>void;onOpenGeneric?:(kind:EventKind,prefill:QuickPrefill)=>void;onDeleteEvent:(id:string,expected:EventDeletionReview)=>Promise<void>;
  onEditLegacy:(transaction:LegacyTransaction,expected:LegacyTransactionReview)=>Promise<void>;onDeleteLegacy:(id:string,expected:LegacyTransactionReview)=>Promise<void>;onFinanceDurably?:(recipe:(current:FinanceData)=>FinanceData)=>Promise<void>;
  onOpenCreditCard?:(id:string)=>void;
}){
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  const range=monthRange(month);
  const [scope,setScope]=useState<PeriodScope>('month');
  const [exportOpen,setExportOpen]=useState(false);
  const exportTriggerRef=useRef<HTMLButtonElement>(null);
  const activeBounds=scopeBounds(month,scope);
  const [query,setQuery]=useState('');
  const [account,setAccount]=useState('all');
  const [category,setCategory]=useState('all');
  const [type,setType]=useState('all');
  const boundsKey=scope+':'+activeBounds.start+':'+activeBounds.end;
  const [dateBoundsKey,setDateBoundsKey]=useState(boundsKey);
  const [storedDateStart,setDateStart]=useState(range.start);
  const [storedDateEnd,setDateEnd]=useState(range.end);
  // Render the new range immediately, never combine a new scope with old date filters.
  const dateStart=dateBoundsKey===boundsKey?storedDateStart:activeBounds.start;
  const dateEnd=dateBoundsKey===boundsKey?storedDateEnd:activeBounds.end;
  const [sortDirection,setSortDirection]=useState<SortDirection>('desc');
  const [renderLimit,setRenderLimit]=useState(LEDGER_INITIAL_ROWS);
  const desktopLoadRef=useRef<HTMLElement|null>(null);
  const mobileLoadRef=useRef<HTMLDivElement|null>(null);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [detailOpen,setDetailOpen]=useState(true);
  const [pendingCommandFocus,setPendingCommandFocus]=useState<{id:string;source:'legacy'|'event'}|null>(null);
  const [message,setMessage]=useState('');
  const [editingLegacy,setEditingLegacy]=useState<LegacyTransaction|null>(null);
  const [editingLegacyReview,setEditingLegacyReview]=useState<LegacyTransactionReview|null>(null);
  const legacyEditMutation=useDurableConfirmation();
  const openLegacy=(transaction:LegacyTransaction)=>{if(legacyEditMutation.unverified){setMessage(legacyEditMutation.error);return}const review=reviewLegacyTransaction(data,transaction.id);if(!review||review.deleted){setMessage('Η ιστορική κίνηση δεν είναι διαθέσιμη για διόρθωση.');return}legacyEditMutation.resetError();setEditingLegacyReview(review);setEditingLegacy(transaction)};
  const [deleteTarget,setDeleteTarget]=useState<DeleteTarget|null>(null);
  const deletion=useDurableConfirmation();
  const {busy:deleteBusy,error:deleteError}=deletion;
  const deferred=useDeferredValue(stripAccents(query));
  const accounts=allAccounts(data);

  useEffect(()=>{setDateBoundsKey(boundsKey);setDateStart(activeBounds.start);setDateEnd(activeBounds.end);setRenderLimit(LEDGER_INITIAL_ROWS);setSelectedId(null)},[boundsKey,activeBounds.start,activeBounds.end]);
  // Account-card navigation is explicit app state, not a synthetic URL/one-shot query.
  // The existing user-editable account filter remains the single source of truth.
  useEffect(()=>{
    if(!dashboardAccountFocusKey)return;
    if(dashboardAccountId&&!accounts.some(item=>item.id===dashboardAccountId))return;
    setScope('month');setAccount(dashboardAccountId??'all');setQuery('');setCategory('all');setType('all');
    setDateStart(range.start);setDateEnd(range.end);
    setRenderLimit(LEDGER_INITIAL_ROWS);setSelectedId(null);
  },[dashboardAccountFocusKey,dashboardAccountId]);
  useEffect(()=>{
    const params=new URLSearchParams(location.search);const focusId=params.get('attentionTx');const focusSource=params.get('attentionSource');
    if(!focusId||(focusSource!=='legacy'&&focusSource!=='event'))return;
    const clearFocus=()=>{const url=new URL(location.href);url.searchParams.delete('attentionTx');url.searchParams.delete('attentionSource');history.replaceState(history.state,'',url.toString())};
    if(focusSource==='legacy'){
      const transaction=effectiveLegacyTransactions(data).find(item=>item.id===focusId);clearFocus();
      if(!transaction){setMessage('Η συναλλαγή που ζήτησε ο Έλεγχος δεν είναι πλέον διαθέσιμη.');return}
      setMessage('');openLegacy(transaction);return;
    }
    const event=(data.state.events??[]).find(item=>item.id===focusId);clearFocus();
    if(!event){setMessage('Η συναλλαγή που ζήτησε ο Έλεγχος δεν είναι πλέον διαθέσιμη.');return}
    setMessage('');onEditEvent(event.id);
  },[data,onEditEvent]);

  const groupViews=useMemo(()=>sharedPurchaseViews(data),[data]);
  const sourceRows=useMemo<TransactionRow[]>(()=>{
    const inScope=(date:string)=>scope==='all'?true:date>=activeBounds.start&&date<=activeBounds.end;
    const legacy=effectiveLegacyTransactions(data).filter(t=>inScope(t.date)).map(t=>{
      const semantic=effectiveLegacySemantics(data,t);
      return {
        id:t.id,date:t.date,note:cleanNote(t.note),category:semantic.category,subcategory:semantic.subcategory,
        accountIds:[t.accountId,t.fromAccountId,t.toAccountId].filter(Boolean) as string[],kind:semantic.kind,amount:t.amount,
        impact:flowImpactLegacy(data,t),source:'legacy' as const,parts:semantic.parts,legacy:t,overridden:Boolean(data.state.overrides?.[t.id]),
      };
    });
    const counterparties=new Map((data.state.counterparties??[]).map(item=>[item.id,item.displayName]));
    const groups=groupViews;
    const creditById=new Map(creditCards(data,{includeArchived:true}).map(card=>[card.id,card]));
    const legacyOwner=legacyCreditOwnerId(data);
    const events=(data.state.events??[]).filter(e=>inScope(e.date)&&(!e.sharedPurchaseGroupId||e.id===e.sharedPurchaseGroupId||!groups.has(e.sharedPurchaseGroupId))).map(e=>{
      const sharedPurchase=groups.get(e.id);
      if(sharedPurchase){
        const {root,own,grossAmount}=sharedPurchase;
        const kind=root.kind==='transfer'?'shared_settlement':'shared_advance';
        return {
          id:e.id,date:e.date,note:root.note,category:own?.category||kind,subcategory:own?.subcategory,
          counterpartyName:own?.counterpartyId?counterparties.get(own.counterpartyId):undefined,
          person:root.person,
          accountIds:[...new Set(root.legs.map(leg=>leg.accountId))],kind,amount:grossAmount,
          impact:own?flowImpactEvent(own):flowImpactEvent(root),source:'event' as const,parts:own?.parts??[],sharedPurchase,
        };
      }
      const creditHistory=e.kind==='card_purchase'||e.kind==='card_payment';
      // Card-only postings are shown once in this ledger. Mutation remains in
      // the credit workspace; an old loan posted as card payment is not treated
      // as a verified individual card here.
      const creditOwner=creditHistory&&!e.loanId?creditById.get(e.cardId??legacyOwner??''):undefined;
      return {
      creditHistory,creditOwnerId:creditOwner?.active!==false?creditOwner?.id:undefined,
      creditOwnerName:creditHistory?(e.loanId?'Ιστορική πληρωμή δανείου (παλιά καταχώριση)':creditOwner?.nickname||'Ιστορική πιστωτική'):undefined,
      id:e.id,date:e.date,note:e.note,category:e.kind==='split'?'Διαχωρισμός':(e.category||e.kind),subcategory:e.subcategory,
      counterpartyName:e.counterpartyId?counterparties.get(e.counterpartyId):undefined,
      person:e.person,
      funding:e.funding,
      eventObj:e,
      accountIds:[...new Set(e.legs.map(l=>l.accountId))],kind:e.kind,amount:e.amount,
      impact:flowImpactEvent(e),source:'event' as const,parts:e.kind==='split'?(e.parts??[]):[],loanAllocation:e.kind==='loan_payment'?e.loanAllocation:undefined,
      };
    });
    return [...legacy,...events];
  },[data,scope,activeBounds.start,activeBounds.end,groupViews]);

  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    const focusId=params.get('commandTx'),focusSource=params.get('commandSource'),focusMonth=params.get('commandMonth');
    if(!focusId||(focusSource!=='legacy'&&focusSource!=='event')||focusMonth!==month)return;
    // Resolve against the target month before consuming the one-shot hint;
    // otherwise a wider prior scope can calculate the wrong index and reset selection.
    if(scope!=='month'){setScope('month');return;}
    // Under React StrictMode, mount effects are deliberately replayed. If the
    // URL hint is consumed synchronously during the first effect pass, the
    // later month-reset replay clears selection without restoring the target.
    // Commit and consume the hint in a cancellable post-effect frame instead.
    // An aborted/replayed mount never loses its one-time command request.
    const frame=requestAnimationFrame(()=>{
      const current=new URL(location.href);
      if(current.searchParams.get('commandTx')!==focusId
        ||current.searchParams.get('commandSource')!==focusSource
        ||current.searchParams.get('commandMonth')!==focusMonth)return;
      const match=sourceRows.find(row=>(row.id===focusId||row.sharedPurchase?.own?.id===focusId)&&row.source===focusSource);
      current.searchParams.delete('commandTx');current.searchParams.delete('commandSource');current.searchParams.delete('commandMonth');
      history.replaceState(history.state,'',current.toString());
      if(!match){setMessage('Η συναλλαγή δεν είναι πλέον διαθέσιμη στην επιλεγμένη περίοδο.');return}
      const ordered=[...sourceRows].sort((a,b)=>(sortDirection==='asc'?1:-1)*(a.date.localeCompare(b.date)||a.id.localeCompare(b.id)||a.source.localeCompare(b.source)));
      const index=ordered.findIndex(row=>row.id===match.id&&row.source===focusSource);
      setQuery('');setAccount('all');setCategory('all');setType('all');setScope('month');
      setDateStart(range.start);setDateEnd(range.end);
      setRenderLimit(Math.max(LEDGER_INITIAL_ROWS,index+1));
      setSelectedId(transactionIdentityKey(match));setDetailOpen(true);
      setPendingCommandFocus({id:match.id,source:focusSource});
      setMessage('Η αναζητούμενη συναλλαγή επιλέχθηκε στο ιστορικό της σωστής περιόδου.');
    });
    return()=>cancelAnimationFrame(frame);
  },[sourceRows,month,scope,sortDirection,range.start,range.end,commandFocusKey]);

  const categoryLabel=(row:TransactionRow)=>row.kind==='split'||row.sharedPurchase?.own?.kind==='split'?'Επιμέρους κατηγορίες':row.category===row.kind?eventKindLabel(row.kind):categoryPath(row.category,row.subcategory);
  const displayedCategory=(row:TransactionRow)=>row.kind==='refund'&&row.category!==row.kind?`${eventKindLabel('refund')} · ${categoryLabel(row)}`:categoryLabel(row);
  const categoryLabels=(row:TransactionRow)=>row.kind==='split'||row.sharedPurchase?.own?.kind==='split'
    ?[categoryLabel(row),...row.parts.flatMap(part=>[part.category,categoryPath(part.category,part.subcategory)])]
    :[categoryLabel(row),row.category===row.kind?eventKindLabel(row.kind):row.category];
  // Available persisted taxonomy plus historic transaction labels: newly added
  // categories can be filtered immediately without hiding retired legacy labels.
  const categories=useMemo(()=>{
    const current=['expense','income'].flatMap(kind=>
      categoryTree(data.state.settings,kind as 'expense'|'income')
        .flatMap(item=>[item.name,...item.subcategories.map(sub=>categoryPath(item.name,sub))]));
    return [...new Set([...current,...sourceRows.flatMap(row=>categoryLabels(row)).filter(Boolean)])]
      .sort((a,b)=>a.localeCompare(b,'el'));
  },[sourceRows,data.state.settings]);
  const types=useMemo(()=>[...new Set(sourceRows.map(row=>row.kind))].sort((a,b)=>eventKindLabel(a).localeCompare(eventKindLabel(b),'el')),[sourceRows]);

  const rows=useMemo(()=>{
    const direction=sortDirection==='asc'?1:-1;
    return sourceRows.filter(r=>
      (account==='all'||r.accountIds.includes(account))&&
      (category==='all'||categoryLabels(r).includes(category))&&
      (type==='all'||r.kind===type)&&
      (!dateStart||r.date>=dateStart)&&(!dateEnd||r.date<=dateEnd)&&
      (!deferred||stripAccents(`${transactionNoteParts(r).title} ${r.note} ${r.category} ${r.subcategory||''} ${r.kind} ${eventKindLabel(r.kind)} ${r.counterpartyName||''} ${r.person||''} ${r.sharedPurchase?.root.person||''} ${r.creditOwnerName||''} ${r.parts.map(part=>`${part.label} ${part.category} ${part.subcategory||''}`).join(' ')}`).includes(deferred))
    ).sort((a,b)=>direction*(a.date.localeCompare(b.date)||a.id.localeCompare(b.id)||a.source.localeCompare(b.source)));
  },[sourceRows,account,category,type,dateStart,dateEnd,deferred,sortDirection]);
  const firstComment=rows.map(row=>transactionNoteParts(row).comment).find(Boolean)||'';
  const hasActiveFilters=Boolean(query.trim())||account!=='all'||category!=='all'||type!=='all'||scope!=='month'||dateStart!==activeBounds.start||dateEnd!==activeBounds.end;
  const resetFilters=()=>{setQuery('');setAccount('all');setCategory('all');setType('all');setScope('month');setDateStart(range.start);setDateEnd(range.end);setRenderLimit(LEDGER_INITIAL_ROWS)};
  const filteredSummary=useMemo(()=>rows.reduce((acc,r)=>{acc.inflows+=moneyToCents(r.impact.income);acc.outflows+=moneyToCents(r.impact.expense);return acc},{inflows:0,outflows:0}),[rows]);
  const deletedLegacyIds=useMemo(()=>{const raw=data.state.deleted;return new Set(Array.isArray(raw)?raw:Object.keys(raw??{}).filter(k=>Boolean((raw as Record<string,boolean>)[k])))},[data.state.deleted]);
  const deletedLegacyRows=useMemo(()=>(data.seed.transactions??[]).filter(t=>deletedLegacyIds.has(t.id)).map(t=>data.state.overrides?.[t.id]??t),[data.seed.transactions,data.state.overrides,deletedLegacyIds]);
  const privacyRef=useRef(privacyVisible);privacyRef.current=privacyVisible;
  useEffect(()=>{privacyRef.current=privacyVisible;return()=>{privacyRef.current=false}},[privacyVisible]);
  const [restoreTarget,setRestoreTarget]=useState<LegacyTransactionReview|null>(null);
  const restoration=useDurableConfirmation();
  const {busy:restoreBusy,error:restoreError}=restoration;
  const confirmRestore=async()=>{
    if(!restoreTarget||restoreBusy||!onFinanceDurably)return;
    if(await restoration.run(async()=>{const {restoreLegacyVisibility}=await import('../lib/legacyTransactions');await onFinanceDurably(c=>restoreLegacyVisibility(c,restoreTarget.id,restoreTarget))},'Δεν ήταν δυνατή η επαναφορά.')){
      setRestoreTarget(null);setMessage('Η ιστορική κίνηση επανήλθε με τις διορθώσεις της.');
    }
  };
  const exportAvailable=privacyVisible&&rows.length>0&&deferred===stripAccents(query);
  useEffect(()=>{if(!exportAvailable)setExportOpen(false)},[exportAvailable]);
  const closeExport=()=>{setExportOpen(false);exportTriggerRef.current?.focus()};
  const exportTransactions=async(exportFormat:TransactionExportFormat)=>{
    if(!privacyRef.current||!rows.length||deferred!==stripAccents(query))return;
    try{
    const {downloadTransactions}=await import('../lib/transactionExport');
    if(!privacyRef.current)return;
    const exportRows=rows.map(r=>({
      date:r.date,
      typeLabel:eventKindLabel(r.kind),
      title:transactionNoteParts(r).title,
      category:r.category,
      subcategory:r.subcategory,
      counterparty:r.counterpartyName??r.person,
      accounts:accountText(r.accountIds),
      amount:r.amount,
      sourceLabel:r.source==='legacy'?(r.overridden?'Ιστορικό · διορθωμένο':'Ιστορικό'):'Καταχώριση',
    }));
    if(privacyRef.current)downloadTransactions(`myfinhub-transactions-${month}-${scope}`,exportFormat,exportRows);
    }catch(cause){if(privacyRef.current)setMessage(userErrorMessage(cause,'Δεν ήταν δυνατή η εξαγωγή συναλλαγών.'))}
  };
  const copyContext=useMemo(()=>duplicateContext(data),[data]);
  const canDuplicate=(row:TransactionRow)=>Boolean(privacyVisible&&transactionDuplicateDraft(data,copyContext,row));
  const duplicateRow=(row:TransactionRow)=>{
    if(!onOpenGeneric||!privacyVisible)return;
    const draft=transactionDuplicateDraft(data,copyContext,row);
    if(draft)onOpenGeneric(draft.kind,draft.prefill);
  };

  const flow=selectMonthlyFlow(data,month);const previousMonth=availableReportingMonth(month,-1);const previousFlow=previousMonth?selectMonthlyFlow(data,previousMonth):null;
  const transactionCountFor=(targetMonth:string)=>effectiveLegacyTransactions(data).filter(t=>t.date.startsWith(targetMonth)).length+(data.state.events??[]).filter(e=>e.date.startsWith(targetMonth)&&(!e.sharedPurchaseGroupId||e.sharedPurchaseGroupId===e.id||!groupViews.has(e.sharedPurchaseGroupId))).length;
  const previousCount=previousMonth?transactionCountFor(previousMonth):null;
  const incomeDelta=previousFlow?monthComparisonPercent(flow.income,previousFlow.income):null;const expenseDelta=previousFlow?monthComparisonPercent(flow.expense,previousFlow.expense):null;const netDelta=previousFlow?monthComparisonPercent(flow.net,previousFlow.net):null;const monthCount=transactionCountFor(month);const countDelta=previousCount===null?null:monthCount-previousCount;
  const trendText=(value:number|null)=>privacyVisible?monthComparisonLabel(value,'προηγ. μήνα'):'••••••';
  const trendClass=(value:number|null,betterWhenLower=false)=>!privacyVisible||value===null?'':(betterWhenLower?value<=0:value>=0)?'positive':'negative';

  const accountText=(ids:string[])=>ids.map(id=>accountDisplayName(data,id)).join(' → ')||'—';
  const amountPrefix=(row:TransactionRow)=>row.sharedPurchase?'−':row.kind==='split'&&row.legacy?(row.legacy.type==='expense'?'−':row.legacy.type==='income'?'+':''):receivableCashDirection(row.kind)<0?'−':receivableCashDirection(row.kind)>0?'+':row.kind==='transfer'?'↔ ':row.impact.income>0||row.impact.refund>0||row.impact.expense<0?'+':row.impact.expense>0?'−':'';
  const rowEconomicStyle=(row:TransactionRow)=>({'--row-accent':economicColor(row.kind)} as CSSProperties);
  const amountClass=(row:TransactionRow)=>row.sharedPurchase?'negative':row.kind==='split'&&row.legacy?(row.legacy.type==='expense'?'negative':row.legacy.type==='income'?'positive':'neutral'):receivableCashDirection(row.kind)<0?'negative':receivableCashDirection(row.kind)>0?'positive':row.impact.income>0||row.impact.refund>0||row.impact.expense<0?'positive':row.impact.expense>0?'negative':'neutral';
  const metadata=(row:TransactionRow)=>{const category=categoryLabel(row);if(row.source!=='legacy')return category;return `${category} · ${row.overridden?'Ιστορικό · διορθωμένο':'Ιστορικό'}`};
  const rowBalanceAccount=(row:TransactionRow)=>account!=='all'&&row.accountIds.includes(account)?account:row.accountIds[0];
  const rowBalance=(row:TransactionRow)=>{const accountId=rowBalanceAccount(row);if(!accountId)return null;return runningBalances.get(row.source+':'+row.id)?.[accountId]??null};

  const selectedIndex=rows.findIndex(row=>transactionIdentityKey(row)===selectedId);
  const visibleRows=rows.slice(0,Math.min(rows.length,Math.max(renderLimit,selectedIndex+1)));
  const visibleDateKey=scope==='month'?'':[...new Set(visibleRows.map(row=>row.date))].sort().join(',');
  const runningBalances=useMemo(()=>scope==='month'?accountRunningBalances(data,month):accountRunningBalancesForDates(data,visibleDateKey?visibleDateKey.split(','):[]),[data,month,scope,visibleDateKey]);
  const selected=rows.find(row=>transactionIdentityKey(row)===selectedId)??rows[0]??null;
  // Resolve the one-shot command selection after the exact ledger row has
  // committed. Prefer the visible desktop row or the mobile card; never focus
  // the hidden semantic table or a different finance transaction with same ID.
  useEffect(()=>{
    if(!pendingCommandFocus)return;
    const frame=requestAnimationFrame(()=>{
      const target=[...document.querySelectorAll<HTMLElement>('.transactions-approved-table tbody [data-transaction-id],.mobile-transaction-list [data-transaction-id]')]
        .find(node=>node.dataset.transactionId===pendingCommandFocus.id
          &&node.dataset.transactionSource===pendingCommandFocus.source
          &&node.getClientRects().length>0);
      if(!target)return;
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'center',inline:'nearest'});
      setPendingCommandFocus(null);
    });
    return()=>cancelAnimationFrame(frame);
  },[pendingCommandFocus,visibleRows.length,month]);
  const hasMore=visibleRows.length<rows.length;
  const appendRows=()=>setRenderLimit(count=>Math.min(rows.length,Math.max(LEDGER_INITIAL_ROWS,count)+LEDGER_RENDER_BATCH));
  useEffect(()=>{
    if(!hasMore||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))setRenderLimit(count=>Math.min(rows.length,Math.max(LEDGER_INITIAL_ROWS,count)+LEDGER_RENDER_BATCH));
    },{rootMargin:'320px 0px',threshold:0});
    for(const target of [desktopLoadRef.current,mobileLoadRef.current])if(target)observer.observe(target);
    return()=>observer.disconnect();
  },[hasMore,rows.length,visibleRows.length]);

  const categoryControl=()=><label className="filter-label"><span>Κατηγορία</span><AppSelectInput aria-label="Φίλτρο κατηγορίας" value={category} onChange={e=>{setCategory(e.target.value);setRenderLimit(LEDGER_INITIAL_ROWS)}}><option value="all">Όλες οι κατηγορίες</option>{categories.map(value=><option key={value} value={value}>{value}</option>)}</AppSelectInput></label>;
  // Desktop and mobile reuse the same owned category and date contract.
  const datePicker=(boundary:'start'|'end',compact=false)=><AppDateInput
    displayFormat={compact?'numeric':'short'}
    aria-label={boundary==='start'?'Από ημερομηνία':'Έως ημερομηνία'}
    value={boundary==='start'?dateStart:dateEnd} min={activeBounds.start||undefined} max={activeBounds.end||undefined}
    onChange={e=>{
      const next=e.target.value;
      if(boundary==='start'){setDateStart(next);if(dateEnd&&next>dateEnd)setDateEnd(next)}
      else {setDateEnd(next);if(dateStart&&next<dateStart)setDateStart(next)}
      setRenderLimit(LEDGER_INITIAL_ROWS);
    }}/>;
  const dateRangeControl=(mobile=false)=>mobile
    ?<div className="mobile-transaction-date" role="group" aria-label="Εύρος ημερομηνιών">
       <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(158px,100%),1fr))',gap:8,minWidth:0}}>
         <div className="filter-label"><span>Από</span><div className="transactions-approved-date" style={{gridTemplateColumns:'minmax(0,1fr)','--ux-dense-label-size':'16px'} as CSSProperties}>{datePicker('start',true)}</div></div>
         <div className="filter-label"><span>Έως</span><div className="transactions-approved-date" style={{gridTemplateColumns:'minmax(0,1fr)','--ux-dense-label-size':'16px'} as CSSProperties}>{datePicker('end',true)}</div></div>
       </div>
     </div>
    :<label className="transactions-approved-date" aria-label="Εύρος ημερομηνιών">{datePicker('start')}<span>–</span>{datePicker('end')}</label>;
  const scopeControl=()=><AppSelectInput aria-label="Εύρος περιόδου συναλλαγών" value={scope} onChange={e=>{setScope(e.target.value as PeriodScope);setRenderLimit(LEDGER_INITIAL_ROWS)}}><option value="month">Επιλεγμένος μήνας</option><option value="3m">Τελευταίοι 3 μήνες</option><option value="year">Ολόκληρο έτος</option><option value="all">Όλο το ιστορικό</option></AppSelectInput>;
  const filterControls=(mobile=false)=><div className={(mobile?'mobile-transaction-filters':'desktop-finance-table')+' transaction-filter-controls'} aria-label="Φίλτρα συναλλαγών">
    <label className="filter-label"><span>Τύπος</span><AppSelectInput aria-label="Φίλτρο τύπου κίνησης" value={type} onChange={e=>{setType(e.target.value);setRenderLimit(LEDGER_INITIAL_ROWS)}}><option value="all">Όλοι οι τύποι</option>{types.map(value=><option key={value} value={value}>{eventKindLabel(value)}</option>)}</AppSelectInput></label>
    <label className="filter-label"><span>Λογαριασμός</span><AppSelectInput aria-label="Φίλτρο λογαριασμού" value={account} onChange={e=>{setAccount(e.target.value);setRenderLimit(LEDGER_INITIAL_ROWS)}}><option value="all">Όλοι οι λογαριασμοί</option>{accounts.map(a=><option value={a.id} key={a.id}>{accountDisplayName(data,a.id)}</option>)}</AppSelectInput></label>
    {mobile?<>{categoryControl()}<div className="mobile-transaction-scope-row" style={{display:'grid',gridTemplateColumns:hasActiveFilters&&rows.length>0?'minmax(0,1fr) auto':'minmax(0,1fr)',gap:8,alignItems:'end'}}><label className="filter-label"><span>Εύρος ιστορικού</span>{scopeControl()}</label>{hasActiveFilters&&rows.length>0?<div className="mobile-transaction-filter-reset"><Button type="button" variant="secondary" onClick={resetFilters}>Επαναφορά φίλτρων</Button></div>:null}</div>{dateRangeControl(true)}
    </>:null}
  </div>;
  const edit=(row:TransactionRow)=>{setMessage('');if(row.source==='event')onEditEvent(row.id);else if(row.legacy)openLegacy(row.legacy)};
  const askDelete=(row:TransactionRow)=>{if(deleteBusy)return;setMessage('');deletion.resetError();if(row.source==='legacy'){const review=reviewLegacyTransaction(data,row.id);if(review)setDeleteTarget({id:row.id,source:'legacy',review});else setMessage('Η ιστορική κίνηση δεν είναι διαθέσιμη για διαγραφή.')}else{const review=reviewEventDeletion(data,row.id);if(review)setDeleteTarget({id:row.id,source:'event',review})}};
  const confirmDelete=async()=>{
    if(!deleteTarget||deleteBusy)return;
    const target=deleteTarget;
    if(await deletion.run(async()=>{
      if(target.source==='event')await onDeleteEvent(target.id,target.review);
      else await onDeleteLegacy(target.id,target.review);
    },'Δεν ήταν δυνατή η διαγραφή της κίνησης.')){
      setMessage(target.source==='legacy'?'Η ιστορική κίνηση εξαιρέθηκε με tombstone και η αποθήκευση επιβεβαιώθηκε.':'Η διαγραφή της κίνησης αποθηκεύτηκε.');
      setDeleteTarget(null);
    }
  };
  const saveLegacy=async(transaction:LegacyTransaction)=>{
    if(!editingLegacyReview)throw new Error('Η ιστορική κίνηση δεν είναι διαθέσιμη.');
    await onEditLegacy(transaction,editingLegacyReview);
    setMessage('Η διόρθωση της ιστορικής κίνησης αποθηκεύτηκε.');
  };
  const creditAction=(row:TransactionRow)=>row.creditOwnerId&&onOpenCreditCard?<Button type="button" variant="secondary" onClick={event=>{event.stopPropagation();onOpenCreditCard(row.creditOwnerId!)}}>Στην πιστωτική</Button>:<small>Ιστορικό · μόνο ανάγνωση</small>;
  const rowActions=(row:TransactionRow,title:string,compact=false)=>row.creditHistory?creditAction(row):<div className={compact?'mobile-row-actions':'row-actions'}>
    {compact?<Button type="button" variant="ghost" className="transaction-mobile-action" aria-label={`Επεξεργασία ${title}`} onClick={()=>edit(row)}><Pencil size={15}/> Επεξεργασία</Button>:<Tooltip label={`Επεξεργασία: ${title}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία ${title}`} onClick={()=>edit(row)}><Pencil/></IconButton></Tooltip>}
    {compact&&onOpenGeneric&&canDuplicate(row)?<Button type="button" variant="ghost" className="transaction-mobile-action" aria-label={`Αντιγραφή ${title}`} onClick={()=>duplicateRow(row)}><Copy size={15}/> Αντιγραφή</Button>:null}
    {compact?<Button type="button" variant="ghost" className="danger-text transaction-mobile-action" aria-label={`Διαγραφή ${title}`} onClick={()=>askDelete(row)}><Trash2 size={15}/> Διαγραφή</Button>:<Tooltip label={`Διαγραφή: ${title}`} side="left"><IconButton type="button" aria-label={`Διαγραφή ${title}`} className="danger" onClick={()=>askDelete(row)}><Trash2/></IconButton></Tooltip>}
  </div>;

  return <div className="page-stack transactions-approved transactions-workspace">
    <PageHeader className="transactions-approved-heading" eyebrow="ΣΥΝΑΛΛΑΓΕΣ" title="Συναλλαγές" description={<p>Δείτε και διαχειριστείτε όλες τις συναλλαγές σας. Αναζήτηση, φίλτρα, κατηγορίες και πλήρης έλεγχος.</p>} actions={<div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}><label className="transaction-desktop-scope"><span>Εύρος ιστορικού</span>{scopeControl()}</label>{rows.length?<div className="transaction-export-actions" onKeyDown={event=>{if(exportOpen&&shortcutMatches(event,'dismiss')){event.preventDefault();event.stopPropagation();closeExport()}}}><Button ref={exportTriggerRef} type="button" variant="ghost" data-transaction-export aria-expanded={exportOpen&&exportAvailable} aria-controls={exportOpen&&exportAvailable?'transaction-export-formats':undefined} disabled={!exportAvailable} title={privacyVisible?undefined:"Εμφάνισε πρώτα τα ποσά"} onClick={()=>setExportOpen(open=>!open)}><Download size={16}/> Εξαγωγή</Button>{exportOpen&&exportAvailable?<div id="transaction-export-formats" role="group" aria-label="Μορφή εξαγωγής συναλλαγών">{([['xlsx','Excel (.xlsx)'],['txt','TXT (.txt)'],['csv','CSV (.csv)']] as const).map(([format,label])=><Button key={format} type="button" variant="secondary" data-export-format={format} onClick={()=>{closeExport();void exportTransactions(format)}}>{label}</Button>)}</div>:null}</div>:null}<MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}/></div>}/>

    <section className="transactions-approved-summary desktop-finance-table" aria-label="Σύνοψη συναλλαγών μήνα">
      <Surface as="article" variant="flat" className="transactions-summary-card income"><span className="transactions-summary-icon"><TrendingUp size={24}/></span><div className="transactions-summary-copy"><small>Έσοδα μήνα</small><strong>{privacyMoney(flow.income)}</strong><span className={trendClass(incomeDelta)}>{trendText(incomeDelta)}</span></div></Surface>
      <Surface as="article" variant="flat" className="transactions-summary-card expense"><span className="transactions-summary-icon"><TrendingDown size={24}/></span><div className="transactions-summary-copy"><small>Έξοδα μήνα</small><strong className={Math.abs(flow.expense)<.005?'neutral':'negative'}>{privacyVisible?expenseMoneyLabel(flow.expense):'•••••• €'}</strong><span className={trendClass(expenseDelta,true)}>{trendText(expenseDelta)}</span></div></Surface>
      <Surface as="article" variant="flat" className="transactions-summary-card net"><span className="transactions-summary-icon"><TrendingUp size={24}/></span><div className="transactions-summary-copy"><small>Καθαρό μήνα</small><strong className={Math.abs(flow.net)<.005?'neutral':flow.net>0?'positive':'negative'}>{privacyVisible?signedNetMoneyLabel(flow.net):'•••••• €'}</strong><span className={trendClass(netDelta)}>{trendText(netDelta)}</span></div></Surface>
      <Surface as="article" variant="flat" className="transactions-summary-card count"><span className="transactions-summary-icon"><List size={24}/></span><div className="transactions-summary-copy"><small>Συναλλαγές μήνα</small><strong>{monthCount}</strong><span className="neutral">{countDelta===null?'— χωρίς προηγούμενη περίοδο':countDelta===0?'→ ίδιο με προηγ. μήνα':`${countDelta>0?'↑':'↓'} ${Math.abs(countDelta)} από προηγ. μήνα`}</span></div></Surface>
    </section>

    <section className="transactions-approved-shell">
      <div className="transactions-approved-filters desktop-finance-table transaction-searchbar" aria-label="Φίλτρα συναλλαγών desktop">
        <label className="filter-label"><span>Αναζήτηση</span><AppInputShell className="searchbox" leading={<Search size={17}/>}><AppTextInput aria-label="Αναζήτηση συναλλαγών" value={query} onChange={e=>{setQuery(e.target.value);setRenderLimit(LEDGER_INITIAL_ROWS)}} placeholder="Αναζήτηση συναλλαγών..."/></AppInputShell></label>
        <span className="desktop-finance-table transaction-filter-controls transaction-filter-pass-through"><label className="filter-label"><span>Λογαριασμός</span><AppSelectInput aria-label="Φίλτρο λογαριασμού" value={account} onChange={e=>{setAccount(e.target.value);setRenderLimit(LEDGER_INITIAL_ROWS)}}><option value="all">Όλοι οι λογαριασμοί</option>{accounts.map(a=><option value={a.id} key={a.id}>{accountDisplayName(data,a.id)}</option>)}</AppSelectInput></label></span>
        {categoryControl()}
        <span className="desktop-finance-table transaction-filter-controls transaction-filter-pass-through"><label className="filter-label"><span>Τύπος</span><AppSelectInput aria-label="Φίλτρο τύπου κίνησης" value={type} onChange={e=>{setType(e.target.value);setRenderLimit(LEDGER_INITIAL_ROWS)}}><option value="all">Όλοι οι τύποι</option>{types.map(value=><option key={value} value={value}>{eventKindLabel(value)}</option>)}</AppSelectInput></label></span>
        {dateRangeControl(false)}
        <span className="sort-direction-control transaction-filter-pass-through"><Tooltip label={`Σειρά: ${sortDirection==='desc'?'νεότερες πρώτα':'παλαιότερες πρώτα'}`} side="left"><button type="button" className="transactions-approved-filter-button" aria-label="Εναλλαγή ταξινόμησης κατά ημερομηνία" onClick={()=>setSortDirection(value=>value==='desc'?'asc':'desc')}><span className="sr-only">{sortDirection==='desc'?'ASC':'DESC'}</span><ArrowUpDown size={17}/></button></Tooltip></span>
      </div>

      <div className="filterbar transaction-searchbar mobile-only"><label className="filter-label search-filter"><span>Αναζήτηση</span><AppInputShell className="searchbox" leading={<Search size={16}/>}><AppTextInput aria-label="Αναζήτηση συναλλαγών" value={query} onChange={e=>{setQuery(e.target.value);setRenderLimit(LEDGER_INITIAL_ROWS)}} placeholder="Περιγραφή, κατηγορία ή υποκατηγορία"/></AppInputShell></label><div className="transaction-sort-summary"><SortDirectionControl value={sortDirection} onChange={value=>{setSortDirection(value);setRenderLimit(LEDGER_INITIAL_ROWS)}} label="Σειρά συναλλαγών ανά ημερομηνία"/><span>{rows.length} κινήσεις</span></div></div>
      {filterControls(true)}
      {message?<div className="action-status" role="status" aria-live="polite">{message}</div>:null}
      {hasActiveFilters&&rows.length?<div className="surface-flat" style={{display:'flex',flexWrap:'wrap',gap:'8px 16px',alignItems:'center',padding:'8px 14px',borderRadius:10,fontSize:'.84rem'}} role="status"><b>Φιλτραρισμένο σύνολο ({rows.length}):</b><span>Έσοδα <b>{privacyMoney(centsToMoney(filteredSummary.inflows))}</b></span><span>Καθαρά έξοδα <b className={filteredSummary.outflows>0?'negative':''}>{privacyMoney(centsToMoney(filteredSummary.outflows))}</b></span><span>Καθαρό <b>{privacyMoney(centsToMoney(filteredSummary.inflows-filteredSummary.outflows))}</b></span></div>:null}

      {!rows.length?<div className="empty-state transaction-empty-state" role="status"><span className="transaction-empty-icon"><Search size={24}/></span><b>{sourceRows.length?'Δεν βρέθηκαν συναλλαγές':'Δεν υπάρχουν συναλλαγές σε αυτή την περίοδο'}</b><span>{sourceRows.length?'Τα ενεργά φίλτρα δεν επιστρέφουν αποτελέσματα. Μπορείτε να τα επαναφέρετε και να δείτε ξανά ολόκληρη την περίοδο.':'Οι συναλλαγές της επιλεγμένης περιόδου θα εμφανιστούν εδώ μόλις καταχωριστούν.'}</span>{hasActiveFilters?<Button type="button" variant="secondary" onClick={resetFilters}>Επαναφορά φίλτρων</Button>:null}</div>:<>
        {firstComment?<span className="transaction-comment sr-only">{firstComment}</span>:null}
        <div className={`transactions-approved-grid desktop-finance-table ${detailOpen?'':'detail-closed'}`}>
          <article className="transactions-ledger-panel">
            <p className="transactions-ledger-scroll-hint" id="transactions-ledger-scroll-hint">Οριζόντια κύλιση για όλες τις στήλες.</p><div className="transactions-approved-table-wrap" role="region" aria-label="Πίνακας συναλλαγών" tabIndex={0}><table className="transactions-approved-table"><caption className="sr-only">Συναλλαγές επιλεγμένης περιόδου</caption><thead><tr><th scope="col"><span className="sr-only">Επιλογή συναλλαγής</span></th><th scope="col">Κατηγορία</th><th scope="col">Περιγραφή</th><th scope="col">Λογαριασμός</th><th scope="col" aria-sort={sortDirection==='asc'?'ascending':'descending'}>Ημερομηνία</th><th scope="col" className="amount">Ποσό</th><th scope="col" className="balance" aria-label="Υπολογισμένο υπόλοιπο μετά τη συναλλαγή" title="Επιλεγμένος ή πρώτος λογαριασμός · σταθερή υπολογιστική σειρά εντός ημέρας, όχι επιβεβαιωμένη τραπεζική σειρά">Υπόλ. μετά</th><th scope="col"><span className="sr-only">Ενέργειες</span></th></tr></thead><tbody data-content-entrance="table">{visibleRows.map(r=>{const note=transactionNoteParts(r);const balance=rowBalance(r);const isSelected=detailOpen&&selected!==null&&transactionIdentityKey(selected)===transactionIdentityKey(r);const renderRow=(disclosure:ReactNode)=><tr key={transactionIdentityKey(r)} className={`${isSelected?'is-selected ':''}transaction-row kind-${r.kind}`} style={rowEconomicStyle(r)} data-transaction-kind={r.kind} data-transaction-id={r.id} data-transaction-source={r.source} data-legacy-override={r.overridden?'true':undefined} tabIndex={0} aria-selected={isSelected} onClick={event=>{if(event.target instanceof Element&&event.target.closest('button,input,a,select,textarea,[role="button"]'))return;setSelectedId(transactionIdentityKey(r));setDetailOpen(true)}} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();setSelectedId(transactionIdentityKey(r));setDetailOpen(true)}}}><td><input className="transactions-approved-check" type="radio" name="desktop-transaction-selection" aria-label={`Επιλογή ${note.title}`} checked={isSelected} onChange={()=>{setSelectedId(transactionIdentityKey(r));setDetailOpen(true)}} onClick={event=>event.stopPropagation()}/></td><td><span className="transactions-category-cell" title={metadata(r)}><FinanceIcon settings={data.state.settings} kind={r.kind} category={r.category} subcategory={r.subcategory} note={r.note} size={16}/><span>{displayedCategory(r)}</span></span></td><td><span className="transactions-description-main" title={r.note.trim()||note.title}>{note.title}</span>{note.comment?<span className="transaction-comment sr-only">{note.comment}</span>:null}{r.sharedPurchase?<SharedPurchaseDetails privacyVisible={privacyVisible} data={data} group={r.sharedPurchase} compact/>:disclosure}</td><td><span className="transactions-account-name">{accountText(r.accountIds)}</span></td><td>{shortDate(r.date)}</td><td className={`amount ${amountClass(r)}`}>{amountPrefix(r)}{privacyMoney(r.amount)}</td><td className="balance" data-running-balance data-balance-account={rowBalanceAccount(r)} title={`Υπολογισμένο υπόλοιπο · ${accountDisplayName(data,rowBalanceAccount(r))}`}>{balance===null?<span aria-label="Μη διαθέσιμο υπολογισμένο υπόλοιπο" title="Δεν υπάρχει επαρκής συμφωνία ιστορικών υπολοίπων και κινήσεων.">—</span>:privacyMoney(balance)}</td><td><Tooltip label={`Λεπτομέρειες: ${note.title}`} side="left"><button type="button" className="row-context-button" aria-label={`${isSelected?'Απόκρυψη':'Προβολή'} λεπτομερειών ${note.title}`} aria-expanded={isSelected} onClick={event=>{event.stopPropagation();if(isSelected){setDetailOpen(false);return}setSelectedId(transactionIdentityKey(r));setDetailOpen(true)}}><List size={17}/></button></Tooltip><div hidden aria-hidden="true">{rowActions(r,note.title)}</div></td></tr>;return r.kind==='split'&&!r.sharedPurchase?<TransactionSplitDetails key={transactionIdentityKey(r)} privacyVisible={privacyVisible} parts={r.parts} renderRow={(disclosure,details)=><>{renderRow(disclosure)}{details?<tr className="transaction-split-expanded-row"><td colSpan={8}>{details}</td></tr>:null}</>}/>:renderRow(null)})}</tbody></table></div>
            <table className="transaction-semantic-table" hidden aria-hidden="true"><thead><tr><th scope="col" aria-sort={sortDirection==='asc'?'ascending':'descending'}>Ημερομηνία</th><th scope="col">Περιγραφή</th><th scope="col">Κατηγορία</th><th scope="col">Λογαριασμός</th><th scope="col">Ποσό</th><th scope="col">Ενέργειες</th></tr></thead><tbody>{visibleRows.map(r=>{const note=transactionNoteParts(r);return <tr key={`semantic-${transactionIdentityKey(r)}`} className={`transaction-row kind-${r.kind}`} style={rowEconomicStyle(r)} data-transaction-kind={r.kind} data-transaction-id={r.id} data-transaction-source={r.source} data-legacy-override={r.overridden?'true':undefined}><td>{shortDate(r.date)}</td><td className="transaction-description-cell"><span className="transaction-title-line"><b>{note.title}</b></span>{note.comment?<span className="transaction-comment sr-only">{note.comment}</span>:null}{r.sharedPurchase?<SharedPurchaseDetails privacyVisible={privacyVisible} data={data} group={r.sharedPurchase} compact/>:r.kind==='split'?<TransactionSplitDetails privacyVisible={privacyVisible} parts={r.parts}/>:null}</td><td><span className="transactions-category-cell"><FinanceIcon settings={data.state.settings} kind={r.kind} category={r.category} subcategory={r.subcategory} note={r.note} size={16}/><span>{displayedCategory(r)}</span></span></td><td>{accountText(r.accountIds)}</td><td className={`amount ${amountClass(r)}`}>{amountPrefix(r)}{privacyMoney(r.amount)}</td><td>{rowActions(r,note.title)}</td></tr>})}</tbody></table>
            <footer ref={desktopLoadRef} className="transactions-ledger-footer"><span>Εμφανίζονται {visibleRows.length} από {rows.length} συναλλαγές</span>{hasMore?<Button type="button" variant="secondary" className="transactions-load-more" onClick={appendRows}>Φόρτωση περισσότερων</Button>:null}</footer>
          </article>

          {detailOpen&&selected?<aside className="transactions-detail-panel" aria-label="Λεπτομέρειες συναλλαγής"><header className="transactions-detail-head"><strong>Λεπτομέρειες συναλλαγής</strong><IconButton type="button" aria-label="Κλείσιμο λεπτομερειών" onClick={()=>setDetailOpen(false)}><X size={16}/></IconButton></header><div className="transactions-detail-content"><div className="transactions-detail-hero"><FinanceIcon className="transactions-detail-icon" settings={data.state.settings} kind={selected.kind} category={selected.category} subcategory={selected.subcategory} note={selected.note} size={26}/><div><b>{transactionNoteParts(selected).title}</b><strong className={`transactions-detail-amount ${amountClass(selected)}`}>{amountPrefix(selected)}{privacyMoney(selected.amount)}</strong><small>{shortDate(selected.date)}</small></div></div><div className="transactions-detail-actions">{selected.creditHistory?creditAction(selected):<><Button type="button" variant="secondary" className="edit" onClick={()=>edit(selected)}><Pencil size={18}/> Επεξεργασία</Button>{onOpenGeneric&&canDuplicate(selected)?<Button type="button" variant="secondary" onClick={()=>duplicateRow(selected)}><Copy size={16}/> Αντιγραφή</Button>:null}<Button type="button" variant="danger" className="delete" onClick={()=>askDelete(selected)}><Trash2 size={18}/> Διαγραφή</Button></>}</div><div className="transactions-detail-list"><div className="transactions-detail-row"><span>Λογαριασμός</span><b className="detail-account"><WalletCards size={16}/><span>{accountText(selected.accountIds)}</span></b></div>{selected.counterpartyName?<div className="transactions-detail-row"><span>Αντισυμβαλλόμενος</span><b>{selected.counterpartyName}</b></div>:null}{selected.person?<div className="transactions-detail-row"><span>Πρόσωπο</span><b>{selected.person}</b></div>:null}{selected.creditOwnerName?<div className="transactions-detail-row"><span>Πιστωτικό ιστορικό</span><b>{selected.creditOwnerName}</b></div>:null}<div className="transactions-detail-row"><span>Κατηγορία</span><b>{displayedCategory(selected)}</b></div><div className="transactions-detail-row"><span>Περιγραφή</span><b>{transactionNoteParts(selected).title}</b></div>{transactionNoteParts(selected).comment?<div className="transactions-detail-row transactions-detail-comment-row"><span>Σχόλιο</span><b>{transactionNoteParts(selected).comment}</b></div>:null}<div className="transactions-detail-row"><span>Ημερομηνία</span><b>{shortDate(selected.date)}</b></div><div className="transactions-detail-row"><span title={`Επιλεγμένος ή πρώτος λογαριασμός · ${accountDisplayName(data,rowBalanceAccount(selected))} · υπολογιστική σειρά ημέρας`}>Υπολογισμένο υπόλοιπο μετά τη συναλλαγή</span><b data-running-balance data-balance-account={rowBalanceAccount(selected)}>{rowBalance(selected)===null?'Μη διαθέσιμο':privacyMoney(rowBalance(selected) as number)}</b></div>{selected.funding?.length?<div className="transactions-detail-row"><span>Πηγές πληρωμής</span><div>{selected.funding.map((f,idx)=><div key={idx}>{f.kind==='credit'?(data.state.cards??[]).find(c=>c.id===f.sourceId)?.nickname||'Πιστωτική':accountDisplayName(data,f.sourceId)}: <b>{privacyMoney(f.amount)}</b></div>)}</div></div>:null}{selected.loanAllocation?<>{([['Κεφάλαιο',selected.loanAllocation.principal],['Τόκοι',selected.loanAllocation.interest],['Έξοδα',selected.loanAllocation.fee]] as const).map(([label,amount])=><div className="transactions-detail-row" key={label}><span>{label}</span><b>{privacyMoney(amount)}</b></div>)}</>:null}{selected.sharedPurchase?<SharedPurchaseDetails privacyVisible={privacyVisible} key={transactionIdentityKey(selected)} data={data} group={selected.sharedPurchase} initiallyOpen/>:selected.kind==='split'?<div className="transactions-detail-row"><span>Ανάλυση</span><TransactionSplitDetails privacyVisible={privacyVisible} parts={selected.parts}/></div>:null}</div></div></aside>:null}
        </div>

        <div className="mobile-transaction-list" data-content-entrance="list" role="list" aria-label="Κινήσεις επιλεγμένης περιόδου">{visibleRows.map(r=>{const note=transactionNoteParts(r);return <article key={transactionIdentityKey(r)} role="listitem" tabIndex={-1} className={`mobile-transaction-row kind-${r.kind}`} style={rowEconomicStyle(r)} data-mobile-transaction-kind={r.kind} data-transaction-id={r.id} data-transaction-source={r.source} data-legacy-override={r.overridden?'true':undefined}><div className="mobile-transaction-main"><div className="mobile-transaction-identity"><FinanceIcon settings={data.state.settings} kind={r.kind} category={r.category} subcategory={r.subcategory} note={r.note} size={17}/><div><b>{note.title}</b><small>{displayedCategory(r)}</small></div></div><strong className={amountClass(r)}>{amountPrefix(r)}{privacyMoney(r.amount)}</strong></div>{note.comment?<div className="mobile-transaction-comment" title={note.comment}><MessageSquareText size={13} aria-hidden="true"/><span>{note.comment}</span></div>:null}{r.sharedPurchase?<SharedPurchaseDetails privacyVisible={privacyVisible} data={data} group={r.sharedPurchase}/>:r.kind==='split'?<TransactionSplitDetails privacyVisible={privacyVisible} parts={r.parts}/>:null}<div className="mobile-transaction-meta"><span>{shortDate(r.date)}</span><em className={`flow-pill ${r.kind}`}>{eventKindLabel(r.kind)}</em><span className="mobile-account-path">{accountText(r.accountIds)}</span></div><small data-running-balance data-balance-account={rowBalanceAccount(r)}>Υπολογισμένο υπόλοιπο · {accountDisplayName(data,rowBalanceAccount(r))}: {rowBalance(r)===null?'Μη διαθέσιμο':privacyMoney(rowBalance(r) as number)}</small>{rowActions(r,note.title,true)}{r.source==='legacy'?<small className="mobile-history-label">{r.overridden?'Ιστορικό · διορθωμένο':'Ιστορικό εισαγωγής'}</small>:null}</article>})}</div><div ref={mobileLoadRef} className="mobile-transaction-progress"><span>Εμφανίζονται {visibleRows.length} από {rows.length} συναλλαγές</span>{hasMore?<Button type="button" variant="secondary" onClick={appendRows}>Φόρτωση περισσότερων</Button>:null}</div>
      </>}
    </section>

    {deletedLegacyRows.length&&onFinanceDurably?<details className="panel surface-flat" style={{padding:'10px 14px',borderRadius:12}}><summary style={{cursor:'pointer',fontWeight:650,fontSize:'.9rem'}}>Διαγραμμένες ιστορικές κινήσεις · {deletedLegacyRows.length}</summary><div style={{display:'grid',gap:8,marginTop:10}}>{deletedLegacyRows.map(tx=><div key={tx.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,fontSize:'.85rem'}}><span>{shortDate(tx.date)} · {cleanNote(tx.note)} · <b>{privacyMoney(tx.amount)}</b></span><Button type="button" variant="secondary" onClick={()=>{restoration.resetError();setRestoreTarget(reviewLegacyTransaction(data,tx.id))}} disabled={restoreBusy}><RotateCcw size={14}/> Επαναφορά</Button></div>)}</div></details>:null}

    <ConfirmDialog open={Boolean(restoreTarget)} title="Επαναφορά ιστορικής κίνησης;" description="Η κίνηση θα συμμετέχει ξανά στους υπολογισμούς με τις υπάρχουσες διορθώσεις της." confirmLabel="Επαναφορά" busy={restoreBusy} error={restoreError} confirmDisabled={restoration.unverified} onConfirm={()=>void confirmRestore()} onCancel={()=>{if(!restoreBusy){setRestoreTarget(null);restoration.resetError()}}}/>
    {editingLegacy&&editingLegacyReview?<LegacyTransactionEditor key={editingLegacy.id} data={data} transaction={editingLegacy} mutation={legacyEditMutation} overridden={editingLegacyReview.overridden} onSave={saveLegacy} onRestoreOriginal={onFinanceDurably?async id=>{const {restoreLegacyOriginal}=await import('../lib/legacyTransactions');await onFinanceDurably(c=>restoreLegacyOriginal(c,id,editingLegacyReview))}:undefined} onClose={()=>setEditingLegacy(null)}/>:null}
    <ConfirmDialog open={Boolean(deleteTarget)} title="Διαγραφή κίνησης;" description={deleteTarget?.source==='legacy'?'Η αρχική εισαγόμενη εγγραφή θα παραμείνει ανέπαφη. Η κίνηση θα εξαιρεθεί από υπολογισμούς και λίστες μέσω tombstone.':'Η κίνηση θα αφαιρεθεί από τα οικονομικά δεδομένα. Μπορείς να χρησιμοποιήσεις Αναίρεση αμέσως μετά.'+(deleteTarget?.review.impact??'')} error={deleteError} busy={deleteBusy} confirmDisabled={deletion.unverified} confirmLabel="Διαγραφή" tone="destructive" onConfirm={()=>void confirmDelete()} onCancel={()=>{if(!deleteBusy){setDeleteTarget(null);deletion.resetError()}}}/>
  </div>;
}