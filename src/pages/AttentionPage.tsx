import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Eye,
  EyeOff,
  FileText,
  Landmark,
  ListChecks,
  RefreshCw,
  ReceiptText,
  WalletCards,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { AnimatedAmount } from '../components/AnimatedAmount';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { IconButton } from '../components/IconButton';
import { LegacyConfirmationPanel } from '../components/LegacyConfirmationPanel';
import { Tooltip } from '../components/Tooltip';
import { attentionDismissDecision, attentionSnoozeDate, attentionSnoozeDecision, restoreAttentionDecision, withAttentionDecision, suppressedAttentionItems, visibleAttentionItems, type AttentionItem } from '../lib/attention';
import { shortDate } from '../lib/format';
import { accountDisplayName } from '../lib/ui';
import type { AttentionDecision, FinanceData, ReviewDecision } from '../types';
import './AttentionCompletion.css';
import { userErrorMessage } from '../lib/userMessage';

const actionLabel=(item:AttentionItem)=>item.action==='complete_scheduled'?'Ολοκλήρωση':item.action==='pay_recurring'?'Άνοιγμα παγίου':item.action==='pay_loan'?'Πληρωμή δόσης':item.action==='pay_credit'?'Πληρωμή κάρτας':item.action==='collect_lending'?'Καταγραφή επιστροφής':item.action==='open_budgets'?'Προβολή budgets':item.action==='open_forecast'?'Άνοιγμα πρόβλεψης':item.action==='categorize_transaction'?'Κατηγοριοποίηση':item.action==='review_duplicate'?'Έλεγχος':'Προβολή';
const severityLabel=(severity:AttentionItem['severity'])=>severity==='danger'?'Άμεση προσοχή':severity==='warning'?'Σύντομα':'Ενημέρωση';
const kindLabel=(kind:AttentionItem['kind'])=>kind==='scheduled'?'Σε πρόγραμμα':kind==='recurring'?'Πάγιο':kind==='recurring_expiry'?'Λήξη παγίου':kind==='loan'?'Δόση δανείου':kind==='credit'?'Πιστωτική':kind==='lending'?'Δανεικά / Οφειλές':kind==='forecast'?'Πρόβλεψη':kind==='budget'?'Budget':kind==='account_balance'?'Υπόλοιπο':kind==='duplicate'?'Αντιστοίχιση':'Συναλλαγή';
const sourceLabel=(item:AttentionItem)=>item.kind==='scheduled'?'Προγραμματισμός':item.kind==='recurring'||item.kind==='recurring_expiry'?'Πάγια':item.kind==='loan'?'Δόσεις & Δάνεια':item.kind==='credit'?'Πιστωτική':item.kind==='lending'?'Δανεικά / Οφειλές':item.kind==='forecast'?'Πρόβλεψη 30 ημερών':item.kind==='budget'?'Προϋπολογισμοί':item.kind==='account_balance'?'Λογαριασμοί':'Συναλλαγές';
const itemContext=(data:FinanceData,item:AttentionItem)=>item.accountId?accountDisplayName(data,item.accountId):item.person||sourceLabel(item);
const SeverityIcon=({severity}:{severity:AttentionItem['severity']})=>severity==='danger'?<AlertTriangle/>:severity==='warning'?<Clock3/>:<BellRing/>;
const KindIcon=({kind}:{kind:AttentionItem['kind']})=>kind==='scheduled'?<CalendarClock/>:kind==='recurring'||kind==='recurring_expiry'?<RefreshCw/>:kind==='loan'?<WalletCards/>:kind==='credit'?<ReceiptText/>:kind==='lending'||kind==='account_balance'?<Landmark/>:kind==='forecast'?<CircleAlert/>:kind==='duplicate'?<ListChecks/>:<FileText/>;

function dateContext(asOf:string,dueDate?:string){
  if(!dueDate)return 'Χωρίς ημερομηνία';
  const from=new Date(`${asOf}T12:00:00Z`).getTime();
  const to=new Date(`${dueDate}T12:00:00Z`).getTime();
  const days=Math.round((to-from)/86400000);
  if(days===0)return 'Σήμερα';
  if(days===1)return 'Αύριο';
  if(days>1)return `σε ${days} ημέρες`;
  if(days===-1)return '1 ημέρα πριν';
  return `${Math.abs(days)} ημέρες πριν`;
}

