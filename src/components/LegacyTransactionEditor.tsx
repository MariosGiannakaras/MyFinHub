import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { allAccounts } from '../lib/domain';
import { allRecurringItems, recurringStatus } from '../lib/recurring';
import { normalizeLegacyOverride } from '../lib/legacyTransactions';
import { parseReviewedMoneyInput } from '../lib/moneyInput';
import { accountDisplayName } from '../lib/ui';
import type { FinanceData, LegacyTransaction } from '../types';
import { AppDateInput } from './AppDateInput';
import { AppSelectInput } from './AppSelectInput';
import { AppTextarea } from './AppTextarea';
import { Button } from './Button';
import { CategorySelectInput } from './CategorySelectInput';
import { ConfirmDialog } from './ConfirmDialog';
import { DialogShell } from './DialogShell';
import { FormError } from './FormError';
import { IconButton } from './IconButton';
import { MoneyInput } from './MoneyInput';
import { userErrorMessage } from '../lib/userMessage';
import type { useDurableConfirmation } from '../hooks/useDurableConfirmation';

const typeLabels: Record<LegacyTransaction['type'], string> = {
  expense: 'Έξοδο',
  income: 'Έσοδο',
  transfer: 'Μεταφορά',
  adjustment: 'Διόρθωση υπολοίπου',
};

