import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Landmark, Pencil, Plus, Trash2, WalletCards, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useAccountMetadata } from '../hooks/useAccountMetadata';
import { useFinancialProviders } from '../hooks/useFinancialProviders';
import { useModalFocus } from '../hooks/useModalFocus';
import { accountMetadataReviewMessage, accountMetadataWriteNeedsReview, getAccountMetadataSnapshot, saveAccountMetadata, UnverifiedAccountMetadataWrite } from '../lib/accountMetadataClient';
import {
  BANK_ACCOUNT_CATEGORIES,
  CASH_ACCOUNT_TYPES,
  bankAccountCategoryLabel,
  cashAccountTypeLabel,
  financialProviderById,
  financialProviderId,
  financialProviderLabel,
  type FinancialProvider,
  type BankAccountCategory,
  type CashAccountType,
} from '../lib/financialProviders';
import { formatIban, isValidIban, normalizeIban } from '../lib/iban';
import { userErrorMessage } from '../lib/userMessage';
import { rovingRadioTypeaheadDestination, rovingTabDestination } from '../lib/rovingTabDestination';
import type { Account, FinanceData, FinanceSettings } from '../types';
import { AppSelectInput } from './AppSelectInput';
import { AppTextInput } from './AppTextInput';
import { BankBrandMark } from './BankBrandMark';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { ConfirmDialog } from './ConfirmDialog';
import { OperationFeedback, type OperationFeedbackTone } from './OperationFeedback';
import './AccountManagementSettings.css';
import './AccountManagementProvider.css';

type AccountMode='bank'|'cash';
type ProviderAccount=Account;
type EditorDraft={
  id:string;
  source:'new'|'seed'|'custom';
  mode:AccountMode;
  originalKind:string;
  name:string;
  providerId:string;
  bankAccountCategory:BankAccountCategory;
  iban:string;
  initialIban:string|null;
  ibanRevision:number|null;
  cashType:CashAccountType;
  defaultExpense:boolean;
  defaultIncome:boolean;
  defaultLoan:boolean;
};

const VISIBLE_CASH_ACCOUNT_TYPES=CASH_ACCOUNT_TYPES.filter(type=>type.id!=='other');

function managedAccounts(data:FinanceData,settings:FinanceSettings):ProviderAccount[]{
  const overrides=settings.accountOverrides??{};
  const seeded=(data.seed.accounts??[]).map(account=>({...account,...(overrides[account.id]??{}),id:account.id}) as ProviderAccount);
  const seededIds=new Set(seeded.map(account=>account.id));
  const custom=(settings.customAccounts??[]).filter(account=>!seededIds.has(account.id)) as ProviderAccount[];
  return [...seeded,...custom].filter(account=>account.kind!=='credit');
}

