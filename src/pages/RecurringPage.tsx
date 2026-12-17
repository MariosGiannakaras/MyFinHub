import { Archive, CalendarClock, Eye, EyeOff, ImagePlus, MoreHorizontal, PauseCircle, Pencil, PlayCircle, Plus, ReceiptText, Trash2, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatedAmount } from '../components/AnimatedAmount';
import { AppDateInput } from '../components/AppDateInput';
import { AppSelectInput } from '../components/AppSelectInput';
import { AppTextInput } from '../components/AppTextInput';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { reviewEventDeletion, type EventDeletionReview } from '../lib/eventDeletionImpact';
import { PageHeader } from '../components/PageHeader';
import { RecurringBrandMark } from '../components/RecurringBrandMark';
import { Surface } from '../components/Surface';
import { CategorySelectInput } from '../components/CategorySelectInput';
import { defaultCategory } from '../lib/categories';
import { FormError } from '../components/FormError';
import { IconButton } from '../components/IconButton';
import { LongTermLoanSummary } from '../components/LongTermLoanSummary';
import { MoneyInput } from '../components/MoneyInput';
import { Tooltip } from '../components/Tooltip';
import { useModalFocus } from '../hooks/useModalFocus';
import { allAccounts } from '../lib/domain';
import { money, shortDate } from '../lib/format';
import { centsToMoney, moneyToCents } from '../lib/money';
import { parseMoneyInputAmount } from '../lib/moneyInput';
import { recurringDraftError } from '../lib/inputSemantics';
import { activeRecurringItems, canDeleteRecurringDefinition, withoutRecurringDefinition, inactiveRecurringItems, recurringAccountChoice, recurringAccountError, recurringMonthlyTotal, recurringPayments, recurringStatus, recurringCycleRemaining, recurringPaymentHistory, recurringPaymentOrder, recurringPaymentGroups, recurringUpcoming, typicalPaymentDay } from '../lib/recurring';
import { recurringPriceAt, recordRecurringPrice } from '../lib/recurringVariable';
import { recurringCadenceLabel } from '../lib/recurringCadence';
import { deleteRecurringServiceAsset, refreshRecurringServiceAssets, uploadRecurringServiceAsset, type RecurringServiceAsset } from '../lib/recurringServiceAssetClient';
import { recurringFinanceWriteDefinitelyRejected } from '../lib/recurringFinanceAssetOutcome';
import { authScopeEpoch, assertCurrentAuthScope } from '../lib/authScopedCache';
import { accountDisplayName } from '../lib/ui';
import { userErrorMessage } from '../lib/userMessage';
import type { FinanceData, RecurringItem, RecurringStatus } from '../types';
import './RecurringCompletion.css';

const paymentGroupLabel={overdue:'Ληξιπρόθεσμες υποχρεώσεις',upcoming:'Επόμενοι κύκλοι',undated:'Χωρίς γνωστή ημερομηνία'} as const;

const ArtworkIntentReview=lazy(()=>import('../components/ArtworkIntentReview'));

const RECURRING_LOGO_ACCEPT='image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg';
const RECURRING_LOGO_MAX_BYTES=2*1024*1024;
const RECURRING_LOGO_TYPES=new Set(['image/png','image/jpeg','image/webp','image/svg+xml']);
function recurringLogoFileError(file:File){
  if(!RECURRING_LOGO_TYPES.has(file.type))return 'Το λογότυπο πρέπει να είναι PNG, JPG, WebP ή SVG.';
  if(file.size<1)return 'Το αρχείο λογοτύπου είναι κενό.';
  if(file.size>RECURRING_LOGO_MAX_BYTES)return 'Το λογότυπο δεν μπορεί να ξεπερνά τα 2 MB.';
  return null;
}

