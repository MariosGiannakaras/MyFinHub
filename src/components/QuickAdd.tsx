import { ArrowDownToLine, ArrowLeftRight, BanknoteArrowDown, Check, CircleDollarSign, PiggyBank, RotateCcw, Scale, Split, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AppDateInput } from './AppDateInput';
import { AppSelectInput } from './AppSelectInput';
import { AppTextInput } from './AppTextInput';
import { Button } from './Button';
import { CategorySelectInput } from './CategorySelectInput';
import { ConfirmDialog } from './ConfirmDialog';
import { DialogShell } from './DialogShell';
import { FinanceIcon } from './FinanceIcon';
import { FormError } from './FormError';
import { useQuickEntryErrorFocus } from '../hooks/useQuickEntryErrorFocus';
import { IconButton } from './IconButton';
import { MoneyInput } from './MoneyInput';
import { categoryTree, defaultCategory } from '../lib/categories';
import { allAccounts, createEvent } from '../lib/domain';
import { frequentDescriptions } from '../lib/financeProjections';
import { manualReconciliationPreview, manualReconciliationDraftError } from '../lib/manualReconciliation';
// Only load the linked fee builder for a confirmed paid transfer.
import {parseMoneyInputAmount,sumValidMoneyInputAmounts} from '../lib/moneyInput';
import { centsToMoney, moneyToCents } from '../lib/money';
import { linkSharedAdvanceRepayment, replaceSharedPurchase, sharedPurchaseViews, type SharedPurchaseDraft } from '../lib/sharedPurchases';
import { isSavingsAccount, isSavingContributionSource } from '../lib/accountSelection';
import { economicColor } from '../lib/financeIcons';
import { ENTRY_INTENTS, ENTRY_SHORTCUTS, structuredPresetFromFrequent, type EntryIntent } from '../lib/entryIntents';
import { entryDefaults, entryDraftError } from '../lib/inputSemantics';
import {
  cashExchangeAccountChoices,
  cashExchangeDraftError,
  createExpenseSplitEvent,
  createTransferEvent,
  defaultTransferPair,
  defaultSavingContributionPair,
  savingContributionDraftError,
  singleAccountDraftError,
  splitDraftError,
  transferDraftError,
  withdrawalAccountChoices,
  withdrawalDraftError,
} from '../lib/ledgerFoundations';
import { assertLinkedLoanEdit, preserveLoanPaymentLink } from '../lib/loans';
import { preserveCreditEventEditLink } from '../lib/creditEventEdit';
import { preserveEntryEditProvenance } from '../lib/eventEditProvenance';
import { assertWriteoffEdit } from '../lib/eventEditProvenance';
import { allRecurringItems, preserveRecurringPaymentLink } from '../lib/recurring';
import { recurringPaymentWarning, recurringTargetError } from '../lib/recurringCycleEdit';
import { money } from '../lib/format';
import { accountDisplayName } from '../lib/ui';
import { userErrorMessage } from '../lib/userMessage';
import { FINANCE_RECEIPT_UNVERIFIED, financeWriteDefinitelyRejected } from '../lib/financeWriteOutcome';
import type { EventKind, FinanceData, FinanceEvent, SplitPart } from '../types';
const CounterpartyQuickSelector=lazy(async()=>({default:(await import('./CounterpartyQuickSelector')).CounterpartyQuickSelector}));

type FundingSourceRow={id:string;sourceKey:string;amountText:string};

const linkedFeeFor=(data:FinanceData,principalId:string):FinanceEvent|null=>
  (data.state.events??[]).find(event=>event.feeForEventId===principalId)??null;

export type QuickPrefill = { note:string; amount:number; category?:string; subcategory?:string; accountId?:string; fromAccountId?:string; toAccountId?:string; parts?:SplitPart[] };

const intentIcons:Record<EntryIntent,ReactNode>={
  expense:<CircleDollarSign/>,
  income:<ArrowDownToLine/>,
  transfer:<ArrowLeftRight/>,
  withdrawal:<BanknoteArrowDown/>,
  saving:<PiggyBank/>,
  refund:<RotateCcw/>,
  reconciliation:<Scale/>,
  split:<Split/>,
};
const intentStyle=(kind:EventKind)=>{
  const color=economicColor(kind);
  return {'--quick-intent-bg':`color-mix(in srgb,${color} 9%,var(--surface))`,'--quick-intent-color':color} as CSSProperties;
};
const genericKinds=ENTRY_INTENTS.map(item=>({...item,icon:intentIcons[item.intent]}));
const labelForKind=(kind:EventKind)=>genericKinds.find(item=>item.kind===kind)?.label||'Κίνηση';

