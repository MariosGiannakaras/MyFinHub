import type { FinanceData, LegacyTransaction } from '../types.js';
import { allAccounts } from './domain.js';
import { ApiError } from './api.js';

function deletedIds(value: FinanceData['state']['deleted']) {
  if (Array.isArray(value)) return new Set(value);
  return new Set(Object.entries(value ?? {}).filter(([, deleted]) => deleted).map(([id]) => id));
}

function legacyTransactionIsDeleted(data: FinanceData, id: string) {
  return deletedIds(data.state.deleted).has(id);
}

function seedLegacyTransaction(data: FinanceData, id: string) {
  return data.seed.transactions.find((transaction) => transaction.id === id);
}

export type LegacyTransactionReview={id:string;fingerprint:string;overridden:boolean;deleted:boolean};
export function reviewLegacyTransaction(data:FinanceData,id:string):LegacyTransactionReview|null{
  const seed=seedLegacyTransaction(data,id);
  if(!seed)return null;
  const override=data.state.overrides?.[id]??null,deleted=legacyTransactionIsDeleted(data,id);
  return {id,overridden:Boolean(override),deleted,fingerprint:JSON.stringify([seed,override,deleted,data.state.reviewDecisions?.[id]??null])};
}
function assertLegacyReview(data:FinanceData,id:string,expected?:LegacyTransactionReview){
  if(!expected)return;
  const current=reviewLegacyTransaction(data,id);
  if(!current||expected.id!==id||current.fingerprint!==expected.fingerprint)
    throw new ApiError('Η ιστορική κίνηση ή η διόρθωσή της άλλαξε. Έλεγξε ξανά την τελευταία κατάσταση.',409,'REVISION_CONFLICT');
}

export function effectiveLegacyTransaction(data: FinanceData, id: string): LegacyTransaction | null {
  if (legacyTransactionIsDeleted(data, id)) return null;
  const seed = seedLegacyTransaction(data, id);
  if (!seed) return null;
  return data.state.overrides?.[id] ?? seed;
}

function validIsoDate(value: string) {
  // Compare canonical UTC serialization, not merely Date parsing (which
  // silently rolls 2026-02-30 into March). Keep this small, synchronous
  // legacy-editor boundary out of the hard-budget eager shared date chunk.
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && value.slice(0, 4) !== '0000'
    && new Date(`${value}T00:00:00.000Z`).toJSON()?.slice(0, 10) === value;
}

function requireKnownAccount(data: FinanceData, id: string | undefined, label: string) {
  if (!id || !allAccounts(data).some((account) => account.id === id && account.kind !== 'credit')) throw new Error(`${label} δεν είναι πλέον διαθέσιμος.`);
  return id;
}

export function normalizeLegacyOverride(data: FinanceData, input: LegacyTransaction): LegacyTransaction {
  const original = seedLegacyTransaction(data, input.id);
  if (!original) throw new Error('Η ιστορική κίνηση δεν υπάρχει πλέον στο αρχικό εισαγόμενο αρχείο.');
  if (!validIsoDate(input.date)) throw new Error('Διάλεξε έγκυρη ημερομηνία.');
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || (input.type === 'adjustment' ? amount === 0 : amount <= 0)) {
    throw new Error(input.type === 'adjustment' ? 'Η διόρθωση δεν μπορεί να έχει μηδενικό ποσό.' : 'Συμπλήρωσε ποσό μεγαλύτερο από μηδέν.');
  }
  if (!['income', 'expense', 'transfer', 'adjustment'].includes(input.type)) throw new Error('Ο τύπος της ιστορικής κίνησης δεν υποστηρίζεται.');

  let accountId: string | undefined;
  let fromAccountId: string | undefined;
  let toAccountId: string | undefined;
  if (input.type === 'transfer') {
    fromAccountId = requireKnownAccount(data, input.fromAccountId, 'Ο λογαριασμός προέλευσης');
    toAccountId = requireKnownAccount(data, input.toAccountId, 'Ο λογαριασμός προορισμού');
    if (fromAccountId === toAccountId) throw new Error('Η μεταφορά χρειάζεται δύο διαφορετικούς λογαριασμούς.');
  } else {
    accountId = requireKnownAccount(data, input.accountId, 'Ο λογαριασμός');
  }

  const category = input.category?.trim() || undefined;
  const subcategory = category ? input.subcategory?.trim() || undefined : undefined;
  return {
    ...original,
    id: original.id,
    date: input.date,
    type: input.type,
    accountId,
    fromAccountId,
    toAccountId,
    amount,
    note: input.note.trim(),
    category,
    subcategory,
    source: original.source,
    cell: original.cell,
    sheet: original.sheet,
    formula: original.formula,
    recurringId:input.type==='expense'?input.recurringId?.trim()||undefined:undefined,
  };
}

export function withLegacyOverride(data: FinanceData, input: LegacyTransaction,expected?:LegacyTransactionReview): FinanceData {
  assertLegacyReview(data,input.id,expected);
  const override = normalizeLegacyOverride(data, input);
  const deleted = deletedIds(data.state.deleted);
  deleted.delete(override.id);
  const reviewDecisions = { ...(data.state.reviewDecisions ?? {}) };
  delete reviewDecisions[override.id];
  return {
    ...data,
    state: {
      ...data.state,
      overrides: { ...(data.state.overrides ?? {}), [override.id]: override },
      deleted: [...deleted],
      reviewDecisions,
    },
  };
}

export function withLegacyTombstone(data: FinanceData, id: string,expected?:LegacyTransactionReview): FinanceData {
  assertLegacyReview(data,id,expected);
  if (!seedLegacyTransaction(data, id)) throw new Error('Η ιστορική κίνηση δεν υπάρχει πλέον στο αρχικό εισαγόμενο αρχείο.');
  const deleted = deletedIds(data.state.deleted);
  deleted.add(id);
  return { ...data, state: { ...data.state, deleted: [...deleted] } };
}

export function restoreLegacyOriginal(data: FinanceData, id: string,expected?:LegacyTransactionReview): FinanceData {
  assertLegacyReview(data,id,expected);
  if (!seedLegacyTransaction(data, id)) throw new Error('Η ιστορική κίνηση δεν υπάρχει πλέον στο αρχικό εισαγόμενο αρχείο.');
  const deleted = deletedIds(data.state.deleted);
  deleted.delete(id);
  const overrides = { ...(data.state.overrides ?? {}) };
  delete overrides[id];
  return { ...data, state: { ...data.state, overrides, deleted: [...deleted] } };
}

/** Reverse only the tombstone; retain existing corrections and review decisions. */
export function restoreLegacyVisibility(data:FinanceData,id:string,expected?:LegacyTransactionReview):FinanceData {
  assertLegacyReview(data,id,expected);
  if(!seedLegacyTransaction(data,id))throw new Error('Η ιστορική κίνηση δεν υπάρχει πλέον.');
  const deleted=deletedIds(data.state.deleted);
  if(!deleted.delete(id))throw new Error('Η κίνηση έχει ήδη επανέλθει.');
  return {...data,state:{...data.state,deleted:[...deleted]}};
}
