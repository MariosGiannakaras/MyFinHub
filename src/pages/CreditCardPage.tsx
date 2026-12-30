import { ArchiveRestore, ChevronRight, CreditCard, Pencil, Plus, ReceiptText, Trash2, WalletCards, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatedAmount } from '../components/AnimatedAmount';
import { AppDateInput } from '../components/AppDateInput';
import { AppSelectInput } from '../components/AppSelectInput';
import { AppTextInput } from '../components/AppTextInput';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { MoneyVisibilityToggle } from '../components/MoneyVisibilityToggle';
import { CanonicalCreditCardStack } from '../components/CanonicalCreditCardStack';
import { CardCreateDialog } from '../components/CardCreateDialog';
import { CardDetailsDialog } from '../components/CardDetailsDialog';
import { CategorySelectInput } from '../components/CategorySelectInput';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { reviewEventDeletion, type EventDeletionReview } from '../lib/eventDeletionImpact';
import { FormError } from '../components/FormError';
import { IconButton } from '../components/IconButton';
import { MoneyEditDialog } from '../components/MoneyEditDialog';
import { MoneyInput } from '../components/MoneyInput';
import { SortDirectionControl, type SortDirection } from '../components/SortDirectionControl';
import { Tooltip } from '../components/Tooltip';
import { useFinancialProviders } from '../hooks/useFinancialProviders';
import { useModalFocus } from '../hooks/useModalFocus';
import { canPermanentlyDeleteCreditCard, cardBanks, creditCards, creditDebtForCard, creditEventsForCard, creditLimitForCard, deletedCreditCards, restoreCard } from '../lib/cards';
import { categoryPath, defaultCategory } from '../lib/categories';
import { creditPurchaseAmount, cardStatementConfiguration, creditStatementEvents, creditStatementViews, recommendedPayableStatement, unlinkedCreditStatementEvents } from '../lib/creditStatements';
import { addCreditRate, creditRateAt, estimateCreditPayoff } from '../lib/creditRates';
import { allAccounts, createEvent } from '../lib/domain';
import { money, shortDate } from '../lib/format';
import { accountMatchesFinancialProvider } from '../lib/financialProviders';
import { accountDisplayName } from '../lib/ui';
import { userErrorMessage } from '../lib/userMessage';
import { parseMoneyInputAmount } from '../lib/moneyInput';
import type { CreditStatementStatus, FinanceData, FinanceEvent, PaymentCard } from '../types';

const statementStatusLabel:Record<CreditStatementStatus,string>={open:'Ανοιχτή',closed:'Κλειστή',due:'Προς πληρωμή',paid:'Εξοφλημένη'};
const boundaryLabel=(value:PaymentCard['statementBoundaryRule'])=>value==='include-closing-day'?'Η ημέρα κλεισίματος ανήκει στην κατάσταση λογαριασμού που κλείνει εκείνη την ημέρα':value==='next-cycle'?'Η ημέρα κλεισίματος ανήκει στον επόμενο κύκλο':'Αναμένει τελική επιλογή προϊόντος';