function ApprovedGroup({title,subtitle,tone,items,data,visible,asOf,onAction,onSnooze,onDismiss,decisionBlocked,emptyText}:{
  title:string;
  subtitle:string;
  tone:'danger'|'warning'|'pending'|'notice';
  items:AttentionItem[];
  data:FinanceData;
  visible:boolean;
  asOf:string;
  onAction:(item:AttentionItem)=>void;
  onSnooze:(item:AttentionItem)=>void;
  onDismiss:(item:AttentionItem)=>void;
  decisionBlocked:boolean;
  emptyText:string;
}){
  const [expanded,setExpanded]=useState(false);
  const hasAmounts=items.some(item=>item.amount!==undefined);
  const contextHeading=tone==='danger'||tone==='warning'?'Λογαριασμός':'Σχετικά';
  const rowsId=`attention-${tone}-rows`;
  const canExpand=items.length>4;
  const visibleItems=expanded?items:items.slice(0,4);
  return <section className={`attention-approved-group ${tone} ${items.length?'':'is-empty'}`.trim()} aria-labelledby={`attention-${tone}-title`}>
    <header className="attention-approved-group-head">
      <div className="attention-approved-group-title">
        <span className="attention-approved-group-icon" aria-hidden="true">{tone==='danger'?<AlertTriangle/>:tone==='warning'?<Clock3/>:tone==='pending'?<ListChecks/>:<BellRing/>}</span>
        <div><h2 id={`attention-${tone}-title`}>{title} ({items.length})</h2><p>{subtitle}</p></div>
      </div>
      {canExpand?<Button type="button" variant="ghost" className="attention-approved-group-link" aria-expanded={expanded} aria-controls={rowsId} onClick={()=>setExpanded(value=>!value)}>{expanded?'Σύμπτυξη':`Προβολή όλων (${items.length})`} <ArrowRight/></Button>:<span className="attention-approved-group-count" aria-label={`${items.length} στοιχεία`}>{items.length}</span>}
    </header>
    {items.length?<div className={`attention-approved-table-head ${hasAmounts?'has-amount':'no-amount'}`} aria-hidden="true"><span>Τύπος</span><span>Περιγραφή</span><span>{contextHeading}</span>{hasAmounts?<span>Ποσό</span>:null}<span>Ημερομηνία</span><span>Ενέργειες</span></div>:null}
    {items.length?<div id={rowsId} className="attention-approved-rows" role="list">{visibleItems.map(item=><article role="listitem" className={`attention-row attention-approved-row ${item.severity} ${hasAmounts?'has-amount':'no-amount'}`} data-attention-id={item.id} key={item.id}>
      <div className="attention-approved-kind"><span aria-hidden="true"><KindIcon kind={item.kind}/></span><small>{kindLabel(item.kind)}</small></div>
      <div className="attention-approved-copy"><b className={!visible&&(item.kind==='lending'||item.kind==='credit')?'private-text':''}>{item.title}</b><p>{!visible&&item.kind==='credit'?'Η χρήση της κάρτας χρειάζεται έλεγχο.':item.reason}</p></div>
      <div className={`attention-approved-context ${!visible&&item.kind==='lending'?'private-text':''}`}>{itemContext(data,item)}</div>
      {hasAmounts?<div className="attention-approved-amount">{item.amount!==undefined?<b><AnimatedAmount value={item.amount} hidden={!visible}/></b>:<small>—</small>}</div>:null}
      <div className="attention-approved-date">{item.dueDate?<b>{shortDate(item.dueDate)}</b>:<b>—</b>}<small>{dateContext(asOf,item.dueDate)}</small></div>
      <div className="attention-actions attention-approved-actions"><Button type="button" variant="primary" className="compact" onClick={()=>onAction(item)}>{actionLabel(item)} <ArrowRight size={14}/></Button><Tooltip label={attentionSnoozeDate(item,asOf)?"Προσωρινή αναβολή":"Η αναβολή είναι εκτός ημερολογιακού εύρους"} side="left"><IconButton type="button" variant="quiet" className="attention-approved-icon-action" disabled={decisionBlocked||!attentionSnoozeDate(item,asOf)} aria-label={`Αναβολή ${item.title}`} onClick={()=>onSnooze(item)}><Clock3/></IconButton></Tooltip>{item.severity!=='danger'?<Tooltip label="Απόκρυψη όσο δεν αλλάζει η κατάσταση" side="left"><IconButton type="button" variant="quiet" className="attention-approved-icon-action" disabled={decisionBlocked} aria-label={`Απόκρυψη ${item.title}`} onClick={()=>onDismiss(item)}><XCircle/></IconButton></Tooltip>:null}</div>
    </article>)}</div>:<div className="attention-approved-empty-row"><CheckCircle2/><span>{emptyText}</span></div>}
  </section>;
}

