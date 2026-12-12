import type { FinanceData, FinanceEvent, RecurringItem, RecurringStatus } from '../types.js';
import { allAccounts, effectiveLegacySemantics, effectiveLegacyTransactions } from './domain.js';
import { centsToMoney, isPositiveCentExactMoneyValue, moneyToCents } from './money.js';
import { recurringPriceAt } from './recurringVariable.js';
import { addRecurringInterval, recurringCadence, recurringMonthlyEquivalent, validRecurringAnchor } from './recurringCadence.js';

export function recurringStatus(item:RecurringItem):RecurringStatus{
  if(!item.active)return item.status==='paused'?'paused':'stopped';
  return item.status??'active';
}

export function allRecurringItems(data:FinanceData):RecurringItem[]{
  const seeded=(data.seed.recurring??[]).map(item=>data.state.recurringOverrides?.[item.id]??item);
  return [...seeded,...(data.state.recurringCustom??[])];
}

/** Only an unused custom definition may be removed; preserve every historical
 * reference, including currently hidden/overridden seed rows and review parts. */
export function canDeleteRecurringDefinition(data:FinanceData,id:string):boolean{
  const item=(data.state.recurringCustom??[]).find(row=>row.id===id);
  if(!item||item.logoAssetKey||(data.seed.recurring??[]).some(row=>row.id===id)||data.state.recurringOverrides?.[id])return false;
  const legacy=[...(data.seed.transactions??[]),...Object.values(data.state.overrides??{}),...(data.state.customTransactions??[])];
  return !legacy.some(row=>row.recurringId===id)
    &&!(data.state.events??[]).some(event=>event.recurringId===id||event.parts?.some(part=>part.recurringId===id))
    &&!Object.values(data.state.reviewDecisions??{}).some(decision=>decision.parts?.some(part=>part.recurringId===id));
}

export function withoutRecurringDefinition(data:FinanceData,id:string):FinanceData{
  if(!canDeleteRecurringDefinition(data,id))throw new Error('Το πάγιο έχει ιστορικές αναφορές ή αποθηκευμένη εικόνα. Χρησιμοποίησε διακοπή.');
  return {...data,state:{...data.state,recurringCustom:(data.state.recurringCustom??[]).filter(item=>item.id!==id)}};
}

export function activeRecurringItems(data:FinanceData){return allRecurringItems(data).filter(item=>recurringStatus(item)==='active')}
export function inactiveRecurringItems(data:FinanceData){return allRecurringItems(data).filter(item=>recurringStatus(item)!=='active')}

export function recurringAccountChoice(availableAccountIds:string[],...preferred:Array<string|null|undefined>):string{
  const available=new Set(availableAccountIds);
  for(const candidate of preferred)if(candidate&&available.has(candidate))return candidate;
  return availableAccountIds[0]??'';
}

export function recurringAccountError(availableAccountIds:string[],accountId:string):string|null{
  if(!availableAccountIds.length)return 'Δεν υπάρχει διαθέσιμος λογαριασμός για αυτό το πάγιο. Πρόσθεσε ή ενεργοποίησε έναν λογαριασμό και δοκίμασε ξανά.';
  if(!accountId||!availableAccountIds.includes(accountId))return 'Ο επιλεγμένος λογαριασμός δεν είναι πλέον διαθέσιμος. Επίλεξε έναν από τους διαθέσιμους λογαριασμούς.';
  return null;
}

/** A corrected real payment keeps its owner-proven recurring identity.
 * Never derive this identity from equal names, dates or amounts. */
export function preserveRecurringPaymentLink(next:FinanceEvent,previous?:FinanceEvent|null){
  if(previous?.recurringId&&previous.kind==='expense'&&next.kind==='expense'){
    next.recurringId=previous.recurringId;
    if(previous.recurringCycle)next.recurringCycle={...previous.recurringCycle};
  }
  return next;
}
type HistoricalRecurringPayment=Pick<FinanceEvent,'id'|'date'|'createdAt'|'amount'|'note'|'accountId'|'recurringId'|'recurringCycle'>&{origin:'legacy';transactionId:string};

