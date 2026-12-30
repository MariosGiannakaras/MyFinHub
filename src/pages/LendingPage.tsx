import { Archive, ArchiveRestore, ChevronRight, Eye, EyeOff, HandCoins, Info, Pencil, Plus, RotateCcw, Search, Trash2, UserRound, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatedAmount, StaticAmount } from '../components/AnimatedAmount';
import { AppDateInput } from '../components/AppDateInput';
import { AppInputShell } from '../components/AppInputShell';
import { AppSelectInput } from '../components/AppSelectInput';
import { AppTextInput } from '../components/AppTextInput';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { reviewEventDeletion, type EventDeletionReview } from '../lib/eventDeletionImpact';
import { PageHeader } from '../components/PageHeader';
import { FormError } from '../components/FormError';
import { IconButton } from '../components/IconButton';
import { MoneyInput } from '../components/MoneyInput';
import { LendingSettlementDialog } from '../components/LendingSettlementDialog';
import { Tooltip } from '../components/Tooltip';
import { withoutConfirmedLendingPlan, type LendingSettlementDraft } from '../lib/lendingPlans';
import type { QuickActionContext } from '../components/ContextualQuickAdd';
import { useModalFocus } from '../hooks/useModalFocus';
import { allAccounts, createEvent } from '../lib/domain';
import { money, shortDate } from '../lib/format';
import { isLendingPersonArchived, withLendingPersonArchived, isSeededLendingPerson, lendingHistory, lendingOutstandingFor, lendingRepaymentLimit, lendingRows, renameLendingPerson } from '../lib/lending';
import { accountDisplayName } from '../lib/ui';
import { userErrorMessage } from '../lib/userMessage';
import { parseMoneyInputAmount } from '../lib/moneyInput';
import type { FinanceData, FinanceEvent } from '../types';
import './LendingCompletion.css';

type LendingQuickContext=Omit<Extract<QuickActionContext,{mode:'lending'}>,'token'>;
type LendingHistoryFilter='all'|'lent'|'repaid'|'forgiven'|'all-people';

const personInitials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toLocaleUpperCase('el-GR')||'').join('');

