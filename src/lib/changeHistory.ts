import type { FinanceData, FinanceEvent, FinanceSettings, LegacyTransaction, Loan, MonthlyBudget, PaymentCard, RecurringItem, ScheduledTransaction, TransactionRule, CounterpartyRecord } from '../types.js';

type Change<T> = { type:'add'|'edit'|'delete'; before?:T; after?:T } | null;

const moneyFormatter=new Intl.NumberFormat('el-GR',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:2});
const money=(value:number|undefined)=>moneyFormatter.format(Number(value??0));
const dateLabel=(value:string|undefined)=>{if(!value)return 'χωρίς ημερομηνία';const parts=value.slice(0,10).split('-');return parts.length===3?`${parts[2]}/${parts[1]}/${parts[0]}`:value.slice(0,10)};
const bounded=(value:string|undefined,max=42)=>{const next=(value??'').replace(/\s+/g,' ').trim();return next.length>max?`${next.slice(0,max-1)}…`:next};
const different=(a:unknown,b:unknown)=>JSON.stringify(a)!==JSON.stringify(b);
const privacyFallback='Ενημερώθηκαν ιδιωτικές λεπτομέρειες που δεν εμφανίζονται στο ιστορικό.';

function arrayChange<T extends {id:string}>(before:T[]|undefined,after:T[]|undefined):Change<T>{
  // Finance writes are immutable: unrelated event/recurring/scheduled arrays keep
  // their identity. Avoid rescanning large unchanged collections on every save.
  if(before===after)return null;
  const left=before??[];const right=after??[];
  // Preserve original precedence and ordering (first added, then first removed,
  // then first edited) without quadratic nested lookups for large histories.
  const previousById=new Map<string,T>();
  for(const item of left)if(!previousById.has(item.id))previousById.set(item.id,item);
  const nextIds=new Set<string>();
  for(const item of right)nextIds.add(item.id);
  const added=right.find(item=>!previousById.has(item.id));if(added)return {type:'add',after:added};
  const removed=left.find(item=>!nextIds.has(item.id));if(removed)return {type:'delete',before:removed};
  for(const next of right){const previous=previousById.get(next.id);if(previous&&different(previous,next))return {type:'edit',before:previous,after:next}}
  return null;
}

function accountKind(data:FinanceData,id:string|undefined){
  if(!id)return 'λογαριασμός';
  const kind=data.seed.accounts.find(account=>account.id===id)?.kind;
  if(kind==='cash')return 'Μετρητά';if(kind==='savings')return 'Αποταμίευση';if(kind==='credit')return 'Πιστωτική';if(kind==='bank')return 'Τραπεζικός λογαριασμός';return 'Λογαριασμός';
}

