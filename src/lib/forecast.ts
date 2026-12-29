import { accountBalances, allAccounts } from './domain.js';
import { addCalendarDays, availableCalendarDays, calendarDateInMonth, isValidDateOnly } from './dateOnly.js';
import { isExternalLoanLiability, isSelfLoan, loanOutstanding, loanPaidAmount, loanPaymentEvents, loanPaymentInstallmentCount, loanRemainingInstallments, typicalLoanPaymentDay } from './loans.js';
import { centsToMoney, moneyToCents } from './money.js';
import { activeRecurringItems, nextRecurringDate, recurringOverdueDates, recurringCycleRemaining, typicalPaymentDay, recurringPayments, recurringCycleDate } from './recurring.js';
import { recurringPriceAt } from './recurringVariable.js';
import { addRecurringInterval, recurringCadence, validRecurringAnchor } from './recurringCadence.js';
import { pendingScheduled } from './scheduled.js';
import type { FinanceData, LedgerLeg, Loan } from '../types.js';

export type ForecastHorizon = 30 | 60 | 90;
type ForecastSource = 'scheduled' | 'recurring' | 'loan' | 'dated_event';

interface ForecastMovement {
  id: string;
  date: string;
  label: string;
  source: ForecastSource;
  category?: string;
  originalDueDate?: string;
  legs: LedgerLeg[];
  portfolioDelta: number;
}

export interface ForecastPoint {
  date: string;
  portfolio: number;
  balances: Record<string, number>;
}

interface ForecastAccountSummary {
  accountId: string;
  current: number;
  projected: number;
  minimum: number;
  firstLowDate: string | null;
  firstNegativeDate: string | null;
}

export interface CashFlowForecast {
  asOf: string;
  endDate: string;
  horizon: ForecastHorizon;
  /** False when the requested horizon extends beyond supported calendar dates. */
  horizonComplete: boolean;
  currentPortfolio: number;
  projectedPortfolio: number;
  minimumPortfolio: number;
  minimumPortfolioDate: string;
  points: ForecastPoint[];
  movements: ForecastMovement[];
  accounts: ForecastAccountSummary[];
  omitted: string[];
  sourceCounts: Record<ForecastSource, number>;
  insufficientData: boolean;
}

export const LOW_BALANCE_THRESHOLD = 100;

export function addDays(value: string, days: number) {
  return addCalendarDays(value, days);
}

function nextMonthlyDate(from: string, day: number) {
  const candidate=calendarDateInMonth(from,day);
  return candidate&&candidate<from?calendarDateInMonth(from,day,1):candidate;
}

function followingMonthlyDate(value: string, day: number) {
  return calendarDateInMonth(value,day,1);
}

function effectiveLoans(data: FinanceData): Loan[] {
  const seeded = (data.seed.loans ?? []).map((loan) => data.state.loanOverrides?.[loan.id] ?? loan);
  return [...seeded, ...(data.state.customLoans ?? [])];
}

function portfolioDelta(legs: LedgerLeg[], ids: Set<string>) {
  return legs.reduce((sum, leg) => ids.has(leg.accountId) ? sum + Number(leg.amount || 0) : sum, 0);
}

function pushMovement(target: ForecastMovement[], movement: Omit<ForecastMovement, 'portfolioDelta'>, ids: Set<string>) {
  target.push({ ...movement, portfolioDelta: portfolioDelta(movement.legs, ids) });
}

