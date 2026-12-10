import type { EventKind, FinanceData } from '../types.js';

export function eventDeletionImpact(data:FinanceData,id:string|null|undefined){
  if(!id)return '';
  const events=data.state.events??[];
  const event=events.find(row=>row.id===id);
  if(event?.sharedPurchaseGroupId)return ' Η σύνθετη κίνηση και όλα τα συνδεδεμένα μέρη της αφαιρούνται μαζί.';
  if(events.some(row=>row.feeForEventId===id))return ' Θα αφαιρεθεί επίσης η συνδεδεμένη προμήθεια.';
  if(event?.feeForEventId)return ' Αφαιρείται μόνο η προμήθεια, όχι η κύρια κίνηση.';
  return '';
}

export type EventDeletionReview={id:string;kind:EventKind;fingerprint:string;impact:string};

/** Capture the reviewed target and every linked member, not the next live row
 * with the same ID. Full record equality also detects metadata-only edits. */
export function reviewEventDeletion(data:FinanceData,id:string):EventDeletionReview|null{
  const events=data.state.events??[],event=events.find(row=>row.id===id);
  if(!event)return null;
  const root=event.sharedPurchaseGroupId??event.feeForEventId??id;
  const related=events.filter(row=>row.id===id||row.id===root||row.sharedPurchaseGroupId===root||row.feeForEventId===root||row.repaymentForEventId===root).sort((a,b)=>a.id.localeCompare(b.id));
  const scheduled=(data.state.scheduled??[]).filter(row=>related.some(event=>event.id===row.completedEventId)).sort((a,b)=>a.id.localeCompare(b.id));
  return {id,kind:event.kind,fingerprint:JSON.stringify([related,scheduled]),impact:eventDeletionImpact(data,id)};
}