function eventType(event:FinanceEvent){
  if(event.kind==='transfer')return 'Μεταφορά';if(event.kind==='saving_cash_offset')return 'Μεταφορά προς αποταμίευση';if(event.kind==='withdrawal')return 'Ανάληψη';if(event.kind==='refund')return 'Επιστροφή χρημάτων';if(event.kind==='lending')return 'Δανεικά';if(event.kind==='repayment')return 'Επιστροφή δανεικών';if(event.kind==='lending_writeoff')return 'Διαγραφή απαίτησης';if(event.kind==='card_purchase')return 'Αγορά με πιστωτική';if(event.kind==='card_payment')return 'Πληρωμή πιστωτικής';if(event.kind==='reconciliation')return 'Διόρθωση υπολοίπου';if(event.kind==='split')return 'Split κίνηση';if(event.recurringId)return 'Πληρωμή πάγιας';if(event.loanId)return 'Πληρωμή δανείου / δόσης';return event.kind==='income'?'Έσοδο':'Δαπάνη';
}
function eventRoute(data:FinanceData,event:FinanceEvent){if(event.fromAccountId||event.toAccountId)return `${accountKind(data,event.fromAccountId)} → ${accountKind(data,event.toAccountId)}`;if(event.accountId)return accountKind(data,event.accountId);return ''}
function describeEvent(current:FinanceData,next:FinanceData){
  const change=arrayChange<FinanceEvent>(current.state.events,next.state.events);if(!change)return null;const event=change.after??change.before!;const type=eventType(event);const route=eventRoute(next,event);
  if(change.type==='add')return `Νέα οικονομική κίνηση · ${type} · ${money(event.amount)} · ${dateLabel(event.date)}${route?` · ${route}`:''}`;
  if(change.type==='delete')return `Διαγραφή οικονομικής κίνησης · ${type} · ${money(event.amount)} · ${dateLabel(event.date)}`;
  const before=change.before!;const after=change.after!;const parts:string[]=[];
  if(before.amount!==after.amount)parts.push(`Ποσό ${money(before.amount)} → ${money(after.amount)}`);if(before.date!==after.date)parts.push(`Ημερομηνία ${dateLabel(before.date)} → ${dateLabel(after.date)}`);if(before.kind!==after.kind)parts.push(`Τύπος ${eventType(before)} → ${eventType(after)}`);if(before.category!==after.category)parts.push(`Κατηγορία ενημερώθηκε`);if(before.accountId!==after.accountId)parts.push(`Λογαριασμός ${accountKind(current,before.accountId)} → ${accountKind(next,after.accountId)}`);if(before.fromAccountId!==after.fromAccountId||before.toAccountId!==after.toAccountId)parts.push(`Διαδρομή ${eventRoute(current,before)||'—'} → ${eventRoute(next,after)||'—'}`);if(before.savingAmount!==after.savingAmount)parts.push(`Αποταμίευση ${money(before.savingAmount)} → ${money(after.savingAmount)}`);if(different(before.parts,after.parts))parts.push('Κατανομή split ενημερώθηκε');if(different(before.loanAllocation,after.loanAllocation))parts.push('Κατανομή κεφαλαίου, τόκων και εξόδων ενημερώθηκε');
  return `Επεξεργασία οικονομικής κίνησης · ${parts.slice(0,3).join(' · ')||privacyFallback}`;
}

function legacyType(row:LegacyTransaction){return row.type==='income'?'Έσοδο':row.type==='transfer'?'Μεταφορά':row.type==='adjustment'?'Διόρθωση υπολοίπου':'Δαπάνη'}
function legacyRoute(data:FinanceData,row:LegacyTransaction){if(row.type==='transfer')return `${accountKind(data,row.fromAccountId)} → ${accountKind(data,row.toAccountId)}`;return accountKind(data,row.accountId)}
function deletedLegacyIds(value:FinanceData['state']['deleted']){return new Set(Array.isArray(value)?value:Object.entries(value??{}).filter(([,deleted])=>deleted).map(([id])=>id))}
function describeLegacy(current:FinanceData,next:FinanceData){
  const currentDeleted=deletedLegacyIds(current.state.deleted);const nextDeleted=deletedLegacyIds(next.state.deleted);
  const ids=new Set([...current.seed.transactions.map(row=>row.id),...Object.keys(current.state.overrides??{}),...Object.keys(next.state.overrides??{}),...currentDeleted,...nextDeleted]);
  for(const id of ids){
    const seed=next.seed.transactions.find(row=>row.id===id)??current.seed.transactions.find(row=>row.id===id);if(!seed)continue;
    const wasDeleted=currentDeleted.has(id);const isDeleted=nextDeleted.has(id);
    const before=current.state.overrides?.[id]??seed;const after=next.state.overrides?.[id]??seed;
    if(wasDeleted!==isDeleted){const row=isDeleted?before:after;return `${isDeleted?'Διαγραφή':'Επαναφορά'} ιστορικής κίνησης · ${legacyType(row)} · ${money(row.amount)} · ${dateLabel(row.date)}`;}
    if(different(before,after)){
      const parts:string[]=[];
      if(before.amount!==after.amount)parts.push(`Ποσό ${money(before.amount)} → ${money(after.amount)}`);if(before.date!==after.date)parts.push(`Ημερομηνία ${dateLabel(before.date)} → ${dateLabel(after.date)}`);if(before.type!==after.type)parts.push(`Τύπος ${legacyType(before)} → ${legacyType(after)}`);if(before.category!==after.category)parts.push(`Κατηγορία ενημερώθηκε`);if(before.accountId!==after.accountId||before.fromAccountId!==after.fromAccountId||before.toAccountId!==after.toAccountId)parts.push(`Διαδρομή ${legacyRoute(current,before)} → ${legacyRoute(next,after)}`);
      return `Επεξεργασία ιστορικής κίνησης · ${parts.slice(0,3).join(' · ')||privacyFallback}`;
    }
  }
  return null;
}

