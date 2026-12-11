import type { FinanceData } from '../types.js';
import { ApiError } from './api.js';
import { reviewEventDeletion, type EventDeletionReview } from './eventDeletionImpact.js';
import { removeSharedPurchase } from './sharedPurchases.js';
import { assertLoanLiabilityMutation } from './loans.js';

/** Same pure mutation for production and synthetic QA. A reviewed deletion
 * cannot remove a different revision or silently widen its linked scope. */
export function withoutReviewedEvent(data:FinanceData,id:string,expected:EventDeletionReview):FinanceData{
  const review=reviewEventDeletion(data,id);
  if(!review||expected.id!==id||review.fingerprint!==expected.fingerprint)
    throw new ApiError('Η κίνηση ή τα συνδεδεμένα μέρη της άλλαξαν. Κλείσε την επιβεβαίωση και έλεγξε ξανά την κίνηση.',409,'REVISION_CONFLICT');
  const event=(data.state.events??[]).find(row=>row.id===id)!;
  const next=event.sharedPurchaseGroupId?removeSharedPurchase(data,event.sharedPurchaseGroupId):
    {...data,state:{...data.state,events:(data.state.events??[]).filter(row=>row.id!==id&&row.feeForEventId!==id)}};
  if(event.loanId)assertLoanLiabilityMutation(data,next);
  return next;
}
