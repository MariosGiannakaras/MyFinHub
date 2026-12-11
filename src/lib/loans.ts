import type { FinanceData, FinanceEvent, Loan } from '../types.js';
import { isSavingsAccount } from './accountSemantics.js';
import { allAccounts } from './domain.js';
import { moneyToCents } from './money.js';
import { loanLiabilityEventError } from './loanLiabilityContract.js';
import { isLoanPrincipalBaseline, isLoanPrincipalEvidenceHistory, loanPrincipalAtDate } from './loanPrincipalEvidence.js';

type LoanInstallmentPaymentPlan={count:number;firstInstallment:number;lastInstallment:number;amount:number};
type LongTermLoanObligation={loan:Loan;outstanding:number;remainingInstallments:number;nextAmount:number;typicalDay:number|null;lastPayment:FinanceEvent|null};

export function isSelfLoan(loan:Loan){return loan.kind==='self-loan'||loan.source==='self-loan'||/\bHELP\b|ΒΟΗΘΕΙΑ/i.test(`${loan.name} ${loan.provider||''}`)}

export function loanPaymentEvents(data:FinanceData,loan:Loan,asOf?:string){
  const linked=(data.state.events??[]).filter(event=>event.loanId===loan.id&&(!asOf||event.date<=asOf));
  if(!isSelfLoan(loan))return linked.sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
  const accounts=data.state?.settings?allAccounts(data):(data.seed?.accounts??[]);
  const accountById=new Map(accounts.map(account=>[account.id,account]));
  const payments=linked.filter(event=>{
    if(event.kind!=='transfer')return false;
    const toAccount=event.toAccountId?accountById.get(event.toAccountId):undefined;
    const fromAccount=event.fromAccountId?accountById.get(event.fromAccountId):undefined;
    if(fromAccount&&isSavingsAccount(fromAccount))return false;
    if(toAccount&&!isSavingsAccount(toAccount))return false;
    if(fromAccount&&toAccount)return true;
    // Keep explicitly linked older RETURN records when account metadata is
    // incomplete, but never let a note contradict known transfer direction.
    return /^(?:ΕΠΙΣΤΡΟΦΗ|RETURN)(?:\s|:|$)/i.test(event.note.trim());
  });
  return payments.sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
}

export function loanPaymentInstallmentCount(event:FinanceEvent){
  const raw=Number(event.installmentCount??1);
  if(event.kind==='loan_payment')return Number.isInteger(event.installmentCount)&&raw>=0?raw:0;
  return Number.isInteger(raw)&&raw>0?raw:1;
}

export function setLoanPaymentInstallmentCount(event:FinanceEvent,count:number){
  event.installmentCount=event.kind==='loan_payment'?Math.max(0,Math.floor(Number(count)||0)):Math.max(1,Math.floor(Number(count)||1));
  return event;
}

/** Imported paid-count/amount baselines are undated evidence, not dated cash movements. */
export function loanUndatedPaidBaseline(data:FinanceData,loan:Loan){
  const count=Math.min(loan.installments,Number(loan.paidCount||0)+Number(data.state.loanExtra?.[loan.id]||0));
  return {count,amount:loan.legacyPaidAmount??Math.round(count*Number(loan.installment||0)*100)/100};
}

export function loanPaidCount(data: FinanceData, loan: Loan,asOf?:string) {
  const baseline = loanUndatedPaidBaseline(data,loan).count;
  const linkedInstallments = loanPaymentEvents(data,loan,asOf).reduce((sum,event)=>sum+loanPaymentInstallmentCount(event),0);
  return Math.min(loan.installments, baseline + linkedInstallments);
}

export function loanPaidAmount(data:FinanceData,loan:Loan,asOf?:string){
  // A new preset cannot change the amount of historical imported installments.
  const baseline=loanUndatedPaidBaseline(data,loan).amount;
  const linked=loanPaymentEvents(data,loan,asOf).reduce((sum,event)=>sum+Math.max(0,Number(event.amount||0)),0);
  return Math.round((baseline+linked)*100)/100;
}

