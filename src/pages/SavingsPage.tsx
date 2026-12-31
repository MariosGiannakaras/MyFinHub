import { ArrowRight, BanknoteArrowDown, Pencil, PiggyBank, Plus, Repeat2, Sparkles, Trash2, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatedAmount } from '../components/AnimatedAmount';
import { AppDateInput } from '../components/AppDateInput';
import { AppSelectInput } from '../components/AppSelectInput';
import { AppTextInput } from '../components/AppTextInput';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { MoneyVisibilityToggle } from '../components/MoneyVisibilityToggle';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { reviewEventDeletion, type EventDeletionReview } from '../lib/eventDeletionImpact';
import { FormError } from '../components/FormError';
import { IconButton } from '../components/IconButton';
import { Tooltip } from '../components/Tooltip';
import { MoneyInput } from '../components/MoneyInput';
import { SavingsGoalProjectionPanel } from '../components/SavingsGoalProjectionPanel';
import type { QuickActionContext } from '../components/ContextualQuickAdd';
import type { QuickPrefill } from '../components/QuickAdd';
import { useModalFocus } from '../hooks/useModalFocus';
import { accountBalances, createEvent } from '../lib/domain';
import { calendarMonthRange, dateOnlyToUtcDate, monthOnlyToUtcDate } from '../lib/dateOnly';
import { financeAccountChoices, isSavingsAccount, isSavingContributionSource } from '../lib/accountSelection';
import { defaultSavingContributionPair, savingContributionDraftError } from '../lib/ledgerFoundations';
import { money, shortDate } from '../lib/format';
import { parseMoneyInputAmount, parsePercentageInput } from '../lib/moneyInput';
import { formatFinanceAxisEuro, zeroAnchoredFinanceAxis } from '../lib/financeChartAxis';
import { SAVING_SOURCE_LABELS, operationalMonthlyFlow, savingsBreakdown, savingsHistoryPresentation } from '../lib/savings';
import { reportingPeriodEndDate } from '../lib/reportingPeriod';
import { savingsGoalBalance, savingsGoalProgress, validSavingsGoalDeadline } from '../lib/savingsGoals';
import { accountDisplayName, ratioPercent } from '../lib/ui';
import { userErrorMessage } from '../lib/userMessage';
import type { EventKind, FinanceData, FinanceEvent, SavingSource, SavingsGoal } from '../types';
import './SavingsCompletion.css';

const ACTIONS:Array<{source:SavingSource;title:string;description:string;icon:typeof PiggyBank}>=[
  {source:'pay_and_save',title:'Pay & Save',description:'Στρογγυλοποίηση αγοράς που μεταφέρεται στην αποταμίευση.',icon:Sparkles},
  {source:'manual_transfer',title:'Μεταφορά στην άκρη',description:'Χειροκίνητη μεταφορά ποσού από λογαριασμό προς τον αποταμιευτικό.',icon:Repeat2},
  {source:'cash_offset',title:'Σύνθετη αποταμίευση',description:'Η συμφωνημένη κίνηση μετρητών και ψηφιακής μεταφοράς ως μία ενέργεια, χωρίς διπλομέτρηση.',icon:BanknoteArrowDown},
];

type SavingsQuickContext=Omit<Extract<QuickActionContext,{mode:'savings'}>,'token'>;

const goalFieldLabels={balance:'Κοινό υπόλοιπο',target:'Στόχος',deadline:'Προθεσμία'};
function goalField(surface:'desktop'|'mobile',field:keyof typeof goalFieldLabels,value:string){
  const Tag=field==='deadline'?'span':'strong';
  return <Tag data-goal-field={field}><span className={surface==='desktop'?'sr-only':'savings-goal-label'}>{goalFieldLabels[field]}: </span><span data-goal-value>{value}</span></Tag>;
}

