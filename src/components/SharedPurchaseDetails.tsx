import { ChevronDown } from 'lucide-react';
import { useId, useState, type CSSProperties } from 'react';
import { Button } from './Button';
import { accountDisplayName } from '../lib/ui';
import { money, shortDate } from '../lib/format';
import { centsToMoney, moneyToCents } from '../lib/money';
import type { FinanceData, FinanceEvent } from '../types';

const sharedPartLayout:CSSProperties={gridTemplateColumns:'minmax(0,1fr) auto'};
const sharedPartText:CSSProperties={whiteSpace:'normal',overflowWrap:'anywhere'};
const sharedPartContext:CSSProperties={...sharedPartText,gridColumn:'1/-1',gridRow:2};

// Reuse the split-part surface; audit context must wrap even in a narrow detail rail.
function SharedPurchasePart({label,context,amount}:{label:string;context:string;amount:string}){
  return <span className="transaction-split-part" style={sharedPartLayout}><span style={sharedPartText}>{label}</span><small style={sharedPartContext}>{context}</small><b>{amount}</b></span>;
}

export function SharedPurchaseDetails({data,group,privacyVisible=true,compact=false,initiallyOpen=false}:{data:FinanceData;group:{root:FinanceEvent;own?:FinanceEvent;grossAmount:number;personalAmount:number};privacyVisible?:boolean;compact?:boolean;initiallyOpen?:boolean}){
  const [open,setOpen]=useState(initiallyOpen);
  const id=useId();
  const {root,grossAmount,personalAmount}=group;
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  if(compact)return <small>Δικό μου: {privacyMoney(personalAmount)}</small>;
  const immediate=root.kind==='transfer';
  const paidFrom=root.fromAccountId||root.accountId;
  const linkedRepayments=(data.state.events??[]).filter(event=>event.kind==='repayment'&&event.repaymentForEventId===root.id).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  const linkedRemaining=centsToMoney(Math.max(0,moneyToCents(root.amount)-linkedRepayments.reduce((sum,event)=>sum+moneyToCents(event.amount),0)));
  return <div data-shared-purchase-details className={`transaction-split-disclosure${open?' is-open':''}`}>
    <Button type="button" variant="ghost" className="transaction-split-toggle" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(value=>!value)}>
      <span>{immediate?'Άμεση εξυπηρέτηση':'Προκαταβολή'}</span><small>Δικό μου: {privacyMoney(personalAmount)}</small><ChevronDown size={14} aria-hidden="true" style={{transform:open?'rotate(180deg)':undefined}}/>
    </Button>
    {open?<div id={id} className="transaction-split-details" aria-label="Ανάλυση σύνθετης πληρωμής">
      <SharedPurchasePart label="Συνολική πληρωμή" context={`${accountDisplayName(data,paidFrom)} · ${shortDate(root.date)}`} amount={`−${privacyMoney(grossAmount)}`}/>
      <SharedPurchasePart label="Προσωπικό έξοδο" context={group.own?.kind==='split'?'Επιμέρους κατηγορίες':group.own?.category||'Χωρίς προσωπική δαπάνη'} amount={privacyMoney(personalAmount)}/>
      {group.own?.kind==='split'?group.own.parts?.map(part=><SharedPurchasePart key={part.id} label={part.label||part.category} context={[part.category,part.subcategory].filter(Boolean).join(' › ')} amount={privacyMoney(part.amount)}/>):null}
      <SharedPurchasePart label="Πληρωμή για άλλον" context={root.person||'Ποσό τρίτου'} amount={privacyMoney(root.amount)}/>
      {immediate?<SharedPurchasePart label="Άμεση επιστροφή (όχι έσοδο)" context={`${accountDisplayName(data,root.toAccountId)} · ${shortDate(root.date)}`} amount={`+${privacyMoney(root.amount)}`}/>:<SharedPurchasePart label="Αρχική απαίτηση" context="Οι επιστροφές με ρητή σύνδεση εμφανίζονται εδώ. Οι γενικές επιστροφές παραμένουν στις οφειλές του προσώπου." amount={privacyMoney(root.amount)}/>}
      {!immediate?linkedRepayments.map(event=><SharedPurchasePart key={event.id} label="Συνδεδεμένη επιστροφή" context={`${accountDisplayName(data,event.accountId)} · ${shortDate(event.date)}`} amount={`+${privacyMoney(event.amount)}`}/>):null}
      {!immediate?<SharedPurchasePart label="Υπόλοιπο βάσει συνδεδεμένων επιστροφών" context="Δεν περιλαμβάνει γενικές επιστροφές του προσώπου." amount={privacyMoney(linkedRemaining)}/>:null}
    </div>:null}
  </div>;
}