/** Read-only attribution of actual imported payments. These are projections,
 * never appended to state.events and never booked a second time. */
export function recurringPayments(data:FinanceData,itemId:string,asOf?:string):(FinanceEvent|HistoricalRecurringPayment)[]{
  const events=(data.state.events??[]).filter(event=>event.kind==='expense'&&event.recurringId===itemId&&(!asOf||event.date<=asOf));
  const historical:HistoricalRecurringPayment[]=[];
  if(allRecurringItems(data).some(item=>item.id===itemId)){
    const accounts=new Set(allAccounts(data).filter(account=>account.kind!=='credit').map(account=>account.id));
    for(const tx of effectiveLegacyTransactions(data)){
      if(tx.type!=='expense'||!tx.accountId||!accounts.has(tx.accountId)||(asOf&&tx.date>asOf))continue;
      if(tx.recurringId!==itemId&&!data.state.reviewDecisions?.[tx.id]?.parts?.some(part=>part.recurringId===itemId))continue;
      const semantic=effectiveLegacySemantics(data,tx);
      let cents=0;
      if(semantic.kind==='expense'&&tx.recurringId===itemId&&isPositiveCentExactMoneyValue(tx.amount))
        cents=moneyToCents(tx.amount);
      else if(semantic.kind==='split'&&!tx.recurringId){
        const parts=semantic.parts;
        const valid=parts.length>=2&&new Set(parts.map(part=>part.id)).size===parts.length&&
          isPositiveCentExactMoneyValue(tx.amount)&&parts.every(part=>isPositiveCentExactMoneyValue(part.amount))&&
          parts.reduce((sum,part)=>sum+moneyToCents(part.amount),0)===moneyToCents(tx.amount);
        if(valid)cents=parts.filter(part=>(part.kind??'expense')==='expense'&&part.recurringId===itemId).reduce((sum,part)=>sum+moneyToCents(part.amount),0);
      }
      if(Number.isSafeInteger(cents)&&cents>0)historical.push({id:'legacy:'+tx.id,transactionId:tx.id,origin:'legacy',date:tx.date,createdAt:tx.date+'T00:00:00Z',amount:centsToMoney(cents),note:tx.note,accountId:tx.accountId,recurringId:itemId});
    }
  }
  return [...events,...historical].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));
}

type RecurringPayment=FinanceEvent|HistoricalRecurringPayment;
const paymentCycleDate=(payment:RecurringPayment)=>payment.recurringCycle?.dueDate??payment.date;
const settlesCycle=(payment:RecurringPayment)=>payment.recurringCycle?.settled??true;
const settledMonth=(payments:RecurringPayment[],month:string)=>payments.some(payment=>settlesCycle(payment)&&paymentCycleDate(payment).slice(0,7)===month);
const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7));
/** Explicit dates identify the cycle month. A legacy linked nonmonthly charge
 * has a disjoint fallback window from its due month through the month before
 * the next cycle. An old linked charge must never settle two cycles. */
export const paymentMatchesCycle=(payment:RecurringPayment,item:RecurringItem,dueDate:string)=>{
  const distance=monthIndex(paymentCycleDate(payment))-monthIndex(dueDate);
  return payment.recurringCycle?distance===0:distance>=0&&distance<recurringCadence(item).months;
};

const explicitCycleDates=(payments:RecurringPayment[],date:string)=>[...new Set(payments.flatMap(payment=>payment.recurringCycle?.dueDate.slice(0,7)===date.slice(0,7)?[payment.recurringCycle.dueDate]:[]))].sort();
export const recurringCycleDate=(payments:RecurringPayment[],date:string)=>explicitCycleDates(payments,date)[0]??date;