export function RecurringPage({data,asOf,privacyVisible,onPrivacyVisibleChange,commandRecurringId=null,commandRecurringKey=0,financeState,onUpsert,onUpsertDurably,onFinanceDurably,onEditEvent,onDeleteEvent,onOpenLoans,onPayLoan,onPayRecurring}:{data:FinanceData;asOf:string;privacyVisible:boolean;onPrivacyVisibleChange:(visible:boolean)=>void;commandRecurringId?:string|null;commandRecurringKey?:number;financeState?:{saveState:string;savePending:boolean};onUpsert:(item:RecurringItem)=>void;onUpsertDurably:(item:RecurringItem)=>Promise<void>;onFinanceDurably?:(recipe:(current:FinanceData)=>FinanceData)=>Promise<void>;onEditEvent?:(id:string)=>void;onDeleteEvent?:(id:string,expected:EventDeletionReview)=>Promise<void>;onOpenLoans:()=>void;onPayLoan:(loanId:string)=>void;onPayRecurring:(recurringId:string)=>void}){
  const active=activeRecurringItems(data);
  const inactive=inactiveRecurringItems(data);
  const upcoming=useMemo(()=>recurringPaymentOrder(data,asOf),[data,asOf]);
  const monthlyTotal=recurringMonthlyTotal(data,asOf);
  const monthlyPriceUnknown=active.some(item=>recurringPriceAt(item,asOf)===null);
  const currentMonth=asOf.slice(0,7);
  const [historyMonth,setHistoryMonth]=useState(currentMonth);
  const [historyLimit,setHistoryLimit]=useState(24);
  const paidHistory=useMemo(()=>recurringPaymentHistory(data,asOf),[data,asOf]);
  const historyMonths=[...new Set([currentMonth,...paidHistory.map(row=>row.payment.date.slice(0,7))])].sort().reverse();
  const selectedHistoryMonth=historyMonths.includes(historyMonth)?historyMonth:currentMonth;
  const periodHistory=paidHistory.filter(row=>row.payment.date.startsWith(selectedHistoryMonth));
  const paidCents=paidHistory.filter(row=>row.payment.date.startsWith(currentMonth)).reduce((sum,row)=>sum+moneyToCents(row.payment.amount),0);
  const pendingAmounts=upcoming.flatMap(row=>row.nextDate?.startsWith(currentMonth)?[recurringCycleRemaining(data,row.item,row.nextDate,asOf)]:[]);
  const overdueAmounts=upcoming.flatMap(row=>row.overdueDates.map(due=>recurringCycleRemaining(data,row.item,due,asOf)));
  const sumKnown=(amounts:(number|null)[])=>amounts.reduce<number>((sum,value)=>sum+moneyToCents(value??0),0);
  const pendingCents=sumKnown(pendingAmounts),overdueCents=sumKnown(overdueAmounts);
  const pendingUnknown=pendingAmounts.filter(value=>value===null).length,overdueUnknown=overdueAmounts.filter(value=>value===null).length;
  const paymentConfirmed=!financeState||(financeState.saveState==='saved'&&!financeState.savePending);
  const privacyMoney=(amount:number|null)=>amount===null?'Άγνωστο ποσό':privacyVisible?money.format(amount):'••••••\u00a0€';
  const accounts=allAccounts(data).filter(account=>account.kind!=='credit');
  const accountIds=accounts.map(account=>account.id);
  const defaultAccount=recurringAccountChoice(accountIds,data.state.settings.defaultExpenseAccount);
  const [edit,setEdit]=useState<RecurringItem|null>(null);
  const [editAmount,setEditAmount]=useState('');
  const [minText,setMinText]=useState('');
  const [maxText,setMaxText]=useState('');
  const [priceEffectiveDate,setPriceEffectiveDate]=useState(asOf);
  const [editError,setEditError]=useState('');
  const [editBusy,setEditBusy]=useState(false);
  // React state updates after a render; this latch blocks same-turn Save re-entry.
  const editSaveInFlight=useRef(false);
  // Never replay an upload while its finance reference may have committed.
  const [financeReviewRequired,setFinanceReviewRequired]=useState(false);
  const [editLogoFile,setEditLogoFile]=useState<File|null>(null);
  const [editLogoRemoved,setEditLogoRemoved]=useState(false);
  const [recoveredLogoKey,setRecoveredLogoKey]=useState<string|null>(null);
  const logoInput=useRef<HTMLInputElement|null>(null);
  const [message,setMessage]=useState('');
  const [mobileActiveLimit,setMobileActiveLimit]=useState(12);
  const [desktopActiveLimit,setDesktopActiveLimit]=useState(24);
  const [inactiveLimit,setInactiveLimit]=useState(24);
  const [deleteRecurringTarget,setDeleteRecurringTarget]=useState<RecurringItem|null>(null);
  const [deletePaymentId,setDeletePaymentId]=useState<EventDeletionReview|null>(null);
  const deletion=useDurableConfirmation();
  const deleteBusy=deletion.busy;
  const canDeleteRecurring=(item:RecurringItem)=>canDeleteRecurringDefinition(data,item.id);
  const desktopUpcoming=upcoming.slice(0,desktopActiveLimit);

  const visibleInactive=inactive.slice(0,inactiveLimit);
  const focusedRecurringKey=useRef(0);
  useEffect(()=>{
    if(!commandRecurringKey||!commandRecurringId||focusedRecurringKey.current===commandRecurringKey)return;
    const activeIndex=upcoming.findIndex(row=>row.item.id===commandRecurringId);
    const inactiveIndex=inactive.findIndex(item=>item.id===commandRecurringId);
    if(activeIndex<0&&inactiveIndex<0)return;
    if(activeIndex>=0){
      setDesktopActiveLimit(limit=>Math.max(limit,activeIndex+1));
      setMobileActiveLimit(limit=>Math.max(limit,activeIndex+1));
    }
    if(inactiveIndex>=0)setInactiveLimit(limit=>Math.max(limit,inactiveIndex+1));
    const frame=requestAnimationFrame(()=>{
      if(inactiveIndex>=0){
        const history=document.querySelector<HTMLDetailsElement>('[data-inactive-recurring-history]');
        if(history)history.open=true;
      }
      const target=[...document.querySelectorAll<HTMLElement>('[data-command-recurring-id]')]
        .find(node=>node.dataset.commandRecurringId===commandRecurringId&&node.getClientRects().length>0);
      if(target){focusedRecurringKey.current=commandRecurringKey;target.scrollIntoView({block:'center',behavior:'auto'});target.focus({preventScroll:true})}
    });
    return()=>cancelAnimationFrame(frame);
  },[commandRecurringId,commandRecurringKey,desktopActiveLimit,mobileActiveLimit,inactiveLimit]);
  const resetLogoDraft=()=>{setEditLogoFile(null);setEditLogoRemoved(false);setRecoveredLogoKey(null);if(logoInput.current)logoInput.current.value=''};
  const releaseEdit=()=>{setEdit(null);setEditAmount('');setMinText('');setMaxText('');setEditError('');resetLogoDraft()};
  const closeEdit=()=>{if(!editBusy)releaseEdit()};
  const editRef=useModalFocus<HTMLElement>(Boolean(edit),'input',closeEdit);
  // On a scrollable phone dialog, a rejected save must expose its actual error.
  // The shared FormError already announces it to assistive technology.
  useEffect(()=>{
    if(!editError)return;
    const frame=requestAnimationFrame(()=>{
      document.getElementById('recurring-editor-error')?.scrollIntoView({block:'center',behavior:'auto'});
    });
    return()=>cancelAnimationFrame(frame);
  },[editError]);
  const startNew=()=>{setPriceEffectiveDate(asOf);resetLogoDraft();setEditError(financeReviewRequired?'Η προηγούμενη αποθήκευση δεν επιβεβαιώθηκε. Ανανέωσε την εφαρμογή πριν συνεχίσεις.':'');setEditAmount('');setMinText('');setMaxText('');setEdit({id:`rec-${Date.now()}`,name:'',amount:0,day:null,firstExpectedDate:asOf,endDate:null,accountId:defaultAccount,category:defaultCategory(data.state.settings,'expense'),active:true,status:'active',source:'user',recurrenceUnit:'month',recurrenceInterval:1})};
  const startEdit=(item:RecurringItem)=>{setPriceEffectiveDate(item.priceHistory?.at(-1)?.effectiveDate??asOf);resetLogoDraft();setEditError(financeReviewRequired?'Η προηγούμενη αποθήκευση δεν επιβεβαιώθηκε. Ανανέωσε την εφαρμογή πριν συνεχίσεις.':'');setEditAmount(item.amount>0?String(item.amount).replace('.',','):'');setMinText(item.estimateMin===undefined?'':String(item.estimateMin));setMaxText(item.estimateMax===undefined?'':String(item.estimateMax));setEdit({...item,endDate:item.endDate??null,status:recurringStatus(item)})};
  const selectLogo=(file?:File)=>{if(!file)return;const error=recurringLogoFileError(file);if(error){setEditError(error);if(logoInput.current)logoInput.current.value='';return}setEditLogoFile(file);setEditLogoRemoved(false);setRecoveredLogoKey(null);setEditError('')};
  const removeLogo=()=>{setEditLogoFile(null);setEditLogoRemoved(true);setRecoveredLogoKey(null);if(logoInput.current)logoInput.current.value=''};
  const save=async()=>{
    if(!edit||editBusy||editSaveInFlight.current||financeReviewRequired)return;
    // Check the finance queue BEFORE uploading independently stored binary data.
    if(financeState&&(financeState.saveState!=='saved'||financeState.savePending)){setEditError('Υπάρχει εκκρεμής ή μη επιβεβαιωμένη οικονομική αλλαγή. Ανανέωσε την αποθηκευμένη κατάσταση πριν ανεβάσεις εικόνα.');return}
    const amount=parseMoneyInputAmount(editAmount);
    const min=edit.amountMode==='variable'&&minText.trim()?parseMoneyInputAmount(minText):undefined;
    const max=edit.amountMode==='variable'&&maxText.trim()?parseMoneyInputAmount(maxText):undefined;
    if(amount===null||amount<=0||min===null||max===null){setEditError('Συμπλήρωσε έγκυρα ποσά σε ευρώ και λεπτά.');return}
    let base:RecurringItem={...edit,amount,estimateMin:min,estimateMax:max,recurrenceUnit:edit.recurrenceUnit??'month',recurrenceInterval:edit.recurrenceInterval??1,active:(edit.status??'active')==='active'};
    const error=recurringDraftError(base)??recurringAccountError(accountIds,base.accountId);
    if(error){setEditError(error);return}
    try{base=recordRecurringPrice(base,[...active,...inactive].find(item=>item.id===base.id),priceEffectiveDate,asOf)}
    catch(reason){setEditError(userErrorMessage(reason,'Μη έγκυρη αλλαγή τιμής.'));return}
    const scope=authScopeEpoch();
    editSaveInFlight.current=true;
    setEditBusy(true);setEditError('');
    let uploaded:RecurringServiceAsset|null=null;
    let persisted=false,financeDispatched=false;
    const oldKey=base.logoAssetKey;
    try{
      assertCurrentAuthScope(scope);
      let logoAssetKey=editLogoRemoved?undefined:recoveredLogoKey??oldKey;
      if(editLogoFile){
        uploaded=await uploadRecurringServiceAsset({recurringId:base.id,file:editLogoFile});
        assertCurrentAuthScope(scope);
        logoAssetKey=uploaded.assetKey;
      }
      const normalized:RecurringItem={...base,logoAssetKey:logoAssetKey||undefined};
      // The editor must not close or report success until this exact finance
      // mutation is persisted with its matching revision and history cursor.
      assertCurrentAuthScope(scope);
      financeDispatched=true;
      await onUpsertDurably(normalized);
      persisted=true;
      assertCurrentAuthScope(scope);
      let cleanupWarning='';
      const oldKeyStillShared=Boolean(oldKey&&[...active,...inactive].some(item=>item.id!==base.id&&item.logoAssetKey===oldKey));
      if(oldKey&&oldKey!==normalized.logoAssetKey&&!oldKeyStillShared){
        try{await deleteRecurringServiceAsset(oldKey)}
        catch{cleanupWarning=' Το προηγούμενο λογότυπο δεν ήταν δυνατό να αποδεσμευτεί· η οικονομική αλλαγή έχει αποθηκευτεί.'}
      }
      if(scope!==authScopeEpoch())return;
      releaseEdit();
      // True server-acknowledged top progress is the sole routine save feedback.
      // Only preserve action status when a logo cleanup issue needs attention.
      setMessage(cleanupWarning.trim());
    }catch(reason){
      // A retired editor must not dispatch compensating deletion with a newer cookie.
      if(scope!==authScopeEpoch())return;
      let cleanupWarning='';
      if(financeDispatched&&!persisted&&!recurringFinanceWriteDefinitelyRejected(reason))setFinanceReviewRequired(true);
      if(uploaded&&!persisted){
        if(recurringFinanceWriteDefinitelyRejected(reason)){
          // The finance server rejected this stale revision before committing.
          try{await deleteRecurringServiceAsset(uploaded.assetKey)}
          catch{cleanupWarning=' Η απομάκρυνση της νέας μη χρησιμοποιούμενης εικόνας απέτυχε· απαιτείται έλεγχος.'}
        }else{
          // A missing response or post-commit history mismatch is not rollback proof.
          setFinanceReviewRequired(true);
          cleanupWarning=' Η οικονομική εγγραφή ίσως αποθηκεύτηκε. Η εικόνα διατηρήθηκε για ασφάλεια· ανανέωσε την εφαρμογή και έλεγξε την εγγραφή πριν συνεχίσεις.';
        }
      }
      if(scope!==authScopeEpoch())return;
      setEditError(userErrorMessage(reason,'Η αποθήκευση του παγίου δεν επιβεβαιώθηκε. Επαναφόρτωσε την τελευταία αποθηκευμένη έκδοση πριν συνεχίσεις.')+cleanupWarning);
    }finally{editSaveInFlight.current=false;setEditBusy(false)}
  };
  const setLifecycle=(item:RecurringItem,status:RecurringStatus)=>onUpsert({...item,status,active:status==='active'});
  const startPay=(item:RecurringItem)=>onPayRecurring(item.id);
  const confirmDeleteRecurring=async()=>{
    if(!deleteRecurringTarget||!onFinanceDurably||deleteBusy)return;
    setMessage('');
    const id=deleteRecurringTarget.id;
    if(await deletion.run(()=>onFinanceDurably(c=>withoutRecurringDefinition(c,id)),'Δεν ήταν δυνατή η διαγραφή του παγίου.')){
      if(edit?.id===id)releaseEdit();setDeleteRecurringTarget(null);setMessage('Το πάγιο διαγράφηκε.');
    }
  };
  const confirmDeletePayment=async()=>{
    if(!deletePaymentId||!onDeleteEvent||deleteBusy)return;
    setMessage('');
    if(await deletion.run(async()=>{await onDeleteEvent(deletePaymentId.id,deletePaymentId)},'Δεν ήταν δυνατή η διαγραφή της πληρωμής.')){
      setDeletePaymentId(null);setMessage('Η πληρωμή παγίου διαγράφηκε.');
    }
  };
  const mobileUpcoming=upcoming.slice(0,mobileActiveLimit);
  const nextPayment=recurringUpcoming(data,asOf)[0]??null;
  const editHasLogo=Boolean(edit&&(editLogoFile||(!editLogoRemoved&&(recoveredLogoKey||edit.logoAssetKey))));

  return <div className="page-stack recurring-approved-page page-stack--focused" data-compact-workspace>
    <PageHeader className="recurring-approved-heading" eyebrow="ΠΑΓΙΑ & ΣΥΝΔΡΟΜΕΣ" title={<>Πάγια<span className="sr-only"> & Συνδρομές</span></>} description={<p>Διαχειριστείτε τις επαναλαμβανόμενες πληρωμές σας και παρακολουθήστε τις επόμενες υποχρεώσεις.</p>} actions={<><Button type="button" variant="secondary" className="privacy-toggle" aria-pressed={privacyVisible} onClick={()=>onPrivacyVisibleChange(!privacyVisible)}>{privacyVisible?<EyeOff size={16}/>:<Eye size={16}/>} {privacyVisible?'Απόκρυψη ποσών':'Εμφάνιση ποσών'}</Button><Button type="button" variant="primary" onClick={startNew}><Plus size={17}/> Νέο πάγιο</Button></>}/>

    <section className="recurring-summary-grid" data-content-entrance="grid" aria-label="Σύνοψη παγίων">
      <Surface as="article" variant="flat" className="recurring-summary-card"><span className="recurring-summary-icon"><ReceiptText size={24}/></span><div><span>Μηνιαίο ισοδύναμο ενεργών{monthlyPriceUnknown?' · γνωστό μέρος':''}</span><b>{privacyVisible?<AnimatedAmount value={monthlyTotal}/>:'••••••\u00a0€'}</b><small>{active.length} ενεργά πάγια / συνδρομές με την πραγματική περιοδικότητά τους{active.some(item=>recurringPriceAt(item,asOf)?.amountMode==='variable')?' · περιλαμβάνει ρητές εκτιμήσεις':''}</small></div></Surface>
      <Surface as="article" variant="flat" className="recurring-summary-card"><span className="recurring-summary-icon recurring-summary-icon-next"><CalendarClock size={24}/></span><div><span>Επόμενη εκτιμώμενη πληρωμή</span><b>{nextPayment?.nextDate?shortDate(nextPayment.nextDate):'—'}</b><small>{nextPayment?`${nextPayment.item.name} · ${privacyMoney(nextPayment.nextDate?recurringCycleRemaining(data,nextPayment.item,nextPayment.nextDate,asOf):recurringPriceAt(nextPayment.item,asOf)?.amount??null)}${recurringPriceAt(nextPayment.item,nextPayment.nextDate??asOf)?.amountMode==='variable'?' (εκτίμηση)':''}`:'Δεν υπάρχει προγραμματισμένη ημερομηνία'}</small></div></Surface>
    </section>

    <section className="panel surface-flat recurring-cycle-overview" aria-label="Πληρωμές και εκκρεμότητες μήνα">
      <div className="panel-head"><div><span>Πληρωμές &amp; εκκρεμότητες · {currentMonth}</span><small>Καταχωρισμένα ποσά χωριστά από τις εκτιμώμενες ανάγκες. Τα ληξιπρόθεσμα μπορεί να αφορούν προηγούμενο μήνα.</small></div></div>
      {!paymentConfirmed?<p role="status">Υπάρχουν μη επιβεβαιωμένες αλλαγές. Τα στοιχεία πληρωμών χρειάζονται επιβεβαίωση.</p>:null}
      <div className="recurring-cycle-metrics" data-compact-metrics>
        <div className={paymentConfirmed?'recurring-paid':undefined}><small>{paymentConfirmed?'Πληρώθηκαν':'Καταχωρίσεις προς επιβεβαίωση'}</small><b>{privacyMoney(centsToMoney(paidCents))}</b></div>
        <div className="recurring-pending"><small>Προς πληρωμή · μήνας{pendingUnknown?' · γνωστό μέρος':''}</small><b>{privacyMoney(centsToMoney(pendingCents))}</b></div>
        <div className="recurring-overdue"><small>Ληξιπρόθεσμα · εκτίμηση{overdueUnknown?' · γνωστό μέρος':''}</small><b>{privacyMoney(centsToMoney(overdueCents))}</b></div>
        <div><small>Απομένουν · εκτίμηση{pendingUnknown||overdueUnknown?' · γνωστό μέρος':''}</small><b>{privacyMoney(centsToMoney(pendingCents+overdueCents))}</b></div>
      </div>
      {pendingUnknown||overdueUnknown?<p role="note">{pendingUnknown+overdueUnknown} κύκλοι με άγνωστο υπολειπόμενο ποσό δεν περιλαμβάνονται στα σύνολα.</p>:null}
    </section>

    {message?<div className="action-status" role="status" aria-live="polite">{message}</div>:null}

    <div className="recurring-wide-split">
      <div className="recurring-primary">
    <section className="panel surface-raised recurring-active-workspace" data-recurring-active-workspace data-active-recurring data-payment-unverified={!paymentConfirmed||undefined}>
      <div className="panel-head recurring-active-heading"><div><span>Ενεργά</span><small>Κατά ημερομηνία πληρωμής, από την παλαιότερη εκκρεμότητα. Η τελευταία πραγματική πληρωμή εμφανίζεται χωριστά.</small></div></div>
      {upcoming.length?<>
        <div className="semantic-table-wrap desktop-finance-table recurring-approved-table-wrap" tabIndex={0} role="region" aria-label="Πίνακας ενεργών παγίων">
          <table className="semantic-table recurring-workspace-table">
            <caption className="sr-only">Ενεργά πάγια και συνδρομές</caption>
            <thead><tr><th scope="col" data-column="item">Πάγιο</th><th scope="col" data-column="next">Κύκλοι &amp; τελευταία πληρωμή</th><th scope="col" data-column="account">Λογαριασμός</th><th scope="col" data-column="amount" className="amount">Ποσό</th><th scope="col" data-column="actions" className="actions">Ενέργειες</th></tr></thead>
            {recurringPaymentGroups(desktopUpcoming).map(group=><tbody key={group.state} data-payment-group={group.state} aria-label={paymentGroupLabel[group.state]} data-content-entrance="table">
              <tr className="recurring-payment-group-heading"><th scope="rowgroup" colSpan={5}>{paymentGroupLabel[group.state]}{!paymentConfirmed?' · προς επιβεβαίωση':''}</th></tr>
              {group.rows.map(({item,nextDate,lastPayment,overdueDate,overdueDates})=>{const typical=typicalPaymentDay(data,item,asOf);const endDate=item.endDate;return <tr key={item.id} data-command-recurring-id={item.id} tabIndex={-1} data-recurring-status="active" data-payment-state={group.state} data-payment-order={overdueDate??nextDate??'9999'}>
                <td><div className="semantic-list-title"><RecurringBrandMark item={item} settings={data.state.settings} size={34}/><div><b>{item.name}</b><small>{item.category} · {recurringCadenceLabel(item)}</small></div></div></td>
                <td>{overdueDates.map(date=><small key={date} className="recurring-overdue">Ληξιπρόθεσμο · {shortDate(date)} · {privacyMoney(recurringCycleRemaining(data,item,date,asOf))}</small>)}<small className={nextDate?'recurring-pending':undefined}>{nextDate?`Προς πληρωμή · ${shortDate(nextDate)} · ${privacyMoney(recurringCycleRemaining(data,item,nextDate,asOf))}`:'Χωρίς γνωστή ημερομηνία'}</small>{lastPayment?<small className={paymentConfirmed&&lastPayment.recurringCycle?.settled!==false?'recurring-paid':undefined}>{paymentConfirmed?(lastPayment.recurringCycle?.settled===false?'Τελευταία μερική πληρωμή':'Τελευταία πληρωμή'):'Πληρωμή προς επιβεβαίωση'} · {shortDate(lastPayment.date)} · {privacyMoney(lastPayment.amount)}</small>:null}<small>{[typical?`Συνήθης ημέρα ${typical}`:'',endDate?`Λήξη/ανανέωση ${shortDate(endDate)}`:''].filter(Boolean).join(' · ')||'Χωρίς πρόσθετα στοιχεία'}</small></td>
                <td><b className="recurring-account-name">{accountDisplayName(data,item.accountId)}</b><small>Προεπιλεγμένος</small></td>
                <td className="amount"><b>{privacyMoney(recurringPriceAt(item,nextDate??asOf)?.amount??null)}</b><small>{recurringPriceAt(item,nextDate??asOf)?.amountMode==='variable'?'Εκτίμηση · όχι πραγματική πληρωμή':'Προεπιλογή κύκλου'}</small></td>
                <td className="actions"><span className="row-actions recurring-actions"><Button type="button" variant="primary" className="pay-action" aria-label={`Πληρωμή ${item.name}`} onClick={()=>startPay(item)}><ReceiptText/><span>Πληρωμή</span></Button><span className="row-actions"><Tooltip label={`Επεξεργασία ${item.name}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία ${item.name}`} onClick={()=>startEdit(item)}><Pencil/></IconButton></Tooltip><Tooltip label={`Παύση ${item.name}`} side="left"><IconButton type="button" aria-label={`Παύση ${item.name}`} onClick={()=>setLifecycle(item,'paused')}><PauseCircle/></IconButton></Tooltip><Tooltip label={`Διακοπή ${item.name}`} side="left"><IconButton type="button" aria-label={`Διακοπή ${item.name}`} onClick={()=>setLifecycle(item,'stopped')}><Archive/></IconButton></Tooltip>{onFinanceDurably&&canDeleteRecurring(item)?<Tooltip label={`Διαγραφή ${item.name}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή ${item.name}`} onClick={()=>{deletion.resetError();setDeleteRecurringTarget(item)}}><Trash2/></IconButton></Tooltip>:null}</span></span></td>
              </tr>})}
            </tbody>)}
          </table>
          {upcoming.length>desktopUpcoming.length?<Button type="button" variant="secondary" className="desktop-recurring-more" onClick={()=>setDesktopActiveLimit(limit=>limit+24)}>Προβολή περισσότερων · {upcoming.length-desktopUpcoming.length} ακόμη</Button>:null}
        </div>
        <div className="mobile-recurring-list" role="list" aria-label="Ενεργά πάγια και συνδρομές σε λίστα">{recurringPaymentGroups(mobileUpcoming).map(group=><div key={group.state} role="group" data-payment-group={group.state} aria-label={paymentGroupLabel[group.state]}><div className="recurring-payment-group-heading" aria-hidden="true">{paymentGroupLabel[group.state]}{!paymentConfirmed?' · προς επιβεβαίωση':''}</div>{group.rows.map(({item,nextDate,lastPayment,overdueDate,overdueDates})=>{const typical=typicalPaymentDay(data,item,asOf);const endDate=item.endDate;return <article className="mobile-recurring-row" role="listitem" data-command-recurring-id={item.id} tabIndex={-1} data-mobile-recurring={item.id} data-recurring-status="active" data-payment-state={group.state} data-payment-order={overdueDate??nextDate??'9999'} key={item.id}><div className="mobile-recurring-head"><div className="semantic-list-title"><RecurringBrandMark item={item} settings={data.state.settings} size={34}/><div><b>{item.name}</b><small>{item.category} · {recurringCadenceLabel(item)}</small></div></div><div className="mobile-recurring-amount"><strong>{privacyMoney(recurringPriceAt(item,nextDate??asOf)?.amount??null)}</strong><small>{recurringPriceAt(item,nextDate??asOf)?.amountMode==='variable'?'Εκτίμηση · όχι πληρωμή':'Προεπιλογή κύκλου'}</small></div></div><div className="mobile-recurring-meta"><span>{overdueDates.map(date=><small key={date} className="recurring-overdue">Ληξιπρόθεσμο · {shortDate(date)} · {privacyMoney(recurringCycleRemaining(data,item,date,asOf))}</small>)}<small className={nextDate?'recurring-pending':undefined}>{nextDate?`Προς πληρωμή · ${shortDate(nextDate)} · ${privacyMoney(recurringCycleRemaining(data,item,nextDate,asOf))}`:'Χωρίς γνωστή ημερομηνία'}</small><small>{recurringCadenceLabel(item)}{typical?` · Συνήθης ημέρα ${typical}`:''}{endDate?` · Λήξη/ανανέωση ${shortDate(endDate)}`:''}</small></span><span><b>{accountDisplayName(data,item.accountId)}</b><small className={lastPayment&&paymentConfirmed&&lastPayment.recurringCycle?.settled!==false?'recurring-paid':undefined}>{lastPayment?`${paymentConfirmed?(lastPayment.recurringCycle?.settled===false?'Τελευταία μερική πληρωμή':'Τελευταία πληρωμή'):'Πληρωμή προς επιβεβαίωση'} · ${shortDate(lastPayment.date)} · ${privacyMoney(lastPayment.amount)}`:'Δεν έχει καταγεγραμμένη πληρωμή'}</small></span></div><div className="mobile-recurring-actions"><Button type="button" variant="primary" className="mobile-pay-action" aria-label={`Πληρωμή ${item.name}`} onClick={()=>startPay(item)}><ReceiptText size={16}/> Πληρωμή</Button><details className="mobile-action-menu"><summary aria-label={`Περισσότερες ενέργειες για ${item.name}`}><MoreHorizontal size={18}/><span className="sr-only">Περισσότερα</span></summary><div><button type="button" onClick={event=>{startEdit(item);(event.currentTarget.closest('details') as HTMLDetailsElement|null)?.removeAttribute('open')}}><Pencil size={15}/> Επεξεργασία</button><button type="button" onClick={event=>{setLifecycle(item,'paused');(event.currentTarget.closest('details') as HTMLDetailsElement|null)?.removeAttribute('open')}}><PauseCircle size={15}/> Παύση</button><button type="button" onClick={event=>{setLifecycle(item,'stopped');(event.currentTarget.closest('details') as HTMLDetailsElement|null)?.removeAttribute('open')}}><Archive size={15}/> Διακοπή</button>{onFinanceDurably&&canDeleteRecurring(item)?<button type="button" className="danger" onClick={event=>{(event.currentTarget.closest('details') as HTMLDetailsElement|null)?.removeAttribute('open');deletion.resetError();setDeleteRecurringTarget(item)}}><Trash2 size={15}/> Διαγραφή</button>:null}</div></details></div></article>})}</div>)}</div>{upcoming.length>mobileUpcoming.length?<Button type="button" variant="secondary" className="mobile-recurring-more" onClick={()=>setMobileActiveLimit(limit=>limit+12)}>Προβολή περισσότερων · {upcoming.length-mobileUpcoming.length} ακόμη</Button>:null}
      </>:<div className="empty-state empty-state--compact">Δεν υπάρχουν ενεργά πάγια.</div>}
    </section>

    <LongTermLoanSummary data={data} asOf={asOf} privacyVisible={privacyVisible} onPayLoan={onPayLoan} onOpenLoans={onOpenLoans}/>

      </div>
      <div className="recurring-history">
    <section className="panel surface-flat recurring-cycle-overview" aria-label="Ιστορικό πληρωμών παγίων">
      <div className="panel-head"><div><span>{paymentConfirmed?'Πραγματικές πληρωμές':'Καταχωρίσεις πληρωμών προς επιβεβαίωση'}</span><small>Κατά ημερομηνία καταχώρισης της πληρωμής, όχι μελλοντικής υποχρέωσης.</small></div></div>
      <label className="filter-label"><span>Μήνας πληρωμής</span><AppSelectInput aria-label="Μήνας πληρωμής" value={selectedHistoryMonth} onChange={event=>{setHistoryMonth(event.target.value);setHistoryLimit(24)}}>{historyMonths.map(month=><option key={month} value={month}>{month}</option>)}</AppSelectInput></label>
      <p>{paymentConfirmed?'Πληρωμές επιλεγμένου μήνα':'Καταχωρίσεις επιλεγμένου μήνα προς επιβεβαίωση'}: <b>{privacyMoney(centsToMoney(periodHistory.reduce((sum,row)=>sum+moneyToCents(row.payment.amount),0)))}</b></p>
      {periodHistory.length?<div className="inactive-recurring-list recurring-paid-history" role="list">{periodHistory.slice(0,historyLimit).map(({item,payment})=><article role="listitem" key={item.id+':'+payment.id} data-recurring-payment-date={payment.date} data-payment-state={!paymentConfirmed?'unverified':payment.recurringCycle?.settled===false?'partial':'paid'}>
        <div className="semantic-list-title"><RecurringBrandMark item={item} settings={data.state.settings} size={34}/><div><b>{item.name}</b><small>{item.category} · {accountDisplayName(data,payment.accountId??item.accountId)}</small></div></div>
        <strong>{privacyMoney(payment.amount)}</strong><span className={paymentConfirmed&&payment.recurringCycle?.settled!==false?'recurring-paid':undefined}>{paymentConfirmed?(payment.recurringCycle?.settled===false?'Μερική πληρωμή':'Πληρώθηκε'):'Προς επιβεβαίωση'} · {shortDate(payment.date)}{payment.recurringCycle?<small> · Κύκλος {shortDate(payment.recurringCycle.dueDate)}</small>:null}</span>
        {(onEditEvent||onDeleteEvent)&&!('origin' in payment&&payment.origin==='legacy')?<span className="row-actions">{onEditEvent?<Tooltip label={`Επεξεργασία πληρωμής ${item.name}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία πληρωμής ${item.name}`} data-event-edit-id={payment.id} onClick={()=>onEditEvent(payment.id)}><Pencil/></IconButton></Tooltip>:null}{onDeleteEvent?<Tooltip label={`Διαγραφή πληρωμής ${item.name}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή πληρωμής ${item.name}`} data-event-delete-id={payment.id} onClick={()=>{deletion.resetError();setDeletePaymentId(reviewEventDeletion(data,payment.id))}}><Trash2/></IconButton></Tooltip>:null}</span>:null}
      </article>)}</div>:<div className="empty-inline empty-state--compact">Δεν υπάρχουν καταγεγραμμένες πληρωμές για αυτόν τον μήνα.</div>}
      {periodHistory.length>historyLimit?<Button type="button" variant="secondary" onClick={()=>setHistoryLimit(limit=>limit+24)}>Προβολή περισσότερων · {periodHistory.length-historyLimit} ακόμη</Button>:null}
    </section>

    <details className={`panel surface-flat inactive-recurring ${inactive.length?'':'is-empty'}`} data-inactive-recurring-history>
      <summary className="panel-head" aria-label={`Παγωμένα και ανενεργά πάγια, ${inactive.length}`}><div><span>Παγωμένα & ανενεργά</span><small>Πάγια που είναι προσωρινά παγωμένα ή ανενεργά.</small></div><strong>{inactive.length}</strong></summary>
      {inactive.length?<><div className="inactive-recurring-list" data-content-entrance="list">{visibleInactive.map(item=><article key={item.id} data-command-recurring-id={item.id} tabIndex={-1} data-recurring-status={recurringStatus(item)}><div className="semantic-list-title"><RecurringBrandMark item={item} settings={data.state.settings} size={34}/><div><b>{item.name}</b><small>{item.category} · {recurringCadenceLabel(item)} · {recurringStatus(item)==='paused'?'Σε παύση':'Σταμάτησε'} · {recurringPayments(data,item.id).length} καταγεγραμμένες πληρωμές{item.endDate?` · Λήξη/ανανέωση ${shortDate(item.endDate!)}`:''}</small></div></div><strong>{privacyMoney(item.amount)} {item.amountMode==='variable'?<small>· εκτίμηση</small>:null}</strong><div className="row-actions"><Tooltip label={`Επεξεργασία ${item.name}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία ${item.name}`} onClick={()=>startEdit(item)}><Pencil/></IconButton></Tooltip><Tooltip label={`Ενεργοποίηση ${item.name}`} side="left"><IconButton type="button" aria-label={`Ενεργοποίηση ${item.name}`} onClick={()=>setLifecycle(item,'active')}><PlayCircle/></IconButton></Tooltip>{onFinanceDurably&&canDeleteRecurring(item)?<Tooltip label={`Διαγραφή ${item.name}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή ${item.name}`} onClick={()=>{deletion.resetError();setDeleteRecurringTarget(item)}}><Trash2/></IconButton></Tooltip>:null}</div></article>)}</div>{inactive.length>visibleInactive.length?<Button type="button" variant="secondary" className="inactive-recurring-more" onClick={()=>setInactiveLimit(limit=>limit+24)}>Προβολή περισσότερων · {inactive.length-visibleInactive.length} ακόμη</Button>:null}</>:<div className="empty-inline">Δεν υπάρχουν ανενεργές συνδρομές ή πάγια.</div>}
    </details>
      </div>
    </div>

    {edit?<div className="editor-backdrop" onMouseDown={closeEdit}><input ref={logoInput} type="file" accept={RECURRING_LOGO_ACCEPT} hidden onChange={event=>selectLogo(event.target.files?.[0])}/><section ref={editRef} className="panel surface-raised editor-dialog recurring-editor-dialog" role="dialog" aria-modal="true" aria-busy={editBusy} aria-labelledby="recurring-editor-title" aria-describedby={editError?'recurring-editor-error':undefined} tabIndex={-1} onMouseDown={event=>event.stopPropagation()}><div className="panel-head"><div><span id="recurring-editor-title">{active.some(item=>item.id===edit.id)||inactive.some(item=>item.id===edit.id)?'Επεξεργασία παγίου':'Νέο πάγιο'}</span><small>Το ποσό και ο λογαριασμός είναι προεπιλογές. Η πραγματική πληρωμή μπορεί να αλλάξει κάθε φορά.</small></div><IconButton type="button" aria-label="Κλείσιμο επεξεργασίας παγίου" disabled={editBusy} onClick={closeEdit}><X/></IconButton></div>{editError?<FormError id="recurring-editor-error">{editError}</FormError>:null}<div className="settings-form editor-grid"><label><span>Όνομα</span><AppTextInput value={edit.name} invalid={Boolean(editError&&!edit.name.trim())} aria-describedby={editError&&!edit.name.trim()?'recurring-editor-error':undefined} onChange={event=>setEdit({...edit,name:event.target.value})}/></label><label><span>Τύπος ποσού</span><AppSelectInput value={edit.amountMode??'fixed'} onChange={event=>{setMinText('');setMaxText('');setEdit({...edit,amountMode:event.target.value as 'fixed'|'variable',estimateMin:undefined,estimateMax:undefined})}}><option value="fixed">Σταθερό ποσό</option><option value="variable">Μεταβλητό · εκτίμηση</option></AppSelectInput></label>
  <label><span>{edit.amountMode==='variable'?'Εκτιμώμενο ποσό (€)':'Προκαθορισμένο ποσό (€)'}</span><MoneyInput value={editAmount} onValueChange={setEditAmount} invalid={Boolean(editError&&(parseMoneyInputAmount(editAmount)??0)<=0)} placeholder="0,00"/></label>
  {edit.amountMode==='variable'?<>
    <label><span>Κατώτερη εκτίμηση (€) · προαιρετική</span><MoneyInput value={minText} onValueChange={setMinText} invalid={Boolean(editError&&minText.trim()&&parseMoneyInputAmount(minText)===null)}/></label>
    <label><span>Ανώτερη εκτίμηση (€) · προαιρετική</span><MoneyInput value={maxText} onValueChange={setMaxText} invalid={Boolean(editError&&maxText.trim()&&parseMoneyInputAmount(maxText)===null)}/></label>
    <p className="logic-note compact wide" data-variable-recurring-explainer>Η εκτίμηση και το εύρος δεν δημιουργούν δαπάνη. Όταν πληρώσεις, μπορείς να καταχωρίσεις το ακριβές πραγματικό ποσό ανεξάρτητα από την εκτίμηση.</p>
  </>:null}
  <label><span>Ισχύς τιμής από</span><AppDateInput aria-label="Ισχύς τιμής από" value={priceEffectiveDate} onChange={event=>{const effectiveDate=event.target.value;setPriceEffectiveDate(effectiveDate);const point=edit.priceHistory?.find(entry=>entry.effectiveDate===effectiveDate);if(point){setEditAmount(String(point.amount));setMinText(point.estimateMin===undefined?'':String(point.estimateMin));setMaxText(point.estimateMax===undefined?'':String(point.estimateMax));setEdit({...edit,amount:point.amount,amountMode:point.amountMode,estimateMin:point.estimateMin,estimateMax:point.estimateMax})}}}/></label>
  <div className="wide"><small>Η τιμή εφαρμόζεται από την ημερομηνία του κύκλου, όχι από την ημερομηνία της πραγματικής πληρωμής. Για διόρθωση παλαιότερης τιμής, επίλεξε την αντίστοιχη ημερομηνία και συμπλήρωσε το τεκμηριωμένο ποσό.</small><details><summary>Ιστορικό τιμών</summary>{edit.priceHistory?.length?<ul>{edit.priceHistory.map(point=><li key={point.effectiveDate} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}><span>{shortDate(point.effectiveDate)} · {privacyMoney(point.amount)} · {point.amountMode==='variable'?'Εκτίμηση':'Σταθερό'}{point.estimateMin!==undefined&&point.estimateMax!==undefined?` · ${privacyMoney(point.estimateMin)} – ${privacyMoney(point.estimateMax)}`:''}</span>{edit.priceHistory!.length>1?<IconButton type="button" aria-label={`Αφαίρεση τιμής ${shortDate(point.effectiveDate)}`} onClick={()=>{const remaining=edit.priceHistory!.filter(entry=>entry.effectiveDate!==point.effectiveDate);const latest=remaining[remaining.length-1];setEdit({...edit,priceHistory:remaining,...(latest&&priceEffectiveDate===point.effectiveDate?{amount:latest.amount,amountMode:latest.amountMode,estimateMin:latest.estimateMin,estimateMax:latest.estimateMax}:{})});if(latest&&priceEffectiveDate===point.effectiveDate){setPriceEffectiveDate(latest.effectiveDate);setEditAmount(String(latest.amount));setMinText(latest.estimateMin===undefined?'':String(latest.estimateMin));setMaxText(latest.estimateMax===undefined?'':String(latest.estimateMax))}}}><Trash2/></IconButton>:null}</li>)}</ul>:<p>Δεν υπάρχουν τεκμηριωμένες παλαιότερες τιμές. Η προεπιλογή δεν αποτελεί ιστορική χρέωση.</p>}</details></div>
  <label><span>Κάθε</span><AppTextInput type="number" min="1" max="120" step="1" value={edit.recurrenceInterval??1} onChange={event=>setEdit({...edit,recurrenceInterval:Number(event.target.value)||1})}/></label><label><span>Μονάδα επανάληψης</span><AppSelectInput value={edit.recurrenceUnit??'month'} onChange={event=>setEdit({...edit,recurrenceUnit:event.target.value as 'month'|'year'})}><option value="month">Μήνα / μήνες</option><option value="year">Χρόνο / χρόνια</option></AppSelectInput></label><label><span>Συνηθισμένη ημέρα μήνα</span><AppTextInput type="number" min="1" max="31" step="1" value={edit.day??''} onChange={event=>setEdit({...edit,day:event.target.value?Number(event.target.value):null})}/></label><label><span>Πρώτη αναμενόμενη ημερομηνία</span><AppDateInput value={edit.firstExpectedDate??''} onChange={event=>setEdit({...edit,firstExpectedDate:event.target.value||null})}/></label><label><span>Λήξη / ανανέωση (προαιρετικά)</span><AppDateInput value={edit.endDate??''} onChange={event=>setEdit({...edit,endDate:event.target.value||null})}/></label><label><span>Προεπιλεγμένος λογαριασμός</span><AppSelectInput value={edit.accountId} onChange={event=>setEdit({...edit,accountId:event.target.value})}>{accounts.map(account=><option key={account.id} value={account.id}>{accountDisplayName(data,account.id)}</option>)}</AppSelectInput></label><label><span>Κατηγορία</span><CategorySelectInput settings={data.state.settings} kind="expense" category={edit.category} subcategory={edit.subcategory} aria-label="Κατηγορία παγίου" onChange={selection=>setEdit({...edit,category:selection.category,subcategory:selection.subcategory||undefined})}/></label><label><span>Κατάσταση</span><AppSelectInput value={edit.status??(edit.active?'active':'stopped')} onChange={event=>setEdit({...edit,status:event.target.value as RecurringStatus,active:event.target.value==='active'})}><option value="active">Ενεργό</option><option value="paused">Σε παύση</option><option value="stopped">Σταμάτησε</option></AppSelectInput></label></div><section className="recurring-logo-editor" aria-labelledby="recurring-logo-title"><div className="recurring-logo-editor-preview">{editLogoFile?<span className="recurring-brand-mark recurring-brand-local-selection" style={{width:56,height:56,flexBasis:56}} aria-hidden="true" data-recurring-brand-source="local-selection"><ImagePlus size={24}/></span>:<RecurringBrandMark item={editLogoRemoved?{...edit,logoAssetKey:undefined}:recoveredLogoKey?{...edit,logoAssetKey:recoveredLogoKey}:edit} settings={data.state.settings} size={56}/>}<div><b id="recurring-logo-title">Λογότυπο <em>προαιρετικό</em></b><small>{editLogoFile?'Νέο αρχείο επιλεγμένο. Θα ελεγχθεί και θα ανέβει μόνο όταν αποθηκεύσεις.':'PNG, JPG, WebP ή SVG έως 2 MB. Το αρχείο ανεβαίνει μόνο όταν αποθηκεύσεις το πάγιο.'}</small></div></div><div className="recurring-logo-editor-actions"><Button type="button" variant="secondary" disabled={editBusy} onClick={()=>logoInput.current?.click()}><ImagePlus size={16}/> {editHasLogo?'Αλλαγή':'Ανέβασμα'}</Button>{editHasLogo?<Button type="button" variant="ghost" disabled={editBusy} onClick={removeLogo}><Trash2 size={15}/> Αφαίρεση</Button>:null}</div></section><Suspense fallback={null}><ArtworkIntentReview key={edit.id} target={{kind:'recurring',targetId:edit.id}} disabled={editBusy||financeReviewRequired} prepareRecovered={async(assetKey,scope)=>{const catalog=await refreshRecurringServiceAssets(true);assertCurrentAuthScope(scope);if(catalog.error||!catalog.assets.some(asset=>asset.assetKey===assetKey&&asset.recurringId===edit.id))throw new Error('Η εικόνα δεν επιβεβαιώθηκε στον κατάλογο.');return ()=>{setEditLogoFile(null);setEditLogoRemoved(false);setRecoveredLogoKey(assetKey);setEditError('');};}}/></Suspense><div className="editor-actions"><Button type="button" variant="secondary" disabled={editBusy} onClick={closeEdit}>Ακύρωση</Button><Button type="button" variant="primary" disabled={editBusy||financeReviewRequired} onClick={()=>void save()}>{editBusy?'Αποθήκευση…':'Αποθήκευση'}</Button></div></section></div>:null}
    <ConfirmDialog open={Boolean(deleteRecurringTarget)} title={`Οριστική διαγραφή «${deleteRecurringTarget?.name??''}»;`} description="Το πάγιο δεν έχει καταχωρισμένες πληρωμές και θα διαγραφεί οριστικά." confirmLabel="Οριστική διαγραφή" tone="destructive" busy={deleteBusy} error={deletion.error} confirmDisabled={deletion.unverified} onConfirm={()=>void confirmDeleteRecurring()} onCancel={()=>{if(!deleteBusy)setDeleteRecurringTarget(null)}}/>
    <ConfirmDialog open={Boolean(deletePaymentId)} title="Διαγραφή πραγματικής πληρωμής παγίου;" description={'Η πληρωμή θα διαγραφεί από το ιστορικό και θα επανυπολογιστεί η κατάσταση του κύκλου.'+(deletePaymentId?.impact??'')} confirmLabel="Διαγραφή" tone="destructive" busy={deleteBusy} error={deletion.error} confirmDisabled={deletion.unverified} onConfirm={()=>void confirmDeletePayment()} onCancel={()=>{if(!deleteBusy)setDeletePaymentId(null)}}/>
  </div>;
}