export function QuickAdd({ open, data, asOf, initial, initialKind='expense', prefill:incomingPrefill=null, motionMode='system', externalConfirmationOpen=false, allowSaveAndNew=true, onDraftDirtyChange, onClose, onCreate, onCreateLinkedTransfer, onCreateSharedPurchase, onBeforeFinanceWrite, onOpenLending }: { open:boolean; data:FinanceData; asOf:string; initial?:FinanceEvent|null; initialKind?:EventKind; prefill?:QuickPrefill|null; motionMode?:'system'|'reduced'|'full'; externalConfirmationOpen?:boolean; allowSaveAndNew?:boolean; onDraftDirtyChange?:(dirty:boolean)=>void; onClose:()=>void; onCreate:(event:FinanceEvent)=>Promise<void>; onCreateLinkedTransfer?:(principal:FinanceEvent,fee:FinanceEvent|null)=>Promise<void>; onCreateSharedPurchase?:(draft:SharedPurchaseDraft,rootId?:string,expectedUpdatedAt?:string)=>Promise<void>; onBeforeFinanceWrite?:()=>Promise<void>; onOpenLending?:(action:'lend'|'repay')=>void; currentBalance:(accountId:string)=>number }) {
  // The enclosing receipt/context owner remounts this form on an explicit new draft.
  const [prefill]=useState(()=>incomingPrefill);
  const accounts = allAccounts(data).filter(a=>a.kind!=='credit');
  const quickAccounts = accounts.filter(account=>account.showInQuickChoices!==false);
  const accountIds = useMemo(()=>new Set(accounts.map(account=>account.id)),[accounts]);
  const transferDefaults = useMemo(()=>defaultTransferPair(data),[data]);
  const savingDefaults=useMemo(()=>defaultSavingContributionPair(data),[data]);
  const withdrawal=useMemo(()=>withdrawalAccountChoices(data),[data]);
  const savingSources=accounts.filter(isSavingContributionSource);
  const savingTargets=accounts.filter(isSavingsAccount);
  const fundingCreditCards=(data.state.cards??[]).filter(card=>card.kind==='credit'&&card.active!==false);
  const freshFundingRows=():FundingSourceRow[]=>{
    const ids=[accounts[0]?.id,accounts[1]?.id].filter((id):id is string=>Boolean(id));
    const keys=ids.map(id=>'account:'+id);
    if(keys.length<2&&fundingCreditCards[0])keys.push('credit:'+fundingCreditCards[0].id);
    return [{id:'funding-1',sourceKey:keys[0]||'',amountText:''},
      {id:'funding-2',sourceKey:keys[1]||'',amountText:''}];
  };
  const fallbackAccount=quickAccounts[0]?.id||'';
  const quickAccountIds=quickAccounts.map(account=>account.id);
  const defaultsFor=(kind:EventKind)=>entryDefaults(kind,data.state.settings,fallbackAccount,kind==='reconciliation'?accounts.map(account=>account.id):quickAccountIds);
  const defaultReimbursement=()=>accounts.find(account=>account.id===data.state.settings.defaultIncomeAccount)?.id??fallbackAccount;
  const frequent = useMemo(()=>frequentDescriptions(data,'expense',10,asOf),[data,asOf]);
  const [kind,setKind]=useState<EventKind>('expense');
  const [entryShortcut,setEntryShortcut]=useState('');
  const [pendingLendingShortcut,setPendingLendingShortcut]=useState<'lend'|'repay'|null>(null);
  const selectedShortcut=ENTRY_SHORTCUTS.find(item=>item.id===entryShortcut);
  const cashDirection=selectedShortcut?.cashDirection;
  const cashExchange=cashDirection?cashExchangeAccountChoices(data,cashDirection):null;
  const [amount,setAmount]=useState('');
  const [date,setDate]=useState(asOf);
  const [cycleDate,setCycleDate]=useState('');
  const [cycleSettled,setCycleSettled]=useState(true);
  const [cycleAcknowledgement,setCycleAcknowledgement]=useState('');
  const [note,setNote]=useState('');
  const [counterpartyId,setCounterpartyId]=useState('');
  const [category,setCategory]=useState(defaultCategory(data.state.settings,'expense'));
  const [subcategory,setSubcategory]=useState('');
  const [accountId,setAccountId]=useState(()=>defaultsFor(initialKind).accountId);
  const [from,setFrom]=useState(transferDefaults.from);
  const [to,setTo]=useState(transferDefaults.to);
  const [person,setPerson]=useState('');
  const [actualBalance,setActualBalance]=useState('');
  const [statementMovement,setStatementMovement]=useState('');
  const [feeAmount,setFeeAmount]=useState('');
  const [feeCategory,setFeeCategory]=useState(defaultCategory(data.state.settings,'expense'));
  const [multiFundingOpen,setMultiFundingOpen]=useState(false);
  const [sharedMode,setSharedMode]=useState<''|'immediate'|'advance'>('');
  const [thirdPartyAmount,setThirdPartyAmount]=useState('');
  const [sharedSplit,setSharedSplit]=useState(false);
  const [reimbursementAccount,setReimbursementAccount]=useState(defaultReimbursement());
  const [editingShared]=useState(()=>initial?.sharedPurchaseGroupId?sharedPurchaseViews(data).get(initial.sharedPurchaseGroupId):undefined);
  const [reviewedFee]=useState(()=>initial?linkedFeeFor(data,initial.id):null);
  const sharedGross=parseMoneyInputAmount(amount),sharedThird=parseMoneyInputAmount(thirdPartyAmount);
  const sharedPersonal=sharedGross!==null&&sharedThird!==null&&sharedThird>0&&sharedThird<=sharedGross?centsToMoney(moneyToCents(sharedGross)-moneyToCents(sharedThird)):null;
  const [fundingRows,setFundingRows]=useState<FundingSourceRow[]>([]);
  const [reconciliationConfirmed,setReconciliationConfirmed]=useState(false);
  const [parts,setParts]=useState<SplitPart[]>([{id:'p1',label:'',category:defaultCategory(data.state.settings,'expense'),amount:0},{id:'p2',label:'',category:defaultCategory(data.state.settings,'expense'),amount:0}]);
  // Only UI draft text lives here. Invalid split input must not be coerced into
  // numeric finance state before the owner confirms a cent-exact value.
  const [splitAmountText,setSplitAmountText]=useState<Record<string,string>>({});
  const [error,setError]=useState('');
  const [receiptUnverified,setReceiptUnverified]=useState(false);
  const receiptUnverifiedRef=useRef(false);
  const visibleError=receiptUnverified?FINANCE_RECEIPT_UNVERIFIED:error;
  const [saving,setSaving]=useState(false);
  useQuickEntryErrorFocus('quick-add-error',visibleError,open&&!saving);
  const submitInFlight=useRef(false);
  // Finance split parts and multi-source rows need different keys even when
  // two Add clicks happen in the same millisecond or React batches updates.
  const draftRowSerial=useRef(0);
  const nextDraftRowId=(scope:'funding'|'part',existing:readonly {id:string}[])=>{
    const occupied=new Set(existing.map(row=>row.id));
    let id:string;
    do{id=`${scope}-local-${++draftRowSerial.current}`}while(occupied.has(id));
    return id;
  };
  const [dirty,setDirty]=useState(false);
  const [discardOpen,setDiscardOpen]=useState(false);
  // Notify the receipt launcher so switching editors cannot silently discard changes.
  useEffect(()=>{onDraftDirtyChange?.(open&&dirty)},[open,dirty,onDraftDirtyChange]);
  const categoryKind=kind==='income'?'income':'expense';
  const splitTotal=useMemo(()=>(kind==='split'||(sharedMode&&sharedSplit))?sumValidMoneyInputAmounts(parts.map(part=>splitAmountText[part.id]??(part.amount?part.amount.toFixed(2).replace('.',','):''))):null,[kind,parts,splitAmountText,sharedMode,sharedSplit]);
  const formatEditableMoney=(value:number)=>Number.isFinite(value)&&value!==0?value.toFixed(2).replace('.',','):'';

  const accountBalancesForEditing=(current:FinanceData,event:FinanceEvent)=>{
    const id=event.accountId||event.legs[0]?.accountId||fallbackAccount;
    const previous=manualReconciliationPreview(current,id,event.date,{editingEventId:event.id}).expectedBalance;
    return Math.round((previous+Number(event.legs.find(leg=>leg.accountId===id)?.amount??0))*100)/100;
  };

  const freshParts=()=>[
    {id:'p1',label:'',category:defaultCategory(data.state.settings,'expense'),amount:0},
    {id:'p2',label:'',category:defaultCategory(data.state.settings,'expense'),amount:0},
  ] satisfies SplitPart[];

  useEffect(()=>{
    if(!open)return;
    setDiscardOpen(false);
    setEntryShortcut('');setPendingLendingShortcut(null);
    setSplitAmountText({});
    setCycleDate(initial?.recurringCycle?.dueDate??'');setCycleSettled(initial?.recurringCycle?.settled??true);setCycleAcknowledgement('');
    setSharedMode('');setSharedSplit(false);setThirdPartyAmount('');setReimbursementAccount(defaultReimbursement());
    if(initial){
      const defaults=defaultsFor(initial.kind);
      setKind(initial.kind);
      setAmount(formatEditableMoney(initial.amount));
      setDate(initial.date||asOf);
      setNote(initial.note||'');
      setCounterpartyId(initial.counterpartyId||'');
      setCategory(initial.category||defaults.category);
      setSubcategory(initial.subcategory||'');
      setAccountId(initial.accountId||initial.legs.find(l=>l.accountId!=='credit-card')?.accountId||defaults.accountId);
      setFrom(initial.fromAccountId||initial.legs.find(l=>l.amount<0)?.accountId||(initial.kind==='withdrawal'?withdrawal.from:initial.kind==='saving_cash_offset'?savingDefaults.from:transferDefaults.from));
      setTo(initial.toAccountId||initial.legs.find(l=>l.amount>0)?.accountId||(initial.kind==='withdrawal'?withdrawal.to:initial.kind==='saving_cash_offset'?savingDefaults.to:transferDefaults.to));
      setPerson(initial.person||'');
      setParts(initial.parts?.length?initial.parts:freshParts());
      setActualBalance(initial.kind==='reconciliation'?accountBalancesForEditing(data,initial).toFixed(2).replace('.',','):'');
      setStatementMovement('');setReconciliationConfirmed(false);
      const oldFee=reviewedFee;
      setFeeAmount(oldFee?formatEditableMoney(oldFee.amount):'');
      setFeeCategory(oldFee?.category||defaultCategory(data.state.settings,'expense'));
      setMultiFundingOpen(Boolean(initial.funding?.length));
      setFundingRows(initial.funding?.length?initial.funding.map((row,index)=>({
        id:'funding-'+(index+1),sourceKey:row.kind+':'+row.sourceId,amountText:formatEditableMoney(row.amount)
      })):freshFundingRows());
      if(editingShared){
        const {root,own,grossAmount}=editingShared;
        setKind('expense');setAmount(formatEditableMoney(grossAmount));setDate(root.date);setNote(root.note);
        setAccountId(root.fromAccountId||root.accountId||fallbackAccount);
        setPerson(root.person||'');setCategory(own?.category||defaultCategory(data.state.settings,'expense'));
        setSubcategory(own?.subcategory||'');setCounterpartyId(own?.counterpartyId||'');
        setSharedSplit(own?.kind==='split');
        if(own?.kind==='split'&&own.parts?.length)setParts(own.parts.map(part=>({...part})));
        setSharedMode(root.kind==='transfer'?'immediate':'advance');setThirdPartyAmount(formatEditableMoney(root.amount));
        setReimbursementAccount(root.toAccountId||defaultReimbursement());
        setMultiFundingOpen(false);
      }
    }else{
      const defaults=defaultsFor(initialKind);
      setKind(initialKind);
      setAmount(prefill?formatEditableMoney(prefill.amount):'');
      setDate(asOf);
      setNote(prefill?.note||'');
      // OCR/merchant text never selects an identity without owner action.
      setCounterpartyId('');
      setCategory(prefill?.category||defaults.category);
      setSubcategory(prefill?.subcategory||'');
      setAccountId(prefill?.accountId||defaults.accountId);
      setFrom(prefill?.fromAccountId||(initialKind==='withdrawal'?withdrawal.from:initialKind==='saving_cash_offset'?savingDefaults.from:transferDefaults.from));
      setTo(prefill?.toAccountId||(initialKind==='withdrawal'?withdrawal.to:initialKind==='saving_cash_offset'?savingDefaults.to:transferDefaults.to));
      setPerson('');
      setActualBalance('');setStatementMovement('');setReconciliationConfirmed(false);
      setFeeAmount('');setFeeCategory(defaultCategory(data.state.settings,'expense'));
      setMultiFundingOpen(false);setFundingRows(freshFundingRows());
      setParts(initialKind==='split'&&prefill?.parts?.length?prefill.parts:freshParts());
    }
    setError('');setDirty(false);
  },[open,initial,initialKind,prefill]);

  const reconciliation=useMemo(()=>{
    if(kind!=='reconciliation')return null;
    try{
      const verified=actualBalance.trim()?parseMoneyInputAmount(actualBalance,true):null;
      const movement=statementMovement.trim()?parseMoneyInputAmount(statementMovement,true):null;
      return manualReconciliationPreview(data,accountId,date,{verifiedBalance:verified,statementMovement:movement,editingEventId:initial?.kind==='reconciliation'?initial.id:undefined});
    }catch{return null}
  },[data,kind,accountId,date,actualBalance,statementMovement,initial]);
  const reconciliationBase=(id:string)=>id===accountId?(reconciliation?.expectedBalance??0):manualReconciliationPreview(data,id,date,{editingEventId:initial?.kind==='reconciliation'?initial.id:undefined}).expectedBalance;
  const linkedRecurringPayment=Boolean(initial?.recurringId&&initial.kind==='expense');
  const linkedLoanPayment=Boolean(initial?.loanId);
  const cycleItem=linkedRecurringPayment?allRecurringItems(data).find(item=>item.id===initial?.recurringId):undefined;
  const cycleChanged=Boolean(cycleDate&&(cycleDate!==initial?.recurringCycle?.dueDate||cycleSettled!==initial?.recurringCycle?.settled||date!==initial?.date||parseMoneyInputAmount(amount)!==initial?.amount||accountId!==initial?.accountId));
  const cycleWarning=Boolean(cycleItem&&cycleChanged&&recurringPaymentWarning(data,cycleItem.id,cycleDate,date,parseMoneyInputAmount(amount),initial?.id));
  const cycleKey=[cycleDate,cycleSettled,date,amount,accountId].join('|');
  const transferLike=['transfer','saving_cash_offset','withdrawal','card_payment'].includes(kind);
  const feeEligible=['transfer','withdrawal','card_payment'].includes(kind);
  const lendingLike=['lending','repayment','lending_writeoff'].includes(kind);
  const mark=()=>setDirty(true);
  const filled=(value:string|number|undefined)=>String(value??'').trim()?'true':'false';
  const requestClose=()=>{if(saving)return;if(dirty){setDiscardOpen(true);return}onClose()};
  const confirmDiscard=()=>{setDiscardOpen(false);if(pendingLendingShortcut&&onOpenLending){const action=pendingLendingShortcut;setPendingLendingShortcut(null);onOpenLending(action)}else onClose()};
  useEffect(()=>{
    if(!open||discardOpen||kind!=='split')return;
    queueMicrotask(()=>document.getElementById('quick-add-title')?.closest<HTMLElement>('[role="dialog"]')?.querySelector<HTMLInputElement>('input[aria-label="Ποσό μέρους 1"]')?.focus({preventScroll:true}));
  },[open,discardOpen,kind]);
  const reset=()=>{const defaults=defaultsFor(initialKind);setKind(initialKind);setDate(asOf);setCategory(defaults.category);setAccountId(defaults.accountId);setFrom(initialKind==='withdrawal'?withdrawal.from:initialKind==='saving_cash_offset'?savingDefaults.from:transferDefaults.from);setTo(initialKind==='withdrawal'?withdrawal.to:initialKind==='saving_cash_offset'?savingDefaults.to:transferDefaults.to);setPerson('');setEntryShortcut('');setPendingLendingShortcut(null);setCycleDate('');setCycleSettled(true);setCycleAcknowledgement('');setFeeCategory(defaultCategory(data.state.settings,'expense'));setFundingRows(freshFundingRows());setReimbursementAccount(defaultReimbursement());setAmount('');setNote('');setCounterpartyId('');setSubcategory('');setError('');setActualBalance('');setStatementMovement('');setReconciliationConfirmed(false);setFeeAmount('');setMultiFundingOpen(false);setSharedMode('');setSharedSplit(false);setThirdPartyAmount('');setParts(freshParts());setSplitAmountText({});setDirty(false)};
  const chooseKind=(next:EventKind)=>{
    if(next===kind&&!sharedMode&&!multiFundingOpen)return;
    if(linkedLoanPayment&&next!==initial?.kind)return;
    if(reviewedFee&&initial?.kind!==next){setError('Αφαίρεσε ρητά την προμήθεια και αποθήκευσε πριν αλλάξεις τύπο κίνησης.');return}
    setFeeAmount('');setFeeCategory(defaultCategory(data.state.settings,'expense'));
    setEntryShortcut('');
    const defaults=defaultsFor(next);
    const nextTree=categoryTree(data.state.settings,next==='income'?'income':'expense');
    const nextCategory=nextTree.some(item=>item.name===defaults.category)?defaults.category:(nextTree[0]?.name||defaults.category);
    if(kind==='expense'&&next==='split'){
      const carried=parseMoneyInputAmount(amount);
      if(carried!==null&&carried>0){
        setParts(current=>{
          if(current[0]&&current[0].amount<=0){
            const rest=current.slice(1);
            return [{...current[0],category:category||nextCategory,subcategory:subcategory||undefined,label:note.trim()||current[0].label,amount:carried},...rest];
          }
          return current;
        });
        if(parts[0]&&parts[0].amount<=0)setSplitAmountText(current=>({...current,[parts[0].id]:amount}));
      }
    }
    setSharedMode('');setSharedSplit(false);setThirdPartyAmount('');
    setKind(next);setCounterpartyId('');setError('');setReconciliationConfirmed(false);setMultiFundingOpen(false);setAccountId(defaults.accountId);setCategory(nextCategory);setSubcategory('');mark();
    if(next==='transfer'){setFrom(transferDefaults.from);setTo(transferDefaults.to)}
    if(next==='saving_cash_offset'){setFrom(savingDefaults.from);setTo(savingDefaults.to)}
    if(next==='withdrawal'){setFrom(withdrawal.from);setTo(withdrawal.to)}
  };
  const chooseShortcut=(id:string)=>{
    const shortcut=ENTRY_SHORTCUTS.find(item=>item.id===id);
    if(!shortcut){setEntryShortcut('');return}
    if(shortcut.lendingAction){
      if(!onOpenLending)return;
      if(dirty){setPendingLendingShortcut(shortcut.lendingAction);setDiscardOpen(true)}
      else onOpenLending(shortcut.lendingAction);
      return;
    }
    if(kind!==shortcut.kind||sharedMode||multiFundingOpen)chooseKind(shortcut.kind);
    setEntryShortcut(shortcut.id);setError('');mark();
    if(shortcut.cashDirection){
      const pair=cashExchangeAccountChoices(data,shortcut.cashDirection);
      setFrom(pair.from);setTo(pair.to);
    }
  };
  const submit=async(keepOpen=false)=>{
    if(saving||submitInFlight.current||receiptUnverifiedRef.current)return;
    // Acquire before async validation/import and before React's busy repaint.
    submitInFlight.current=true;setSaving(true);
    // A corrected retry must not carry an error from the prior attempt into
    // the in-flight durable finance receipt.
    setError('');
    let financeDispatched=false;
    try{
      if(initial&&linkedFeeFor(data,initial.id)&&initial.kind!==kind)throw new Error('Αφαίρεσε ρητά την προμήθεια και αποθήκευσε πριν αλλάξεις τύπο κίνησης.');
      if(initial?.kind==='loan_payment'||kind==='loan_payment')throw new Error('Η πληρωμή δανείου απαιτεί τον ειδικό επεξεργαστή δανείου. Δεν έγινε καμία αλλαγή.');
      if(linkedLoanPayment&&(kind!==initial?.kind||Boolean(initial?.funding?.length)!==multiFundingOpen))throw new Error('Η συνδεδεμένη πληρωμή δανείου διατηρεί τον τύπο και τον τρόπο χρηματοδότησης.');
      if(linkedRecurringPayment&&(kind!=='expense'||multiFundingOpen))throw new Error('Η πληρωμή είναι συνδεδεμένη με πάγιο. Διατήρησε τον τύπο και τον έναν λογαριασμό της. Για νέα πληρωμή χρησιμοποίησε τα Πάγια.');
      const draftError=entryDraftError(kind,{amount,person,actualBalance,statementMovement,parts});
      if(draftError) throw new Error(draftError);
      if(kind==='reconciliation'){
        if(!reconciliation)throw new Error('Δεν ήταν δυνατός ο έλεγχος υπολοίπου στη συγκεκριμένη ημερομηνία.');
        const reviewError=manualReconciliationDraftError(reconciliation,reconciliationConfirmed);
        if(reviewError)throw new Error(reviewError);
      }
      const numeric=kind==='split'||kind==='reconciliation'?0:parseMoneyInputAmount(amount);
      if(numeric===null)throw new Error('Συμπλήρωσε έγκυρο ποσό σε ευρώ και λεπτά.');
      const actual=kind==='reconciliation'?parseMoneyInputAmount(actualBalance,true):undefined;
      if(actual===null)throw new Error('Συμπλήρωσε έγκυρο επαληθευμένο υπόλοιπο.');
      if(kind==='withdrawal'){
        const error=withdrawalDraftError(data,{fromAccountId:from,toAccountId:to,amount:numeric},initial);
        if(error)throw new Error(error);
      }else if(kind==='card_payment'){
        const error=singleAccountDraftError(data,from);
        if(error)throw new Error(error);
      }else if(['expense','income','refund','lending','repayment'].includes(kind)&&!(kind==='expense'&&multiFundingOpen)){
        const error=singleAccountDraftError(data,accountId);
        if(error)throw new Error(error);
      }
      if(sharedMode){
        if(kind!=='expense'||multiFundingOpen||!onCreateSharedPurchase||(initial&&!editingShared))throw new Error('Η σύνθετη εξυπηρέτηση χρειάζεται τη δική της ασφαλή αποθήκευση.');
        if(sharedThird===null)throw new Error('Συμπλήρωσε έγκυρο ποσό που πλήρωσες για άλλον.');
        const draft:SharedPurchaseDraft={mode:sharedMode,date,grossAmount:numeric,thirdPartyAmount:sharedThird,paymentAccountId:accountId,
          reimbursementAccountId:sharedMode==='immediate'?reimbursementAccount:undefined,person,category,subcategory,note,
          counterpartyId:sharedPersonal===0?undefined:counterpartyId||undefined,
          personalParts:sharedSplit?parts:undefined};
        if(sharedSplit&&(splitTotal===null||sharedPersonal===null||moneyToCents(splitTotal)!==moneyToCents(sharedPersonal)))throw new Error('Τα επιμέρους ποσά πρέπει να ισούνται με το προσωπικό έξοδο.');
        replaceSharedPurchase(data,draft,editingShared?.root.id,editingShared?.root.updatedAt);
        await onBeforeFinanceWrite?.();financeDispatched=true;
        await onCreateSharedPurchase(draft,editingShared?.root.id,editingShared?.root.updatedAt);
        reset();if(!keepOpen||initial||!allowSaveAndNew||prefill)onClose();return;
      }
      if(initial?.sharedPurchaseGroupId)throw new Error('Η σύνθετη κίνηση δεν επεξεργάζεται ως ανεξάρτητη συναλλαγή.');
      let event:FinanceEvent;
      if(kind==='expense'&&multiFundingOpen){
        const {createMultiSourcePurchaseEvent}=await import('../lib/multiFunding');
        const sources=fundingRows.map(row=>{
          const share=parseMoneyInputAmount(row.amountText);
          if(share===null||share<=0)throw new Error('Κάθε πηγή χρηματοδότησης χρειάζεται έγκυρο θετικό ποσό με έως δύο δεκαδικά ψηφία.');
          return {
            kind:row.sourceKey.startsWith('credit:')?'credit' as const:'account' as const,
            ...(row.sourceKey.startsWith('credit:')?{cardId:row.sourceKey.slice(7)}:{accountId:row.sourceKey.startsWith('account:')?row.sourceKey.slice(8):''}),
            amount:share,
          };
        });
        event=createMultiSourcePurchaseEvent(data,{date,amount:numeric,note:note||'Αγορά με πολλαπλές πηγές',
          category,subcategory:subcategory||undefined,sources});
      }else if(kind==='transfer'){
        const transferDraft={fromAccountId:from,toAccountId:to,amount:numeric};
        const transferError=cashDirection?cashExchangeDraftError(data,cashDirection,transferDraft):transferDraftError(data,transferDraft);
        if(transferError)throw new Error(transferError);
        event=createTransferEvent(data,{date,amount:numeric,note:note||labelForKind(kind),fromAccountId:from,toAccountId:to});
      }else if(kind==='split'){
        const splitError=splitDraftError(data,{accountId,parts});
        if(splitError)throw new Error(splitError);
        event=createExpenseSplitEvent(data,{date,note:note||labelForKind(kind),accountId,parts});
      }else{
        if(kind==='saving_cash_offset'){
          // Existing financial history can retain an unchanged legacy pair
          // during a note-only edit; never allow a new or changed invalid pair.
          const unchangedLegacyPair=initial?.kind==='saving_cash_offset'&&initial.fromAccountId===from&&initial.toAccountId===to;
          if(!unchangedLegacyPair){
            const savingError=savingContributionDraftError(data,{fromAccountId:from,toAccountId:to,amount:numeric});
            if(savingError)throw new Error(savingError);
          }
        }
        const writeoff=kind==='lending_writeoff';
        event=createEvent({kind,date,amount:kind==='reconciliation'?Math.abs((reconciliation?.differenceCents??0)/100):numeric,note:['expense','income','refund'].includes(kind)?note.trim():note||labelForKind(kind),category,accountId:writeoff?undefined:accountId,fromAccountId:writeoff?undefined:from,toAccountId:writeoff?undefined:to,person:person.trim(),actualBalance:actual,currentBalance:writeoff?undefined:reconciliationBase(accountId)});
      }
      if(counterpartyId){
        const expected=['expense','card_purchase','split','refund'].includes(kind)?'merchant':
          ['income','lending','repayment','lending_writeoff'].includes(kind)?'beneficiary':null;
        if(!expected||!(data.state.counterparties??[]).some(row=>row.id===counterpartyId&&row.kind===expected))
          throw new Error('Ο επιλεγμένος αντισυμβαλλόμενος δεν είναι πλέον διαθέσιμος.');
        event.counterpartyId=counterpartyId;
      }else delete event.counterpartyId;
      if(kind!=='split')event.subcategory=subcategory||undefined;
      if(initial){event.id=initial.id;event.createdAt=initial.createdAt;event.updatedAt=new Date().toISOString();preserveLoanPaymentLink(event,initial);assertLinkedLoanEdit(data,event,initial);preserveRecurringPaymentLink(event,initial);preserveCreditEventEditLink(event,initial);preserveEntryEditProvenance(event,initial);if(initial.repaymentForEventId){if(event.kind==='repayment'){delete event.fromAccountId;delete event.toAccountId}event=linkSharedAdvanceRepayment(data,event,initial.repaymentForEventId,initial.id)}}
      if(linkedRecurringPayment){
        if(initial?.recurringCycle&&!cycleDate)throw new Error('Η τεκμηριωμένη σύνδεση του κύκλου δεν μπορεί να αφαιρεθεί.');
        if(cycleDate){
          if(!cycleItem)throw new Error('Το συνδεδεμένο πάγιο δεν είναι διαθέσιμο.');
          const targetError=recurringTargetError(data,cycleItem,cycleDate,initial);if(targetError)throw new Error(targetError);
          if(cycleWarning&&cycleAcknowledgement!==cycleKey)throw new Error('Επιβεβαίωσε τη διόρθωση της πραγματικής πληρωμής.');
          event.recurringCycle={dueDate:cycleDate,settled:cycleSettled};
        }
      }
      if(kind==='lending_writeoff'){
        if(date>asOf)throw new Error('Η πραγματική διαγραφή δεν μπορεί να καταχωριστεί με μελλοντική ημερομηνία.');
        assertWriteoffEdit(data,event,initial?.updatedAt);
      }
      // Validation that occurs before finance dispatch stays an ordinary
      // actionable error. In particular, a stale cross-tab local receipt
      // must not set the 'write may already have committed' guard.
      const oldFee=reviewedFee;
      if(feeEligible&&(feeAmount.trim()||(oldFee&&initial?.kind===kind))){
        if(!onCreateLinkedTransfer)throw new Error('Δεν είναι διαθέσιμη η ασφαλής αποθήκευση συνδεδεμένης προμήθειας.');
        const feeValue=feeAmount.trim()?parseMoneyInputAmount(feeAmount,true):0;
        if(feeValue===null||feeValue<0)throw new Error('Η προμήθεια πρέπει να είναι μη αρνητικό ποσό σε λεπτά του ευρώ.');
        const {buildLinkedTransferFee}=await import('../lib/linkedFees');
        const fee=buildLinkedTransferFee(data,event,{amount:feeValue,category:feeCategory});
        await onBeforeFinanceWrite?.();
        financeDispatched=true;
        await onCreateLinkedTransfer(event,fee);
      }else{
        await onBeforeFinanceWrite?.();
        financeDispatched=true;
        await onCreate(event);
      }
      reset();if(!keepOpen||initial||!allowSaveAndNew||prefill)onClose();
    }catch(e){
      if(financeDispatched&&!financeWriteDefinitelyRejected(e)){
        // A lost write response may follow a durable event and history point.
        receiptUnverifiedRef.current=true;
        setReceiptUnverified(true);
      }else setError(userErrorMessage(e,'Δεν μπορέσαμε να καταχωρίσουμε την κίνηση. Έλεγξε τα στοιχεία και δοκίμασε ξανά.'));
    }
    finally{submitInFlight.current=false;setSaving(false)}
  };

  const fundingPreview=sumValidMoneyInputAmounts(fundingRows.map(row=>row.amountText));
  const feePreview=parseMoneyInputAmount(feeAmount,true);
  const accountOptions=(current:string,pool=accounts)=>{
    const poolIds=new Set(pool.map(account=>account.id));
    // AppSelectInput reads direct option children, not Fragment descendants.
    // Preserve a legacy selection and still expose all valid replacements.
    return [...(current&&!poolIds.has(current)?[<option key={current} value={current} disabled>{accountIds.has(current)?accountDisplayName(data,current):`Μη διαθέσιμος · ${accountDisplayName(data,current)}`}</option>]:[]),...pool.map(a=><option key={a.id} value={a.id}>{accountDisplayName(data,a.id)}</option>)];
  };

  return <><DialogShell open={open} busy={saving} className="generic-quick-modal" ariaLabelledBy="quick-add-title" ariaDescribedBy="quick-add-description" motionMode={motionMode} preferredFocus='[data-autofocus="true"]' focusActive={!discardOpen&&!externalConfirmationOpen} onRequestClose={requestClose}>
      <header><div><small>{initial?'ΕΠΕΞΕΡΓΑΣΙΑ':'ΓΡΗΓΟΡΗ ΚΙΝΗΣΗ'}</small><h2 id="quick-add-title">{initial?'Επεξεργασία κίνησης':'Τι θέλεις να καταγράψεις;'}</h2><p id="quick-add-description">Διάλεξε την ενέργεια που έκανες. Τις πληρωμές παγίων τις καταχωρίζεις στα «Πάγια», τις δόσεις στα «Δάνεια» και την πιστωτική στην οθόνη της. Εδώ καταγράφεις τις υπόλοιπες πραγματικές κινήσεις.</p></div><IconButton type="button" aria-label="Κλείσιμο καταχώρισης" disabled={saving} onClick={requestClose}><X/></IconButton></header>
      {linkedRecurringPayment?<p className="logic-note compact" role="note" data-linked-recurring-payment>Επεξεργάζεσαι πραγματική πληρωμή παγίου. Η σύνδεσή της με το πάγιο διατηρείται. Νέα πληρωμή παγίου γίνεται μόνο από τη σελίδα «Πάγια».</p>:null}
      {!editingShared&&!linkedRecurringPayment&&!linkedLoanPayment&&genericKinds.some(item=>item.kind===kind)?<div className="kind-grid generic-kind-grid" inert={saving} role="group" aria-label="Τι θέλεις να καταγράψεις">{genericKinds.map(k=><button type="button" key={k.kind} className={kind===k.kind?'active':''} aria-pressed={kind===k.kind} onClick={()=>chooseKind(k.kind)}><span style={intentStyle(k.kind)}>{k.icon}</span><b>{k.label}</b><small>{k.description}</small></button>)}</div>:null}
      <div className="entry-body" inert={saving}>
        {kind==='expense'?<div className="frequent-strip"><span>Συχνά</span>{frequent.slice(0,6).map(f=><button type="button" key={f.label} onClick={()=>{const preset=structuredPresetFromFrequent(f);setAmount(formatEditableMoney(preset.amount));setCategory(preset.category||category);setSubcategory(preset.subcategory||'');if(preset.accountId&&quickAccounts.some(account=>account.id===preset.accountId))setAccountId(preset.accountId);mark()}}><FinanceIcon settings={data.state.settings} kind="expense" note={f.label} category={f.category} size={14}/><span>{f.label}</span><small>{money.format(f.lastAmount)}</small></button>)}</div>:null}
        <div className="form-grid" data-reconciliation-form={kind==='reconciliation'||undefined}>
          {kind!=='reconciliation'&&kind!=='split'?<label className="quick-field" data-filled={filled(amount)}><span>{sharedMode?'Συνολική πληρωμή':'Ποσό'}</span><MoneyInput data-autofocus="true" value={amount} invalid={Boolean(visibleError)&&(parseMoneyInputAmount(amount)??0)<=0} onValueChange={value=>{setAmount(value);mark()}}/></label>:null}
          <label className={kind==='reconciliation'?'reconciliation-field':'quick-field'} data-filled="true"><span>Ημερομηνία</span><AppDateInput value={date} onChange={e=>{setDate(e.target.value);setReconciliationConfirmed(false);mark()}}/></label>
          {linkedRecurringPayment?<><label className="quick-field" data-filled={filled(cycleDate)}><span>Κύκλος υποχρέωσης</span><AppDateInput aria-label="Κύκλος υποχρέωσης" value={cycleDate} onChange={e=>{setCycleDate(e.target.value);mark()}}/></label>{!cycleDate?<small className="wide">Η παλιά πληρωμή δεν έχει ρητό κύκλο. Συμπλήρωσε ημερομηνία μόνο αν γνωρίζεις ποια υποχρέωση εξοφλεί.</small>:<label className="quick-field" data-filled="true"><span>Κατάσταση κύκλου</span><AppSelectInput aria-label="Κατάσταση κύκλου" value={cycleSettled?'settled':'partial'} onChange={e=>{setCycleSettled(e.target.value==='settled');mark()}}><option value="settled">Εξοφλήθηκε</option><option value="partial">Μερική πληρωμή</option></AppSelectInput></label>}{cycleWarning?<label className="wide"><input type="checkbox" checked={cycleAcknowledgement===cycleKey} onChange={e=>setCycleAcknowledgement(e.target.checked?cycleKey:'')}/> Επιβεβαιώνω τη διόρθωση: υπάρχει ήδη παρόμοια πληρωμή ή εξόφληση του κύκλου.</label>:null}</>:null}
          {!transferLike && kind!=='card_purchase' && kind!=='lending_writeoff' && !(kind==='expense'&&multiFundingOpen)?<label className={kind==='reconciliation'?'reconciliation-field':'quick-field'} data-filled="true"><span>Λογαριασμός</span><AppSelectInput value={accountId} onChange={e=>{setAccountId(e.target.value);setReconciliationConfirmed(false);mark()}}>{accountOptions(accountId,kind==='reconciliation'?accounts:quickAccounts)}</AppSelectInput></label>:null}
          {transferLike?<><label className="quick-field" data-filled="true"><span>Από</span><AppSelectInput value={from} onChange={e=>{setFrom(e.target.value);mark()}}>{accountOptions(from,kind==='withdrawal'?withdrawal.sources:kind==='saving_cash_offset'?savingSources:cashExchange?.sources??accounts)}</AppSelectInput></label>{kind!=='card_payment'?<label className="quick-field" data-filled="true"><span>Προς</span><AppSelectInput value={to} onChange={e=>{setTo(e.target.value);mark()}}>{accountOptions(to,kind==='withdrawal'?withdrawal.targets:kind==='saving_cash_offset'?savingTargets:cashExchange?.targets??accounts)}</AppSelectInput></label>:null}</>:null}
          {!['transfer','withdrawal','saving_cash_offset','card_payment','lending_writeoff','reconciliation','split'].includes(kind)&&!(sharedMode&&sharedSplit)?<label className="quick-field" data-filled="true"><span>Κατηγορία / υποκατηγορία</span><CategorySelectInput settings={data.state.settings} kind={categoryKind} category={category} subcategory={subcategory} aria-label="Κατηγορία ή υποκατηγορία κίνησης" onChange={selection=>{setCategory(selection.category);setSubcategory(selection.subcategory);mark()}}/></label>:null}
          {feeEligible?<><label className="quick-field" data-filled={filled(feeAmount)}><span>Προμήθεια μεταφοράς (€) · προαιρετική</span><MoneyInput value={feeAmount} invalid={Boolean(feeAmount.trim())&&(feePreview===null||feePreview<0)} onValueChange={value=>{setFeeAmount(value);mark()}}/></label>{feePreview!==null&&feePreview>0?<label className="quick-field" data-filled="true"><span>Κατηγορία προμήθειας</span><AppSelectInput value={feeCategory} onChange={e=>{setFeeCategory(e.target.value);mark()}}>{[...new Set([...(reviewedFee?.category&&feeCategory===reviewedFee.category?[reviewedFee.category]:[]),...data.state.settings.expenseCategories])].map(name=><option value={name} key={name}>{name}</option>)}</AppSelectInput></label>:null}<div className="logic-note compact wide" role="note">Η κύρια μεταφορά δεν είναι έξοδο. Μόνο η πραγματική προμήθεια καταχωρίζεται ως ξεχωριστή δαπάνη, συνδεδεμένη με τη μεταφορά και στην ίδια αποθήκευση.</div></>:null}
          {kind==='expense'&&onCreateSharedPurchase&&(!initial||editingShared)&&!linkedRecurringPayment?<>
            <label className="quick-field wide" data-filled="true"><span>Πλήρωσα για άλλον</span><AppSelectInput aria-label="Πλήρωσα για άλλον" value={sharedMode} disabled={Boolean(editingShared)||multiFundingOpen} onChange={event=>{const mode=event.target.value as typeof sharedMode;setSharedMode(mode);if(mode){setEntryShortcut('');setMultiFundingOpen(false)}else setSharedSplit(false);mark()}}>
              <option value="">Μόνο δικό μου έξοδο</option><option value="immediate" data-trigger-label="Άμεση εξυπηρέτηση">Άμεση εξυπηρέτηση — τα χρήματα επιστράφηκαν</option><option value="advance" data-trigger-label="Προκαταβολή">Προκαταβολή — περιμένω επιστροφή</option>
            </AppSelectInput></label>
            {sharedMode?<><label className="quick-field" data-filled={filled(thirdPartyAmount)}><span>Ποσό για άλλον</span><MoneyInput aria-label="Ποσό για άλλον" value={thirdPartyAmount} invalid={Boolean(visibleError)&&((sharedThird??0)<=0||(sharedGross!==null&&sharedThird!==null&&sharedThird>sharedGross))} onValueChange={value=>{setThirdPartyAmount(value);mark()}}/></label>
              {sharedMode==='immediate'?<label className="quick-field" data-filled="true"><span>Λογαριασμός άμεσης επιστροφής</span><AppSelectInput aria-label="Λογαριασμός άμεσης επιστροφής" value={reimbursementAccount} onChange={event=>{setReimbursementAccount(event.target.value);mark()}}>{accountOptions(reimbursementAccount)}</AppSelectInput></label>:null}
              <label className="quick-field wide" data-filled={filled(person)}><span>Πρόσωπο {sharedMode==='immediate'?<em>προαιρετικό</em>:null}</span><AppTextInput value={person} onChange={event=>{setPerson(event.target.value);mark()}}/></label>
              <div className="logic-note compact wide" role="status" aria-live="polite">Δικό σου έξοδο: {sharedPersonal===null?'—':money.format(sharedPersonal)}. {sharedMode==='immediate'?'Η άμεση επιστροφή δεν είναι έσοδο και δεν δημιουργεί οφειλή.':'Το ποσό για άλλον καταχωρίζεται ως απαίτηση, όχι έξοδο.'}</div>
              <label className="quick-field wide" data-filled="true"><span>Κατανομή προσωπικού εξόδου</span><AppSelectInput aria-label="Κατανομή προσωπικού εξόδου" value={sharedSplit?'split':'single'} onChange={event=>{setSharedSplit(event.target.value==='split');mark()}}><option value="single">Μία κατηγορία</option><option value="split">Πολλές κατηγορίες</option></AppSelectInput></label>
            </>:null}
          </>:null}
          {kind==='expense'&&!sharedMode?<div className="multi-funding-editor wide" data-multi-funding>
            <label className="app-checkbox-choice multi-funding-choice"><input type="checkbox" disabled={linkedRecurringPayment||linkedLoanPayment} checked={multiFundingOpen} onChange={e=>{setMultiFundingOpen(e.target.checked);if(e.target.checked&&fundingRows.length<2)setFundingRows(freshFundingRows());mark()}}/><span>Πληρωμή από περισσότερες πηγές</span></label>
            {multiFundingOpen?<><div className="split-head"><b>Πηγές χρηματοδότησης</b><span aria-live="polite">Άθροισμα: {fundingPreview===null?'—':money.format(fundingPreview)}</span></div>
            {fundingRows.map((row,index)=><div className="multi-funding-row" role="group" aria-label={`Πηγή πληρωμής ${index+1}`} key={row.id}>
              <AppSelectInput aria-label={`Λογαριασμός ή πιστωτική πηγής ${index+1}`} value={row.sourceKey} onChange={e=>{setFundingRows(rows=>rows.map(item=>item.id===row.id?{...item,sourceKey:e.target.value}:item));mark()}}>
                <option value="">Διάλεξε πηγή</option>
                {accounts.map(account=><option key={account.id} value={'account:'+account.id}>{accountDisplayName(data,account.id)}</option>)}
                {fundingCreditCards.map(card=><option key={card.id} value={'credit:'+card.id}>{card.nickname||'Πιστωτική κάρτα'}</option>)}
              </AppSelectInput>
              <MoneyInput aria-label={`Ποσό πηγής ${index+1}`} value={row.amountText} onValueChange={value=>{setFundingRows(rows=>rows.map(item=>item.id===row.id?{...item,amountText:value}:item));mark()}}/>
              <button type="button" aria-label={`Αφαίρεση πηγής ${index+1}`} disabled={fundingRows.length<=2} onClick={()=>{if(fundingRows.length<=2)return;setFundingRows(rows=>rows.length<=2?rows:rows.filter(item=>item.id!==row.id));mark()}}><X size={16}/></button>
            </div>)}
            <Button type="button" variant="ghost" disabled={fundingRows.length>=12} onClick={()=>{if(fundingRows.length>=12)return;const id=nextDraftRowId('funding',fundingRows);setFundingRows(rows=>rows.length>=12?rows:[...rows,{id,sourceKey:'',amountText:''}]);mark()}}>+ Προσθήκη πηγής</Button>
            <p className="logic-note compact">Το συνολικό ποσό καταγράφεται μία φορά ως αγορά. Από την πιστωτική υπολογίζεται μόνο το ποσό της δικής της πηγής, όχι ολόκληρη η αγορά.</p></>:null}
          </div>:null}
          {lendingLike?<label className="quick-field" data-filled={filled(person)}><span>Πρόσωπο</span><AppTextInput value={person} invalid={Boolean(visibleError)&&!person.trim()} onChange={e=>{setPerson(e.target.value);mark()}} placeholder="π.χ. Χρήστος"/></label>:null}
          {kind==='reconciliation'?<><label className="reconciliation-field"><span>Επαληθευμένο υπόλοιπο στη συγκεκριμένη ημερομηνία (€)</span><MoneyInput data-autofocus="true" value={actualBalance} invalid={Boolean(visibleError)&&parseMoneyInputAmount(actualBalance,true)===null} onValueChange={value=>{setActualBalance(value);setReconciliationConfirmed(false);mark()}}/></label><label className="reconciliation-field"><span>Ποσό κίνησης στην κατάσταση (€) · προαιρετικό, για έλεγχο</span><MoneyInput value={statementMovement} invalid={Boolean(visibleError&&statementMovement.trim()&&parseMoneyInputAmount(statementMovement,true)===null)} onValueChange={value=>{setStatementMovement(value);setReconciliationConfirmed(false);mark()}}/></label><div className="reconcile-preview" data-reconciliation-summary role="status" aria-live="polite"><span>Υπολογισμένο υπόλοιπο στις {date}</span><b>{reconciliation?money.format(reconciliation.expectedBalance):'—'}</b><span>Διαφορά που θα διορθωθεί (όχι δαπάνη)</span><strong>{reconciliation?.differenceCents!==null&&reconciliation?.differenceCents!==undefined?money.format(reconciliation.differenceCents/100):'—'}</strong></div><div className="reconcile-preview" data-reconciliation-candidates aria-label="Κινήσεις προς σύγκριση"><b>Καταγεγραμμένες κινήσεις των προηγούμενων 7 ημερών</b><small>Οι κινήσεις είναι υποψήφιες για δικό σου έλεγχο, όχι αυτόματες αντιστοιχίσεις τραπεζικής κατάστασης.</small>{reconciliation?.candidates.length?<ul>{reconciliation.candidates.map(item=><li key={item.origin+'-'+item.id}>{item.date} · {item.note} · {money.format(item.amount)}{item.sameAmount?' · ίδιο ποσό':''}</li>)}</ul>:<small>Δεν βρέθηκαν καταγεγραμμένες κινήσεις στο διάστημα.</small>}{statementMovement.trim()&&reconciliation?.matchingCandidates===0?<small role="status">Δεν υπάρχει κίνηση ίδιου ποσού στο εξεταζόμενο διάστημα. Έλεγξε την κατάσταση χειροκίνητα πριν διορθώσεις.</small>:null}{reconciliation?.duplicateOnDate?<FormError id="quick-reconciliation-duplicate">Υπάρχει ήδη διόρθωση στον ίδιο λογαριασμό και ημερομηνία.</FormError>:null}</div><label className="reconciliation-confirmation"><input type="checkbox" checked={reconciliationConfirmed} onChange={e=>{setReconciliationConfirmed(e.target.checked);if(e.target.checked&&reconciliation&&!manualReconciliationDraftError(reconciliation,true)&&error===manualReconciliationDraftError(reconciliation,false))setError('');mark()}}/> <span>Επιβεβαιώνω ότι έλεγξα την πραγματική κατάσταση λογαριασμού και τις υπάρχουσες κινήσεις. Η διαφορά καταχωρίζεται ως μη δαπανηρή διόρθωση.</span></label></>:null}
          {data.state.counterparties?.length&&(!sharedMode||sharedPersonal!==0)?<Suspense fallback={null}><CounterpartyQuickSelector data={data} kind={kind} note={note} value={counterpartyId} onChange={value=>{setCounterpartyId(value);mark()}}/></Suspense>:null}
          {!initial&&!prefill?<><label className="quick-field wide" data-filled="true"><span>Ειδική περίπτωση <em>προαιρετικό</em></span><AppSelectInput aria-label="Ειδική περίπτωση συναλλαγής" value={entryShortcut} wrapSelectedLabel onChange={event=>chooseShortcut(event.target.value)}><option value="">Κανονική καταχώριση</option>{ENTRY_SHORTCUTS.filter(item=>!item.lendingAction||onOpenLending).map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</AppSelectInput></label>{selectedShortcut?<div className="logic-note compact wide" data-entry-shortcut-effect role="note">{selectedShortcut.effect}</div>:null}</>:null}
          <label className="quick-field wide" data-filled={filled(note)}><span>Σχόλιο <em>προαιρετικό</em></span><AppTextInput value={note} onChange={e=>{setNote(e.target.value);mark()}} placeholder="Σύντομη περιγραφή μόνο αν χρειάζεται"/></label>
        </div>
        {kind==='split'||(sharedMode&&sharedSplit)?<div className="split-box"><div className="split-head"><b>{sharedMode?'Επιμέρους προσωπικά έξοδα':'Επιμέρους ποσά'}</b><span aria-live="polite">Σύνολο: {splitTotal===null?'—':money.format(splitTotal)}</span></div>{parts.map((p,i)=>{const rawSplitAmount=splitAmountText[p.id];return <div className="split-line split-line-taxonomy" key={p.id} role="group" aria-label={`Μέρος ${i+1}`}><AppTextInput aria-label={`Περιγραφή μέρους ${i+1}`} placeholder="Περιγραφή" value={p.label} onChange={e=>{setParts(ps=>ps.map(x=>x.id===p.id?{...x,label:e.target.value}:x));mark()}}/><CategorySelectInput settings={data.state.settings} kind="expense" category={p.category} subcategory={p.subcategory} aria-label={`Κατηγορία ή υποκατηγορία μέρους ${i+1}`} onChange={selection=>{setParts(ps=>ps.map(x=>x.id===p.id?{...x,category:selection.category,subcategory:selection.subcategory||undefined}:x));mark()}}/><MoneyInput data-autofocus={i===0?true:undefined} aria-label={`Ποσό μέρους ${i+1}`} placeholder="0,00" value={rawSplitAmount??(p.amount?p.amount.toFixed(2).replace('.',','):'')} invalid={Boolean(visibleError||rawSplitAmount)&&(parseMoneyInputAmount(rawSplitAmount??String(p.amount))??0)<=0} onValueChange={text=>{const parsed=parseMoneyInputAmount(text);setSplitAmountText(current=>({...current,[p.id]:text}));setParts(ps=>ps.map(x=>x.id===p.id?{...x,amount:parsed??0}:x));setError('');mark()}}/><button type="button" aria-label={`Αφαίρεση μέρους ${i+1}`} disabled={parts.length<=2} onClick={()=>{if(parts.length<=2)return;setParts(ps=>ps.length<=2?ps:ps.filter(item=>item.id!==p.id));mark()}}><X size={15}/></button></div>})}<Button type="button" variant="ghost" onClick={()=>{const id=nextDraftRowId('part',parts);setParts(ps=>[...ps,{id,label:'',category:defaultCategory(data.state.settings,'expense'),amount:0}]);mark()}}>+ Προσθήκη μέρους</Button></div>:null}
        {visibleError?<FormError id="quick-add-error">{visibleError}</FormError>:null}
      </div>
      {/* The receipt launch is portalled into this footer: lock it too while the
          finance revision receipt is pending, not only the main form fields. */}
      <footer inert={saving}><Button type="button" variant="secondary" disabled={saving} onClick={requestClose}>Ακύρωση</Button>{!initial&&!prefill&&allowSaveAndNew?<Button type="button" variant="secondary" disabled={saving||receiptUnverified} onClick={()=>void submit(true)}>Αποθήκευση &amp; Νέα</Button>:null}<Button type="button" variant="primary" disabled={saving||receiptUnverified} onClick={()=>void submit(false)}><Check size={17}/> {saving?'Αποθήκευση…':initial?'Εφαρμογή αλλαγών':'Καταχώριση'}</Button></footer>
  </DialogShell>
  <ConfirmDialog open={discardOpen} title="Απόρριψη μη αποθηκευμένων αλλαγών;" description={pendingLendingShortcut?'Για να ανοίξει η ειδική καταχώριση δανεικών, η τρέχουσα μη αποθηκευμένη φόρμα θα απορριφθεί. Δεν καταχωρίζεται καμία κίνηση.':'Έχεις αλλαγές που δεν έχουν αποθηκευτεί. Αν κλείσεις τώρα την καταχώριση, αυτές οι αλλαγές θα χαθούν.'} confirmLabel="Απόρριψη" tone="destructive" motionMode={motionMode} onConfirm={confirmDiscard} onCancel={()=>{setDiscardOpen(false);setPendingLendingShortcut(null)}}/>
  </>;
}