export function loanOutstanding(data:FinanceData,loan:Loan,asOf?:string){
  return Math.max(0,Number(loan.total||0)-loanPaidAmount(data,loan,asOf)-Number(loan.forgivenAmount||0));
}

export function loanRemainingInstallments(data:FinanceData,loan:Loan,asOf?:string){
  return Math.max(0,loan.installments-loanPaidCount(data,loan,asOf));
}

export function loanVisualInstallmentProgress(totalInstallments:number,paidInstallments:number,maxSegments=60){
  const total=Math.max(0,Math.floor(Number(totalInstallments)||0));
  const max=Math.max(1,Math.floor(Number(maxSegments)||60));
  if(total===0)return {segments:0,paidSegments:0};
  const paid=Math.max(0,Math.min(total,Math.floor(Number(paidInstallments)||0)));
  const segments=Math.min(total,max);
  if(total<=max)return {segments,paidSegments:paid};
  if(paid>=total)return {segments,paidSegments:segments};
  return {segments,paidSegments:Math.min(segments-1,Math.floor((paid/total)*segments))};
}

export function loanInstallmentPaymentPlan(data:FinanceData,loan:Loan,requestedCount:number,asOf?:string):LoanInstallmentPaymentPlan|null{
  const remaining=loanRemainingInstallments(data,loan,asOf);
  const outstanding=loanOutstanding(data,loan,asOf);
  if(remaining<=0||outstanding<=0)return null;
  const count=Math.min(remaining,Math.max(1,Math.floor(Number(requestedCount)||1)));
  const alreadyPaid=loanPaidCount(data,loan,asOf);
  const firstInstallment=alreadyPaid+1;
  const lastInstallment=alreadyPaid+count;
  const nominal=Math.max(0,Number(loan.installment||0))*count;
  const amount=Math.min(outstanding,nominal);
  return {count,firstInstallment,lastInstallment,amount};
}

export function typicalLoanPaymentDay(data:FinanceData,loan:Loan,asOf?:string):number|null{
  const events=loanPaymentEvents(data,loan,asOf).filter(event=>loanPaymentInstallmentCount(event)>0);
  if(events.length){return Math.max(1,Math.min(31,Math.round(events.reduce((sum,event)=>sum+Number(event.date.slice(8,10)),0)/events.length)))}
  if(loan.firstExpectedDate)return Number(loan.firstExpectedDate.slice(8,10))||null;
  const parsed=Number.parseInt(loan.day||'',10);return Number.isInteger(parsed)&&parsed>=1&&parsed<=31?parsed:null;
}

export function isLongTermLoan(loan:Loan){return loan.longTermRecurring??(loan.installments>=12&&!isSelfLoan(loan))}

export function activeLongTermLoanObligations(data:FinanceData,asOf?:string):LongTermLoanObligation[]{
  const loans=[...(data.seed.loans??[]).map(loan=>data.state.loanOverrides?.[loan.id]??loan),...(data.state.customLoans??[])];
  return loans.filter(isLongTermLoan).map(loan=>{
    const outstanding=loanOutstanding(data,loan,asOf);
    const remainingInstallments=loanRemainingInstallments(data,loan,asOf);
    const plan=loanInstallmentPaymentPlan(data,loan,1,asOf);
    const payments=loanPaymentEvents(data,loan,asOf);
    return {loan,outstanding,remainingInstallments,nextAmount:plan?.amount??0,typicalDay:typicalLoanPaymentDay(data,loan,asOf),lastPayment:payments[0]??null};
  }).filter(row=>row.outstanding>.005&&row.remainingInstallments>0&&row.nextAmount>0).sort((a,b)=>(a.typicalDay??99)-(b.typicalDay??99)||a.loan.name.localeCompare(b.loan.name,'el'));
}