function recurringMovements(data: FinanceData, asOf: string, endDate: string, ids: Set<string>, omitted: string[]) {
  const result: ForecastMovement[] = [];
  for (const item of activeRecurringItems(data)) {
    if (!ids.has(item.accountId)) {
      omitted.push(`Το πάγιο «${item.name}» δεν προβλήθηκε επειδή ο λογαριασμός του δεν είναι διαθέσιμος.`);
      continue;
    }
    const first = nextRecurringDate(data, item, asOf);
    for(const overdue of recurringOverdueDates(data,item,asOf)) {
      const remaining=recurringCycleRemaining(data,item,overdue,endDate);
      if(overdue===first)continue;
      if(remaining===null){omitted.push(`Άγνωστο υπολειπόμενο ποσό: ${item.name} · ${overdue}`);continue;}
      if(remaining<=0)continue;
      pushMovement(result,{
        id:`forecast-recurring-${item.id}-${overdue}`,date:asOf,originalDueDate:overdue,
        label:`Ληξιπρόθεσμο: ${item.name}${recurringPriceAt(item,overdue)?.amountMode==='variable'?' (εκτίμηση)':''}`,
        source:'recurring',category:item.category,
        legs:[{accountId:item.accountId,amount:-remaining}],
      },ids);
    }
    if(!first){omitted.push(`Δεν υπάρχει αρκετή πληροφορία επόμενης ημερομηνίας για το πάγιο «${item.name}».`);continue;}
    let date = first;
    const payments=recurringPayments(data,item.id,asOf);
    const day=recurringCadence(item).months===1?(typicalPaymentDay(data,item,asOf)??Number(first.slice(8))):Number((validRecurringAnchor(item.firstExpectedDate)??first).slice(8));
    let index = 0;
    while (date.slice(0,7) <= endDate.slice(0,7)) {
      const due=recurringCycleDate(payments,date);
      const remaining=recurringCycleRemaining(data,item,due,endDate);
      if(due>=asOf&&due<=endDate&&remaining===null)omitted.push(`Άγνωστο υπολειπόμενο ποσό: ${item.name} · ${due}`);
      else if(due>=asOf&&due<=endDate&&remaining!==null&&remaining>0)pushMovement(result, {
        id: `forecast-recurring-${item.id}-${due}`,
        date:due,
        label: recurringPriceAt(item,due)?.amountMode==='variable'?`Εκτίμηση: ${item.name}`:item.name,
        source: 'recurring',
        category: item.category,
        legs: [{ accountId: item.accountId, amount: -remaining }],
      }, ids);
      const next = addRecurringInterval(date, item,day);
      if (!next || next <= date) break;
      date = next;
      index += 1;
      if (index > 120) break;
    }
  }
  return result;
}

function loanMovements(data: FinanceData, asOf: string, endDate: string, ids: Set<string>, omitted: string[]) {
  const result: ForecastMovement[] = [];
  for (const loan of effectiveLoans(data)) {
    const external = isExternalLoanLiability(loan);
    // Future dated postings already have their own ledger movements below.
    // Reserve their gross and completed counts before estimating unbooked
    // installments; do not change the preset or infer a partial cycle amount.
    const remaining = loanRemainingInstallments(data, loan, external ? endDate : asOf);
    let gross = external ? moneyToCents(loanOutstanding(data, loan, endDate)) : Infinity;
    if (external && (remaining <= 0 || gross <= 0)) {
      if ((remaining > 0) !== (gross > 0) || loanPaidAmount(data,loan,endDate)>loan.total-(loan.forgivenAmount??0)+.005)
        omitted.push(`Η υποχρέωση «${loan.name}» έχει ασυμφωνία υπολειπόμενων δόσεων και συνολικού ποσού. Χρειάζεται επιβεβαίωση στοιχείων.`);
      continue;
    }
    if (remaining <= 0 || Number(loan.installment || 0) <= 0) continue;
    if (isSelfLoan(loan)) {
      omitted.push(`Το εσωτερικό δάνειο «${loan.name}» δεν προβλήθηκε επειδή δεν υπάρχει ρητός λογαριασμός προορισμού για ουδέτερη εσωτερική μεταφορά.`);
      continue;
    }
    const accountId = loan.defaultAccountId || data.state.settings.defaultLoanAccount;
    if (!accountId || !ids.has(accountId)) {
      omitted.push(`Η δόση «${loan.name}» δεν προβλήθηκε επειδή ο λογαριασμός πληρωμής δεν είναι διαθέσιμος.`);
      continue;
    }
    const day = typicalLoanPaymentDay(data, loan, asOf);
    if (!day) {
      omitted.push(`Η δόση «${loan.name}» δεν προβλήθηκε επειδή δεν υπάρχει γνωστή ημέρα πληρωμής.`);
      continue;
    }
    if(loan.firstExpectedDate&&!isValidDateOnly(loan.firstExpectedDate)){
      omitted.push(`Η δόση «${loan.name}» δεν προβλήθηκε επειδή η πρώτη ημερομηνία δεν είναι έγκυρη.`);
      continue;
    }
    let date = loan.firstExpectedDate && loan.firstExpectedDate >= asOf ? loan.firstExpectedDate : nextMonthlyDate(asOf, day);
    // Do not forecast another installment in a cycle already settled early.
    if(date&&date.slice(0,7)===asOf.slice(0,7)&&loanPaymentEvents(data,loan,asOf).some(e=>loanPaymentInstallmentCount(e)>0&&e.date<=asOf&&e.date.slice(0,7)===asOf.slice(0,7)))date=followingMonthlyDate(date,day);
    const bookedMonths = external ? new Set(loanPaymentEvents(data,loan,endDate)
      .filter(event=>loanPaymentInstallmentCount(event)>0)
      .map(event=>event.date.slice(0,7))) : new Set<string>();
    let count = 0;
    while (date && date <= endDate && count < remaining && gross > 0) {
      if (bookedMonths.has(date.slice(0,7))) { date = followingMonthlyDate(date,day); continue; }
      const amount = external ? centsToMoney(Math.min(gross,moneyToCents(loan.installment))) : Math.abs(Number(loan.installment || 0));
      if (!Number.isFinite(amount) || amount<=0) break;
      pushMovement(result, {
        id: `forecast-loan-${loan.id}-${date}-${count}`,
        date,
        label: loan.name,
        source: 'loan',
        legs: [{ accountId, amount: -amount }],
      }, ids);
      if(external)gross-=moneyToCents(amount);
      date = followingMonthlyDate(date, day);
      count += 1;
    }
    if(external&&((gross<=0&&count<remaining)||(count===remaining&&gross>0)))
      omitted.push(`Η πλήρης κάλυψη των δόσεων «${loan.name}» δεν συμφωνεί με το υπολειπόμενο συνολικό ποσό. Δεν εκτιμήθηκαν πρόσθετες δόσεις ή τόκοι.`);
  }
  return result;
}