/** Estimate of the still-unpaid portion, never a new ledger event or
 * proof of exact historical debt. A confirmed settlement closes the cycle
 * even if the actual amount differs from the preset. */
export function recurringCycleRemaining(data:FinanceData,item:RecurringItem,dueDate:string,asOf:string){
  const payments=recurringPayments(data,item.id,asOf).filter(payment=>paymentMatchesCycle(payment,item,dueDate));
  if(payments.some(settlesCycle))return 0;
  const explicitDates=explicitCycleDates(payments,dueDate);
  if(explicitDates.length>1)return null;
  const price=recurringPriceAt(item,explicitDates[0]??dueDate);
  if(!price)return null;
  const paid=payments.reduce((sum,payment)=>sum+moneyToCents(payment.amount),0);
  const remaining=moneyToCents(price.amount)-paid;
  // A non-final payment exhausting an estimate is not confirmed settlement.
  return remaining>0?centsToMoney(remaining):null;
}

export function typicalPaymentDay(data:FinanceData,item:RecurringItem,asOf?:string):number|null{
  const payments=recurringPayments(data,item.id,asOf);
  if(payments.length){
    const avg=payments.reduce((sum,event)=>sum+Number(paymentCycleDate(event).slice(8,10)),0)/payments.length;
    return Math.max(1,Math.min(31,Math.round(avg)));
  }
  if(item.firstExpectedDate)return Number(item.firstExpectedDate.slice(8,10))||null;
  return item.day??null;
}

function monthlyNextDate(data:FinanceData,item:RecurringItem,asOf:string){
  const first=validRecurringAnchor(item.firstExpectedDate);
  // A first-cycle charge can be paid before its stated first due day.
  // Preserve a future first cycle in another month, but never forecast the
  // already paid first month a second time.
  const payments=recurringPayments(data,item.id,asOf);
  const paidThisMonth=settledMonth(payments,asOf.slice(0,7));
  if(first&&first>asOf&&first.slice(0,7)!==asOf.slice(0,7)){
    let next:string|null=first,guard=0;
    while(next&&settledMonth(payments,next.slice(0,7))&&guard++<240)next=addRecurringInterval(next,item,Number(first.slice(8)));
    return next?recurringCycleDate(payments,next):null;
  }
  if(first&&first>asOf&&!paidThisMonth&&recurringCycleDate(payments,first)>=asOf)return recurringCycleDate(payments,first);
  const day=typicalPaymentDay(data,item,asOf);
  if(!day)return validRecurringAnchor(item.firstExpectedDate);
  const base=new Date(`${asOf}T12:00:00Z`);
  const build=(year:number,monthIndex:number)=>{const last=new Date(Date.UTC(year,monthIndex+1,0)).getUTCDate();return new Date(Date.UTC(year,monthIndex,Math.min(day,last),12))};
  let due=build(base.getUTCFullYear(),base.getUTCMonth());
  // A linked early payment settles this month's obligation even when the
  // derived typical billing day has not arrived yet.
  if(recurringCycleDate(payments,due.toISOString().slice(0,10))<asOf||paidThisMonth)due=build(base.getUTCFullYear(),base.getUTCMonth()+1);
  let guard=0;
  while(settledMonth(payments,due.toISOString().slice(0,7))&&guard++<120)
    due=build(due.getUTCFullYear(),due.getUTCMonth()+1);
  return recurringCycleDate(payments,due.toISOString().slice(0,10));
}

/** Nonmonthly cadence: preserve the configured anchor and the established
 * missed-cycle policy. An explicitly linked charge in a due month settles
 * that cycle even before its due day; it cannot also settle the prior cycle.
 * Outside the due month retain the existing late-payment window, not a
 * guessed identity from merchant, amount or unlinked transaction text. */