export function preserveLoanPaymentLink(next: FinanceEvent, previous?: FinanceEvent | null) {
  if(previous?.loanId&&next.kind!==previous.kind)throw new Error('Η συνδεδεμένη κίνηση δανείου δεν αλλάζει οικονομικό τύπο.');
  if (previous?.loanId) next.loanId = previous.loanId;
  const previousCount=previous?loanPaymentInstallmentCount(previous):1;
  if(previous&&previous.installmentCount!==undefined&&next.installmentCount===undefined)next.installmentCount=previousCount;
  return next;
}

/** Preserve the original self-loan advance/repayment direction on an edit.
 * Unknown legacy roles may be kept but must not be silently reclassified. */
export function assertLinkedLoanEdit(data:FinanceData,next:FinanceEvent,previous:FinanceEvent|undefined){
  if(!previous?.loanId)return;
  if(next.loanId!==previous.loanId||next.kind!==previous.kind||
     loanPaymentInstallmentCount(next)!==loanPaymentInstallmentCount(previous)||
     Boolean(next.funding?.length)!==Boolean(previous.funding?.length))
    throw new Error('Η συνδεδεμένη κίνηση δανείου πρέπει να διατηρήσει τον τύπο, τη σύνδεση και τις δόσεις της.');
  const loan=effectiveLiabilityLoans(data).get(previous.loanId);
  if(!loan||!isSelfLoan(loan)||previous.kind!=='transfer')return;
  if(next.fromAccountId===previous.fromAccountId&&next.toAccountId===previous.toAccountId){
    if(loanPaymentEvents(data,loan).some(row=>row.id===previous.id)!==loanPaymentEvents({...data,state:{...data.state,events:[next]}},loan).some(row=>row.id===next.id))
      throw new Error('Η διόρθωση δεν μπορεί να αλλάξει τη σημασία της μεταφοράς της ΒΟΗΘΕΙΑΣ.');
    return;
  }
  const accounts=new Map(allAccounts(data).map(account=>[account.id,account]));
  const direction=(event:FinanceEvent)=>{const from=accounts.get(event.fromAccountId??''),to=accounts.get(event.toAccountId??'');return from&&to&&isSavingsAccount(from)!==isSavingsAccount(to)?(isSavingsAccount(from)?'advance':'repayment'):null};
  const oldDirection=direction(previous);
  if(!oldDirection||oldDirection!==direction(next))throw new Error('Η μεταφορά της ΒΟΗΘΕΙΑΣ πρέπει να διατηρήσει την αρχική κατεύθυνση αποταμίευσης.');
}

/** Principal is independent of the existing gross installment balance. */
export function evidencedLoanPrincipal(data:FinanceData,loan:Loan,asOf:string){
  return loanPrincipalAtDate(loan.principalBaseline,loanPaymentEvents(data,loan).map(event=>({
    id:event.id,date:event.date,amount:event.amount,
    allocation:event.kind==='loan_payment'?event.loanAllocation:undefined,
  })),asOf);
}

function effectiveLiabilityLoans(data:FinanceData){
  const loans=new Map<string,Loan>();
  for(const loan of data.seed.loans??[])loans.set(loan.id,data.state.loanOverrides?.[loan.id]??loan);
  for(const loan of data.state.customLoans??[])loans.set(loan.id,loan);
  return loans;
}

export function isExternalLoanLiability(loan:Loan|undefined):loan is Loan & {accountingMode:'liability-repayment'}{
  return Boolean(loan&&loan.accountingMode==='liability-repayment'&&!isSelfLoan(loan));
}

