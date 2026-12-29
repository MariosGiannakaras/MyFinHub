import type { FinanceData, LegacyTransaction, SavingsGoal } from '../types.js';
import { accountBalances, effectiveLegacyTransactions, monthRange } from './domain.js';
import { isValidDateOnly } from './dateOnly.js';
import { availableReportingMonth } from './reportingPeriod.js';

export type DashboardAccountPoint={date:string;value:number};

const DAY=86_400_000;
const parseDate=(value:string)=>Date.parse(`${value}T12:00:00Z`);
const toIso=(value:number)=>new Date(value).toISOString().slice(0,10);

function legacyAccountDelta(tx:LegacyTransaction,accountId:string){
  if(tx.type==='income'&&tx.accountId===accountId)return tx.amount;
  if(tx.type==='expense'&&tx.accountId===accountId)return-tx.amount;
  if(tx.type==='adjustment'&&tx.accountId===accountId)return tx.amount;
  if(tx.type==='transfer'){
    if(tx.fromAccountId===accountId)return-tx.amount;
    if(tx.toAccountId===accountId)return tx.amount;
  }
  return 0;
}

function dashboardAccountDeltas(data:FinanceData,accountIds:string[],start:string,end:string){
  const ids=new Set(accountIds);
  const byAccount=Object.fromEntries(accountIds.map(accountId=>[accountId,new Map<string,number>()])) as Record<string,Map<string,number>>;
  for(const tx of effectiveLegacyTransactions(data)){
    if(tx.date<start||tx.date>end)continue;
    for(const accountId of accountIds){
      const delta=legacyAccountDelta(tx,accountId);
      if(delta)byAccount[accountId]!.set(tx.date,(byAccount[accountId]!.get(tx.date)??0)+delta);
    }
  }
  for(const event of data.state.events??[]){
    if(event.date<start||event.date>end)continue;
    for(const leg of event.legs){
      if(!ids.has(leg.accountId)||!leg.amount)continue;
      const rows=byAccount[leg.accountId]!;
      rows.set(event.date,(rows.get(event.date)??0)+leg.amount);
    }
  }
  return byAccount;
}

export function dashboardHistoryStart(month:string){
  const previousMonth=availableReportingMonth(month,-1);
  if(!previousMonth)return monthRange(month).start;
  const previousRange=monthRange(previousMonth);
  const lastDay=Number(previousRange.end.slice(-2));
  return `${previousMonth}-${String(Math.max(1,lastDay-7)).padStart(2,'0')}`;
}

export function dashboardSavingsGoal(goals:SavingsGoal[]|undefined,savingsAccountCount:number){
  if(savingsAccountCount!==1)return undefined;
  const valid=(goals??[]).filter(goal=>Number.isFinite(goal.targetAmount)&&goal.targetAmount>0);
  return valid.length===1?valid[0]:undefined;
}

/**
 * Builds movement-shaped daily balances while respecting authoritative snapshots.
 * The first available anchor reconstructs the opening segment, every snapshot
 * inside the window resets that day's closing balance, and the final point is
 * always the same canonical balance returned by accountBalances(end).
 */
export function dashboardAccountHistory(data:FinanceData,accountIds:string[],start:string,end:string){
  const rows:Record<string,DashboardAccountPoint[]>={};
  for(const accountId of accountIds)rows[accountId]=[];
  if(!accountIds.length||!isValidDateOnly(start)||!isValidDateOnly(end)||parseDate(end)<parseDate(start))return rows;

  const snapshots=(data.seed.snapshots??[]).filter(snapshot=>snapshot.date<=end).slice().sort((a,b)=>a.date.localeCompare(b.date));
  const priorSnapshot=snapshots.filter(snapshot=>snapshot.date<start).at(-1);
  const snapshotsInRange=snapshots.filter(snapshot=>snapshot.date>=start);
  const firstSnapshot=snapshotsInRange[0];
  const deltaStart=priorSnapshot?toIso(parseDate(priorSnapshot.date)+DAY):start;
  const deltas=dashboardAccountDeltas(data,accountIds,deltaStart,end);
  const closing=accountBalances(data,end);
  const snapshotBalances=new Map(snapshotsInRange.map(snapshot=>[snapshot.date,accountBalances(data,snapshot.date)]));
  // The canonical balance lookup projects every account. Reuse the opening
  // anchor rather than repeating the full projection once per account.
  const priorBalances=priorSnapshot?accountBalances(data,priorSnapshot.date):undefined;

  for(const accountId of accountIds){
    const accountDeltas=deltas[accountId]!;
    let running:number;

    if(priorSnapshot){
      running=priorBalances?.[accountId]??0;
      for(const [date,delta] of accountDeltas){
        if(date<start)running+=delta;
      }
    }else if(firstSnapshot){
      const canonical=snapshotBalances.get(firstSnapshot.date)?.[accountId]??0;
      const throughFirst=[...accountDeltas.entries()].reduce((sum,[date,delta])=>date<=firstSnapshot.date?sum+delta:sum,0);
      running=canonical-throughFirst;
    }else{
      const total=[...accountDeltas.values()].reduce((sum,value)=>sum+value,0);
      running=(closing[accountId]??0)-total;
    }

    for(let cursor=parseDate(start);cursor<=parseDate(end);cursor+=DAY){
      const date=toIso(cursor);
      running+=accountDeltas.get(date)??0;
      const snapshotBalance=snapshotBalances.get(date)?.[accountId];
      if(snapshotBalance!==undefined)running=snapshotBalance;
      if(date===end)running=closing[accountId]??running;
      rows[accountId]!.push({date,value:Number(running.toFixed(2))});
    }
  }
  return rows;
}

export function dashboardPreviousMonthValues(data:FinanceData,accountId:string,currentMonth:string,periodEndDate:string){
  const previousMonth=availableReportingMonth(currentMonth,-1);
  if(!previousMonth)return [];
  const previousRange=monthRange(previousMonth);
  const currentDay=Number(periodEndDate.slice(-2));
  const endDay=Math.min(currentDay,Number(previousRange.end.slice(-2)));
  const end=`${previousMonth}-${String(Math.max(1,endDay)).padStart(2,'0')}`;
  return dashboardAccountHistory(data,[accountId],`${previousMonth}-01`,end)[accountId]??[];
}

export function dashboardBalanceChanges(data:FinanceData,accountIds:string[],asOf:string,days=30){
  if(!accountIds.length)return {};
  const previousDate=toIso(parseDate(asOf)-Math.max(1,days)*DAY);
  if(!isValidDateOnly(previousDate))return {};
  const histories=dashboardAccountHistory(data,accountIds,previousDate,asOf);
  return Object.fromEntries(accountIds.map(accountId=>{
    const series=histories[accountId]??[];
    const change=series.length<2?0:Number(((series.at(-1)?.value??0)-(series[0]?.value??0)).toFixed(2));
    return [accountId,change];
  }));
}