function scheduledKind(item:ScheduledTransaction){return item.kind==='income'?'Έσοδο':item.kind==='transfer'?'Μεταφορά':'Δαπάνη'}
function scheduledStatus(value:ScheduledTransaction['status']|undefined){return value==='completed'?'Ολοκληρώθηκε':value==='skipped'?'Παραλείφθηκε':value==='cancelled'?'Ακυρώθηκε':'Εκκρεμεί'}
function describeScheduled(current:FinanceData,next:FinanceData){
  const change=arrayChange<ScheduledTransaction>(current.state.scheduled,next.state.scheduled);if(!change)return null;const row=change.after??change.before!;
  if(change.type==='add')return `Νέα προγραμματισμένη κίνηση · ${scheduledKind(row)} · ${money(row.amount)} · ${dateLabel(row.dueDate)}`;if(change.type==='delete')return `Διαγραφή προγραμματισμένης κίνησης · ${scheduledKind(row)} · ${money(row.amount)}`;
  const before=change.before!;const after=change.after!;const parts:string[]=[];if(before.amount!==after.amount)parts.push(`Ποσό ${money(before.amount)} → ${money(after.amount)}`);if(before.dueDate!==after.dueDate)parts.push(`Ημερομηνία ${dateLabel(before.dueDate)} → ${dateLabel(after.dueDate)}`);if(before.status!==after.status)parts.push(`Κατάσταση ${scheduledStatus(before.status)} → ${scheduledStatus(after.status)}`);if(before.category!==after.category)parts.push(`Κατηγορία ενημερώθηκε`);if(before.accountId!==after.accountId||before.fromAccountId!==after.fromAccountId||before.toAccountId!==after.toAccountId)parts.push('Λογαριασμός / διαδρομή ενημερώθηκε');return `Αλλαγή προγραμματισμένης κίνησης · ${parts.slice(0,3).join(' · ')||privacyFallback}`;
}

function effectiveLoans(data:FinanceData):Loan[]{const seeded=data.seed.loans.map(row=>data.state.loanOverrides[row.id]??row);const ids=new Set(seeded.map(row=>row.id));return [...seeded,...(data.state.customLoans??[]).filter(row=>!ids.has(row.id))]}
function loanKind(row:Loan){return row.kind==='installment'?'Δόση':row.kind==='self-loan'?'Προσωπικό δάνειο':'Δάνειο'}
function describeLoan(current:FinanceData,next:FinanceData){const change=arrayChange<Loan>(effectiveLoans(current),effectiveLoans(next));if(!change)return null;const row=change.after??change.before!;if(change.type==='add')return `Νέο ${loanKind(row).toLowerCase()} · ${money(row.total)} · δόση ${money(row.installment)}`;if(change.type==='delete')return `Διαγραφή ${loanKind(row).toLowerCase()} · ${money(row.total)}`;const before=change.before!;const after=change.after!;const parts:string[]=[];if(different(before.principalBaseline,after.principalBaseline))parts.push(before.principalBaseline?'Επανεπιβεβαίωση κεφαλαίου':'Επιβεβαίωση κεφαλαίου');if(before.total!==after.total)parts.push(`Σύνολο ${money(before.total)} → ${money(after.total)}`);if(before.installment!==after.installment)parts.push(`Δόση ${money(before.installment)} → ${money(after.installment)}`);if(before.installments!==after.installments)parts.push(`Πλήθος δόσεων ${before.installments} → ${after.installments}`);if(before.paidCount!==after.paidCount)parts.push(`Πληρωμένες ${before.paidCount??0} → ${after.paidCount??0}`);if(before.forgivenAmount!==after.forgivenAmount)parts.push(`Διαγραφή οφειλής ${money(before.forgivenAmount)} → ${money(after.forgivenAmount)}`);if(before.defaultAccountId!==after.defaultAccountId)parts.push(`Λογαριασμός ${accountKind(current,before.defaultAccountId)} → ${accountKind(next,after.defaultAccountId)}`);return `Αλλαγή ${loanKind(after).toLowerCase()} · ${parts.slice(0,3).join(' · ')||privacyFallback}`}

