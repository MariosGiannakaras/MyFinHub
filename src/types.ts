type AccountKind = 'cash' | 'bank' | 'savings' | 'credit';
type CashAccountRole = 'daily' | 'reserve';
export type BankAccountCategory = 'payroll' | 'current' | 'savings' | 'term' | 'payment' | 'other';
export type CashAccountType = 'cash' | 'reserve' | 'other';
export type SavingSource = 'pay_and_save' | 'manual_transfer' | 'cash_offset';
export type RecurringStatus = 'active' | 'paused' | 'stopped';
export type RecurrenceUnit = 'month' | 'year';
export type CardKind = 'debit' | 'prepaid' | 'credit';
export type CardNetwork = 'visa' | 'mastercard' | 'other';
export type CardFormFactor = 'physical' | 'virtual';
export type LoanKind = 'installment' | 'loan' | 'self-loan';
export type TextSizePreference = 'compact' | 'normal' | 'large';
export type ScheduledKind = 'expense' | 'income' | 'transfer';
export type ScheduledTransactionStatus = 'pending' | 'completed' | 'skipped' | 'cancelled';
export type TransactionRuleScope = 'manual' | 'imported' | 'review';
export type StatementBoundaryRule = 'include-closing-day' | 'next-cycle';
export type CreditStatementStatus = 'open' | 'closed' | 'due' | 'paid';
export type CategoryIconPackId = 'lucide' | 'tabler' | 'phosphor' | 'heroicons' | 'bootstrap';

export interface Account {
  id: string;
  name: string;
  short?: string;
  kind: AccountKind | string;
  excludeFromAvailable?: boolean;
  provider?: string;
  providerId?: string;
  bankAccountCategory?: BankAccountCategory;
  cashRole?: CashAccountRole;
  cashType?: CashAccountType;
  showInQuickChoices?: boolean;
  custom?: boolean;
}

export interface CategoryDefinition {
  name: string;
  subcategories: string[];
}

export interface CategoryIdentityRecord {
  id: string;
  kind: 'expense' | 'income';
  label: string;
  aliases: string[];
  parentId?: string;
  parentAliases?: string[];
}

export interface CardBank {
  id: string;
  name: string;
  order: number;
  custom?: boolean;
}

export interface CreditRateVersion {
  /** Effective calendar day, not transaction posting date. */
  effectiveFrom: string;
  /** Annual nominal percentage (not APR), from bank documents. */
  annualPercent: number;
}

