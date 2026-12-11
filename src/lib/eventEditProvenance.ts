import { lendingRepaymentLimit } from './lending.js';
import type { FinanceData, FinanceEvent } from '../types.js';

/**
 * A finance event's origin is historical provenance, not the actor on its
 * latest revision. Generic Quick Entry edits rebuild events; do not silently
 * erase non-editable lending/savings metadata on a note/amount correction.
 */
export function preserveEntryEditProvenance(next:FinanceEvent,previous:FinanceEvent|null|undefined){
  if(!previous)return next;
  if(previous.source)next.source=previous.source;
  if(previous.kind!==next.kind)return next;

  if(next.kind==='lending'&&previous.expectedReturnDate){
    // The editor has no due-date control. Do not make an inconsistent date
    // change look valid by dropping the owner-confirmed return date.
    if(next.date!==previous.date&&next.date>previous.expectedReturnDate)
      throw new Error('Η νέα ημερομηνία δανεισμού είναι μετά την ήδη καταγεγραμμένη αναμενόμενη επιστροφή. Διόρθωσε πρώτα τα στοιχεία της υποχρέωσης.');
    next.expectedReturnDate=previous.expectedReturnDate;
  }
  if(next.kind==='saving_cash_offset'&&previous.savingSource)
    next.savingSource=previous.savingSource;
  return next;
}

/** The reviewed event must still exist at the same revision; never recreate a removed edit. */
export function assertReviewedEvent(data:FinanceData,id:string,expectedUpdatedAt:string){
  const current=(data.state.events??[]).find(event=>event.id===id);
  if(!current||current.updatedAt!==expectedUpdatedAt)throw new Error('Η κίνηση έχει αλλάξει ή αφαιρεθεί. Ανανέωσε πριν συνεχίσεις.');
}

/** An edited write-off replaces its own old non-cash reduction, not another claim. */
export function assertWriteoffEdit(data:FinanceData,event:FinanceEvent,expectedUpdatedAt?:string){
  if(event.kind!=='lending_writeoff')return;
  const comparison=expectedUpdatedAt===undefined?data:{...data,state:{...data.state,events:(data.state.events??[]).filter(row=>row.id!==event.id)}};
  if(event.amount>lendingRepaymentLimit(comparison,event.person??'',event.date)+.005)throw new Error('Η διαγραφή υπερβαίνει τη διαθέσιμη απαίτηση στην επιλεγμένη ημερομηνία.');
}
