import type { EventKind, FinanceSettings, Loan, RecurringItem, SplitPart } from '../types.js';
import { isValidDateOnly } from './dateOnly.js';
import { defaultCategory } from './categories.js';
import { isPositiveCentExactMoneyValue } from './money.js';
import { parseMoneyInputAmount } from './moneyInput.js';
import { recurringVariableAmountError } from './recurringVariable.js';

type RecurringCadenceDraft=RecurringItem&{recurrenceUnit?:'month'|'year';recurrenceInterval?:number};

export function entryDefaults(kind: EventKind, settings: FinanceSettings, fallbackAccount: string, eligibleAccountIds?:readonly string[]) {
  const income=kind==='income';
  const preferred=income?settings.defaultIncomeAccount:settings.defaultExpenseAccount;
  const accountId=eligibleAccountIds
    ?(preferred&&eligibleAccountIds.includes(preferred)?preferred:eligibleAccountIds.includes(fallbackAccount)?fallbackAccount:eligibleAccountIds[0]??'')
    :(preferred||fallbackAccount);
  return {accountId,category:defaultCategory(settings,income?'income':'expense')};
}

export function entryDraftError(kind: EventKind, draft: { amount: string; person: string; actualBalance: string; statementMovement?:string; parts: SplitPart[] }) {
  if (kind === 'split') {
    if (draft.parts.length < 2) return 'Ο διαχωρισμός χρειάζεται τουλάχιστον δύο επιμέρους μέρη.';
    if (draft.parts.some((part) => !isPositiveCentExactMoneyValue(Number(part.amount)) || Number(part.amount) <= 0)) return 'Κάθε επιμέρους ποσό πρέπει να είναι θετικό και εντός επιτρεπτού εύρους.';
    return null;
  }
  const amount = parseMoneyInputAmount(draft.amount);
  if (kind !== 'reconciliation' && (amount === null || amount <= 0)) return 'Συμπλήρωσε θετικό ποσό εντός επιτρεπτού εύρους.';
  if ((kind === 'lending' || kind === 'repayment' || kind === 'lending_writeoff') && !draft.person.trim()) return 'Συμπλήρωσε το πρόσωπο για τα δανεικά.';
  if (kind === 'reconciliation' && parseMoneyInputAmount(draft.actualBalance,true)===null) return 'Συμπλήρωσε έγκυρο πραγματικό υπόλοιπο εντός επιτρεπτού εύρους.';
  if(kind==='reconciliation'&&draft.statementMovement?.trim()&&parseMoneyInputAmount(draft.statementMovement,true)===null)
    return 'Η κίνηση λογαριασμού χρειάζεται έγκυρο ποσό με έως δύο δεκαδικά ψηφία.';
  return null;
}

export function loanDraftError(loan: Loan) {
  if (!loan.name.trim()) return 'Συμπλήρωσε όνομα.';
  if (!isPositiveCentExactMoneyValue(loan.total) || loan.total <= 0) return 'Το συνολικό ποσό πρέπει να είναι θετικό και εντός επιτρεπτού εύρους.';
  if (!isPositiveCentExactMoneyValue(loan.installment) || loan.installment <= 0) return 'Η δόση πρέπει να είναι θετική και εντός επιτρεπτού εύρους.';
  if (!Number.isInteger(loan.installments) || loan.installments <= 0) return 'Ο αριθμός δόσεων πρέπει να είναι θετικός ακέραιος.';
  const paid = loan.paidCount ?? 0;
  if (!Number.isInteger(paid) || paid < 0 || paid > loan.installments) return 'Οι ήδη πληρωμένες δόσεις πρέπει να είναι ακέραιες από 0 έως το σύνολο των δόσεων.';
  return null;
}

export function recurringDraftError(item: RecurringItem) {
  const cadence=item as RecurringCadenceDraft;
  if (!item.name.trim()) return 'Συμπλήρωσε όνομα.';
  if (!isPositiveCentExactMoneyValue(item.amount) || item.amount <= 0) return 'Το ποσό πρέπει να είναι θετικό και εντός επιτρεπτού εύρους.';
  const amountError=recurringVariableAmountError(item);
  if(amountError)return amountError;
  if (item.day !== undefined && item.day !== null && (!Number.isInteger(item.day) || item.day < 1 || item.day > 31)) return 'Η ημέρα πρέπει να είναι ακέραιος από 1 έως 31.';
  const interval=Number(cadence.recurrenceInterval??1);
  if(!Number.isInteger(interval)||interval<1||interval>120)return 'Η συχνότητα επανάληψης πρέπει να είναι ακέραιος από 1 έως 120.';
  if(cadence.recurrenceUnit!==undefined&&cadence.recurrenceUnit!=='month'&&cadence.recurrenceUnit!=='year')return 'Η μονάδα επανάληψης δεν είναι έγκυρη.';
  if(item.firstExpectedDate&&!isValidDateOnly(item.firstExpectedDate))return 'Η ημερομηνία αναφοράς του παγίου δεν είναι έγκυρη.';
  if(item.active&&(cadence.recurrenceUnit==='year'||interval>1)&&!item.firstExpectedDate)return 'Για μη μηνιαίο πάγιο χρειάζεται ημερομηνία αναφοράς για τον επόμενο κύκλο.';
  return null;
}