export function CreditCardPage({
  data,privacyVisible,onPrivacyVisibleChange,asOf,commandCardId,commandCardKey=0,onCreateEvent,onEditEvent,onDeleteEvent,onUpsertCard,onUpsertCardDurably,onStageNewCard,onArchiveCard,onDeleteCard,onPayCard,
}:{
  data:FinanceData;privacyVisible:boolean;onPrivacyVisibleChange:(visible:boolean)=>void;asOf:string;commandCardId?:string|null;commandCardKey?:number;
  onCreateEvent:(event:FinanceEvent)=>void;onEditEvent:(id:string)=>void;onDeleteEvent:(id:string,expected:EventDeletionReview)=>Promise<void>;
  onUpsertCard:(card:PaymentCard)=>void;onUpsertCardDurably:(card:PaymentCard)=>Promise<void>;onStageNewCard:(card:PaymentCard)=>Promise<void>;onArchiveCard:(card:PaymentCard)=>Promise<void>;onDeleteCard:(card:PaymentCard)=>Promise<void>;onPayCard:(cardId:string,statementId?:string)=>void;
}){
  const providerCatalog=useFinancialProviders();
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  const banks=useMemo(()=>cardBanks(data,providerCatalog.providers),[data,providerCatalog.providers]);
  const allCredit=useMemo(()=>creditCards(data,{includeArchived:true}),[data]);
  const activeCredit=useMemo(()=>allCredit.filter(card=>card.active!==false),[allCredit]);
  const archivedCredit=useMemo(()=>allCredit.filter(card=>card.active===false),[allCredit]);
  const deletedCredit=useMemo(()=>deletedCreditCards(data),[data]);
  const deletedHistory=useMemo(()=>deletedCredit.map(reference=>({
    reference,
    statements:creditStatementViews(data,reference.id,asOf),
    events:creditEventsForCard(data,reference.id).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id)),
  })).filter(item=>item.events.length>0||item.statements.length>0),[data,deletedCredit,asOf]);
  // A named credit-card command can mount this route from another page.
  // Select its exact active card on the *initial* render, rather than first
  // painting the oldest card and relying on a later effect to correct it.
  const [selectedCardId,setSelectedCardId]=useState(()=>{
    return commandCardId&&activeCredit.some(item=>item.id===commandCardId)
      ?commandCardId
      :(activeCredit[0]?.id??'');
  });
  const [detailsCard,setDetailsCard]=useState<PaymentCard|null>(null);
  const [detailsIsNew,setDetailsIsNew]=useState(false);
  const processedCommandCardKey=useRef<number>(-1);
  const [purchaseSortDirection,setPurchaseSortDirection]=useState<SortDirection>('desc');
  const [paymentSortDirection,setPaymentSortDirection]=useState<SortDirection>('desc');
  const [purchaseLimit,setPurchaseLimit]=useState(25);
  const [paymentLimit,setPaymentLimit]=useState(25);
  useEffect(()=>{
    if(selectedCardId&&activeCredit.some(card=>card.id===selectedCardId))return;
    setSelectedCardId(activeCredit[0]?.id??'');
  },[selectedCardId,activeCredit]);
  // Run after the initial/default selection effect; the explicitly searched card wins.
  useEffect(()=>{
    if(detailsCard||!commandCardId||processedCommandCardKey.current===commandCardKey)return;
    if(!activeCredit.some(item=>item.id===commandCardId))return;
    processedCommandCardKey.current=commandCardKey;
    setSelectedCardId(commandCardId);
  },[commandCardId,commandCardKey,activeCredit,detailsCard]);
  const card=activeCredit.find(item=>item.id===selectedCardId)??activeCredit[0];
  const bank=card?banks.find(item=>item.id===card.bankId):undefined;
  const detailsBank=detailsCard?banks.find(item=>item.id===detailsCard.bankId):undefined;
  useEffect(()=>{if(detailsCard&&(!detailsBank||(!detailsIsNew&&!activeCredit.some(item=>item.id===detailsCard.id)))){setDetailsCard(null);setDetailsIsNew(false)}},[detailsCard,detailsBank,detailsIsNew,activeCredit]);
  const debt=card?creditDebtForCard(data,card.id,asOf):0;
  const limit=card?creditLimitForCard(data,card):0;
  const available=Math.max(0,limit-debt);
  const usage=limit>0?(debt/limit)*100:0;
  const usageBar=Math.min(100,Math.max(0,usage));
  const overLimit=limit>0&&debt>limit+.005;
  const overLimitAmount=overLimit?debt-limit:0;
  const cardEvents=useMemo(()=>card?creditEventsForCard(data,card.id):[],[data,card]);
  const purchases=useMemo(()=>{const direction=purchaseSortDirection==='asc'?1:-1;return cardEvents.filter(event=>creditPurchaseAmount(event)>.005).sort((a,b)=>direction*(a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id)))},[cardEvents,purchaseSortDirection]);
  const payments=useMemo(()=>{const direction=paymentSortDirection==='asc'?1:-1;return cardEvents.filter(event=>event.kind==='card_payment'&&!event.loanId).sort((a,b)=>direction*(a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id)))},[cardEvents,paymentSortDirection]);
  const visiblePurchases=useMemo(()=>purchases.slice(0,purchaseLimit),[purchases,purchaseLimit]);
  const visiblePayments=useMemo(()=>payments.slice(0,paymentLimit),[payments,paymentLimit]);
  useEffect(()=>{setPurchaseLimit(25);setPaymentLimit(25)},[card?.id,purchaseSortDirection,paymentSortDirection]);
  const statementConfig=card?cardStatementConfiguration(card):null;
  const statements=useMemo(()=>card?creditStatementViews(data,card.id,asOf):[],[data,card,asOf]);
  const payableStatement=card?recommendedPayableStatement(data,card.id,asOf):undefined;
  const primaryStatement=payableStatement??statements[0];
  const unlinkedStatementEvents=useMemo(()=>card?unlinkedCreditStatementEvents(data,card.id):[],[data,card]);
  const cardProviderId=card?.bankId??'';
  const eligibleAccounts=allAccounts(data).filter(account=>account.kind!=='credit'&&accountMatchesFinancialProvider(account,cardProviderId));
  const [createOpen,setCreateOpen]=useState(false);
  const [profileCard,setProfileCard]=useState<PaymentCard|null>(null);
  const [purchaseOpen,setPurchaseOpen]=useState(false);
  const [archiveOpen,setArchiveOpen]=useState(false);
  const [statementSetupOpen,setStatementSetupOpen]=useState(false);
  const [statementClosingText,setStatementClosingText]=useState('');
  const [statementDueText,setStatementDueText]=useState('');
  const [statementBoundary,setStatementBoundary]=useState<NonNullable<PaymentCard['statementBoundaryRule']>>('next-cycle');
  const [statementSetupError,setStatementSetupError]=useState('');
  const [deleteEventTarget,setDeleteEventTarget]=useState<EventDeletionReview|null>(null);
  const deletion=useDurableConfirmation();
  const {busy:deleteEventBusy,error:deleteEventError}=deletion;
  const [deleteCardTarget,setDeleteCardTarget]=useState<PaymentCard|null>(null);
  const [deleteCardBusy,setDeleteCardBusy]=useState(false);
  const archiveMutation=useRef(false);
  const [restoring,setRestoring]=useState(false);
  const [archiveError,setArchiveError]=useState('');
  const [limitOpen,setLimitOpen]=useState(false);
  const [limitText,setLimitText]=useState('');
  const [limitError,setLimitError]=useState('');
  const [rateOpen,setRateOpen]=useState(false);
  const [rateText,setRateText]=useState('');
  const [rateDate,setRateDate]=useState(asOf);
  const [rateError,setRateError]=useState('');
  const [rateBusy,setRateBusy]=useState(false);
  const rateMutation=useRef(false);
  const [payoffText,setPayoffText]=useState('');
  const [amount,setAmount]=useState('');
  const [date,setDate]=useState(asOf);
  const [note,setNote]=useState('');
  const [category,setCategory]=useState(defaultCategory(data.state.settings,'expense'));
  const [subcategory,setSubcategory]=useState('');
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const purchaseRef=useModalFocus<HTMLElement>(purchaseOpen,'[data-autofocus="true"]',()=>setPurchaseOpen(false));
  const closeArchive=()=>{
    if(archiveMutation.current)return;
    setArchiveError('');setArchiveOpen(false);
    requestAnimationFrame(()=>{
      if(document.activeElement!==document.body||!document.querySelector('.app-shell[data-page="credit"]'))return;
      (document.querySelector<HTMLElement>('[data-card-archive-opener]')??document.getElementById('main-workspace'))?.focus();
    });
  };
  const archiveRef=useModalFocus<HTMLElement>(archiveOpen,'[data-autofocus="true"]',closeArchive);
  const [archiveFocusRequest,setArchiveFocusRequest]=useState<{restoredId?:string;deletedId?:string}|null>(null);
  useEffect(()=>{
    if(!archiveFocusRequest||restoring||deleteCardBusy||deleteCardTarget)return;
    if(!archiveOpen){setArchiveFocusRequest(null);return}
    const {restoredId,deletedId}=archiveFocusRequest;
    if(restoredId&&!activeCredit.some(item=>item.id===restoredId))return;
    if(deletedId&&archivedCredit.some(item=>item.id===deletedId))return;
    if(restoredId)setSelectedCardId(restoredId);
    const frame=requestAnimationFrame(()=>{
      setArchiveFocusRequest(null);
      const root=archiveRef.current;
      const active=document.activeElement;
      if(root&&!root.closest('[inert]')&&(active===document.body||active===root||active?.closest('.app-confirm-dialog'))){
        root.querySelector<HTMLButtonElement>('.close-picker:not([disabled])')?.focus();
      }
    });
    return()=>cancelAnimationFrame(frame);
  },[archiveFocusRequest,archiveOpen,activeCredit,archivedCredit,restoring,deleteCardBusy,deleteCardTarget,archiveRef]);
  const statementSetupRef=useModalFocus<HTMLElement>(statementSetupOpen,'[data-autofocus="true"]',()=>setStatementSetupOpen(false));
  const closeRate=()=>{if(!rateMutation.current)setRateOpen(false)};
  const rateRef=useModalFocus<HTMLElement>(rateOpen,'[data-autofocus="true"]',closeRate);
  const currentRate=card?creditRateAt(card,asOf):null;
  const scenarioPayment=parseMoneyInputAmount(payoffText);
  const payoff=privacyVisible&&card&&currentRate&&debt>0&&scenarioPayment!==null&&scenarioPayment>0?estimateCreditPayoff(debt,currentRate.annualPercent,scenarioPayment):null;

  const openCardProfile=(target?:PaymentCard)=>{const selected=target??card;if(!selected)return;setProfileCard(selected);setMessage('')};
  const saveCreditCardProfile=(updated:PaymentCard)=>{onUpsertCard(updated);setSelectedCardId(updated.id);setProfileCard(null);setMessage(`Η ενημέρωση της «${updated.nickname}» αποθηκεύεται· τα ασφαλή στοιχεία και το ιστορικό δεν αλλάζουν.`)};
  const openCardDetails=(target?:PaymentCard)=>{const selected=target??card;if(!selected)return;setSelectedCardId(selected.id);setDetailsIsNew(false);setDetailsCard(selected);setMessage('')};
  const createCreditCard=(newCard:PaymentCard)=>{const withLimit={...newCard,creditLimit:newCard.creditLimit??data.state.settings.creditLimit??0};setDetailsIsNew(true);setDetailsCard(withLimit);setMessage('')};
  const saveCreditCardDetails=async(updated:PaymentCard)=>{const wasNew=detailsIsNew;await onUpsertCardDurably(updated);if(wasNew)setSelectedCardId(updated.id);setDetailsCard(null);setDetailsIsNew(false);setMessage('Το προφίλ και τα ασφαλή στοιχεία της πιστωτικής αποθηκεύτηκαν. Ρύθμισε τον κύκλο για τις καταστάσεις λογαριασμού.');};

  const closeCardDetails=()=>{const wasNew=detailsIsNew;setDetailsCard(null);setDetailsIsNew(false);if(wasNew)requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('[data-credit-create-opener]')?.focus())};
  const detailsEditor=detailsCard&&detailsBank&&(detailsIsNew||activeCredit.some(item=>item.id===detailsCard.id))?{card:detailsCard,render:(face:import('../components/CardDetailsDialog').CreditEditorFace)=><CardDetailsDialog key={detailsCard.id} inline open card={detailsCard} bank={detailsBank} creditFace={face} requireCvv={detailsIsNew} onBeforeSave={onStageNewCard} onSaved={saveCreditCardDetails} onEditProfile={!detailsIsNew?()=>{closeCardDetails();openCardProfile(detailsCard)}:undefined} onCancel={closeCardDetails}/>} : undefined;
  const openRate=()=>{if(!card||rateMutation.current)return;setRateText(currentRate?String(currentRate.annualPercent):'');setRateDate(asOf);setRateError('');setRateOpen(true)};
  const saveRate=async()=>{
    if(!card||rateMutation.current)return;
    // Freeze the submitted draft synchronously, including same-turn activation.
    rateMutation.current=true;
    try{
      if(!rateText.trim())throw new Error('Συμπλήρωσε το ετήσιο ονομαστικό επιτόκιο από τα έγγραφα της τράπεζας.');
      const next=addCreditRate(card,Number(rateText.replace(',','.')),rateDate,asOf);
      setRateBusy(true);setRateError('');await onUpsertCardDurably({...next,updatedAt:new Date().toISOString()});setRateOpen(false);
    }catch(reason){setRateError(userErrorMessage(reason,'Δεν επιβεβαιώθηκε η αποθήκευση του επιτοκίου.'));}
    finally{rateMutation.current=false;setRateBusy(false)}
  };
  const reset=()=>{setAmount('');setDate(asOf);setNote('');setError('')};
  const openPurchase=()=>{if(!card){setMessage('Πρόσθεσε ή επανάφερε πρώτα ενεργή πιστωτική κάρτα.');return}reset();setCategory(defaultCategory(data.state.settings,'expense'));setSubcategory('');setPurchaseOpen(true)};
  const openRepay=()=>{if(!card)return;onPayCard(card.id,payableStatement?.id)};
  const openStatementSetup=()=>{if(!card)return;setStatementClosingText(card.statementClosingDay?String(card.statementClosingDay):'');setStatementDueText(card.statementDueDay?String(card.statementDueDay):'');setStatementBoundary(card.statementBoundaryRule??'next-cycle');setStatementSetupError('');setStatementSetupOpen(true)};
  const saveStatementSetup=()=>{
    if(!card)return;
    const closing=Number(statementClosingText);const due=Number(statementDueText);
    if(!Number.isInteger(closing)||closing<1||closing>31||!Number.isInteger(due)||due<1||due>31){setStatementSetupError('Η ημέρα κλεισίματος και η ημέρα πληρωμής πρέπει να είναι ακέραιοι από 1 έως 31.');return}
    onUpsertCard({...card,statementClosingDay:closing,statementDueDay:due,statementBoundaryRule:statementBoundary,updatedAt:new Date().toISOString()});
    setStatementSetupOpen(false);
    setMessage('Η ρύθμιση κύκλου αποθηκεύεται. Οι παλιές καταστάσεις λογαριασμού δεν ξαναγράφονται.');
  };
  const closePurchase=()=>{setPurchaseOpen(false);setError('')};
  const requestDelete=(event:FinanceEvent)=>{if(deleteEventBusy)return;deletion.resetError();setDeleteEventTarget(reviewEventDeletion(data,event.id))};
  const confirmDelete=async()=>{
    if(!deleteEventTarget||deleteEventBusy)return;
    setMessage('');
    if(await deletion.run(async()=>{await onDeleteEvent(deleteEventTarget.id,deleteEventTarget)},'Δεν ήταν δυνατή η διαγραφή της κίνησης πιστωτικής.')){
      setMessage(deleteEventTarget.kind==='card_payment'?'Η διαγραφή αποπληρωμής αποθηκεύτηκε. Η κατάσταση λογαριασμού υπολογίστηκε ξανά από τις πραγματικές κινήσεις.':'Η διαγραφή αγοράς αποθηκεύτηκε. Η κατάσταση λογαριασμού υπολογίστηκε ξανά χωρίς ιστορική επανεκχώρηση.');setDeleteEventTarget(null)
    }
  };
  const archiveFromStack=async(target:PaymentCard)=>{setMessage('');try{await onArchiveCard(target);requestAnimationFrame(()=>{
    if(document.activeElement!==document.body||!document.querySelector('.app-shell[data-page="credit"]'))return;
    document.querySelector<HTMLElement>('[data-card-archive-opener]')?.focus();
  })}catch(error){setMessage('Η αρχειοθέτηση δεν επιβεβαιώθηκε. Επαναφόρτωσε πριν επαναλάβεις την ενέργεια.');throw error}};
  const restoreArchived=async(target:PaymentCard)=>{
    if(archiveMutation.current)return;
    archiveMutation.current=true;setRestoring(true);setArchiveError('');setMessage('');
    try{const restored=restoreCard(target);await onUpsertCardDurably(restored);setArchiveFocusRequest({restoredId:restored.id})}
    catch{setArchiveError('Η επαναφορά δεν επιβεβαιώθηκε. Επαναφόρτωσε πριν επαναλάβεις την ενέργεια.');setArchiveFocusRequest({})}
    finally{archiveMutation.current=false;setRestoring(false)}
  };
  const confirmCardDelete=async()=>{
    if(!deleteCardTarget||archiveMutation.current)return;
    if(!canPermanentlyDeleteCreditCard(data,deleteCardTarget.id,asOf)){setArchiveError('Η ολική διαγραφή επιτρέπεται μόνο για αρχειοθετημένη και πλήρως εξοφλημένη πιστωτική.');setDeleteCardTarget(null);return}
    archiveMutation.current=true;setDeleteCardBusy(true);setArchiveError('');setMessage('');
    try{
      const name=deleteCardTarget.nickname;
      await onDeleteCard(deleteCardTarget);
      setArchiveFocusRequest({deletedId:deleteCardTarget.id});
      setDeleteCardTarget(null);
      setMessage(`Η «${name}» διαγράφηκε και τα ασφαλή στοιχεία καθαρίστηκαν. Το οικονομικό ιστορικό παραμένει.`);
    }catch(error){setArchiveError(error instanceof Error&&error.message.startsWith('Το προφίλ διαγράφηκε')?error.message:'Η διαγραφή του προφίλ δεν επιβεβαιώθηκε. Ο καθαρισμός των ασφαλών στοιχείων δεν ξεκίνησε. Επαναφόρτωσε πριν επαναλάβεις την ενέργεια.');setDeleteCardTarget(null);setArchiveFocusRequest({})}
    finally{archiveMutation.current=false;setDeleteCardBusy(false)}
  };
  const submitPurchase=()=>{
    if(!card){setError('Δεν υπάρχει ενεργή επιλεγμένη πιστωτική κάρτα.');return}
    const numeric=parseMoneyInputAmount(amount);if(numeric===null||numeric<=0){setError('Συμπλήρωσε ποσό αγοράς μεγαλύτερο από μηδέν με έως δύο δεκαδικά ψηφία.');return}
    if(limit>0&&debt+numeric>limit+.005){setError(`Η αγορά ξεπερνά το διαθέσιμο όριο των ${privacyMoney(available)}.`);return}
    try{const event=createEvent({kind:'card_purchase',date,amount:numeric,note:note.trim()||category,category});event.subcategory=subcategory||undefined;event.cardId=card.id;onCreateEvent(event);closePurchase()}
    catch(e){setError(userErrorMessage(e,'Δεν μπορέσαμε να καταχωρίσουμε την αγορά. Έλεγξε τα στοιχεία και δοκίμασε ξανά.'))}
  };
  const editLimit=()=>{if(!card)return;setLimitText(String(limit));setLimitError('');setLimitOpen(true)};
  const closeLimit=()=>{setLimitOpen(false);setLimitError('')};
  const saveLimit=()=>{
    if(!card)return;
    const numeric=parseMoneyInputAmount(limitText);if(numeric===null||numeric<0){setLimitError('Συμπλήρωσε μη αρνητικό πιστωτικό όριο με έως δύο δεκαδικά ψηφία.');return}
    onUpsertCard({...card,creditLimit:numeric,updatedAt:new Date().toISOString()});setMessage(`Το νέο όριο της «${card.nickname}» αποθηκεύεται.`);closeLimit()
  };
  const statementEventRows=(statementId:string)=>creditStatementEvents(data,statementId);

  return <div className="page-stack credit-card-redesign-page page-stack--focused" data-compact-workspace>
    <PageHeader
      eyebrow="ΠΙΣΤΩΤΙΚΗ ΚΑΡΤΑ"
      title="Πιστωτική Κάρτα"
      description={<p>Η κάρτα, το διαθέσιμο όριο και όλες οι πραγματικές κινήσεις της σε μία καθαρή εικόνα.</p>}
      actions={<>
        <MoneyVisibilityToggle visible={privacyVisible} onChange={onPrivacyVisibleChange}/>
        <Button type="button" variant="secondary" data-credit-create-opener disabled={Boolean(detailsCard)} onClick={()=>setCreateOpen(true)}><Plus/> Προσθήκη πιστωτικής</Button>
        {archivedCredit.length?<Button type="button" variant="secondary" data-card-archive-opener disabled={Boolean(detailsCard)} aria-label={`Αρχείο καρτών, ${archivedCredit.length}`} onClick={()=>setArchiveOpen(true)}><ArchiveRestore/> Αρχείο · {archivedCredit.length}</Button>:null}
        <Button type="button" variant="secondary" disabled={!card||debt<=0||eligibleAccounts.length===0} onClick={openRepay}><ReceiptText/> Αποπληρωμή</Button>
        <Button type="button" variant="primary" disabled={!card} onClick={openPurchase}><CreditCard/> Νέα αγορά</Button>
      </>}
    />

    {detailsIsNew&&detailsEditor?<section className="credit-card-stage surface-raised" data-credit-new-draft><div className="credit-card-stage-card"><CanonicalCreditCardStack cards={activeCredit} banks={banks} onArchiveCard={archiveFromStack} detailsEditor={detailsEditor}/></div></section>:card&&bank?<section className="credit-card-stage surface-raised">
      <div className="credit-card-stage-card">
        <CanonicalCreditCardStack cards={activeCredit} banks={banks} selectedCardId={card.id} onActiveCardChange={setSelectedCardId} onArchiveCard={archiveFromStack} onEditCard={openCardProfile} onEditDetails={openCardDetails} detailsEditor={detailsEditor}/>
      </div>
      <div className="credit-card-stage-stats">
        <div><span>Χρησιμοποιημένο</span><b><AnimatedAmount hidden={!privacyVisible} value={debt}/></b><small>Πραγματική οφειλή της επιλεγμένης κάρτας.</small></div>
        <div data-credit-stat="available"><span>Διαθέσιμο</span><b><AnimatedAmount hidden={!privacyVisible} value={available}/></b><small className="credit-limit-inline">Όριο επιλεγμένης κάρτας {privacyMoney(limit)} <Tooltip label="Αλλαγή ορίου πιστωτικής" side="top"><IconButton type="button" className="inline-icon-action" aria-label="Αλλαγή ορίου πιστωτικής" onClick={editLimit}><Pencil/></IconButton></Tooltip></small></div>
        <div><span>Χρήση ορίου</span><b className={privacyVisible&&overLimit?'negative':''}>{privacyVisible?`${Math.round(usage)}%`:'•••%'}</b>{privacyVisible?<div className={`credit-usage ${overLimit?'over-limit':''}`.trim()} role="progressbar" aria-label="Χρήση πιστωτικού ορίου" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(usageBar)} aria-valuetext={`${Math.round(usage)}% χρήση πιστωτικού ορίου${overLimit?' — υπέρβαση ορίου':''}`}><i style={{width:`${usageBar}%`}}/></div>:<div className="credit-usage" aria-hidden="true"/>}{privacyVisible&&overLimit?<small className="negative">Υπέρβαση ορίου κατά {privacyMoney(overLimitAmount)}</small>:null}</div>
        <div className="credit-card-next-payment"><span>Επόμενη πληρωμή</span><b>{primaryStatement?.remaining&&primaryStatement.remaining>.005?privacyMoney(primaryStatement.remaining):debt>.005?privacyMoney(debt):'—'}</b><small>{primaryStatement?`έως ${shortDate(primaryStatement.dueDate)}`:'Δεν υπάρχει ενεργή κατάσταση λογαριασμού.'}</small><Button type="button" variant="secondary" disabled={!card||debt<=0||eligibleAccounts.length===0} onClick={openRepay}>Αποπληρωμή</Button></div>
        <Button type="button" variant="ghost" className="credit-cycle-link" onClick={openStatementSetup}>Ρύθμιση κύκλου <ChevronRight/></Button>
      </div>
    </section>:<section className="credit-card-empty surface-raised"><CreditCard/><h2>Δεν υπάρχει ενεργή πιστωτική κάρτα</h2><p>{archivedCredit.length?'Οι αρχειοθετημένες πιστωτικές παραμένουν στο ξεχωριστό αρχείο και δεν εμφανίζονται στην ενεργή στοίβα.':'Πρόσθεσε πιστωτική κάρτα για να συνδέσεις αγορές, αποπληρωμές, όριο και προστατευμένα στοιχεία.'}</p><div className="credit-card-empty-actions"><Button type="button" variant="primary" onClick={()=>setCreateOpen(true)}><Plus/> Προσθήκη πιστωτικής</Button>{archivedCredit.length?<Button type="button" variant="secondary" data-card-archive-opener onClick={()=>setArchiveOpen(true)}><ArchiveRestore/> Αρχείο καρτών</Button>:null}</div></section>}

    {message?<div className="action-status" role="status" aria-live="polite">{message}</div>:null}

    <section className="panel surface-raised" data-credit-purchases><div className="panel-head"><div><span>Αγορές πιστωτικής</span><small>{card?`Αναλυτικό ιστορικό μόνο για «${card.nickname}».`:'Επίλεξε ενεργή πιστωτική κάρτα.'}</small></div><div className="panel-head-actions"><SortDirectionControl value={purchaseSortDirection} onChange={setPurchaseSortDirection} label="Σειρά αγορών πιστωτικής ανά ημερομηνία"/><WalletCards/></div></div>{purchases.length?<div className="semantic-table-wrap"><table className="semantic-table credit-purchases-table" data-content-entrance="table"><caption className="sr-only">Αγορές με πιστωτική κάρτα</caption><thead><tr><th scope="col" aria-sort={purchaseSortDirection==='asc'?'ascending':'descending'}>Ημερομηνία</th><th scope="col">Περιγραφή</th><th scope="col">Κατηγορία</th><th scope="col" className="amount">Ποσό</th><th scope="col" className="actions">Ενέργειες</th></tr></thead><tbody>{visiblePurchases.map(event=><tr key={event.id}><td data-label="Ημερομηνία">{shortDate(event.date)}</td><td data-label="Περιγραφή"><b>{event.note}</b></td><td data-label="Κατηγορία">{categoryPath(event.category,event.subcategory)}</td><td data-label="Ποσό" className="amount negative">{privacyMoney(creditPurchaseAmount(event)>.005?creditPurchaseAmount(event):event.amount)}</td><td data-label="Ενέργειες" className="actions"><span className="row-actions"><Tooltip label={`Επεξεργασία ${event.note}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία ${event.note}`} data-event-edit-id={event.id} onClick={()=>onEditEvent(event.id)}><Pencil/></IconButton></Tooltip><Tooltip label={`Διαγραφή ${event.note}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή ${event.note}`} data-event-delete-id={event.id} onClick={()=>requestDelete(event)}><Trash2/></IconButton></Tooltip></span></td></tr>)}</tbody></table></div>:<div className="empty-state empty-state--compact">Δεν υπάρχουν ακόμη αγορές για την επιλεγμένη πιστωτική.</div>}{purchases.length>visiblePurchases.length?<Button type="button" variant="secondary" className="credit-history-more" onClick={()=>setPurchaseLimit(limit=>limit+25)}>Προβολή περισσότερων αγορών · {purchases.length-visiblePurchases.length} ακόμη</Button>:null}</section>

    <section className="panel surface-raised" data-credit-repayments><div className="panel-head"><div><span>Αποπληρωμές πιστωτικής</span><small>Μειώνουν μόνο την οφειλή της επιλεγμένης κάρτας και τον λογαριασμό πληρωμής, χωρίς δεύτερο έξοδο.</small></div><div className="panel-head-actions"><SortDirectionControl value={paymentSortDirection} onChange={setPaymentSortDirection} label="Σειρά αποπληρωμών πιστωτικής ανά ημερομηνία"/><ReceiptText/></div></div>{payments.length?<div className="semantic-table-wrap"><table className="semantic-table credit-payments-table" data-content-entrance="table"><caption className="sr-only">Αποπληρωμές πιστωτικής κάρτας</caption><thead><tr><th scope="col" aria-sort={paymentSortDirection==='asc'?'ascending':'descending'}>Ημερομηνία</th><th scope="col">Από λογαριασμό</th><th scope="col">Κατάσταση</th><th scope="col" className="amount">Ποσό</th><th scope="col" className="actions">Ενέργειες</th></tr></thead><tbody>{visiblePayments.map(event=><tr key={event.id}><td data-label="Ημερομηνία">{shortDate(event.date)}</td><td data-label="Από λογαριασμό">{event.fromAccountId?accountDisplayName(data,event.fromAccountId):'—'}</td><td data-label="Κατάσταση">{event.statementId?shortDate((data.state.creditStatements??[]).find(item=>item.id===event.statementId)?.closeDate??event.date):'Χωρίς σύνδεση'}</td><td data-label="Ποσό" className="amount">{privacyMoney(creditPurchaseAmount(event)>.005?creditPurchaseAmount(event):event.amount)}</td><td data-label="Ενέργειες" className="actions"><span className="row-actions"><Tooltip label={`Επεξεργασία αποπληρωμής ${shortDate(event.date)}`} side="left"><IconButton type="button" aria-label={`Επεξεργασία αποπληρωμής ${shortDate(event.date)}`} data-event-edit-id={event.id} onClick={()=>onEditEvent(event.id)}><Pencil/></IconButton></Tooltip><Tooltip label={`Διαγραφή αποπληρωμής ${shortDate(event.date)}`} side="left"><IconButton type="button" className="danger" aria-label={`Διαγραφή αποπληρωμής ${shortDate(event.date)}`} data-event-delete-id={event.id} onClick={()=>requestDelete(event)}><Trash2/></IconButton></Tooltip></span></td></tr>)}</tbody></table></div>:<div className="empty-inline">Δεν υπάρχουν ακόμη αποπληρωμές για την επιλεγμένη πιστωτική.</div>}{payments.length>visiblePayments.length?<Button type="button" variant="secondary" className="credit-history-more" onClick={()=>setPaymentLimit(limit=>limit+25)}>Προβολή περισσότερων αποπληρωμών · {payments.length-visiblePayments.length} ακόμη</Button>:null}</section>

    <div className="credit-context" role="group" aria-label="Κύκλος και επιτόκιο πιστωτικής">
    <section className="panel surface-raised" data-credit-statements aria-labelledby="credit-statements-title">
      <div className="panel-head"><div><span id="credit-statements-title">Καταστάσεις λογαριασμού πιστωτικής</span><small>{card?'Κύκλος, ημερομηνία πληρωμής, αγορές και πραγματικές αποπληρωμές της επιλεγμένης κάρτας.':'Επίλεξε ενεργή πιστωτική κάρτα.'}</small></div>{card&&statementConfig?<Button type="button" variant="secondary" onClick={openStatementSetup}><Pencil/> Ρύθμιση κύκλου</Button>:<ReceiptText/>}</div>
      {!card?<div className="empty-state empty-state--compact">Δεν υπάρχει ενεργή πιστωτική για προβολή καταστάσεων λογαριασμού.</div>:!statementConfig?<div className="empty-state" data-statement-setup-required><b>Χρειάζεται πλήρης ρύθμιση κύκλου.</b><p>Συμπλήρωσε ημέρα κλεισίματος, ημέρα πληρωμής και τον ρητό κανόνα για αγορά ακριβώς στην ημέρα κλεισίματος.</p><Button type="button" variant="secondary" onClick={openStatementSetup}>Ρύθμιση κύκλου</Button></div>:<>
        <div className="action-status" role="note"><b>Κύκλος:</b> κλείσιμο την ημέρα {statementConfig.closingDay} · πληρωμή την επόμενη διαθέσιμη ημέρα {statementConfig.dueDay}. <span>{boundaryLabel(card.statementBoundaryRule)}.</span></div>
        {primaryStatement?<article className="panel surface-flat" data-primary-credit-statement={primaryStatement.id}>
          <div className="panel-head"><div><span>{statementStatusLabel[primaryStatement.status]} · {shortDate(primaryStatement.closeDate)}</span><small>Περίοδος {shortDate(primaryStatement.openDate)} – {shortDate(primaryStatement.closeDate)} · Πληρωμή έως {shortDate(primaryStatement.dueDate)}</small></div>{primaryStatement.remaining>.005?<Button type="button" variant="primary" onClick={()=>onPayCard(card.id,primaryStatement.id)}><ReceiptText/> Πληρωμή {privacyMoney(primaryStatement.remaining)}</Button>:<b>Εξοφλημένη</b>}</div>
          <div className="credit-card-stage-stats"><div><span>Αγορές περιόδου</span><b>{privacyMoney(primaryStatement.purchaseTotal)}</b></div><div><span>Πληρωμές</span><b>{privacyMoney(primaryStatement.paymentTotal)}</b></div><div><span>Υπόλοιπο</span><b className={primaryStatement.remaining>.005?'negative':''}>{privacyMoney(primaryStatement.remaining)}</b></div></div>
          <details><summary>Προβολή κινήσεων κατάστασης · {primaryStatement.purchaseIds.length} {primaryStatement.purchaseIds.length===1?'αγορά':'αγορές'} / {primaryStatement.paymentIds.length} {primaryStatement.paymentIds.length===1?'πληρωμή':'πληρωμές'}</summary><div className="semantic-table-wrap"><table className="semantic-table"><caption className="sr-only">Κινήσεις κύριας κατάστασης λογαριασμού</caption><thead><tr><th scope="col">Ημερομηνία</th><th scope="col">Τύπος</th><th scope="col">Περιγραφή</th><th scope="col" className="amount">Ποσό</th></tr></thead><tbody>{statementEventRows(primaryStatement.id).map(event=><tr key={event.id}><td data-label="Ημερομηνία">{shortDate(event.date)}</td><td data-label="Τύπος">{creditPurchaseAmount(event)>.005?'Αγορά':'Αποπληρωμή'}</td><td data-label="Περιγραφή">{event.note||'—'}</td><td data-label="Ποσό" className={`amount ${creditPurchaseAmount(event)>.005?'negative':''}`.trim()}>{privacyMoney(creditPurchaseAmount(event)>.005?creditPurchaseAmount(event):event.amount)}</td></tr>)}</tbody></table></div></details>
        </article>:<div className="empty-inline">Δεν υπάρχει ακόμη καταχωρισμένη κατάσταση λογαριασμού. Οι νέες αγορές μπορούν να συνδεθούν μόνο επειδή η κάρτα έχει πλήρη, ρητή ρύθμιση κύκλου.</div>}
        {statements.length>1?<details className="panel surface-flat" data-statement-history><summary>Ιστορικό καταστάσεων λογαριασμού · {statements.length}</summary>{statements.filter(item=>item.id!==primaryStatement?.id).map(statement=><article key={statement.id} className="panel surface-flat"><div className="panel-head"><div><span>{statementStatusLabel[statement.status]} · {shortDate(statement.closeDate)}</span><small>{shortDate(statement.openDate)} – {shortDate(statement.closeDate)} · πληρωμή έως {shortDate(statement.dueDate)}</small></div><b>{privacyMoney(statement.remaining)}</b></div><details><summary>Κινήσεις · {statement.purchaseIds.length+statement.paymentIds.length}</summary><div className="semantic-table-wrap"><table className="semantic-table"><caption className="sr-only">Κινήσεις ιστορικής δήλωσης πιστωτικής</caption><thead><tr><th scope="col">Ημερομηνία</th><th scope="col">Τύπος</th><th scope="col">Περιγραφή</th><th scope="col" className="amount">Ποσό</th></tr></thead><tbody>{statementEventRows(statement.id).map(event=><tr key={event.id}><td data-label="Ημερομηνία">{shortDate(event.date)}</td><td data-label="Τύπος">{creditPurchaseAmount(event)>.005?'Αγορά':'Αποπληρωμή'}</td><td data-label="Περιγραφή">{event.note||'—'}</td><td data-label="Ποσό" className="amount">{privacyMoney(creditPurchaseAmount(event)>.005?creditPurchaseAmount(event):event.amount)}</td></tr>)}</tbody></table></div></details></article>)}</details>:null}
      </>}
      {card&&unlinkedStatementEvents.length?<div className="action-status" role="note" data-unlinked-credit-history><b>{unlinkedStatementEvents.length} παλιές κινήσεις χωρίς σύνδεση με κατάσταση λογαριασμού.</b> Παραμένουν οικονομικά έγκυρες και δεν επανεκχωρούνται αυτόματα με σημερινές ρυθμίσεις.</div>:null}
    </section>

    {card?<section className="panel surface-raised" data-credit-rates aria-labelledby="credit-rates-title"><div className="panel-head"><div><span id="credit-rates-title">Επιτόκιο πιστωτικής · {card.nickname}</span><small>Μόνο χειροκίνητες τιμές με ημερομηνία έναρξης. Καμία αυτόματη χρέωση τόκων.</small></div><Button type="button" variant="secondary" onClick={openRate}>Νέο επιτόκιο</Button></div><p>Τρέχον ετήσιο ονομαστικό επιτόκιο: <b>{currentRate?`${currentRate.annualPercent.toLocaleString('el-GR')}% από ${shortDate(currentRate.effectiveFrom)}`:'Άγνωστο — δεν έχει καταχωριστεί'}</b>. Δες το επίσημο ενημερωτικό της τράπεζας. Το ΣΕΠΕ/APR δεν ταυτίζεται με το ονομαστικό επιτόκιο· αν είναι κυμαινόμενο, καταχώρισε κάθε νέα γνωστοποιημένη τιμή και ημερομηνία ισχύος.</p>{card.creditRateHistory?.length?<details><summary>Ιστορικό επιτοκίων · {card.creditRateHistory.length}</summary><ul>{card.creditRateHistory.map(version=><li key={version.effectiveFrom}>{shortDate(version.effectiveFrom)} · {version.annualPercent.toLocaleString('el-GR')}% ετησίως</li>)}</ul></details>:null}<div className="settings-form editor-grid"><label><span>Προαιρετικό σταθερό ποσό μηνιαίας αποπληρωμής (€)</span><MoneyInput value={payoffText} onValueChange={setPayoffText} invalid={Boolean(payoffText.trim())&&(scenarioPayment??0)<=0} placeholder="0,00" aria-label="Ποσό προσομοιωμένης μηνιαίας αποπληρωμής"/></label></div>{payoff?<div className="action-status" role="status">{payoff.feasible?`Ενδεικτική εξόφληση σε ${payoff.months} μήνες · υπολογιζόμενοι τόκοι ${privacyMoney(payoff.totalInterest)} · συνολικές πληρωμές ${privacyMoney(payoff.totalPaid)}.`:'Με αυτά τα δεδομένα δεν προκύπτει εξόφληση εντός 360 μηνών ή η πληρωμή δεν καλύπτει τους εκτιμώμενους τόκους.'}</div>:!privacyVisible&&payoffText.trim()?<p role="status">Εμφάνισε τα ποσά για να δεις την ενδεικτική πρόβλεψη.</p>:payoffText.trim()?<p role="status">Δεν υπάρχει έγκυρη πρόβλεψη: έλεγξε ότι έχει καταχωριστεί επιτόκιο σε ισχύ και θετικό ποσό με έως δύο δεκαδικά.</p>:null}<p className="logic-note compact" role="note">Η πρόβλεψη χρησιμοποιεί το σημερινό επαληθευμένο υπόλοιπο, το καταχωρισμένο ονομαστικό επιτόκιο και την υποθετική σταθερή πληρωμή. Προσεγγιστικός μηνιαίος ανατοκισμός, χωρίς μελλοντικές αγορές, χρεώσεις ή αλλαγές επιτοκίου. Δεν αντικαθιστά το τραπεζικό statement και δεν δημιουργεί κινήσεις.</p></section>:null}

    </div>

    {deletedHistory.length?<section className="panel surface-raised deleted-credit-history" aria-labelledby="deleted-credit-history-title"><div className="panel-head"><div><span id="deleted-credit-history-title">Ιστορικό διαγραμμένων πιστωτικών</span><small>Μόνο για ανάγνωση: οικονομικό ιστορικό και καταστάσεις λογαριασμού με ουδέτερη ταυτότητα. Δεν διατηρούνται η ονομασία, η τράπεζα, τα τελευταία τέσσερα ψηφία ή τα προστατευμένα στοιχεία.</small></div><ArchiveRestore/></div>{deletedHistory.map(({reference,events,statements:deletedStatements})=><article className="deleted-credit-history-card" key={reference.id}><div className="panel-head"><div><span>Διαγραμμένη κάρτα</span><small>Διαγράφηκε {shortDate(reference.deletedAt.slice(0,10))} · {deletedStatements.length} {deletedStatements.length===1?'κατάσταση':'καταστάσεις'} · {events.length} {events.length===1?'κίνηση':'κινήσεις'}</small></div></div>{deletedStatements.length?<div data-deleted-statement-history>{deletedStatements.map(statement=><details key={statement.id} className="panel surface-flat"><summary>{statementStatusLabel[statement.status]} · έκλεισε {shortDate(statement.closeDate)} · υπόλοιπο {privacyMoney(statement.remaining)}</summary><div className="semantic-table-wrap"><table className="semantic-table"><caption className="sr-only">Ιστορική κατάσταση λογαριασμού διαγραμμένης πιστωτικής</caption><thead><tr><th scope="col">Ημερομηνία</th><th scope="col">Τύπος</th><th scope="col">Περιγραφή</th><th scope="col" className="amount">Ποσό</th></tr></thead><tbody>{statementEventRows(statement.id).map(event=><tr key={event.id}><td data-label="Ημερομηνία">{shortDate(event.date)}</td><td data-label="Τύπος">{creditPurchaseAmount(event)>.005?'Αγορά':'Αποπληρωμή'}</td><td data-label="Περιγραφή">{event.note||'—'}</td><td data-label="Ποσό" className="amount">{privacyMoney(creditPurchaseAmount(event)>.005?creditPurchaseAmount(event):event.amount)}</td></tr>)}</tbody></table></div></details>)}</div>:null}<details><summary>Όλες οι διατηρημένες κινήσεις · {events.length}</summary><div className="semantic-table-wrap"><table className="semantic-table"><caption className="sr-only">Ιστορικές κινήσεις διαγραμμένης πιστωτικής κάρτας</caption><thead><tr><th scope="col">Ημερομηνία</th><th scope="col">Τύπος</th><th scope="col">Περιγραφή</th><th scope="col" className="amount">Ποσό</th></tr></thead><tbody>{events.map(event=><tr key={event.id}><td data-label="Ημερομηνία">{shortDate(event.date)}</td><td data-label="Τύπος">{creditPurchaseAmount(event)>.005?'Αγορά':'Αποπληρωμή'}</td><td data-label="Περιγραφή">{event.note||'—'}</td><td data-label="Ποσό" className={`amount ${creditPurchaseAmount(event)>.005?'negative':''}`.trim()}>{privacyMoney(creditPurchaseAmount(event)>.005?creditPurchaseAmount(event):event.amount)}</td></tr>)}</tbody></table></div></details></article>)}</section>:null}

    <CardCreateDialog open={createOpen} data={data} banks={banks} initialBankId={card?.bankId??archivedCredit[0]?.bankId??'piraeus'} kindLock="credit" onClose={()=>setCreateOpen(false)} onSave={createCreditCard}/>
    <CardCreateDialog open={Boolean(profileCard)} data={data} banks={banks} initialCard={profileCard} kindLock="credit" onClose={()=>setProfileCard(null)} onSave={saveCreditCardProfile}/>

    {archiveOpen?<div className="picker-backdrop open" aria-hidden="false" onMouseDown={closeArchive}><section ref={archiveRef} className="picker compact surface-raised card-archive-manager" role="dialog" aria-modal="true" aria-labelledby="credit-archive-title" aria-busy={restoring||deleteCardBusy||undefined} tabIndex={-1} onMouseDown={event=>event.stopPropagation()}><div className="picker-head"><div><h2 id="credit-archive-title">Αρχείο πιστωτικών καρτών</h2><p>Οι κάρτες εδώ δεν εμφανίζονται στην ενεργή στοίβα. Η επαναφορά διατηρεί το ίδιο ιστορικό, τις καταστάσεις λογαριασμού και τα προστατευμένα στοιχεία.</p></div><IconButton type="button" className="close-picker" aria-label="Κλείσιμο αρχείου καρτών" disabled={restoring||deleteCardBusy} onClick={closeArchive}>×</IconButton></div><div className="card-archive-list">{archivedCredit.map((archived,index)=>{const archivedBank=banks.find(item=>item.id===archived.bankId);const archivedDebt=creditDebtForCard(data,archived.id,asOf);const archivedStatements=creditStatementViews(data,archived.id,asOf);const canDelete=canPermanentlyDeleteCreditCard(data,archived.id,asOf);return <article className="card-archive-row" data-archived-card-id={archived.id} key={archived.id}><div className="card-archive-identity"><b>{archived.nickname}</b><small>{archivedBank?.name??archived.bankId}{archived.last4?` · •••• ${archived.last4}`:''} · Οφειλή {privacyMoney(archivedDebt)} · Καταστάσεις λογαριασμού {archivedStatements.length}</small></div><div className="card-archive-actions"><Button data-autofocus={index===0?'true':undefined} type="button" variant="primary" disabled={restoring||deleteCardBusy} onClick={()=>restoreArchived(archived)}><ArchiveRestore/> Επαναφορά</Button><Button type="button" variant="danger" className="danger" disabled={!canDelete||restoring||deleteCardBusy} aria-disabled={!canDelete||restoring||deleteCardBusy} title={canDelete?'Οριστική διαγραφή πιστωτικής':'Η πιστωτική πρέπει να είναι αρχειοθετημένη και πλήρως εξοφλημένη.'} onClick={()=>{if(canDelete)setDeleteCardTarget(archived)}}><Trash2/> Ολική διαγραφή</Button></div></article>})}</div>{archiveError?<FormError id="credit-archive-error">{archiveError}</FormError>:null}<div className="card-archive-note" role="note">Η οριστική διαγραφή επιτρέπεται μόνο σε αρχειοθετημένη πιστωτική με μηδενική οφειλή. Διαγράφει το προφίλ και τα αποθηκευμένα ασφαλή στοιχεία της κάρτας, αλλά διατηρεί τις ιστορικές αγορές, αποπληρωμές και καταστάσεις λογαριασμού με ουδέτερη αναφορά «Διαγραμμένη κάρτα».</div></section></div>:null}

    {statementSetupOpen&&card?<div className="editor-backdrop" onMouseDown={()=>setStatementSetupOpen(false)}><section ref={statementSetupRef} className="panel surface-raised editor-dialog credit-dialog" role="dialog" aria-modal="true" aria-labelledby="credit-statement-setup-title" tabIndex={-1} onMouseDown={event=>event.stopPropagation()}><div className="panel-head"><div><span id="credit-statement-setup-title">Ρύθμιση κύκλου · {card.nickname}</span><small>Οι ρυθμίσεις εφαρμόζονται σε νέες συνδέσεις κατάστασης λογαριασμού. Δεν ξαναγράφουν ή επανεκχωρούν παλιές κινήσεις.</small></div><IconButton type="button" aria-label="Κλείσιμο ρύθμισης κύκλου" onClick={()=>setStatementSetupOpen(false)}><X/></IconButton></div><div className="settings-form editor-grid"><label><span>Ημέρα κλεισίματος</span><AppTextInput data-autofocus="true" inputMode="numeric" type="number" min="1" max="31" value={statementClosingText} onChange={event=>setStatementClosingText(event.target.value)}/></label><label><span>Ημέρα πληρωμής</span><AppTextInput inputMode="numeric" type="number" min="1" max="31" value={statementDueText} onChange={event=>setStatementDueText(event.target.value)}/></label><label className="wide"><span>Αγορά ακριβώς στην ημέρα κλεισίματος</span><AppSelectInput value={statementBoundary} onChange={event=>setStatementBoundary(event.target.value as NonNullable<PaymentCard['statementBoundaryRule']>)}><option value="next-cycle">Στον επόμενο κύκλο</option><option value="include-closing-day">Στον κύκλο που κλείνει εκείνη την ημέρα</option></AppSelectInput><small>{boundaryLabel(statementBoundary)}</small></label></div>{statementSetupError?<FormError id="credit-statement-setup-error">{statementSetupError}</FormError>:null}<div className="editor-actions"><Button type="button" variant="secondary" onClick={()=>setStatementSetupOpen(false)}>Ακύρωση</Button><Button type="button" variant="primary" onClick={saveStatementSetup}>Αποθήκευση κύκλου</Button></div></section></div>:null}

    {purchaseOpen?<div className="editor-backdrop" onMouseDown={closePurchase}><section ref={purchaseRef} className="panel surface-raised editor-dialog credit-dialog" role="dialog" aria-modal="true" aria-labelledby="credit-purchase-title" tabIndex={-1} onMouseDown={e=>e.stopPropagation()}><div className="panel-head"><div><span id="credit-purchase-title">Νέα αγορά · {card?.nickname??'Πιστωτική'}</span><small>Η αγορά αυξάνει μόνο την οφειλή της επιλεγμένης κάρτας και μετρά μία φορά ως έξοδο. Η σύνδεση με κατάσταση λογαριασμού γίνεται μόνο όταν υπάρχει πλήρης, ρητή ρύθμιση κύκλου.</small></div><IconButton type="button" aria-label="Κλείσιμο αγοράς πιστωτικής" onClick={closePurchase}><X/></IconButton></div><div className="settings-form editor-grid"><label><span>Ποσό</span><MoneyInput data-autofocus="true" value={amount} onValueChange={setAmount} invalid={Boolean(error)}/></label><label><span>Ημερομηνία</span><AppDateInput value={date} onChange={e=>setDate(e.target.value)}/></label><label><span>Κατηγορία / υποκατηγορία</span><CategorySelectInput settings={data.state.settings} kind="expense" category={category} subcategory={subcategory} aria-label="Κατηγορία ή υποκατηγορία αγοράς" onChange={selection=>{setCategory(selection.category);setSubcategory(selection.subcategory)}}/></label><label className="wide"><span>Περιγραφή</span><AppTextInput value={note} onChange={e=>setNote(e.target.value)} placeholder="Τι αγόρασες;"/></label></div>{error?<FormError id="credit-purchase-error">{error}</FormError>:null}<div className="editor-actions"><Button type="button" variant="secondary" onClick={closePurchase}>Ακύρωση</Button><Button type="button" variant="primary" onClick={submitPurchase}>Καταχώριση αγοράς</Button></div></section></div>:null}

    {rateOpen&&card?<div className="editor-backdrop" onMouseDown={closeRate}><section ref={rateRef} className="panel surface-raised editor-dialog credit-dialog" role="dialog" aria-modal="true" aria-labelledby="credit-rate-dialog-title" aria-describedby={rateError?'credit-rate-error':undefined} aria-busy={rateBusy||undefined} tabIndex={-1} onMouseDown={event=>event.stopPropagation()}><div className="panel-head"><div><span id="credit-rate-dialog-title">Νέο επιτόκιο · {card.nickname}</span><small>Καταχώρισε την τιμή από την επίσημη ενημέρωση της τράπεζας. Προηγούμενες τιμές και κινήσεις παραμένουν άθικτες.</small></div><IconButton type="button" aria-label="Κλείσιμο επιτοκίου" disabled={rateBusy} onClick={closeRate}><X/></IconButton></div><div className="settings-form editor-grid"><label><span>Ετήσιο ονομαστικό επιτόκιο (%)</span><AppTextInput data-autofocus="true" disabled={rateBusy} inputMode="decimal" type="number" min="0" max="100" step="0.0001" value={rateText} onChange={event=>{if(rateMutation.current)return;setRateText(event.target.value);if(rateError)setRateError('')}}/><small>Ποσοστό, όχι ποσό σε ευρώ ή ΣΕΠΕ/APR. Δεν υπολογίζεται αυτόματα από Euribor.</small></label><label><span>Ισχύει από</span><AppDateInput disabled={rateBusy} min={asOf} value={rateDate} onChange={event=>{if(rateMutation.current)return;setRateDate(event.target.value);if(rateError)setRateError('')}}/><small>Σήμερα ή μελλοντική ημερομηνία. Δεν μεταβάλλονται αναδρομικά παλιές αγορές, τόκοι ή statements.</small></label></div>{rateError?<FormError id="credit-rate-error">{rateError}</FormError>:null}<div className="editor-actions"><Button type="button" variant="secondary" disabled={rateBusy} onClick={closeRate}>Ακύρωση</Button><Button type="button" variant="primary" disabled={rateBusy} onClick={()=>void saveRate()}>{rateBusy?'Αποθήκευση…':'Καταχώριση επιτοκίου'}</Button></div></section></div>:null}
    <MoneyEditDialog open={limitOpen} title={card?`Όριο · ${card.nickname}`:'Όριο πιστωτικής'} description="Το όριο επηρεάζει μόνο τη διαθέσιμη πίστωση και τις προειδοποιήσεις υπέρβασης. Δεν δημιουργεί οικονομική κίνηση." label="Πιστωτικό όριο" value={limitText} error={limitError} onValueChange={value=>{setLimitText(value);if(limitError)setLimitError('')}} onConfirm={saveLimit} onCancel={closeLimit}/>
    <ConfirmDialog open={Boolean(deleteEventTarget)} title="Διαγραφή κίνησης πιστωτικής;" description={(deleteEventTarget?.kind==='card_payment'?'Η αποπληρωμή θα αφαιρεθεί και η οφειλή της κάρτας και της συνδεδεμένης κατάστασης λογαριασμού θα υπολογιστούν ξανά από τις υπόλοιπες κινήσεις.':'Η αγορά θα αφαιρεθεί από το οικονομικό ιστορικό και από τη συνδεδεμένη κατάσταση λογαριασμού, χωρίς επανεκχώρηση άλλων παλιών κινήσεων.')+(deleteEventTarget?.impact??'')} confirmLabel="Διαγραφή" tone="destructive" busy={deleteEventBusy} error={deleteEventError} confirmDisabled={deletion.unverified} onConfirm={()=>void confirmDelete()} onCancel={()=>{if(!deleteEventBusy)setDeleteEventTarget(null)}}/>
    <ConfirmDialog open={Boolean(deleteCardTarget)} title="Ολική διαγραφή πιστωτικής;" description="Η κάρτα είναι αρχειοθετημένη και έχει μηδενική οφειλή. Θα διαγραφούν οριστικά το προφίλ, ο αριθμός κάρτας, η λήξη και το CVV. Οι παλιές αγορές, αποπληρωμές και καταστάσεις λογαριασμού δεν θα διαγραφούν και θα εμφανίζονται με ουδέτερη αναφορά «Διαγραμμένη κάρτα»." confirmLabel="Ολική διαγραφή" tone="destructive" busy={deleteCardBusy} onConfirm={()=>void confirmCardDelete()} onCancel={()=>{if(!deleteCardBusy)setDeleteCardTarget(null)}}/>
  </div>;
}
