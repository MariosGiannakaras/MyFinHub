import type {
  Account,
  EventKind,
  FinanceData,
  FinanceEvent,
  FlowImpact,
  LegacyTransaction,
  LoanPaymentAllocation,
  ReviewDecision,
  SplitPart,
} from '../types.js';
import { addCalendarDays, calendarMonthRange, isValidDateOnly } from './dateOnly.js';
import { legacyLendingSnapshot } from './lending.js';
import { centsToMoney, isPositiveCentExactMoneyValue, isSafeMoneyValue, moneyToCents } from './money.js';
import { isSavingsAccount } from './accountSemantics.js';
import { loanLiabilityEventError, loanPaymentAllocationCents } from './loanLiabilityContract.js';

const CREDIT_ACCOUNT: Account = {
  id: 'credit-card',
  name: 'Πιστωτική κάρτα',
  short: 'CC',
  kind: 'credit',
  excludeFromAvailable: true,
};

export function migrateData(input: FinanceData): FinanceData {
  const fromSchema = Number(input.schemaVersion || 1);
  const state = input.state ?? ({} as FinanceData['state']);
  const seedAccounts=input.seed?.accounts??[];
  const selectable=seedAccounts.filter(account=>account.kind!=='credit'&&account.showInQuickChoices!==false);
  // Never auto-provision a savings account as the expense/income default
  // merely because the imported bank category reports kind=bank.
  const fallbackOperating=selectable.find(account=>account.kind==='bank'&&!isSavingsAccount(account))
    ??selectable.find(account=>account.kind==='cash'&&account.cashRole!=='reserve')
    ??selectable.find(account=>!isSavingsAccount(account));
  const defaultAccountId=fallbackOperating?.id??'';
  const excludedDefaults=seedAccounts.filter(account=>account.excludeFromAvailable).map(account=>account.id);
  return {
    ...input,
    app: 'RheomIQ',
    schemaVersion: 3,
    updatedAt: input.updatedAt || new Date().toISOString(),
    state: {
      ...state,
      customTransactions: state.customTransactions ?? [],
      overrides: state.overrides ?? {},
      deleted: state.deleted ?? [],
      recurringCustom: state.recurringCustom ?? [],
      recurringOverrides: state.recurringOverrides ?? {},
      loanExtra: state.loanExtra ?? {},
      loanOverrides: state.loanOverrides ?? {},
      customLoans: state.customLoans ?? [],
      lendingCustom: state.lendingCustom ?? [],
      lendingPlans: state.lendingPlans ?? [],
      settings: {
        ...(state.settings ?? {}),
        excludedFromAvailable: state.settings?.excludedFromAvailable ?? excludedDefaults,
        accountNames: state.settings?.accountNames ?? {},
        customAccounts: state.settings?.customAccounts ?? [],
        accountOverrides: state.settings?.accountOverrides ?? {},
        expenseCategories: state.settings?.expenseCategories ?? [],
        incomeCategories: state.settings?.incomeCategories ?? [],
        customPresets: state.settings?.customPresets ?? [],
        pinnedPresets: state.settings?.pinnedPresets ?? [],
        defaultExpenseAccount: state.settings?.defaultExpenseAccount ?? defaultAccountId,
        defaultIncomeAccount: state.settings?.defaultIncomeAccount ?? defaultAccountId,
        defaultLoanAccount: state.settings?.defaultLoanAccount ?? defaultAccountId,
        monthlyBudget: state.settings?.monthlyBudget ?? 1200,
        savingsTargetRate: state.settings?.savingsTargetRate ?? 0.2,
        creditLimit: state.settings?.creditLimit ?? 0,
        motion: state.settings?.motion ?? 'system',
      },
      events: state.events ?? [],
      reviewDecisions: state.reviewDecisions ?? {},
      migration: state.migration ?? (fromSchema < 3 ? { fromSchema, migratedAt: new Date().toISOString() } : undefined),
    },
  };
}