export function LegacyTransactionEditor({ data, transaction, mutation, overridden = false, onSave, onRestoreOriginal, onClose }: {
  data: FinanceData;
  transaction: LegacyTransaction;
  mutation:ReturnType<typeof useDurableConfirmation>;
  overridden?: boolean;
  onSave: (transaction: LegacyTransaction) => Promise<void>;
  onRestoreOriginal?: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const accounts = useMemo(() => allAccounts(data).filter((account) => account.kind !== 'credit'), [data]);
  const [type, setType] = useState<LegacyTransaction['type']>(transaction.type);
  const [recurringId,setRecurringId]=useState(transaction.recurringId||'');
  const recurringItems=useMemo(()=>allRecurringItems(data),[data]);
  const [date, setDate] = useState(transaction.date);
  const [amount, setAmount] = useState(String(transaction.amount));
  const [note, setNote] = useState(transaction.note);
  const [category, setCategory] = useState(transaction.category ?? '');
  const [subcategory, setSubcategory] = useState(transaction.subcategory ?? '');
  const [accountId, setAccountId] = useState(transaction.accountId ?? accounts[0]?.id ?? '');
  const [fromAccountId, setFromAccountId] = useState(transaction.fromAccountId ?? transaction.accountId ?? accounts[0]?.id ?? '');
  const [toAccountId, setToAccountId] = useState(transaction.toAccountId ?? accounts.find((account) => account.id !== (transaction.fromAccountId ?? transaction.accountId))?.id ?? '');
  const [localError, setError] = useState('');
  const saving=mutation.busy,error=mutation.error||localError;
  const [restoreOpen,setRestoreOpen]=useState(false);
  const categoryKind = type === 'income' ? 'income' : 'expense';
  // Preserve an unchanged imported amount (including historical precision).
  // New amount/type edits must use the same strict cent parser as Quick Entry.
  const numeric=parseReviewedMoneyInput(amount,type===transaction.type?transaction.amount:undefined,type==='adjustment');
  const amountInvalid = numeric === null || !Number.isFinite(numeric) || (type === 'adjustment' ? numeric === 0 : numeric <= 0);

  const changeType = (next: LegacyTransaction['type']) => {
    setType(next);
    if(next!=='expense')setRecurringId('');
    setError('');
    if (next === 'transfer') {
      const from = fromAccountId || accountId || accounts[0]?.id || '';
      setFromAccountId(from);
      if (!toAccountId || toAccountId === from) setToAccountId(accounts.find((account) => account.id !== from)?.id ?? '');
    } else if (!accountId) {
      setAccountId(fromAccountId || accounts[0]?.id || '');
    }
  };

  const submit = async () => {
    if(saving||mutation.isBusy()||mutation.unverified)return;
    mutation.resetError();setError('');
    try {
      if (numeric === null || amountInvalid) throw new Error('Συμπλήρωσε έγκυρο ποσό με έως δύο δεκαδικά ψηφία.');
      if(recurringId&&(type!=='expense'||!recurringItems.some(item=>item.id===recurringId)))throw new Error('Το επιλεγμένο πάγιο δεν είναι διαθέσιμο.');
      const normalized = normalizeLegacyOverride(data, {
        ...transaction,
        type,
        recurringId:recurringId||undefined,
        date,
        amount: numeric,
        note,
        category: category || undefined,
        subcategory: subcategory || undefined,
        accountId: type === 'transfer' ? undefined : accountId,
        fromAccountId: type === 'transfer' ? fromAccountId : undefined,
        toAccountId: type === 'transfer' ? toAccountId : undefined,
      });
      if(await mutation.run(async()=>{await onSave(normalized)},'Δεν ήταν δυνατή η αποθήκευση της ιστορικής κίνησης.'))onClose();
    } catch (cause) {
      setError(userErrorMessage(cause,'Δεν ήταν δυνατή η αποθήκευση της ιστορικής κίνησης.'));
    }
  };

  return <><DialogShell
    open={true}
    className="legacy-transaction-editor"
    busy={saving}
    focusActive={!restoreOpen}
    role="dialog"
    ariaLabelledBy="legacy-editor-title"
    motionMode="none"
    preferredFocus='[data-autofocus="true"]'
    onRequestClose={()=>{if(!saving)onClose()}}
  >
    <header><div><small>ΙΣΤΟΡΙΚΗ ΚΙΝΗΣΗ</small><h2 id="legacy-editor-title">Επεξεργασία συναλλαγής</h2><p>Η διόρθωση αποθηκεύεται χωριστά. Η αρχική εισαγόμενη εγγραφή παραμένει ανέπαφη.</p></div><IconButton type="button" aria-label="Κλείσιμο επεξεργασίας ιστορικής κίνησης" disabled={saving} onClick={onClose}><X aria-hidden="true"/></IconButton></header>
    <div className="entry-body"><div className="form-grid" inert={saving}>
      <label><span>Τύπος</span><AppSelectInput aria-label="Τύπος ιστορικής κίνησης" value={type} onChange={(event) => changeType(event.target.value as LegacyTransaction['type'])}>{(Object.keys(typeLabels) as LegacyTransaction['type'][]).map((value) => <option key={value} value={value}>{typeLabels[value]}</option>)}</AppSelectInput></label>
      <label><span>Ημερομηνία</span><AppDateInput aria-label="Ημερομηνία ιστορικής κίνησης" value={date} onChange={(event) => setDate(event.target.value)}/></label>
      <label><span>Ποσό</span><MoneyInput data-autofocus="true" aria-label="Ποσό ιστορικής κίνησης" value={amount} onValueChange={setAmount} invalid={Boolean(error && amountInvalid)}/></label>
      {type === 'transfer' ? <>
        <label><span>Από λογαριασμό</span><AppSelectInput aria-label="Λογαριασμός προέλευσης ιστορικής μεταφοράς" value={fromAccountId} onChange={(event) => setFromAccountId(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label>
        <label><span>Προς λογαριασμό</span><AppSelectInput aria-label="Λογαριασμός προορισμού ιστορικής μεταφοράς" value={toAccountId} onChange={(event) => setToAccountId(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label>
      </> : <label><span>Λογαριασμός</span><AppSelectInput aria-label="Λογαριασμός ιστορικής κίνησης" value={accountId} onChange={(event) => setAccountId(event.target.value)}>{accounts.map((account) => <option key={account.id} value={account.id}>{accountDisplayName(data, account.id)}</option>)}</AppSelectInput></label>}
      <label><span>Κατηγορία / υποκατηγορία</span><CategorySelectInput settings={data.state.settings} kind={categoryKind} category={category} subcategory={subcategory} allowEmpty emptyLabel="Χωρίς κατηγορία" aria-label="Κατηγορία ή υποκατηγορία ιστορικής κίνησης" onChange={(selection) => { setCategory(selection.category); setSubcategory(selection.subcategory); }}/></label>
      {type==='expense'&&recurringItems.length?<label className="wide"><span>Επιβεβαιωμένη πληρωμή παγίου (προαιρετικό)</span><AppSelectInput value={recurringId} onChange={event=>setRecurringId(event.target.value)}><option value="">Χωρίς σύνδεση</option>{recurringId&&!recurringItems.some(item=>item.id===recurringId)?<option value={recurringId} disabled>Μη διαθέσιμο πάγιο</option>:null}{recurringItems.map(item=><option key={item.id} value={item.id}>{item.name}{recurringStatus(item)!=='active'?' · ανενεργό':''}</option>)}</AppSelectInput><small>Σύνδεσε μόνο την ήδη πραγματοποιημένη πληρωμή. Δεν δημιουργείται νέα χρέωση.</small></label>:null}
      <label className="wide"><span>Περιγραφή / σχόλιο</span><AppTextarea aria-label="Περιγραφή ιστορικής κίνησης" value={note} onChange={(event) => setNote(event.target.value)} rows={4}/></label>
    </div>
    {error ? <FormError id="legacy-transaction-edit-error">{error}</FormError> : null}</div>
    <footer className="editor-actions">{overridden&&onRestoreOriginal?<Button type="button" variant="ghost" disabled={saving||mutation.unverified} onClick={()=>{mutation.resetError();setError('');setRestoreOpen(true)}}>Επαναφορά αρχικής</Button>:null}<Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Ακύρωση</Button><Button type="button" variant="primary" disabled={saving||mutation.unverified} onClick={()=>void submit()}>{saving?'Αποθήκευση…':'Αποθήκευση διόρθωσης'}</Button></footer>
  </DialogShell><ConfirmDialog open={restoreOpen} title="Επαναφορά της αρχικής εγγραφής;" description="Θα αφαιρεθεί η αποθηκευμένη διόρθωση και θα χρησιμοποιηθεί η αρχική εισαγόμενη εγγραφή. Οι αλλαγές της φόρμας δεν θα αποθηκευτούν." confirmLabel="Επαναφορά αρχικής" busy={saving} error={error} confirmDisabled={mutation.unverified} onCancel={()=>{if(!saving)setRestoreOpen(false)}} onConfirm={async()=>{if(saving||!onRestoreOriginal||mutation.isBusy()||mutation.unverified)return;setError('');if(await mutation.run(()=>onRestoreOriginal(transaction.id),'Δεν ήταν δυνατή η επαναφορά της αρχικής κίνησης.'))onClose()}}/></>;
}
