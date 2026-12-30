import { Check, Copy, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAccountMetadata } from '../hooks/useAccountMetadata';
import { formatIban, maskIban } from '../lib/iban';
import { copyTextWithFallback } from '../lib/copyTextWithFallback';
import { IconButton } from './IconButton';

export function AccountIban({accountId,variant='default',fallback,accountLabel}:{accountId:string;variant?:'default'|'dashboard';fallback?:string;accountLabel?:string}){
  const metadata=useAccountMetadata();
  const [copied,setCopied]=useState(false);
  const [copyError,setCopyError]=useState(false);
  const copyInFlight=useRef(false);
  const successResetTimer=useRef<number|null>(null);
  useEffect(()=>()=>{if(successResetTimer.current!==null)window.clearTimeout(successResetTimer.current)},[]);
  const record=metadata.records[accountId];
  const iban=record?.iban??null;
  const formattedIban=iban?formatIban(iban):'';
  const compact=variant==='dashboard';
  const visibleIban=iban?(compact?maskIban(iban):formattedIban):'';
  // Context identifies the intended account without exposing the masked IBAN.
  const copyContext=compact&&accountLabel?` για ${accountLabel}`:'';
  const copyLabel=formattedIban?(compact?`Αντιγραφή IBAN${copyContext}`:`Αντιγραφή IBAN ${formattedIban}`):'';
  const copyErrorLabel=`Η αντιγραφή IBAN${copyContext} απέτυχε. Δοκίμασε ξανά.`;
  const copySuccessLabel=`Το IBAN${copyContext} αντιγράφηκε.`;
  const copy=async()=>{
    if(!iban||copyInFlight.current)return;
    // Lock before any clipboard promise. A second click must not race the
    // first result or leave an earlier success/error announcement visible.
    copyInFlight.current=true;
    if(successResetTimer.current!==null){
      window.clearTimeout(successResetTimer.current);
      successResetTimer.current=null;
    }
    setCopied(false);setCopyError(false);
    try{
      await copyTextWithFallback(iban);
      setCopied(true);
      successResetTimer.current=window.setTimeout(()=>{
        setCopied(false);successResetTimer.current=null;
      },1800);
    }catch{setCopyError(true)}
    finally{copyInFlight.current=false}
  };
  return <div className={`account-iban${compact?' account-iban-dashboard':''}`} data-account-iban={accountId}>
    {!compact?<span className="account-iban-label">IBAN</span>:null}
    {!metadata.loaded?<span className="account-iban-value">Φόρτωση…</span>:iban?<span className="account-iban-value" title={visibleIban}>{visibleIban}</span>:<span className="account-iban-value muted" title={!fallback&&metadata.error?'Δεν ήταν δυνατή η φόρτωση του IBAN. Επαναφόρτωσε την εφαρμογή.':undefined}>{fallback??(metadata.error?'IBAN μη διαθέσιμο':'Δεν έχει οριστεί')}</span>}
    {iban?<IconButton type="button" variant={compact?'quiet':'default'} className="inline-icon-action account-iban-copy" data-copy-error={copyError||undefined} aria-label={copyError?copyErrorLabel:copyLabel} title={copyError?copyErrorLabel:copyLabel} onClick={()=>void copy()}>{copied?<Check size={14} aria-hidden="true"/>:copyError?<X size={14} aria-hidden="true"/>:<Copy size={14} aria-hidden="true"/>}</IconButton>:null}
    {copied?<span className="sr-only" role="status" aria-live="polite">{copySuccessLabel}</span> : null}
    {copyError?<span className="sr-only" role="alert" aria-live="assertive">{copyErrorLabel}</span> : null}
  </div>;
}
