import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowDown, ArrowLeftRight, ArrowUp, CalendarClock, Check, CircleSlash2, Clock3, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppDateInput } from '../components/AppDateInput';
import { AppSelectInput } from '../components/AppSelectInput';
import { AppTextInput } from '../components/AppTextInput';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { MoneyVisibilityToggle } from '../components/MoneyVisibilityToggle';
import { CategorySelectInput } from '../components/CategorySelectInput';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FinanceIcon } from '../components/FinanceIcon';
import { FormError } from '../components/FormError';
import { IconButton } from '../components/IconButton';
import { MoneyInput } from '../components/MoneyInput';
import { PlanningApprovedDesktop } from '../components/PlanningApprovedDesktop';
import { ForecastScenarioPanel } from '../components/ForecastScenarioPanel';
import { Tooltip } from '../components/Tooltip';
import { useModalFocus } from '../hooks/useModalFocus';
import { allAccounts } from '../lib/domain';
import { defaultCategory } from '../lib/categories';
import { cashFlowForecast, LOW_BALANCE_THRESHOLD, type ForecastHorizon } from '../lib/forecast';
import { forecastHorizonLabel, forecastSourceLabel, forecastSourceSummary, completedScheduledDescription } from '../lib/forecastPresentation';
import { defaultTransferPair } from '../lib/ledgerFoundations';
import { money, shortDate } from '../lib/format';
import { formatFinanceAxisEuro } from '../lib/financeChartAxis';
import { createScheduledTransaction, pendingScheduled, scheduledHistory, scheduledLifecycle, scheduledToEvent, transitionScheduled } from '../lib/scheduled';
import { accountDisplayName } from '../lib/ui';
import { userErrorMessage } from '../lib/userMessage';
import { parseMoneyInputAmount } from '../lib/moneyInput';
import { financeWriteDefinitelyRejected, FINANCE_RECEIPT_UNVERIFIED } from '../lib/financeWriteOutcome';
import type { FinanceData, FinanceEvent, ScheduledKind, ScheduledTransaction } from '../types';
import './PlanningCompletion.css';

type Draft = {
  id?: string;
  createdAt?: string;
  expectedUpdatedAt?:string;
  kind: ScheduledKind;
  dueDate: string;
  amount: string;
  note: string;
  category: string;
  subcategory: string;
  accountId: string;
  fromAccountId: string;
  toAccountId: string;
};
type LifecycleTarget={item:ScheduledTransaction;status:'skipped'|'cancelled'};

 const lifecycleLabel = { upcoming: 'Επερχόμενο', due: 'Εκκρεμεί τώρα', completed: 'Ολοκληρώθηκε', skipped: 'Παραλείφθηκε', cancelled: 'Ακυρώθηκε' } as const;
const kindLabel: Record<ScheduledKind, string> = { expense: 'Πληρωμή', income: 'Έσοδο', transfer: 'Μεταφορά' };