export function allAccounts(data: FinanceData): Account[] {
  const overrides = data.state.settings.accountOverrides ?? {};
  const seeded = (data.seed.accounts ?? []).map((account) => ({ ...account, ...(overrides[account.id] ?? {}), id: account.id }));
  const seededIds = new Set(seeded.map((account) => account.id));
  const custom = (data.state.settings.customAccounts ?? []).filter((account) => !seededIds.has(account.id));
  const accounts = [...seeded, ...custom];
  return accounts.some((a) => a.id === CREDIT_ACCOUNT.id) ? accounts : [...accounts, CREDIT_ACCOUNT];
}


function deletedSet(data: FinanceData) {
  const raw = data.state.deleted;
  return new Set(Array.isArray(raw) ? raw : Object.keys(raw ?? {}).filter((k) => Boolean((raw as Record<string, boolean>)[k])));
}

export function effectiveLegacyTransactions(data: FinanceData): LegacyTransaction[] {
  const deleted = deletedSet(data);
  const base = data.seed.transactions
    .filter((tx) => !deleted.has(tx.id))
    .map((tx) => data.state.overrides?.[tx.id] ?? tx);
  return [...base, ...(data.state.customTransactions ?? [])].sort((a, b) => a.date.localeCompare(b.date));
}

export function reviewDecision(data: FinanceData, txId: string): ReviewDecision | undefined {
  return data.state.reviewDecisions?.[txId];
}

/** Identify the Pay & Save mechanism for already classified savings history.
 * A free-text match is not permission to change a legacy posting. */
export function isLegacyPayAndSave(tx:LegacyTransaction){
  return /\bpay\s*(?:&\s*)?save\b/i.test(`${tx.note||''} ${tx.category||''}`);
}

/** Confirmed legacy semantics are shared by finance calculations and the ledger UI.
 * Unsupported historical review values must not assert a new posting kind that
 * the legacy engine does not actually implement. Kept/snoozed rows stay original. */
export function effectiveLegacySemantics(data:FinanceData,tx:LegacyTransaction){
  const decision=reviewDecision(data,tx.id);
  const confirmed=decision?.status==='confirmed'?decision:undefined;
  const semantic=confirmed?.semanticKind;
  // An explicitly stored legacy mechanism category is existing classification;
  // a note-only review suggestion must never change reports before confirmation.
  const explicitPayAndSaveCategory=/^pay\s*(?:&\s*)?save$/i.test((tx.category||'').trim());
  let kind:EventKind|LegacyTransaction['type']=!decision&&explicitPayAndSaveCategory?'saving_cash_offset':tx.type;
  switch(semantic){
    case 'saving_cash_offset':case 'withdrawal':case 'transfer':
    case 'card_payment':case 'reconciliation':case 'refund':case 'split':
      kind=semantic;break;
  }
  const category=confirmed?.category||tx.category||'Άλλο';
  const subcategory=confirmed?.category&&confirmed.category!==tx.category?undefined:tx.subcategory;
  return {kind,category,subcategory,parts:kind==='split'?(confirmed?.parts??[]):[]};
}

export function flowImpactLegacy(data: FinanceData, tx: LegacyTransaction): FlowImpact {
  const {kind,parts}=effectiveLegacySemantics(data,tx);
  switch(kind){
    case 'saving_cash_offset':return {income:0,expense:0,saving:tx.amount,refund:0};
    case 'refund':return {income:0,expense:-tx.amount,saving:0,refund:tx.amount};
    case 'split':return parts.reduce<FlowImpact>((acc,p)=>{
      const partKind=p.kind??'expense';
      if(partKind==='income')acc.income+=p.amount;
      else if(partKind==='refund'){acc.expense-=p.amount;acc.refund+=p.amount}
      else if(partKind==='saving')acc.saving+=p.amount;
      else if(partKind==='expense')acc.expense+=p.amount;
      return acc;
    },{income:0,expense:0,saving:0,refund:0});
    case 'income':return {income:tx.amount,expense:0,saving:0,refund:0};
    case 'expense':return {income:0,expense:tx.amount,saving:0,refund:0};
    default:return {income:0,expense:0,saving:0,refund:0};
  }
}

