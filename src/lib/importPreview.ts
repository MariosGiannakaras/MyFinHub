import { isValidDateStamp } from './dateOnly.js';
import { isSupportedFinanceSchemaVersion } from './schemaVersion.js';
import type { FinanceData } from '../types.js';

/**
 * Bounded client-side preview only. The API remains the sole authoritative
 * validator of full finance relationships, limits and import authorization.
 */
export interface FinanceImportPreview {
  schemaVersion: number;
  updatedAt: string;
  accountCount: number;
  legacyTransactionCount: number;
  eventCount: number;
  comparison?:{
    currentUpdatedAt:string;
    transactions:{added:number;removed:number;changed:number};
    accounts:{added:number;removed:number;changed:number};
    recurring:{added:number;removed:number;changed:number};
    currentActiveRecurring:number;
    incomingActiveRecurring:number;
    currentSnapshotDate:string|null;
    incomingSnapshotDate:string|null;
    changedSnapshotAccounts:number|null;
    duplicateIds:number;
    unknownAccountReferences:number;
    unclassifiedExpenses:number;
    unresolvedReviews:number;
  };
}

const record=(value:unknown):value is Record<string,unknown> =>
  value!==null&&typeof value==='object'&&!Array.isArray(value);

const records=(value:unknown):Record<string,unknown>[]=>Array.isArray(value)?value.filter(record):[];
const object=(value:unknown):Record<string,unknown>=>record(value)?value:{};
const canonical=(value:unknown):string=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':record(value)?'{'+Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}':JSON.stringify(value)??'null';

function comparison(incoming:Record<string,unknown>,current:FinanceData):NonNullable<FinanceImportPreview['comparison']>{
  const summarize=(document:Record<string,unknown>)=>{
    const seed=object(document.seed),state=object(document.state),settings=object(state.settings);
    let duplicateIds=0;
    // Overrides and tombstones belong to seeded rows only, as in the
    // canonical legacy/recurring readers. Keep duplicate warnings independent
    // of visibility: a hidden seed can still collide with a custom identity.
    const combine=(initial:unknown,overrides:unknown,custom:unknown,deleted?:ReadonlySet<unknown>)=>{
      const result=new Map<string,Record<string,unknown>>();
      const seen=new Set<string>();
      const overrideRows=object(overrides);
      const add=(row:Record<string,unknown>,seeded:boolean)=>{
        if(typeof row.id!=='string'||!row.id)return;
        if(seen.has(row.id))duplicateIds++;
        seen.add(row.id);
        if(seeded&&deleted?.has(row.id))return;
        const override=seeded&&Object.hasOwn(overrideRows,row.id)?overrideRows[row.id]:undefined;
        result.set(row.id,record(override)?override:row);
      };
      for(const row of records(initial))add(row,true);
      for(const row of records(custom))add(row,false);
      return result;
    };
    // The engine merges account overrides into seeded account records;
    // a partial override is not the entire account and custom collisions
    // must not replace the seeded identity.
    const accounts=new Map<string,Record<string,unknown>>();
    const accountOverrides=object(settings.accountOverrides);
    for(const row of records(seed.accounts)){
      if(typeof row.id!=='string'||!row.id)continue;
      if(accounts.has(row.id))duplicateIds++;
      accounts.set(row.id,{...row,...object(accountOverrides[row.id]),id:row.id});
    }
    for(const row of records(settings.customAccounts)){
      if(typeof row.id!=='string'||!row.id)continue;
      if(accounts.has(row.id)){duplicateIds++;continue}
      accounts.set(row.id,row);
    }
    const recurring=combine(seed.recurring,state.recurringOverrides,state.recurringCustom);
    const deleted=new Set(Array.isArray(state.deleted)?state.deleted:Object.entries(object(state.deleted)).filter(([,flag])=>flag===true).map(([id])=>id));
    const legacy=combine(seed.transactions,state.overrides,state.customTransactions,deleted);
    const transactions=new Map<string,Record<string,unknown>>();
    for(const [id,row] of legacy)transactions.set('legacy:'+id,row);
    const events=combine(state.events,undefined,undefined);
    for(const [id,row] of events)transactions.set('event:'+id,row);
    const known=new Set([...accounts.keys(),'credit-card']);
    let unknownAccountReferences=0,unclassifiedExpenses=0;
    for(const row of transactions.values()){
      for(const id of [row.accountId,row.fromAccountId,row.toAccountId,...records(row.legs).map(leg=>leg.accountId)]){
        if(typeof id==='string'&&id&&!known.has(id))unknownAccountReferences++;
      }
      if((row.kind==='expense'||row.type==='expense')&&(!row.category||row.category==='Άλλο'))unclassifiedExpenses++;
    }
    const reviews=Object.values(object(state.reviewDecisions)).filter(record);
    const snapshot=records(seed.snapshots).filter(row=>typeof row.date==='string').sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0];
    return {accounts,recurring,transactions,duplicateIds,unknownAccountReferences,unclassifiedExpenses,
      unresolvedReviews:reviews.filter(row=>row.status!=='confirmed'&&row.status!=='kept').length,
      activeRecurring:[...recurring.values()].filter(row=>row.active===true&&row.status!=='paused'&&row.status!=='stopped').length,snapshot};
  };
  const old=summarize(current as unknown as Record<string,unknown>),next=summarize(incoming);
  const delta=(before:Map<string,Record<string,unknown>>,after:Map<string,Record<string,unknown>>)=>{
    let added=0,removed=0,changed=0;
    for(const [id,row] of after){const previous=before.get(id);if(!previous)added++;else if(canonical(previous)!==canonical(row))changed++}
    for(const id of before.keys())if(!after.has(id))removed++;
    return {added,removed,changed};
  };
  const currentSnapshotDate=typeof old.snapshot?.date==='string'?old.snapshot.date:null;
  const incomingSnapshotDate=typeof next.snapshot?.date==='string'?next.snapshot.date:null;
  const priorBalances=object(old.snapshot?.balances),nextBalances=object(next.snapshot?.balances);
  const changedSnapshotAccounts=currentSnapshotDate&&currentSnapshotDate===incomingSnapshotDate
    ?[...new Set([...Object.keys(priorBalances),...Object.keys(nextBalances)])].filter(id=>priorBalances[id]!==nextBalances[id]).length:null;
  return {currentUpdatedAt:current.updatedAt,transactions:delta(old.transactions,next.transactions),accounts:delta(old.accounts,next.accounts),
    recurring:delta(old.recurring,next.recurring),currentActiveRecurring:old.activeRecurring,incomingActiveRecurring:next.activeRecurring,
    currentSnapshotDate,incomingSnapshotDate,changedSnapshotAccounts,duplicateIds:next.duplicateIds,unknownAccountReferences:next.unknownAccountReferences,
    unclassifiedExpenses:next.unclassifiedExpenses,unresolvedReviews:next.unresolvedReviews};
}