function effectiveRecurring(data:FinanceData):RecurringItem[]{const seeded=data.seed.recurring.map(row=>data.state.recurringOverrides[row.id]??row);const ids=new Set(seeded.map(row=>row.id));return [...seeded,...(data.state.recurringCustom??[]).filter(row=>!ids.has(row.id))]}
function recurringStatus(row:RecurringItem){return row.status==='paused'?'Σε παύση':row.status==='stopped'?'Σταματημένο':row.active===false?'Ανενεργό':'Ενεργό'}
function describeRecurring(current:FinanceData,next:FinanceData){const change=arrayChange<RecurringItem>(effectiveRecurring(current),effectiveRecurring(next));if(!change)return null;const row=change.after??change.before!;if(change.type==='add')return `Νέα πάγια κίνηση · ${money(row.amount)} · ${recurringStatus(row)}`;if(change.type==='delete')return `Διαγραφή πάγιας κίνησης · ${money(row.amount)}`;const before=change.before!;const after=change.after!;const parts:string[]=[];if(before.amount!==after.amount)parts.push(`Ποσό ${money(before.amount)} → ${money(after.amount)}`);if(before.day!==after.day)parts.push(`Ημέρα ${before.day??'—'} → ${after.day??'—'}`);if(before.status!==after.status||before.active!==after.active)parts.push(`Κατάσταση ${recurringStatus(before)} → ${recurringStatus(after)}`);if(before.accountId!==after.accountId)parts.push(`Λογαριασμός ${accountKind(current,before.accountId)} → ${accountKind(next,after.accountId)}`);if(before.category!==after.category)parts.push(`Κατηγορία ενημερώθηκε`);return `Αλλαγή πάγιας κίνησης · ${parts.slice(0,3).join(' · ')||privacyFallback}`}

function cardKind(row:PaymentCard){return row.kind==='credit'?'Πιστωτική κάρτα':row.kind==='prepaid'?'Προπληρωμένη κάρτα':'Χρεωστική κάρτα'}
function describeCards(current:FinanceData,next:FinanceData){const change=arrayChange<PaymentCard>(current.state.cards,next.state.cards);if(change){const row=change.after??change.before!;if(change.type==='add')return `Νέα κάρτα · ${cardKind(row)}${row.creditLimit!==undefined?` · όριο ${money(row.creditLimit)}`:''}`;if(change.type==='delete')return `Διαγραφή κάρτας · ${cardKind(row)}`;const before=change.before!;const after=change.after!;const parts:string[]=[];if(before.kind!==after.kind)parts.push(`Τύπος ${cardKind(before)} → ${cardKind(after)}`);if(before.creditLimit!==after.creditLimit)parts.push(`Όριο ${money(before.creditLimit)} → ${money(after.creditLimit)}`);if(different(before.creditRateHistory,after.creditRateHistory))parts.push('Ιστορικό επιτοκίων ενημερώθηκε');if(before.active!==after.active)parts.push(`Κατάσταση ${before.active?'Ενεργή':'Αρχειοθετημένη'} → ${after.active?'Ενεργή':'Αρχειοθετημένη'}`);if(before.network!==after.network)parts.push(`Δίκτυο ${before.network} → ${after.network}`);if(before.formFactor!==after.formFactor)parts.push(`Μορφή ${before.formFactor==='virtual'?'Virtual':'Physical'} → ${after.formFactor==='virtual'?'Virtual':'Physical'}`);if(before.bankId!==after.bankId)parts.push('Τράπεζα κάρτας ενημερώθηκε');return `Αλλαγή κάρτας · ${parts.slice(0,3).join(' · ')||privacyFallback}`;}if(different(current.state.cardBanks,next.state.cardBanks))return 'Αλλαγή τράπεζας καρτών · Οι ιδιωτικές ονομασίες δεν εμφανίζονται στο ιστορικό.';return null}

