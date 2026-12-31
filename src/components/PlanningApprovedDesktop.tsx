import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import { ArrowDown, ArrowLeftRight, ArrowRight, ArrowUp, BarChart3, CalendarClock, Check, ChevronDown, CircleSlash2, Info, Pencil, Table2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BankBrandMark } from './BankBrandMark';
import { cashFlowForecast, LOW_BALANCE_THRESHOLD, type CashFlowForecast, type ForecastPoint } from '../lib/forecast';
import { money, shortDate } from '../lib/format';
import { forecastHorizonLabel, forecastSourceSummary, completedScheduledDescription } from '../lib/forecastPresentation';
import { scheduledLifecycle } from '../lib/scheduled';
import { accountDisplayName } from '../lib/ui';
import type { FinanceData, ScheduledKind, ScheduledTransaction } from '../types';

type ScheduledView='all'|'pending'|'completed'|'skipped'|'cancelled';
type AccountView='chart'|'table';

type Props={
  data:FinanceData;
  asOf:string;
  privacyVisible:boolean;
  pending:ScheduledTransaction[];
  history:ScheduledTransaction[];
  commandScheduledId?:string|null;
  commandScheduledKey?:number;
  onComplete:(item:ScheduledTransaction)=>void;
  onEdit:(item:ScheduledTransaction)=>void;
  onLifecycle:(item:ScheduledTransaction,status:'skipped'|'cancelled')=>void;
};

const viewLabels:Record<ScheduledView,string>={all:'Όλες',pending:'Εκκρεμείς',completed:'Ολοκληρωμένες',skipped:'Παραλειφθείσες',cancelled:'Ακυρωμένες'};
const kindLabel:Record<ScheduledKind,string>={expense:'Πληρωμή',income:'Έσοδο',transfer:'Μεταφορά'};

function lifecycleLabel(item:ScheduledTransaction,asOf:string){
  const lifecycle=scheduledLifecycle(item,asOf);
  if(lifecycle==='upcoming')return 'Εκκρεμεί';
  if(lifecycle==='due')return item.dueDate<asOf?'Ληξιπρόθεσμη':'Οφείλεται σήμερα';
  if(lifecycle==='completed')return 'Ολοκληρώθηκε';
  if(lifecycle==='skipped')return 'Παραλείφθηκε';
  return 'Ακυρώθηκε';
}

function relativeDue(asOf:string,dueDate:string){
  const start=new Date(`${asOf}T12:00:00Z`).getTime();
  const end=new Date(`${dueDate}T12:00:00Z`).getTime();
  const days=Math.round((end-start)/86400000);
  if(days===0)return 'σήμερα';
  if(days<0)return `${Math.abs(days)} ημέρ${Math.abs(days)===1?'α':'ες'} πριν`;
  return `σε ${days} ημέρ${days===1?'α':'ες'}`;
}

function forecastPercent(forecast:CashFlowForecast){
  if(!forecast.currentPortfolio)return 0;
  return ((forecast.projectedPortfolio-forecast.currentPortfolio)/Math.abs(forecast.currentPortfolio))*100;
}

function percentLabel(value:number){
  const normalized=Math.abs(value)<0.05?0:value;
  return `${normalized>0?'+':''}${normalized.toLocaleString('el-GR',{minimumFractionDigits:1,maximumFractionDigits:1})}%`;
}

function accountSummary(forecast:CashFlowForecast,accountId:string){
  return forecast.accounts.find(row=>row.accountId===accountId);
}

function sparklinePoints(points:ForecastPoint[],accountId:string){
  const values=points.map(point=>Number(point.balances[accountId]??0));
  if(!values.length)return '';
  const min=Math.min(...values);const max=Math.max(...values);const denominator=Math.max(values.length-1,1);
  // A constant series has no min/max range: center it rather than suggesting a zero balance.
  if(max===min)return values.map((_,index)=>`${(index/denominator)*100},16`).join(' ');
  const spread=max-min;
  return values.map((value,index)=>`${(index/denominator)*100},${27-((value-min)/spread)*22}`).join(' ');
}

type AccountForecastRow=CashFlowForecast['accounts'][number];
type AccountForecastState='negative'|'low'|'declining'|'growing'|'stable';