/** Full document guard for new typed evidence; historical unallocated rows remain readable. */
export function loanLiabilityStateError(data:FinanceData):string|null{
  const loans=effectiveLiabilityLoans(data);
  // Match allAccounts: an ignored custom duplicate cannot shadow a seed account.
  const seededAccounts=(data.seed.accounts??[]).map(account=>({...account,...data.state.settings.accountOverrides?.[account.id],id:account.id}));
  const seededIds=new Set(seededAccounts.map(account=>account.id));
  const accountIds=new Set([...seededAccounts,...(data.state.settings.customAccounts??[]).filter(account=>!seededIds.has(account.id))]
    .filter(account=>account.kind!=='credit').map(account=>account.id));
  const loanCounts=new Map<string,number>();
  for(const loan of [...(data.seed.loans??[]),...(data.state.customLoans??[])])loanCounts.set(loan.id,(loanCounts.get(loan.id)??0)+1);
  const eventMap=new Map<string,FinanceEvent[]>();
  for(const event of data.state.events??[]){
    const error=loanLiabilityEventError(event);
    if(error)return error;
    if(event.kind==='loan_payment'&&(!isExternalLoanLiability(loans.get(event.loanId??''))||loanCounts.get(event.loanId??'')!==1||!accountIds.has(event.accountId??'')))return 'Loan payment requires an existing external liability and real account.';
    if(event.loanId){
      const linked=eventMap.get(event.loanId)??[];
      linked.push(event);eventMap.set(event.loanId,linked);
    }
  }
  for(const loan of loans.values()){
    const linked=eventMap.get(loan.id)??[];
    if(linked.some(event=>event.kind==='loan_payment')){
      const undated=loanUndatedPaidBaseline(data,loan);
      const completed=undated.count+linked.reduce((sum,event)=>sum+loanPaymentInstallmentCount(event),0);
      const gross=moneyToCents(undated.amount+linked.reduce((sum,event)=>sum+Math.max(0,event.amount),0));
      const available=moneyToCents(loan.total-(loan.forgivenAmount??0));
      // Gross schedule is an estimate, never a ceiling on evidenced cash.
      if(!Number.isSafeInteger(completed)||completed<0||completed>loan.installments||!Number.isSafeInteger(gross)||!Number.isSafeInteger(available))
        return 'Μη έγκυρα ποσά ή πλήθος ολοκληρωμένων δόσεων της υποχρέωσης.';
    }
    const baseline=loan.principalBaseline;
    if(loan.principalEvidenceHistory!==undefined&&(!baseline||!isLoanPrincipalEvidenceHistory(loan.principalEvidenceHistory)))
      return 'Invalid superseded principal evidence.';
    if(baseline===undefined)continue;
    if(!isExternalLoanLiability(loan)||loanCounts.get(loan.id)!==1||!isLoanPrincipalBaseline(baseline))return 'Invalid loan principal baseline.';
    const payments=linked.map(event=>({id:event.id,date:event.date,amount:event.amount,allocation:event.kind==='loan_payment'?event.loanAllocation:undefined}));
    const lastDate=payments.reduce((date,payment)=>payment.date>date?payment.date:date,baseline.date);
    if(loanPrincipalAtDate(baseline,payments,lastDate).status==='invalid')return 'Invalid loan principal history.';
  }
  return null;
}

function anchoredPaymentEvidence(event:FinanceEvent){
  return JSON.stringify([event.kind,event.loanId,event.date,event.amount,event.accountId,event.fromAccountId,event.toAccountId,event.legs,
    event.loanAllocation?.principal,event.loanAllocation?.interest,event.loanAllocation?.fee,event.installmentCount]);
}

function samePrincipalAnchor(a:Loan['principalBaseline'],b:Loan['principalBaseline']){
  return a?.date===b?.date&&a?.principal===b?.principal;
}
function samePriorEvidence(a:NonNullable<Loan['principalEvidenceHistory']>[number],b:NonNullable<Loan['principalEvidenceHistory']>[number]){
  return samePrincipalAnchor(a,b)&&a.reason===b.reason;
}

/** Revisioned saves preserve all previous evidence. Re-verification is a
 * separate metadata-only operation: append the exact superseded anchor and
 * the owner's reason; never alter payments in that same revision. */