// Category names are owner-editable and may contain personal information.
// Retain the budget scope and money context, never persist free-form names in history labels.
function budgetLabel(row:MonthlyBudget){return row.scope==='overall'?'Συνολικό budget':'Budget κατηγορίας'}
function describeBudgets(current:FinanceData,next:FinanceData){const change=arrayChange<MonthlyBudget>(current.state.budgets,next.state.budgets);if(!change)return null;const row=change.after??change.before!;if(change.type==='add')return `Νέο ${budgetLabel(row).toLowerCase()} · ${money(row.amount)} · ${row.month}`;if(change.type==='delete')return `Διαγραφή ${budgetLabel(row).toLowerCase()} · ${money(row.amount)}`;const before=change.before!;const after=change.after!;const parts:string[]=[];if(before.amount!==after.amount)parts.push(`Ποσό ${money(before.amount)} → ${money(after.amount)}`);if(before.month!==after.month)parts.push(`Μήνας ${before.month} → ${after.month}`);if(before.category!==after.category)parts.push(`Κατηγορία ενημερώθηκε`);if(before.alertThreshold!==after.alertThreshold)parts.push(`Όριο ειδοποίησης ${Math.round((before.alertThreshold??0)*100)}% → ${Math.round((after.alertThreshold??0)*100)}%`);return `Αλλαγή ${budgetLabel(after).toLowerCase()} · ${parts.slice(0,3).join(' · ')||privacyFallback}`}

function ruleStatus(row:TransactionRule){return row.enabled?'Ενεργός':'Ανενεργός'}
function describeRules(current:FinanceData,next:FinanceData){const change=arrayChange<TransactionRule>(current.state.transactionRules,next.state.transactionRules);if(!change)return null;const row=change.after??change.before!;if(change.type==='add')return `Νέος κανόνας συναλλαγών · ${ruleStatus(row)} · προτεραιότητα ${row.priority}`;if(change.type==='delete')return `Διαγραφή κανόνα συναλλαγών · ${ruleStatus(row)}`;const before=change.before!;const after=change.after!;const parts:string[]=[];if(before.enabled!==after.enabled)parts.push(`Κατάσταση ${ruleStatus(before)} → ${ruleStatus(after)}`);if(before.priority!==after.priority)parts.push(`Προτεραιότητα ${before.priority} → ${after.priority}`);if(different(before.scopes,after.scopes))parts.push('Πεδίο εφαρμογής ενημερώθηκε');if(before.action.category!==after.action.category)parts.push(`Κατηγορία ενημερώθηκε`);if(before.action.subcategory!==after.action.subcategory)parts.push(`Υποκατηγορία ενημερώθηκε`);return `Αλλαγή κανόνα συναλλαγών · ${parts.slice(0,3).join(' · ')||privacyFallback}`}

function describeCounterparties(current:FinanceData,next:FinanceData){
  const change=arrayChange<CounterpartyRecord>(current.state.counterparties,next.state.counterparties);
  if(!change)return null;
  const row=change.after??change.before!;
  const kind=row.kind==='merchant'?'εμπόρου':'δικαιούχου';
  // Never include owner-created personal names in an audit/history label.
  if(change.type==='add')return `Νέα ταυτότητα ${kind} · Χωρίς έκθεση ιδιωτικής ονομασίας`;
  if(change.type==='delete')return `Διαγραφή ταυτότητας ${kind} · Δεν άλλαξαν ιστορικές σημειώσεις`;
  return `Αλλαγή ταυτότητας ${kind} · Όνομα ή ψευδώνυμο ενημερώθηκε`;
}

