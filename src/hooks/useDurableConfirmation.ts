import { useRef, useState } from 'react';
import { financeWriteDefinitelyRejected, FINANCE_RECEIPT_UNVERIFIED } from '../lib/financeWriteOutcome';
import { userErrorMessage } from '../lib/userMessage';

/** Shared confirmation state for newly exposed financial mutations.
 * A rejected promise is not proof of rollback. Lock synchronously before the
 * first await and retain an uncertain receipt across dialog dismissal/reopen. */
export function useDurableConfirmation(){
  const inFlight=useRef(false),blocked=useRef(false);
  const [busy,setBusy]=useState(false);
  const [unverified,setUnverified]=useState(false);
  const [error,setError]=useState('');
  const resetError=()=>{if(!blocked.current&&!inFlight.current)setError('')};
  const run=async(operation:()=>Promise<void>,fallback:string)=>{
    if(inFlight.current||blocked.current)return false;
    inFlight.current=true;setBusy(true);setError('');
    try{await operation();return true}
    catch(reason){
      if(financeWriteDefinitelyRejected(reason))setError(userErrorMessage(reason,fallback));
      else{blocked.current=true;setUnverified(true);setError(FINANCE_RECEIPT_UNVERIFIED)}
      return false;
    }finally{inFlight.current=false;setBusy(false)}
  };
  return {busy,error,unverified,resetError,run,isBusy:()=>inFlight.current};
}