function nonmonthlyRecurringCycle(data:FinanceData,item:RecurringItem,asOf:string){
  const payments=recurringPayments(data,item.id,asOf);
  const anchor=validRecurringAnchor(item.firstExpectedDate)??(payments[0]?paymentCycleDate(payments[0]):null);
  if(!anchor)return null;
  const day=Number(anchor.slice(8));
  let next=anchor;
  let previous:string|null=null;
  let guard=0;
  while(recurringCycleDate(payments,next)<=asOf&&guard++<240){
    previous=recurringCycleDate(payments,next);
    const advanced=addRecurringInterval(next,item,day);
    if(!advanced||advanced<=next)return null;
    next=advanced;
  }
  if(recurringCycleDate(payments,next)<=asOf)return null;
  const paid=(due:string)=>payments.some(payment=>settlesCycle(payment)&&paymentMatchesCycle(payment,item,due));
  const nextPaid=paid(next);
  const previousPaid=previous!==null&&paid(previous);
  let upcoming=nextPaid?addRecurringInterval(next,item,day):next;
  let paidGuard=0;
  while(upcoming&&paid(upcoming)&&paidGuard++<240)
    upcoming=addRecurringInterval(upcoming,item,day);
  // A charge due today remains a possible forecast until actually paid.
  if(upcoming)upcoming=recurringCycleDate(payments,upcoming);
  return {previous,previousPaid,next:upcoming,forecast:previous===asOf&&!previousPaid?previous:upcoming};
}

export function nextRecurringDate(data:FinanceData,item:RecurringItem,asOf:string):string|null{
  if(recurringStatus(item)!=='active')return null;
  const cadence=recurringCadence(item);
  if(cadence.months===1)return monthlyNextDate(data,item,asOf);

  return nonmonthlyRecurringCycle(data,item,asOf)?.forecast??null;
}