function scheduledMovements(data: FinanceData, asOf: string, endDate: string, ids: Set<string>, omitted: string[]) {
  const result: ForecastMovement[] = [];
  for (const item of pendingScheduled(data)) {
    if (item.dueDate > endDate) continue;
    const date = item.dueDate < asOf ? asOf : item.dueDate;
    if (item.kind === 'transfer') {
      if (!item.fromAccountId || !item.toAccountId || !ids.has(item.fromAccountId) || !ids.has(item.toAccountId) || item.fromAccountId === item.toAccountId) {
        omitted.push(`Η προγραμματισμένη μεταφορά «${item.note}» δεν προβλήθηκε επειδή οι λογαριασμοί της δεν είναι πλέον έγκυροι.`);
        continue;
      }
      pushMovement(result, {
        id: `forecast-scheduled-${item.id}`,
        date,
        label: item.note,
        source: 'scheduled',
        legs: [{ accountId: item.fromAccountId, amount: -Math.abs(item.amount) }, { accountId: item.toAccountId, amount: Math.abs(item.amount) }],
      }, ids);
      continue;
    }
    if (!item.accountId || !ids.has(item.accountId)) {
      omitted.push(`Η προγραμματισμένη κίνηση «${item.note}» δεν προβλήθηκε επειδή ο λογαριασμός της δεν είναι διαθέσιμος.`);
      continue;
    }
    pushMovement(result, {
      id: `forecast-scheduled-${item.id}`,
      date,
      label: item.note,
      source: 'scheduled',
      category: item.category,
      legs: [{ accountId: item.accountId, amount: item.kind === 'income' ? Math.abs(item.amount) : -Math.abs(item.amount) }],
    }, ids);
  }
  return result;
}

function futureDatedEvents(data: FinanceData, asOf: string, endDate: string, ids: Set<string>) {
  const result: ForecastMovement[] = [];
  for (const event of data.state.events ?? []) {
    if (event.date <= asOf || event.date > endDate) continue;
    const legs = event.legs.filter((leg) => ids.has(leg.accountId));
    if (!legs.length) continue;
    pushMovement(result, {
      id: `forecast-event-${event.id}`,
      date: event.date,
      label: event.note,
      source: 'dated_event',
      category: event.category,
      legs,
    }, ids);
  }
  return result;
}

