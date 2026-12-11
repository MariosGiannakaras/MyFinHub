import { Archive, CreditCard, Eye, Save, X } from 'lucide-react';
import { PrototypeBrand } from './InteractivePaymentCard';
import { CardNetworkMark } from './CardNetworkMark';
import { cardBrandSurfaceTone, cardThemeClass } from '../lib/cardDesigns';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AppTextInput } from './AppTextInput';
import { AppTextarea } from './AppTextarea';
import { Button } from './Button';
import { DialogShell } from './DialogShell';
import { FormError } from './FormError';
import { IconButton } from './IconButton';
import { authScopeEpoch, subscribeAuthScopeReset } from '../lib/authScopedCache';
import { CardVaultClientError, UnverifiedCardVaultWrite, cardVaultErrorMessage, revealCardSecret } from '../lib/cardVaultClient';
import { CardDetailsInputError, formatCardExpiryInput, formatCardNumberInput, normalizeCardDetailsInput, saveCardDetails, formatStoredCardNumberInput } from '../lib/cardDetails';
import type { CardBank, PaymentCard } from '../types';
import '../styles/card-details-dialog.css';

export type CreditEditorFace={className:string;style?:CSSProperties;brand:ReactNode;kind:string};

export function CardDetailsDialog({
  open,card,bank,requireCvv=false,motionMode='system',inline=false,creditFace,onEditProfile,onBeforeSave,onSaved,onCancel,
}:{
  open:boolean;
  card:PaymentCard|null;
  bank?:CardBank;
  requireCvv?:boolean;
  motionMode?:'system'|'reduced'|'full';
  inline?:boolean;
  creditFace?:CreditEditorFace;
  onEditProfile?:()=>void;
  onBeforeSave?:(card:PaymentCard)=>Promise<void>;
  onSaved:(card:PaymentCard)=>Promise<void>;
  onCancel:()=>void;
}){
  const inlineRef=useRef<HTMLElement|null>(null);
  const titleId=useId();
  const descriptionId=useId();
  const errorId=useId();
  const noticeId=useId();
  const [pan,setPan]=useState('');
  const [expiry,setExpiry]=useState('');
  const [cvv,setCvv]=useState('');
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const savingRef=useRef(false);
  const scopeInvalidRef=useRef(false);
  const [scopeInvalid,setScopeInvalid]=useState(false);
  // A lost vault PUT receipt may follow a committed encrypted row. Never
  // submit the same mutation blindly from this editor again.
  const [vaultReviewRequired,setVaultReviewRequired]=useState(false);
  const vaultReviewRef=useRef(false);
  const restoreSaveFocusRef=useRef(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  useEffect(()=>{
    if(!open||!card)return;
    let cancelled=false;
    const epoch=authScopeEpoch();
    scopeInvalidRef.current=false;setScopeInvalid(false);
    const unsubscribe=subscribeAuthScopeReset(()=>{
      scopeInvalidRef.current=true;setScopeInvalid(true);
      setPan('');setExpiry('');setCvv('');setNotice('');setLoading(false);
      setError(cardVaultErrorMessage(new CardVaultClientError(409,'CARD_VAULT_AUTH_SCOPE_CHANGED','')));
    });
    const cleanup=()=>{cancelled=true;unsubscribe()};
    vaultReviewRef.current=false;restoreSaveFocusRef.current=false;setVaultReviewRequired(false);
    setPan('');setExpiry('');setCvv('');setError('');setNotice('');setLoading(false);
    if(requireCvv){setNotice('Συμπλήρωσε τα ασφαλή στοιχεία της νέας κάρτας. Θα αποθηκευτούν μόνο στο κρυπτογραφημένο card vault.');return cleanup}
    if(!card.vaultRef){setNotice(card.last4?`Η κάρτα έχει μόνο τα παλιότερα τελευταία 4 ψηφία •••• ${card.last4}. Τα πλήρη στοιχεία δεν υπάρχουν ακόμη στο card vault· συμπλήρωσέ τα μία φορά για ασφαλή συγχρονισμό.`:'Δεν υπάρχουν ακόμη πλήρη στοιχεία στο card vault. Συμπλήρωσέ τα και αποθήκευσε.');return cleanup}
    setLoading(true);
    void (async()=>{
      let nextPan='';let nextExpiry='';let nextCvv='';let loadMessage='';let loadNotice='';
      try{
        const secret=await revealCardSecret(card.id);
        nextPan=secret.pan??'';
        nextExpiry=secret.expiry??'';
        nextCvv=secret.cvv??'';
      }catch(loadError){
        if(loadError instanceof CardVaultClientError&&loadError.code==='CARD_SECRET_NOT_FOUND')loadNotice=card.last4?`Δεν βρέθηκαν πλήρη στοιχεία στο card vault. Τα •••• ${card.last4} είναι μόνο metadata· συμπλήρωσε ξανά PAN/λήξη και, αν θέλεις, CVV.`:'Δεν βρέθηκαν πλήρη στοιχεία στο card vault. Συμπλήρωσέ τα και αποθήκευσε.';
        else loadMessage=cardVaultErrorMessage(loadError);
      }
      if(cancelled||epoch!==authScopeEpoch())return;
      setPan(formatStoredCardNumberInput(nextPan));
      setExpiry(formatCardExpiryInput(nextExpiry));
      setCvv(nextCvv);
      setNotice(loadNotice);
      setError(loadMessage);
    })().finally(()=>{if(!cancelled)setLoading(false)});
    return cleanup;
  },[open,card?.id,requireCvv]);

  useEffect(()=>{
    if(!inline||!open||loading||!card)return;
    const frame=requestAnimationFrame(()=>inlineRef.current?.querySelector<HTMLInputElement>('[data-autofocus="true"]')?.focus());
    return()=>cancelAnimationFrame(frame);
  },[inline,open,loading,card?.id]);

  // Disabling the focused field/Save button during an inline request can
  // leave Chromium focus on body. After a rejected or uncertain receipt,
  // restore keyboard access to the retained editor, never steal focus from
  // another control and never enable an unverified write again.
  useEffect(()=>{
    if(!inline||!open||loading||saving||!restoreSaveFocusRef.current)return;
    restoreSaveFocusRef.current=false;
    if(!error)return;
    const frame=requestAnimationFrame(()=>{
      if(document.activeElement!==document.body)return;
      inlineRef.current?.querySelector<HTMLTextAreaElement>('textarea[data-autofocus="true"]:not(:disabled)')?.focus();
    });
    return()=>cancelAnimationFrame(frame);
  },[inline,open,loading,saving,error]);

  if(!card)return null;
  const busy=loading||saving;
  // Esc abandons only local drafts; an in-flight server write cannot be cancelled.
  const cancel=()=>{
    if(savingRef.current)return;
    onCancel();
    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>(
      `[data-command-card-id="${CSS.escape(card.id)}"] button[aria-label^="Επεξεργασία κάρτας"]`,
    )?.focus());
  };
  const clearError=()=>{if(scopeInvalidRef.current)return;if(vaultReviewRef.current)return;if(error)setError('')};
  const submit=async()=>{
    if(busy||vaultReviewRef.current)return;
    if(savingRef.current||scopeInvalidRef.current)return;
    const epoch=authScopeEpoch();
    savingRef.current=true;
    restoreSaveFocusRef.current=inline&&Boolean(inlineRef.current?.contains(document.activeElement));
    setSaving(true);setError('');
    let vaultSaved=false;
    let profileStaged=false;
    try{
      normalizeCardDetailsInput({pan,expiry,cvv},{requireCvv});
      if(requireCvv){await onBeforeSave?.(card);profileStaged=true;}
      if(epoch!==authScopeEpoch()||scopeInvalidRef.current)throw new CardVaultClientError(409,'CARD_VAULT_AUTH_SCOPE_CHANGED','');
      const updated=await saveCardDetails(card,{pan,expiry,cvv},{requireCvv});
      vaultSaved=true;
      if(epoch!==authScopeEpoch()||scopeInvalidRef.current)throw new UnverifiedCardVaultWrite('save');
      await onSaved(updated);
    }catch(saveError){
      if(saveError instanceof UnverifiedCardVaultWrite){
        vaultReviewRef.current=true;setVaultReviewRequired(true);
        setError(cardVaultErrorMessage(saveError));
      }else if(saveError instanceof CardVaultClientError&&saveError.code==='CARD_VAULT_AUTH_SCOPE_CHANGED')setError(cardVaultErrorMessage(saveError));
      else if(saveError instanceof CardDetailsInputError)setError(saveError.message);
      else if(vaultSaved){
        vaultReviewRef.current=true;setVaultReviewRequired(true);
        setError('Τα ασφαλή στοιχεία αποθηκεύτηκαν στο vault, αλλά το προφίλ δεν επιβεβαιώθηκε. Κλείσε τη φόρμα, επαναφόρτωσε και έλεγξε τη σύνδεση της κάρτας πριν επαναλάβεις την αποθήκευση.');
      }
      else if(requireCvv&&!profileStaged)setError('Η δημιουργία του προφίλ δεν αποθηκεύτηκε. Δεν στάλθηκαν ασφαλή στοιχεία στο vault. Επαναφόρτωσε και δοκίμασε ξανά.');
      else if(requireCvv)setError('Το προφίλ της κάρτας αποθηκεύτηκε, αλλά η ασφαλής αποθήκευση δεν ολοκληρώθηκε. Τα στοιχεία μπορείς να τα συμπληρώσεις ξανά.');
      else setError(cardVaultErrorMessage(saveError));
    }finally{savingRef.current=false;setSaving(false)}
  };

  if(inline){
    if(!bank)throw new Error('Inline card editing requires the original card bank');
    const kind=creditFace?.kind??(card.kind==='credit'?'Credit':card.kind==='prepaid'?'Prepaid':card.formFactor==='virtual'?'Virtual':'Debit');
    // Only previously stored nonstandard PANs can use the legacy two-line face.
    // New and edited PANs accept exactly four groups of four digits.
    const panIsLong=pan.replace(/\D/g,'').length>16;
    const shownPan=panIsLong?pan.slice(0,19)+'\n'+pan.slice(20):pan;
    return <section ref={inlineRef} className="app-card-details-inline" role="group" aria-busy={busy||undefined} aria-label={'Επεξεργασία στοιχείων κάρτας '+card.nickname} aria-describedby={error?errorId:undefined} onKeyDownCapture={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel()}}}>
      <article className={'payment-card '+(creditFace?creditFace.className:'r-payment-card prototype-payment-card '+cardThemeClass(card))+' is-inplace-editing'} style={creditFace?.style} data-card-tone={cardBrandSurfaceTone(card)} aria-label={card.nickname+' · '+bank.name}>
        <div className="card-inner">
          <header className="card-header">
            <div className="card-brand-block"><div className="card-brand">{creditFace?.brand??<PrototypeBrand card={card} bank={bank}/>}</div><div className="card-nickname">{card.nickname}</div></div>
            <div className="card-toolbar">
              {creditFace?<button type="button" className="card-icon-btn" aria-label="Ακύρωση επεξεργασίας στοιχείων κάρτας" title="Ακύρωση" disabled={saving} onClick={cancel}><X aria-hidden="true"/></button>:null}
              {onEditProfile?<button type="button" className="card-icon-btn card-icon-reveal" aria-label="Όνομα / σχέδιο" title="Όνομα / σχέδιο" disabled={busy} onClick={onEditProfile}><CreditCard aria-hidden="true"/></button>:<span className="card-icon-btn card-icon-reveal card-inline-action-slot" aria-hidden="true"><Eye/></span>}
              <button type="button" className="card-icon-btn card-icon-management card-inline-save" aria-label="Αποθήκευση στοιχείων κάρτας" aria-describedby={error?errorId:undefined} title="Αποθήκευση στοιχείων κάρτας" data-save-error={error?'true':undefined} disabled={busy||vaultReviewRequired||scopeInvalid} onClick={()=>void submit()}><Save aria-hidden="true"/></button>
              <span className="card-icon-btn card-icon-management card-inline-action-slot" aria-hidden="true"><Archive/></span>
            </div>
          </header>
          <div className="card-body">
            <label className="card-number-wrap">
              <span className="sr-only">Αριθμός κάρτας</span>
              <span className={'card-number card-inline-edit-host'+(panIsLong?' revealed card-number-long':'')}>
                <span className="card-inline-metric-only" aria-hidden="true">{panIsLong?<>•••• •••• •••• ••••<br/>•••• •••• •••• ••••</>:'•••• •••• •••• ••••'}</span>
                <AppTextarea data-autofocus="true" className="card-inline-value card-inline-pan" autoComplete="cc-number" inputMode="numeric" spellCheck={false} wrap="soft" rows={panIsLong?2:1} maxLength={19} value={shownPan} disabled={busy} invalid={Boolean(error)} aria-label="Αριθμός κάρτας" placeholder="•••• •••• •••• ••••" onChange={event=>{setPan(formatCardNumberInput(event.target.value));clearError()}}/>
              </span>
              <button type="button" className="copy-mini card-inline-action-slot" disabled tabIndex={-1} aria-hidden="true"><CreditCard/></button>
            </label>
            <div className="card-fields">
              <label className="card-field"><span className="card-field-label">VALID THRU</span><span className="card-field-line"><span className="card-field-value card-inline-edit-host"><span className="card-inline-metric-only" aria-hidden="true">••/••</span><AppTextInput className="card-inline-value card-inline-expiry" autoComplete="cc-exp" inputMode="numeric" maxLength={5} value={expiry} disabled={busy} invalid={Boolean(error)} aria-label="Λήξη κάρτας" placeholder="MM/YY" onChange={event=>{setExpiry(formatCardExpiryInput(event.target.value));clearError()}}/></span><button type="button" className="copy-mini card-inline-action-slot" disabled tabIndex={-1} aria-hidden="true"/></span></label>
              <label className="card-field"><span className="card-field-label">CVV</span><span className="card-field-line"><span className="card-field-value card-inline-edit-host"><span className="card-inline-metric-only" aria-hidden="true">•••</span><AppTextInput className="card-inline-value card-inline-cvv" autoComplete="cc-csc" inputMode="numeric" maxLength={3} value={cvv} disabled={busy} invalid={Boolean(error)} aria-label="CVV κάρτας" placeholder="•••" onChange={event=>{setCvv(event.target.value.replace(/\D/g,'').slice(0,3));clearError()}}/></span><button type="button" className="copy-mini card-inline-action-slot" disabled tabIndex={-1} aria-hidden="true"/></span></label>
              <CardNetworkMark network={card.network} detail={kind}/>
            </div>
          </div>
        </div>
      </article>
      {/* Errors and vault notices remain accessible without changing the card face. */}
      {notice?<span id={noticeId} className="sr-only" role="status">{notice}</span>:null}
      {error?(vaultReviewRequired?<FormError id={errorId}>{error}</FormError>:<span id={errorId} className="sr-only" role="alert">{error}</span>):null}
    </section>;
  }

  const content=<>
    <header><div><small>ΑΣΦΑΛΗ ΣΤΟΙΧΕΙΑ ΚΑΡΤΑΣ</small><h2 id={titleId}>Στοιχεία · {card.nickname}</h2><p id={descriptionId}>Ο αριθμός, η λήξη και το CVV αποθηκεύονται μαζί κρυπτογραφημένα στο card vault και συγχρονίζονται στις εγκεκριμένες εφαρμογές.</p></div><IconButton aria-label="Κλείσιμο στοιχείων κάρτας" disabled={busy} onClick={cancel}><X aria-hidden="true"/></IconButton></header>
    <div className="settings-form app-card-details-dialog-body">
      <label className="wide"><span>Αριθμός κάρτας</span><AppTextInput data-autofocus="true" autoComplete="cc-number" inputMode="numeric" maxLength={19} value={pan} disabled={loading} invalid={Boolean(error)} aria-label="Αριθμός κάρτας" placeholder="1234 5678 9012 3456" onChange={event=>{setPan(formatCardNumberInput(event.target.value));clearError()}}/></label>
      <label><span>Λήξη</span><AppTextInput autoComplete="cc-exp" inputMode="numeric" maxLength={5} value={expiry} disabled={loading} invalid={Boolean(error)} aria-label="Λήξη κάρτας" placeholder="MM/YY" onChange={event=>{setExpiry(formatCardExpiryInput(event.target.value));clearError()}}/></label>
      <label><span>CVV</span><AppTextInput autoComplete="cc-csc" inputMode="numeric" maxLength={3} value={cvv} disabled={loading} invalid={Boolean(error)} aria-label="CVV κάρτας" placeholder={requireCvv?'CVV':'Προαιρετικό'} onChange={event=>{setCvv(event.target.value.replace(/\D/g,'').slice(0,3));clearError()}}/>{!requireCvv?<small className="card-cvv-preserve-hint">Κενό = διατήρηση υπάρχοντος CVV</small>:null}</label>
      {inline?<details className="app-card-details-security-note app-card-details-help"><summary>Ασφάλεια και όρια</summary><span>Αριθμός: 16 ψηφία σε 4 τετράδες. Λήξη: MM/YY με έγκυρο μήνα, μη ληγμένη. CVV: 3 ψηφία. Δεν εφαρμόζεται έλεγχος Luhn.</span></details>:<div className="app-card-details-security-note" role="note"><CreditCard aria-hidden="true"/><span>Αριθμός: 16 ψηφία σε 4 τετράδες. Λήξη: MM/YY με έγκυρο μήνα, μη ληγμένη. CVV: 3 ψηφία. Δεν εφαρμόζεται έλεγχος Luhn.</span></div>}
      {notice?<div id={noticeId} className="app-card-details-notice" role="status">{notice}</div>:null}
      {error?<FormError id={errorId}>{error}</FormError>:null}
    </div>
    <footer>
      {inline&&onEditProfile?<Button variant="secondary" className="card-profile-action" disabled={busy} onClick={onEditProfile}>Όνομα / σχέδιο</Button>:null}
      <Button variant="secondary" disabled={busy} onClick={cancel}>Ακύρωση</Button>
      <Button variant="primary" disabled={busy||vaultReviewRequired||scopeInvalid} onClick={()=>void submit()}>{saving?'Αποθήκευση…':'Αποθήκευση στοιχείων'}</Button>
    </footer>
  </>;
  return <DialogShell open={open} className="app-card-details-dialog" role="dialog" ariaLabelledBy={titleId} ariaDescribedBy={[descriptionId,notice?noticeId:'',error?errorId:''].filter(Boolean).join(' ')} busy={busy} motionMode={motionMode} preferredFocus='[data-autofocus="true"]' onRequestClose={cancel}>{content}</DialogShell>;
}
