import type { FinanceData, FinanceEvent, RecurringItem, RecurringStatus } from '../types.js';
import { allAccounts, effectiveLegacySemantics, effectiveLegacyTransactions } from './domain.js';
import { centsToMoney, isPositiveCentExactMoneyValue, moneyToCents } from './money.js';
import { addRecurringInterval, recurringCadence, recurringMonthlyEquivalent, validRecurringAnchor } from './recurringCadence.js';

export function recurringStatus(item:RecurringItem):RecurringStatus{
  if(!item.active)return item.status==='paused'?'paused':'stopped';
  return item.status??'active';
}

export function allRecurringItems(data:FinanceData):RecurringItem[]{
  const seeded=(data.seed.recurring??[]).map(item=>data.state.recurringOverrides?.[item.id]??item);
  return [...seeded,...(data.state.recurringCustom??[])];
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
  if(previous?.recurringId&&previous.kind==='expense'&&next.kind==='expense')next.recurringId=previous.recurringId;
  return next;
}
type HistoricalRecurringPayment=Pick<FinanceEvent,'id'|'date'|'createdAt'|'amount'|'note'|'accountId'|'recurringId'>&{origin:'legacy';transactionId:string};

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

export function typicalPaymentDay(data:FinanceData,item:RecurringItem,asOf?:string):number|null{
  const payments=recurringPayments(data,item.id,asOf);
  if(payments.length){
    const avg=payments.reduce((sum,event)=>sum+Number(event.date.slice(8,10)),0)/payments.length;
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
  const paidThisMonth=recurringPayments(data,item.id,asOf).some(e=>e.date.slice(0,7)===asOf.slice(0,7));
  if(first&&first>asOf&&!(paidThisMonth&&first.slice(0,7)===asOf.slice(0,7)))return first;
  const day=typicalPaymentDay(data,item,asOf);
  if(!day)return validRecurringAnchor(item.firstExpectedDate);
  const base=new Date(`${asOf}T12:00:00Z`);
  const build=(year:number,monthIndex:number)=>{const last=new Date(Date.UTC(year,monthIndex+1,0)).getUTCDate();return new Date(Date.UTC(year,monthIndex,Math.min(day,last),12))};
  let due=build(base.getUTCFullYear(),base.getUTCMonth());
  // A linked early payment settles this month's obligation even when the
  // derived typical billing day has not arrived yet.
  if(due.getTime()<base.getTime()||paidThisMonth)due=build(base.getUTCFullYear(),base.getUTCMonth()+1);
  return due.toISOString().slice(0,10);
}

/** Nonmonthly cadence: preserve the configured anchor and the established
 * missed-cycle policy. An explicitly linked charge in a due month settles
 * that cycle even before its due day; it cannot also settle the prior cycle.
 * Outside the due month retain the existing late-payment window, not a
 * guessed identity from merchant, amount or unlinked transaction text. */
export function nonmonthlyRecurringCycle(data:FinanceData,item:RecurringItem,asOf:string){
  const payments=recurringPayments(data,item.id,asOf);
  const anchor=validRecurringAnchor(item.firstExpectedDate);
  let next=anchor??(payments[0]?addRecurringInterval(payments[0].date,item):null);
  if(!next)return null;
  let previous:string|null=null,cycleStart:string|null=anchor?null:payments[0]?.date??null;
  let guard=0;
  while(next<=asOf&&guard++<240){
    cycleStart=previous??cycleStart;previous=next;
    const advanced=addRecurringInterval(next,item);
    if(!advanced||advanced<=next)return null;
    next=advanced;
  }
  if(next<=asOf)return null;
  const nextMonth=next.slice(0,7);
  const nextPaid=payments.some(payment=>payment.date.slice(0,7)===nextMonth);
  const previousPaid=Boolean(previous)&&payments.some(payment=>
    payment.date.slice(0,7)<nextMonth&&
    (!cycleStart||payment.date.slice(0,7)>cycleStart.slice(0,7)));
  const upcoming=nextPaid?addRecurringInterval(next,item):next;
  // A charge due today remains a possible forecast until actually paid.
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

export function recurringDueCycle(data:FinanceData,item:RecurringItem,asOf:string){
  if(recurringStatus(item)!=='active')return null;
  if(recurringCadence(item).months>1){
    const cycle=nonmonthlyRecurringCycle(data,item,asOf);
    if(!cycle)return null;
    if(cycle.previous&&!cycle.previousPaid)return {date:cycle.previous,severity:'danger' as const,overdue:true};
    if(cycle.next&&recurringDaysBetween(asOf,cycle.next)<=7)return {date:cycle.next,severity:'warning' as const,overdue:false};
    return null;
  }
  const first=validRecurringAnchor(item.firstExpectedDate);
  const paidThisMonth=recurringPayments(data,item.id,asOf).some(event=>event.date>=`${asOf.slice(0,7)}-01`&&event.date<=asOf);
  // A first payment booked early in the very same month settles that cycle.
  // A future first date in a later month is still authoritative.
  if(first&&first>asOf&&!(paidThisMonth&&first.slice(0,7)===asOf.slice(0,7))){
    return recurringDaysBetween(asOf,first)<=7?{date:first,severity:'warning' as const,overdue:false}:null;
  }
  const day=typicalPaymentDay(data,item,asOf);if(!day)return null;
  const current=recurringMonthDate(asOf,day);
  if(current<=asOf&&!paidThisMonth)return {date:current,severity:'danger' as const,overdue:true};
  if(current>asOf&&!paidThisMonth&&recurringDaysBetween(asOf,current)<=7)return {date:current,severity:'warning' as const,overdue:false};
  if(paidThisMonth){const next=recurringMonthDate(asOf,day,1);if(recurringDaysBetween(asOf,next)<=7)return {date:next,severity:'warning' as const,overdue:false}}
  return null;
}

/** Use the same recognized outstanding due cycle for Attention, ordering and liquidity.
 * Do not fabricate a complete arrears history from incomplete historical links. */
export function recurringOverdueDate(data:FinanceData,item:RecurringItem,asOf:string){
  const due=recurringDueCycle(data,item,asOf);
  return due?.overdue&&due.date<asOf?due.date:null;
}

export function recurringPaymentOrder(data:FinanceData,asOf:string){
  return recurringUpcoming(data,asOf).map(row=>({...row,overdueDate:recurringOverdueDate(data,row.item,asOf)}))
    .sort((a,b)=>(a.overdueDate??a.nextDate??'9999').localeCompare(b.overdueDate??b.nextDate??'9999')||
      a.item.name.localeCompare(b.item.name,'el')||a.item.id.localeCompare(b.item.id));
}

export function recurringMonthlyTotal(data:FinanceData){return activeRecurringItems(data).reduce((sum,item)=>sum+recurringMonthlyEquivalent(item),0)}

export function recurringUpcoming(data:FinanceData,asOf:string){
  return activeRecurringItems(data).map(item=>({item,nextDate:nextRecurringDate(data,item,asOf),typicalDay:typicalPaymentDay(data,item,asOf),lastPayment:recurringPayments(data,item.id,asOf)[0]??null})).sort((a,b)=>(a.nextDate??'9999').localeCompare(b.nextDate??'9999')||a.item.name.localeCompare(b.item.name,'el'));
}
