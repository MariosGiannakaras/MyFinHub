import { isValidDateOnly } from './dateOnly.js';
import { centsToMoney, isPositiveCentExactMoneyValue, moneyToCents } from './money.js';

/** An owner-evidenced outstanding principal at the end of a calendar day.
 * It is not the gross installment obligation or an inferred amortization. */
export interface LoanPrincipalBaseline {
  date: string;
  principal: number;
}

/** Actual components of one non-card liability payment, in EUR. */
export interface LoanPaymentAllocation {
  principal: number;
  interest: number;
  fee: number;
}

interface LoanLiabilityPaymentEvidence {
  id: string;
  date: string;
  amount: number;
  allocation?: LoanPaymentAllocation;
}

type LoanPrincipalProjection =
  | { status: 'known'; principal: number }
  | { status: 'unknown'; reason: 'missing-baseline' | 'before-baseline' | 'unallocated-payment' }
  | { status: 'invalid'; reason: 'invalid-date' | 'invalid-baseline' | 'invalid-payment' | 'duplicate-payment' | 'excess-principal' };

function nonnegativeCents(value: unknown): number | null {
  if (typeof value !== 'number' || value < 0) return null;
  const cents = moneyToCents(value);
  return Number.isSafeInteger(cents) && Math.abs(value * 100 - cents) <= 1e-6 ? cents : null;
}

/** Validate explicit components without rounding unknown or sub-cent values.
 * The gross amount is one cash outflow; only interest and fees are spending. */
export function loanPaymentAllocationCents(amount: number, allocation: unknown) {
  if (!isPositiveCentExactMoneyValue(amount) || !allocation || typeof allocation !== 'object' || Array.isArray(allocation)) return null;
  const fields = allocation as Record<string, unknown>;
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

/** Project principal from a single verified closing-day baseline and the
 * canonical payments for that loan only. Earlier/same-day payments are already
 * reflected in the baseline. A later unknown allocation makes the answer
 * unknown, never zero or gross outstanding. No prospective interest is added. */
export function loanPrincipalAtDate(baseline: LoanPrincipalBaseline | undefined, payments: readonly LoanLiabilityPaymentEvidence[], asOf: string): LoanPrincipalProjection {
  if (!isValidDateOnly(asOf)) return { status: 'invalid', reason: 'invalid-date' };
  if (!baseline) return { status: 'unknown', reason: 'missing-baseline' };
  if (!isValidDateOnly(baseline.date)) return { status: 'invalid', reason: 'invalid-date' };
  let remaining = nonnegativeCents(baseline.principal);
  if (remaining === null) return { status: 'invalid', reason: 'invalid-baseline' };
  if (asOf < baseline.date) return { status: 'unknown', reason: 'before-baseline' };
  const seen = new Set<string>();
  let incomplete = false;
  for (const payment of payments) {
    if (!isValidDateOnly(payment.date)) return { status: 'invalid', reason: 'invalid-date' };
    if (payment.date <= baseline.date || payment.date > asOf) continue;
    if (typeof payment.id !== 'string' || !payment.id.trim() || !isPositiveCentExactMoneyValue(payment.amount)) return { status: 'invalid', reason: 'invalid-payment' };
    if (seen.has(payment.id)) return { status: 'invalid', reason: 'duplicate-payment' };
    seen.add(payment.id);
    if (payment.allocation === undefined) {
      incomplete = true;
      continue;
    }
    const allocation = loanPaymentAllocationCents(payment.amount, payment.allocation);
    if (!allocation) return { status: 'invalid', reason: 'invalid-payment' };
    if (allocation.principal > remaining) return { status: 'invalid', reason: 'excess-principal' };
    remaining -= allocation.principal;
  }
  if (incomplete) return { status: 'unknown', reason: 'unallocated-payment' };
  return { status: 'known', principal: centsToMoney(remaining) };
}