function accountForecastState(row:AccountForecastRow):AccountForecastState{
  if(row.firstNegativeDate||row.minimum<0)return 'negative';
  if(row.firstLowDate||row.minimum<LOW_BALANCE_THRESHOLD)return 'low';
  const delta=row.projected-row.current;
  if(delta<-.005)return 'declining';
  if(delta>.005)return 'growing';
  return 'stable';
}

const accountStatePriority:Record<AccountForecastState,number>={negative:0,low:1,declining:2,growing:3,stable:4};
const accountStateLabel:Record<AccountForecastState,string>={negative:'Αρνητική πορεία',low:'Χαμηλό υπόλοιπο',declining:'Πτωτική πορεία',growing:'Ανοδική πορεία',stable:'Σταθερό'};

function placeScheduledMenu(details:HTMLDetailsElement){
  const popup=details.querySelector<HTMLElement>(':scope > div');
  const scroller=details.closest<HTMLElement>('.planning-approved-table-wrap');
  if(!popup||!scroller)return;
  popup.style.top='';
  popup.style.bottom='';
  popup.style.maxHeight='';
  if(!details.open)return;

  const bounds=scroller.getBoundingClientRect();
  const trigger=details.getBoundingClientRect();
  const top=Math.max(0,bounds.top);
  const bottom=Math.min(document.documentElement.clientHeight,bounds.bottom);
  const gap=4;
  const above=trigger.top-top-gap;
  const below=bottom-trigger.bottom-gap;
  const height=popup.getBoundingClientRect().height;
  const opensAbove=height>below&&above>below;
  if(opensAbove){
    popup.style.top='auto';
    popup.style.bottom=`calc(100% + ${gap}px)`;
  }else{
    popup.style.top=`calc(100% + ${gap}px)`;
  }
  const available=opensAbove?above:below;
  if(height>available)popup.style.maxHeight=`${Math.max(0,Math.floor(available))}px`;
}

function KindIcon({kind}:{kind:ScheduledKind}){
  if(kind==='income')return <ArrowUp size={15}/>;
  if(kind==='transfer')return <ArrowLeftRight size={15}/>;
  return <ArrowDown size={15}/>;
}