export function flowImpactEvent(event: FinanceEvent): FlowImpact {
  switch (event.kind) {
    case 'income': return { income: event.amount, expense: 0, saving: 0, refund: 0 };
    case 'expense':
    case 'card_purchase': return { income: 0, expense: event.amount, saving: 0, refund: 0 };
    case 'loan_payment': {
      const allocation=loanPaymentAllocationCents(event.amount,event.loanAllocation);
      if(!allocation)throw new Error('Invalid loan payment allocation.');
      return {income:0,expense:centsToMoney(allocation.spending),saving:0,refund:0};
    }
    case 'split': return { income: 0, expense: (event.parts ?? []).reduce((s, p) => s + p.amount, 0), saving: 0, refund: 0 };
    case 'saving_cash_offset': return { income: 0, expense: 0, saving: event.savingAmount ?? event.amount, refund: 0 };
    case 'refund': return { income: 0, expense: -event.amount, saving: 0, refund: event.amount };
    default: return { income: 0, expense: 0, saving: 0, refund: 0 };
  }
}

export function createEvent(args: {
  kind: EventKind;
  date: string;
  amount: number;
  note: string;
  category?: string;
  accountId?: string;
  fromAccountId?: string;
  toAccountId?: string;
  person?: string;
  expectedReturnDate?: string;
  cardId?: string;
  recurringId?: string;
  recurringCycle?: FinanceEvent['recurringCycle'];
  loanId?: string;
  loanAllocation?: LoanPaymentAllocation;
  installmentCount?: number;
  parts?: SplitPart[];
  actualBalance?: number;
  currentBalance?: number;
  /** Explicit immediate pass-through, not an ordinary account transfer. */
  immediateSettlement?: boolean;
}): FinanceEvent {
  if(args.loanAllocation!==undefined&&args.kind!=='loan_payment')throw new Error('Η κατανομή δανείου απαιτεί πληρωμή δανείου.');
  if(args.immediateSettlement&&args.kind!=='transfer')throw new Error('Η άμεση εξυπηρέτηση χρειάζεται ουδέτερη κίνηση.');
  if (!isValidDateOnly(args.date)) throw new Error('Διάλεξε έγκυρη ημερομηνία.');
  if (args.expectedReturnDate && !isValidDateOnly(args.expectedReturnDate)) throw new Error('Διάλεξε έγκυρη αναμενόμενη ημερομηνία επιστροφής.');
  const amount = Number(args.amount);
  // Reconciliation has its own as-of balance contract; all other new
  // economic events require exact positive cents.
  const exactCentError='Το ποσό είναι εκτός εύρους ή δεν έχει ακριβή λεπτά ευρώ.';
  if(args.kind==='reconciliation'
    ?(!isSafeMoneyValue(amount)||amount<0)
    :!isPositiveCentExactMoneyValue(amount))
    throw new Error(exactCentError);
  if (args.kind === 'reconciliation') {
    const actual = Number(args.actualBalance);
    const current = Number(args.currentBalance);
    if (!isSafeMoneyValue(actual) || !isSafeMoneyValue(current)) throw new Error('Το υπόλοιπο είναι εκτός επιτρεπτού εύρους.');
  }
  const now = new Date().toISOString();
  const id = `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const legs: FinanceEvent['legs'] = [];
  let savingAmount = 0;
  let receivableDelta = 0;
  let creditDelta = 0;

  const requireAccount = (id?: string) => {
    if (!id) throw new Error('Απαιτείται λογαριασμός.');
    return id;
  };

  switch (args.kind) {
    case 'loan_payment':
    case 'expense': legs.push({ accountId: requireAccount(args.accountId), amount: -amount }); break;
    case 'income': legs.push({ accountId: requireAccount(args.accountId), amount }); break;
    case 'transfer':
    case 'withdrawal':
      if (!args.fromAccountId || !args.toAccountId || (args.fromAccountId === args.toAccountId && !args.immediateSettlement)) throw new Error('Η μεταφορά χρειάζεται δύο διαφορετικούς λογαριασμούς.');
      legs.push({ accountId: args.fromAccountId, amount: -amount }, { accountId: args.toAccountId, amount });
      break;
    case 'saving_cash_offset':
      if (!args.fromAccountId || !args.toAccountId || args.fromAccountId === args.toAccountId) throw new Error('Η αποταμίευση χρειάζεται λογαριασμό προέλευσης και ταμιευτηρίου.');
      legs.push({ accountId: args.fromAccountId, amount: -amount }, { accountId: args.toAccountId, amount });
      savingAmount = amount;
      break;
    case 'refund': legs.push({ accountId: requireAccount(args.accountId), amount }); break;
    case 'lending':
      legs.push({ accountId: requireAccount(args.accountId), amount: -amount });
      receivableDelta = amount;
      break;
    case 'repayment':
      legs.push({ accountId: requireAccount(args.accountId), amount });
      receivableDelta = -amount;
      break;
    case 'lending_writeoff':
      if(!args.person?.trim()||args.accountId||args.fromAccountId||args.toAccountId)
        throw new Error('Η διαγραφή απαίτησης χρειάζεται πρόσωπο χωρίς ταμειακό λογαριασμό.');
      if(args.loanId||args.recurringId||args.cardId||args.parts?.length)
        throw new Error('Η διαγραφή απαίτησης δεν συνδέεται με δόση, κάρτα ή διάσπαση δαπάνης.');
      receivableDelta = -amount;
      break;
    case 'card_purchase':
      legs.push({ accountId: CREDIT_ACCOUNT.id, amount: -amount });
      creditDelta = -amount;
      break;
    case 'card_payment':
      legs.push({ accountId: requireAccount(args.fromAccountId), amount: -amount }, { accountId: CREDIT_ACCOUNT.id, amount });
      creditDelta = amount;
      break;
    case 'reconciliation': {
      const delta = Number(args.actualBalance ?? 0) - Number(args.currentBalance ?? 0);
      if(Math.round(delta*100)===0)throw new Error('Δεν υπάρχει διαφορά λογαριασμού για διόρθωση.');
      legs.push({ accountId: requireAccount(args.accountId), amount: delta });
      break;
    }
    case 'split': {
      const parts=args.parts??[];
      let total=0;
      for(const part of parts){
        const value=Number(part.amount);
        if(!isPositiveCentExactMoneyValue(value))throw new Error(exactCentError);
        total+=value;
      }
      if(moneyToCents(total)!==moneyToCents(amount))
        throw new Error(`Τα επιμέρους ποσά (${total.toFixed(2)}€) δεν ισούνται με το σύνολο (${amount.toFixed(2)}€).`);
      // Preserve the established mismatch message first; a one-part exact
      // match is still invalid, even though no amount differs.
      if(parts.length<2)throw new Error('Χρειάζονται τουλάχιστον δύο μέρη.');
      legs.push({ accountId: requireAccount(args.accountId), amount: -amount });
      break;
    }
  }

  const event:FinanceEvent = {
    id,
    date: args.date,
    kind: args.kind,
    amount,
    note: args.note,
    category: args.category,
    accountId: args.accountId,
    fromAccountId: args.fromAccountId,
    toAccountId: args.toAccountId,
    person: args.person,
    expectedReturnDate: args.expectedReturnDate,
    parts: args.parts,
    legs,
    savingAmount,
    receivableDelta,
    creditDelta,
    source: 'user',
    createdAt: now,
    updatedAt: now,
    cardId: args.cardId,
    recurringId: args.recurringId,
    ...(args.recurringCycle?{recurringCycle:{...args.recurringCycle}}:{}),
    loanId: args.loanId,
    ...(args.kind==='loan_payment'?{loanAllocation:args.loanAllocation,installmentCount:args.installmentCount}:{}),
    ...(args.immediateSettlement?{sharedPurchaseGroupId:id}:{}),
  };
  if(event.recurringCycle&&(event.kind!=='expense'||!event.recurringId||
    !isValidDateOnly(event.recurringCycle.dueDate)||typeof event.recurringCycle.settled!=='boolean'))
    throw new Error('Μη έγκυρος κύκλος παγίου.');
  const liabilityError=loanLiabilityEventError(event);
  if(liabilityError)throw new Error(liabilityError);
  return event;
}

export function monthRange(month: string) {
  return calendarMonthRange(month);
}

export function monthlyFlow(data: FinanceData, month: string, asOf?: string) {
  const range=monthRange(month),start=range.start;
  const end=asOf&&month===asOf.slice(0,7)?asOf:range.end;
  let income = 0, expense = 0, saving = 0, refunds = 0;
  for (const tx of effectiveLegacyTransactions(data)) {
    if (tx.date < start || tx.date > end) continue;
    const f = flowImpactLegacy(data, tx);
    income += f.income; expense += f.expense; saving += f.saving; refunds += f.refund;
  }
  for (const event of data.state.events ?? []) {
    if (event.date < start || event.date > end) continue;
    const f = flowImpactEvent(event);
    income += f.income; expense += f.expense; saving += f.saving; refunds += f.refund;
  }
  return { income, expense: Math.max(0, expense), saving, refunds, net: income - expense };
}

function baseSnapshot(data: FinanceData, asOf: string) {
  const snapshots = data.seed.snapshots.filter((s) => s.date <= asOf);
  if (snapshots.length) return snapshots.reduce((latest, current) => current.date > latest.date ? current : latest);
  return { date: '0000-00-00', balances: Object.fromEntries(data.seed.accounts.map((a) => [a.id, 0])) };
}

/** Raw historical cash legs, independent of reporting classification overlays. */
function legacyCashLegs(tx:LegacyTransaction):{accountId:string;amount:number}[]{
  if(tx.type==='transfer'&&tx.fromAccountId&&tx.toAccountId)return [{accountId:tx.fromAccountId,amount:-tx.amount},{accountId:tx.toAccountId,amount:tx.amount}];
  if(tx.accountId&&(tx.type==='income'||tx.type==='expense'||tx.type==='adjustment'))return [{accountId:tx.accountId,amount:tx.type==='expense'?-tx.amount:tx.amount}];
  return [];
}

function legacyDeltaAgainstSeed(data: FinanceData, asOf: string, balances: Record<string, number>) {
  const baseById = new Map(data.seed.transactions.map((tx) => [tx.id, tx]));
  const deleted = deletedSet(data);
  const addTx = (tx: LegacyTransaction, sign = 1) => {
    if(tx.date>asOf)return;
    for(const leg of legacyCashLegs(tx))balances[leg.accountId]=(balances[leg.accountId]??0)+sign*leg.amount;
  };
  for (const id of deleted) {
    const original = baseById.get(id); if (original) addTx(original, -1);
  }
  for (const [id, override] of Object.entries(data.state.overrides ?? {})) {
    if (deleted.has(id)) continue;
    const original = baseById.get(id); if (original) addTx(original, -1);
    addTx(override, 1);
  }
  for (const tx of data.state.customTransactions ?? []) addTx(tx, 1);
}

export function accountBalances(data: FinanceData, asOf: string): Record<string, number> {
  const snapshot = baseSnapshot(data, asOf);
  const balances: Record<string, number> = { ...snapshot.balances, [CREDIT_ACCOUNT.id]: 0 };
  legacyDeltaAgainstSeed(data, asOf, balances);
  for (const event of data.state.events ?? []) {
    if (event.date > asOf) continue;
    for (const leg of event.legs) balances[leg.accountId] = (balances[leg.accountId] ?? 0) + leg.amount;
  }
  return balances;
}

/** Calculated same-day after-row balances, anchored to canonical day close.
 * Date-only records have no verified intraday chronology. Use the same stable
 * ID ordering as the ledger, and never write fabricated times or balances.
 * Without a day-close snapshot, require the visible legs to reconcile against
 * both canonical daily closes; an incomplete historical day stays unknown. */
export function accountRunningBalances(data:FinanceData,month:string){
  type Row={id:string;source:'legacy'|'event';date:string;legs:{accountId:string;amount:number}[]};
  const rows:Row[]=effectiveLegacyTransactions(data).filter(tx=>tx.date.startsWith(month)).map(tx=>({id:tx.id,source:'legacy',date:tx.date,legs:legacyCashLegs(tx)}));
  const events=data.state.events??[];
  const roots=new Map(events.filter(event=>event.sharedPurchaseGroupId===event.id&&['transfer','lending'].includes(event.kind)).map(event=>[event.id,event]));
  const groupedLegs=new Map<string,Row['legs']>();
  for(const event of events){
    const root=event.sharedPurchaseGroupId?roots.get(event.sharedPurchaseGroupId):undefined;
    if(root&&event.id!==root.id&&event.date===root.date&&event.kind==='expense'){
      const legs=groupedLegs.get(root.id)??[];
      legs.push(...event.legs);groupedLegs.set(root.id,legs);
    }else if(event.date.startsWith(month))rows.push({id:event.id,source:'event',date:event.date,legs:[...event.legs]});
  }
  for(const row of rows)if(row.source==='event')row.legs.push(...(groupedLegs.get(row.id)??[]));
  rows.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id)||b.source.localeCompare(a.source));
  const result=new Map<string,Record<string,number>>();
  let start=0;
  while(start<rows.length){
    const date=rows[start].date;
    let end=start+1;
    while(end<rows.length&&rows[end].date===date)end++;
    const close=accountBalances(data,date);
    const previous=accountBalances(data,addCalendarDays(date,-1));
    const snapshot=baseSnapshot(data,date);
    const balances=Object.fromEntries(Object.entries(close).map(([id,amount])=>[id,moneyToCents(amount)]));
    const net:Record<string,number>={};
    for(let i=start;i<end;i++)for(const leg of rows[i].legs)net[leg.accountId]=(net[leg.accountId]??0)+moneyToCents(leg.amount);
    for(const [id,delta] of Object.entries(net)){
      const hasDayAnchor=snapshot.date===date&&Object.prototype.hasOwnProperty.call(snapshot.balances,id);
      if(!Number.isSafeInteger(delta)||(!hasDayAnchor&&moneyToCents(previous[id]??0)+delta!==balances[id]))delete balances[id];
    }
    for(let i=start;i<end;i++){
      const row=rows[i],after:Record<string,number>={};
      for(const leg of row.legs){
        const value=balances[leg.accountId];
        if(Number.isSafeInteger(value))after[leg.accountId]=centsToMoney(value);
      }
      result.set(row.source+':'+row.id,after);
      for(const leg of row.legs)if(Number.isSafeInteger(balances[leg.accountId]))balances[leg.accountId]-=moneyToCents(leg.amount);
    }
    start=end;
  }
  return result;
}

function legacyOutstandingReceivables(data: FinanceData,asOf:string) {
  return (data.seed.lending ?? []).reduce((sum, p) => sum + legacyLendingSnapshot(p,asOf).outstanding, 0);
}

function eventReceivables(data: FinanceData,asOf:string) {
  return (data.state.events ?? []).reduce((sum, e) => sum + (e.date<=asOf?Number(e.receivableDelta || 0):0), 0);
}

export function netWorth(data: FinanceData, asOf: string) {
  const balances = accountBalances(data, asOf);
  const assets = allAccounts(data).filter((a) => a.kind !== 'credit').reduce((sum, a) => sum + (balances[a.id] ?? 0), 0);
  const credit = Math.min(0, balances[CREDIT_ACCOUNT.id] ?? 0);
  return assets + credit + legacyOutstandingReceivables(data,asOf) + eventReceivables(data,asOf);
}

export function availableMoney(data: FinanceData, asOf: string) {
  const balances = accountBalances(data, asOf);
  const excluded = new Set(data.state.settings.excludedFromAvailable ?? []);
  return allAccounts(data)
    .filter((a) => a.kind !== 'credit' && !excluded.has(a.id) && !a.excludeFromAvailable)
    .reduce((sum, a) => sum + (balances[a.id] ?? 0), 0);
}

/** Signed expense allocations from canonical actual postings. Confirmed legacy
 * splits own their categories; the parent is never counted again. Keep raw
 * signed cents here and let each presentation decide whether to floor negatives. */
