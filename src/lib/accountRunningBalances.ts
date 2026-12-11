import type { FinanceData } from '../types.js';
import { accountBalances, baseSnapshot, effectiveLegacyTransactions, legacyCashLegs } from './domain.js';
import { addCalendarDays } from './dateOnly.js';
import { centsToMoney, moneyToCents } from './money.js';

/** Calculated same-day after-row balances, anchored to canonical day close.
 * Date-only records have no verified intraday chronology. Use the same stable
 * ID ordering as the ledger, and never write fabricated times or balances.
 * Without a day-close snapshot, require the visible legs to reconcile against
 * both canonical daily closes; an incomplete historical day stays unknown. */
function runningBalancesFor(data:FinanceData,includesDate:(date:string)=>boolean){
  type Row={id:string;source:'legacy'|'event';date:string;legs:{accountId:string;amount:number}[]};
  const rows:Row[]=effectiveLegacyTransactions(data).filter(tx=>includesDate(tx.date)).map(tx=>({id:tx.id,source:'legacy',date:tx.date,legs:legacyCashLegs(tx)}));
  const events=data.state.events??[];
  const roots=new Map(events.filter(event=>event.sharedPurchaseGroupId===event.id&&['transfer','lending'].includes(event.kind)).map(event=>[event.id,event]));
  const groupedLegs=new Map<string,Row['legs']>();
  for(const event of events){
    const root=event.sharedPurchaseGroupId?roots.get(event.sharedPurchaseGroupId):undefined;
    if(root&&event.id!==root.id&&event.date===root.date&&['expense','split'].includes(event.kind)){
      const legs=groupedLegs.get(root.id)??[];
      legs.push(...event.legs);groupedLegs.set(root.id,legs);
    }else if(includesDate(event.date))rows.push({id:event.id,source:'event',date:event.date,legs:[...event.legs]});
  }
  for(const row of rows)if(row.source==='event')row.legs.push(...(groupedLegs.get(row.id)??[]));
  rows.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id)||b.source.localeCompare(a.source));
  const result=new Map<string,Record<string,number>>();
  // At most two canonical closes per distinct day (31 days per month),
  // reusing adjacent closes rather than scanning history for each ledger row.
  const closes=new Map<string,Record<string,number>>();
  const closeAt=(date:string)=>{let value=closes.get(date);if(!value){value=accountBalances(data,date);closes.set(date,value)}return value};
  let start=0;
  while(start<rows.length){
    const date=rows[start].date;
    let end=start+1;
    while(end<rows.length&&rows[end].date===date)end++;
    const close=closeAt(date);
    const previous:Record<string,number>=date==='0001-01-01'?{}:closeAt(addCalendarDays(date,-1));
    const snapshot=baseSnapshot(data,date);
    const balances=Object.fromEntries(Object.entries(close).map(([id,amount])=>[id,moneyToCents(amount)]));
    const net:Record<string,number>={};
    for(let i=start;i<end;i++)for(const leg of rows[i].legs)net[leg.accountId]=(net[leg.accountId]??0)+moneyToCents(leg.amount);
    for(const [id,delta] of Object.entries(net)){
      const hasDayAnchor=snapshot.date===date&&Object.prototype.hasOwnProperty.call(snapshot.balances,id);
      if(!Number.isSafeInteger(delta)||(!hasDayAnchor&&(!Object.prototype.hasOwnProperty.call(previous,id)||moneyToCents(previous[id])+delta!==balances[id])))delete balances[id];
    }
    for(let i=start;i<end;i++){
      const row=rows[i],after:Record<string,number>={};
      for(const leg of row.legs){
        const value=balances[leg.accountId];
        if(Number.isSafeInteger(value))after[leg.accountId]=centsToMoney(value);
      }
      result.set(row.source+':'+row.id,after);
      for(const leg of row.legs)if(Number.isSafeInteger(balances[leg.accountId])){
        const before=balances[leg.accountId]-moneyToCents(leg.amount);
        if(Number.isSafeInteger(before))balances[leg.accountId]=before;else delete balances[leg.accountId];
      }
    }
    start=end;
  }
  return result;
}

export function accountRunningBalances(data:FinanceData,month:string){return runningBalancesFor(data,date=>date.startsWith(month))}

/** Include all same-day ledger legs, even when only some rows are visible. */
export function accountRunningBalancesForDates(data:FinanceData,dates:readonly string[]){const selected=new Set(dates);return runningBalancesFor(data,date=>selected.has(date))}