function textSize(value:FinanceSettings['textSize']){return value==='compact'?'Συμπαγές':value==='large'?'Μεγάλο':'Κανονικό'}
function describeSettings(current:FinanceData,next:FinanceData){const before=current.state.settings;const after=next.state.settings;if(!different(before,after))return null;if(before.textSize!==after.textSize)return `Αλλαγή ρυθμίσεων · Μέγεθος κειμένου ${textSize(before.textSize)} → ${textSize(after.textSize)}`;if(before.monthlyBudget!==after.monthlyBudget)return `Αλλαγή ρυθμίσεων · Γενικό budget ${money(before.monthlyBudget)} → ${money(after.monthlyBudget)}`;if(before.savingsTargetRate!==after.savingsTargetRate)return `Αλλαγή ρυθμίσεων · Στόχος αποταμίευσης ${Math.round((before.savingsTargetRate??0)*100)}% → ${Math.round((after.savingsTargetRate??0)*100)}%`;if(before.creditLimit!==after.creditLimit)return `Αλλαγή ρυθμίσεων · Πιστωτικό όριο ${money(before.creditLimit)} → ${money(after.creditLimit)}`;if(before.defaultExpenseAccount!==after.defaultExpenseAccount)return `Αλλαγή ρυθμίσεων · Προεπιλογή εξόδων ${accountKind(current,before.defaultExpenseAccount)} → ${accountKind(next,after.defaultExpenseAccount)}`;if(before.defaultIncomeAccount!==after.defaultIncomeAccount)return `Αλλαγή ρυθμίσεων · Προεπιλογή εσόδων ${accountKind(current,before.defaultIncomeAccount)} → ${accountKind(next,after.defaultIncomeAccount)}`;if(before.defaultLoanAccount!==after.defaultLoanAccount)return `Αλλαγή ρυθμίσεων · Προεπιλογή δόσεων ${accountKind(current,before.defaultLoanAccount)} → ${accountKind(next,after.defaultLoanAccount)}`;if(different(before.excludedFromAvailable,after.excludedFromAvailable))return 'Αλλαγή ρυθμίσεων · Εξαιρούμενοι λογαριασμοί ενημερώθηκαν';if(different(before.accountNames,after.accountNames))return 'Αλλαγή ρυθμίσεων · Ονόματα λογαριασμών ενημερώθηκαν χωρίς αποθήκευση των ονομασιών στο ιστορικό';if(different(before.expenseCategories,after.expenseCategories)||different(before.expenseCategoryTree,after.expenseCategoryTree))return 'Αλλαγή ρυθμίσεων · Κατηγορίες εξόδων ενημερώθηκαν';if(different(before.incomeCategories,after.incomeCategories)||different(before.incomeCategoryTree,after.incomeCategoryTree))return 'Αλλαγή ρυθμίσεων · Κατηγορίες εσόδων ενημερώθηκαν';if(different(before.customPresets,after.customPresets)||different(before.pinnedPresets,after.pinnedPresets))return 'Αλλαγή ρυθμίσεων · Προεπιλογές ενημερώθηκαν χωρίς αποθήκευση ιδιωτικού κειμένου στο ιστορικό';return `Αλλαγή ρυθμίσεων · ${privacyFallback}`}

function recordDecision(current:Record<string,unknown>|undefined,next:Record<string,unknown>|undefined,label:string){if(!different(current,next))return null;const keys=new Set([...Object.keys(current??{}),...Object.keys(next??{})]);for(const key of keys){const before=current?.[key] as {status?:string}|undefined;const after=next?.[key] as {status?:string}|undefined;if(different(before,after))return `${label} · Κατάσταση ${bounded(before?.status)||'—'} → ${bounded(after?.status)||'—'}`;}return label}

export function describeFinanceChange(current:FinanceData,next:FinanceData){const scheduled=describeScheduled(current,next);if(scheduled)return scheduled;const loan=describeLoan(current,next);if(loan&&different(current.state.events,next.state.events))return loan;const recurring=describeRecurring(current,next);if(recurring&&different(current.state.events,next.state.events))return recurring;const cards=describeCards(current,next);if(cards)return cards;const event=describeEvent(current,next);if(event)return event;const legacy=describeLegacy(current,next);if(legacy)return legacy;if(loan)return loan;if(recurring)return recurring;const budget=describeBudgets(current,next);if(budget)return budget;const rule=describeRules(current,next);if(rule)return rule;const settings=describeSettings(current,next);if(settings)return settings;const counterparties=describeCounterparties(current,next);if(counterparties)return counterparties;const review=recordDecision(current.state.reviewDecisions,next.state.reviewDecisions,'Αλλαγή απόφασης ελέγχου');if(review)return review;const attention=recordDecision(current.state.attentionDecisions,next.state.attentionDecisions,'Αλλαγή στο Χρειάζεται προσοχή');if(attention)return attention;return 'Αλλαγή οικονομικών δεδομένων · Οι λεπτομέρειες δεν εμφανίζονται για λόγους ιδιωτικότητας.'}