export function AttentionPage({data,asOf,privacyVisible,onPrivacyVisibleChange,onAction,onFinanceDurably,onReviewDecision}:{data:FinanceData;asOf:string;privacyVisible:boolean;onPrivacyVisibleChange:(visible:boolean)=>void;onAction:(item:AttentionItem)=>void;onFinanceDurably:(recipe:(current:FinanceData)=>FinanceData)=>Promise<void>;onReviewDecision:(id:string,decision:ReviewDecision)=>void}){
  const visible=privacyVisible;
  const [message,setMessage]=useState('');
  const [mobileExpanded,setMobileExpanded]=useState(false);
  const items=useMemo(()=>visibleAttentionItems(data,asOf),[data,asOf]);
  const suppressed=useMemo(()=>suppressedAttentionItems(data,asOf),[data,asOf]);
  const mutation=useDurableConfirmation();
  const decisionBlocked=mutation.busy||mutation.unverified;
  const restore=async(id:string,decision:AttentionDecision)=>{
    if(decisionBlocked||mutation.isBusy())return;
    setMessage('');mutation.resetError();
    try{restoreAttentionDecision(data,id,decision)}catch(error){setMessage(userErrorMessage(error,'Η ειδοποίηση έχει αλλάξει.'));return}
    if(await mutation.run(()=>onFinanceDurably(current=>restoreAttentionDecision(current,id,decision)),'Δεν ήταν δυνατή η επαναφορά.'))setMessage('Η ειδοποίηση επανήλθε στις ενεργές εκκρεμότητες.');
  };
  const renderSuppressed=()=>suppressed.length?<details className="panel surface-flat attention-suppressed"><summary>Αναβληθείσες / Κρυμμένες · {suppressed.length}</summary><div className="attention-suppressed-list" aria-busy={mutation.busy}>{suppressed.map(({item,decision})=><div key={item.id} data-suppressed-attention-id={item.id} className="attention-suppressed-row"><span><b>{visible?item.title:kindLabel(item.kind)}</b> · {decision.status==='snoozed'?'Αναβολή':'Απόκρυψη'}</span><Button type="button" variant="secondary" disabled={decisionBlocked} onClick={()=>void restore(item.id,decision)}>Επαναφορά</Button></div>)}</div></details>:null;
  const groups=useMemo(()=>{
    const danger=items.filter(item=>item.severity==='danger');
    const warning=items.filter(item=>item.severity==='warning');
    const info=items.filter(item=>item.severity==='info');
    const notices=info.filter(item=>item.kind==='forecast'||item.kind==='budget');
    const pending=info.filter(item=>item.kind!=='forecast'&&item.kind!=='budget');
    return {danger,warning,pending,notices};
  },[items]);
  const decide=async(item:AttentionItem,kind:'snooze'|'dismiss')=>{
    if(decisionBlocked||mutation.isBusy())return;
    setMessage('');mutation.resetError();
    try{
      const decision=kind==='snooze'?attentionSnoozeDecision(item,asOf):attentionDismissDecision(item);
      const expected=data.state.attentionDecisions?.[item.id];
      const recipe=(current:FinanceData)=>withAttentionDecision(current,asOf,item,decision,expected);
      recipe(data);
      if(await mutation.run(()=>onFinanceDurably(recipe),'Δεν ήταν δυνατή η αλλαγή της υπενθύμισης.'))setMessage(kind==='snooze'?'Η αναβολή αποθηκεύτηκε.':'Η απόκρυψη αποθηκεύτηκε.');
    }catch(reason){setMessage(userErrorMessage(reason,'Δεν ήταν δυνατή η αλλαγή της υπενθύμισης.'))}
  };
  const activate=(item:AttentionItem)=>{
    if(item.action==='open_dashboard'){location.hash='#/dashboard';return}
    if(item.action==='open_recurring'){onAction(item);return}
    if(item.action==='categorize_transaction'||item.action==='review_duplicate'){
      if(item.transactionId&&item.transactionSource){
        try{const url=new URL(location.href);url.searchParams.set('attentionTx',item.transactionId);url.searchParams.set('attentionSource',item.transactionSource);url.hash='#/transactions';history.pushState(history.state,'',url.toString());window.dispatchEvent(new PopStateEvent('popstate'));return}catch{}
      }
      location.hash='#/transactions';return;
    }
    onAction(item);
  };
  const counts={danger:groups.danger.length,warning:groups.warning.length,pending:groups.pending.length,notices:groups.notices.length};
  const activeActionable=items.length;
  const clearHeadline=counts.danger?'Εκκρεμούν επείγοντα θέματα':activeActionable?'Δεν υπάρχουν επείγοντα θέματα':'Όλα υπό έλεγχο!';
  const clearCopy=counts.danger?'Τα γνωστά επείγοντα θέματα εμφανίζονται παραπάνω με τις πραγματικές διαθέσιμες ενέργειες.':activeActionable?`Υπάρχουν ${activeActionable} ενεργά θέματα χαμηλότερης προτεραιότητας παραπάνω.`:'Δεν υπάρχει ενεργό θέμα που να χρειάζεται ενέργεια αυτή τη στιγμή.';
  const mobileItems=mobileExpanded?items:items.slice(0,6);

  return <div className="page-stack attention-page attention-approved-page page-stack--focused">
    <div className="attention-approved-desktop">
      <PageHeader
        className="attention-approved-heading"
        title="Έλεγχος"
        description={<p>Ό,τι χρειάζεται τη ματιά ή την απόφασή σου για τα οικονομικά σου.</p>}
        leading={<span className="attention-approved-heading-icon" aria-hidden="true"><AlertTriangle/></span>}
        trailing={<Button type="button" variant="secondary" className="privacy-toggle" aria-pressed={visible} onClick={()=>onPrivacyVisibleChange(!visible)}>{visible?<EyeOff size={17}/>:<Eye size={17}/>} {visible?'Απόκρυψη ποσών':'Εμφάνιση ποσών'}</Button>}
      />

      <section className="attention-approved-summary-grid" data-content-entrance="grid" aria-label="Σύνοψη εκκρεμοτήτων">
        <article className="attention-approved-summary-card danger"><span><AlertTriangle/></span><div><small>Επείγοντα</small><b>{counts.danger}</b><em>Άμεση ενέργεια</em></div></article>
        <article className="attention-approved-summary-card warning"><span><Clock3/></span><div><small>Σύντομα</small><b>{counts.warning}</b><em>Τις επόμενες 7 ημέρες</em></div></article>
        <article className="attention-approved-summary-card pending"><span><ListChecks/></span><div><small>Εκκρεμότητες</small><b>{counts.pending}</b><em>Σε αναμονή</em></div></article>
        <article className="attention-approved-summary-card notice"><span><BellRing/></span><div><small>Ενημερώσεις</small><b>{counts.notices}</b><em>Πληροφοριακά</em></div></article>
      </section>

      {message||mutation.error?<div className="action-status" role={mutation.error?"alert":"status"} aria-live="polite">{mutation.error||message}</div>:null}

      <ApprovedGroup title="Επείγοντα" subtitle="Άμεσα θέματα που απαιτούν την προσοχή σου." tone="danger" items={groups.danger} data={data} visible={visible} asOf={asOf} onAction={activate} decisionBlocked={decisionBlocked} onSnooze={item=>decide(item,'snooze')} onDismiss={item=>decide(item,'dismiss')} emptyText="Δεν υπάρχουν επείγοντα θέματα αυτή τη στιγμή."/>
      <ApprovedGroup title="Σύντομα" subtitle="Θέματα που χρειάζονται προγραμματισμό τις επόμενες ημέρες." tone="warning" items={groups.warning} data={data} visible={visible} asOf={asOf} onAction={activate} decisionBlocked={decisionBlocked} onSnooze={item=>decide(item,'snooze')} onDismiss={item=>decide(item,'dismiss')} emptyText="Δεν υπάρχει κάτι που λήγει σύντομα."/>
      <ApprovedGroup title="Εκκρεμότητες" subtitle="Γνωστές ενέργειες χαμηλότερης προτεραιότητας που παραμένουν ενεργές." tone="pending" items={groups.pending} data={data} visible={visible} asOf={asOf} onAction={activate} decisionBlocked={decisionBlocked} onSnooze={item=>decide(item,'snooze')} onDismiss={item=>decide(item,'dismiss')} emptyText="Δεν υπάρχουν άλλες ενεργές εκκρεμότητες."/>
      <ApprovedGroup title="Ενημερώσεις" subtitle="Πληροφοριακά σήματα από τα αποθηκευμένα δεδομένα και τις ντετερμινιστικές προβλέψεις." tone="notice" items={groups.notices} data={data} visible={visible} asOf={asOf} onAction={activate} decisionBlocked={decisionBlocked} onSnooze={item=>decide(item,'snooze')} onDismiss={item=>decide(item,'dismiss')} emptyText="Δεν υπάρχουν ξεχωριστές πληροφοριακές ενημερώσεις αυτή τη στιγμή."/>

      <section className="attention-approved-shortcuts" aria-labelledby="attention-shortcuts-title">
        <header><span aria-hidden="true">↯</span><div><h2 id="attention-shortcuts-title">Χρήσιμες ενέργειες</h2><p>Συντομεύσεις για γρήγορη διαχείριση.</p></div></header>
        <div className="attention-approved-shortcut-grid" data-content-entrance="grid">
          <a href="#/recurring"><span><ReceiptText/></span><b>Εξόφληση παγίων</b><small>Δες όλα τα πάγια</small><em>Πάγια <ArrowRight/></em></a>
          <a href="#/planning"><span><CalendarClock/></span><b>Προγραμματισμένες κινήσεις</b><small>Διαχείριση μελλοντικών πληρωμών</small><em>Προγραμματισμός <ArrowRight/></em></a>
          <a href="#/loans"><span><WalletCards/></span><b>Στοιχεία δανείων</b><small>Έλεγχος δόσεων και υπολοίπων</small><em>Δόσεις &amp; Δάνεια <ArrowRight/></em></a>
          <a href="#/transactions"><span><ListChecks/></span><b>Συναλλαγές</b><small>Έλεγχος και κατηγοριοποίηση</small><em>Συναλλαγές <ArrowRight/></em></a>
        </div>
      </section>

      <section className={`attention-approved-all-clear ${counts.danger?'has-urgent':activeActionable?'has-active':'is-clear'}`} id="attention-how-it-works">
        <div className="attention-approved-clear-head">{counts.danger?<AlertTriangle/>:activeActionable?<CircleAlert/>:<CheckCircle2/>}<div><b>{clearHeadline}</b><span>{clearCopy}</span></div></div>
        <div className="attention-approved-tip"><span aria-hidden="true">☼</span><div><b>Συμβουλή</b><small>Η σελίδα βασίζεται σε πραγματικά υπόλοιπα, ημερομηνίες και οφειλές, κατηγοριοποίηση/πιθανά διπλότυπα συναλλαγών, δηλωμένα budgets και ντετερμινιστική πρόβλεψη. Δεν εμφανίζει εικονική κατάσταση τραπεζικού συγχρονισμού.</small></div><a href="#/dashboard">Επιστροφή στην επισκόπηση <ArrowRight/></a></div>
      </section>

      <LegacyConfirmationPanel data={data} privacyVisible={visible} onDecision={onReviewDecision} idPrefix="desktop-confirmation"/>
      {renderSuppressed()}
    </div>

    <div className="attention-canonical-mobile">
      <PageHeader eyebrow="ΕΛΕΓΧΟΣ" title="Έλεγχος" description={<p>Εκκρεμότητες και κινήσεις που χρειάζονται τη δική σου ματιά. Το MyFinHub δεν αλλάζει οικονομικά δεδομένα χωρίς δική σου ενέργεια.</p>} trailing={<Button type="button" variant="secondary" className="privacy-toggle" aria-pressed={visible} onClick={()=>onPrivacyVisibleChange(!visible)}>{visible?<EyeOff size={17}/>:<Eye size={17}/>} {visible?'Απόκρυψη ποσών':'Εμφάνιση ποσών'}</Button>}/>
      <section className="attention-summary-grid" data-content-entrance="grid" aria-label="Σύνοψη εκκρεμοτήτων"><article className="surface-raised danger"><AlertTriangle/><div><span>Άμεση προσοχή</span><b>{items.filter(item=>item.severity==='danger').length}</b><small>Δεν κρύβονται μόνιμα όσο παραμένουν επείγουσες.</small></div></article><article className="surface-raised warning"><Clock3/><div><span>Σύντομα</span><b>{items.filter(item=>item.severity==='warning').length}</b><small>Υποχρεώσεις ή όρια που πλησιάζουν.</small></div></article><article className="surface-raised info"><BellRing/><div><span>Ενημέρωση</span><b>{items.filter(item=>item.severity==='info').length}</b><small>Γνωστές επόμενες ενέργειες χαμηλότερης προτεραιότητας.</small></div></article></section>
      {message||mutation.error?<div className="action-status" role={mutation.error?"alert":"status"} aria-live="polite">{mutation.error||message}</div>:null}
      <section className="panel surface-raised attention-list-panel"><div className="panel-head"><div><span>Ενεργές εκκρεμότητες</span><small>Ταξινομημένες πρώτα κατά σοβαρότητα και μετά κατά ημερομηνία.</small></div><ListChecks size={18}/></div>{items.length?<><div className="attention-list" role="list">{mobileItems.map(item=><article role="listitem" className={`attention-row ${item.severity}`} data-attention-id={item.id} key={item.id}><span className="attention-severity-icon" aria-hidden="true"><SeverityIcon severity={item.severity}/></span><div className="attention-copy"><div className="attention-title-line"><span className={`attention-badge ${item.severity}`}>{severityLabel(item.severity)}</span><b className={!visible&&(item.kind==='lending'||item.kind==='credit')?'private-text':''}>{item.title}</b></div><p>{!visible&&item.kind==='credit'?'Η χρήση της κάρτας χρειάζεται έλεγχο.':item.reason}</p><div className="attention-meta">{item.dueDate?<span><CalendarClock size={14}/> {shortDate(item.dueDate)}</span>:null}{item.amount!==undefined?<span><AnimatedAmount value={item.amount} hidden={!visible}/></span>:null}</div></div><div className="attention-actions"><Button type="button" variant="primary" className="compact" onClick={()=>activate(item)}>{actionLabel(item)}</Button><Tooltip label={attentionSnoozeDate(item,asOf)?"Προσωρινή αναβολή":"Η αναβολή είναι εκτός ημερολογιακού εύρους"} side="left"><IconButton type="button" disabled={decisionBlocked||!attentionSnoozeDate(item,asOf)} aria-label={`Αναβολή ${item.title}`} onClick={()=>decide(item,'snooze')}><Clock3/></IconButton></Tooltip>{item.severity!=='danger'?<Tooltip label="Απόκρυψη όσο δεν αλλάζει η κατάσταση" side="left"><IconButton type="button" disabled={decisionBlocked} aria-label={`Απόκρυψη ${item.title}`} onClick={()=>decide(item,'dismiss')}><XCircle/></IconButton></Tooltip>:null}</div></article>)}</div>{items.length>6?<Button type="button" variant="secondary" className="attention-mobile-more" aria-expanded={mobileExpanded} onClick={()=>setMobileExpanded(value=>!value)}>{mobileExpanded?'Προβολή λιγότερων':`Προβολή όλων (${items.length})`}</Button>:null}</>:<div className="attention-empty"><CheckCircle2/><div><b>Δεν υπάρχει κάτι που χρειάζεται άμεση ενέργεια.</b><span>Το MyFinHub θα εμφανίσει εδώ γνωστές υποχρεώσεις, πραγματικά χαμηλά υπόλοιπα, κινήσεις προς κατηγοριοποίηση ή έλεγχο και προβλεπόμενους κινδύνους όταν προκύψουν από τα δεδομένα σου.</span></div></div>}</section>
      <section className="forecast-assumption-note"><b>Πώς λειτουργεί:</b> η λίστα βασίζεται μόνο σε αποθηκευμένα και υπολογίσιμα στοιχεία του MyFinHub. Δεν δημιουργούνται εικονικές ειδοποιήσεις συγχρονισμού τράπεζας όταν δεν υπάρχει πραγματική πηγή συγχρονισμού.</section>
      <LegacyConfirmationPanel data={data} privacyVisible={visible} onDecision={onReviewDecision} idPrefix="mobile-confirmation"/>
      {renderSuppressed()}
    </div>
  </div>;
}