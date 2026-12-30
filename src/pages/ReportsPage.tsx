import { economicColor } from '../lib/financeIcons';
import { ExpenseAnalysisPanel } from '../components/ExpenseAnalysisPanel';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarClock, CircleCheck, CreditCard, Eye, EyeOff, Landmark, ListChecks, PiggyBank, TriangleAlert, WalletCards } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AnimatedAmount } from '../components/AnimatedAmount';
import { BudgetRuleSettings } from '../components/BudgetRuleSettings';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { MoneyVisibilityToggle } from '../components/MoneyVisibilityToggle';
import { Surface } from '../components/Surface';
import { FinanceIcon } from '../components/FinanceIcon';
import { FinancialPositionSummary } from '../components/FinancialPositionSummary';
import { budgetProgress } from '../lib/budgets';
import { categoryKey } from '../lib/categories';
import { accountBalances, allAccounts, effectiveLegacySemantics, effectiveLegacyTransactions, flowImpactEvent, flowImpactLegacy } from '../lib/domain';
import { monthOnlyToUtcDate } from '../lib/dateOnly';
import { cleanNote, money, shortDate } from '../lib/format';
import { categoryMomentum, monthEnd, operationalReportSnapshot, primaryAccountSeries, reportExpenseCounterparties, reportFlowSeries, reportInsightModel, reportLoanBurden } from '../lib/reports';
import { recurringUpcoming } from '../lib/recurring';
import { reportingPeriodEndDate } from '../lib/reportingPeriod';
import { SAVING_SOURCE_LABELS } from '../lib/savings';
import { accountDisplayName, eventKindLabel, transactionNoteParts } from '../lib/ui';
import { sharedPurchaseViews } from '../lib/sharedPurchases';
import type { ExpenseAnalysisEdit, FinanceData, MonthlyBudget } from '../types';
import '../styles/reports-dashboard.css';
import './ReportsPage.css';

const change=(current:number,previous:number|null)=>previous===null?null:previous===0?(current===0?0:null):((current-previous)/Math.abs(previous))*100;
const changeLabel=(value:number|null)=>value===null?'Νέα βάση':`${value>=0?'+':''}${Math.round(value)}%`;
const percent=(value:number|null,digits=0)=>value===null?'—':`${(value*100).toLocaleString('el-GR',{minimumFractionDigits:digits,maximumFractionDigits:digits})}%`;
const directionText=(value:number)=>value>=0?'πάνω':'κάτω';
const comparisonTone=(label:string,value:number|null)=>value===null?'neutral':((label==='Έξοδα'&&value>0)||(label!=='Έξοδα'&&value<0))?'negative':'positive';
const CATEGORY_COLORS=['#2f6fed','#ff5068','#7a5af8','#ffb648','#27bfa5','#f59e0b','#8b95ad'];
const ACCOUNT_COLORS=['#2f6fed','#14a77f','#7a5af8','#f59e0b','#8b95ad'];

type ActivityRow={kind:string;id:string;date:string;title:string;category:string;subcategory?:string;amount:number;income:number;destination?:'credit';cardId?:string};