export function PlanningApprovedDesktop({data,asOf,privacyVisible,pending,history,commandScheduledId,commandScheduledKey=0,onComplete,onEdit,onLifecycle}:Props){
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  const forecasts=useMemo(()=>({
    30:cashFlowForecast(data,asOf,30),
    60:cashFlowForecast(data,asOf,60),
    90:cashFlowForecast(data,asOf,90),
  }),[data,asOf]);
  const [view,setView]=useState<ScheduledView>('all');
  const [scheduledLimit,setScheduledLimit]=useState(24);
  const focusedCommandScheduledKey=useRef(-1);
  const [accountView,setAccountView]=useState<AccountView>('chart');
  const [detailsOpen,setDetailsOpen]=useState(false);
  const setDetailsVisible=(next:boolean)=>{setDetailsOpen(next);if(next)requestAnimationFrame(()=>document.getElementById('planning-approved-details')?.scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}))};
  const counts={
    pending:pending.length,
    completed:history.filter(item=>item.status==='completed').length,
    skipped:history.filter(item=>item.status==='skipped').length,
    cancelled:history.filter(item=>item.status==='cancelled').length,
  };
  const allScheduled=useMemo(()=>[...pending,...history],[pending,history]);
  const filteredScheduled=allScheduled.filter(item=>view==='all'||(view==='pending'?item.status==='pending':item.status===view));
  const visibleScheduled=filteredScheduled.slice(0,scheduledLimit);
  const showMoreScheduled=()=>{
    const next=filteredScheduled[visibleScheduled.length];
    setScheduledLimit(limit=>limit+24);
    if(next)requestAnimationFrame(()=>document.querySelector<HTMLElement>(`[data-planning-row="${CSS.escape(next.id)}"]`)?.focus());
  };
  const commandTargetPresent=Boolean(commandScheduledId&&allScheduled.some(item=>item.id===commandScheduledId));
  const commandTargetIndex=commandScheduledId?filteredScheduled.findIndex(item=>item.id===commandScheduledId):-1;
  // This surface replaces the hidden mobile scheduled-panel at >=1100px.
  // Derive scalar dependencies from the rows: the raw arrays are rebuilt on
  // each render and would steal focus back from a subsequently opened palette.
  useEffect(()=>{
    if(!commandScheduledId||!commandScheduledKey||focusedCommandScheduledKey.current===commandScheduledKey
      ||!window.matchMedia('(min-width:1100px)').matches||!commandTargetPresent)return;
    if(view!=='all'){setView('all');return}
    const index=commandTargetIndex;
    if(index<0)return;
    if(index>=scheduledLimit){setScheduledLimit(index+1);return}
    const frame=requestAnimationFrame(()=>{
      const row=[...document.querySelectorAll<HTMLElement>('.planning-approved-table [data-planning-row]')]
        .find(node=>node.dataset.planningRow===commandScheduledId&&node.getClientRects().length>0);
      if(!row)return;
      row.scrollIntoView({block:'center',behavior:'auto'});
      row.focus({preventScroll:true});
      focusedCommandScheduledKey.current=commandScheduledKey;
    });
    return()=>cancelAnimationFrame(frame);
  },[commandScheduledId,commandScheduledKey,view,scheduledLimit,commandTargetPresent,commandTargetIndex]);
  const accountRows=[...forecasts[90].accounts].sort((a,b)=>{const aState=accountForecastState(a),bState=accountForecastState(b);return accountStatePriority[aState]-accountStatePriority[bState]||Math.abs(b.projected-b.current)-Math.abs(a.projected-a.current)||a.accountId.localeCompare(b.accountId)});
  const portfolioTrend=forecasts[90].points.map(point=>({date:point.date,portfolio:point.portfolio}));
  // Recharts' default 82px axis clips the minus sign on large negative balances.
  // Reserve width based on the same formatted finance values used by axis ticks.
  const portfolioAxisWidth=Math.max(82,Math.ceil(Math.max(0,...portfolioTrend.map(point=>money.format(point.portfolio).length))*7.5)+18);

  return <div className="planning-approved-desktop planning-wide-split" data-planning-approved-desktop>
    <div className="planning-wide-main">
    <section className="panel surface-raised planning-approved-forecast" aria-label="Πρόβλεψη συνολικής ρευστότητας">
      <div className="planning-forecast-summary">
        <div className="planning-forecast-intro"><span className="planning-forecast-icon"><BarChart3/></span><div><b>Πρόβλεψη συνολικής ρευστότητας</b><small>Με βάση τα τρέχοντα υπόλοιπα, τα πάγια, τις δόσεις και τις προγραμματισμένες κινήσεις.</small>{!forecasts[90].horizonComplete?<small role="status">Μερικός ορίζοντας: διαθέσιμες ημερομηνίες έως 31/12/9999.</small>:null}<small className="planning-current-portfolio">Τρέχουσα συνολική ρευστότητα: <b>{privacyMoney(forecasts[30].currentPortfolio)}</b></small></div></div>
        {([30,60,90] as const).map(days=>{const forecast=forecasts[days];const change=forecastPercent(forecast);return <article className="planning-forecast-kpi" key={days}><span>{forecastHorizonLabel(forecast)}</span><b className={forecast.projectedPortfolio<0?'negative':''}>{privacyMoney(forecast.projectedPortfolio)}</b><small className={change<0?'negative':'positive'}>{privacyVisible?<>{change>=0?<ArrowUp size={12}/>:<ArrowDown size={12}/>} {percentLabel(Math.abs(change)).replace(/^\+/,"")}</>:'••••••'}</small></article>})}
        <button type="button" className="planning-detail-toggle" aria-expanded={detailsOpen} aria-controls="planning-approved-details" onClick={()=>setDetailsVisible(!detailsOpen)}>Αναλυτική πρόβλεψη <ArrowRight size={15}/></button>
      </div>
      <div className="planning-portfolio-trend" role="img" aria-label={forecasts[90].horizonComplete?'Συνολική προβλεπόμενη ρευστότητα για τις επόμενες 90 ημέρες':`Συνολική προβλεπόμενη ρευστότητα ${forecastHorizonLabel(forecasts[90])}`}>
        {privacyVisible?<ResponsiveContainer width="100%" height={176}>
          <AreaChart data={portfolioTrend} accessibilityLayer={false} margin={{top:8,right:10,bottom:2,left:4}}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)"/>
            <XAxis dataKey="date" tickFormatter={value=>shortDate(String(value))} minTickGap={28} tick={{fontSize:11,fill:'var(--text-secondary)'}} axisLine={false} tickLine={false}/>
            <YAxis width={portfolioAxisWidth} tickFormatter={value=>privacyMoney(Number(value))} tick={{fontSize:11,fill:'var(--text-secondary)'}} axisLine={false} tickLine={false}/>
            <ChartTooltip formatter={value=>privacyMoney(Number(value))} labelFormatter={label=>`Ημερομηνία προβολής ${shortDate(String(label))}`}/>
            <Area type="stepAfter" dataKey="portfolio" name="Προβλεπόμενη ρευστότητα" stroke="var(--accent)" fill="var(--accent-soft)" strokeWidth={2.2} isAnimationActive={false}/>
          </AreaChart>
        </ResponsiveContainer>:<p className="empty-state">Η πρόβλεψη ποσών είναι κρυφή.</p>}
      </div>
    </section>

    <section id="planning-approved-details" className="planning-approved-details planning-approved-details-nearby" hidden={!detailsOpen} aria-label="Αναλυτικές παραδοχές πρόβλεψης"><div><h3>{forecasts[90].horizonComplete?'Αναλυτική πρόβλεψη 90 ημερών':`Αναλυτική πρόβλεψη ${forecastHorizonLabel(forecasts[90])}`}</h3><p>Χαμηλότερη συνολική ρευστότητα: <b className={forecasts[90].minimumPortfolio<0?'negative':''}>{privacyMoney(forecasts[90].minimumPortfolio)}</b> στις {shortDate(forecasts[90].minimumPortfolioDate)}. Γνωστές κινήσεις: {forecasts[90].movements.length}.</p><p data-forecast-source-summary>{forecastSourceSummary(forecasts[90].sourceCounts)}</p></div><div><h3>Λογαριασμοί που χρειάζονται προσοχή</h3>{forecasts[90].accounts.some(row=>row.firstLowDate||row.firstNegativeDate)?<ul>{forecasts[90].accounts.filter(row=>row.firstLowDate||row.firstNegativeDate).map(row=><li key={row.accountId}>{accountDisplayName(data,row.accountId)} · {row.firstNegativeDate?`αρνητικό από ${shortDate(row.firstNegativeDate)}`:`κάτω από ${privacyMoney(LOW_BALANCE_THRESHOLD)} από ${shortDate(row.firstLowDate!)}`}</li>)}</ul>:<p>Κανένας λογαριασμός δεν περνά το χαμηλό όριο στον ορίζοντα.</p>}</div>{forecasts[90].omitted.length?<div><h3>Παραλείψεις λόγω ανεπαρκών στοιχείων</h3><ul>{forecasts[90].omitted.map((item,index)=><li key={`${item}-${index}`}>{item}</li>)}</ul></div>:null}<div><h3>Παραδοχές</h3><p>Οι προγραμματισμένες κινήσεις και οι εκτιμήσεις παγίων δεν είναι καταχωρισμένες πληρωμές. Ήδη καταχωρισμένες κινήσεις με μελλοντική ημερομηνία επηρεάζουν την προβολή κατά την ημερομηνία τους. Οι ληξιπρόθεσμες προγραμματισμένες κινήσεις υπολογίζονται σήμερα. Οι τεκμηριωμένοι ανεξόφλητοι κύκλοι παγίων περιλαμβάνονται μία φορά, με παραδοχή εξόφλησης σήμερα. Τα άγνωστα ποσά δεν προστίθενται ως βέβαιες χρεώσεις. Δεν προβλέπονται άγνωστες αγορές, μεταβολές εισοδήματος ή συμπεριφορά. Οι εσωτερικές μεταφορές αλλάζουν επιμέρους λογαριασμούς αλλά έχουν καθαρή επίδραση 0€ στη συνολική ρευστότητα.</p></div></section>

    <section className="panel surface-raised planning-approved-scheduled" aria-labelledby="planning-approved-scheduled-title">
      <header className="planning-approved-panel-head"><div className="planning-approved-title"><span className="planning-section-icon"><CalendarClock/></span><div><span id="planning-approved-scheduled-title">Προγραμματισμένες κινήσεις</span><small>Οι γνωστές μελλοντικές κινήσεις που έχεις καταχωρίσει.</small></div><em>{pending.length} εκκρεμείς</em></div><div className="planning-lifecycle-tabs" role="group" aria-label="Φίλτρο κατάστασης προγραμματισμένων κινήσεων">{(Object.keys(viewLabels) as ScheduledView[]).map(key=><button type="button" key={key} aria-pressed={view===key} className={view===key?'active':''} onClick={()=>{setView(key);setScheduledLimit(24)}}>{viewLabels[key]}{key!=='all'?` (${counts[key]})`:''}</button>)}</div></header>
      {visibleScheduled.length?<div className="planning-approved-table-wrap" role="region" aria-labelledby="planning-approved-scheduled-title" tabIndex={0}><table className="planning-approved-table"><caption className="sr-only">Προγραμματισμένες κινήσεις</caption><thead><tr><th scope="col" data-column="date">Ημερομηνία</th><th scope="col" data-column="kind">Τύπος</th><th scope="col" data-column="description">Περιγραφή</th><th scope="col" data-column="account">Λογαριασμός / Λογαριασμοί</th><th scope="col" data-column="amount" className="amount">Ποσό</th><th scope="col" data-column="status">Κατάσταση</th><th scope="col" data-column="actions" className="actions">Ενέργειες</th></tr></thead><tbody>{visibleScheduled.map(item=>{const lifecycle=scheduledLifecycle(item,asOf);const fromName=accountDisplayName(data,item.fromAccountId);const toName=accountDisplayName(data,item.toAccountId);const accountName=accountDisplayName(data,item.accountId);return <tr key={item.id} data-planning-row={item.id} data-status={item.status} tabIndex={-1}><td><b>{shortDate(item.dueDate)}</b><small>{relativeDue(asOf,item.dueDate)}</small>{item.status==='completed'?<small>{completedScheduledDescription(data,item,asOf)}</small>:null}</td><td><span className={`planning-kind-chip ${item.kind}`}><KindIcon kind={item.kind}/>{kindLabel[item.kind]}</span></td><td><b>{item.note}</b><small>{item.category||'Χωρίς κατηγορία'}{item.subcategory?` · ${item.subcategory}`:''}</small></td><td>{item.kind==='transfer'?<div className="planning-account-route"><span><BankBrandMark id={item.fromAccountId} name={fromName} surfaceTone="light"/><b>{fromName}</b></span><ArrowRight size={14}/><span><BankBrandMark id={item.toAccountId} name={toName} surfaceTone="light"/><b>{toName}</b></span></div>:<div className="planning-account-route single"><span><BankBrandMark id={item.accountId} name={accountName} surfaceTone="light"/><b>{accountName}</b></span></div>}</td><td className={`amount ${item.kind==='expense'?'negative':item.kind==='income'?'positive':''}`}><b>{item.kind==='expense'?'−':item.kind==='income'?'+':''}{privacyMoney(item.amount)}</b></td><td><span className={`planning-status-pill ${lifecycle}`}>{lifecycle==='upcoming'||lifecycle==='due'?<i/>:null}<span>{lifecycleLabel(item,asOf)}</span></span></td><td className="actions">{item.status==='pending'?<details className="planning-row-menu" onToggle={event=>placeScheduledMenu(event.currentTarget)}><summary>Ενέργειες <ChevronDown size={14}/></summary><div><button type="button" onClick={()=>onComplete(item)}><Check size={14}/> Ολοκλήρωση</button><button type="button" onClick={()=>onEdit(item)}><Pencil size={14}/> Επεξεργασία</button><button type="button" onClick={()=>onLifecycle(item,'skipped')}><CircleSlash2 size={14}/> Παράλειψη</button><button type="button" className="danger" onClick={()=>onLifecycle(item,'cancelled')}><X size={14}/> Ακύρωση</button></div></details>:<span className="planning-closed-row">Κλειστή</span>}</td></tr>})}</tbody></table></div>:<div className="empty-state">Δεν υπάρχουν κινήσεις για το επιλεγμένο φίλτρο.</div>}
      {filteredScheduled.length>visibleScheduled.length?<button type="button" className="planning-approved-scheduled-more" onClick={showMoreScheduled}>Προβολή περισσότερων · {filteredScheduled.length-visibleScheduled.length} ακόμη</button>:null}
    </section>

    </div>
    <section className="panel surface-raised planning-approved-accounts" aria-labelledby="planning-approved-accounts-title">
      <header className="planning-approved-panel-head"><div className="planning-approved-title"><span className="planning-section-icon"><BarChart3/></span><div><span id="planning-approved-accounts-title">Πρόβλεψη ανά λογαριασμό</span><small>Εκτιμώμενο υπόλοιπο με βάση τις γνωστές κινήσεις.</small></div></div><div className="planning-account-view" role="group" aria-label="Τρόπος προβολής πρόβλεψης λογαριασμών"><button type="button" aria-pressed={accountView==='chart'} className={accountView==='chart'?'active':''} onClick={()=>setAccountView('chart')}><BarChart3 size={14}/> Γράφημα</button><button type="button" aria-pressed={accountView==='table'} className={accountView==='table'?'active':''} onClick={()=>setAccountView('table')}><Table2 size={14}/> Πίνακας</button></div></header>
      {accountView==='chart'?<div className="planning-account-cards">{accountRows.map(row=>{const name=accountDisplayName(data,row.accountId);const day30=accountSummary(forecasts[30],row.accountId);const day60=accountSummary(forecasts[60],row.accountId);const day90=accountSummary(forecasts[90],row.accountId);const state=accountForecastState(row);return <article className="planning-account-card" data-forecast-state={state} data-forecast-priority={state==='stable'?'quiet':'material'} key={row.accountId}><header><BankBrandMark id={row.accountId} name={name} surfaceTone="light"/><b>{name}</b><span className="planning-account-state">{accountStateLabel[state]}</span></header><div className="planning-account-today"><span>Σήμερα</span><strong className={row.current<0?'negative':''}>{privacyMoney(row.current)}</strong></div>{privacyVisible?<svg className="planning-account-sparkline" viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={`Προβολή υπολοίπου ${name} ${forecastHorizonLabel(forecasts[90],'για 90 ημέρες')} · ${accountStateLabel[state]}`}><polyline points={sparklinePoints(forecasts[90].points,row.accountId)} vectorEffect="non-scaling-stroke"/></svg>:<span className="planning-account-sparkline" role="img" aria-label="Κρυφή προβολή υπολοίπου"/>}<div className="planning-account-horizons"><span><small>{forecastHorizonLabel(forecasts[30],'σε 30 ημέρες')}</small><b className={(day30?.projected??0)<0?'negative':''}>{privacyMoney(day30?.projected??0)}</b></span><span><small>{forecastHorizonLabel(forecasts[60],'σε 60 ημέρες')}</small><b className={(day60?.projected??0)<0?'negative':''}>{privacyMoney(day60?.projected??0)}</b></span><span><small>{forecastHorizonLabel(forecasts[90],'σε 90 ημέρες')}</small><b className={(day90?.projected??0)<0?'negative':''}>{privacyMoney(day90?.projected??0)}</b></span></div></article>})}</div>:<div className="planning-account-table-wrap"><table className="planning-account-table"><caption className="sr-only">Πρόβλεψη υπολοίπων ανά λογαριασμό</caption><thead><tr><th scope="col">Λογαριασμός</th><th scope="col">Σήμερα</th><th scope="col">{forecastHorizonLabel(forecasts[30],'30 ημέρες')}</th><th scope="col">{forecastHorizonLabel(forecasts[60],'60 ημέρες')}</th><th scope="col">{forecastHorizonLabel(forecasts[90],'90 ημέρες')}</th></tr></thead><tbody>{accountRows.map(row=>{const name=accountDisplayName(data,row.accountId);return <tr key={row.accountId}><th scope="row"><BankBrandMark id={row.accountId} name={name} surfaceTone="light"/><span>{name}</span></th><td>{privacyMoney(row.current)}</td><td>{privacyMoney(accountSummary(forecasts[30],row.accountId)?.projected??0)}</td><td>{privacyMoney(accountSummary(forecasts[60],row.accountId)?.projected??0)}</td><td>{privacyMoney(accountSummary(forecasts[90],row.accountId)?.projected??0)}</td></tr>})}</tbody></table></div>}
    </section>

    <section className="planning-approved-note planning-wide-full" role="note"><Info size={16}/><span>Η πρόβλεψη βασίζεται στα τρέχοντα υπόλοιπα, τις προγραμματισμένες κινήσεις, τα ενεργά πάγια και τις δόσεις/δάνεια. Δεν περιλαμβάνει άγνωστες μελλοντικές αγορές.</span><button type="button" aria-expanded={detailsOpen} aria-controls="planning-approved-details" onClick={()=>setDetailsVisible(!detailsOpen)}>Μάθε περισσότερα <ArrowRight size={14}/></button></section>

  </div>;
}