export function PlanningPage({ data, asOf, privacyVisible, onPrivacyVisibleChange, commandScheduledId, commandScheduledKey=0, onUpsertScheduled, onCompleteScheduled }: {
  data: FinanceData;
  asOf: string;
  privacyVisible:boolean;
  onPrivacyVisibleChange:(visible:boolean)=>void;
  commandScheduledId?:string|null;
  commandScheduledKey?:number;
  onUpsertScheduled: (item: ScheduledTransaction,expectedUpdatedAt:string|null) => Promise<void>;
  onCompleteScheduled: (item: ScheduledTransaction, event: FinanceEvent,expectedUpdatedAt:string) => Promise<void>;
}) {
  const accounts = allAccounts(data).filter((account) => account.kind !== 'credit');
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  const pair = defaultTransferPair(data);
  const [horizon, setHorizon] = useState<ForecastHorizon>(30);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [complete, setComplete] = useState<ScheduledTransaction | null>(null);
  const [lifecycleTarget,setLifecycleTarget]=useState<LifecycleTarget|null>(null);
  const [actualDate, setActualDate] = useState(asOf);
  const [actualAmount, setActualAmount] = useState('');
  const [actualAccount, setActualAccount] = useState('');
  const [actualFrom, setActualFrom] = useState('');
  const [actualTo, setActualTo] = useState('');
  const [error, setError] = useState('');
  const [completeError, setCompleteError] = useState('');
  const [lifecycleError,setLifecycleError]=useState('');
  const [saving,setSaving]=useState(false);
  const writeInFlight=useRef(false);
  const [writeUnverified,setWriteUnverified]=useState(false);
  const [message, setMessage] = useState('');
  const [mobileDetailsExpanded,setMobileDetailsExpanded]=useState(false);
  const [scheduledListLimit,setScheduledListLimit]=useState(12);
  const forecast = useMemo(() => cashFlowForecast(data, asOf, horizon), [data, asOf, horizon]);
  const pending = pendingScheduled(data);
  const history = scheduledHistory(data);
  const visiblePending=pending.slice(0,scheduledListLimit);
  const showMoreScheduled=()=>{
    const next=pending[visiblePending.length];
    setScheduledListLimit(limit=>limit+12);
    if(next)requestAnimationFrame(()=>document.querySelector<HTMLElement>(`[data-scheduled-id="${CSS.escape(next.id)}"]`)?.focus());
  };
  const focusedMobileScheduledKey=useRef(0);
  useEffect(()=>{
    if(!commandScheduledId||!commandScheduledKey||focusedMobileScheduledKey.current===commandScheduledKey)return;
    // At desktop widths the old scheduled-panel is display:none; focus the
    // approved desktop table instead (its own component owns that target).
    if(!window.matchMedia('(max-width:1099px)').matches)return;
    const index=pending.findIndex(item=>item.id===commandScheduledId);
    if(index<0)return;
    if(index>=scheduledListLimit){setScheduledListLimit(index+1);return}
    const frame=requestAnimationFrame(()=>{
      const target=[...document.querySelectorAll<HTMLElement>('[data-scheduled-id]')].find(node=>node.dataset.scheduledId===commandScheduledId&&node.getClientRects().length>0);
      if(!target)return;
      focusedMobileScheduledKey.current=commandScheduledKey;
      target.scrollIntoView({block:'center',behavior:'auto'});
      target.focus({preventScroll:true});
    });
    return()=>cancelAnimationFrame(frame);
  },[commandScheduledId,commandScheduledKey,scheduledListLimit,pending.length]);
  const due = pending.filter((item) => scheduledLifecycle(item, asOf) === 'due');
  const upcoming = pending.filter((item) => scheduledLifecycle(item, asOf) === 'upcoming');
  const draftRef = useModalFocus<HTMLElement>(Boolean(draft), '[data-autofocus="true"]', () => closeDraft());
  const completeRef = useModalFocus<HTMLElement>(Boolean(complete), '[data-autofocus="true"]', () => closeComplete());
  // On mobile the scheduled form is vertically scrollable with a sticky
  // footer. Move newly rejected writes into view without stealing focus.
  useEffect(()=>{if(error)draftRef.current?.querySelector<HTMLElement>('#scheduled-editor-error')?.scrollIntoView({block:'center',behavior:'instant'});},[error,draftRef]);
  useEffect(()=>{if(completeError)completeRef.current?.querySelector<HTMLElement>('#scheduled-complete-error')?.scrollIntoView({block:'center',behavior:'instant'});},[completeError,completeRef]);

  const newDraft = (): Draft => ({
    kind: 'expense', dueDate: asOf, amount: '', note: '', category: defaultCategory(data.state.settings,'expense'), subcategory: '',
    accountId: data.state.settings.defaultExpenseAccount || accounts[0]?.id || '', fromAccountId: pair.from, toAccountId: pair.to,
  });
  const startNew = () => { setError(''); setDraft(newDraft()); };
  const startEdit = (item: ScheduledTransaction) => {
    if (item.status !== 'pending') return;
    setError('');
    setDraft({ id: item.id, createdAt: item.createdAt, expectedUpdatedAt:item.updatedAt, kind: item.kind, dueDate: item.dueDate, amount: String(item.amount), note: item.note, category: item.category || (item.kind === 'income' ? defaultCategory(data.state.settings,'income') : defaultCategory(data.state.settings,'expense')) || 'Άλλο', subcategory: item.subcategory || '', accountId: item.accountId || data.state.settings.defaultExpenseAccount || accounts[0]?.id || '', fromAccountId: item.fromAccountId || pair.from, toAccountId: item.toAccountId || pair.to });
  };
  const closeDraft = () => { if(saving)return;setDraft(null);setError(''); };
  const changeKind = (kind: ScheduledKind) => {
    if (!draft) return;
    const category = kind === 'income' ? defaultCategory(data.state.settings,'income') || 'Άλλο' : defaultCategory(data.state.settings,'expense');
    const accountId = kind === 'income' ? data.state.settings.defaultIncomeAccount || accounts[0]?.id || '' : data.state.settings.defaultExpenseAccount || accounts[0]?.id || '';
    setDraft({ ...draft, kind, category, subcategory: '', accountId, fromAccountId: pair.from, toAccountId: pair.to });
  };
  const saveDraft = async () => {
    if (!draft||writeInFlight.current||writeUnverified) return;
    const amount=parseMoneyInputAmount(draft.amount);
    if(amount===null||amount<=0){setError('Συμπλήρωσε θετικό ποσό σε ευρώ και λεπτά.');return}
    try {
      const item = createScheduledTransaction(data, { id: draft.id, createdAt: draft.createdAt, kind: draft.kind, dueDate: draft.dueDate, amount, note: draft.note, category: draft.category, subcategory: draft.subcategory || undefined, accountId: draft.accountId, fromAccountId: draft.fromAccountId, toAccountId: draft.toAccountId });
      writeInFlight.current=true;setSaving(true);
      await onUpsertScheduled(item,draft.expectedUpdatedAt??null);
      setMessage(draft.id ? 'Η ενημέρωση της προγραμματισμένης κίνησης αποθηκεύτηκε.' : 'Η νέα προγραμματισμένη κίνηση αποθηκεύτηκε. Δεν επηρεάζει το πραγματικό υπόλοιπο μέχρι να ολοκληρωθεί.');
      setDraft(null);setError('');
    } catch (cause) { if(writeInFlight.current&&!financeWriteDefinitelyRejected(cause)){setWriteUnverified(true);setError(FINANCE_RECEIPT_UNVERIFIED)}else setError(userErrorMessage(cause, 'Δεν μπορέσαμε να αποθηκεύσουμε την προγραμματισμένη κίνηση. Έλεγξε τα στοιχεία.')); }
    finally{writeInFlight.current=false;setSaving(false)}
  };

  const startComplete = (item: ScheduledTransaction) => {
    setComplete(item); setCompleteError(''); setActualDate(asOf); setActualAmount(String(item.amount));
    setActualAccount(item.accountId || data.state.settings.defaultExpenseAccount || accounts[0]?.id || ''); setActualFrom(item.fromAccountId || pair.from); setActualTo(item.toAccountId || pair.to);
  };
  const closeComplete = () => { if(saving)return;setComplete(null);setCompleteError(''); };
  const submitComplete = async () => {
    if (!complete||writeInFlight.current||writeUnverified) return;
    const amount=parseMoneyInputAmount(actualAmount);
    if(amount===null||amount<=0){setCompleteError('Συμπλήρωσε θετικό πραγματικό ποσό σε ευρώ και λεπτά.');return}
    try {
      const event = scheduledToEvent(data, complete, { date: actualDate, amount, accountId: actualAccount, fromAccountId: actualFrom, toAccountId: actualTo });
      const completed = transitionScheduled(complete, 'completed', event.id);
      writeInFlight.current=true;setSaving(true);
      await onCompleteScheduled(completed, event,complete.updatedAt);
      setMessage(`Η πραγματική κίνηση για «${complete.note}» αποθηκεύτηκε.`);
      setComplete(null);setCompleteError('');
    } catch (cause) { if(writeInFlight.current&&!financeWriteDefinitelyRejected(cause)){setWriteUnverified(true);setCompleteError(FINANCE_RECEIPT_UNVERIFIED)}else setCompleteError(userErrorMessage(cause, 'Δεν μπορέσαμε να ολοκληρώσουμε την κίνηση. Έλεγξε ποσό, ημερομηνία και λογαριασμό.')); }
    finally{writeInFlight.current=false;setSaving(false)}
  };
  const requestLifecycle=(item:ScheduledTransaction,status:'skipped'|'cancelled')=>{
    if(saving)return;setLifecycleError('');setLifecycleTarget({item,status});
  };
  const confirmLifecycle=async()=>{
    if(!lifecycleTarget||writeInFlight.current||writeUnverified)return;
    const {item,status}=lifecycleTarget;
    try{
      const next=transitionScheduled(item,status);
      writeInFlight.current=true;setSaving(true);
      await onUpsertScheduled(next,item.updatedAt);
      setMessage(status==='cancelled'?'Η ακύρωση αποθηκεύτηκε. Το ιστορικό διατηρείται.':'Η παράλειψη αποθηκεύτηκε στο ιστορικό.');
      setLifecycleTarget(null);setLifecycleError('');
    }catch(cause){if(writeInFlight.current&&!financeWriteDefinitelyRejected(cause)){setWriteUnverified(true);setLifecycleError(FINANCE_RECEIPT_UNVERIFIED)}else setLifecycleError(userErrorMessage(cause,'Δεν μπορέσαμε να αποθηκεύσουμε την αλλαγή κατάστασης.'))}
    finally{writeInFlight.current=false;setSaving(false)}
  };

  const draftCategoryKind = draft?.kind === 'income' ? 'income' : 'expense';
  const portfolioDelta = forecast.projectedPortfolio - forecast.currentPortfolio;
  const lowAccounts = forecast.accounts.filter((row) => row.firstLowDate || row.firstNegativeDate);

  return <div className="page-stack planning-page" aria-busy={saving||undefined}>{writeUnverified?<FormError id="planning-write-unverified">{FINANCE_RECEIPT_UNVERIFIED}</FormError>:null}
    <PageHeader eyebrow="ΠΡΟΓΡΑΜΜΑΤΙΣΜΟΣ" title="Προγραμματισμός & πρόβλεψη ρευστότητας" description={<p>Οι προγραμματισμένες κινήσεις είναι μεμονωμένα σχέδια και δεν αλλάζουν τα πραγματικά υπόλοιπα. Η πρόβλεψη είναι ντετερμινιστική προβολή γνωστών ροών, όχι βεβαιότητα για το μέλλον.</p>} actions={<><MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}/><Button type="button" variant="primary" disabled={saving} onClick={startNew}><Plus size={17}/> Νέα προγραμματισμένη κίνηση</Button></>}/>
    {message ? <div className="action-status" role="status" aria-live="polite">{message}</div> : null}

    <PlanningApprovedDesktop privacyVisible={privacyVisible} data={data} asOf={asOf} pending={pending} history={history} commandScheduledId={commandScheduledId} commandScheduledKey={commandScheduledKey} onComplete={startComplete} onEdit={startEdit} onLifecycle={requestLifecycle}/>
    <ForecastScenarioPanel privacyVisible={privacyVisible} data={data} asOf={asOf}/>

    <section className="planning-summary-grid" data-content-entrance="grid" aria-label="Σύνοψη προγραμματισμού">
      <article className="surface-raised"><span>Εκκρεμούν τώρα</span><b className={due.length ? 'negative' : ''}>{due.length}</b><small>{due.length ? 'Προγραμματισμένες κινήσεις με ημερομηνία έως σήμερα' : 'Δεν υπάρχει scheduled κίνηση που να εκκρεμεί τώρα'}</small></article>
      <article className="surface-raised"><span>Επερχόμενα</span><b>{upcoming.length}</b><small>{upcoming[0] ? `${shortDate(upcoming[0].dueDate)} · ${upcoming[0].note}` : 'Δεν υπάρχει επόμενη one-off κίνηση'}</small></article>
      <article className="surface-raised"><span>Τρέχουσα ρευστότητα</span><b>{privacyMoney(forecast.currentPortfolio)}</b><small>Άθροισμα ενεργών εσωτερικών λογαριασμών, χωρίς πιστωτική</small></article>
      <article className="surface-raised"><span>{forecastHorizonLabel(forecast)}</span><b className={forecast.projectedPortfolio < 0 ? 'negative' : ''}>{privacyMoney(forecast.projectedPortfolio)}</b><small>{portfolioDelta === 0 ? 'Καμία καθαρή γνωστή μεταβολή' : `${portfolioDelta > 0 ? '+' : '−'}${privacyMoney(Math.abs(portfolioDelta))} από τις γνωστές ροές`}</small></article>
    </section>

    <section className="panel surface-raised scheduled-panel"><div className="panel-head"><div><span>Προγραμματισμένες one-off κινήσεις</span><small>Επερχόμενες και ληξιπρόθεσμες κινήσεις. Καμία δεν έχει γίνει πραγματική συναλλαγή ακόμη.</small></div><CalendarClock/></div>{pending.length ? <div className="scheduled-list">{visiblePending.map((item) => { const lifecycle = scheduledLifecycle(item, asOf); return <article key={item.id} className={`scheduled-row ${lifecycle}`} data-scheduled-id={item.id} tabIndex={-1}><div className="scheduled-main"><span className={`scheduled-kind-icon ${item.kind}`}><FinanceIcon settings={data.state.settings} kind={item.kind} category={item.category} note={item.note} size={18}/></span><div><div className="scheduled-title"><b>{item.note}</b><em className={`scheduled-status ${lifecycle}`}>{lifecycle==='due'?(item.dueDate<asOf?'Ληξιπρόθεσμη':'Οφείλεται σήμερα'):lifecycleLabel[lifecycle]}</em></div><small>{kindLabel[item.kind]} · {shortDate(item.dueDate)} · {item.kind === 'transfer' ? `${accountDisplayName(data, item.fromAccountId)} → ${accountDisplayName(data, item.toAccountId)}` : accountDisplayName(data, item.accountId)}</small></div></div><strong>{privacyMoney(item.amount)}</strong><div className="scheduled-actions" inert={saving}><Button type="button" variant="primary" className="compact" onClick={() => startComplete(item)}><Check size={15}/> Ολοκλήρωση</Button><Tooltip label={`Επεξεργασία: ${item.note}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία ${item.note}`} onClick={() => startEdit(item)}><Pencil/></IconButton></Tooltip><Tooltip label={`Παράλειψη: ${item.note}`} side="left"><IconButton type="button" aria-label={`Παράλειψη ${item.note}`} onClick={() => requestLifecycle(item, 'skipped')}><CircleSlash2/></IconButton></Tooltip><Tooltip label={`Ακύρωση: ${item.note}`} side="left"><IconButton type="button" className="danger" aria-label={`Ακύρωση ${item.note}`} onClick={() => requestLifecycle(item, 'cancelled')}><X/></IconButton></Tooltip></div></article> })}</div> : <div className="empty-state">Δεν υπάρχουν pending προγραμματισμένες κινήσεις.</div>}{pending.length>visiblePending.length?<Button type="button" variant="secondary" className="planning-scheduled-more" onClick={showMoreScheduled}>Προβολή περισσότερων · {pending.length-visiblePending.length} ακόμη</Button>:null}</section>


    <section className="panel surface-raised forecast-panel">
      <div className="forecast-head"><div><span className="eyebrow">DETERMINISTIC FORECAST</span><h2>Προβολή ρευστότητας</h2><p>Υπολογίζεται από σημερινά υπόλοιπα + pending scheduled + ενεργά πάγια + γνωστές εξωτερικές δόσεις + ήδη καταχωρισμένες future-dated κινήσεις.</p></div><div className="horizon-control" role="group" aria-label="Ορίζοντας πρόβλεψης">{([30, 60, 90] as ForecastHorizon[]).map((value) => <button type="button" key={value} aria-pressed={horizon === value} className={horizon === value ? 'active' : ''} onClick={() => setHorizon(value)}>{value} ημέρες</button>)}</div></div>
      {!forecast.horizonComplete?<div className="forecast-insufficient" role="status"><CalendarClock/><div><b>Μερικός ορίζοντας</b><span>Διαθέσιμες ημερομηνίες έως 31/12/9999.</span></div></div>:null}
      {forecast.insufficientData ? <div className="forecast-insufficient"><CalendarClock/><div><b>Δεν υπάρχουν αρκετές γνωστές μελλοντικές ροές για ουσιαστική μεταβολή.</b><span>Η γραμμή παραμένει στα σημερινά υπόλοιπα. Πρόσθεσε scheduled κινήσεις ή ημερομηνίες στα πάγια/δάνεια για πλουσιότερη προβολή.</span></div></div> : null}
      <div className="forecast-layout"><div className="forecast-chart" aria-hidden="true">{privacyVisible?<ResponsiveContainer width="100%" height={280}><AreaChart data={forecast.points} accessibilityLayer={false}><defs><linearGradient id="forecastFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2f6fed" stopOpacity=".28"/><stop offset="100%" stopColor="#2f6fed" stopOpacity="0"/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="#dbe4f0" vertical={false}/><XAxis dataKey="date" tickFormatter={(value) => String(value).slice(5)} tick={{ fontSize: 10, fill: '#52627d' }} axisLine={false} tickLine={false}/><YAxis tick={{ fontSize: 10, fill: '#52627d' }} tickFormatter={(value) => formatFinanceAxisEuro(Number(value))} axisLine={false} tickLine={false}/><ChartTooltip formatter={(value) => privacyMoney(Number(value))} labelFormatter={(value) => `Ημερομηνία προβολής ${shortDate(String(value))}`}/><Area type="stepAfter" name="Προβλεπόμενη ρευστότητα" dataKey="portfolio" stroke="#2f6fed" strokeWidth={2.5} fill="url(#forecastFill)" isAnimationActive={false}/></AreaChart></ResponsiveContainer>:<p className="empty-state">Η πρόβλεψη ποσών είναι κρυφή.</p>}</div><div className="forecast-facts"><div><span>Χαμηλότερη συνολική ρευστότητα</span><b className={forecast.minimumPortfolio < 0 ? 'negative' : ''}>{privacyMoney(forecast.minimumPortfolio)}</b><small>{shortDate(forecast.minimumPortfolioDate)}</small></div><div><span>Γνωστές κινήσεις στον ορίζοντα</span><b>{forecast.movements.length}</b><small data-forecast-source-summary>{forecastSourceSummary(forecast.sourceCounts)}</small></div><div><span>Λογαριασμοί με χαμηλό/αρνητικό σημείο</span><b className={lowAccounts.some((row) => row.firstNegativeDate) ? 'negative' : ''}>{lowAccounts.length}</b><small>Χαμηλό = κάτω από {privacyMoney(LOW_BALANCE_THRESHOLD)}</small></div></div></div>
      <details className="chart-alt"><summary>Πρόβλεψη σε κείμενο</summary><ul className="chart-alt-list">{forecast.points.map((point) => <li key={point.date}><span>{shortDate(point.date)}</span><b>{privacyMoney(point.portfolio)}</b></li>)}</ul></details>
      <div className="forecast-account-grid" data-content-entrance="grid">{forecast.accounts.map((row) => <article key={row.accountId} className={row.firstNegativeDate ? 'forecast-account danger' : row.firstLowDate ? 'forecast-account warning' : 'forecast-account'}><div><b>{accountDisplayName(data, row.accountId)}</b><small>Τώρα {privacyMoney(row.current)} → {privacyMoney(row.projected)}</small></div><strong>{privacyMoney(row.minimum)}</strong>{row.firstNegativeDate ? <span><AlertTriangle size={14}/> Αρνητικό από {shortDate(row.firstNegativeDate)}</span> : row.firstLowDate ? <span><Clock3 size={14}/> Κάτω από {privacyMoney(LOW_BALANCE_THRESHOLD)} από {shortDate(row.firstLowDate)}</span> : <span><Check size={14}/> Δεν περνά το χαμηλό όριο</span>}</article>)}</div>
      {forecast.omitted.length ? <details className="forecast-assumptions"><summary>Παραλείψεις λόγω ανεπαρκών στοιχείων ({forecast.omitted.length})</summary><ul>{forecast.omitted.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul></details> : null}
      <div className="forecast-assumption-note"><b>Παραδοχή:</b> Οι ληξιπρόθεσμες προγραμματισμένες κινήσεις υπολογίζονται σήμερα. Οι τεκμηριωμένοι ανεξόφλητοι κύκλοι παγίων περιλαμβάνονται μία φορά, με παραδοχή εξόφλησης σήμερα. Τα άγνωστα ποσά δεν προστίθενται ως βέβαιες χρεώσεις. Δεν προβλέπονται άγνωστες αγορές, μεταβολές εισοδήματος ή συμπεριφορά. Οι εσωτερικές μεταφορές αλλάζουν τους επιμέρους λογαριασμούς αλλά έχουν καθαρή επίδραση 0€ στη συνολική ρευστότητα.</div>
    </section>

    <Button type="button" variant="secondary" className="planning-mobile-disclosure" aria-expanded={mobileDetailsExpanded} onClick={()=>setMobileDetailsExpanded(value=>!value)}>{mobileDetailsExpanded?'Λιγότερες λεπτομέρειες':'Περισσότερες λεπτομέρειες'}</Button>
    <section className={`planning-lower-grid ${mobileDetailsExpanded?'':'mobile-collapsed'}`}><article className="panel surface-raised"><div className="panel-head"><div><span>Επόμενες γνωστές ροές</span><small>Η σειρά που χρησιμοποιεί η προβολή.</small></div></div>{forecast.movements.length ? <div className="forecast-movement-list" data-content-entrance="list">{forecast.movements.slice(0, 8).map((movement) => <div key={movement.id}><span><b>{movement.label}</b><small>{forecastSourceLabel[movement.source]} · {shortDate(movement.date)}</small></span><strong className={movement.portfolioDelta < 0 ? 'negative' : movement.portfolioDelta > 0 ? 'positive' : ''}>{!privacyVisible?'•••••• €':movement.portfolioDelta === 0 ? '0€ καθαρά' : `${movement.portfolioDelta > 0 ? '+' : '−'}${privacyMoney(Math.abs(movement.portfolioDelta))}`}</strong></div>)}</div> : <div className="empty-inline">Δεν υπάρχει γνωστή μελλοντική ροή στον επιλεγμένο ορίζοντα.</div>}</article><article className="panel surface-raised"><div className="panel-head"><div><span>Ιστορικό προγραμματισμένων κινήσεων</span><small>Οι ολοκληρωμένες, παραλειφθείσες και ακυρωμένες κινήσεις διατηρούνται στο ιστορικό.</small></div></div>{history.length ? <div className="scheduled-history-list">{history.slice(0, 8).map((item) => { const lifecycle = scheduledLifecycle(item, asOf); return <div key={item.id}><span><b>{item.note}</b><small>{shortDate(item.dueDate)} · {kindLabel[item.kind]}</small>{item.status==='completed'?<small>{completedScheduledDescription(data,item,asOf)}</small>:null}</span><em className={`scheduled-status ${lifecycle}`}>{lifecycleLabel[lifecycle]}</em><strong>{privacyMoney(item.amount)}</strong></div> })}</div> : <div className="empty-inline">Δεν υπάρχει ιστορικό προγραμματισμένων κινήσεων.</div>}</article></section>

    {draft ? <div className="editor-backdrop" onMouseDown={closeDraft}><section ref={draftRef} className="panel surface-raised editor-dialog planning-editor" role="dialog" aria-busy={saving||undefined} aria-modal="true" aria-labelledby="scheduled-editor-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><span id="scheduled-editor-title">{draft.id ? 'Επεξεργασία προγραμματισμένης' : 'Νέα προγραμματισμένη κίνηση'}</span><small>Το σχέδιο δεν επηρεάζει το πραγματικό υπόλοιπο πριν την ολοκλήρωση.</small></div><IconButton type="button" aria-label="Κλείσιμο" disabled={saving} onClick={closeDraft}><X/></IconButton></div><div className="kind-grid scheduled-kind-grid" inert={saving} role="group" aria-label="Είδος προγραμματισμένης κίνησης"><button type="button" className={draft.kind === 'expense' ? 'active' : ''} aria-pressed={draft.kind === 'expense'} onClick={() => changeKind('expense')}><ArrowDown/><b>Πληρωμή</b><small>Μελλοντικό έξοδο</small></button><button type="button" className={draft.kind === 'income' ? 'active' : ''} aria-pressed={draft.kind === 'income'} onClick={() => changeKind('income')}><ArrowUp/><b>Έσοδο</b><small>Γνωστό μελλοντικό έσοδο</small></button><button type="button" className={draft.kind === 'transfer' ? 'active' : ''} aria-pressed={draft.kind === 'transfer'} onClick={() => changeKind('transfer')}><ArrowLeftRight/><b>Μεταφορά</b><small>Εσωτερική, καθαρά 0€</small></button></div><div className="form-grid" inert={saving}><label><span>Ποσό</span><MoneyInput data-autofocus="true" value={draft.amount} invalid={Boolean(error&&(parseMoneyInputAmount(draft.amount)??0)<=0)} onValueChange={(amount)=>setDraft({...draft,amount})}/></label><label><span>Προγραμματισμένη ημερομηνία</span><AppDateInput value={draft.dueDate} min={draft.id ? undefined : asOf} onChange={(event) => setDraft({ ...draft, dueDate: event.target.value })}/></label>{draft.kind === 'transfer' ? <><label><span>Από</span><AppSelectInput value={draft.fromAccountId} onChange={(event) => setDraft({ ...draft, fromAccountId: event.target.value })}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label><label><span>Προς</span><AppSelectInput value={draft.toAccountId} onChange={(event) => setDraft({ ...draft, toAccountId: event.target.value })}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label></> : <><label><span>Λογαριασμός</span><AppSelectInput value={draft.accountId} onChange={(event) => setDraft({ ...draft, accountId: event.target.value })}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label><label><span>Κατηγορία / υποκατηγορία</span><CategorySelectInput settings={data.state.settings} kind={draftCategoryKind} category={draft.category} subcategory={draft.subcategory} genericOnly aria-label="Κατηγορία ή υποκατηγορία προγραμματισμένης κίνησης" onChange={(selection) => setDraft({ ...draft, category: selection.category, subcategory: selection.subcategory })}/></label></>}<label className="wide"><span>Περιγραφή</span><AppTextInput value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="π.χ. Ετήσια ασφάλεια"/></label></div>{error ? <FormError id="scheduled-editor-error">{error}</FormError> : null}<div className="editor-actions"><Button type="button" variant="secondary" disabled={saving} onClick={closeDraft}>Ακύρωση</Button><Button type="button" variant="primary" disabled={saving||writeUnverified} onClick={()=>void saveDraft()}><Check size={16}/> {saving?'Αποθήκευση…':draft.id ? 'Αποθήκευση αλλαγών' : 'Προσθήκη στο πρόγραμμα'}</Button></div></section></div> : null}

    {complete ? <div className="editor-backdrop" onMouseDown={closeComplete}><section ref={completeRef} className="panel surface-raised editor-dialog completion-dialog" role="dialog" aria-busy={saving||undefined} aria-modal="true" aria-labelledby="scheduled-complete-title" tabIndex={-1} onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><span id="scheduled-complete-title">Ολοκλήρωση πραγματικής κίνησης</span><small>«{complete.note}» · προγραμματισμένο {privacyMoney(complete.amount)} στις {shortDate(complete.dueDate)}</small></div><IconButton type="button" aria-label="Κλείσιμο" disabled={saving} onClick={closeComplete}><X/></IconButton></div><div className="completion-note">Εδώ επιβεβαιώνεις τι έγινε πραγματικά. Μπορείς να αλλάξεις ημερομηνία, ποσό και λογαριασμό χωρίς να αλλάξει το αρχικό scheduled ιστορικό.</div><div className="form-grid" inert={saving}><label><span>Πραγματικό ποσό</span><MoneyInput data-autofocus="true" value={actualAmount} invalid={Boolean(completeError&&(parseMoneyInputAmount(actualAmount)??0)<=0)} onValueChange={setActualAmount}/></label><label><span>Πραγματική ημερομηνία</span><AppDateInput value={actualDate} onChange={(event) => setActualDate(event.target.value)}/></label>{complete.kind === 'transfer' ? <><label><span>Από λογαριασμό</span><AppSelectInput value={actualFrom} onChange={(event) => setActualFrom(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label><label><span>Προς λογαριασμό</span><AppSelectInput value={actualTo} onChange={(event) => setActualTo(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label></> : <label><span>Πραγματικός λογαριασμός</span><AppSelectInput value={actualAccount} onChange={(event) => setActualAccount(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label>}</div>{completeError ? <FormError id="scheduled-complete-error">{completeError}</FormError> : null}<div className="editor-actions"><Button type="button" variant="secondary" disabled={saving} onClick={closeComplete}>Πίσω</Button><Button type="button" variant="primary" disabled={saving||writeUnverified} onClick={()=>void submitComplete()}><Check size={16}/> {saving?"Αποθήκευση…":"Καταχώριση πραγματικής κίνησης"}</Button></div></section></div> : null}
    <ConfirmDialog open={Boolean(lifecycleTarget)} busy={saving} error={lifecycleError} confirmDisabled={writeUnverified} title={lifecycleTarget?.status==='cancelled'?'Ακύρωση προγραμματισμένης;':'Παράλειψη προγραμματισμένης;'} description={lifecycleTarget?`Η κίνηση «${lifecycleTarget.item.note}» θα ${lifecycleTarget.status==='cancelled'?'ακυρωθεί':'σημειωθεί ως παραλειφθείσα'}, θα παραμείνει στο ιστορικό και δεν θα επηρεάσει υπόλοιπα.`:'Η κίνηση θα παραμείνει στο ιστορικό χωρίς επίδραση στα υπόλοιπα.'} confirmLabel={lifecycleTarget?.status==='cancelled'?'Ακύρωση':'Παράλειψη'} cancelLabel="Διατήρηση" tone={lifecycleTarget?.status==='cancelled'?'destructive':'default'} onConfirm={()=>void confirmLifecycle()} onCancel={()=>{if(!saving){setLifecycleTarget(null);setLifecycleError("")}}}/>
  </div>;
}