export function LendingPage({data,asOf,commandPerson=null,commandPersonKey=0,privacyVisible,onPrivacyVisibleChange,onCreateEvent,onQuickAdd,onSaveLendingPlan,onFinanceDurably,onEditEvent,onDeleteEvent}:{data:FinanceData;asOf:string;commandPerson?:string|null;commandPersonKey?:number;privacyVisible:boolean;onPrivacyVisibleChange:(privacyVisible:boolean)=>void;onCreateEvent:(event:FinanceEvent)=>void;onQuickAdd?:(context:LendingQuickContext)=>void;onSaveLendingPlan?:(draft:LendingSettlementDraft)=>Promise<void>;onFinanceDurably?:(recipe:(current:FinanceData)=>FinanceData)=>Promise<void>;onEditEvent?:(id:string)=>void;onDeleteEvent?:(id:string,expected:EventDeletionReview)=>Promise<void>}){
  const rows=useMemo(()=>lendingRows(data,asOf),[data,asOf]);
  const history=useMemo(()=>lendingHistory(data,asOf),[data,asOf]);
  const total=useMemo(()=>rows.reduce((sum,row)=>sum+row.outstanding,0),[rows]);
  const accounts=useMemo(()=>allAccounts(data).filter(account=>account.kind!=='credit'),[data]);
  const [selectedPerson,setSelectedPerson]=useState(()=>rows[0]?.person||'');
  const [peopleQuery,setPeopleQuery]=useState('');
  const [hideSettled,setHideSettled]=useState(false);
  const [showArchived,setShowArchived]=useState(false);
  const archivedRows=useMemo(()=>rows.filter(row=>isLendingPersonArchived(data,row.person)),[data,rows]);
  const archivedOutstanding=archivedRows.reduce((count,row)=>count+(Math.abs(row.outstanding)>=.005?1:0),0);
  const peopleInView=useMemo(()=>rows.filter(row=>isLendingPersonArchived(data,row.person)===showArchived),[data,rows,showArchived]);
  const [historyFilter,setHistoryFilter]=useState<LendingHistoryFilter>('all');
  const [mobileHistoryLimit,setMobileHistoryLimit]=useState(20);
  const [settlementOpen,setSettlementOpen]=useState(false);
  const [lendingBusy,setLendingBusy]=useState(false);
  const [lendingMessage,setLendingMessage]=useState('');
  const [renameOpen,setRenameOpen]=useState(false);
  const [renameValue,setRenameValue]=useState('');
  const [renameError,setRenameError]=useState('');
  const [archiveTarget,setArchiveTarget]=useState<{person:string;archived:boolean}|null>(null);
  const [archiveError,setArchiveError]=useState('');
  const archiveMutation=useRef(false);
  const deletion=useDurableConfirmation();
  const [deletePlanPerson,setDeletePlanPerson]=useState<string|null>(null);
  const [deleteEventId,setDeleteEventId]=useState<EventDeletionReview|null>(null);
  const [open,setOpen]=useState(false);const [kind,setKind]=useState<'lending'|'repayment'>('lending');const [person,setPerson]=useState('');const [amount,setAmount]=useState('');const [date,setDate]=useState(asOf);const [expectedReturnDate,setExpectedReturnDate]=useState('');const [account,setAccount]=useState(data.state.settings.defaultExpenseAccount);const [note,setNote]=useState('');const [error,setError]=useState('');const modalRef=useModalFocus<HTMLElement>(open,'[data-autofocus="true"]',()=>{setOpen(false);setError('')});
  const renameRef=useModalFocus<HTMLElement>(renameOpen,'[data-autofocus="true"]',()=>{if(!lendingBusy)setRenameOpen(false)});

  const filteredPeople=useMemo(()=>{
    const query=peopleQuery.trim().toLocaleLowerCase('el-GR');
    return peopleInView.filter(row=>(showArchived||!hideSettled||Math.abs(row.outstanding)>=.005)&&(!query||row.person.toLocaleLowerCase('el-GR').includes(query)));
  },[peopleQuery,hideSettled,peopleInView,showArchived]);
  useEffect(()=>{
    if(!filteredPeople.length){if(selectedPerson)setSelectedPerson('');return}
    if(!filteredPeople.some(row=>row.person===selectedPerson))setSelectedPerson(filteredPeople[0]!.person);
  },[filteredPeople,selectedPerson]);

  const focusedPersonKey=useRef(0);
  const personTargetPresent=Boolean(commandPerson&&rows.some(row=>row.person===commandPerson));
  useEffect(()=>{
    if(!commandPerson||!commandPersonKey||focusedPersonKey.current===commandPersonKey||!personTargetPresent)return;
    setPeopleQuery('');
    setHideSettled(false);
    setShowArchived(isLendingPersonArchived(data,commandPerson));
    setSelectedPerson(commandPerson);
    setHistoryFilter('all');
  },[commandPerson,commandPersonKey,personTargetPresent,data]);
  useEffect(()=>{
    if(!commandPerson||!commandPersonKey||focusedPersonKey.current===commandPersonKey||selectedPerson!==commandPerson)return;
    // Route transitions and closing Command Palette can restore the opener
    // after the first paint. Focus the exact selected person after route layout
    // settles, as for Account Management, without changing its finance state.
    let secondFrame=0;
    const frame=requestAnimationFrame(()=>{
      secondFrame=requestAnimationFrame(()=>{
        // Command results target the visible route variant. The desktop
        // person list is display:none on phones; focus the matching mobile
        // article instead of a hidden desktop button.
        const desktop=[...document.querySelectorAll<HTMLButtonElement>('.lending-people-panel .lending-person-row[aria-pressed="true"]')]
          .find(row=>row.textContent?.includes(commandPerson)&&row.getClientRects().length>0);
        const mobile=[...document.querySelectorAll<HTMLElement>('.receivable-person-grid > article[tabindex="-1"]')]
          .find(row=>row.querySelector('h3')?.textContent?.trim()===commandPerson&&row.getClientRects().length>0);
        const selected=desktop??mobile;
        if(!selected)return;
        focusedPersonKey.current=commandPersonKey;
        selected.scrollIntoView({block:'nearest',behavior:'auto'});
        selected.focus({preventScroll:true});
      });
    });
    return()=>{cancelAnimationFrame(frame);cancelAnimationFrame(secondFrame)};
  },[commandPerson,commandPersonKey,selectedPerson]);

  const selectedRow=useMemo(()=>filteredPeople.find(row=>row.person===selectedPerson)??null,[filteredPeople,selectedPerson]);
  const selectedIsSeeded=selectedRow?isSeededLendingPerson(data,selectedRow.person):true;
  const hasRowActions=Boolean(onEditEvent||onDeleteEvent);
  const selectedPlan=(data.state.lendingPlans??[]).find(plan=>plan.person===selectedPerson);
  const selectedHistory=useMemo(()=>history.filter(row=>row.person===selectedPerson),[history,selectedPerson]);
  const filteredHistory=useMemo(()=>historyFilter==='all-people'?history:historyFilter==='all'?selectedHistory:selectedHistory.filter(row=>row.action===historyFilter),[historyFilter,selectedHistory,history]);
  const mobileHistory=useMemo(()=>history.slice(0,mobileHistoryLimit),[history,mobileHistoryLimit]);
  const allPeopleHistory=historyFilter==='all-people';
  const selectedTotals=useMemo(()=>selectedHistory.reduce((summary,row)=>{if(row.action==='lent')summary.lent+=row.amount;if(row.action==='repaid')summary.repaid+=row.amount;if(row.action==='forgiven')summary.forgiven+=row.amount;return summary},{lent:0,repaid:0,forgiven:0}),[selectedHistory]);
  const knownPeople=useMemo(()=>{const query=person.trim().toLocaleLowerCase('el-GR');return rows.filter(row=>kind==='lending'?!isLendingPersonArchived(data,row.person):row.outstanding>0).filter(row=>!query||row.person.toLocaleLowerCase('el-GR').includes(query)).slice(0,6)},[data,rows,kind,person]);
  const preferredAccount=(next:'lending'|'repayment')=>{const preferred=next==='lending'?data.state.settings.defaultExpenseAccount:data.state.settings.defaultIncomeAccount;return accounts.some(item=>item.id===preferred)?preferred:accounts[0]?.id||''};
  const start=(next:'lending'|'repayment',presetPerson='')=>{setKind(next);setPerson(presetPerson);setAmount('');setDate(asOf);setExpectedReturnDate('');setAccount(preferredAccount(next));setNote('');setError('');setOpen(true)};
  const startForPerson=(next:'lending'|'repayment',presetPerson:string)=>{if(onQuickAdd){onQuickAdd({mode:'lending',action:next==='lending'?'lend':'repay',person:presetPerson,amount:next==='repayment'?lendingOutstandingFor(data,presetPerson,asOf):undefined,accountId:preferredAccount(next)});return}start(next,presetPerson)};
  const close=()=>{setOpen(false);setError('')};
  const submit=()=>{const cleanPerson=person.trim();const numeric=parseMoneyInputAmount(amount);if(!cleanPerson){setError('Γράψε το όνομα του προσώπου για να ξέρεις σε ποιον αφορά η κίνηση.');return}if(numeric===null||numeric<=0){setError('Συμπλήρωσε ποσό μεγαλύτερο από μηδέν με έως δύο δεκαδικά ψηφία.');return}if(!accounts.some(item=>item.id===account)){setError('Επίλεξε διαθέσιμο λογαριασμό για αυτή την κίνηση.');return}if(kind==='lending'&&expectedReturnDate&&expectedReturnDate<date){setError('Η αναμενόμενη επιστροφή δεν μπορεί να είναι πριν από την ημερομηνία της κίνησης.');return}if(kind==='repayment'){const outstanding=lendingRepaymentLimit(data,cleanPerson,date);if(outstanding<=0){setError('Δεν υπάρχει καταγεγραμμένη οφειλή για αυτό το πρόσωπο.');return}if(numeric>outstanding+.005){setError(`Η επιστροφή δεν μπορεί να ξεπερνά την οφειλή των ${money.format(outstanding)}.`);return}}try{const event=createEvent({kind,date,amount:numeric,note:note.trim()||(kind==='lending'?'Πλήρωσα για άλλον':'Επιστροφή δανεικών'),accountId:account,person:cleanPerson,expectedReturnDate:kind==='lending'?(expectedReturnDate||undefined):undefined});onCreateEvent(event);setSelectedPerson(cleanPerson);close()}catch(e){setError(userErrorMessage(e,'Δεν μπορέσαμε να καταχωρίσουμε την κίνηση. Έλεγξε τα στοιχεία και δοκίμασε ξανά.'))}};
  const submitRename=async()=>{
    if(!selectedRow||!onFinanceDurably||lendingBusy)return;
    const next=renameValue.trim();
    if(!next){setRenameError('Συμπλήρωσε το νέο όνομα.');return}
    setLendingBusy(true);setRenameError('');setLendingMessage('');
    try{await onFinanceDurably(c=>renameLendingPerson(c,selectedRow.person,next));setSelectedPerson(next);setRenameOpen(false);setLendingMessage('Το όνομα ενημερώθηκε.');}
    catch(reason){setRenameError(userErrorMessage(reason,'Δεν ήταν δυνατή η μετονομασία.'))}
    finally{setLendingBusy(false)}
  };
  const requestArchive=(person:string)=>{
    if(archiveMutation.current||lendingBusy)return;
    setArchiveError('');setArchiveTarget({person,archived:!isLendingPersonArchived(data,person)});
  };
  const confirmArchive=async()=>{
    if(!archiveTarget||!onFinanceDurably||lendingBusy||archiveMutation.current||archiveError)return;
    const target=archiveTarget;
    archiveMutation.current=true;setLendingBusy(true);setArchiveError('');setLendingMessage('');
    try{
      await onFinanceDurably(c=>withLendingPersonArchived(c,target.person,target.archived));
      setArchiveTarget(null);setLendingMessage(target.archived?'Το πρόσωπο μεταφέρθηκε στο αρχείο. Οι οφειλές και το ιστορικό παραμένουν.':'Το πρόσωπο επανήλθε στην ενεργή λίστα.');
    }catch{setArchiveError('Η αλλαγή δεν επιβεβαιώθηκε. Κλείσε το παράθυρο και επαναφόρτωσε πριν επαναλάβεις την ενέργεια.')}
    finally{archiveMutation.current=false;setLendingBusy(false)}
  };
  const hideSettledControl=(<label style={{display:'inline-flex',alignItems:'center',gap:6,fontSize:'.78rem',cursor:'pointer'}}><input type="checkbox" checked={hideSettled} disabled={showArchived} onChange={event=>setHideSettled(event.target.checked)}/><span>Απόκρυψη εξοφλημένων</span></label>);
  const archiveViewControl=(<label><span className="sr-only">Λίστα προσώπων</span><AppSelectInput aria-label="Λίστα προσώπων" value={showArchived?'archived':'active'} onChange={event=>{setShowArchived(event.target.value==='archived');setPeopleQuery('');setHistoryFilter('all')}}><option value="active">Ενεργά πρόσωπα · {rows.length-archivedRows.length}</option><option value="archived">Αρχείο · {archivedRows.length}{archivedOutstanding?' · '+archivedOutstanding+' με οφειλή':''}</option></AppSelectInput></label>);
  const archiveAction=(person:string)=><Tooltip label={showArchived?'Επαναφορά προσώπου':'Αρχειοθέτηση προσώπου'} side="left"><IconButton type="button" disabled={lendingBusy} aria-label={showArchived?'Επαναφορά προσώπου':'Αρχειοθέτηση προσώπου'} onClick={()=>requestArchive(person)}>{showArchived?<ArchiveRestore/>:<Archive/>}</IconButton></Tooltip>;
  const confirmDeletePlan=async()=>{
    if(!deletePlanPerson||!onFinanceDurably||lendingBusy)return;
    setLendingMessage('');
    const target=deletePlanPerson;
    if(await deletion.run(()=>onFinanceDurably(c=>withoutConfirmedLendingPlan(c,target)),'Δεν ήταν δυνατή η διαγραφή του προγράμματος.')){
      setDeletePlanPerson(null);setLendingMessage('Το πρόγραμμα επιστροφής διαγράφηκε.');
    }
  };
  const confirmDeleteEvent=async()=>{
    if(!deleteEventId||!onDeleteEvent||lendingBusy)return;
    setLendingMessage('');
    if(await deletion.run(async()=>{await onDeleteEvent(deleteEventId.id,deleteEventId)},'Δεν ήταν δυνατή η διαγραφή της κίνησης.')){
      setDeleteEventId(null);setLendingMessage('Η κίνηση διαγράφηκε.');
    }
  };

  const renderHistoryActions=(row:ReturnType<typeof lendingHistory>[number])=>row.origin==='event'&&hasRowActions?<span className="row-actions">{onEditEvent?<Tooltip label={`Επεξεργασία κίνησης ${shortDate(row.date)}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία κίνησης ${shortDate(row.date)}`} data-event-edit-id={row.id} onClick={()=>onEditEvent(row.id)}><Pencil/></IconButton></Tooltip>:null}{onDeleteEvent?<Tooltip label={`Διαγραφή κίνησης ${shortDate(row.date)}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή κίνησης ${shortDate(row.date)}`} data-event-delete-id={row.id} onClick={()=>{deletion.resetError();setDeleteEventId(reviewEventDeletion(data,row.id))}}><Trash2/></IconButton></Tooltip>:null}</span>:null;

  return <div className="page-stack lending-page page-stack--focused" data-compact-workspace>
    {lendingMessage?<div className="action-status" role="status" aria-live="polite">{lendingMessage}</div>:null}
    <div className="lending-approved-desktop" data-compact-workspace="tight">
      <PageHeader className="lending-approved-heading" eyebrow="ΔΑΝΕΙΚΑ / ΟΦΕΙΛΕΣ" title="Δανεικά / Οφειλές" description={<p>Τα άτομα στα οποία έχεις καταγράψει δανεικά και επιστροφές, συγκεντρωμένα σε ένα σημείο.</p>}/>

      <section className="lending-approved-layout">
        <aside className={`panel surface-raised lending-people-panel ${filteredPeople.length<=2?'is-sparse':''}`} aria-label="Άτομα με δανεικά">
          <div className="lending-people-head"><div><span>Τα άτομα μου</span><small>{rows.length} {rows.length===1?'πρόσωπο':'πρόσωπα'} με ιστορικό</small><small>Συνολικά προς είσπραξη: <b><AnimatedAmount value={total} hidden={!privacyVisible}/></b></small></div>{hideSettledControl}</div>
          {archiveViewControl}
          <AppInputShell className="lending-people-search" leading={<Search size={17}/>}><AppTextInput aria-label="Αναζήτηση ατόμου" value={peopleQuery} onChange={event=>setPeopleQuery(event.target.value)} placeholder="Αναζήτηση ατόμου…"/></AppInputShell>
          <div className="lending-people-list" data-content-entrance="list" tabIndex={0} role="region" aria-label="Λίστα προσώπων">
            {filteredPeople.length?filteredPeople.map(row=><button type="button" key={row.person} className={`lending-person-row ${selectedPerson===row.person?'active':''}`} aria-pressed={selectedPerson===row.person} onClick={()=>{setSelectedPerson(row.person);setHistoryFilter('all')}}>
              <span className="lending-person-avatar" aria-hidden="true">{privacyVisible?(personInitials(row.person)||<UserRound size={18}/>):<UserRound size={18}/>}</span>
              <span className="lending-person-copy"><b className={!privacyVisible?'private-text':''}>{row.person}</b><small>{row.outstanding>0?'Μου χρωστάει':'Εξοφλημένο'}</small></span>
              <strong className={row.outstanding>0?'positive':''}><AnimatedAmount value={row.outstanding} hidden={!privacyVisible}/></strong><ChevronRight size={18}/>
            </button>):<div className="empty-state lending-people-empty">Δεν υπάρχουν πρόσωπα στην επιλεγμένη λίστα.</div>}
          </div>
        </aside>

        <div className="lending-detail-stack">
          <section className="panel surface-raised lending-selected-panel">
            <div className="lending-selected-toolbar"><Button variant="secondary" type="button" className="privacy-toggle" aria-pressed={privacyVisible} onClick={()=>onPrivacyVisibleChange(!privacyVisible)}>{privacyVisible?<EyeOff size={17}/>:<Eye size={17}/>} {privacyVisible?'Απόκρυψη':'Εμφάνιση'} στοιχείων</Button><Button variant="primary" type="button" onClick={()=>start('lending')}><Plus size={17}/> Νέο άτομο</Button></div>
            {selectedRow?<>
              <div className="lending-selected-identity"><span className="lending-selected-avatar" aria-hidden="true">{privacyVisible?(personInitials(selectedRow.person)||<UserRound size={22}/>):<UserRound size={22}/>}</span><div><h2 className={!privacyVisible?'private-text':''}>{selectedRow.person}</h2><p>{selectedRow.outstanding>0?'Μου χρωστάει':'Η απαίτηση έχει εξοφληθεί'}</p></div>{onFinanceDurably?<div className="row-actions" style={{marginLeft:'auto'}}>{!selectedIsSeeded?<Tooltip label="Μετονομασία προσώπου" side="left"><IconButton type="button" aria-label="Μετονομασία προσώπου" onClick={()=>{setRenameValue(selectedRow.person);setRenameError('');setRenameOpen(true)}}><Pencil/></IconButton></Tooltip>:null}{archiveAction(selectedRow.person)}</div>:null}</div>
              <div className="lending-metric-grid" data-compact-metrics>
                <article><span className="lending-metric-icon receivable"><HandCoins size={18}/></span><div><small>Τρέχουσα απαίτηση</small><b className={selectedRow.outstanding>0?'positive':''}><AnimatedAmount value={selectedRow.outstanding} hidden={!privacyVisible}/></b></div></article>
                <article><span className="lending-metric-icon lent"><Plus size={18}/></span><div><small>Συνολικά δανεισμένα</small><b><AnimatedAmount value={selectedTotals.lent} hidden={!privacyVisible}/></b></div></article>
                <article><span className="lending-metric-icon repaid"><RotateCcw size={18}/></span><div><small>Έχει επιστραφεί</small><b><AnimatedAmount value={selectedTotals.repaid} hidden={!privacyVisible}/></b></div></article>
              </div>
              <div className="lending-selected-note"><Info size={17}/><span>Οι κινήσεις και τα υπόλοιπα αφορούν αποκλειστικά το επιλεγμένο πρόσωπο. Τυχόν διαγραφή απαίτησης καταγράφεται ξεχωριστά.</span></div>
              {selectedPlan?<div className={!privacyVisible?"logic-note private-text":"logic-note"} data-confirmed-lending-plan role="note">
                <b>Επιβεβαιωμένο πρόγραμμα επιστροφής · {privacyVisible?money.format(selectedPlan.total):'•••••• €'}</b>
                <span>Πρώτη προγραμματισμένη ημερομηνία: {shortDate(selectedPlan.firstDueDate)} · {selectedPlan.installments} δόσεις. Πραγματικό υπόλοιπο σήμερα: {privacyVisible?money.format(selectedRow.outstanding):'•••••• €'}.</span>
                <small>Οι προγραμματισμένες δόσεις δεν είναι εισπράξεις. Κάθε επιστροφή καταχωρίζεται μόνο όταν πραγματοποιηθεί.</small>
                {onFinanceDurably?<div style={{marginTop:6}}><Button type="button" variant="secondary" disabled={lendingBusy} onClick={()=>{deletion.resetError();setDeletePlanPerson(selectedRow.person)}}><Trash2 size={14}/> Διαγραφή πλάνου</Button></div>:null}
              </div>:null}
            </>:<div className="empty-state empty-state--compact lending-selected-empty">Δεν υπάρχει ακόμη πρόσωπο με ιστορικό δανεικών.</div>}
          </section>

          <section className="panel surface-raised lending-quick-panel"><div className="panel-head"><div><span>Γρήγορες ενέργειες</span><small>Οι ενέργειες χρησιμοποιούν την υπάρχουσα λογική δανεικών και επιστροφών.</small></div></div><div className="lending-quick-actions"><Button type="button" variant="secondary" className="lending-quick-action repayment" disabled={!selectedRow||selectedRow.outstanding<=0} onClick={()=>selectedRow&&startForPerson('repayment',selectedRow.person)}><RotateCcw size={17}/> Νέα επιστροφή (Μου δίνει)</Button><Button type="button" variant="secondary" className="lending-quick-action lending" disabled={!selectedRow} onClick={()=>selectedRow&&startForPerson('lending',selectedRow.person)}><Plus size={17}/> Νέα κίνηση (Του δίνω)</Button>
    {onQuickAdd?<Button type="button" variant="secondary" className="lending-quick-action writeoff" disabled={!selectedRow||selectedRow.outstanding<=0} onClick={()=>selectedRow&&onQuickAdd({mode:'lending',action:'writeoff',person:selectedRow.person,amount:selectedRow.outstanding})}>Διαγραφή απαίτησης</Button>:null}
    {onSaveLendingPlan?<Button type="button" variant="secondary" className="lending-quick-action" disabled={!selectedRow||selectedRow.outstanding<=0} onClick={()=>setSettlementOpen(true)}>Πρόγραμμα επιστροφής</Button>:null}</div></section>
        </div>
      </section>

      <section className="panel surface-raised lending-selected-history">
        <div className="lending-history-head"><div><span>{allPeopleHistory?'Πλήρες ιστορικό':<>Κινήσεις{selectedRow?<>: <b className={!privacyVisible?'private-text':''}>{selectedRow.person}</b></>:null}</>}</span><small>{allPeopleHistory?'Όλα τα πρόσωπα, συμπεριλαμβανομένων των αρχειοθετημένων.':'Όλες οι καταγεγραμμένες κινήσεις για το επιλεγμένο πρόσωπο.'}</small></div><label><span className="sr-only">Φίλτρο κινήσεων</span><AppSelectInput wrapSelectedLabel aria-label="Φίλτρο κινήσεων" value={historyFilter} onChange={event=>setHistoryFilter(event.target.value as LendingHistoryFilter)}><option value="all">Όλες οι κινήσεις</option><option value="lent">Δανεικά προς άλλον</option><option value="repaid">Επιστροφές</option><option value="forgiven">Διαγραφές</option><option value="all-people" data-trigger-label="Όλα τα πρόσωπα">Πλήρες ιστορικό όλων των προσώπων</option></AppSelectInput></label></div>
        {(selectedRow||allPeopleHistory)&&filteredHistory.length?<><div className="semantic-table-wrap" tabIndex={0} role="region" aria-label="Πίνακας κινήσεων δανεικών"><table className="semantic-table lending-approved-table"><caption className="sr-only">Κινήσεις δανεικών{allPeopleHistory?' όλων των προσώπων':privacyVisible?` για ${selectedRow?.person??''}`:' για επιλεγμένο πρόσωπο'}</caption><thead><tr><th scope="col">Ημερομηνία</th><th scope="col">Περιγραφή</th><th scope="col">Τύπος</th><th scope="col" className="amount">Ποσό</th><th scope="col" className="amount">Υπόλοιπο</th><th scope="col">Λογαριασμός</th>{hasRowActions?<th scope="col" className="actions">Ενέργειες</th>:null}</tr></thead><tbody data-content-entrance="table">{(allPeopleHistory?mobileHistory:filteredHistory).map(row=><tr key={row.id}><td>{shortDate(row.date)}</td><td data-column="description">{allPeopleHistory?<b className={!privacyVisible?'private-text':''}>{row.person} · </b>:null}<span className={!privacyVisible?'private-text':''}>{row.note}</span></td><td><span className={`receivable-action ${row.action}`}>{row.action==='lent'?'Του δίνω':row.action==='repaid'?'Μου δίνει':'Διαγραφή'}</span></td><td className={`amount ${row.action==='repaid'?'positive':''}`}><StaticAmount value={row.action==='lent'?row.amount:-row.amount} hidden={!privacyVisible}/></td><td className="amount"><StaticAmount value={row.runningOutstanding} hidden={!privacyVisible}/></td><td>{row.accountId?accountDisplayName(data,row.accountId):'Ιστορικό'}</td>{hasRowActions?<td className="actions">{renderHistoryActions(row)??'—'}</td>:null}</tr>)}</tbody></table></div><div className="lending-history-summary">{filteredHistory.length} {filteredHistory.length===1?'κίνηση':'κινήσεις'} · {allPeopleHistory?'Συνολική απαίτηση':'Υπόλοιπο'}: <b><AnimatedAmount value={allPeopleHistory?total:selectedRow?.outstanding??0} hidden={!privacyVisible}/></b></div>{allPeopleHistory&&history.length>mobileHistory.length?<Button type="button" variant="secondary" onClick={()=>setMobileHistoryLimit(limit=>limit+20)}>Προβολή περισσότερων · {history.length-mobileHistory.length} ακόμη</Button>:null}</>:<div className="empty-state empty-state--compact lending-history-empty">Δεν υπάρχουν κινήσεις για το επιλεγμένο φίλτρο.</div>}
      </section>
    </div>

    <PageHeader className="lending-mobile-only" eyebrow="ΔΑΝΕΙΚΑ / ΟΦΕΙΛΕΣ" title="Δανεικά / Οφειλές" description={<p>Πλήρες ιστορικό για όσα πλήρωσες για άλλους και όσα σου επέστρεψαν. Δεν θεωρούνται προσωπικό έξοδο όσο παραμένουν απαίτηση.</p>} actions={<><Button variant="secondary" type="button" className="privacy-toggle" aria-pressed={privacyVisible} onClick={()=>onPrivacyVisibleChange(!privacyVisible)}>{privacyVisible?<EyeOff size={17}/>:<Eye size={17}/>} {privacyVisible?'Απόκρυψη στοιχείων':'Εμφάνιση στοιχείων'}</Button><Button variant="primary" type="button" onClick={()=>start('lending')}><HandCoins size={17}/> Νέα κίνηση</Button></>}/>
    <section className="credit-hero receivable-hero surface-raised lending-mobile-only"><div><span>Συνολικά προς είσπραξη</span><b><AnimatedAmount value={total} hidden={!privacyVisible}/></b><small>{rows.length} πρόσωπα με ιστορικό</small></div><HandCoins size={54}/></section>
    <div className="lending-mobile-only lending-people-filters">{archiveViewControl}{hideSettledControl}<AppInputShell className="lending-people-search" leading={<Search size={17}/>}><AppTextInput aria-label="Αναζήτηση ατόμου" value={peopleQuery} onChange={event=>setPeopleQuery(event.target.value)} placeholder="Αναζήτηση ατόμου…"/></AppInputShell></div>
    <section className="receivable-person-grid lending-mobile-only" data-content-entrance="grid" tabIndex={0} aria-label="Άτομα με δανεικά">{!filteredPeople.length?<p className="empty-state">Δεν υπάρχουν πρόσωπα σε αυτή τη λίστα.</p>:null}{filteredPeople.map(row=><article className="panel surface-raised" tabIndex={-1} key={row.person}><div className="loan-title"><span className="account-mark"><UserRound/></span><div><h3 className={!privacyVisible?'private-text':''}>{row.person}</h3><small>{row.events} καταγεγραμμένες κινήσεις</small></div><b className={row.outstanding>0?'positive':''}><AnimatedAmount value={row.outstanding} hidden={!privacyVisible}/></b></div><div className="receivable-person-actions"><span>{row.outstanding>0?'Εκκρεμεί':'Εξοφλημένο'}</span>{onFinanceDurably?archiveAction(row.person):null}<Button variant="ghost" type="button" onClick={()=>startForPerson('lending',row.person)}><Plus size={14}/> Νέο</Button>{row.outstanding>0?<Button variant="ghost" type="button" onClick={()=>startForPerson('repayment',row.person)}><RotateCcw size={14}/> Επιστροφή</Button>:null}
    {row.outstanding>0&&onQuickAdd?<Button variant="ghost" type="button" onClick={()=>onQuickAdd({mode:'lending',action:'writeoff',person:row.person,amount:row.outstanding})}>Διαγραφή απαίτησης</Button>:null}
{row.outstanding>0&&onSaveLendingPlan?<Button variant="ghost" type="button" onClick={()=>{setSelectedPerson(row.person);setSettlementOpen(true)}}>Πρόγραμμα επιστροφής</Button>:null}</div>
{(data.state.lendingPlans??[]).some(plan=>plan.person===row.person)?<small className={!privacyVisible?'private-text':''}>Υπάρχει επιβεβαιωμένο πρόγραμμα επιστροφής · δεν έχει καταχωριστεί αυτόματη είσπραξη.</small>:null}</article>)}</section>
    <section className="panel surface-raised lending-mobile-only"><div className="panel-head"><div><span>Πλήρες ιστορικό</span><small>Ημερομηνία, πρόσωπο, ενέργεια, ποσό και τρέχουσα οφειλή μετά από κάθε κίνηση.</small></div></div>{history.length?<div className="mobile-lending-history" role="list" aria-label="Πλήρες ιστορικό δανεικών και επιστροφών">{mobileHistory.map(row=><article className="mobile-lending-history-row" role="listitem" key={row.id}><div className="mobile-lending-history-head"><div><b className={!privacyVisible?'private-text':''}>{row.person}</b><small>{shortDate(row.date)}</small></div><strong className={row.action==='repaid'?'positive':''}><StaticAmount value={row.action==='lent'?row.amount:-row.amount} hidden={!privacyVisible}/></strong></div><div className="mobile-lending-history-meta"><span className={`receivable-action ${row.action}`}>{row.action==='lent'?'Πλήρωσα για άλλον':row.action==='repaid'?'Μου επέστρεψαν':'Χάρισμα'}</span><span>{row.accountId?accountDisplayName(data,row.accountId):'Ιστορικό'}</span></div>{row.note?<p className={!privacyVisible?'private-text':''}>{row.note}</p>:null}<div className="mobile-lending-history-balance"><span>Υπόλοιπο μετά την κίνηση</span><b><StaticAmount value={row.runningOutstanding} hidden={!privacyVisible}/></b></div>{renderHistoryActions(row)}</article>)}</div>:<div className="empty-state">Δεν υπάρχει ιστορικό δανεικών.</div>}{history.length>mobileHistory.length?<Button type="button" variant="secondary" className="mobile-lending-history-more" onClick={()=>setMobileHistoryLimit(limit=>limit+20)}>Προβολή περισσότερων · {history.length-mobileHistory.length} ακόμη</Button>:null}</section>

    {open?<div className="editor-backdrop" onMouseDown={close}><section ref={modalRef} className="panel surface-raised editor-dialog lending-dialog" role="dialog" aria-modal="true" aria-labelledby="lending-dialog-title" aria-describedby={error?'lending-dialog-error':undefined} tabIndex={-1} onMouseDown={e=>e.stopPropagation()}><div className="panel-head"><div><span id="lending-dialog-title">{kind==='lending'?'Πλήρωσα για άλλον':'Μου επέστρεψαν'}</span><small>{kind==='lending'?'Αυξάνει όσα σου χρωστά το πρόσωπο. Η ημερομηνία επιστροφής είναι προαιρετική και χρησιμοποιείται μόνο για υπενθυμίσεις.':'Μειώνει την οφειλή και αυξάνει τον επιλεγμένο λογαριασμό.'}</small></div><IconButton type="button" aria-label="Κλείσιμο κίνησης δανεικών" onClick={close}><X/></IconButton></div><div className="settings-form editor-grid"><div className="lending-person-field"><label><span>Πρόσωπο</span><AppTextInput data-autofocus="true" value={person} onChange={e=>setPerson(e.target.value)} placeholder="Όνομα" aria-autocomplete="list" aria-controls={knownPeople.length?'known-people-options':undefined} invalid={Boolean(error)} aria-describedby={error?'lending-dialog-error':undefined}/></label>{knownPeople.length?<div id="known-people-options" className="known-people-suggestions" role="listbox" aria-label="Γνωστά πρόσωπα">{knownPeople.map(row=><button type="button" role="option" aria-selected={row.person===person} key={row.person} onClick={()=>setPerson(row.person)}>{row.person}{kind==='repayment'?<small>{money.format(row.outstanding)}</small>:null}</button>)}</div>:null}</div><label><span>Ποσό</span><MoneyInput value={amount} onValueChange={setAmount} placeholder="0,00" invalid={Boolean(error)} aria-describedby={error?'lending-dialog-error':undefined}/></label><label><span>Ημερομηνία</span><AppDateInput value={date} onChange={e=>{setDate(e.target.value);if(expectedReturnDate&&expectedReturnDate<e.target.value)setExpectedReturnDate('')}}/></label><label><span>{kind==='lending'?'Πληρωμή από':'Επιστροφή σε'}</span><AppSelectInput value={account} onChange={e=>setAccount(e.target.value)}>{accounts.map(item=><option key={item.id} value={item.id}>{accountDisplayName(data,item.id)}</option>)}</AppSelectInput></label>{kind==='lending'?<label><span>Αναμενόμενη επιστροφή <em>προαιρετικό</em></span><AppDateInput value={expectedReturnDate} min={date} onChange={e=>setExpectedReturnDate(e.target.value)}/></label>:null}<label className="wide"><span>Σχόλιο <em>προαιρετικό</em></span><AppTextInput value={note} onChange={e=>setNote(e.target.value)}/></label></div>{error?<FormError id="lending-dialog-error">{error}</FormError>:null}<div className="editor-actions"><Button variant="secondary" type="button" onClick={close}>Ακύρωση</Button><Button variant="primary" type="button" onClick={submit}>Καταχώριση</Button></div></section></div>:null}
    {settlementOpen&&selectedRow&&onSaveLendingPlan?<LendingSettlementDialog
      key={selectedRow.person} data={data} person={selectedRow.person} asOf={asOf}
      onSave={onSaveLendingPlan} onClose={()=>setSettlementOpen(false)}/>:null}
    {renameOpen&&selectedRow?<div className="editor-backdrop" onMouseDown={()=>{if(!lendingBusy)setRenameOpen(false)}}><section ref={renameRef} className="panel surface-raised editor-dialog" role="dialog" aria-modal="true" aria-labelledby="lending-rename-title" tabIndex={-1} onMouseDown={e=>e.stopPropagation()}><div className="panel-head"><div><span id="lending-rename-title">Μετονομασία προσώπου</span><small>Ενημερώνει το όνομα σε όλες τις κινήσεις δανεικών αυτού του προσώπου.</small></div><IconButton type="button" aria-label="Κλείσιμο μετονομασίας" disabled={lendingBusy} onClick={()=>setRenameOpen(false)}><X/></IconButton></div><div className="settings-form editor-grid"><label className="wide"><span>Νέο όνομα</span><AppTextInput data-autofocus="true" value={renameValue} onChange={e=>{setRenameValue(e.target.value);if(renameError)setRenameError('')}} invalid={Boolean(renameError)}/></label></div>{renameError?<FormError id="lending-rename-error">{renameError}</FormError>:null}<div className="editor-actions"><Button type="button" variant="secondary" disabled={lendingBusy} onClick={()=>setRenameOpen(false)}>Ακύρωση</Button><Button type="button" variant="primary" disabled={lendingBusy} onClick={()=>void submitRename()}>Αποθήκευση</Button></div></section></div>:null}
    <ConfirmDialog open={Boolean(archiveTarget)} title={archiveTarget?.archived?'Αρχειοθέτηση προσώπου;':'Επαναφορά προσώπου;'} description={archiveTarget?.archived?'Το πρόσωπο θα αφαιρεθεί από την ενεργή λίστα και θα παραμένει στο αρχείο. Τυχόν οφειλές, υπενθυμίσεις, προγράμματα και ιστορικό δεν αλλάζουν.':'Το πρόσωπο θα εμφανίζεται ξανά στην ενεργή λίστα. Το οικονομικό ιστορικό δεν αλλάζει.'} confirmLabel={archiveTarget?.archived?'Αρχειοθέτηση':'Επαναφορά'} busy={lendingBusy} error={archiveError} onConfirm={()=>void confirmArchive()} onCancel={()=>{if(!archiveMutation.current){setArchiveTarget(null);setArchiveError('')}}}/>
    <ConfirmDialog open={Boolean(deletePlanPerson)} title="Διαγραφή προγράμματος επιστροφής;" description="Αφαιρεί μόνο το ενδεικτικό πρόγραμμα δόσεων. Οι πραγματικές κινήσεις δανεικών παραμένουν ανέπαφες." confirmLabel="Διαγραφή πλάνου" tone="destructive" busy={lendingBusy||deletion.busy} error={deletion.error} confirmDisabled={deletion.unverified} onConfirm={()=>void confirmDeletePlan()} onCancel={()=>{if(!lendingBusy&&!deletion.busy){setDeletePlanPerson(null);deletion.resetError()}}}/>
    <ConfirmDialog open={Boolean(deleteEventId)} title="Διαγραφή κίνησης δανεικών;" description={'Η κίνηση θα διαγραφεί και το υπόλοιπο απαίτησης θα υπολογιστεί ξανά.'+(deleteEventId?.impact??'')} confirmLabel="Διαγραφή" tone="destructive" busy={lendingBusy||deletion.busy} error={deletion.error} confirmDisabled={deletion.unverified} onConfirm={()=>void confirmDeleteEvent()} onCancel={()=>{if(!lendingBusy&&!deletion.busy){setDeleteEventId(null);deletion.resetError()}}}/>
  </div>;
}