export function loanLiabilityTransitionError(previous:FinanceData,next:FinanceData):string|null{
  const beforeLoans=effectiveLiabilityLoans(previous);
  const afterLoans=effectiveLiabilityLoans(next);
  const before=new Map((previous.state.events??[]).map(event=>[event.id,event]));
  const after=new Map((next.state.events??[]).map(event=>[event.id,event]));
  const reverified=new Set<string>();
  for(const [id,loan] of afterLoans){
    if((loan.principalEvidenceHistory?.length??0)>0&&!beforeLoans.get(id)?.principalBaseline)
      return 'Superseded principal evidence requires an existing verified baseline.';
  }
  for(const [id,loan] of beforeLoans){
    const updatedLoan=afterLoans.get(id);
    if(updatedLoan&&(isExternalLoanLiability(loan)||isExternalLoanLiability(updatedLoan))&&
      (isExternalLoanLiability(loan)!==isExternalLoanLiability(updatedLoan))&&
      [...before.values()].some(event=>event.loanId===id))
      return 'Ο τρόπος καταγραφής δεν αλλάζει σε υποχρέωση με καταχωρισμένες πληρωμές.';
    if(loan.principalBaseline===undefined)continue;
    const updated=updatedLoan?.principalBaseline;
    const history=loan.principalEvidenceHistory??[];
    const nextHistory=updatedLoan?.principalEvidenceHistory??[];
    if(!updated||!isLoanPrincipalEvidenceHistory(nextHistory)||history.some((entry,index)=>!nextHistory[index]||!samePriorEvidence(entry,nextHistory[index])))
      return 'Verified principal baseline requires explicit re-verification.';
    if(samePrincipalAnchor(updated,loan.principalBaseline)){
      if(nextHistory.length!==history.length)return 'Superseded principal evidence cannot change without re-verification.';
    }else{
      if(nextHistory.length!==history.length+1||!samePrincipalAnchor(nextHistory[nextHistory.length-1],loan.principalBaseline))
        return 'Verified principal baseline requires explicit re-verification.';
      reverified.add(id);
    }
  }
  for(const id of new Set([...before.keys(),...after.keys()])){
    const old=before.get(id),current=after.get(id);
    if((old?.loanId&&reverified.has(old.loanId)||current?.loanId&&reverified.has(current.loanId))&&
      (!old||!current||anchoredPaymentEvidence(old)!==anchoredPaymentEvidence(current)))
      return 'Η επανεπιβεβαίωση κεφαλαίου αποθηκεύεται χωριστά από αλλαγές πληρωμών.';
    if(old&&current&&(old.kind==='loan_payment'||current.kind==='loan_payment')&&
       (old.kind!==current.kind||old.loanId!==current.loanId))
      return 'Explicit loan payment kind and liability identity cannot be changed by an ordinary edit.';
    const wasExternal=Boolean(old?.loanId&&isExternalLoanLiability(beforeLoans.get(old.loanId)));
    const isExternal=Boolean(current?.loanId&&isExternalLoanLiability(afterLoans.get(current.loanId)));
    if(old&&current&&(wasExternal||isExternal)&&old.loanId!==current.loanId)
      return 'Η ταυτότητα της συνδεδεμένης πληρωμής δανείου δεν αλλάζει.';
    if(current&&isExternal&&current.kind!=='loan_payment'&&(!old||anchoredPaymentEvidence(old)!==anchoredPaymentEvidence(current)))
      return 'Η νέα ή τροποποιημένη πληρωμή εξωτερικού δανείου απαιτεί ρητή κατανομή κεφαλαίου, τόκων και εξόδων.';
    const anchor=(event:FinanceEvent|undefined)=>{
      if(!event?.loanId)return false;
      const baseline=beforeLoans.get(event.loanId)?.principalBaseline;
      return Boolean(baseline&&event.date<=baseline.date);
    };
    if((anchor(old)||anchor(current))&&(!old||!current||anchoredPaymentEvidence(old)!==anchoredPaymentEvidence(current)))
      return 'Payment changes before or on a verified principal baseline require re-verification.';
  }
  return null;
}


/** Replace the exact canonical payment in a single revision. The caller must
 * supply the timestamp captured on opening an edit, never a freshly read one. */