function recurringDaysBetween(from:string,to:string){
  return Math.round((Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000);
}
function recurringMonthDate(asOf:string,day:number,offset=0){
  const base=new Date(asOf+'T12:00:00Z');
  const month=base.getUTCMonth()+offset;
  const last=new Date(Date.UTC(base.getUTCFullYear(),month+1,0)).getUTCDate();
  return new Date(Date.UTC(base.getUTCFullYear(),month,Math.min(Math.max(1,day),last),12)).toISOString().slice(0,10);
}

/** Outstanding dates are advisory cycle estimates, never new postings.
 * Preserve the established nonmonthly settlement window. For monthly items,
 * carry the immediately preceding cycle when its existence is supported by
 * a first-date anchor in that month or earlier linked payment history.
 * Missing older historical links alone do not prove an accumulated debt. */
export function recurringOverdueDates(data:FinanceData,item:RecurringItem,asOf:string):string[]{
  if(recurringStatus(item)!=='active')return [];
  const payments=recurringPayments(data,item.id,asOf);
  const months=new Set(payments.filter(settlesCycle).map(payment=>paymentCycleDate(payment).slice(0,7)));
  // Explicit partial-cycle evidence survives month/cadence rollovers. The
  // conservative legacy window does not erase an owner-attributed unpaid cycle.
  const explicit=payments.filter(payment=>payment.recurringCycle?.settled===false&&payment.recurringCycle.dueDate<asOf&&!payments.some(other=>settlesCycle(other)&&paymentMatchesCycle(other,item,payment.recurringCycle!.dueDate)))
    .map(payment=>payment.recurringCycle!.dueDate);
  const merge=(dates:string[])=>[...new Map([...dates,...explicit].map(date=>[date.slice(0,7),recurringCycleDate(payments,date)])).values()].sort();
  if(recurringCadence(item).months>1){
    const cycle=nonmonthlyRecurringCycle(data,item,asOf);
    return merge(cycle?.previous&&!cycle.previousPaid&&cycle.previous<asOf?[cycle.previous]:[]);
  }
  const first=validRecurringAnchor(item.firstExpectedDate);
  const day=typicalPaymentDay(data,item,asOf);
  if(!day||(first&&first>asOf))return merge([]);
  const previous=recurringMonthDate(asOf,day,-1);
  const current=recurringMonthDate(asOf,day);
  const previousMonth=previous.slice(0,7);
  const previousDue=recurringCycleDate(payments,first?.slice(0,7)===previousMonth?first:previous);
  const previousEvidence=first?.slice(0,7)===previousMonth||payments.some(payment=>payment.recurringCycle?.dueDate.slice(0,7)===previousMonth)||
    payments.some(payment=>paymentCycleDate(payment).slice(0,7)<previousMonth);
  const result:string[]=[];
  if(previousEvidence&&(!first||first<=previousDue)&&!months.has(previousMonth))result.push(previousDue);
  const currentDue=recurringCycleDate(payments,first?.slice(0,7)===current.slice(0,7)&&!payments.length?first:current);
  if(currentDue<asOf&&(!first||first<=currentDue)&&!months.has(currentDue.slice(0,7)))result.push(currentDue);
  return merge(result);
}

export function recurringDueCycle(data:FinanceData,item:RecurringItem,asOf:string){
  const overdue=recurringOverdueDates(data,item,asOf)[0];
  if(overdue)return {date:overdue,severity:'danger' as const,overdue:true};
  const next=nextRecurringDate(data,item,asOf);
  if(next&&recurringDaysBetween(asOf,next)>=0&&recurringDaysBetween(asOf,next)<=7)
    return {date:next,severity:'warning' as const,overdue:false};
  return null;
}

export function recurringPaymentOrder(data:FinanceData,asOf:string){
  return recurringUpcoming(data,asOf).map(row=>{
    const overdueDates=recurringOverdueDates(data,row.item,asOf);
    return {...row,overdueDates,overdueDate:overdueDates[0]??null};
  }).sort((a,b)=>(a.overdueDate??a.nextDate??'9999').localeCompare(b.overdueDate??b.nextDate??'9999')||
    a.item.name.localeCompare(b.item.name,'el')||a.item.id.localeCompare(b.item.id));
}

/** Presentation only: one definition per group; keep canonical cycle dates and
 * chronological ordering, without manufacturing a settled/overdue cycle. */
export function recurringPaymentGroups(rows:ReturnType<typeof recurringPaymentOrder>){
  const groups:{state:'overdue'|'upcoming'|'undated';rows:typeof rows}[]=[
    {state:'overdue',rows:[]},{state:'upcoming',rows:[]},{state:'undated',rows:[]},
  ];
  for(const row of rows)groups[row.overdueDates.length?0:row.nextDate?1:2].rows.push(row);
  return groups.filter(group=>group.rows.length>0);
}

/** Read-only chronological history, including inactive subscriptions and
 * actual linked imported payments. Never match by label or amount. */
export function recurringPaymentHistory(data:FinanceData,asOf:string){
  return allRecurringItems(data).flatMap(item=>recurringPayments(data,item.id,asOf).map(payment=>({item,payment})))
    .sort((a,b)=>a.payment.date.localeCompare(b.payment.date)||a.payment.createdAt.localeCompare(b.payment.createdAt)||
      a.item.id.localeCompare(b.item.id)||a.payment.id.localeCompare(b.payment.id));
}

export function recurringMonthlyTotal(data:FinanceData,asOf?:string){
  return activeRecurringItems(data).reduce((sum,item)=>{
    const price=asOf?recurringPriceAt(item,asOf):item;
    return sum+(price?recurringMonthlyEquivalent({...item,amount:price.amount}):0);
  },0);
}

export function recurringUpcoming(data:FinanceData,asOf:string){
  return activeRecurringItems(data).map(item=>({item,nextDate:nextRecurringDate(data,item,asOf),typicalDay:typicalPaymentDay(data,item,asOf),lastPayment:recurringPayments(data,item.id,asOf)[0]??null})).sort((a,b)=>(a.nextDate??'9999').localeCompare(b.nextDate??'9999')||a.item.name.localeCompare(b.item.name,'el'));
}
