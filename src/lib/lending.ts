import type { FinanceData } from '../types.js';
import { isValidDateOnly } from './dateOnly.js';
import { legacyLendingSnapshot } from './legacyLendingSnapshot.js';

interface LendingRow {
  person: string;
  outstanding: number;
  events: number;
}

type LendingAction='lent'|'repaid'|'forgiven';
interface LendingHistoryRow {
  id:string;
  person:string;
  date:string;
  action:LendingAction;
  amount:number;
  note:string;
  accountId?:string;
  origin:'legacy'|'event';
  runningOutstanding:number;
}

const asArray=<T>(value:unknown):T[]=>Array.isArray(value)?value as T[]:[];
const cleanString=(value:unknown)=>typeof value==='string'?value.trim():'';
const cleanDate=(value:unknown)=>{const date=cleanString(value);return /^\d{4}-\d{2}-\d{2}$/.test(date)?date:''};
const finiteNumber=(value:unknown)=>{const number=Number(value);return Number.isFinite(number)?number:0};

export function lendingRows(data: FinanceData,asOf?:string): LendingRow[] {
  const people = new Map<string, LendingRow>();
  for (const legacy of asArray<Record<string,unknown>>(data.seed.lending)) {
    const person=cleanString(legacy.person);
    if(!person)continue;
    const row = people.get(person) ?? { person, outstanding: 0, events: 0 };
    const snapshot=legacyLendingSnapshot(legacy,asOf);
    row.outstanding += snapshot.outstanding;
    row.events += snapshot.events;
    people.set(person, row);
  }
  for (const event of asArray<Record<string,unknown>>(data.state.events)) {
    const person=cleanString(event.person);
    const receivableDelta=finiteNumber(event.receivableDelta);
    if(asOf&&(!cleanDate(event.date)||cleanDate(event.date)>asOf))continue;
    if (!person || receivableDelta===0) continue;
    const row = people.get(person) ?? { person, outstanding: 0, events: 0 };
    row.outstanding += receivableDelta;
    row.events += 1;
    people.set(person, row);
  }
  return [...people.values()].sort((a, b) => b.outstanding - a.outstanding || a.person.localeCompare(b.person,'el'));
}

export function lendingHistory(data:FinanceData,asOf?:string):LendingHistoryRow[]{
  const raw:Array<Omit<LendingHistoryRow,'runningOutstanding'>>=[];
  for(const legacy of asArray<Record<string,unknown>>(data.seed.lending)){
    const person=cleanString(legacy.person);
    if(!person)continue;
    for(const [index,entry] of asArray<Record<string,unknown>>(legacy.entries).entries()){
      const date=cleanDate(entry.date);
      if(!date||(asOf&&date>asOf))continue;
      const lent=finiteNumber(entry.lent);
      const repaid=finiteNumber(entry.repaid);
      const haircut=finiteNumber(entry.haircut);
      if(lent>0)raw.push({id:`legacy-${person}-${date}-${index}-lent`,person,date,action:'lent',amount:lent,note:'Ιστορικό δανεικών',origin:'legacy'});
      if(repaid>0)raw.push({id:`legacy-${person}-${date}-${index}-repaid`,person,date,action:'repaid',amount:repaid,note:'Ιστορικό επιστροφής',origin:'legacy'});
      if(haircut>0)raw.push({id:`legacy-${person}-${date}-${index}-forgiven`,person,date,action:'forgiven',amount:haircut,note:'Χάρισμα / διαγραφή οφειλής',origin:'legacy'});
    }
  }
  for(const event of asArray<Record<string,unknown>>(data.state.events)){
    const person=cleanString(event.person);
    const date=cleanDate(event.date);
    const amount=finiteNumber(event.amount);
    const kind=cleanString(event.kind);
    if(!person||!date||amount<=0||(asOf&&date>asOf))continue;
    const id=cleanString(event.id)||`event-${person}-${date}-${raw.length}`;
    const note=cleanString(event.note)||(kind==='repayment'?'Επιστροφή δανεικών':kind==='lending_writeoff'?'Διαγραφή απαίτησης':'Πλήρωσα για άλλον');
    const accountId=cleanString(event.accountId)||cleanString(kind==='repayment'?event.toAccountId:event.fromAccountId)||undefined;
    if(kind==='lending')raw.push({id,person,date,action:'lent',amount,note,accountId,origin:'event'});
    if(kind==='repayment')raw.push({id,person,date,action:'repaid',amount,note,accountId,origin:'event'});
    if(kind==='lending_writeoff')raw.push({id,person,date,action:'forgiven',amount,note,origin:'event'});
  }
  const running=new Map<string,number>();
  const chronological=[...raw].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  const withRunning=chronological.map(row=>{const current=running.get(row.person)??0;const next=row.action==='lent'?current+row.amount:Math.max(0,current-row.amount);running.set(row.person,next);return {...row,runningOutstanding:next}});
  return withRunning.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
}

export function lendingOutstandingFor(data:FinanceData,person:string,asOf?:string){const target=cleanString(person);return target?lendingRows(data,asOf).find(row=>row.person===target)?.outstanding??0:0}

/** Conservative UI ceiling for a dated repayment. A future lending event can
 * replenish the final balance after a later repayment has exhausted it, so
 * checking only the entered and final dates is insufficient. Include each
 * dated receivable decrease from canonical events and reconstructed legacy
 * history; preserve incomplete legacy snapshots as documented. This is UI
 * preflight, not an atomic server/RPC validation substitute (I22.05). */