export function withExplicitLoanPayment(data:FinanceData,event:FinanceEvent,expectedUpdatedAt?:string):FinanceData{
  if(event.kind!=='loan_payment')throw new Error('Η κίνηση δεν είναι πληρωμή εξωτερικού δανείου.');
  const loan=effectiveLiabilityLoans(data).get(event.loanId??'');
  if(!isExternalLoanLiability(loan))throw new Error('Το δάνειο δεν είναι διαθέσιμο.');
  const events=data.state.events??[];
  const previous=events.find(item=>item.id===event.id);
  if(expectedUpdatedAt!==undefined
    ?(!previous||previous.updatedAt!==expectedUpdatedAt||previous.kind!=='loan_payment'||previous.loanId!==event.loanId||previous.createdAt!==event.createdAt)
    :Boolean(previous))throw new Error('Η πληρωμή άλλαξε. Ανανέωσε πριν την αποθηκεύσεις.');
  const excluding={...data,state:{...data.state,events:events.filter(item=>item.id!==event.id)}};
  if((event.installmentCount??0)>loanRemainingInstallments(excluding,loan))throw new Error('Οι ολοκληρωμένες δόσεις υπερβαίνουν όσες απομένουν.');
  const next={...data,state:{...data.state,events:previous?events.map(item=>item.id===event.id?event:item):[...events,event]}};
  const error=loanLiabilityStateError(next)||loanLiabilityTransitionError(data,next);
  if(error)throw new Error(error);
  return next;
}

/** Confirm external-liability metadata against the originally opened loan.
 * No ordinary metadata edit can silently reinterpret existing payments or
 * replace a verified end-of-day anchor without retained prior evidence. */
export function assertExplicitLoanMetadataChange(previous:FinanceData,next:FinanceData,loanId:string,expected:Loan|null){
  const before=effectiveLiabilityLoans(previous).get(loanId);
  const after=effectiveLiabilityLoans(next).get(loanId);
  if(JSON.stringify(before??null)!==JSON.stringify(expected))throw new Error('Τα στοιχεία του δανείου άλλαξαν. Ανανέωσε πριν την αποθήκευση.');
  if(!after)throw new Error('Η υποχρέωση δεν είναι διαθέσιμη.');
  if(before&&(before.accountingMode??'expense-per-installment')!==(after.accountingMode??'expense-per-installment')&&loanPaymentEvents(previous,before).length)
    throw new Error('Ο τρόπος καταγραφής δεν αλλάζει σε υποχρέωση με καταχωρισμένες πληρωμές.');
  const error=loanLiabilityStateError(next)||loanLiabilityTransitionError(previous,next);
  if(error)throw new Error(error);
}

/** Check a deletion candidate before dispatching it; anchored payments cannot
 * be removed by an ordinary ledger delete. Other unchanged history is retained. */
export function assertLoanLiabilityMutation(previous:FinanceData,next:FinanceData){
  const error=loanLiabilityStateError(next)||loanLiabilityTransitionError(previous,next);
  if(error)throw new Error(error);
}

export function canDeleteCustomLoan(data:FinanceData,loanId:string){
  const loan=(data.state.customLoans??[]).find(item=>item.id===loanId);
  if(!loan||(data.seed.loans??[]).some(item=>item.id===loanId))return false;
  if(loan.paidCount||loan.legacyPaidAmount||loan.forgivenAmount||loan.principalBaseline||
    loan.principalEvidenceHistory?.length||loan.schedule?.length||
    data.state.loanExtra?.[loanId]||data.state.loanOverrides?.[loanId])return false;
  return !(data.state.events??[]).some(event=>event.loanId===loanId);
}

export function withoutCustomLoan(data:FinanceData,loanId:string):FinanceData{
  if(!canDeleteCustomLoan(data,loanId)){
    throw new Error('Μπορούν να διαγραφούν μόνο προσαρμοσμένες υποχρεώσεις χωρίς πληρωμές ή ιστορικά στοιχεία.');
  }
  const loanOverrides={...(data.state.loanOverrides??{})};
  delete loanOverrides[loanId];
  const loanExtra={...(data.state.loanExtra??{})};
  delete loanExtra[loanId];
  return {
    ...data,
    state:{
      ...data.state,
      customLoans:(data.state.customLoans??[]).filter(loan=>loan.id!==loanId),
      loanOverrides,
      loanExtra,
    },
  };
}
