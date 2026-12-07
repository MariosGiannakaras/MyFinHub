import type { LoanPaymentAllocation, LoanPrincipalBaseline, SupersededLoanPrincipalEvidence } from '../types.js';
import { isValidDateOnly } from './dateOnly.js';
import { centsToMoney } from './money.js';
import { loanPaymentAllocationCents, nonnegativeCents } from './loanLiabilityContract.js';

// Dated principal evidence is a loan-workspace/server concern, not bootstrap
// ledger construction. Keep it outside the eager event-shape contract.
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

export function isLoanPrincipalBaseline(value: unknown): value is LoanPrincipalBaseline {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = value as Record<string, unknown>;
  return Object.keys(fields).length === 2 && isValidDateOnly(fields.date) && nonnegativeCents(fields.principal) !== null;
}

/** Validate durable superseded evidence independently of the current anchor. */
export function isLoanPrincipalEvidenceHistory(value: unknown): value is SupersededLoanPrincipalEvidence[] {
  return Array.isArray(value) && value.length <= 1000 && value.every(item =>
    item && typeof item === 'object' && !Array.isArray(item) &&
    Object.keys(item).length === 3 &&
    isLoanPrincipalBaseline({date:item.date,principal:item.principal}) &&
    typeof item.reason === 'string' && /\S/u.test(item.reason) && Array.from(item.reason).length <= 500);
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
    if (typeof payment.id !== 'string' || !payment.id.trim()) return { status: 'invalid', reason: 'invalid-payment' };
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
