import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from './Button';
import { accountDisplayName } from '../lib/ui';
import { money, shortDate } from '../lib/format';
import { centsToMoney, moneyToCents } from '../lib/money';
import type { FinanceData, FinanceEvent } from '../types';

export function SharedPurchaseDetails({data,group}:{data:FinanceData;group:{root:FinanceEvent;own?:FinanceEvent;grossAmount:number;personalAmount:number}}){
  const [open,setOpen]=useState(false);
  const id=useId();
  const {root,grossAmount,personalAmount}=group;
  const immediate=root.kind==='transfer';
  const paidFrom=root.fromAccountId||root.accountId;
  const linkedRepayments=(data.state.events??[]).filter(event=>event.kind==='repayment'&&event.repaymentForEventId===root.id).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  const linkedRemaining=centsToMoney(Math.max(0,moneyToCents(root.amount)-linkedRepayments.reduce((sum,event)=>sum+moneyToCents(event.amount),0)));
  return <div className={`transaction-split-disclosure${open?' is-open':''}`}>
    <Button type="button" variant="ghost" className="transaction-split-toggle" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>
      <span>{immediate?'Άμεση εξυπηρέτηση':'Προκαταβολή'}</span><small>Δικό μου: {money.format(personalAmount)}</small><ChevronDown size={14} aria-hidden="true" style={{transform:open?'rotate(180deg)':undefined}}/>
    </Button>
    {open?<div id={id} className="transaction-split-details" aria-label="Ανάλυση σύνθετης πληρωμής">
      <span className="transaction-split-part"><span>Συνολική πληρωμή</span><small>{accountDisplayName(data,paidFrom)} · {shortDate(root.date)}</small><b>−{money.format(grossAmount)}</b></span>
      <span className="transaction-split-part"><span>Προσωπικό έξοδο</span><small>{group.own?.category||'Χωρίς προσωπική δαπάνη'}</small><b>{money.format(personalAmount)}</b></span>
      <span className="transaction-split-part"><span>Πληρωμή για άλλον</span><small>{root.person||'Ποσό τρίτου'}</small><b>{money.format(root.amount)}</b></span>
      {immediate?<span className="transaction-split-part"><span>Άμεση επιστροφή (όχι έσοδο)</span><small>{accountDisplayName(data,root.toAccountId)} · {shortDate(root.date)}</small><b>+{money.format(root.amount)}</b></span>:<span className="transaction-split-part"><span>Αρχική απαίτηση</span><small>Οι επιστροφές με ρητή σύνδεση εμφανίζονται εδώ. Οι γενικές επιστροφές παραμένουν στις οφειλές του προσώπου.</small><b>{money.format(root.amount)}</b></span>}
      {!immediate?linkedRepayments.map(event=><span key={event.id} className="transaction-split-part"><span>Συνδεδεμένη επιστροφή</span><small>{accountDisplayName(data,event.accountId)} · {shortDate(event.date)}</small><b>+{money.format(event.amount)}</b></span>):null}
      {!immediate?<span className="transaction-split-part"><span>Υπόλοιπο βάσει συνδεδεμένων επιστροφών</span><small>Δεν περιλαμβάνει γενικές επιστροφές του προσώπου.</small><b>{money.format(linkedRemaining)}</b></span>:null}
    </div>:null}
  </div>;
}
