import type {FinanceData,FinanceEvent,RecurringItem,RecurringPricePoint} from '../types.js';
import {centsToMoney,moneyToCents,isPositiveCentExactMoneyValue} from './money.js';
import {isValidDateOnly} from './dateOnly.js';
type RecurringAmount=Pick<RecurringItem,'amount'|'amountMode'|'estimateMin'|'estimateMax'>;

const exactPositiveCents=(value:number)=>{
  const cents=moneyToCents(value);
  return Number.isSafeInteger(cents)&&cents>0&&Math.abs(value*100-cents)<1e-6;
};

/** Estimates do not post financial events or pretend to be actual bank charges. */
export function recurringVariableAmountError(item:RecurringAmount):string|null{
  const mode=item.amountMode??'fixed';
  if(mode!=='fixed'&&mode!=='variable')return 'Επίλεξε έγκυρο τύπο ποσού παγίου.';
  if(mode!=='variable')
    return item.estimateMin!==undefined||item.estimateMax!==undefined?'Το εύρος ποσού επιτρέπεται μόνο σε μεταβλητά πάγια.':null;
  if(!exactPositiveCents(item.amount))return 'Η εκτίμηση πρέπει να είναι θετικό ποσό με δύο δεκαδικά.';
  const min=item.estimateMin,max=item.estimateMax;
  if((min===undefined)!==(max===undefined))return 'Συμπλήρωσε και τα δύο άκρα του εύρους ή κανένα.';
  if(min!==undefined&&max!==undefined&&(!exactPositiveCents(min)||!exactPositiveCents(max)||min>item.amount||item.amount>max))
    return 'Το εύρος πρέπει να περιλαμβάνει την εκτίμηση και να χρησιμοποιεί λεπτά ευρώ.';
  return null;
}

export function recurringExpectedAmount(item:RecurringAmount){
  const error=recurringVariableAmountError(item);
  if(error)throw new Error(error);
  const estimated=item.amountMode==='variable';
  return {
    amount:centsToMoney(moneyToCents(item.amount)),
    confidence:estimated?'estimated' as const:'fixed' as const,
    min:estimated?item.estimateMin:undefined,
    max:estimated?item.estimateMax:undefined,
    label:estimated?'Εκτίμηση · όχι πραγματική χρέωση':'Σταθερό ποσό'
  };
}

const samePrice=(a:RecurringAmount,b:RecurringAmount)=>a.amount===b.amount&&(a.amountMode??'fixed')===(b.amountMode??'fixed')&&a.estimateMin===b.estimateMin&&a.estimateMax===b.estimateMax;
const point=(item:RecurringAmount,effectiveDate:string):RecurringPricePoint=>({effectiveDate,amount:item.amount,amountMode:item.amountMode??'fixed',estimateMin:item.estimateMin,estimateMax:item.estimateMax});

/** Legacy definitions retain their existing undated forecast preset. Once
 * dated prices exist, do not backfill pre-evidence amounts from today's price. */
export function recurringPriceAt(item:RecurringItem,date:string):RecurringAmount|null{
  const history=item.priceHistory;
  if(!history?.length)return item;
  for(let i=history.length-1;i>=0;i--)if(history[i].effectiveDate<=date)return history[i];
  return null;
}

export function recurringPriceHistoryError(item:RecurringItem):string|null{
  const history=item.priceHistory;
  if(history===undefined)return null;
  if(!Array.isArray(history)||!history.length||history.length>240)return 'Μη έγκυρο ιστορικό τιμών.';
  let last='';
  for(const entry of history){
    if(!entry||!isValidDateOnly(entry.effectiveDate)||entry.effectiveDate<=last||
      !isPositiveCentExactMoneyValue(entry.amount)||entry.amount>1_000_000_000||
      (entry.estimateMin??0)>1_000_000_000||(entry.estimateMax??0)>1_000_000_000||
      (entry.amountMode!=='fixed'&&entry.amountMode!=='variable')||
      recurringVariableAmountError(entry))return 'Μη έγκυρη ή διπλή ημερομηνία τιμής παγίου.';
    last=entry.effectiveDate;
  }
  return samePrice(item,history[history.length-1])?null:'Η προεπιλογή πρέπει να συμφωνεί με την τελευταία καταγεγραμμένη τιμή.';
}

/** A date-specific price edit, not a financial posting. Same-date correction
 * replaces that point; the existing revision history records the prior state.
 * For a future change to an undated preset, record today's observed preset
 * only from today, never from an inferred historical date. */
export function recordRecurringPrice(item:RecurringItem,previous:RecurringItem|undefined,effectiveDate:string,asOf:string):RecurringItem{
  if(!isValidDateOnly(effectiveDate)||!isValidDateOnly(asOf))throw new Error('Συμπλήρωσε έγκυρη ημερομηνία ισχύος τιμής.');
  // A metadata-only edit of an undated legacy definition must not fabricate
  // a price observation; an explicit dated correction must compare the
  // selected point, not today's or the latest future preset.
  if(previous&&!previous.priceHistory?.length&&samePrice(item,previous)&&effectiveDate===asOf)return item;
  const history=previous?.priceHistory?.slice()??[];
  if(!history.length&&previous&&effectiveDate>asOf&&isPositiveCentExactMoneyValue(previous.amount)&&!recurringVariableAmountError(previous))
    history.push(point(previous,asOf));
  const next=history.filter(entry=>entry.effectiveDate!==effectiveDate);
  next.push(point(item,effectiveDate));
  next.sort((a,b)=>a.effectiveDate.localeCompare(b.effectiveDate));
  const latest=next[next.length-1];
  const result={...item,amount:latest.amount,amountMode:latest.amountMode,estimateMin:latest.estimateMin,estimateMax:latest.estimateMax,priceHistory:next};
  const error=recurringPriceHistoryError(result);
  if(error)throw new Error(error);
  return result;
}

/** Actual money exists only in canonical linked expense events, not projections. */
export function recurringActualPayments(
  data:FinanceData,recurringId:string,fromDate:string,throughDate:string
):{events:FinanceEvent[];amount:number}{
  const events=(data.state.events??[]).filter(event=>
    event.kind==='expense'&&event.recurringId===recurringId&&
    event.date>=fromDate&&event.date<=throughDate
  ).slice().sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  const total=events.reduce((sum,event)=>sum+moneyToCents(event.amount),0);
  if(!Number.isSafeInteger(total))throw new Error('Μη έγκυρο πραγματικό ποσό πληρωμών.');
  return {events,amount:centsToMoney(total)};
}