export interface PaymentCard {
  id: string;
  bankId: string;
  nickname: string;
  kind: CardKind;
  network: CardNetwork;
  formFactor?: CardFormFactor;
  designId?: string;
  holderName?: string;
  last4?: string;
  vaultRef?: string;
  creditLimit?: number;
  /** Manually entered effective-dated rate revisions; never auto-post interest. */
  creditRateHistory?: CreditRateVersion[];
  statementClosingDay?: number;
  statementDueDay?: number;
  statementBoundaryRule?: StatementBoundaryRule;
  active: boolean;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface DeletedCardReference {
  id: string;
  kind: 'credit';
  createdAt: string;
  deletedAt: string;
}

export interface CreditStatementRecord {
  id: string;
  cardId: string;
  openDate: string;
  closeDate: string;
  dueDate: string;
  boundaryRule: StatementBoundaryRule;
  createdAt: string;
  updatedAt: string;
}

export interface LegacyTransaction {
  id: string;
  date: string;
  type: 'income' | 'expense' | 'transfer' | 'adjustment';
  accountId?: string;
  fromAccountId?: string;
  toAccountId?: string;
  amount: number;
  note: string;
  category?: string;
  subcategory?: string;
  source?: string;
  cell?: string;
  sheet?: string;
  formula?: string | null;
  /** Owner-confirmed historical recurring payment identity. */
  recurringId?: string;
}

export type EventKind =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'saving_cash_offset'
  | 'withdrawal'
  | 'refund'
  | 'lending'
  | 'repayment'
  | 'lending_writeoff'
  | 'card_purchase'
  | 'card_payment'
  | 'loan_payment'
  | 'reconciliation'
  | 'split';

export interface LedgerLeg {
  accountId: string;
  amount: number;
}

export interface PurchaseFundingLeg {
  kind: 'account' | 'credit';
  sourceId: string;
  amount: number;
}

export interface SplitPart {
  id: string;
  label: string;
  category: string;
  subcategory?: string;
  amount: number;
  kind?: 'expense' | 'income' | 'refund' | 'saving' | 'transfer' | 'reconciliation';
  /** Only a confirmed legacy expense component may carry this historical link. */
  recurringId?: string;
}

/** Owner-created, immutable identity; the display label may be renamed without rewriting history. */
export interface CounterpartyRecord {
  id: string;
  kind: 'merchant' | 'beneficiary';
  displayName: string;
  aliases?: string[];
  createdAt: string;
  updatedAt: string;
}

/** Actual EUR components of one non-card liability payment. */
export interface LoanPaymentAllocation {
  principal: number;
  interest: number;
  fee: number;
}

/** Explicit lender-evidenced outstanding principal at end of the given day. */
export interface LoanPrincipalBaseline {
  date: string;
  principal: number;
}

/** Superseded evidence, retained with the owner's explicit reason. */
export interface SupersededLoanPrincipalEvidence extends LoanPrincipalBaseline {
  reason: string;
}

export interface FinanceEvent {
  id: string;
  date: string;
  kind: EventKind;
  amount: number;
  note: string;
  category?: string;
  subcategory?: string;
  accountId?: string;
  fromAccountId?: string;
  toAccountId?: string;
  person?: string;
  /** Explicit owner-selected merchant/beneficiary ID, not a derived OCR guess. */
  counterpartyId?: string;
  expectedReturnDate?: string;
  legs: LedgerLeg[];
  parts?: SplitPart[];
  savingAmount?: number;
  savingSource?: SavingSource;
  receivableDelta?: number;
  creditDelta?: number;
  source?: 'user' | 'migration' | 'review';
  createdAt: string;
  updatedAt: string;
  loanId?: string;
  /** Present only on an explicit non-card loan_payment. */
  loanAllocation?: LoanPaymentAllocation;
  /** Zero is an explicitly partial payment only for loan_payment. */
  installmentCount?: number;
  recurringId?: string;
  /** Owner-selected due cycle, independent of the actual date and amount.
   * Older events have no cycle metadata; preserve their established fallback. */
  recurringCycle?: { dueDate: string; settled: boolean };
  cardId?: string;
  statementId?: string;
  /** One economic purchase with multiple funding sources, not multiple expense events. */
  funding?: PurchaseFundingLeg[];
  /** Separate expense fee linked to one non-spending principal operation. */
  feeForEventId?: string;
  /** Explicit shared purchase: the neutral settlement or advance is the root.
   * The optional personal expense or expense-only split has its own posting ID and the same group ID. */
  sharedPurchaseGroupId?: string;
  /** Optional owner-confirmed attribution to a specific advance, not a second payment. */
  repaymentForEventId?: string;
}

export interface ScheduledTransaction {
  id: string;
  dueDate: string;
  kind: ScheduledKind;
  amount: number;
  note: string;
  category?: string;
  subcategory?: string;
  accountId?: string;
  fromAccountId?: string;
  toAccountId?: string;
  status: ScheduledTransactionStatus;
  completedEventId?: string;
  completedAt?: string;
  skippedAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewDecision {
  status: 'confirmed' | 'kept' | 'snoozed';
  semanticKind?: EventKind | 'split_required';
  category?: string;
  parts?: SplitPart[];
  decidedAt: string;
  snoozedUntil?: string;
}

export interface AttentionDecision {
  status: 'snoozed' | 'dismissed';
  fingerprint: string;
  decidedAt: string;
  snoozedUntil?: string;
}

export interface MonthlyBudget {
  id: string;
  month: string;
  scope: 'category' | 'subcategory' | 'overall';
  category?: string;
  subcategory?: string;
  /** Optional canonical taxonomy IDs; names remain for legacy read compatibility. */
  categoryIdentityId?: string;
  subcategoryIdentityId?: string;
  /** Explicit opt-in: unused positive allowance from previous budget month. */
  carryover?: boolean;
  amount: number;
  alertThreshold?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  targetDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface TransactionRuleMatch {
  description?: string;
  merchant?: string;
  accountId?: string;
  mode?: 'contains' | 'equals';
}

interface TransactionRuleAction {
  category?: string;
  subcategory?: string;
  note?: string;
}

export interface TransactionRule {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  scopes: TransactionRuleScope[];
  match: TransactionRuleMatch;
  action: TransactionRuleAction;
  createdAt: string;
  updatedAt: string;
}

export interface LendingSettlementPlan {
  id:string;
  person:string;
  asOf:string;
  firstDueDate:string;
  total:number;
  installments:number;
  everyMonths:number;
  confirmedAt:string;
}

export interface FinanceData {
  app: string;
  schemaVersion: number;
  updatedAt: string;
  source?: Record<string, unknown>;
  seed: {
    version?: number;
    generatedAt?: string;
    sourceName?: string;
    accounts: Account[];
    months: string[];
    transactions: LegacyTransaction[];
    snapshots: Array<{ date: string; balances: Record<string, number>; sheet?: string }>;
    monthlyRaw?: Array<Record<string, unknown>>;
    fixedHistory?: unknown[];
    recurring: RecurringItem[];
    subscriptions: Subscription[];
    loans: Loan[];
    lending: LendingPerson[];
    legacyBudget?: unknown;
    stats: Record<string, number>;
  };
  state: {
    customTransactions: LegacyTransaction[];
    overrides: Record<string, LegacyTransaction>;
    deleted: string[] | Record<string, boolean>;
    recurringCustom: RecurringItem[];
    recurringOverrides: Record<string, RecurringItem>;
    loanExtra: Record<string, number>;
    loanOverrides: Record<string, Loan>;
    customLoans: Loan[];
    lendingCustom: unknown[];
    lendingPlans?: LendingSettlementPlan[];
    settings: FinanceSettings;
    cardBanks?: CardBank[];
    cards?: PaymentCard[];
    deletedCards?: DeletedCardReference[];
    pendingCardSecretDeletes?: string[];
    creditStatements?: CreditStatementRecord[];
    events?: FinanceEvent[];
    /** Owner-managed identities. Free-form seed and existing event notes stay unchanged. */
    counterparties?: CounterpartyRecord[];
    scheduled?: ScheduledTransaction[];
    reviewDecisions?: Record<string, ReviewDecision>;
    attentionDecisions?: Record<string, AttentionDecision>;
    budgets?: MonthlyBudget[];
    savingsGoals?: SavingsGoal[];
    transactionRules?: TransactionRule[];
    migration?: { fromSchema: number; migratedAt: string };
  };
}

/** Analytical only; never alters an event kind, ledger leg or budget allocation. */
export type ExpenseClass = 'needs' | 'wants' | 'unclassified';
interface ExpenseAnalysisPreferences {
  /** Stable expense category/subcategory identity IDs, not display labels. */
  categoryDefaults: Record<string, ExpenseClass>;
  /** An explicit unclassified override suppresses any inherited default. */
  overrides: Array<{ sourceId: string; partId?: string; direction: 'expense' | 'refund'; classification: ExpenseClass }>;
}

export type ExpenseAnalysisEdit =
  | { kind: 'category'; identityId: string; expected?: ExpenseClass; classification?: ExpenseClass }
  | { kind: 'allocation'; month: string; asOf: string; sourceId: string; partId?: string;
      fingerprint: string; expected?: ExpenseClass; classification?: ExpenseClass };
export interface FinanceSettings {
  /** Presentation only. Exact canonical lending person names; never excludes a receivable from finance calculations. */
  archivedLendingPeople?: string[];
  expenseAnalysis?: ExpenseAnalysisPreferences;
  excludedFromAvailable: string[];
  accountNames: Record<string, string>;
  customAccounts?: Account[];
  accountOverrides?: Record<string, Account>;
  expenseCategories: string[];
  incomeCategories: string[];
  expenseCategoryTree?: CategoryDefinition[];
  incomeCategoryTree?: CategoryDefinition[];
  categoryIdentities?: Record<string, CategoryIdentityRecord>;
  categoryIcons?: Record<string, string>;
  subcategoryIcons?: Record<string, string>;
  categoryIconPack?: CategoryIconPackId;
  categoryIconPackSelections?: Record<string, Partial<Record<CategoryIconPackId, string>>>;
  subcategoryIconPackSelections?: Record<string, Partial<Record<CategoryIconPackId, string>>>;
  categoryIconColors?: Record<string, string>;
  subcategoryIconColors?: Record<string, string>;
  customPresets: string[];
  pinnedPresets: string[];
  defaultExpenseAccount: string;
  defaultIncomeAccount: string;
  defaultLoanAccount: string;
  monthlyBudget?: number;
  savingsTargetRate?: number;
  creditLimit?: number;
  /** Legacy read compatibility only. Runtime motion ignores this field. */
  motion?: 'system' | 'reduced' | 'full';
  textSize?: TextSizePreference;
}

export interface RecurringPricePoint {
  effectiveDate: string;
  amount: number;
  amountMode: 'fixed' | 'variable';
  estimateMin?: number;
  estimateMax?: number;
}

export interface RecurringItem {
  id: string;
  name: string;
  amount: number;
  /** Dated expected amounts, ordered by inclusive effective date.
   * The top-level price mirrors the latest point for old read compatibility.
   * With dated evidence, earlier unknown prices remain unknown. */
  priceHistory?: RecurringPricePoint[];
  /** Legacy amount is fixed unless this field explicitly selects estimation. */
  amountMode?: 'fixed' | 'variable';
  estimateMin?: number;
  estimateMax?: number;
  day?: number | null;
  firstExpectedDate?: string | null;
  endDate?: string | null;
  recurrenceUnit?: RecurrenceUnit;
  recurrenceInterval?: number;
  accountId: string;
  category: string;
  /** Optional purpose subcategory propagated to linked payments. */
  subcategory?: string;
  active: boolean;
  status?: RecurringStatus;
  logoAssetKey?: string | null;
  source?: string;
}

interface Subscription {
  id: string;
  name: string;
  due?: string;
  period?: string;
  cost: number;
}

export interface Loan {
  id: string;
  name: string;
  total: number;
  installment: number;
  installments: number;
  day?: string;
  provider?: string;
  schedule?: Array<{ date: string; status: string }>;
  paidCount?: number;
  /** Frozen value of imported/legacy paid installments; not a payment event. */
  legacyPaidAmount?: number;
  source?: string;
  accountingMode?: 'expense-per-installment' | 'liability-repayment';
  /** Never inferred from total, installment or legacyPaidAmount. */
  principalBaseline?: LoanPrincipalBaseline;
  /** Append-only prior anchors; not active principal projections. */
  principalEvidenceHistory?: SupersededLoanPrincipalEvidence[];
  /** Spending purpose for expense-per-installment, not a second charge on liability payments. */
  expenseCategory?: string;
  expenseSubcategory?: string;
  kind?: LoanKind;
  firstExpectedDate?: string | null;
  defaultAccountId?: string;
  forgivenAmount?: number;
  longTermRecurring?: boolean;
}

interface LendingEntry {
  date: string;
  lent: number;
  repaid: number;
  haircut?: number;
}

interface LendingPerson {
  person: string;
  entries: LendingEntry[];
  outstanding: number;
}

export interface FlowImpact {
  income: number;
  expense: number;
  saving: number;
  refund: number;
}

export interface ReviewSuggestion {
  transaction: LegacyTransaction;
  semanticKind: EventKind | 'split_required' | 'iris_context';
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}