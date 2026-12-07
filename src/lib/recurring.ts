import type { FinanceData, FinanceEvent, RecurringItem, RecurringStatus } from '../types.js';
import { allAccounts, effectiveLegacySemantics, effectiveLegacyTransactions } from './domain.js';
import { centsToMoney, isPositiveCentExactMoneyValue, moneyToCents } from './money.js';
import { addRecurringInterval, advanceRecurringDate, recurringCadence, recurringMonthlyEquivalent, validRecurringAnchor } from './recurringCadence.js';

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

export function nextRecurringDate(data:FinanceData,item:RecurringItem,asOf:string):string|null{
  if(recurringStatus(item)!=='active')return null;
  const cadence=recurringCadence(item);
  if(cadence.months===1)return monthlyNextDate(data,item,asOf);

  const explicitAnchor=validRecurringAnchor(item.firstExpectedDate);
  if(explicitAnchor)return advanceRecurringDate(explicitAnchor,item,asOf);

  const lastPayment=recurringPayments(data,item.id,asOf)[0]?.date;
  if(lastPayment){
    const firstAfterPayment=addRecurringInterval(lastPayment,item);
    return firstAfterPayment?advanceRecurringDate(firstAfterPayment,item,asOf):null;
  }

  return null;
}

export function recurringMonthlyTotal(data:FinanceData){return activeRecurringItems(data).reduce((sum,item)=>sum+recurringMonthlyEquivalent(item),0)}

export function recurringUpcoming(data:FinanceData,asOf:string){
  return activeRecurringItems(data).map(item=>({item,nextDate:nextRecurringDate(data,item,asOf),typicalDay:typicalPaymentDay(data,item,asOf),lastPayment:recurringPayments(data,item.id,asOf)[0]??null})).sort((a,b)=>(a.nextDate??'9999').localeCompare(b.nextDate??'9999')||a.item.name.localeCompare(b.item.name,'el'));
}
