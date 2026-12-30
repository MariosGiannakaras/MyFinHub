import { ArrowDownUp, CheckCircle2, HandCoins, Info, Landmark, Pencil, Plus, Scale, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatedAmount, StaticAmount } from '../components/AnimatedAmount';
import { AppDateInput } from '../components/AppDateInput';
import { AppSelectInput } from '../components/AppSelectInput';
import { AppTextInput } from '../components/AppTextInput';
import { Button } from '../components/Button';
import { CategorySelectInput } from '../components/CategorySelectInput';
import { PageHeader } from '../components/PageHeader';
import { MoneyVisibilityToggle } from '../components/MoneyVisibilityToggle';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { reviewEventDeletion, type EventDeletionReview } from '../lib/eventDeletionImpact';
import { FormError } from '../components/FormError';
import { IconButton } from '../components/IconButton';
import { MoneyInput } from '../components/MoneyInput';
import { SortDirectionControl, type SortDirection } from '../components/SortDirectionControl';
import { Tooltip } from '../components/Tooltip';
import { useModalFocus } from '../hooks/useModalFocus';
import { allAccounts, createEvent } from '../lib/domain';
import { isSavingsAccount } from '../lib/accountSelection';
import { money, shortDate } from '../lib/format';
import { economicColor } from '../lib/financeIcons';
import { preserveLoanLegacyBaseline } from '../lib/loanLegacyBaseline';
import { parseMoneyInputAmount, parseReviewedMoneyInput } from '../lib/moneyInput';
import { isLoanPrincipalBaseline } from '../lib/loanPrincipalEvidence';
import { financeWriteDefinitelyRejected, FINANCE_RECEIPT_UNVERIFIED } from '../lib/financeWriteOutcome';
import { userErrorMessage } from '../lib/userMessage';
import { assertExplicitLoanMetadataChange, canDeleteCustomLoan, evidencedLoanPrincipal, isExternalLoanLiability, isLongTermLoan, isSelfLoan, loanOutstanding, loanPaidCount, loanPaidAmount, loanUndatedPaidBaseline, loanPaymentEvents, loanRemainingInstallments, loanVisualInstallmentProgress, typicalLoanPaymentDay, withoutCustomLoan } from '../lib/loans';
import { accountDisplayName } from '../lib/ui';
import type { FinanceData, FinanceEvent, Loan, LoanKind } from '../types';

type SortKey='remaining'|'name'|'amount'|'next';
const loanKindLabel=(loan:Loan)=>isSelfLoan(loan)?'ΒΟΗΘΕΙΑ · δάνειο από εμένα':loan.kind==='loan'?'Δάνειο':'Αγορά σε δόσεις';

