import type { FinanceData } from '../types.js';

/** Disclose effects of the canonical whole-group/linked-fee deletion before consent. */
export function eventDeletionImpact(data:FinanceData,id:string|null|undefined){
  if(!id)return '';
  const events=data.state.events??[];
  const event=events.find(row=>row.id===id);
  if(event?.sharedPurchaseGroupId)return ' Η σύνθετη κίνηση και όλα τα συνδεδεμένα μέρη της αφαιρούνται μαζί.';
  if(events.some(row=>row.feeForEventId===id))return ' Θα αφαιρεθεί επίσης η συνδεδεμένη προμήθεια.';
  return '';
}
