import { isValidDateOnly } from './dateOnly.js';
import { isPositiveCentExactMoneyValue, moneyToCents } from './money.js';

import type { FinanceEvent } from '../types.js';

export function nonnegativeCents(value: unknown): number | null {
  if (typeof value !== 'number' || value < 0) return null;
  const cents = moneyToCents(value);
  return Number.isSafeInteger(cents) && Math.abs(value * 100 - cents) <= 1e-6 ? cents : null;
}

/** Validate explicit components without rounding unknown or sub-cent values.
 * The gross amount is one cash outflow; only interest and fees are spending. */
export function loanPaymentAllocationCents(amount: number, allocation: unknown) {
  if (!isPositiveCentExactMoneyValue(amount) || !allocation || typeof allocation !== 'object' || Array.isArray(allocation)) return null;
  const fields = allocation as Record<string, unknown>;
  if (Object.keys(fields).length !== 3 || !['principal', 'interest', 'fee'].every(key => Object.prototype.hasOwnProperty.call(fields, key))) return null;
  const principal = nonnegativeCents(fields.principal);
  const interest = nonnegativeCents(fields.interest);
  const fee = nonnegativeCents(fields.fee);
  if (principal === null || interest === null || fee === null) return null;
  const gross = moneyToCents(amount);
  const spending = interest + fee;
  const total = principal + spending;
  if (!Number.isSafeInteger(total) || total !== gross) return null;
  return { gross, principal, interest, fee, spending };
}

/** One real account outflow, no synthetic card leg or independent fee posting. */
export function loanLiabilityEventError(event: FinanceEvent): string | null {
  if (event.kind !== 'loan_payment') return event.loanAllocation === undefined ? null : 'Loan allocation on a different event kind.';
  const allocation = loanPaymentAllocationCents(event.amount, event.loanAllocation);
  if (!allocation || !event.loanId?.trim() || !isValidDateOnly(event.date) ||
      !event.accountId?.trim() || event.accountId === 'credit-card' ||
      typeof event.installmentCount !== 'number' || !Number.isInteger(event.installmentCount) ||
      event.installmentCount < 0 || event.installmentCount > 100000 ||
      (allocation.spending > 0 && !event.category?.trim())) return 'Invalid explicit loan payment.';
  if (event.fromAccountId !== undefined || event.toAccountId !== undefined || event.cardId !== undefined ||
      event.statementId !== undefined || event.recurringId !== undefined || event.person !== undefined ||
      event.counterpartyId !== undefined || event.expectedReturnDate !== undefined ||
      event.funding !== undefined || event.parts !== undefined || event.feeForEventId !== undefined ||
      event.sharedPurchaseGroupId !== undefined || event.repaymentForEventId !== undefined ||
      event.savingSource !== undefined || (event.savingAmount !== undefined && event.savingAmount !== 0) ||
      (event.receivableDelta !== undefined && event.receivableDelta !== 0) || (event.creditDelta !== undefined && event.creditDelta !== 0) ||
      event.legs.length !== 1 || event.legs[0]?.accountId !== event.accountId ||
      !isPositiveCentExactMoneyValue(-event.legs[0].amount) ||
      moneyToCents(event.legs[0].amount) !== -allocation.gross) return 'Invalid loan payment ledger or cross-domain metadata.';
  return null;
}