function displayName(settings:FinanceSettings,account:Account){return settings.accountNames[account.id]?.trim()||account.name}
function accountProviderId(account:ProviderAccount){return account.providerId?.trim()||financialProviderId(account.provider,account.id,account.name)}
function accountProviderLabel(account:ProviderAccount,providers:FinancialProvider[]){
  const id=accountProviderId(account);
  return id?(providers.find(provider=>provider.id===id)?.displayName??financialProviderLabel(id)):account.provider?.trim()||'Τραπεζικός λογαριασμός';
}
function inferBankCategory(account:ProviderAccount):BankAccountCategory{
  if(account.bankAccountCategory)return account.bankAccountCategory;
  if(account.kind==='savings')return 'savings';
  if(/payroll|salary|μισθ/i.test(`${account.id} ${account.name}`))return 'payroll';
  return 'current';
}
function inferCashType(account:ProviderAccount):CashAccountType{
  if(account.cashType==='reserve'||account.cashRole==='reserve')return 'reserve';
  return 'cash';
}
function accountDefaultRoles(settings:FinanceSettings,id:string){
  return [
    settings.defaultExpenseAccount===id?'Έξοδα':null,
    settings.defaultIncomeAccount===id?'Έσοδα':null,
    settings.defaultLoanAccount===id?'Δόσεις':null,
  ].filter((role):role is string=>Boolean(role));
}
function maskedIban(value?:string|null){
  const normalized=(value??'').replace(/\s+/g,'').toUpperCase();
  if(!normalized)return '';
  if(normalized.length<=8)return formatIban(normalized);
  return `${normalized.slice(0,4)} •••• ${normalized.slice(-4)}`;
}
function newAccountId(mode:AccountMode,providerId:string){
  const prefix=mode==='bank'?(providerId||'bank'):'cash';
  return `account-${prefix}-${globalThis.crypto.randomUUID()}`;
}
function accountReferenceReasons(data:FinanceData,id:string):string[]{
  const reasons:string[]=[];
  const legacy=[...(data.seed.transactions??[]),...(data.state.customTransactions??[]),...Object.values(data.state.overrides??{})];
  if(legacy.some(item=>item.accountId===id||item.fromAccountId===id||item.toAccountId===id))reasons.push('ιστορικές συναλλαγές');
  if((data.state.events??[]).some(item=>item.accountId===id||item.fromAccountId===id||item.toAccountId===id||item.legs.some(leg=>leg.accountId===id)))reasons.push('οικονομικές κινήσεις');
  if((data.state.scheduled??[]).some(item=>item.accountId===id||item.fromAccountId===id||item.toAccountId===id))reasons.push('προγραμματισμένες κινήσεις');
  const recurring=[...(data.seed.recurring??[]),...(data.state.recurringCustom??[]),...Object.values(data.state.recurringOverrides??{})];
  if(recurring.some(item=>item.accountId===id))reasons.push('πάγια');
  const loans=[...(data.seed.loans??[]),...(data.state.customLoans??[]),...Object.values(data.state.loanOverrides??{})];
  if(loans.some(item=>item.defaultAccountId===id))reasons.push('δόσεις / δάνεια');
  if((data.state.transactionRules??[]).some(item=>item.match.accountId===id))reasons.push('κανόνες συναλλαγών');
  return reasons;
}
function accountReferenced(data:FinanceData,id:string){return accountReferenceReasons(data,id).length>0}

function AccountIcon({account,providers}:{account:ProviderAccount;providers:FinancialProvider[]}){
  if(account.kind==='cash')return <span className="account-management-icon is-cash"><WalletCards/></span>;
  const providerId=accountProviderId(account);
  return <span className="account-management-brand-icon"><BankBrandMark id={providerId||account.id} name={accountProviderLabel(account,providers)}/></span>;
}

