import type {FinanceData,FinanceEvent,RecurringItem} from '../types.js';
import {isValidDateOnly} from './dateOnly.js';
import {recurringCadence,validRecurringAnchor} from './recurringCadence.js';
import {allRecurringItems,paymentMatchesCycle,recurringPayments} from './recurring.js';

/** One cycle per service per month for supported cadences. Allow an evidenced
 * historical target even if the current schedule has since changed. */
export function recurringTargetError(data:FinanceData,item:RecurringItem,dueDate:string,previous?:FinanceEvent|null){
  if(!isValidDateOnly(dueDate))return 'Διάλεξε έγκυρη ημερομηνία κύκλου.';
  if(previous?.recurringCycle?.dueDate===dueDate)return null;
  const month=dueDate.slice(0,7);
  if(recurringPayments(data,item.id).some(payment=>(payment.recurringCycle?.dueDate??payment.date).slice(0,7)===month))return null;
  const anchor=validRecurringAnchor(item.firstExpectedDate);
  if(!anchor)return null;
  const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7));
  const distance=monthIndex(dueDate)-monthIndex(anchor);
  if(distance<0||distance%recurringCadence(item).months!==0)return 'Η ημερομηνία δεν αντιστοιχεί σε γνωστό κύκλο της επανάληψης.';
  return null;
}

export function recurringPaymentWarning(data:FinanceData,itemId:string,dueDate:string,date:string,amount:number|null,editingId?:string){
  const item=allRecurringItems(data).find(candidate=>candidate.id===itemId);
  return recurringPayments(data,itemId).some(payment=>payment.id!==editingId&&((item&&paymentMatchesCycle(payment,item,dueDate)&&(payment.recurringCycle?.settled??true))||
    (amount!==null&&payment.date===date&&payment.amount===amount)));
}