export function lendingRepaymentLimit(data:FinanceData,person:string,date:string){
  const target=cleanString(person);
  if(!target||!isValidDateOnly(date))return 0;
  const checkpoints=new Set<string>([date]);
  for(const event of asArray<Record<string,unknown>>(data.state.events)){
    const eventDate=cleanDate(event.date);
    if(cleanString(event.person)===target&&isValidDateOnly(eventDate)&&eventDate>date&&
      finiteNumber(event.receivableDelta)<0)checkpoints.add(eventDate);
  }
  for(const legacy of asArray<Record<string,unknown>>(data.seed.lending)){
    if(cleanString(legacy.person)!==target)continue;
    for(const entry of asArray<Record<string,unknown>>(legacy.entries)){
      const entryDate=cleanDate(entry.date);
      if(isValidDateOnly(entryDate)&&entryDate>date&&
        (finiteNumber(entry.repaid)>0||finiteNumber(entry.haircut)>0))checkpoints.add(entryDate);
    }
  }
  let limit=lendingOutstandingFor(data,target);
  for(const checkpoint of checkpoints)limit=Math.min(limit,lendingOutstandingFor(data,target,checkpoint));
  return Math.max(0,limit);
}

const LENDING_EVENT_KINDS=new Set(['lending','repayment','lending_writeoff']);

export function isSeededLendingPerson(data:FinanceData,person:string){
  const key=cleanString(person).toLocaleLowerCase('el-GR');
  if(!key)return false;
  return asArray<Record<string,unknown>>(data.seed.lending).some(legacy=>cleanString(legacy.person).toLocaleLowerCase('el-GR')===key);
}

export function canDeleteLendingPerson(data:FinanceData,person:string):{ok:boolean;reason?:string}{
  const target=cleanString(person);
  if(!target)return {ok:false,reason:'Διάλεξε πρόσωπο.'};
  if(isSeededLendingPerson(data,target))return {ok:false,reason:'Το πρόσωπο ανήκει στο αρχικό ιστορικό αρχείο και δεν μπορεί να διαγραφεί οριστικά.'};
  const events=data.state.events??[];
  const personEvents=events.filter(event=>cleanString(event.person)===target&&LENDING_EVENT_KINDS.has(event.kind));
  const ids=new Set(personEvents.map(event=>event.id));
  const hasShared=personEvents.some(event=>Boolean(event.sharedPurchaseGroupId||event.repaymentForEventId))||
    events.some(event=>event.repaymentForEventId&&ids.has(event.repaymentForEventId));
  if(hasShared)return {ok:false,reason:'Το πρόσωπο συνδέεται με επιμερισμένη αγορά. Επεξεργάσου την από τις Συναλλαγές.'};
  return {ok:true};
}

export function renameLendingPerson(data:FinanceData,oldPerson:string,newRawPerson:string,now=new Date().toISOString()):FinanceData{
  const current=cleanString(oldPerson);
  const next=cleanString(newRawPerson);
  if(!current||!next)throw new Error('Συμπλήρωσε έγκυρο όνομα προσώπου.');
  if(current===next)return data;
  if(isSeededLendingPerson(data,current))throw new Error('Τα ονόματα του αρχικού ιστορικού δεν μετονομάζονται.');
  const nextKey=next.toLocaleLowerCase('el-GR');
  if(lendingRows(data).some(row=>row.person!==current&&row.person.toLocaleLowerCase('el-GR')===nextKey)){
    throw new Error('Υπάρχει ήδη πρόσωπο με αυτό το όνομα.');
  }
  const events=(data.state.events??[]).map(event=>cleanString(event.person)===current?{...event,person:next,updatedAt:now}:event);
  const lendingPlans=(data.state.lendingPlans??[]).map(plan=>cleanString(plan.person)===current?{...plan,person:next}:plan);
  const lendingCustom=(data.state.lendingCustom??[]).map(item=>{
    if(!item||typeof item!=='object')return item;
    const rec=item as Record<string,unknown>;
    return cleanString(rec.person)===current?{...rec,person:next}:item;
  });
  return {...data,state:{...data.state,events,lendingPlans,lendingCustom}};
}

export function deleteLendingPerson(data:FinanceData,person:string):FinanceData{
  const target=cleanString(person);
  const guard=canDeleteLendingPerson(data,target);
  if(!guard.ok)throw new Error(guard.reason||'Δεν επιτρέπεται η διαγραφή του προσώπου.');
  const removedIds=new Set((data.state.events??[]).filter(event=>cleanString(event.person)===target&&LENDING_EVENT_KINDS.has(event.kind)).map(event=>event.id));
  const events=(data.state.events??[]).filter(event=>!removedIds.has(event.id)&&(!event.feeForEventId||!removedIds.has(event.feeForEventId)));
  const lendingPlans=(data.state.lendingPlans??[]).filter(plan=>cleanString(plan.person)!==target);
  const lendingCustom=(data.state.lendingCustom??[]).filter(item=>{
    if(!item||typeof item!=='object')return true;
    return cleanString((item as Record<string,unknown>).person)!==target;
  });
  return {...data,state:{...data.state,events,lendingPlans,lendingCustom}};
}