export function ReportsPage({data,month,asOf,privacyVisible,onPrivacyVisibleChange,onUpsertBudget,onDeleteBudget,onCopyPreviousBudgets,onOpenRules,onOpenCreditCard,onExpenseAnalysisEdit}:{data:FinanceData;month:string;asOf:string;privacyVisible:boolean;onPrivacyVisibleChange:(visible:boolean)=>void;onUpsertBudget:(budget:MonthlyBudget,expected:MonthlyBudget|null)=>Promise<void>;onDeleteBudget:(expected:MonthlyBudget)=>Promise<void>;onCopyPreviousBudgets?:(fromMonth:string,toMonth:string)=>Promise<void>;onOpenRules?:()=>void;onOpenCreditCard?:(cardId?:string)=>void;onExpenseAnalysisEdit:(edit:ExpenseAnalysisEdit)=>Promise<void>}){
 const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
 const privacyPercent=(value:number|null,digits=0)=>privacyVisible?percent(value,digits):'•••%';
 useEffect(()=>{
   const url=new URL(location.href);
   if(url.searchParams.get('reportSection')!=='budgets')return;
   const section=document.getElementById('report-budgets') as HTMLDetailsElement|null;
   if(section){section.open=true;section.scrollIntoView({block:'start',behavior:'auto'});section.querySelector<HTMLElement>('summary')?.focus({preventScroll:true});}
   url.searchParams.delete('reportSection');
   history.replaceState(history.state,'',url.toString());
 },[]);
 // Keep full-ledger report aggregates stable during local editor, disclosure,
 // privacy and layout updates; large datasets must not be rescanned per render.
 // Keys include the immutable revisioned FinanceData object and as-of filters.
 const snapshot=useMemo(()=>operationalReportSnapshot(data,month,asOf),[data,month,asOf]);
 const insights=useMemo(()=>reportInsightModel(data,month,asOf),[data,month,asOf]);
 const series=useMemo(()=>reportFlowSeries(data,month,6,asOf),[data,month,asOf]);
 const cumulativeSeries=useMemo(()=>{let running=0;return series.map(row=>({...row,cumulative:(running+=row.income-row.expense)}))},[series]);
 const momentum=useMemo(()=>categoryMomentum(data,month,100,asOf),[data,month,asOf]);
 const counterparties=useMemo(()=>reportExpenseCounterparties(data,month,5,asOf),[data,month,asOf]);
 const loanBurden=useMemo(()=>reportLoanBurden(data,reportingPeriodEndDate(month,asOf)),[data,month,asOf]);
 // The chart is not mounted until the owner explicitly reveals private balances.
 // Avoid six full-ledger snapshots for values that are not visible.
 const accounts=useMemo(()=>allAccounts(data).filter(account=>account.kind!=='credit'),[data]);
 const accountIds=useMemo(()=>accounts.slice(0,4).map(account=>account.id),[accounts]);
 const accountSeries=useMemo(
   ()=>privacyVisible&&accountIds.length?primaryAccountSeries(data,month,accountIds,6,asOf):[],
   [data,month,asOf,privacyVisible,accountIds],
 );
 // Budget aggregates must be computed once for the overview and management editor.
 // Child busy/error/retry state must not rescan 1,500+ finance events.
 const budgetRows=useMemo(()=>budgetProgress(data,month,asOf),[data,month,asOf]);
 const exceededBudgets=budgetRows.filter(row=>row.status==='exceeded').length;
 const nearBudgets=budgetRows.filter(row=>row.status==='near').length;
 const overallBudget=budgetRows.find(row=>row.scope==='overall')??null;
 // Prevent parent category and its subcategory child being added twice.
 const parentCategoryRows=budgetRows.filter(row=>row.scope==='category');
 const budgetSummaryRows=overallBudget?[overallBudget]:[
   ...parentCategoryRows,
   ...budgetRows.filter(row=>row.scope==='subcategory'&&!parentCategoryRows.some(parent=>categoryKey(parent.category??'')===categoryKey(row.category??'')))
 ];
 const budgetLimit=budgetSummaryRows.reduce((sum,row)=>sum+row.limit,0);
 const budgetUsed=budgetSummaryRows.reduce((sum,row)=>sum+row.used,0);
 const budgetRemaining=budgetLimit-budgetUsed;
 const budgetRatio=budgetLimit>0?budgetUsed/budgetLimit:0;
 const budgetDataMonth=asOf.slice(0,7);
 const budgetKnownDue=budgetSummaryRows.reduce((sum,row)=>sum+row.projectedDue,0);
 const budgetProjection=budgetSummaryRows.length?budgetUsed+budgetKnownDue:null;
 const budgetProjectionDetail=month<budgetDataMonth?'Καταγεγραμμένο κλείσιμο περιόδου':
   budgetKnownDue>0?`Πραγματική χρήση + ${privacyMoney(budgetKnownDue)} γνωστές εκκρεμείς υποχρεώσεις (δεν έχουν πληρωθεί)`:
   'Δεν υπολογίζονται άγνωστες αγορές ή εκτιμήσεις ως πραγματικές κινήσεις';
 const budgetAttentionPool=budgetRows;
 const budgetAttentionRows=budgetAttentionPool.slice().sort((a,b)=>({exceeded:2,near:1,ok:0}[b.status]-{exceeded:2,near:1,ok:0}[a.status])||b.ratio-a.ratio).slice(0,3);
 const budgetStatusText=!budgetRows.length?'Δεν υπάρχουν ενεργά όρια':exceededBudgets?`${exceededBudgets} ${exceededBudgets===1?'όριο είναι':'όρια είναι'} σε υπέρβαση`:nearBudgets?`${nearBudgets} ${nearBudgets===1?'όριο πλησιάζει':'όρια πλησιάζουν'} το σημείο προειδοποίησης`:'Όλα τα ενεργά όρια είναι εντός στόχου';
 const netFlow=snapshot.flow.income-snapshot.flow.expense;
 const previousNetFlow=snapshot.previous?snapshot.previous.income-snapshot.previous.expense:null;
 const creditPercent=privacyVisible&&snapshot.creditLimit>0?snapshot.creditUsage:null;
 const savingsTarget=data.state.settings.savingsTargetRate??.2;
 const savingsTargetProgress=insights.savingsRate!==null&&savingsTarget>0?insights.savingsRate/savingsTarget:null;
 const monthDate=monthOnlyToUtcDate(month)!;
 const monthLabel=new Intl.DateTimeFormat('el-GR',{month:'long',year:'numeric',timeZone:'UTC'}).format(monthDate);
 const categoryTop=momentum.slice(0,6);
 const categoryRest=momentum.slice(6).reduce((sum,row)=>sum+row.value,0);
 const categoryDonut=categoryRest>.005?[...categoryTop,{name:'Λοιπά',value:categoryRest,previous:0,change:null}]:categoryTop;
 const categoryTotal=momentum.reduce((sum,row)=>sum+row.value,0);
 let donutCursor=0;
 const categoryDonutBackground=`conic-gradient(${categoryDonut.map((row,index)=>{const start=donutCursor;donutCursor+=categoryTotal>0?row.value/categoryTotal*100:0;return `${CATEGORY_COLORS[index%CATEGORY_COLORS.length]} ${start}% ${donutCursor}%`}).join(',')})`;
 const comparisonRows=[
   {label:'Έσοδα',current:snapshot.flow.income,previous:snapshot.previous?.income??null,value:change(snapshot.flow.income,snapshot.previous?.income??null),kind:'money' as const},
   {label:'Έξοδα',current:snapshot.flow.expense,previous:snapshot.previous?.expense??null,value:change(snapshot.flow.expense,snapshot.previous?.expense??null),kind:'money' as const},
   {label:'Καθαρή ροή',current:netFlow,previous:previousNetFlow,value:change(netFlow,previousNetFlow),kind:'money' as const},
   {label:'Ρυθμός αποταμίευσης',current:insights.savingsRate,previous:insights.previousSavingsRate,value:insights.savingsRate!==null&&insights.previousSavingsRate!==null?insights.savingsRate-insights.previousSavingsRate:null,kind:'rate' as const},
 ];
 const callouts=useMemo(()=>{
   const rows:Array<{title:string;detail:string;tone:'positive'|'negative'|'neutral'}>=[];
   if(insights.sufficientExpenseHistory&&insights.expenseVsTrailingAverage!==null){const delta=Math.abs(insights.expenseVsTrailingAverage);rows.push({title:`Έξοδα ${Math.round(delta*100)}% ${directionText(insights.expenseVsTrailingAverage)} από τον πρόσφατο μέσο όρο`,detail:`Μέσος όρος ${insights.trailingMonthCount} προηγούμενων μηνών: ${money.format(insights.trailingExpenseAverage)}.`,tone:insights.expenseVsTrailingAverage>0?'negative':'positive'})}
   else rows.push({title:'Δεν υπάρχει ακόμη αρκετό ιστορικό εξόδων',detail:'Χρειάζονται προηγούμενοι μήνες με έξοδα για αξιόπιστη σύγκριση με πρόσφατο μέσο όρο.',tone:'neutral'});
   if(insights.topCategory?.share!==null&&insights.topCategory)rows.push({title:`Μεγαλύτερη κατηγορία: ${insights.topCategory.name}`,detail:`${money.format(insights.topCategory.value)} · ${Math.round(insights.topCategory.share*100)}% των εξόδων αυτής της περιόδου.`,tone:'neutral'});
   if(insights.savingsRate!==null){const previous=insights.previousSavingsRate;rows.push({title:`Ρυθμός αποταμίευσης ${percent(insights.savingsRate)}`,detail:previous===null?'Δεν υπάρχει συγκρίσιμος προηγούμενος μήνας με έσοδα.':`Προηγούμενος μήνας: ${percent(previous)}.`,tone:previous!==null&&insights.savingsRate<previous?'negative':'positive'})}
   return rows.slice(0,3);
 },[insights]);
 const comparisonValue=(value:number|null,kind:'money'|'rate')=>!privacyVisible?'••••••':value===null?'—':kind==='money'?privacyMoney(value):percent(value,1);

 const activityRows=useMemo<ActivityRow[]>(()=>{
   const rows:ActivityRow[]=[];
   for(const tx of effectiveLegacyTransactions(data)){
     if(!tx.date.startsWith(`${month}-`)||(month===asOf.slice(0,7)&&tx.date>asOf))continue;
     const impact=flowImpactLegacy(data,tx);
     const semantic=effectiveLegacySemantics(data,tx);
     // Refund is already represented by negative expense. Never add twice.
     const amount=impact.income-impact.expense-impact.saving;
     if(Math.abs(amount)<=.005&&impact.income<=.005)continue;
     rows.push({kind:semantic.kind,id:`legacy:${tx.id}`,date:tx.date,title:transactionNoteParts({...semantic,note:cleanNote(tx.note)}).title,category:semantic.category,subcategory:semantic.subcategory,amount,income:impact.income});
   }
   const groups=sharedPurchaseViews(data);
   for(const event of data.state.events??[]){
     if(!event.date.startsWith(`${month}-`)||(month===asOf.slice(0,7)&&event.date>asOf))continue;
     if(event.sharedPurchaseGroupId&&event.id!==event.sharedPurchaseGroupId&&groups.has(event.sharedPurchaseGroupId))continue;
     const group=groups.get(event.id);
     const impact=flowImpactEvent(group?.own??event);
     const amount=impact.income-impact.expense-impact.saving;
     if(Math.abs(amount)<=.005&&impact.income<=.005)continue;
     rows.push({kind:group?.own?.kind??event.kind,id:`event:${event.id}`,date:event.date,title:transactionNoteParts({...event,note:cleanNote(event.note),kind:group?(event.kind==='transfer'?'shared_settlement':'shared_advance'):event.kind}).title,category:group?.own?.kind==='split'?'Επιμέρους κατηγορίες':group?.own?.category||event.category||eventKindLabel(event.kind),subcategory:group?.own?.subcategory??event.subcategory,amount,income:impact.income,...(event.kind==='card_purchase'?{destination:'credit' as const,cardId:event.cardId}:{})});
   }
   return rows.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 },[data,month,asOf]);
 const recentTransactions=activityRows.slice(0,5);
 const openActivityTransaction=(row:ActivityRow)=>{
    if(row.destination==='credit'){
      if(onOpenCreditCard)onOpenCreditCard(row.cardId);
      else location.hash='#/credit';
      return;
    }
    const source=row.id.startsWith('legacy:')?'legacy':'event';
    const id=row.id.slice(source.length+1);
    if(!id)return;
    const url=new URL(location.href);
    url.searchParams.set('commandTx',id);
    url.searchParams.set('commandSource',source);
    url.searchParams.set('commandMonth',month);
    url.hash='#/transactions';
    history.pushState(history.state,'',url.toString());
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const topIncomeRows=activityRows.filter(row=>row.income>0).map(row=>({...row,amount:row.income})).sort((a,b)=>b.amount-a.amount||b.date.localeCompare(a.date)).slice(0,5);
 const periodEndDate=reportingPeriodEndDate(month,asOf);
 const periodBalances=useMemo(()=>accountBalances(data,periodEndDate),[data,periodEndDate]);
 const accountDistribution=useMemo(()=>accounts.map(account=>({id:account.id,name:accountDisplayName(data,account.id),balance:periodBalances[account.id]||0})).filter(row=>row.balance>.005).sort((a,b)=>b.balance-a.balance).slice(0,5),[accounts,data,periodBalances]);
 const accountDistributionTotal=accountDistribution.reduce((sum,row)=>sum+row.balance,0);
 const upcomingObligations=useMemo(()=>{
   const referenceDate=month===asOf.slice(0,7)?asOf:`${month}-01`;
   const recurring=recurringUpcoming(data,referenceDate).filter(row=>row.nextDate&&row.nextDate<=monthEnd(month)).map(row=>({id:`recurring:${row.item.id}`,name:row.item.name,category:row.item.category,amount:row.item.amount,date:row.nextDate!,kind:'recurring' as const}));
   const loans=loanBurden.rows.map(row=>({id:`loan:${row.id}`,name:row.name,category:'Δάνειο',amount:row.amount,date:null,kind:'loan' as const}));
   return [...recurring,...loans].slice(0,5);
 },[data,loanBurden.rows,month,asOf]);

 const [mobileSupportExpanded,setMobileSupportExpanded]=useState(false);

 return <div className="page-stack reports-dashboard reports-composite reports-dense">
  <PageHeader id="report-overview" className="report-heading" eyebrow="ΑΝΑΦΟΡΕΣ" title="Αναφορές" description={<p>Οικονομική εικόνα για <span className="report-selected-period" aria-label={`Επιλεγμένη περίοδος ${monthLabel}`}>{monthLabel}</span>, με τάσεις και προϋπολογισμούς από τα καταγεγραμμένα δεδομένα της περιόδου.</p>} actions={<MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}/>}/>

  <nav className="report-section-nav" aria-label="Ενότητες αναφορών" onClick={event=>{
    const link=(event.target as HTMLElement).closest<HTMLAnchorElement>('a[data-report-section]');
    if(!link)return;
    event.preventDefault();
    const sectionId=link.dataset.reportSection;
    if(!sectionId)return;
    if(sectionId==='report-comparisons')setMobileSupportExpanded(true);
    requestAnimationFrame(()=>{
      const target=document.getElementById(sectionId);
      if(!target)return;
      target.scrollIntoView({block:'start',behavior:'auto'});
      const navBottom=document.querySelector('.report-section-nav')?.getBoundingClientRect().bottom??0;
      const delta=navBottom+8-target.getBoundingClientRect().top;
      if(delta>0)window.scrollBy({top:-delta,behavior:'instant'});
      target.setAttribute('tabindex','-1');
      target.focus({preventScroll:true});
    });
  }}>{([
    ['report-overview','Επισκόπηση'],['report-budget-overview','Προϋπολογισμοί'],
    ['report-flow','Ροή'],['report-obligations','Υποχρεώσεις'],
    ['report-expenses','Έξοδα'],['report-comparisons','Συγκρίσεις'],
    ['report-accounts','Λογαριασμοί'],
  ] as const).map(([id,label])=><a key={id} href="#/reports" data-report-section={id}>{label}</a>)}</nav>

  <section className="report-executive report-kpi-strip report-financial-picture" aria-label="Κύρια οικονομική εικόνα περιόδου">
   <Surface as="article" variant="flat" className={`report-headline-card report-executive-main ${netFlow>=0?'positive':'negative'}`}><span>Καθαρή ροή</span><b><AnimatedAmount hidden={!privacyVisible} value={netFlow}/></b><small>{privacyVisible?snapshot.previous?changeLabel(change(netFlow,previousNetFlow)):'— χωρίς προηγούμενη περίοδο':'••••••'}{snapshot.previous?' από τον προηγούμενο μήνα':''} · Έσοδα μείον έξοδα</small></Surface>
   <Surface as="article" variant="flat" className="report-headline-card report-executive-rate positive"><span>Αποταμίευση</span><strong>{privacyPercent(insights.savingsRate,1)}</strong><small>Στόχος {percent(savingsTarget,0)} · {!privacyVisible?'•••%':savingsTargetProgress===null?'χωρίς συγκρίσιμη βάση':`${Math.round(savingsTargetProgress*100)}% προόδου`}</small></Surface>
   <div className="report-executive-comparisons" aria-label="Υποστηρικτικοί δείκτες περιόδου">
    <Surface as="article" variant="flat" className="report-headline-card report-delta positive"><span>Συνολικά έσοδα</span><b><AnimatedAmount hidden={!privacyVisible} value={snapshot.flow.income}/></b><small>{privacyVisible?snapshot.previous?changeLabel(change(snapshot.flow.income,snapshot.previous.income)):'— χωρίς προηγούμενη περίοδο':'••••••'}{snapshot.previous?' από προηγ. μήνα':''}</small></Surface>
    <Surface as="article" variant="flat" className="report-headline-card report-delta negative"><span>Συνολικά έξοδα</span><b><AnimatedAmount hidden={!privacyVisible} value={snapshot.flow.expense}/></b><small>{privacyVisible?snapshot.previous?changeLabel(change(snapshot.flow.expense,snapshot.previous.expense)):'— χωρίς προηγούμενη περίοδο':'••••••'}{snapshot.previous?' από προηγ. μήνα':''}</small></Surface>
    <Surface as="article" variant="flat" className="report-headline-card report-delta neutral"><span>Συνολικό budget</span><b>{budgetLimit>0?privacyMoney(budgetLimit):'—'}</b><small>{budgetLimit>0?`${privacyPercent(budgetRatio)} χρησιμοποιημένο`:'Δεν έχει οριστεί ενεργό όριο'}</small></Surface>
   </div>
  </section>

  <FinancialPositionSummary data={data} asOf={periodEndDate} privacyVisible={privacyVisible}/>

  <ExpenseAnalysisPanel data={data} month={month} asOf={asOf} privacyVisible={privacyVisible} onEdit={onExpenseAnalysisEdit}/>
  <section className={`panel surface-raised report-budget-overview ${budgetRows.length?'':'is-empty'}`} id="report-budget-overview" data-budget-overview aria-labelledby="report-budget-overview-title">
   <div className="panel-head"><div><span id="report-budget-overview-title">Προϋπολογισμοί · εικόνα περιόδου</span><small>Χρήση, σημεία προσοχής και πρόβλεψη τέλους μήνα εμφανίζονται πριν από τη διαχείριση.</small></div><ListChecks aria-hidden="true"/></div>
   {budgetRows.length?<>
    <div className="report-budget-summary-grid" data-content-entrance="grid" aria-label="Σύνοψη προϋπολογισμών">
     <article><span>Συνολικό όριο</span><b>{privacyMoney(budgetLimit)}</b><small>{overallBudget?'Κύρια βάση περιόδου':`${budgetSummaryRows.length} μη επικαλυπτόμενα όρια`}</small></article>
     <article><span>Χρήση ορίων</span><b>{privacyMoney(budgetUsed)}</b><small>{budgetLimit>0?`${privacyPercent(budgetRatio)} της διαθέσιμης βάσης`:'Χωρίς διαθέσιμη βάση'}</small></article>
     <article className={budgetRemaining<0?'negative':budgetRatio>=.8?'warning':'positive'}><span>{budgetRemaining<0?'Υπέρβαση':'Διαθέσιμο'}</span><b>{privacyMoney(Math.abs(budgetRemaining))}</b><small>{budgetRemaining<0?'Πάνω από τα ενεργά όρια':'Μέχρι τα ενεργά όρια'}</small></article>
     <article className={budgetProjection!==null&&budgetProjection>budgetLimit?'negative':'positive'}><span>{month<budgetDataMonth?'Τελική χρήση':'Πρόβλεψη τέλους μήνα'}</span><b>{budgetProjection===null?'—':privacyMoney(budgetProjection)}</b><small>{budgetProjectionDetail}</small></article>
    </div>
    <div className="report-budget-health-grid">
     <article className="report-budget-health-card"><div className="report-budget-health-copy"><span>Συνολική χρήση</span><b>{privacyPercent(budgetRatio)}</b><small>{budgetStatusText}</small></div><div className="report-budget-meter" {...(privacyVisible?{role:"progressbar","aria-label":"Συνολική χρήση ενεργών προϋπολογισμών","aria-valuemin":0,"aria-valuemax":100,"aria-valuenow":Math.min(100,Math.round(budgetRatio*100))}:{})}>{privacyVisible?<i style={{width:`${Math.min(100,budgetRatio*100)}%`}}/>:null}</div><p>{privacyMoney(budgetUsed)} από {privacyMoney(budgetLimit)} · {budgetRemaining>=0?`${privacyMoney(budgetRemaining)} διαθέσιμα`:`${privacyMoney(Math.abs(budgetRemaining))} υπέρβαση`}</p></article>
     <div className="report-budget-attention" aria-label="Προϋπολογισμοί που χρειάζονται προσοχή"><div className="report-budget-attention-head"><span>Τι χρειάζεται προσοχή</span><small>Υψηλότερη χρήση πρώτα.</small></div>{budgetAttentionRows.map(row=><article key={row.id} className={`report-budget-attention-row ${row.status}`}><div><b>{row.scope==='overall'?'Συνολικό όριο':row.category}</b><small>{privacyMoney(row.used)} / {privacyMoney(row.limit)}</small></div><strong>{privacyPercent(row.ratio)}</strong><div className="report-budget-meter">{privacyVisible?<i style={{width:`${Math.min(100,row.ratio*100)}%`}}/>:null}</div></article>)}</div>
    </div>
   </>:<div className="empty-state report-budget-empty"><b>Δεν υπάρχουν ενεργοί προϋπολογισμοί.</b><span>Πρόσθεσε συνολικό ή ανά κατηγορία όριο μόνο αν θέλεις να παρακολουθείς budget για αυτή την περίοδο.</span></div>}
   <details id="report-budgets" data-budget-management className="report-budget-management"><summary>{budgetRows.length?'Διαχείριση προϋπολογισμών':'Ορισμός προϋπολογισμού'}</summary><BudgetRuleSettings privacyVisible={privacyVisible} data={data} asOf={asOf} budgetMonth={month} budgetRows={budgetRows} onUpsertBudget={onUpsertBudget} onDeleteBudget={onDeleteBudget} onCopyPreviousBudgets={onCopyPreviousBudgets}/></details>
   {onOpenRules?<Button type="button" variant="secondary" className="report-rules-link" onClick={onOpenRules}>Διαχείριση κανόνων αυτόματης ταξινόμησης στις Ρυθμίσεις</Button>:null}
  </section>


  <section className="report-analytics-grid" id="report-flow" aria-label="Βασικά γραφήματα">
   <article className="panel surface-raised report-category-panel" id="report-expenses"><div className="panel-head"><div><span>Έξοδα ανά κατηγορία</span><small>Κατανομή & μεταβολή εξόδων στην επιλεγμένη περίοδο.</small></div></div>{momentum.length?<div className="report-category-layout"><div className="report-category-chart"><p className="report-donut-total"><span>Σύνολο εξόδων</span> <b>{privacyMoney(categoryTotal)}</b></p><div className="report-css-donut" aria-hidden="true" style={privacyVisible?{background:categoryDonutBackground}:undefined}/></div><div className="category-momentum-list report-category-list" role="list" aria-label="Κατανομή εξόδων ανά κατηγορία">{categoryDonut.map((row,index)=>{const [category,subcategory]=row.name.split(' › ');return <div key={row.name} role="listitem"><span className="semantic-list-title"><i className="report-category-swatch" style={{background:CATEGORY_COLORS[index%CATEGORY_COLORS.length]}}/>{row.name!=='Λοιπά'?<FinanceIcon settings={data.state.settings} kind="expense" category={category} subcategory={subcategory} size={14}/>:null}{row.name}</span><b>{privacyMoney(row.value)} <em>{privacyPercent(categoryTotal>0?row.value/categoryTotal:null,1)}</em></b></div>})}</div></div>:<div className="empty-state">Δεν υπάρχουν έξοδα για την επιλεγμένη περίοδο.</div>}</article>
   <article className="panel surface-raised report-chart-card"><div className="panel-head"><div><span>6μηνη οικονομική ροή</span><small>Έσοδα vs έξοδα των τελευταίων 6 μηνών.</small></div><div className="report-flow-legend" aria-hidden="true"><span><i className="income"/>Έσοδα</span><span><i className="expense"/>Έξοδα</span></div></div><div className="report-chart-frame" aria-hidden="true">{privacyVisible?<ResponsiveContainer width="100%" height={250}><ComposedChart accessibilityLayer={false} data={series} margin={{left:0,right:8,top:8,bottom:0}}><CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'var(--text-secondary)'}}/><YAxis tick={{fontSize:11,fill:'var(--text-secondary)'}}/><Tooltip formatter={(v)=>privacyMoney(Number(v))}/><Bar dataKey="income" name="Έσοδα" fill={economicColor('income')} radius={[5,5,0,0]}/><Bar dataKey="expense" name="Έξοδα" fill={economicColor('expense')} radius={[5,5,0,0]}/></ComposedChart></ResponsiveContainer>:<p className="empty-state">Τα ποσά του γραφήματος είναι κρυφά.</p>}</div><details className="chart-alt"><summary>Ποσά σε κείμενο</summary><ul className="chart-alt-list report-flow-alt">{series.map(row=><li key={row.month}><span>{row.label}</span><b>Έσοδα {privacyMoney(row.income)} · Έξοδα {privacyMoney(row.expense)}</b></li>)}</ul></details></article>
   <article className="panel surface-raised report-chart-card"><div className="panel-head"><div><span>Ταμειακή ροή (σωρευτικά)</span><small>Συσσωρευμένο καθαρό αποτέλεσμα 6 μηνών.</small></div></div><div className="report-chart-frame" aria-hidden="true">{privacyVisible?<ResponsiveContainer width="100%" height={250}><ComposedChart accessibilityLayer={false} data={cumulativeSeries} margin={{left:0,right:8,top:8,bottom:0}}><CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'var(--text-secondary)'}}/><YAxis tick={{fontSize:11,fill:'var(--text-secondary)'}}/><Tooltip formatter={(v)=>privacyMoney(Number(v))}/><Line type="monotone" dataKey="cumulative" name="Σωρευτική ροή" stroke="#20b892" strokeWidth={3} dot={{r:3}}/></ComposedChart></ResponsiveContainer>:<p className="empty-state">Τα ποσά του γραφήματος είναι κρυφά.</p>}</div><details className="chart-alt"><summary>Σωρευτικά ποσά σε κείμενο</summary><ul className="chart-alt-list report-flow-alt">{cumulativeSeries.map(row=><li key={row.month}><span>{row.label}</span><b>{privacyMoney(row.cumulative)}</b></li>)}</ul></details></article>
  </section>

  <Button type="button" variant="secondary" className="report-mobile-disclosure" aria-expanded={mobileSupportExpanded} onClick={()=>setMobileSupportExpanded(value=>!value)}>{mobileSupportExpanded?'Λιγότερες αναλύσεις':'Περισσότερες αναλύσεις'}</Button>
  <section className={`report-support-grid report-support-grid-four ${mobileSupportExpanded?'':'mobile-collapsed'}`} id="report-support">
   <article className="panel surface-raised report-activity-card"><div className="panel-head"><div><span>Πρόσφατες συναλλαγές</span><small>Οι τελευταίες κινήσεις που επηρεάζουν τη μηνιαία ροή.</small></div></div>{recentTransactions.length?<div className="report-activity-list" data-content-entrance="list">{recentTransactions.map(row=><div key={row.id}><FinanceIcon settings={data.state.settings} kind={row.kind} category={row.category} subcategory={row.subcategory} note={row.title} size={17}/><span><b>{row.title}</b><small>{shortDate(row.date)} · {row.kind==='refund'?eventKindLabel('refund')+' · ':''}{row.category}</small><Button type="button" variant="ghost" aria-label={row.destination==='credit'?`Στην πιστωτική — άνοιγμα αγοράς ${row.title}`:`Άνοιγμα συναλλαγής ${row.title} στην ημερομηνία ${row.date}`} onClick={()=>openActivityTransaction(row)}>{row.destination==='credit'?'Στην πιστωτική':'Άνοιγμα συναλλαγής'}</Button></span><strong style={{color:economicColor(row.kind==='split'&&row.amount>0?'income':row.kind)}}>{row.amount>=0?'+':''}{privacyMoney(row.amount)}</strong></div>)}</div>:<div className="empty-state">Δεν υπάρχουν κινήσεις για την περίοδο.</div>}</article>

   <article className="panel surface-raised report-account-distribution"><div className="panel-head"><div><span>Μεγαλύτερα θετικά υπόλοιπα</span><small>{month===asOf.slice(0,7)?'Θετικά υπόλοιπα έως σήμερα · έως 5 μη πιστωτικοί λογαριασμοί, όχι καθαρή περιουσία.':'Θετικά υπόλοιπα στο τέλος της περιόδου · έως 5 μη πιστωτικοί λογαριασμοί, όχι καθαρή περιουσία.'}</small></div></div>{accountDistribution.length?<div className="report-account-distribution-list" data-content-entrance="list">{accountDistribution.map((row,index)=><div key={row.id}><span><i style={{background:ACCOUNT_COLORS[index%ACCOUNT_COLORS.length]}}/><b>{row.name}</b></span><div className="report-account-bar">{privacyVisible?<i style={{width:`${accountDistributionTotal>0?Math.max(4,row.balance/accountDistributionTotal*100):0}%`,background:ACCOUNT_COLORS[index%ACCOUNT_COLORS.length]}}/>:null}</div><strong>{privacyMoney(row.balance)}</strong></div>)}</div>:<div className="empty-state">Δεν υπάρχουν θετικά υπόλοιπα για κατανομή.</div>}</article>

   <article className="panel surface-raised report-counterparties"><div className="panel-head"><div><span>Μεγαλύτερες δαπάνες / έμποροι</span><small>Top 5 χρεώσεις ανά έμπορο / κατηγορία, πριν από επιστροφές.</small></div></div>{counterparties.length?<div className="report-counterparty-list">{counterparties.map((row,index)=>{const [category,subcategory]=row.category.split(' › ');return <div key={row.key}><span className="report-counterparty-rank">{index+1}</span><FinanceIcon settings={data.state.settings} kind="expense" category={category} subcategory={subcategory} size={18}/><span className="report-entry-copy"><b>{row.title}</b><small>{row.category} · {row.count===1?'1 κίνηση':`${row.count} κινήσεις`}</small></span><strong>{privacyMoney(row.amount)}<small>{privacyPercent(row.share,1)}</small></strong></div>})}</div>:<div className="empty-state">Δεν υπάρχουν καταγεγραμμένες χρεώσεις.</div>}</article>

   <article className="panel surface-raised report-upcoming-card" id="report-obligations"><div className="panel-head"><div><span>{month<asOf.slice(0,7)?'Υποχρεώσεις περιόδου':'Επερχόμενες υποχρεώσεις'}</span><small>{month<asOf.slice(0,7)?'Πάγια & δόσεις της επιλεγμένης ιστορικής περιόδου.':'Πάγια & δόσεις με μελλοντικές ημερομηνίες.'}</small></div><CalendarClock aria-hidden="true"/></div>{upcomingObligations.length?<div className="report-upcoming-list">{upcomingObligations.map(row=><div key={row.id}>{row.kind==='loan'?<Landmark size={17} style={{color:economicColor('loan_payment')}}/>:<FinanceIcon settings={data.state.settings} kind="recurring" category={row.category} note={row.name} size={17}/>}<span><b>{row.name}</b><small>{row.date?shortDate(row.date):'Επόμενη δόση'} · {row.category}</small><a href={row.kind==='loan'?'#/loans':'#/recurring'} aria-label={`Στην οθόνη ${row.kind==='loan'?'Δάνεια':'Πάγια'} — ${row.name}`}>Στην οθόνη {row.kind==='loan'?'Δάνεια':'Πάγια'}</a></span><strong>{privacyMoney(row.amount)}</strong></div>)}</div>:<div className="empty-state">Δεν υπάρχουν επερχόμενες υποχρεώσεις.</div>}<div className="report-operations-grid report-credit-portfolio"><article className={`report-credit-portfolio-card ${creditPercent!==null&&creditPercent>1?'over-limit':''}`}><CreditCard size={16}/><div><span>Χρήση πιστωτικών</span><b>{!privacyVisible?'•••%':creditPercent===null?'Χωρίς όριο':`${Math.round(creditPercent*100)}%`}</b><small>{privacyMoney(snapshot.creditDebt)} οφειλή · {privacyMoney(snapshot.creditAvailable)} διαθέσιμο</small></div></article></div>{snapshot.creditCardRows.length?<details className="credit-report-drilldown"><summary>Ανάλυση πιστωτικών καρτών</summary><div className="credit-report-list">{snapshot.creditCardRows.map(card=><div key={card.id}><span><b>{card.nickname}</b><small>{card.active?'Ενεργή':'Αρχειοθετημένη'}</small></span><span>Οφειλή <b>{privacyMoney(card.debt)}</b></span><span>{card.limit>0?`Χρήση ${privacyPercent(card.usage)} · Όριο ${privacyMoney(card.limit)}`:'Χωρίς ενεργό όριο'}</span></div>)}</div></details>:null}</article>
  </section>

  <section className="report-lower-grid report-lower-grid-dense">
   <article className="panel surface-raised report-income-card"><div className="panel-head"><div><span>Μεγαλύτερα έσοδα</span><small>Πραγματικά έσοδα της περιόδου, χωρίς επιστροφές αγορών.</small></div></div>{topIncomeRows.length?<div className="report-income-list" data-content-entrance="list">{topIncomeRows.map((row,index)=><div key={row.id}><span className="report-counterparty-rank">{index+1}</span><FinanceIcon settings={data.state.settings} kind="income" category={row.category} subcategory={row.subcategory} note={row.title} size={17}/><span className="report-entry-copy"><b>{row.title}</b><small>{shortDate(row.date)} · {row.category}</small></span><strong>+{privacyMoney(row.amount)}</strong></div>)}</div>:<div className="empty-state">Δεν υπάρχουν έσοδα για την περίοδο.</div>}</article>

   <article className="panel surface-raised report-comparison-panel" id="report-comparisons"><div className="panel-head"><div><span>Σύγκριση μηνών</span><small>{snapshot.previous?monthLabel+' έναντι προηγούμενου μήνα.':'Δεν υπάρχει προηγούμενη περίοδος στο υποστηριζόμενο ημερολόγιο.'}</small></div></div><div className="report-comparison-table" role="table"><div className="report-comparison-head" role="row"><span role="columnheader">Δείκτης</span><span role="columnheader">Τρέχων</span><span role="columnheader">Προηγ.</span><span role="columnheader">Μεταβολή</span></div>{comparisonRows.map(row=>{const tone=comparisonTone(row.label==='Καθαρή ροή'?'Έσοδα':row.label,row.value);const delta=row.kind==='rate'?(row.value===null?'—':`${row.value>=0?'+':''}${(row.value*100).toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1})} π.μ.`):snapshot.previous?changeLabel(row.value):'—';return <div className="report-comparison-row" role="row" key={row.label}><b role="cell">{row.label}</b><span role="cell">{comparisonValue(row.current,row.kind)}</span><span role="cell">{comparisonValue(row.previous,row.kind)}</span><span role="cell" className={tone}>{privacyVisible?delta:'••••••'}</span></div>})}</div></article>

   <aside className="panel surface-raised report-insights report-insights-rail" aria-labelledby="report-insights-title"><div className="panel-head"><div><span id="report-insights-title">Τάσεις & ενδείξεις</span><small>Σύντομες αριθμητικές παρατηρήσεις.</small></div></div><div className="report-insight-grid">{!privacyVisible?<p className="empty-state">Οι αριθμητικές ενδείξεις είναι κρυφές.</p>:callouts.map((item,index)=><article key={`${item.title}-${index}`} className={`report-insight ${item.tone}`}>{item.tone==='negative'?<TriangleAlert aria-hidden="true"/>:item.tone==='positive'?<CircleCheck aria-hidden="true"/>:<ListChecks aria-hidden="true"/>}<div><b>{item.title}</b><small>{item.detail}</small></div></article>)}</div></aside>
  </section>

  <section className="report-accounts-grid" id="report-accounts">
   <article className={`panel surface-raised report-account-history ${privacyVisible?'is-revealed':'is-private'}`}><div className="panel-head"><div><span>Εξέλιξη βασικών λογαριασμών</span><small>Έως τέσσερις μη πιστωτικοί λογαριασμοί.</small></div><Button type="button" variant="ghost" className="report-eye" aria-pressed={privacyVisible} onClick={()=>onPrivacyVisibleChange(!privacyVisible)}>{privacyVisible?<EyeOff size={15}/>:<Eye size={15}/>} {privacyVisible?'Απόκρυψη':'Εμφάνιση'}</Button></div>{privacyVisible&&accountIds.length?<><div className="report-account-legend">{accountIds.map((id,index)=><span key={id}><i style={{background:ACCOUNT_COLORS[index%ACCOUNT_COLORS.length]}}/>{accountDisplayName(data,id)}</span>)}</div><div aria-hidden="true"><ResponsiveContainer width="100%" height={230}><ComposedChart accessibilityLayer={false} data={accountSeries}><CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11,fill:'var(--text-secondary)'}}/><YAxis tick={{fontSize:11,fill:'var(--text-secondary)'}}/><Tooltip formatter={(v)=>privacyMoney(Number(v))}/>{accountIds.map((id,index)=><Line key={id} type="monotone" dataKey={id} name={accountDisplayName(data,id)} stroke={ACCOUNT_COLORS[index%ACCOUNT_COLORS.length]} strokeWidth={2.4} dot={{r:2.5}}/>)}</ComposedChart></ResponsiveContainer></div></>:privacyVisible?<div className="empty-state">Δεν υπάρχουν διαθέσιμοι λογαριασμοί.</div>:<div className="private-report-placeholder"><Eye/><span>Τα υπόλοιπα είναι κρυμμένα. Πάτησε «Εμφάνιση».</span></div>}</article>
   <article className="panel surface-raised savings-report-breakdown report-savings-sources"><div className="panel-head"><div><span>Πηγές αποταμίευσης</span><small>Πώς σχηματίστηκε η αποταμίευση.</small></div><PiggyBank aria-hidden="true"/></div>{Object.entries(snapshot.savings.bySource).map(([source,value])=><div key={source}><span>{SAVING_SOURCE_LABELS[source as keyof typeof SAVING_SOURCE_LABELS]}</span><b><AnimatedAmount hidden={!privacyVisible} value={value}/></b></div>)}<div className="savings-total-row"><span><WalletCards size={16} aria-hidden="true"/> Σύνολο</span><b><AnimatedAmount hidden={!privacyVisible} value={snapshot.savings.total}/></b></div></article>
  </section>

  <section className="report-footnote surface-raised" aria-label="Σημείωση αναφορών"><CircleCheck aria-hidden="true"/><div><b>Σημείωση</b><span>Οι αναφορές χρησιμοποιούν τα καταγεγραμμένα οικονομικά δεδομένα του MyFinHub. Μεταφορές, αποπληρωμές πιστωτικών και άλλες ουδέτερες κινήσεις δεν διπλομετρώνται ως έξοδα.</span></div></section>
 </div>
}