export function cashFlowForecast(data: FinanceData, asOf: string, horizon: ForecastHorizon): CashFlowForecast {
  if(!isValidDateOnly(asOf)||![30,60,90].includes(horizon))throw new Error('Μη έγκυρη ημερομηνία ή ορίζοντας πρόβλεψης.');
  const requestedEnd=availableCalendarDays(asOf,horizon);
  const endDate=requestedEnd??'9999-12-31';
  const horizonComplete=requestedEnd!==null;
  const accounts = allAccounts(data).filter((account) => account.kind !== 'credit');
  const ids = new Set(accounts.map((account) => account.id));
  const current = accountBalances(data, asOf);
  const balances = Object.fromEntries(accounts.map((account) => [account.id, Number(current[account.id] || 0)]));
  const currentPortfolio = Object.values(balances).reduce((sum, value) => sum + value, 0);
  const omitted: string[] = horizonComplete?[]:['Μερικός ορίζοντας: η πρόβλεψη σταματά στο τέλος του υποστηριζόμενου ημερολογίου (31/12/9999).'];
  const movements = [
    ...scheduledMovements(data, asOf, endDate, ids, omitted),
    ...recurringMovements(data, asOf, endDate, ids, omitted),
    ...loanMovements(data, asOf, endDate, ids, omitted),
    ...futureDatedEvents(data, asOf, endDate, ids),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source) || a.id.localeCompare(b.id));

  const minimumByAccount = { ...balances };
  const firstLow: Record<string, string | null> = Object.fromEntries(accounts.map((account) => [account.id, balances[account.id] < LOW_BALANCE_THRESHOLD ? asOf : null]));
  const firstNegative: Record<string, string | null> = Object.fromEntries(accounts.map((account) => [account.id, balances[account.id] < 0 ? asOf : null]));
  let portfolio = currentPortfolio;
  let minimumPortfolio = currentPortfolio;
  let minimumPortfolioDate = asOf;
  const points: ForecastPoint[] = [{ date: asOf, portfolio, balances: { ...balances } }];

  let index = 0;
  while (index < movements.length) {
    const date = movements[index].date;
    while (index < movements.length && movements[index].date === date) {
      for (const leg of movements[index].legs) {
        if (!ids.has(leg.accountId)) continue;
        balances[leg.accountId] = Number(balances[leg.accountId] || 0) + Number(leg.amount || 0);
      }
      index += 1;
    }
    portfolio = Object.values(balances).reduce((sum, value) => sum + value, 0);
    if (portfolio < minimumPortfolio) { minimumPortfolio = portfolio; minimumPortfolioDate = date; }
    for (const account of accounts) {
      const value = balances[account.id] ?? 0;
      minimumByAccount[account.id] = Math.min(minimumByAccount[account.id] ?? value, value);
      if (!firstLow[account.id] && value < LOW_BALANCE_THRESHOLD) firstLow[account.id] = date;
      if (!firstNegative[account.id] && value < 0) firstNegative[account.id] = date;
    }
    const next = { date, portfolio, balances: { ...balances } };
    if (points.at(-1)?.date === date) points[points.length - 1] = next;
    else points.push(next);
  }
  if (points.at(-1)?.date !== endDate) points.push({ date: endDate, portfolio, balances: { ...balances } });

  const sourceCounts: Record<ForecastSource, number> = { scheduled: 0, recurring: 0, loan: 0, dated_event: 0 };
  movements.forEach((movement) => { sourceCounts[movement.source] += 1; });

  return {
    asOf,
    endDate,
    horizon,
    horizonComplete,
    currentPortfolio,
    projectedPortfolio: portfolio,
    minimumPortfolio,
    minimumPortfolioDate,
    points,
    movements,
    accounts: accounts.map((account) => ({
      accountId: account.id,
      current: Number(current[account.id] || 0),
      projected: Number(balances[account.id] || 0),
      minimum: Number(minimumByAccount[account.id] || 0),
      firstLowDate: firstLow[account.id],
      firstNegativeDate: firstNegative[account.id],
    })),
    omitted,
    sourceCounts,
    insufficientData: movements.length === 0,
  };
}
