import type { FinanceData } from '../types.js';
import { accountBalances, baseSnapshot, effectiveLegacyTransactions, legacyCashLegs } from './domain.js';
import { addCalendarDays } from './dateOnly.js';
import { centsToMoney, moneyToCents } from './money.js';

/** Calculated same-day after-row balances, anchored to canonical day close.
 * Date-only records have no verified intraday chronology. Use the same stable
 * ID ordering as the ledger, and never write fabricated times or balances.
 * Without a day-close snapshot, require the visible legs to reconcile against
 * both canonical daily closes; an incomplete historical day stays unknown. */
export function accountRunningBalances(data:FinanceData,month:string){
  type Row={id:string;source:'legacy'|'event';date:string;legs:{accountId:string;amount:number}[]};
  const rows:Row[]=effectiveLegacyTransactions(data).filter(tx=>tx.date.startsWith(month)).map(tx=>({id:tx.id,source:'legacy',date:tx.date,legs:legacyCashLegs(tx)}));
  const events=data.state.events??[];
  const roots=new Map(events.filter(event=>event.sharedPurchaseGroupId===event.id&&['transfer','lending'].includes(event.kind)).map(event=>[event.id,event]));
  const groupedLegs=new Map<string,Row['legs']>();
  for(const event of events){
    const root=event.sharedPurchaseGroupId?roots.get(event.sharedPurchaseGroupId):undefined;
    if(root&&event.id!==root.id&&event.date===root.date&&event.kind==='expense'){
      const legs=groupedLegs.get(root.id)??[];
      legs.push(...event.legs);groupedLegs.set(root.id,legs);
    }else if(event.date.startsWith(month))rows.push({id:event.id,source:'event',date:event.date,legs:[...event.legs]});
  }
  for(const row of rows)if(row.source==='event')row.legs.push(...(groupedLegs.get(row.id)??[]));
  rows.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id)||b.source.localeCompare(a.source));
  const result=new Map<string,Record<string,number>>();
  let start=0;
  while(start<rows.length){
    const date=rows[start].date;
    let end=start+1;
    while(end<rows.length&&rows[end].date===date)end++;
    const close=accountBalances(data,date);
    const previous=accountBalances(data,addCalendarDays(date,-1));
    const snapshot=baseSnapshot(data,date);
    const balances=Object.fromEntries(Object.entries(close).map(([id,amount])=>[id,moneyToCents(amount)]));
    const net:Record<string,number>={};
    for(let i=start;i<end;i++)for(const leg of rows[i].legs)net[leg.accountId]=(net[leg.accountId]??0)+moneyToCents(leg.amount);
    for(const [id,delta] of Object.entries(net)){
      const hasDayAnchor=snapshot.date===date&&Object.prototype.hasOwnProperty.call(snapshot.balances,id);
      if(!Number.isSafeInteger(delta)||(!hasDayAnchor&&moneyToCents(previous[id]??0)+delta!==balances[id]))delete balances[id];
    }
    for(let i=start;i<end;i++){
      const row=rows[i],after:Record<string,number>={};
      for(const leg of row.legs){
        const value=balances[leg.accountId];
        if(Number.isSafeInteger(value))after[leg.accountId]=centsToMoney(value);
      }
      result.set(row.source+':'+row.id,after);
      for(const leg of row.legs)if(Number.isSafeInteger(balances[leg.accountId]))balances[leg.accountId]-=moneyToCents(leg.amount);
    }
    start=end;
  }
  return result;
}