export function LoansPage({data,asOf,privacyVisible,onPrivacyVisibleChange,commandLoanId=null,commandLoanKey=0,onUpsertLoan,onUpsertLoanDurably,onCreateSelfLoan,onPayLoan,onFinanceDurably,onEditEvent,onDeleteEvent}:{data:FinanceData;asOf:string;privacyVisible:boolean;onPrivacyVisibleChange:(visible:boolean)=>void;commandLoanId?:string|null;commandLoanKey?:number;onUpsertLoan:(loan:Loan)=>void;onUpsertLoanDurably:(loan:Loan,expected:Loan|null)=>Promise<void>;onCreateSelfLoan:(loan:Loan,event:FinanceEvent)=>void;onPayLoan:(loanId:string)=>void;onFinanceDurably?:(recipe:(current:FinanceData)=>FinanceData)=>Promise<void>;onEditEvent?:(id:string)=>void;onDeleteEvent?:(id:string,expected:EventDeletionReview)=>Promise<void>}){
  const loans=useMemo(()=>[...(data.seed.loans??[]).map(loan=>data.state.loanOverrides?.[loan.id]??loan),...(data.state.customLoans??[])],[data]);
  const accounts=allAccounts(data).filter(account=>account.kind!=='credit');
  const savingsAccounts=accounts.filter(isSavingsAccount);
  const selfLoanDestinations=accounts.filter(account=>!isSavingsAccount(account));
  const [sort,setSort]=useState<SortKey>('remaining');
  const [sortDirection,setSortDirection]=useState<SortDirection>('desc');
  const [activeLimit,setActiveLimit]=useState(20);
  const [historyLimit,setHistoryLimit]=useState(20);
  const [deleteLoanTarget,setDeleteLoanTarget]=useState<Loan|null>(null);
  const [deleteEventId,setDeleteEventId]=useState<EventDeletionReview|null>(null);
  const deletion=useDurableConfirmation();
  const actionBusy=deletion.busy;
  const [actionStatus,setActionStatus]=useState('');
  const [edit,setEdit]=useState<Loan|null>(null);
  const [editTotalText,setEditTotalText]=useState('');
  const [editInstallmentText,setEditInstallmentText]=useState('');
  const [editError,setEditError]=useState('');
  const [editOriginal,setEditOriginal]=useState<Loan|null>(null);
  const [principalText,setPrincipalText]=useState('');
  const [principalDate,setPrincipalDate]=useState('');
  const [principalConfirmed,setPrincipalConfirmed]=useState(false);
  const [reverifyPrincipal,setReverifyPrincipal]=useState(false);
  const [principalReason,setPrincipalReason]=useState('');
  const [editSaving,setEditSaving]=useState(false);
  const [receiptUnverified,setReceiptUnverified]=useState(false);
  const editInFlight=useRef(false);
  const hasLinkedPayments=Boolean(editOriginal&&loanPaymentEvents(data,editOriginal).length);
  const editingLiability=Boolean(edit&&isExternalLoanLiability(edit));
  const [selfTarget,setSelfTarget]=useState(data.state.settings.defaultExpenseAccount);
  const [forgiveTarget,setForgiveTarget]=useState<Loan|null>(null);
  const resetEdit=()=>{if(editInFlight.current)return;setReverifyPrincipal(false);setPrincipalReason('');setEdit(null);setEditOriginal(null);setPrincipalText('');setPrincipalDate('');setPrincipalConfirmed(false);setReceiptUnverified(false);setEditTotalText('');setEditInstallmentText('');setEditError('')};
  const editRef=useModalFocus<HTMLElement>(Boolean(edit),'input',resetEdit);
  const sorted=useMemo(()=>{
    const direction=sortDirection==='asc'?1:-1;
    return [...loans].sort((a,b)=>{
      let result=0;
      if(sort==='name')result=a.name.localeCompare(b.name,'el');
      else if(sort==='amount')result=loanOutstanding(data,a,asOf)-loanOutstanding(data,b,asOf);
      else if(sort==='next')result=(typicalLoanPaymentDay(data,a,asOf)??99)-(typicalLoanPaymentDay(data,b,asOf)??99);
      else result=loanRemainingInstallments(data,a,asOf)-loanRemainingInstallments(data,b,asOf)||loanOutstanding(data,a,asOf)-loanOutstanding(data,b,asOf);
      return direction*(result||a.id.localeCompare(b.id));
    });
  },[loans,sort,sortDirection,data,asOf]);
  const isComplete=(loan:Loan)=>{
    const gross=loanOutstanding(data,loan,asOf),remaining=loanRemainingInstallments(data,loan,asOf);
    if(isExternalLoanLiability(loan)){
      const principal=evidencedLoanPrincipal(data,loan,asOf);
      return gross<=.005&&remaining===0&&!(principal.status==='known'&&principal.principal>0);
    }
    return gross<=.005||(!isSelfLoan(loan)&&remaining<=0);
  };
  const activeLoans=sorted.filter(loan=>!isComplete(loan));
  const completedLoans=sorted.filter(isComplete);
  const focusedLoanKey=useRef(0);
  const commandActiveIndex=activeLoans.findIndex(loan=>loan.id===commandLoanId);
  const commandCompletedIndex=completedLoans.findIndex(loan=>loan.id===commandLoanId);
  useEffect(()=>{
    if(!commandLoanId||!commandLoanKey||focusedLoanKey.current===commandLoanKey)return;
    const activeIndex=commandActiveIndex;
    const completedIndex=commandCompletedIndex;
    if(activeIndex>=0)setActiveLimit(limit=>Math.max(limit,activeIndex+1));
    if(completedIndex>=0)setHistoryLimit(limit=>Math.max(limit,completedIndex+1));
  },[commandLoanId,commandLoanKey,commandActiveIndex,commandCompletedIndex]);
  useEffect(()=>{
    if(!commandLoanId||!commandLoanKey||focusedLoanKey.current===commandLoanKey)return;
    const frame=requestAnimationFrame(()=>{
      const row=[...document.querySelectorAll<HTMLElement>('.loan-list-row[data-command-loan-id]')].find(node=>node.dataset.commandLoanId===commandLoanId&&node.getClientRects().length>0);
      if(!row)return;
      focusedLoanKey.current=commandLoanKey;
      row.scrollIntoView({block:'center',behavior:'auto'});
      row.focus({preventScroll:true});
    });
    return()=>cancelAnimationFrame(frame);
  },[commandLoanId,commandLoanKey,activeLimit,historyLimit,commandActiveIndex,commandCompletedIndex]);
  const visibleActiveLoans=activeLoans.slice(0,activeLimit);
  const visibleCompletedLoans=completedLoans.slice(0,historyLimit);
  const startNew=(kind:LoanKind='installment')=>{setReverifyPrincipal(false);setPrincipalReason('');setEditOriginal(null);setPrincipalText('');setPrincipalDate('');setPrincipalConfirmed(false);setReceiptUnverified(false);const self=kind==='self-loan';const preferredTarget=selfLoanDestinations.find(account=>account.id===data.state.settings.defaultLoanAccount)?.id||selfLoanDestinations.find(account=>account.id===data.state.settings.defaultExpenseAccount)?.id||selfLoanDestinations.find(account=>account.showInQuickChoices!==false)?.id||selfLoanDestinations[0]?.id||'';setSelfTarget(preferredTarget);setEditError('');setEditTotalText('');setEditInstallmentText('');setEdit({id:`loan-${Date.now()}`,name:self?'ΒΟΗΘΕΙΑ':'',total:0,installment:0,installments:self?1:0,day:'',provider:self?'Αποταμίευση':'',schedule:[],paidCount:0,source:self?'self-loan':'user',kind,accountingMode:'expense-per-installment',expenseCategory:data.state.settings.expenseCategories.includes('Άλλο')?'Άλλο':data.state.settings.expenseCategories[0]||'Άλλο',firstExpectedDate:asOf,defaultAccountId:data.state.settings.defaultLoanAccount,forgivenAmount:0,longTermRecurring:false})};
  const startEdit=(loan:Loan)=>{setReverifyPrincipal(false);setPrincipalReason('');setEditOriginal(loan);setPrincipalText(loan.principalBaseline?String(loan.principalBaseline.principal):'');setPrincipalDate(loan.principalBaseline?.date??'');setPrincipalConfirmed(false);setReceiptUnverified(false);const inferredKind:LoanKind=loan.kind??(isSelfLoan(loan)?'self-loan':isLongTermLoan(loan)?'loan':'installment');setEditError('');setEditTotalText(loan.total>0?String(loan.total):'');setEditInstallmentText(loan.installment>0?String(loan.installment):'');setEdit({...loan,kind:inferredKind,defaultAccountId:loan.defaultAccountId||data.state.settings.defaultLoanAccount,longTermRecurring:isLongTermLoan(loan)})};
  const closeEdit=resetEdit;
  const recalcTotal=(current:Loan,total:number)=>({...current,total,installment:current.installments>0?Number((total/current.installments).toFixed(2)):current.installment});
  const recalcInstallment=(current:Loan,installment:number)=>({...current,installment,total:current.installments>0?Number((installment*current.installments).toFixed(2)):current.total});
  const recalcCount=(current:Loan,installments:number)=>({...current,installments,installment:installments>0&&current.total>0?Number((current.total/installments).toFixed(2)):current.installment,paidCount:Math.min(current.paidCount??0,Math.max(0,installments))});
  const changeKind=(current:Loan,kind:LoanKind)=>{const self=kind==='self-loan';const installments=self?1:Math.max(1,current.installments);return {...current,kind,source:self?'self-loan':current.source==='self-loan'?'user':current.source,installments,installment:self&&current.total>0?current.total:current.installment,longTermRecurring:kind==='loan'?Boolean(current.longTermRecurring):false}};
  const totalDraft=parseReviewedMoneyInput(editTotalText,editOriginal?.total);
  const installmentDraft=parseReviewedMoneyInput(editInstallmentText,editOriginal?.installment);
  const changeTotal=(value:string)=>{if(!edit)return;setEditTotalText(value);const parsed=parseReviewedMoneyInput(value,editOriginal?.total);if(parsed===null)return;const next=recalcTotal(edit,parsed);setEdit(next);if(next.installments>0)setEditInstallmentText(next.installment>0?String(next.installment):'')};
  const changeInstallment=(value:string)=>{if(!edit)return;setEditInstallmentText(value);const parsed=parseReviewedMoneyInput(value,editOriginal?.installment);if(parsed===null)return;const next=recalcInstallment(edit,parsed);setEdit(next);if(next.installments>0)setEditTotalText(next.total>0?String(next.total):'')};
  const changeCount=(value:string)=>{if(!edit)return;const next=recalcCount(edit,Number(value));setEdit(next);setEditInstallmentText(next.installment>0?String(next.installment):'')};
  const selectKind=(kind:LoanKind)=>{if(!edit)return;if(kind==='self-loan'&&(hasLinkedPayments||edit.principalBaseline||isExternalLoanLiability(editOriginal??undefined))){setEditError('Η υπάρχουσα υποχρέωση δεν μετατρέπεται σε εσωτερικό δάνειο.');return}const next=changeKind(edit,kind);if(kind==='self-loan')next.accountingMode='expense-per-installment';setEdit(next);setEditInstallmentText(next.installment>0?String(next.installment):'')};
  const save=async()=>{if(!edit||editInFlight.current||receiptUnverified)return;setEditError('');const name=edit.name.trim();if(!name){setEditError('Γράψε ένα όνομα για την υποχρέωση ώστε να μπορείς να την αναγνωρίζεις.');return}if(totalDraft===null||totalDraft<=0){setEditError('Έλεγξε το συνολικό ποσό — πρέπει να είναι μεγαλύτερο από μηδέν.');return}if(!Number.isSafeInteger(edit.installments)||edit.installments<=0){setEditError('Έλεγξε τον αριθμό δόσεων — χρειάζεται θετικός ακέραιος αριθμός.');return}if(installmentDraft===null||installmentDraft<=0){setEditError('Έλεγξε το ποσό της δόσης — πρέπει να είναι μεγαλύτερο από μηδέν.');return}const defaultAccountId=edit.defaultAccountId||data.state.settings.defaultLoanAccount;if(!accounts.some(account=>account.id===defaultAccountId)){setEditError('Επίλεξε διαθέσιμο λογαριασμό για τις πληρωμές αυτής της υποχρέωσης.');return}const normalized={...edit,total:totalDraft,installment:installmentDraft,name,defaultAccountId,accountingMode:edit.accountingMode??'expense-per-installment',longTermRecurring:edit.kind==='loan'?Boolean(edit.longTermRecurring):false};if(normalized.accountingMode==='liability-repayment'&&!isExternalLoanLiability(normalized)){setEditError('Η εξωτερική υποχρέωση δεν μπορεί να είναι ΒΟΗΘΕΙΑ.');return}if(isSelfLoan(normalized)&&!loans.some(loan=>loan.id===normalized.id)){const from=savingsAccounts[0]?.id;if(!from||!selfLoanDestinations.some(account=>account.id===selfTarget)||from===selfTarget){setEditError('Για τη ΒΟΗΘΕΙΑ χρειάζεται αποταμιευτικός λογαριασμός και διαφορετικός μη αποταμιευτικός λογαριασμός λήψης.');return}const event=createEvent({kind:'transfer',date:normalized.firstExpectedDate||asOf,amount:normalized.total,note:`ΒΟΗΘΕΙΑ: ${normalized.name}`,fromAccountId:from,toAccountId:selfTarget});event.loanId=normalized.id;onCreateSelfLoan(normalized,event) }else if(isExternalLoanLiability(normalized)||isExternalLoanLiability(editOriginal??undefined)){
      if(isExternalLoanLiability(normalized)&&((!editOriginal?.principalBaseline&&(principalText.trim()||principalDate))||reverifyPrincipal)){
        const value=parseMoneyInputAmount(principalText);
        const baseline={date:principalDate,principal:value};
        if(!isLoanPrincipalBaseline(baseline)||principalDate>asOf||!principalConfirmed){setEditError('Συμπλήρωσε επιβεβαιωμένο ανεξόφλητο κεφάλαιο και ημερομηνία τέλους ημέρας, ή άφησε και τα δύο κενά.');return}
        if(editOriginal?.principalBaseline){
          const prior=editOriginal.principalBaseline,reason=principalReason.trim();
          if(!reason||Array.from(reason).length>500||(prior.date===baseline.date&&prior.principal===baseline.principal)){setEditError('Άλλαξε το επιβεβαιωμένο ποσό ή την ημερομηνία και συμπλήρωσε τον λόγο επανεπιβεβαίωσης.');return}
          normalized.principalEvidenceHistory=[...(editOriginal.principalEvidenceHistory??[]),{...prior,reason}];
        }
        normalized.principalBaseline=baseline;
      }
      // Validate before dispatch, so rejected local drafts remain editable.
      const candidateLoan=preserveLoanLegacyBaseline(data,normalized);
      const candidate={...data,state:{...data.state,...(data.seed.loans.some(item=>item.id===candidateLoan.id)
        ?{loanOverrides:{...data.state.loanOverrides,[candidateLoan.id]:candidateLoan}}
        :{customLoans:[...(data.state.customLoans??[]).filter(item=>item.id!==candidateLoan.id),candidateLoan]})}};
      try{assertExplicitLoanMetadataChange(data,candidate,candidateLoan.id,editOriginal)}
      catch(reason){setEditError(userErrorMessage(reason,'Έλεγξε τα στοιχεία του δανείου.'));return}
      editInFlight.current=true;setEditSaving(true);
      let acknowledged=false;
      try{await onUpsertLoanDurably(normalized,editOriginal);acknowledged=true}
      catch(reason){if(financeWriteDefinitelyRejected(reason))setEditError(userErrorMessage(reason,'Τα στοιχεία δεν αποθηκεύτηκαν.'));else {setReceiptUnverified(true);setEditError(FINANCE_RECEIPT_UNVERIFIED)}}
      finally{editInFlight.current=false;setEditSaving(false)}
      if(acknowledged)closeEdit();
      return;
    }else onUpsertLoan(normalized);closeEdit()};
  const startPay=(loan:Loan)=>onPayLoan(loan.id);
  const requestForgive=(loan:Loan)=>{const remaining=loanOutstanding(data,loan,asOf);if(!isSelfLoan(loan)||remaining<=0)return;setForgiveTarget(loan)};
  const confirmForgive=()=>{if(!forgiveTarget)return;const current=loans.find(loan=>loan.id===forgiveTarget.id)??forgiveTarget;const remaining=loanOutstanding(data,current,asOf);if(!isSelfLoan(current)||remaining<=0){setForgiveTarget(null);return}onUpsertLoan({...current,forgivenAmount:Number(current.forgivenAmount||0)+remaining});setForgiveTarget(null)};
  const confirmDeleteLoan=async()=>{
    if(!deleteLoanTarget||!onFinanceDurably||actionBusy)return;
    setActionStatus('');
    const id=deleteLoanTarget.id;
    if(await deletion.run(()=>onFinanceDurably(c=>withoutCustomLoan(c,id)),'Δεν ήταν δυνατή η διαγραφή της υποχρέωσης.')){
      setDeleteLoanTarget(null);setActionStatus('Η υποχρέωση διαγράφηκε.');
    }
  };
  const confirmDeletePayment=async()=>{
    if(!deleteEventId||!onDeleteEvent||actionBusy)return;
    setActionStatus('');
    if(await deletion.run(async()=>{await onDeleteEvent(deleteEventId.id,deleteEventId)},'Δεν ήταν δυνατή η διαγραφή της πληρωμής.')){
      setDeleteEventId(null);setActionStatus('Η πληρωμή διαγράφηκε.');
    }
  };
  const forgiveAmount=forgiveTarget?loanOutstanding(data,loans.find(loan=>loan.id===forgiveTarget.id)??forgiveTarget,asOf):0;
  const activeLiabilityLoans=activeLoans.filter(loan=>!isSelfLoan(loan));
  const totalLiabilityOutstanding=activeLiabilityLoans.reduce((sum,loan)=>sum+loanOutstanding(data,loan,asOf),0);
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  const renderLoan=(loan:Loan,historical=false)=>{
    const paid=loanPaidCount(data,loan,asOf);
    const undated=loanUndatedPaidBaseline(data,loan);
    const remaining=loanRemainingInstallments(data,loan,asOf);
    const outstanding=loanOutstanding(data,loan,asOf);
    const self=isSelfLoan(loan);
    const external=isExternalLoanLiability(loan);
    const principal=external?evidencedLoanPrincipal(data,loan,asOf):null;
    const visualProgress=self?null:loanVisualInstallmentProgress(loan.installments,paid);
    const payments=loanPaymentEvents(data,loan,asOf);
    const typical=typicalLoanPaymentDay(data,loan,asOf);
    return <article className={`panel ${historical?'surface-flat':'surface-raised'} loan-list-row ${self?'self-loan':''} ${historical?'is-complete':''}`} data-loan-lifecycle={historical?'completed':'active'} data-command-loan-id={loan.id} tabIndex={-1} key={loan.id}>
      <div className="loan-list-main">
        <span className="account-mark">{self?<HandCoins style={{color:economicColor('transfer')}}/>:<Landmark style={{color:economicColor('installment')}}/>}</span>
        <div><h3>{loan.name}</h3><small>{loanKindLabel({...loan,kind:loan.kind??(isLongTermLoan(loan)?'loan':'installment')})}{loan.provider?` · ${loan.provider}`:''}{isLongTermLoan(loan)?' · Μακροχρόνιο':''}</small>{historical?<small className="loan-completed-status" style={{color:'var(--success)'}}><CheckCircle2 size={13}/> {external?'Ολοκληρώθηκαν οι καταγεγραμμένες δόσεις':'Ολοκληρώθηκε'}</small>:null}</div>
        <div className="loan-money"><b><AnimatedAmount hidden={!privacyVisible} value={outstanding}/></b><small>{external?'υπόλοιπο preset δόσεων':historical?'τελικό υπόλοιπο':'υπόλοιπο'}</small></div>
      </div>
      {!self&&visualProgress?<div className="installment-segments" role="progressbar" aria-label={`Πρόοδος δόσεων ${loan.name}`} aria-valuemin={0} aria-valuemax={loan.installments} aria-valuenow={paid} data-visual-segments={visualProgress.segments} data-visual-paid={visualProgress.paidSegments}>{Array.from({length:visualProgress.segments},(_,index)=><i key={index} className={index<visualProgress.paidSegments?'paid':''} title={loan.installments<=60?`Δόση ${index+1}${index<visualProgress.paidSegments?' πληρωμένη':''}`:`Οπτική πρόοδος ${Math.round(((index+1)/visualProgress.segments)*100)}%`}/>)}</div>:<div className="self-loan-progress"><span>Αρχικό <AnimatedAmount hidden={!privacyVisible} value={loan.total}/></span><span>Επιστράφηκαν <AnimatedAmount hidden={!privacyVisible} value={Math.max(0,loan.total-outstanding-Number(loan.forgivenAmount||0))}/></span>{Number(loan.forgivenAmount||0)>0?<span>Χαρίστηκαν <AnimatedAmount hidden={!privacyVisible} value={Number(loan.forgivenAmount)}/></span>:null}</div>}
      <div className="loan-list-meta">
        {external&&((outstanding<=.005)!==(remaining===0)||loanPaidAmount(data,loan,asOf)>loan.total-(loan.forgivenAmount??0)+.005||(outstanding<=.005&&principal?.status==='known'&&principal.principal>0))?<span title="Έλεγξε τα συνολικά στοιχεία της υποχρέωσης και τις ολοκληρωμένες δόσεις.">Ασυμφωνία υποχρέωσης / δόσεων</span>:null}
        {external?<span data-loan-principal><b>{principal?.status==='known'?<AnimatedAmount hidden={!privacyVisible} value={principal.principal}/>: 'Άγνωστο'}</b> ανεξόφλητο κεφάλαιο</span>:null}
        <span><b>{self?payments.length:paid}</b> {self?'επιστροφές':`/ ${loan.installments} πληρωμένες`}</span>
        {!historical&&!self?<span><b>{remaining}</b> απομένουν</span>:null}
        {!historical?<span><b><AnimatedAmount hidden={!privacyVisible} value={loan.installment}/></b> προκαθορισμένο</span>:<span><b><AnimatedAmount hidden={!privacyVisible} value={loan.total}/></b> αρχικό ποσό</span>}
        {!historical?<span><b>{typical??'—'}</b> μέση ημέρα</span>:null}
        {payments[0]?<span><b>{shortDate(payments[0].date)}</b> τελευταία καταχωρισμένη</span>:null}
        {undated.count>0||undated.amount>0?<span title="Η εισαγόμενη αρχική πρόοδος δεν έχει επιβεβαιωμένες ημερομηνίες πληρωμής."><b><AnimatedAmount hidden={!privacyVisible} value={undated.amount}/></b> αρχική πρόοδος χωρίς ημερομηνίες</span>:null}
      </div>
      <div className="loan-list-actions">
        <Button type="button" variant="secondary" onClick={()=>startEdit(loan)}><Pencil size={15}/> Επεξεργασία</Button>
        {!historical?<Button type="button" variant="primary" className="pay" onClick={()=>startPay(loan)}><CheckCircle2 size={15}/> {self?'Επιστροφή':external?'Πληρωμή δανείου':'Πληρωμή δόσης'}</Button>:null}
        {!historical&&self&&outstanding>.005?<Button type="button" variant="secondary" className="forgive" onClick={()=>requestForgive(loan)}><Scale size={15}/> Χάρισμα υπολοίπου</Button>:null}
        {onFinanceDurably&&canDeleteCustomLoan(data,loan.id)?<Button type="button" variant="danger" onClick={()=>{deletion.resetError();setDeleteLoanTarget(loan)}}><Trash2 size={15}/> Διαγραφή</Button>:null}
      </div>
      {payments.length&&(onEditEvent||onDeleteEvent)?<details className="surface-flat" style={{padding:'8px 12px',borderRadius:10,marginTop:8}}><summary style={{cursor:'pointer',fontSize:'.84rem',fontWeight:650}}>Ιστορικό πληρωμών · {payments.length}</summary><div style={{display:'grid',gap:6,marginTop:8}}>{payments.map(event=><div key={event.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,fontSize:'.83rem'}}><span>{shortDate(event.date)} · {event.note} · <b><StaticAmount hidden={!privacyVisible} value={event.amount}/></b></span><span className="row-actions">{onEditEvent?<Tooltip label={`Επεξεργασία ${event.note}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία ${event.note}`} data-event-edit-id={event.id} onClick={()=>onEditEvent(event.id)}><Pencil/></IconButton></Tooltip>:null}{onDeleteEvent?<Tooltip label={`Διαγραφή ${event.note}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή ${event.note}`} data-event-delete-id={event.id} onClick={()=>{deletion.resetError();setDeleteEventId(reviewEventDeletion(data,event.id))}}><Trash2/></IconButton></Tooltip>:null}</span></div>)}</div></details>:null}
    </article>;
  };

  return <div className="page-stack page-stack--focused">
    <PageHeader eyebrow="ΔΟΣΕΙΣ & ΔΑΝΕΙΑ" title="Δόσεις & Δάνεια" description={<p>Οι πληρωμές γίνονται μόνο όταν τις καταχωρίζεις εσύ. Το προκαθορισμένο ποσό είναι αφετηρία και μπορεί να αλλάξει σε κάθε πληρωμή.</p>} actions={<><MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}/><Button type="button" variant="secondary" title="Δάνειο από τον εαυτό σου (από Αποταμίευση)" onClick={()=>startNew('self-loan')}><HandCoins size={16}/> ΒΟΗΘΕΙΑ</Button><Button type="button" variant="primary" onClick={()=>startNew('installment')}><Plus size={17}/> Νέο</Button></>}/>
    <section className="loan-toolbar surface-flat"><div className="loan-sort-controls"><label>Ταξινόμηση <AppSelectInput wrapSelectedLabel aria-label="Κριτήριο ταξινόμησης δόσεων και δανείων" value={sort} onChange={e=>setSort(e.target.value as SortKey)}><option value="remaining">Δόσεις που απομένουν</option><option value="amount">Υπόλοιπο</option><option value="next">Συνήθης ημέρα</option><option value="name">Όνομα</option></AppSelectInput></label><SortDirectionControl value={sortDirection} onChange={setSortDirection} label="Κατεύθυνση ταξινόμησης δόσεων και δανείων"/></div><span>{activeLoans.length} ενεργές · {completedLoans.length} ολοκληρωμένες · Υπολειπόμενες προγραμματισμένες πληρωμές: <b>{privacyMoney(totalLiabilityOutstanding)}</b></span></section>
    {actionStatus?<div className="action-status" role="status" aria-live="polite">{actionStatus}</div>:null}
    <section aria-labelledby="active-loans-title">
      <div className="section-title"><div><span id="active-loans-title">Ενεργές υποχρεώσεις</span><b>Υπόλοιπο, επόμενες δόσεις και άμεσες ενέργειες.</b></div></div>
      {activeLoans.length?<><div className="loan-list" data-content-entrance="list">{visibleActiveLoans.map(loan=>renderLoan(loan))}</div>{activeLoans.length>visibleActiveLoans.length?<Button type="button" variant="secondary" className="loan-list-more" onClick={()=>setActiveLimit(limit=>limit+20)}>Προβολή περισσότερων · {activeLoans.length-visibleActiveLoans.length} ακόμη</Button>:null}</>:<div className="empty-state">Δεν υπάρχουν ενεργές δόσεις ή δάνεια.</div>}
    </section>
    <details className={`panel surface-flat loan-history ${completedLoans.length?'':'is-empty'}`} data-loan-history>
      <summary className="section-title" aria-label={`Ολοκληρωμένες υποχρεώσεις, ${completedLoans.length}`}><div><span>Ολοκληρωμένες</span><b>Ιστορικό χωρίς ενέργειες πληρωμής.</b></div><strong>{completedLoans.length}</strong></summary>
      {completedLoans.length?<><div className="loan-list loan-history-list" data-content-entrance="list">{visibleCompletedLoans.map(loan=>renderLoan(loan,true))}</div>{completedLoans.length>visibleCompletedLoans.length?<Button type="button" variant="secondary" className="loan-list-more" onClick={()=>setHistoryLimit(limit=>limit+20)}>Προβολή περισσότερων · {completedLoans.length-visibleCompletedLoans.length} ακόμη</Button>:null}</>:<div className="empty-inline loan-history-empty">Δεν υπάρχουν ολοκληρωμένες υποχρεώσεις.</div>}
    </details>
    <section className="logic-note loan-progress-note" aria-label="Σημείωση για την πρόοδο δόσεων"><Info/><div><b>Η πρόοδος βασίζεται μόνο σε καταχωρισμένες πληρωμές.</b><span>Δεν δημιουργούνται αυτόματες πληρωμές ή έξοδα.</span></div></section>
    {edit?<div className="editor-backdrop" onMouseDown={closeEdit}><section ref={editRef} className="panel surface-raised editor-dialog loan-editor-dialog" role="dialog" aria-modal="true" aria-busy={editSaving} aria-labelledby="loan-editor-title" aria-describedby={editError?'loan-editor-error':undefined} tabIndex={-1} onMouseDown={e=>e.stopPropagation()}><div className="panel-head"><div><span id="loan-editor-title">{loans.some(loan=>loan.id===edit.id)?'Επεξεργασία':'Νέα υποχρέωση'}</span><small>Η εφαρμογή χειρίζεται αυτόματα τον τρόπο καταγραφής, ώστε η ίδια υποχρέωση να μη μετρηθεί δύο φορές. Συμπλήρωσε μόνο τα στοιχεία της.</small></div><IconButton type="button" aria-label="Κλείσιμο επεξεργασίας δόσεων" disabled={editSaving} onClick={closeEdit}><X/></IconButton></div><div className="settings-form editor-grid" inert={editSaving}><label><span>Τύπος</span><AppSelectInput value={edit.kind??'installment'} onChange={e=>selectKind(e.target.value as LoanKind)}><option value="installment">Αγορά σε δόσεις</option><option value="loan">Δάνειο</option><option value="self-loan">ΒΟΗΘΕΙΑ · από αποταμίευση</option></AppSelectInput></label>{!isSelfLoan(edit)?<label><span>Τρόπος καταγραφής</span><AppSelectInput value={edit.accountingMode??'expense-per-installment'} disabled={hasLinkedPayments||Boolean(editOriginal?.principalBaseline)} onChange={event=>{setEdit({...edit,accountingMode:event.target.value as Loan['accountingMode']});setPrincipalText('');setPrincipalDate('');setPrincipalConfirmed(false)}}><option value="expense-per-installment">Δαπάνη ανά δόση</option><option value="liability-repayment">Εξωτερικό δάνειο · κεφάλαιο και τόκοι</option></AppSelectInput></label>:null}<label><span>Όνομα</span><AppTextInput data-autofocus="true" value={edit.name} invalid={Boolean(editError&&!edit.name.trim())} aria-describedby={editError&&!edit.name.trim()?'loan-editor-error':undefined} onChange={e=>setEdit({...edit,name:e.target.value})}/></label><label><span>{editingLiability?'Συνολικό ποσό δόσεων':'Συνολικό ποσό'}</span><MoneyInput value={editTotalText} onValueChange={changeTotal} placeholder="0,00" invalid={Boolean(editError&&(totalDraft??0)<=0)} aria-describedby={editError?'loan-editor-error':undefined}/></label>{!isSelfLoan(edit)?<><label><span>Αριθμός δόσεων</span><AppTextInput type="number" min="1" step="1" value={edit.installments||''} invalid={Boolean(editError&&(!Number.isSafeInteger(edit.installments)||edit.installments<=0))} onChange={e=>changeCount(e.target.value)}/></label><label><span>Προκαθορισμένη δόση</span><MoneyInput value={editInstallmentText} onValueChange={changeInstallment} placeholder="0,00" invalid={Boolean(editError&&(installmentDraft??0)<=0)} aria-describedby={editError?'loan-editor-error':undefined}/></label></>:null}{editingLiability?<>{editOriginal?.principalBaseline?<><div className="logic-note compact wide" role="note"><div><div>Επιβεβαιωμένο κεφάλαιο {money.format(editOriginal.principalBaseline.principal)} στο τέλος της {shortDate(editOriginal.principalBaseline.date)}.</div>{editOriginal.principalEvidenceHistory?.length?<details><summary>Προηγούμενα στοιχεία κεφαλαίου ({editOriginal.principalEvidenceHistory.length})</summary>{editOriginal.principalEvidenceHistory.map((entry,index)=><div key={index}>{shortDate(entry.date)} · {money.format(entry.principal)} · {entry.reason}</div>)}</details>:null}</div></div><div className="wide"><Button type="button" variant="secondary" onClick={()=>{setReverifyPrincipal(!reverifyPrincipal);setPrincipalConfirmed(false);setPrincipalReason('');setPrincipalText(String(editOriginal.principalBaseline!.principal));setPrincipalDate(editOriginal.principalBaseline!.date)}}>{reverifyPrincipal?'Ακύρωση επανεπιβεβαίωσης':'Επανεπιβεβαίωση κεφαλαίου'}</Button></div></>:null}{!editOriginal?.principalBaseline||reverifyPrincipal?<><label><span>Ανεξόφλητο κεφάλαιο · προαιρετικό</span><MoneyInput aria-label="Επιβεβαιωμένο κεφάλαιο" value={principalText} onValueChange={value=>{setPrincipalText(value);setPrincipalConfirmed(false)}}/></label><label><span>Ημερομηνία κεφαλαίου</span><AppDateInput value={principalDate} max={asOf} onChange={event=>{setPrincipalDate(event.target.value);setPrincipalConfirmed(false)}}/></label><div className="logic-note compact wide" role="note">{reverifyPrincipal?'Η προηγούμενη βάση διατηρείται στο ιστορικό, αλλά παύει να χρησιμοποιείται στους υπολογισμούς. Πριν από τη νέα ημερομηνία το κεφάλαιο θα εμφανίζεται ως άγνωστο. Οι πληρωμές δεν αλλάζουν.':'Μόνο επιβεβαιωμένο ποσό του δανειστή στο τέλος της ημέρας. Δεν υπολογίζεται από τις δόσεις. Αν δεν υπάρχει στοιχείο, άφησε τα πεδία κενά.'}</div>{reverifyPrincipal?<label className="wide"><span>Λόγος επανεπιβεβαίωσης</span><AppTextInput aria-label="Λόγος επανεπιβεβαίωσης" value={principalReason} maxLength={500} onChange={event=>{setPrincipalReason(event.target.value);setPrincipalConfirmed(false)}}/></label>:null}{principalText.trim()||principalDate||reverifyPrincipal?<label className="toggle-label wide"><input type="checkbox" checked={principalConfirmed} onChange={event=>setPrincipalConfirmed(event.target.checked)}/><span>Επιβεβαιώνω ότι το ποσό περιλαμβάνει τις κινήσεις έως και αυτή την ημέρα.</span></label>:null}</>:null}</>:null}{!isSelfLoan(edit)&&(edit.accountingMode??'expense-per-installment')==='expense-per-installment'?<label><span>Κατηγορία πραγματικής δαπάνης</span><CategorySelectInput settings={data.state.settings} kind="expense" category={edit.expenseCategory||'Άλλο'} subcategory={edit.expenseSubcategory} aria-label="Κατηγορία δόσης" onChange={selection=>setEdit({...edit,expenseCategory:selection.category,expenseSubcategory:selection.subcategory||undefined})}/></label>:null}<label><span>Πρώτη αναμενόμενη πληρωμή</span><AppDateInput value={edit.firstExpectedDate??''} onChange={e=>setEdit({...edit,firstExpectedDate:e.target.value||null})}/></label>{!isSelfLoan(edit)?<label><span>Πάροχος / σημείωση</span><AppTextInput value={edit.provider||''} onChange={e=>setEdit({...edit,provider:e.target.value})}/></label>:<label><span>Χρήματα προς</span><AppSelectInput value={selfTarget} onChange={e=>setSelfTarget(e.target.value)}>{selfLoanDestinations.map(account=><option key={account.id} value={account.id}>{accountDisplayName(data,account.id)}</option>)}</AppSelectInput></label>}<label><span>Προεπιλεγμένη πληρωμή από</span><AppSelectInput value={edit.defaultAccountId||data.state.settings.defaultLoanAccount} onChange={e=>setEdit({...edit,defaultAccountId:e.target.value})}>{accounts.map(account=><option key={account.id} value={account.id}>{accountDisplayName(data,account.id)}</option>)}</AppSelectInput></label>{edit.kind==='loan'?<label className="toggle-label"><input type="checkbox" checked={Boolean(edit.longTermRecurring)} onChange={e=>setEdit({...edit,longTermRecurring:e.target.checked})}/><span>Να εμφανίζεται και στις μακροχρόνιες μηνιαίες υποχρεώσεις</span></label>:null}</div>{edit.total>0&&!isSelfLoan(edit)?<div className="loan-calculation-note"><ArrowDownUp size={16}/><span>{edit.installments} δόσεις × {money.format(edit.installment)} ≈ {money.format(edit.installment*edit.installments)} συνολικά.</span></div>:null}{isSelfLoan(edit)?<div className="logic-note compact"><HandCoins/><div><b>Δάνειο από τον εαυτό σου</b><span>Με τη δημιουργία μεταφέρεται το ποσό από τον αποταμιευτικό στον λογαριασμό που επέλεξες. Η ΕΠΙΣΤΡΟΦΗ το μεταφέρει πίσω. Το χάρισμα κλείνει την οφειλή χωρίς κίνηση χρημάτων.</span></div></div>:null}{editError?<FormError id="loan-editor-error">{editError}</FormError>:null}<div className="editor-actions"><Button type="button" variant="secondary" disabled={editSaving} onClick={closeEdit}>Ακύρωση</Button><Button type="button" variant="primary" disabled={editSaving||receiptUnverified} onClick={()=>void save()}>{editSaving?'Αποθήκευση…':loans.some(loan=>loan.id===edit.id)?'Εφαρμογή':'Δημιουργία'}</Button></div></section></div>:null}
    <ConfirmDialog open={Boolean(forgiveTarget)} title="Χάρισμα υπολοίπου;" description={forgiveTarget?`Θα χαριστεί το υπόλοιπο ${money.format(Math.max(0,forgiveAmount))} της οφειλής «${forgiveTarget.name}» χωρίς μεταφορά χρημάτων. Η οικονομική κίνηση δεν δημιουργείται.`:'Η οφειλή θα κλείσει χωρίς μεταφορά χρημάτων.'} confirmLabel="Χάρισμα" tone="destructive" onConfirm={confirmForgive} onCancel={()=>setForgiveTarget(null)}/>
    <ConfirmDialog open={Boolean(deleteLoanTarget)} title={`Οριστική διαγραφή «${deleteLoanTarget?.name??''}»;`} description="Η υποχρέωση δεν έχει καταχωρισμένες πληρωμές και θα διαγραφεί οριστικά." confirmLabel="Οριστική διαγραφή" tone="destructive" busy={actionBusy} error={deletion.error} confirmDisabled={deletion.unverified} onConfirm={()=>void confirmDeleteLoan()} onCancel={()=>{if(!actionBusy)setDeleteLoanTarget(null)}}/>
    <ConfirmDialog open={Boolean(deleteEventId)} title="Διαγραφή πληρωμής δόσης;" description={'Η πληρωμή θα αφαιρεθεί και το υπόλοιπο δόσεων θα υπολογιστεί ξανά.'+(deleteEventId?.impact??'')} confirmLabel="Διαγραφή" tone="destructive" busy={actionBusy} error={deletion.error} confirmDisabled={deletion.unverified} onConfirm={()=>void confirmDeletePayment()} onCancel={()=>{if(!actionBusy)setDeleteEventId(null)}}/>
  </div>;
}