export function SavingsPage({data,month,asOf,privacyVisible,onPrivacyVisibleChange,onCreate,onQuickAdd,onOpenGeneric,onEditEvent,onDeleteEvent,onSavingsTargetChange,onUpsertGoal,onDeleteGoal}:{data:FinanceData;month:string;asOf:string;privacyVisible:boolean;onPrivacyVisibleChange:(visible:boolean)=>void;onCreate:(event:FinanceEvent)=>Promise<void>;onQuickAdd?:(context:SavingsQuickContext)=>void;onOpenGeneric?:(kind:EventKind,prefill:QuickPrefill)=>void;onEditEvent?:(id:string)=>void;onDeleteEvent?:(id:string,expected:EventDeletionReview)=>Promise<void>;onSavingsTargetChange:(rate:number)=>Promise<void>;onUpsertGoal:(goal:SavingsGoal)=>Promise<void>;onDeleteGoal:(id:string)=>Promise<void>}){
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  const privacyPercent=(value:number|null)=>!privacyVisible?'•••%':value===null?'—':`${Math.round(value)}%`;
  const periodEndDate=reportingPeriodEndDate(month,asOf);
  const balances=accountBalances(data,periodEndDate);
  const flow=operationalMonthlyFlow(data,month,asOf);
  const breakdown=savingsBreakdown(data,month,asOf);
  const target=data.state.settings.savingsTargetRate??.2;
  const rate=flow.income>0?flow.saving/flow.income:null;
  const progress=rate===null?null:ratioPercent(rate,target);
  const visibleProgress=privacyVisible?progress:null;
  const accountChoices=financeAccountChoices(data);const accounts=accountChoices.accounts;
  const savingsAccounts=accounts.filter(isSavingsAccount);
  const sourceAccounts=accounts.filter(isSavingContributionSource);
  const defaultFrom=defaultSavingContributionPair(data).from;
  const defaultTo=accountChoices.dashboardSavings?.id??accountChoices.savings?.id??'';
  const sourceName=defaultFrom?accountDisplayName(data,defaultFrom):'Δεν έχει οριστεί';
  const savingsName=defaultTo?accountDisplayName(data,defaultTo):'Δεν έχει οριστεί';
  const savingsBalance=savingsGoalBalance(data,periodEndDate);
  const goals=data.state.savingsGoals??[];
  const combinedGoalTargets=goals.reduce((sum,goal)=>sum+goal.targetAmount,0);
  const combinedGoalGap=Math.max(0,combinedGoalTargets-savingsBalance);
  const monthRange=calendarMonthRange(month);
  const selectedMonthIsCurrent=month===asOf.slice(0,7);
  const selectedMonthLabel=(()=>{const text=new Intl.DateTimeFormat('el-GR',{month:'long',year:'numeric',timeZone:'UTC'}).format(monthOnlyToUtcDate(month)!);return text.charAt(0).toUpperCase()+text.slice(1)})();
  const selectedPeriodHeading=selectedMonthIsCurrent?'Αυτός ο μήνας':selectedMonthLabel;
  const daysInMonth=Number(monthRange.end.slice(8,10));
  const rawTrendDays=[1,8,15,22,daysInMonth];
  const trendDays=rawTrendDays.filter((day,index)=>rawTrendDays.indexOf(day)===index).sort((a,b)=>a-b);
  const targetTotal=target>0&&flow.income>0?flow.income*target:0;
  const actualSeries=trendDays.map(day=>breakdown.rows.reduce((sum,row)=>sum+(Number(row.date.slice(8,10))<=day?row.amount:0),0));
  const targetSeries=trendDays.map(day=>targetTotal*(day/daysInMonth));
  const trendAxis=zeroAnchoredFinanceAxis([targetTotal,flow.saving,...actualSeries,...targetSeries]);
  const trendLabelGutter=Math.min(260,Math.max(60,...trendAxis.ticks.map(tick=>formatFinanceAxisEuro(tick).length*10+10)));
  const trendY=(value:number)=>145-trendAxis.ratio(value)*112;
  const trendZeroY=trendY(0);
  const trendPoint=(value:number,index:number)=>{
    const x=trendLabelGutter+(trendDays.length===1?0:(index/(trendDays.length-1))*(442-trendLabelGutter));
    const y=trendY(value);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const actualPoints=actualSeries.map(trendPoint).join(' ');
  const targetPoints=targetSeries.map(trendPoint).join(' ');
  const goalProgress=ratioPercent(flow.saving,targetTotal);
  const goalDeadline=new Intl.DateTimeFormat('el-GR',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(dateOnlyToUtcDate(monthRange.end)!);
  const trendMonthLabel=new Intl.DateTimeFormat('el-GR',{month:'short',timeZone:'UTC'}).format(monthOnlyToUtcDate(month)!);
  const recent=breakdown.rows[0]??null;
  const recentPresentation=recent?savingsHistoryPresentation(recent):null;
  const [open,setOpen]=useState(false);
  const [source,setSource]=useState<SavingSource>('manual_transfer');
  const [amount,setAmount]=useState('');
  const [date,setDate]=useState(asOf);
  const [from,setFrom]=useState(defaultFrom);
  const [to,setTo]=useState(defaultTo);
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const [entryBusy,setEntryBusy]=useState(false);
  const entrySavingRef=useRef(false);
  const [targetEditing,setTargetEditing]=useState(false);
  const [targetText,setTargetText]=useState(String(Number((target*100).toPrecision(15))));
  const [targetError,setTargetError]=useState('');
  const [targetBusy,setTargetBusy]=useState(false);
  const targetSavingRef=useRef(false);
  const [goalEdit,setGoalEdit]=useState<SavingsGoal|null>(null);
  const [goalAmountText,setGoalAmountText]=useState('');
  const [goalError,setGoalError]=useState('');
  const [goalErrorField,setGoalErrorField]=useState<'name'|'amount'|'deadline'|null>(null);
  const [goalEditorIntent,setGoalEditorIntent]=useState<'create'|'edit'>('create');
  const [goalBusy,setGoalBusy]=useState(false);
  const goalSavingRef=useRef(false);
  const [deleteGoalError,setDeleteGoalError]=useState('');
  const [deleteGoalTarget,setDeleteGoalTarget]=useState<SavingsGoal|null>(null);
  const [deleteSavingEventId,setDeleteSavingEventId]=useState<EventDeletionReview|null>(null);
  const deletion=useDurableConfirmation();
  const savingActionBusy=deletion.busy;
  const [savingHistoryLimit,setSavingHistoryLimit]=useState(24);
  const [goalLimit,setGoalLimit]=useState(12);
  const [projectionGoalId,setProjectionGoalId]=useState<string|null>(null);
  const projectionRevealSurface=useRef<'desktop'|'mobile'|null>(null);
  useEffect(()=>{
    const surface=projectionRevealSurface.current;
    projectionRevealSurface.current=null;
    if(surface&&projectionGoalId){
      const heading=document.getElementById(`savings-goal-projection-${surface}-title`);
      if(heading?.getClientRects().length)heading.scrollIntoView({block:'center',behavior:'instant'});
    }
  },[projectionGoalId]);
  const modalRef=useModalFocus<HTMLElement>(open,'[data-autofocus="true"]',()=>{if(!entrySavingRef.current)setOpen(false)});
  const goalModalRef=useModalFocus<HTMLElement>(Boolean(goalEdit),'[data-goal-autofocus="true"]',()=>{if(!goalSavingRef.current)setGoalEdit(null)});

  useEffect(()=>{if(!targetEditing)setTargetText(String(Number((target*100).toPrecision(15))))},[target,targetEditing]);

  const startTargetEdit=()=>{setTargetText(String(Number((target*100).toPrecision(15))));setTargetError('');setTargetEditing(true)};
  const cancelTargetEdit=()=>{if(targetSavingRef.current)return;setTargetText(String(Number((target*100).toPrecision(15))));setTargetError('');setTargetEditing(false)};
  const saveTarget=async()=>{
    if(targetSavingRef.current)return;
    const numeric=parsePercentageInput(targetText);
    if(numeric===null){setTargetError('Βάλε ποσοστό από 0 έως 100.');return}
    targetSavingRef.current=true;setTargetBusy(true);setTargetError('');
    try{
      await onSavingsTargetChange(numeric/100);
      setTargetEditing(false);
    }catch(error){setTargetError(userErrorMessage(error,'Δεν μπορέσαμε να αποθηκεύσουμε τον στόχο αποταμίευσης. Δοκίμασε ξανά.'))}
    finally{targetSavingRef.current=false;setTargetBusy(false)}
  };
  const renderTargetEditor=(surface:'desktop'|'mobile')=>targetEditing?<div className="settings-form savings-target-editor" data-savings-target-editor={surface}>
    <label><span>Στόχος αποταμίευσης %</span><AppTextInput disabled={targetBusy} inputMode="decimal" value={targetText} onChange={event=>setTargetText(event.target.value)} aria-invalid={Boolean(targetError&&parsePercentageInput(targetText)===null)} aria-describedby={targetError?`savings-target-error-${surface}`:undefined} /></label>
    {targetError?<FormError id={`savings-target-error-${surface}`}>{targetError}</FormError>:null}
    <div className="editor-actions"><Button type="button" variant="secondary" disabled={targetBusy} onClick={cancelTargetEdit}>Ακύρωση</Button><Button type="button" variant="primary" disabled={targetBusy} onClick={()=>void saveTarget()}>{targetBusy?'Αποθήκευση…':'Αποθήκευση στόχου'}</Button></div>
  </div>:null;

  const clearGoalError=()=>{setGoalError('');setGoalErrorField(null)};
  const reportGoalFieldError=(field:'name'|'amount'|'deadline',message:string)=>{
    setGoalErrorField(field);setGoalError(message);
    goalModalRef.current?.querySelector<HTMLInputElement>(`[data-goal-field-input="${field}"]`)?.focus();
  };
  const startGoal=(goal?:SavingsGoal)=>{
    setGoalEditorIntent(goal?'edit':'create');
    const now=new Date().toISOString();
    const next=goal?{...goal}:{id:`savings-goal-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,name:'',targetAmount:0,targetDate:null,createdAt:now,updatedAt:now};
    setGoalEdit(next);
    setGoalAmountText(goal?String(goal.targetAmount):'');
    clearGoalError();
  };
  const closeGoal=()=>{if(goalSavingRef.current)return;setGoalEdit(null);setGoalAmountText('');clearGoalError()};
  const saveGoal=async()=>{
    if(!goalEdit||goalSavingRef.current)return;
    const name=goalEdit.name.trim();
    const priorGoal=goals.find(goal=>goal.id===goalEdit.id);
    const targetAmount=priorGoal&&goalAmountText===String(priorGoal.targetAmount)?priorGoal.targetAmount:parseMoneyInputAmount(goalAmountText);
    if(!name){reportGoalFieldError('name','Δώσε ένα όνομα στον στόχο.');return}
    if(targetAmount===null||!Number.isFinite(targetAmount)||targetAmount<=0){reportGoalFieldError('amount','Συμπλήρωσε έγκυρο θετικό ποσό στόχου σε ευρώ και λεπτά.');return}
    if(!validSavingsGoalDeadline(goalEdit.targetDate,asOf,priorGoal?.targetDate)){reportGoalFieldError('deadline','Διάλεξε έγκυρη προθεσμία που δεν είναι πριν από σήμερα.');return}
    goalSavingRef.current=true;setGoalBusy(true);clearGoalError();
    try{
      await onUpsertGoal({...goalEdit,name,targetAmount,targetDate:goalEdit.targetDate||null,updatedAt:new Date().toISOString()});
      setGoalEdit(null);setGoalAmountText('');
    }catch(error){setGoalError(userErrorMessage(error,'Δεν μπορέσαμε να αποθηκεύσουμε τον προσωπικό στόχο. Δοκίμασε ξανά.'))}
    finally{goalSavingRef.current=false;setGoalBusy(false)}
  };
  const confirmGoalDelete=async()=>{
    if(!deleteGoalTarget||goalSavingRef.current)return;
    goalSavingRef.current=true;setGoalBusy(true);setDeleteGoalError('');
    try{await onDeleteGoal(deleteGoalTarget.id);setDeleteGoalTarget(null)}
    catch(error){setDeleteGoalError(userErrorMessage(error,'Δεν μπορέσαμε να διαγράψουμε τον στόχο. Δοκίμασε ξανά.'))}
    finally{goalSavingRef.current=false;setGoalBusy(false)}
  };
  const goalRows=goals.map(goal=>({goal,progress:savingsGoalProgress(goal,savingsBalance)}));
  const visibleGoalRows=goalRows.slice(0,goalLimit);
  const projectionGoal=goals.find(goal=>goal.id===projectionGoalId)||null;
  const renderGoals=(surface:'desktop'|'mobile')=><section className={`panel surface-raised savings-goals savings-goals-${surface}`} aria-labelledby={`savings-goals-title-${surface}`}>
    <div className="panel-head"><div><span id={`savings-goals-title-${surface}`}>Στόχοι αποταμίευσης</span><small>Όλοι οι προσωπικοί στόχοι συγκρίνονται με το ίδιο κοινό υπόλοιπο αποταμίευσης. Τα χρήματα δεν δεσμεύονται αποκλειστικά σε κάποιον στόχο.</small></div><Button type="button" variant="secondary" disabled={goalBusy} onClick={()=>startGoal()}><Plus size={15}/> Νέος στόχος</Button></div>
    {goals.length>1&&combinedGoalGap>.005?<p className="logic-note compact" role="note" data-shared-goal-gap>Οι {goals.length} προσωπικοί στόχοι αθροίζονται σε {privacyMoney(combinedGoalTargets)}, ενώ το κοινό αποταμιευτικό υπόλοιπο είναι {privacyMoney(savingsBalance)}. Η διαφορά {privacyMoney(combinedGoalGap)} δεν έχει αποταμιευτεί ακόμη. Η ατομική πρόοδος κάθε στόχου δεν σημαίνει ότι τα ίδια χρήματα έχουν δεσμευτεί πολλές φορές.</p>:null}
    <div className="savings-goals-head"><span>Στόχος</span><span>Πρόοδος</span><span>Κοινό υπόλοιπο</span><span>Ποσό στόχου</span><span>Προθεσμία</span></div>
    <div className="savings-goal-row supported"><div className="savings-goal-identity"><span className="savings-goal-icon"><PiggyBank/></span><span><b>Μηνιαίος ρυθμός αποταμίευσης</b><small>{target>0?`${Math.round(target*100)}% των πραγματικών εσόδων`:'Δεν έχει οριστεί ποσοστιαίος στόχος'} · Αποταμίευση μήνα: {privacyMoney(flow.saving)}</small></span></div><div className="savings-goal-progress"><span aria-hidden="true">{privacyVisible&&goalProgress!==null?<i style={{width:`${goalProgress}%`}}/>:null}</span><b>{privacyPercent(goalProgress)}</b></div>{goalField(surface,'balance',privacyMoney(savingsBalance))}{goalField(surface,'target',targetTotal>0?privacyMoney(targetTotal):'—')}{goalField(surface,'deadline',goalDeadline)}</div>
    {goalRows.length?visibleGoalRows.map(({goal,progress:personalProgress})=><div className="savings-goal-row personal" key={goal.id}><div className="savings-goal-identity"><span className="savings-goal-icon"><PiggyBank/></span><span><b>{goal.name}</b><small><Button type="button" variant="ghost" className="savings-goal-inline-action" disabled={goalBusy} onClick={()=>startGoal(goal)}>Επεξεργασία</Button><Button type="button" variant="ghost" className="savings-goal-inline-action danger" disabled={goalBusy} onClick={()=>{setDeleteGoalError('');setDeleteGoalTarget(goal)}}>Διαγραφή</Button>
    <Button type="button" variant="ghost" className="savings-goal-inline-action" aria-expanded={projectionGoalId===goal.id} aria-controls={`savings-goal-projection-${surface}`} onClick={()=>{projectionRevealSurface.current=projectionGoalId===goal.id?null:surface;setProjectionGoalId(id=>id===goal.id?null:goal.id)}}>
      {projectionGoalId===goal.id?'Κλείσιμο προβολής':'Προβολή στόχου'}
    </Button></small></span></div><div className="savings-goal-progress"><span aria-hidden="true">{privacyVisible?<i style={{width:`${personalProgress}%`}}/>:null}</span><b>{privacyPercent(personalProgress)}</b></div>{goalField(surface,'balance',privacyMoney(savingsBalance))}{goalField(surface,'target',privacyMoney(goal.targetAmount))}{goalField(surface,'deadline',goal.targetDate?shortDate(goal.targetDate):'Χωρίς προθεσμία')}</div>):<div className="empty-state empty-state--compact savings-goals-empty"><b>Δεν έχεις προσωπικό στόχο.</b>{' '}<span>Το κοινό υπόλοιπο αποταμίευσης είναι {privacyMoney(savingsBalance)} και δεν ανήκει σε κάποιον στόχο. Πρόσθεσε στόχο ποσού μόνο αν θέλεις να παρακολουθείς την πρόοδό σου.</span></div>}{goalRows.length>visibleGoalRows.length?<Button type="button" variant="secondary" className="savings-goals-more" disabled={goalBusy} onClick={()=>setGoalLimit(limit=>limit+12)}>Προβολή περισσότερων · {goalRows.length-visibleGoalRows.length} ακόμη</Button>:null}
    {projectionGoal?<SavingsGoalProjectionPanel privacyVisible={privacyVisible} id={`savings-goal-projection-${surface}`} key={projectionGoal.id} data={data} goal={projectionGoal} asOf={periodEndDate} onClose={()=>setProjectionGoalId(null)}/>:null}
  </section>;

  const start=(next:SavingSource)=>{
    if(next==='manual_transfer'&&onQuickAdd){
      onQuickAdd({mode:'savings',fromAccountId:defaultFrom,toAccountId:defaultTo,note:'',savingSource:'manual_transfer'});
      return;
    }
    setSource(next);
    setAmount('');
    setDate(asOf);
    setFrom(defaultFrom);
    setTo(defaultTo);
    setNote('');
    setError('');
    setOpen(true);
  };
  const close=()=>{if(entrySavingRef.current)return;setOpen(false);setError('')};
  const submit=async()=>{
    if(entrySavingRef.current)return;
    const numeric=parseMoneyInputAmount(amount);
    if(numeric===null||numeric<=0){setError('Έλεγξε το ποσό αποταμίευσης — πρέπει να είναι μεγαλύτερο από μηδέν, σε ευρώ και λεπτά.');return}
    if(!sourceAccounts.some(account=>account.id===from)){setError(sourceAccounts.length?'Ο λογαριασμός προέλευσης δεν είναι πλέον διαθέσιμος. Επίλεξε έναν από τους διαθέσιμους λογαριασμούς.':'Δεν υπάρχει διαθέσιμος λογαριασμός προέλευσης για αυτή την αποταμίευση.');return}
    if(!savingsAccounts.some(account=>account.id===to)){setError(savingsAccounts.length?'Ο λογαριασμός αποταμίευσης δεν είναι πλέον διαθέσιμος. Επίλεξε έναν από τους διαθέσιμους αποταμιευτικούς λογαριασμούς.':'Δεν υπάρχει διαθέσιμος λογαριασμός αποταμίευσης. Πρόσθεσε ή ενεργοποίησε έναν και δοκίμασε ξανά.');return}
    if(from===to){setError('Επίλεξε διαφορετικό λογαριασμό προέλευσης και αποταμίευσης.');return}
    const savingError=savingContributionDraftError(data,{fromAccountId:from,toAccountId:to,amount:numeric});
    if(savingError){setError(savingError);return}
    try{
      const event=createEvent({kind:'saving_cash_offset',date,amount:numeric,note:note.trim()||SAVING_SOURCE_LABELS[source],fromAccountId:from,toAccountId:to});
      event.savingSource=source;
      entrySavingRef.current=true;setEntryBusy(true);setError('');
      await onCreate(event);
      setOpen(false);
    }catch(e){setError(userErrorMessage(e,'Δεν μπορέσαμε να καταχωρίσουμε την αποταμίευση. Έλεγξε τα στοιχεία και δοκίμασε ξανά.'))}
    finally{entrySavingRef.current=false;setEntryBusy(false)}
  };

  const actionGrid=<div className="savings-action-grid" data-content-entrance="grid">{ACTIONS.map(action=>{const Icon=action.icon;return <button type="button" className="panel surface-raised savings-action" data-saving-source={action.source} key={action.source} aria-label={`Νέα αποταμίευση: ${action.title}`} onClick={()=>start(action.source)}><span className="savings-action-icon"><Icon aria-hidden="true"/></span><div><b>{action.title}</b><small>{action.description}</small></div><strong>Νέα κίνηση <ArrowRight aria-hidden="true"/></strong></button>})}</div>;

  return <div className="page-stack savings-page" data-compact-workspace>
    <PageHeader eyebrow="ΑΠΟΤΑΜΙΕΥΣΗ" title="Αποταμίευση" description={<p>Διάλεξε πρώτα τι θέλεις να κάνεις: Pay & Save, απλή μεταφορά ή σύνθετη αποταμίευση. Οι τρεις επιλογές μετρούν μία φορά στην πραγματική αποταμίευση.</p>} actions={<>{onOpenGeneric&&defaultTo&&defaultFrom&&defaultTo!==defaultFrom?<Button type="button" variant="secondary" onClick={()=>onOpenGeneric('transfer',{note:'',amount:0,fromAccountId:defaultTo,toAccountId:defaultFrom})}><ArrowRight size={15}/> Ανάληψη από αποταμίευση</Button>:null}<MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}/></>}/>

    <section className="savings-action-section" aria-labelledby="savings-actions-title">
      <div className="section-title"><div><span id="savings-actions-title">Πώς θέλεις να αποταμιεύσεις;</span><b>Όποια επιλογή κι αν χρησιμοποιήσεις, η αποταμίευση μετρά μία φορά στα σύνολα.</b></div></div>
      {actionGrid}
    </section>

    <div className="savings-desktop-target">
      <section className="savings-hero surface-raised savings-dashboard">
        <article className="savings-month-card">
          <h2>{selectedPeriodHeading}</h2>
          <strong className="savings-month-amount"><AnimatedAmount hidden={!privacyVisible} value={flow.saving}/></strong>
          <div className="savings-rate"><b>{privacyPercent(rate===null?null:rate*100)}</b><span>{privacyVisible&&rate===null?'Χωρίς έσοδα':'των εσόδων'}</span></div>
          <div className="savings-rate-target"><span>Στόχος {target>0?`${Math.round(target*100)}%`:'—'}</span><b>{privacyPercent(progress)}</b></div>
          <Button type="button" variant="secondary" aria-label="Αλλαγή στόχου αποταμίευσης" onClick={startTargetEdit}><Pencil size={15}/> Αλλαγή στόχου</Button>
          {renderTargetEditor('desktop')}
          <div className="savings-target-track" role={visibleProgress===null?undefined:'progressbar'} aria-hidden={visibleProgress===null||undefined} aria-label={visibleProgress===null?undefined:'Πρόοδος μηνιαίου στόχου αποταμίευσης'} aria-valuemin={visibleProgress===null?undefined:0} aria-valuemax={visibleProgress===null?undefined:100} aria-valuenow={visibleProgress===null?undefined:Math.round(visibleProgress)}>{visibleProgress!==null?<span style={{width:`${visibleProgress}%`}}/>:null}</div>
          <div className="saving-route savings-route-target"><span><Wallet/> <small>Κύριος λογαριασμός</small><b>{sourceName}<em><AnimatedAmount hidden={!privacyVisible} value={defaultFrom?balances[defaultFrom]||0:0}/></em></b></span><ArrowRight/><span><PiggyBank/> <small>Αποταμίευση</small><b>{savingsName}<em><AnimatedAmount hidden={!privacyVisible} value={defaultTo?balances[defaultTo]||0:0}/></em></b></span></div>
          {!privacyVisible?<div className="empty-state empty-state--compact" role="note">Η εξέλιξη ποσών είναι κρυφή.</div>:null}
        </article>

        {privacyVisible?<>
        <article className="savings-trend-card">
          <h2>Εξέλιξη αποταμίευσης</h2>
          <div className="savings-chart-legend"><span><i className="actual"/>Πραγματική αποταμίευση</span><span><i className="goal"/>Στόχος ({Math.round(target*100)}% εσόδων)</span></div>
          <svg className="savings-trend-chart" viewBox="0 0 470 172" role="img" aria-label="Σωρευτική πραγματική αποταμίευση και ρυθμός προς τον μηνιαίο στόχο">
            {trendAxis.ticks.map(tick=><g key={tick}><line className="grid" x1={trendLabelGutter} x2="442" y1={trendY(tick)} y2={trendY(tick)}/><text x="0" y={trendY(tick)+4}>{formatFinanceAxisEuro(tick)}</text></g>)}
            <polygon className="actual-area" points={`${trendLabelGutter},${trendZeroY} ${actualPoints} 442,${trendZeroY}`}/>
            <polyline className="goal-line" points={targetPoints}/>
            <polyline className="actual-line" points={actualPoints}/>
            {actualSeries.map((value,index)=><circle className="actual-dot" key={trendDays[index]} cx={Number(trendPoint(value,index).split(',')[0])} cy={Number(trendPoint(value,index).split(',')[1])} r={index===actualSeries.length-1?4:2.2}/>)}
            {trendDays.map((day,index)=><text className="x-label" key={day} x={Number(trendPoint(0,index).split(',')[0])} y="166" textAnchor={index===0?'start':index===trendDays.length-1?'end':'middle'}>{day} {trendMonthLabel}</text>)}
          </svg>
        </article>
        </>:null}

        <aside className="savings-insight-column">
          <section className="savings-sources-compact"><h2>Πηγές αποταμίευσης</h2><div className="savings-source-list" data-content-entrance="list">{ACTIONS.map(action=><div key={action.source}><span>{action.title}</span><b><AnimatedAmount hidden={!privacyVisible} value={breakdown.bySource[action.source]}/></b></div>)}</div></section>
          <section className="savings-recent-compact"><h2>Πρόσφατη αποταμίευση</h2>{recent&&recentPresentation?<div className="saving-history"><div><span>{shortDate(recent.date)}</span><div><b>{recentPresentation.primary}</b><small>{recentPresentation.sourceLabel}</small></div><strong>{privacyMoney(recent.amount)}</strong></div></div>:<div className="empty-state empty-state--compact">Δεν υπάρχουν κινήσεις αποταμίευσης για αυτή την περίοδο.</div>}</section>
        </aside>
      </section>

      {renderGoals('desktop')}



      <div className="logic-note compact savings-target-note"><PiggyBank/><div><b>Σύνθετη αποταμίευση</b><span>Η ενέργεια καταγράφει τη συμφωνημένη ψηφιακή μεταφορά προς τον αποταμιευτικό χωρίς να προσθέτει ή να αφαιρεί δεύτερη φορά τα φυσικά μετρητά.</span></div></div>
    </div>

    <div className="savings-mobile-legacy">
      <section className="savings-hero surface-raised"><div className="savings-gauge"><div className="gauge-ring" role={visibleProgress===null?undefined:'progressbar'} aria-label={visibleProgress===null?undefined:'Πρόοδος προς τον στόχο αποταμίευσης'} aria-valuemin={visibleProgress===null?undefined:0} aria-valuemax={visibleProgress===null?undefined:100} aria-valuenow={visibleProgress===null?undefined:Math.round(visibleProgress)} style={{'--progress':`${visibleProgress??0}%`} as CSSProperties}><div><b>{privacyPercent(rate===null?null:rate*100)}</b><span>{privacyVisible&&rate===null?'Χωρίς έσοδα':target>0?'των εσόδων':'χωρίς στόχο'}</span></div></div></div><div><span className="eyebrow">{selectedMonthIsCurrent?'ΑΥΤΟΣ Ο ΜΗΝΑΣ':selectedMonthLabel.toLocaleUpperCase('el-GR')}</span><h2><AnimatedAmount hidden={!privacyVisible} value={flow.saving}/></h2><p>{target>0?`Στόχος: ${Math.round(target*100)}% των πραγματικών εσόδων.`:'Δεν έχει οριστεί ποσοστιαίος στόχος αποταμίευσης.'} Οι κινήσεις αποταμίευσης δεν μετρούν ως έξοδο.</p><Button type="button" variant="secondary" aria-label="Αλλαγή στόχου αποταμίευσης" onClick={startTargetEdit}><Pencil size={15}/> Αλλαγή στόχου</Button>{renderTargetEditor('mobile')}<div className="saving-route"><span><Wallet/> {sourceName} <b><AnimatedAmount hidden={!privacyVisible} value={defaultFrom?balances[defaultFrom]||0:0}/></b></span><ArrowRight/><span><PiggyBank/> {savingsName} <b><AnimatedAmount hidden={!privacyVisible} value={defaultTo?balances[defaultTo]||0:0}/></b></span></div></div></section>

      <section className="savings-breakdown-grid">
        <article className="panel surface-raised"><div className="panel-head"><div><span>Πηγές αποταμίευσης</span><small>Σύνολο για την επιλεγμένη περίοδο</small></div></div><div className="savings-source-list" data-content-entrance="list">{ACTIONS.map(action=><div key={action.source}><span>{action.title}</span><b><AnimatedAmount hidden={!privacyVisible} value={breakdown.bySource[action.source]}/></b></div>)}</div></article>
        <article className="panel surface-raised"><div className="panel-head"><div><span>Πρόσφατη αποταμίευση</span><small>Το σχόλιό σου εμφανίζεται πρώτο· η πηγή παραμένει δευτερεύουσα πληροφορία.</small></div></div>{breakdown.rows.length?<div className="saving-history">{breakdown.rows.slice(0,12).map(row=>{const presentation=savingsHistoryPresentation(row);return <div key={`${row.origin}-${row.id}`}><span>{shortDate(row.date)}</span><div><b>{presentation.primary}</b><small>{presentation.hasUserNote?`Τύπος: ${presentation.sourceLabel}`:'Χωρίς ξεχωριστό σχόλιο'}</small></div><strong>{privacyMoney(row.amount)}</strong></div>})}</div>:<div className="empty-state">Δεν υπάρχουν κινήσεις αποταμίευσης για αυτή την περίοδο.</div>}</article>
      </section>

      {renderGoals('mobile')}

      <div className="logic-note compact"><PiggyBank/><div><b>Σύνθετη αποταμίευση</b><span>Η ενέργεια καταγράφει τη συμφωνημένη ψηφιακή μεταφορά προς τον αποταμιευτικό χωρίς να προσθέτει ή να αφαιρεί δεύτερη φορά τα φυσικά μετρητά.</span></div></div>
    </div>

    {breakdown.rows.length?<details data-savings-period-history className="panel surface-flat" style={{padding:'10px 14px',borderRadius:12}}><summary style={{cursor:'pointer',fontWeight:650,fontSize:'.9rem'}}>Κινήσεις αποταμίευσης περιόδου · {breakdown.rows.length}</summary><div style={{display:'grid',gap:8,marginTop:10}}>{breakdown.rows.slice(0,savingHistoryLimit).map(row=>{const presentation=savingsHistoryPresentation(row);return <div key={`${row.origin}-${row.id}`} style={{display:'flex',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:10,fontSize:'.85rem'}}><span>{shortDate(row.date)} · <b>{presentation.primary}</b> ({presentation.sourceLabel})</span><div style={{display:'flex',alignItems:'center',gap:8}}><strong>{privacyMoney(row.amount)}</strong>{row.origin==='event'&&(onEditEvent||onDeleteEvent)?<span className="row-actions">{onEditEvent?<Tooltip label={`Επεξεργασία ${presentation.primary}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία ${presentation.primary}`} data-event-edit-id={row.id} onClick={()=>onEditEvent(row.id)}><Pencil/></IconButton></Tooltip>:null}{onDeleteEvent?<Tooltip label={`Διαγραφή ${presentation.primary}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή ${presentation.primary}`} data-event-delete-id={row.id} onClick={()=>{deletion.resetError();setDeleteSavingEventId(reviewEventDeletion(data,row.id))}}><Trash2/></IconButton></Tooltip>:null}</span>:null}</div></div>})}</div>{breakdown.rows.length>savingHistoryLimit?<Button type="button" variant="secondary" onClick={()=>setSavingHistoryLimit(limit=>limit+24)}>Προβολή περισσότερων · {breakdown.rows.length-savingHistoryLimit} ακόμη</Button>:null}</details>:null}

    {goalEdit?<div className="editor-backdrop" onMouseDown={closeGoal}><section ref={goalModalRef} className="panel surface-raised editor-dialog savings-dialog" role="dialog" aria-modal="true" aria-labelledby="savings-goal-editor-title" aria-describedby={goalError?'savings-goal-editor-error':undefined} aria-busy={goalBusy||undefined} tabIndex={-1} onMouseDown={event=>event.stopPropagation()}><div className="panel-head"><div><span id="savings-goal-editor-title">{goalEditorIntent==='edit'?'Επεξεργασία στόχου':'Νέος στόχος αποταμίευσης'}</span><small>Το ποσό είναι στόχος αναφοράς πάνω στο συνολικό υπόλοιπο αποταμίευσης. Η προθεσμία είναι προαιρετική.</small></div><IconButton type="button" aria-label="Κλείσιμο στόχου" disabled={goalBusy} onClick={closeGoal}><X/></IconButton></div><div className="settings-form editor-grid"><label className="wide"><span>Όνομα στόχου</span><AppTextInput disabled={goalBusy} data-goal-autofocus="true" data-goal-field-input="name" invalid={goalErrorField==='name'} aria-describedby={goalErrorField==='name'?'savings-goal-editor-error':undefined} value={goalEdit.name} maxLength={80} onChange={event=>{setGoalEdit({...goalEdit,name:event.target.value});if(goalError)clearGoalError()}} placeholder="π.χ. Ταξίδι, ταμείο ασφαλείας"/></label><label><span>Στόχος ποσού</span><MoneyInput disabled={goalBusy} value={goalAmountText} onValueChange={value=>{setGoalAmountText(value);if(goalError)clearGoalError()}} placeholder="0,00" data-goal-field-input="amount" invalid={goalErrorField==='amount'} aria-describedby={goalErrorField==='amount'?'savings-goal-editor-error':undefined}/></label><label><span>Προθεσμία <em>προαιρετική</em></span><AppDateInput disabled={goalBusy} data-goal-field-input="deadline" aria-invalid={goalErrorField==='deadline'||undefined} aria-describedby={goalErrorField==='deadline'?'savings-goal-editor-error':undefined} min={asOf} value={goalEdit.targetDate??''} onChange={event=>{setGoalEdit({...goalEdit,targetDate:event.target.value||null});if(goalError)clearGoalError()}}/>{goalEdit.targetDate&&goalEdit.targetDate<asOf&&goals.some(goal=>goal.id===goalEdit.id&&goal.targetDate===goalEdit.targetDate)?<small>Η υπάρχουσα προθεσμία έχει παρέλθει. Μπορείς να τη διατηρήσεις ή να ορίσεις νεότερη.</small>:null}</label></div>{goalError?<FormError id="savings-goal-editor-error">{goalError}</FormError>:null}<div className="editor-actions"><Button type="button" variant="secondary" disabled={goalBusy} onClick={closeGoal}>Ακύρωση</Button><Button type="button" variant="primary" disabled={goalBusy} onClick={()=>void saveGoal()}>{goalBusy?'Αποθήκευση…':'Αποθήκευση στόχου'}</Button></div></section></div>:null}
    <ConfirmDialog open={Boolean(deleteGoalTarget)} title="Διαγραφή στόχου αποταμίευσης;" description={deleteGoalTarget?`Ο στόχος «${deleteGoalTarget.name}» θα αφαιρεθεί. Δεν διαγράφεται καμία οικονομική κίνηση ή υπόλοιπο.`:''} error={deleteGoalError} confirmLabel="Διαγραφή" tone="destructive" busy={goalBusy} onConfirm={()=>void confirmGoalDelete()} onCancel={()=>{setDeleteGoalError('');setDeleteGoalTarget(null)}}/>
    <ConfirmDialog open={Boolean(deleteSavingEventId)} title="Διαγραφή κίνησης αποταμίευσης;" description={'Η κίνηση θα αφαιρεθεί και τα υπόλοιπα αποταμίευσης θα υπολογιστούν ξανά.'+(deleteSavingEventId?.impact??'')} confirmLabel="Διαγραφή" tone="destructive" busy={savingActionBusy} error={deletion.error} confirmDisabled={deletion.unverified} onConfirm={async()=>{if(!deleteSavingEventId||!onDeleteEvent||savingActionBusy)return;if(await deletion.run(async()=>{await onDeleteEvent(deleteSavingEventId.id,deleteSavingEventId)},'Δεν ήταν δυνατή η διαγραφή της κίνησης.'))setDeleteSavingEventId(null)}} onCancel={()=>{if(!savingActionBusy)setDeleteSavingEventId(null)}}/>
    {open?<div className="editor-backdrop" onMouseDown={close}><section ref={modalRef} className="panel surface-raised editor-dialog savings-dialog" role="dialog" aria-modal="true" aria-labelledby="saving-editor-title" aria-describedby={error?'saving-editor-error':undefined} aria-busy={entryBusy||undefined} tabIndex={-1} onMouseDown={e=>e.stopPropagation()}><div className="panel-head"><div><span id="saving-editor-title">{SAVING_SOURCE_LABELS[source]}</span><small>{ACTIONS.find(action=>action.source===source)?.description}</small></div><IconButton type="button" aria-label="Κλείσιμο αποταμίευσης" disabled={entryBusy} onClick={close}><X/></IconButton></div><div className="settings-form editor-grid" inert={entryBusy}><label><span>Ποσό</span><MoneyInput data-autofocus="true" value={amount} onValueChange={setAmount} placeholder="0,00" invalid={Boolean(error&&(parseMoneyInputAmount(amount)??0)<=0)} aria-describedby={error?'saving-editor-error':undefined}/></label><label><span>Ημερομηνία</span><AppDateInput value={date} onChange={e=>setDate(e.target.value)}/></label><label><span>Από</span><AppSelectInput value={from} onChange={e=>setFrom(e.target.value)}>{sourceAccounts.map(account=><option key={account.id} value={account.id}>{accountDisplayName(data,account.id)}</option>)}</AppSelectInput></label><label><span>Προς αποταμίευση</span><AppSelectInput value={to} onChange={e=>setTo(e.target.value)}>{savingsAccounts.map(account=><option key={account.id} value={account.id}>{accountDisplayName(data,account.id)}</option>)}</AppSelectInput></label><label className="wide"><span>Σχόλιο / λόγος <em>προαιρετικό</em></span><AppTextInput value={note} onChange={e=>setNote(e.target.value)} placeholder="π.χ. Ταξίδι, μαξιλάρι ασφαλείας"/></label></div>{source==='cash_offset'?<div className="logic-note compact"><BanknoteArrowDown/><div><b>Μία σύνθετη κίνηση</b><span>Το MyFinHub καταγράφει τη μεταφορά προς την αποταμίευση ως μία ενιαία κίνηση, ώστε να μη μετρηθούν δύο φορές η ανάληψη, τα μετρητά ή το έξοδο.</span></div></div>:null}{error?<FormError id="saving-editor-error">{error}</FormError>:null}<div className="editor-actions"><Button type="button" variant="secondary" disabled={entryBusy} onClick={close}>Ακύρωση</Button><Button type="button" variant="primary" disabled={entryBusy} onClick={()=>void submit()}>{entryBusy?'Αποθήκευση…':'Καταχώριση αποταμίευσης'}</Button></div></section></div>:null}
  </div>;
}