export function previewFinanceImport(value:unknown,current?:FinanceData):FinanceImportPreview {
  if(!record(value)||typeof value.app!=='string'||!value.app.trim()||value.app.length>64||
    !record(value.seed)||!record(value.state)||
    !Array.isArray(value.seed.accounts)||!Array.isArray(value.seed.transactions)||
    (value.state.events!==undefined&&!Array.isArray(value.state.events))){
    throw new Error('Το JSON δεν έχει τη βασική δομή οικονομικού αντιγράφου MyFinHub. Δεν έγινε εισαγωγή.');
  }
  if(!isSupportedFinanceSchemaVersion(value.schemaVersion)){
    throw new Error('Η έκδοση του JSON δεν υποστηρίζεται από αυτή την εφαρμογή. Δεν έγινε εισαγωγή.');
  }
  if(!isValidDateStamp(value.updatedAt)){
    throw new Error('Το JSON δεν έχει έγκυρη ημερομηνία ενημέρωσης. Δεν έγινε εισαγωγή.');
  }
  return {
    schemaVersion:value.schemaVersion as number,
    updatedAt:value.updatedAt as string,
    accountCount:value.seed.accounts.length,
    legacyTransactionCount:value.seed.transactions.length,
    eventCount:Array.isArray(value.state.events)?value.state.events.length:0,
    ...(current?{comparison:comparison(value,current)}:{}),
  };
}
