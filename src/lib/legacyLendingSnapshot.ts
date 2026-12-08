import { isValidDateOnly } from './dateOnly.js';
import { centsToMoney, moneyToCents } from './money.js';

const asArray=<T>(value:unknown):T[]=>Array.isArray(value)?value as T[]:[];
const cleanString=(value:unknown)=>typeof value==='string'?value.trim():'';
const cleanDate=(value:unknown)=>{const date=cleanString(value);return /^\d{4}-\d{2}-\d{2}$/.test(date)?date:''};
const finiteNumber=(value:unknown)=>{const number=Number(value);return Number.isFinite(number)?number:0};

type LegacyLendingSnapshot={outstanding:number;events:number;reconstructed:boolean};

/** Reconstruct a legacy receivable as-of only when the original entries form
 * a complete, valid cent-exact history matching the imported final balance.
 * Incomplete workbooks keep their original documented snapshot, never an
 * invented historic balance or a destructive correction. */
export function legacyLendingSnapshot(
  legacy:unknown,asOf?:string
):LegacyLendingSnapshot{
  const record:{outstanding?:unknown;entries?:unknown}=legacy&&typeof legacy==='object'
    ?legacy as {outstanding?:unknown;entries?:unknown}:{};
  const fallback=finiteNumber(record.outstanding);
  const entries=asArray<Record<string,unknown>>(record.entries);
  const preserved={outstanding:fallback,events:entries.length,reconstructed:false};
  if(!asOf||!isValidDateOnly(asOf)||entries.length===0)return preserved;
  const parsed:Array<{date:string;delta:number}>=[];
  for(const entry of entries){
    const date=cleanDate(entry.date);
    if(!isValidDateOnly(date))return preserved;
    let delta=0;
    for(const [kind,sign] of [['lent',1],['repaid',-1],['haircut',-1]] as const){
      const value=entry[kind];
      if(value===null||value===undefined)continue;
      if(typeof value!=='number'&&typeof value!=='string')return preserved;
      if(typeof value==='string'&&!value.trim())return preserved;
      const numeric=Number(value),amount=Math.round(numeric*100);
      if(!Number.isFinite(numeric)||numeric<0||!Number.isSafeInteger(amount)||
        Math.abs(numeric*100-amount)>1e-6)return preserved;
      delta+=sign*amount;
    }
    if(!Number.isSafeInteger(delta))return preserved;
    parsed.push({date,delta});
  }
  const expected=moneyToCents(fallback);
  if(!Number.isSafeInteger(expected)||expected<0||Math.abs(fallback*100-expected)>1e-6)return preserved;
  const sorted=parsed.sort((a,b)=>a.date.localeCompare(b.date));
  let running=0,at=0,count=0;
  for(const row of sorted){
    running+=row.delta;
    if(!Number.isSafeInteger(running)||running<0)return preserved;
    if(row.date<=asOf){at=running;count+=1}
  }
  if(running!==expected)return preserved;
  return {outstanding:centsToMoney(at),events:count,reconstructed:true};
}
