import { describe, expect, it } from 'vitest';
import { loanPaymentAllocationCents } from '../src/lib/loanLiabilityContract.js';
import { loanPrincipalAtDate } from '../src/lib/loanPrincipalEvidence.js';

const baseline = { date: '2026-11-30', principal: 100 };
const payment = { id: 'payment-1', date: '2026-12-01', amount: 25.37, allocation: { principal: 20.1, interest: 4.27, fee: 1 } };

describe('explicit non-card loan liability accounting', () => {
  it('distinguishes gross cash outflow, principal and actual spending in exact cents', () => {
    expect(loanPaymentAllocationCents(payment.amount, payment.allocation)).toEqual({ gross: 2537, principal: 2010, interest: 427, fee: 100, spending: 527 });
    expect(loanPaymentAllocationCents(0.3, { principal: 0.1, interest: 0.2, fee: 0 })).toEqual({ gross: 30, principal: 10, interest: 20, fee: 0, spending: 20 });
    expect(loanPaymentAllocationCents(1, { principal: 1, interest: 0, fee: 0 })?.spending).toBe(0);
    expect(loanPaymentAllocationCents(1, { principal: 0, interest: 0, fee: 1 })?.spending).toBe(100);
  });

  it('rejects missing, inconsistent, negative, sub-cent, nonnumeric or unsafe amounts', () => {
    for (const allocation of [undefined, null, [], {}, { principal: 1, interest: 0 }, { principal: 1, interest: 0, fee: 1 }, { principal: 1.005, interest: 0, fee: 0 }, { principal: 2, interest: -1, fee: 0 }, { principal: '1', interest: 0, fee: 0 }, { principal: Infinity, interest: 0, fee: 0 }]) {
      expect(loanPaymentAllocationCents(1, allocation)).toBeNull();
    }
    for (const amount of [0, -1, 1.005, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
      expect(loanPaymentAllocationCents(amount, { principal: 1, interest: 0, fee: 0 })).toBeNull();
    }
  });

  it('uses a verified closing-day principal, not the gross installments or historical paid count', () => {
    const earlier = { id: 'earlier', date: '2026-11-29', amount: 40 };
    const sameDay = { id: 'same-day', date: baseline.date, amount: 5 };
    const future = { ...payment, id: 'future', date: '2026-12-03' };
    expect(loanPrincipalAtDate(undefined, [payment], payment.date)).toEqual({ status: 'unknown', reason: 'missing-baseline' });
    expect(loanPrincipalAtDate(baseline, [earlier], earlier.date)).toEqual({ status: 'unknown', reason: 'before-baseline' });
    expect(loanPrincipalAtDate(baseline, [earlier, sameDay, payment], baseline.date)).toEqual({ status: 'known', principal: 100 });
    expect(loanPrincipalAtDate(baseline, [earlier, sameDay, future, payment], payment.date)).toEqual({ status: 'known', principal: 79.9 });
    expect(loanPrincipalAtDate(baseline, [future, payment], future.date)).toEqual({ status: 'known', principal: 59.8 });
  });

  it('retains unknown later allocations and rejects duplicate or excess principal, rather than clamping', () => {
    const unknown = { ...payment, id: 'unknown', allocation: undefined };
    expect(loanPrincipalAtDate(baseline, [payment, unknown], payment.date)).toEqual({ status: 'unknown', reason: 'unallocated-payment' });
    expect(loanPrincipalAtDate(baseline, [payment, payment], payment.date)).toEqual({ status: 'invalid', reason: 'duplicate-payment' });
    expect(loanPrincipalAtDate({ ...baseline, principal: 20 }, [payment], payment.date)).toEqual({ status: 'invalid', reason: 'excess-principal' });
    expect(loanPrincipalAtDate({ ...baseline, principal: 20.1 }, [payment], payment.date)).toEqual({ status: 'known', principal: 0 });
  });

  it('rejects invalid baseline/date and corrupt allocation without mutating input', () => {
    expect(loanPrincipalAtDate({ ...baseline, principal: 0.001 }, [], baseline.date)).toEqual({ status: 'invalid', reason: 'invalid-baseline' });
    expect(loanPrincipalAtDate({ ...baseline, date: '2026-11-31' }, [], payment.date)).toEqual({ status: 'invalid', reason: 'invalid-date' });
    expect(loanPrincipalAtDate(baseline, [{ ...payment, date: '2026-12-32' }], payment.date)).toEqual({ status: 'invalid', reason: 'invalid-date' });
    expect(loanPrincipalAtDate(baseline, [{ ...payment, allocation: { ...payment.allocation, fee: 0 } }], payment.date)).toEqual({ status: 'invalid', reason: 'invalid-payment' });
    const snapshot = JSON.stringify({ baseline, payment });
    loanPrincipalAtDate(baseline, [payment], payment.date);
    expect(JSON.stringify({ baseline, payment })).toBe(snapshot);
  });
});