export function AccountManagementSettings({data,settings,onChange,onChangeDurably,focusAccountId,focusKey}:{data:FinanceData;settings:FinanceSettings;onChange:(next:FinanceSettings)=>void;onChangeDurably:(next:FinanceSettings)=>Promise<void>;focusAccountId?:string|null;focusKey?:number}){
  const metadata=useAccountMetadata();
  const providerCatalog=useFinancialProviders();
  const providers=providerCatalog.providers;
  const reduce=Boolean(useReducedMotion());
  const accounts=useMemo(()=>managedAccounts(data,settings),[data,settings]);
  const defaultAccounts=useMemo(()=>accounts.filter(account=>account.showInQuickChoices!==false),[accounts]);
  const[editor,setEditor]=useState<EditorDraft|null>(null);
  const[editorError,setEditorError]=useState('');
  const[message,setMessage]=useState('');
  const[messageTone,setMessageTone]=useState<OperationFeedbackTone>('success');
  const notify=(text:string,tone:OperationFeedbackTone='success')=>{setMessageTone(tone);setMessage(text)};
  const[busy,setBusy]=useState(false);
  const mutationInFlight=useRef(false);
  const[pendingDelete,setPendingDelete]=useState<ProviderAccount|null>(null);
  const modalRef=useModalFocus<HTMLElement>(Boolean(editor),'[data-autofocus="true"]',()=>{if(!busy)setEditor(null)});
  const focusedAccountKey=useRef(0);
  const accountTargetPresent=Boolean(focusAccountId&&accounts.some(account=>account.id===focusAccountId));
  useEffect(()=>{
    if(!focusAccountId||!focusKey||focusedAccountKey.current===focusKey||!accountTargetPresent)return;
    let secondFrame=0;
    const frame=requestAnimationFrame(()=>{
      // The app shell focuses the route heading on navigation. Focus the
      // requested account on the following frame, after that generic effect.
      secondFrame=requestAnimationFrame(()=>{
        const row=[...document.querySelectorAll<HTMLElement>('.account-management-row[data-account-id]')].find(node=>node.dataset.accountId===focusAccountId&&node.getClientRects().length>0);
        if(!row)return;
        focusedAccountKey.current=focusKey;
        row.scrollIntoView({block:'center',behavior:'auto'});
        row.focus({preventScroll:true});
      });
    });
    return()=>{cancelAnimationFrame(frame);cancelAnimationFrame(secondFrame)};
  },[focusAccountId,focusKey,accountTargetPresent]);

  const patch=(next:Partial<FinanceSettings>)=>onChange({...settings,...next});
  const closeEditor=()=>{if(busy)return;setEditor(null);setEditorError('')};
  const providerTabStop=providers.find(item=>item.id===editor?.providerId)?.id??providers[0]?.id;
  const onProviderKeyDown=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
    if(!editor||busy||!providers.length)return;
    const key=event.key==='ArrowDown'?'ArrowRight':event.key==='ArrowUp'?'ArrowLeft':event.key;
    const next=rovingTabDestination(key,index,providers.length)??(event.altKey||event.ctrlKey||event.metaKey?null:rovingRadioTypeaheadDestination(event.key,index,providers.map(provider=>provider.displayName)));
    if(next===null)return;
    event.preventDefault();
    const target=providers[next];
    if(!target)return;
    setEditor({...editor,providerId:target.id});
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };
  const setMode=(mode:AccountMode)=>{
    if(!editor)return;
    setEditor({
      ...editor,
      mode,
      providerId:mode==='bank'?editor.providerId:'',
      bankAccountCategory:mode==='bank'?editor.bankAccountCategory:'current',
      cashType:mode==='cash'?(editor.cashType==='reserve'?'reserve':'cash'):'cash',
    });
  };
  const openNew=()=>{
    notify('');setEditorError('');
    setEditor({id:'',source:'new',mode:'bank',originalKind:'bank',name:'',providerId:'',bankAccountCategory:'current',iban:'',initialIban:null,ibanRevision:0,cashType:'cash',defaultExpense:false,defaultIncome:false,defaultLoan:false});
  };
  const openEdit=(account:ProviderAccount)=>{
    notify('');setEditorError('');
    const custom=Boolean((settings.customAccounts??[]).some(item=>item.id===account.id));
    const catalog=getAccountMetadataSnapshot();
    // An empty field is not evidence that an unverified IBAN is absent.
    // Bind edits to the verified catalog revision at the time the editor opens.
    const verified=catalog.loaded&&!catalog.loading&&!catalog.error;
    const record=verified?catalog.records[account.id]:undefined;
    setEditor({
      id:account.id,
      source:custom?'custom':'seed',
      mode:account.kind==='cash'?'cash':'bank',
      originalKind:account.kind,
      name:displayName(settings,account),
      providerId:account.kind==='cash'?'':accountProviderId(account),
      bankAccountCategory:inferBankCategory(account),
      iban:formatIban(record?.iban??''),
      initialIban:normalizeIban(record?.iban),
      ibanRevision:verified?(record?.revision??0):null,
      cashType:inferCashType(account),
      defaultExpense:settings.defaultExpenseAccount===account.id,
      defaultIncome:settings.defaultIncomeAccount===account.id,
      defaultLoan:settings.defaultLoanAccount===account.id,
    });
  };

  const save=async()=>{
    if(!editor||busy||mutationInFlight.current)return;
    const name=editor.name.trim();
    if(!name){setEditorError('Συμπλήρωσε όνομα λογαριασμού.');return}
    if(editor.mode==='bank'&&!editor.providerId){setEditorError('Επίλεξε τράπεζα ή πάροχο.');return}
    if(editor.mode==='bank'&&!editor.bankAccountCategory){setEditorError('Επίλεξε κατηγορία λογαριασμού.');return}
    if(editor.mode==='bank'&&editor.iban.trim()&&!isValidIban(editor.iban)){setEditorError('Έλεγξε το IBAN.');return}
    if(editor.source!=='new'&&accountMetadataWriteNeedsReview(editor.id)){setEditorError(accountMetadataReviewMessage);return}
    mutationInFlight.current=true;setBusy(true);setEditorError('');
    try{
      const isCustom=editor.source==='new'||editor.source==='custom';
      const id=editor.source==='new'?newAccountId(editor.mode,editor.providerId):editor.id;
      const provider=editor.mode==='bank'?(providers.find(item=>item.id===editor.providerId)??financialProviderById(editor.providerId)):undefined;
      const effectiveKind=editor.mode==='cash'?'cash':editor.bankAccountCategory==='savings'||editor.bankAccountCategory==='term'?'savings':'bank';
      const reserveCash=editor.mode==='cash'&&editor.cashType==='reserve';
      const termDeposit=editor.mode==='bank'&&editor.bankAccountCategory==='term';
      const selectable=!reserveCash&&!termDeposit;
      const nextAccount:ProviderAccount={
        id,
        name,
        kind:effectiveKind,
        providerId:editor.mode==='bank'?editor.providerId:undefined,
        provider:editor.mode==='bank'?(provider?.displayName||undefined):undefined,
        bankAccountCategory:editor.mode==='bank'?editor.bankAccountCategory:undefined,
        cashRole:editor.mode==='cash'?(editor.cashType==='reserve'?'reserve':'daily'):undefined,
        cashType:editor.mode==='cash'?editor.cashType:undefined,
        showInQuickChoices:selectable,
        excludeFromAvailable:reserveCash||termDeposit,
        custom:isCustom||undefined,
      };
      const names={...settings.accountNames,[id]:name};
      if(id!==editor.id&&editor.id)delete names[editor.id];
      const excluded=new Set(settings.excludedFromAvailable??[]);
      if(nextAccount.excludeFromAvailable)excluded.add(id);else excluded.delete(id);
      let next:FinanceSettings;
      if(isCustom){
        const custom=settings.customAccounts??[];
        const exists=custom.some(item=>item.id===editor.id);
        next={...settings,accountNames:names,excludedFromAvailable:[...excluded],customAccounts:exists?custom.map(item=>item.id===editor.id?nextAccount:item):[...custom,nextAccount]};
      }else{
        next={...settings,accountNames:names,excludedFromAvailable:[...excluded],accountOverrides:{...(settings.accountOverrides??{}),[id]:nextAccount}};
      }

      if(editor.source!=='new'){
        const fallback=accounts.find(account=>account.id!==editor.id&&account.showInQuickChoices!==false)?.id||'';
        const resolveDefault=(checked:boolean,current:string)=>{
          if(!selectable)return current===editor.id?fallback:current;
          if(checked)return id;
          return current===editor.id?fallback:current;
        };
        next={
          ...next,
          defaultExpenseAccount:resolveDefault(editor.defaultExpense,settings.defaultExpenseAccount),
          defaultIncomeAccount:resolveDefault(editor.defaultIncome,settings.defaultIncomeAccount),
          defaultLoanAccount:resolveDefault(editor.defaultLoan,settings.defaultLoanAccount),
        };
      }

      await onChangeDurably(next);
      // IBAN lives in a separate owner+AAL2 metadata store. Commit the
      // canonical account revision first; do not leave orphaned metadata when
      // the finance write fails. A later metadata error is a partial success.
      let ibanWarning='';
      try{
        // A finance-only edit must not erase a previously unknown IBAN or
        // replay a stale unchanged value after a later catalog refresh.
        if(editor.mode==='bank'&&editor.ibanRevision!==null&&(editor.source==='new'||normalizeIban(editor.iban)!==editor.initialIban))
          await saveAccountMetadata(id,normalizeIban(editor.iban),editor.ibanRevision);
        else if(editor.mode==='cash'&&editor.ibanRevision!==null&&editor.initialIban)
          await saveAccountMetadata(id,'',editor.ibanRevision);
      }catch(error){
        ibanWarning=error instanceof UnverifiedAccountMetadataWrite
          ?' '+accountMetadataReviewMessage
          :' Ο λογαριασμός αποθηκεύτηκε, αλλά η ενημέρωση IBAN απέτυχε. Έλεγξε τα στοιχεία και επανάλαβε την ενημέρωση.';
      }
      notify((editor.source==='new'?'Ο λογαριασμός δημιουργήθηκε και αποθηκεύτηκε.':'Οι αλλαγές του λογαριασμού αποθηκεύτηκαν.')+ibanWarning,ibanWarning?'warning':'success');
      setEditor(null);
    }catch(error){setEditorError(userErrorMessage(error,'Δεν ήταν δυνατή η αποθήκευση του λογαριασμού. Δοκίμασε ξανά.'))}
    finally{mutationInFlight.current=false;setBusy(false)}
  };

  const requestDelete=(account:ProviderAccount)=>{
    const custom=(settings.customAccounts??[]).some(item=>item.id===account.id);
    if(!custom){notify('Οι αρχικοί λογαριασμοί διατηρούνται για να μην χαθεί το ιστορικό τους. Μπορείς να αλλάξεις όνομα και στοιχεία.','warning');return}
    const references=accountReferenceReasons(data,account.id);
    if(references.length){notify(`Ο λογαριασμός δεν μπορεί να διαγραφεί, επειδή συνδέεται με: ${references.join(', ')}. Οι καταχωρίσεις διατηρούνται· δεν μεταφέρονται αυτόματα σε άλλο λογαριασμό.`,'warning');return}
    notify('');setPendingDelete(account);
  };
  const confirmDelete=async()=>{
    if(!pendingDelete||busy||mutationInFlight.current)return;
    mutationInFlight.current=true;setBusy(true);
    try{
      const id=pendingDelete.id;
      // The account may have become referenced after its confirmation opened.
      // Recheck the live finance snapshot immediately before the durable write.
      const stillCustom=(settings.customAccounts??[]).some(item=>item.id===id);
      const newReferences=accountReferenceReasons(data,id);
      if(!stillCustom||newReferences.length){
        notify(!stillCustom
          ?'Ο λογαριασμός δεν είναι πλέον διαθέσιμος για διαγραφή.'
          :`Η διαγραφή ακυρώθηκε: ο λογαριασμός συνδέεται πλέον με ${newReferences.join(', ')}. Οι οικονομικές κινήσεις διατηρούνται.`,
          'warning');
        setPendingDelete(null);
        return;
      }
      if(accountMetadataWriteNeedsReview(id)){
        notify(accountMetadataReviewMessage,'warning');setPendingDelete(null);return;
      }
      const catalog=getAccountMetadataSnapshot();
      if(!catalog.loaded||catalog.loading||catalog.error){
        notify('Τα στοιχεία IBAN δεν έχουν επιβεβαιωθεί. Επαναφόρτωσε την εφαρμογή πριν από τη διαγραφή.','warning');
        setPendingDelete(null);return;
      }
      const remaining=(settings.customAccounts??[]).filter(item=>item.id!==id);
      const names={...settings.accountNames};delete names[id];
      const overrides={...(settings.accountOverrides??{})};delete overrides[id];
      const active=accounts.filter(item=>item.id!==id&&item.showInQuickChoices!==false);
      const fallback=active[0]?.id||'';
      const next:FinanceSettings={...settings,customAccounts:remaining,accountNames:names,accountOverrides:overrides,excludedFromAvailable:(settings.excludedFromAvailable??[]).filter(item=>item!==id),defaultExpenseAccount:settings.defaultExpenseAccount===id?fallback:settings.defaultExpenseAccount,defaultIncomeAccount:settings.defaultIncomeAccount===id?fallback:settings.defaultIncomeAccount,defaultLoanAccount:settings.defaultLoanAccount===id?fallback:settings.defaultLoanAccount};
      await onChangeDurably(next);
      let metadataWarning='';
      if(catalog.records[id]?.iban){
        try{await saveAccountMetadata(id,'')}
        catch(error){metadataWarning=error instanceof UnverifiedAccountMetadataWrite
          ?' '+accountMetadataReviewMessage
          :' Η αφαίρεση του παλιού IBAN από τα metadata απέτυχε· έλεγξε τα στοιχεία.'}
      }
      notify('Ο λογαριασμός διαγράφηκε και αποθηκεύτηκε.'+metadataWarning,metadataWarning?'warning':'success');
      setPendingDelete(null);
    }catch(error){notify(userErrorMessage(error,'Δεν ήταν δυνατή η διαγραφή του λογαριασμού.'),'error')}
    finally{mutationInFlight.current=false;setBusy(false)}
  };

  const defaultOptions=(current:string)=>{
    const ids=new Set(defaultAccounts.map(account=>account.id));
    const currentAccount=accounts.find(account=>account.id===current);
    return current&&!ids.has(current)&&currentAccount?<><option value={current} disabled>{displayName(settings,currentAccount)}</option>{defaultAccounts.map(account=><option key={account.id} value={account.id}>{displayName(settings,account)}</option>)}</>:defaultAccounts.map(account=><option key={account.id} value={account.id}>{displayName(settings,account)}</option>);
  };
  const editorAccount=editor&&editor.source!=='new'?accounts.find(account=>account.id===editor.id):undefined;
  const editorDeletable=Boolean(editorAccount&&editor?.source==='custom'&&!accountReferenced(data,editor.id));
  const editorCanBeDefault=Boolean(editor&&(editor.mode==='cash'?editor.cashType!=='reserve':editor.bankAccountCategory!=='term'));

  return <div className="account-management-settings settings-tab-stack settings-accounts-tab">
    <section className="panel surface-raised account-management-defaults">
      <div className="panel-head"><div><span>Προεπιλεγμένοι λογαριασμοί</span></div></div>
      <div className="account-management-default-grid">
        <label><span>Έξοδα</span><AppSelectInput className="account-management-select" aria-label="Προεπιλεγμένος λογαριασμός εξόδων" disabled={busy} value={settings.defaultExpenseAccount} onChange={event=>patch({defaultExpenseAccount:event.target.value})}>{defaultOptions(settings.defaultExpenseAccount)}</AppSelectInput></label>
        <label><span>Έσοδα</span><AppSelectInput className="account-management-select" aria-label="Προεπιλεγμένος λογαριασμός εσόδων" disabled={busy} value={settings.defaultIncomeAccount} onChange={event=>patch({defaultIncomeAccount:event.target.value})}>{defaultOptions(settings.defaultIncomeAccount)}</AppSelectInput></label>
        <label><span>Πληρωμή δόσεων</span><AppSelectInput className="account-management-select" aria-label="Προεπιλεγμένος λογαριασμός πληρωμής δόσεων" disabled={busy} value={settings.defaultLoanAccount} onChange={event=>patch({defaultLoanAccount:event.target.value})}>{defaultOptions(settings.defaultLoanAccount)}</AppSelectInput></label>
      </div>
    </section>

    <section className="panel surface-raised account-management-list-card">
      <div className="panel-head account-management-list-head"><div><span>Οι λογαριασμοί μου</span></div><Button type="button" variant="primary" className="account-management-create" disabled={busy} onClick={openNew}><Plus size={17}/> Νέος λογαριασμός</Button></div>
      {metadata.error?<div className="logic-note compact" role="status">Τα IBAN δεν είναι προσωρινά διαθέσιμα. Οι υπόλοιπες ρυθμίσεις λογαριασμών λειτουργούν κανονικά.</div>:null}
      <div className="account-management-list" role="list">
        {accounts.map(account=>{
          const iban=maskedIban(metadata.records[account.id]?.iban);
          const cashType=inferCashType(account);
          const category=inferBankCategory(account);
          const defaultRoles=accountDefaultRoles(settings,account.id);
          return <div className="account-management-row" role="listitem" tabIndex={-1} data-account-id={account.id} key={account.id}>
            <AccountIcon account={account} providers={providers}/>
            <div className="account-management-copy">
              <div className="account-management-title-line"><b>{displayName(settings,account)}</b>{defaultRoles.length?<span className="account-management-default-badges" aria-label={`Προεπιλογές: ${defaultRoles.join(', ')}`}>{defaultRoles.map(role=><span className="account-management-default-badge" key={role}>{role}</span>)}</span>:null}</div>
              {account.kind==='cash'?<span>{cashAccountTypeLabel(cashType)}{cashType==='reserve'?' · εκτός καθημερινής χρήσης':''}</span>:<span>{accountProviderLabel(account,providers)} · {bankAccountCategoryLabel(category)}{iban?` · ${iban}`:''}</span>}
            </div>
            <div className="account-management-row-actions"><button type="button" className="account-management-edit" disabled={busy} onClick={()=>openEdit(account)}><Pencil size={15}/> Επεξεργασία</button><IconButton type="button" className="danger-text" disabled={busy} aria-label={`Διαγραφή ${displayName(settings,account)}`} title="Διαγραφή" onClick={()=>requestDelete(account)}><Trash2 size={16}/></IconButton></div>
          </div>;
        })}
      </div>
      {message?<OperationFeedback className="account-management-message" tone={messageTone}>{message}</OperationFeedback>:null}
    </section>

    <AnimatePresence>{editor?<motion.div className="account-management-backdrop" initial={reduce?false:{opacity:0}} animate={{opacity:1}} exit={reduce?undefined:{opacity:0}} onMouseDown={closeEditor}>
      <motion.section ref={modalRef} className={`account-management-modal ${editor.source==='new'?'is-new':'is-edit'}`} role="dialog" aria-modal="true" aria-labelledby="account-editor-title" tabIndex={-1} initial={reduce?false:{opacity:0,scale:.975,y:12}} animate={{opacity:1,scale:1,y:0}} exit={reduce?undefined:{opacity:0,scale:.985,y:8}} transition={{duration:reduce?0:.18}} onMouseDown={event=>event.stopPropagation()}>
        <header><h2 id="account-editor-title">{editor.source==='new'?'Νέος λογαριασμός':'Επεξεργασία λογαριασμού'}</h2><IconButton type="button" aria-label="Κλείσιμο" disabled={busy} onClick={closeEditor}><X/></IconButton></header>
        <div className="account-management-editor-body">
          {editor.source==='new'?<fieldset className="account-management-segment"><legend>1. Τύπος λογαριασμού</legend><div><button type="button" data-autofocus="true" disabled={busy} className={editor.mode==='bank'?'active':''} aria-pressed={editor.mode==='bank'} onClick={event=>{event.currentTarget.focus();setMode('bank')}}><Landmark size={16}/> Τράπεζα</button><button type="button" disabled={busy} className={editor.mode==='cash'?'active is-cash':''} aria-pressed={editor.mode==='cash'} onClick={event=>{event.currentTarget.focus();setMode('cash')}}><WalletCards size={16}/> Μετρητά</button></div></fieldset>:null}

          {editor.mode==='bank'?<>
            <fieldset className="account-management-provider-picker"><legend>{editor.source==='new'?'2. Τράπεζα / πάροχος':'Τράπεζα / πάροχος'}</legend><div role="radiogroup" aria-label="Τράπεζα ή πάροχος">{providers.map((provider,index)=><button type="button" role="radio" aria-checked={editor.providerId===provider.id} tabIndex={provider.id===providerTabStop?0:-1} disabled={busy} onKeyDown={event=>onProviderKeyDown(event,index)} className={editor.providerId===provider.id?'active':''} key={provider.id} onClick={()=>setEditor({...editor,providerId:provider.id})}><BankBrandMark id={provider.id} name={provider.displayName} surfaceTone="light"/><span><b>{provider.displayName}</b><small>{provider.kindLabel}</small></span></button>)}</div>{providerCatalog.error?<small className="account-management-provider-fallback" role="status">{providerCatalog.error}</small>:null}</fieldset>
            <label className="account-management-field"><span>{editor.source==='new'?'3. ':''}Κατηγορία λογαριασμού</span><AppSelectInput className="account-management-select" aria-label="Κατηγορία λογαριασμού" disabled={busy} value={editor.bankAccountCategory} onChange={event=>setEditor({...editor,bankAccountCategory:event.target.value as BankAccountCategory})}>{BANK_ACCOUNT_CATEGORIES.map(category=><option key={category.id} value={category.id}>{category.label}</option>)}</AppSelectInput></label>
            <label className="account-management-field"><span>Όνομα λογαριασμού</span><AppTextInput disabled={busy} data-autofocus={editor.source==='new'?undefined:'true'} value={editor.name} onChange={event=>setEditor({...editor,name:event.target.value})} placeholder="π.χ. Μισθοδοσία"/></label>
            <label className="account-management-field"><span>IBAN</span><AppTextInput disabled={busy||editor.ibanRevision===null} aria-describedby={editor.ibanRevision===null?'account-editor-iban-unavailable':undefined} inputMode="text" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={editor.iban} onChange={event=>setEditor({...editor,iban:event.target.value.toUpperCase()})} placeholder="GR16 0110 …"/></label>
            {editor.ibanRevision===null?<div className="logic-note compact" id="account-editor-iban-unavailable" role="status">Το IBAN δεν επιβεβαιώθηκε. Οι υπόλοιπες αλλαγές αποθηκεύονται χωρίς ενημέρωση IBAN. Για αλλαγή IBAN, επαναφόρτωσε τα στοιχεία και άνοιξε ξανά την επεξεργασία.</div>:null}
          </>:<>
            <fieldset className="account-management-segment compact account-management-cash-types"><legend>{editor.source==='new'?'2. Τύπος μετρητών':'Τύπος μετρητών'}</legend><div>{VISIBLE_CASH_ACCOUNT_TYPES.map(type=><button key={type.id} type="button" disabled={busy} className={editor.cashType===type.id?'active is-cash':''} aria-pressed={editor.cashType===type.id} onClick={()=>setEditor({...editor,cashType:type.id})}>{type.label}</button>)}</div></fieldset>
            <label className="account-management-field"><span>Όνομα λογαριασμού</span><AppTextInput disabled={busy} data-autofocus={editor.source==='new'?undefined:'true'} value={editor.name} onChange={event=>setEditor({...editor,name:event.target.value})} placeholder={editor.cashType==='reserve'?'π.χ. Καβάτζα':'π.χ. Πορτοφόλι'}/></label>
          </>}

          {editor.source!=='new'&&editorCanBeDefault?<fieldset className="account-management-edit-defaults"><legend>Προεπιλογές</legend><div>
            <label className="account-management-default-choice"><input type="checkbox" disabled={busy} checked={editor.defaultExpense} onChange={event=>setEditor({...editor,defaultExpense:event.target.checked})}/><i aria-hidden="true"/><span>Έξοδα</span></label>
            <label className="account-management-default-choice"><input type="checkbox" disabled={busy} checked={editor.defaultIncome} onChange={event=>setEditor({...editor,defaultIncome:event.target.checked})}/><i aria-hidden="true"/><span>Έσοδα</span></label>
            <label className="account-management-default-choice"><input type="checkbox" disabled={busy} checked={editor.defaultLoan} onChange={event=>setEditor({...editor,defaultLoan:event.target.checked})}/><i aria-hidden="true"/><span>Πληρωμή δόσεων</span></label>
          </div></fieldset>:null}
          {editorError?<div className="account-management-editor-error" role="alert" aria-live="assertive">{editorError}</div>:null}
        </div>
        <footer className="account-management-modal-footer">
          <div>{editor.source!=='new'?<button type="button" className="account-management-delete-modal" disabled={busy||!editorDeletable} title={editorDeletable?'Διαγραφή λογαριασμού':editor.source==='seed'?'Οι αρχικοί λογαριασμοί διατηρούνται για το ιστορικό.':'Ο λογαριασμός χρησιμοποιείται ήδη στο οικονομικό ιστορικό.'} onClick={()=>{if(!editorAccount||!editorDeletable)return;setEditor(null);requestDelete(editorAccount)}}><Trash2 size={16}/> Διαγραφή</button>:null}</div>
          <div className="account-management-modal-actions"><Button type="button" variant="secondary" disabled={busy} onClick={closeEditor}>Ακύρωση</Button><Button type="button" variant="primary" disabled={busy} onClick={()=>void save()}>{busy?'Αποθήκευση…':editor.source==='new'?'Δημιουργία λογαριασμού':'Αποθήκευση'}</Button></div>
        </footer>
      </motion.section>
    </motion.div>:null}</AnimatePresence>

    <ConfirmDialog open={Boolean(pendingDelete)} title="Διαγραφή λογαριασμού;" description={pendingDelete?`Ο λογαριασμός «${displayName(settings,pendingDelete)}» θα αφαιρεθεί οριστικά. Η ενέργεια επιτρέπεται μόνο επειδή δεν υπάρχει οικονομικό ιστορικό που να τον χρησιμοποιεί.`:''} confirmLabel="Διαγραφή" tone="destructive" busy={busy} onConfirm={()=>void confirmDelete()} onCancel={()=>{if(!busy)setPendingDelete(null)}}/>
  </div>;
}
