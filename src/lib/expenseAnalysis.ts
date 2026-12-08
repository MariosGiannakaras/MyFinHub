import type { ExpenseAnalysisEdit, ExpenseClass, FinanceData } from '../types.js';
import { categoryKey } from './categories.js';
import { monthlyFlow, monthRange } from './domain.js';
import { expenseAllocations } from './financeProjections.js';
import { centsToMoney, moneyToCents } from './money.js';

const validClass=(value:unknown):value is ExpenseClass=>value==='needs'||value==='wants'||value==='unclassified';
const allocationKey=(sourceId:string,partId?:string)=>JSON.stringify([sourceId,partId??null]);
const direction=(cents:number)=>cents<0?'refund' as const:'expense' as const;
const overrideKey=(sourceId:string,partId:string|undefined,kind:'expense'|'refund')=>JSON.stringify([sourceId,partId??null,kind]);
type Allocation=ReturnType<typeof expenseAllocations>[number];
const fingerprint=(row:Allocation)=>JSON.stringify([row.date,row.cents,row.category,row.subcategory??null,row.partLabel??null,row.note]);

/** Report-only classification of canonical actual expense allocations.
 * Stable historical IDs resolve aliases and moved/retired categories.
 * No refund inherits a default: only an explicit owner attribution is evidence. */
export function expenseAnalysis(data:FinanceData,month:string,asOf:string){
  const settings=data.state.settings;
  const preferences=settings.expenseAnalysis;
  const defaults=preferences?.categoryDefaults??{};
  const overrides=new Map((preferences?.overrides??[]).map(row=>[overrideKey(row.sourceId,row.partId,row.direction),row.classification]));
  const identities=Object.values(settings.categoryIdentities??{}).filter(row=>row.kind==='expense');
  const labelKey=(parent:string|null,label:string)=>JSON.stringify([parent,categoryKey(label)]);
  const paths=new Map<string,string|null>();
  for(const record of identities){
    for(const parent of record.parentId?[record.parentId,...(record.parentAliases??[])]:[null]){
      for(const label of [record.label,...(record.aliases??[])]){
        const path=labelKey(parent,label),prior=paths.get(path);
        paths.set(path,prior!==undefined&&prior!==record.id?null:record.id);
      }
    }
  }
  const getDefault=(id:string|null|undefined)=>id&&Object.hasOwn(defaults,id)&&validClass(defaults[id])?defaults[id]:undefined;
  const counts=new Map<string,number>();
  const classify=(row:Allocation):ExpenseClass=>{
    if(counts.get(allocationKey(row.sourceId,row.partId))!==1)return 'unclassified';
    const explicit=overrides.get(overrideKey(row.sourceId,row.partId,direction(row.cents)));
    if(validClass(explicit))return explicit;
    // Do not infer a refund's original purchase class from the merchant, note or taxonomy.
    if(row.cents<0)return 'unclassified';
    const parent=paths.get(labelKey(null,row.category));
    const child=parent&&row.subcategory?paths.get(labelKey(parent,row.subcategory)):undefined;
    return getDefault(child)??getDefault(parent)??'unclassified';
  };
  const totals:Record<ExpenseClass,number>={needs:0,wants:0,unclassified:0};
  const range=monthRange(month);
  const actual=asOf>=range.start;
  const allocations=actual?expenseAllocations(data,month,asOf):[];
  for(const row of allocations){const key=allocationKey(row.sourceId,row.partId);counts.set(key,(counts.get(key)??0)+1)}
  const classified=allocations.map(row=>{
    const classification=classify(row);
    totals[classification]+=row.cents;
    return {...row,classification,editable:counts.get(allocationKey(row.sourceId,row.partId))===1,explicit:overrides.get(overrideKey(row.sourceId,row.partId,direction(row.cents))),fingerprint:fingerprint(row)};
  });
  const flow=actual?monthlyFlow(data,month,asOf):{income:0,saving:0};
  const income=moneyToCents(flow.income),saving=moneyToCents(flow.saving);
  const rows=(['needs','wants','unclassified'] as const).map(classification=>({
    classification,amount:centsToMoney(totals[classification]),
    incomeRatio:income>0?totals[classification]/income:null,
  }));
  return {
    rows,allocations:classified,income:centsToMoney(income),saving:centsToMoney(saving),
    savingRatio:income>0?saving/income:null,
    netExpense:centsToMoney(totals.needs+totals.wants+totals.unclassified),
  };
}

/** Apply one explicitly selected analytical change to the current revision.
 * A stale locator or stale prior choice cannot silently reclassify another allocation. */
export function applyExpenseAnalysisEdit(data:FinanceData,edit:ExpenseAnalysisEdit):FinanceData{
  const settings=data.state.settings;
  const previous=settings.expenseAnalysis??{categoryDefaults:{},overrides:[]};
  let categoryDefaults={...previous.categoryDefaults};
  let overrides=previous.overrides;
  const stale=()=>new Error('Η ταξινόμηση ή η συναλλαγή έχει αλλάξει. Φόρτωσε ξανά τα στοιχεία.');
  if(edit.classification!==undefined&&!validClass(edit.classification))throw stale();
  if(edit.kind==='category'){
    const identities=settings.categoryIdentities??{};
    const identity=Object.hasOwn(identities,edit.identityId)?identities[edit.identityId]:undefined;
    const prior=Object.hasOwn(categoryDefaults,edit.identityId)?categoryDefaults[edit.identityId]:undefined;
    if(!identity||identity.id!==edit.identityId||identity.kind!=='expense'||prior!==edit.expected)throw stale();
    if(edit.classification===undefined)delete categoryDefaults[edit.identityId];
    else categoryDefaults={...categoryDefaults,[edit.identityId]:edit.classification};
  }else{
    const key=allocationKey(edit.sourceId,edit.partId);
    const matches=expenseAnalysis(data,edit.month,edit.asOf).allocations.filter(row=>allocationKey(row.sourceId,row.partId)===key);
    if(matches.length!==1||matches[0].fingerprint!==edit.fingerprint||matches[0].explicit!==edit.expected)throw stale();
    const kind=direction(matches[0].cents);
    overrides=overrides.filter(row=>allocationKey(row.sourceId,row.partId)!==key||row.direction!==kind);
    if(edit.classification!==undefined)overrides=[...overrides,{sourceId:edit.sourceId,...(edit.partId!==undefined?{partId:edit.partId}:{}),direction:kind,classification:edit.classification}];
  }
  if(edit.classification===edit.expected)return data;
  return {...data,state:{...data.state,settings:{...settings,expenseAnalysis:{categoryDefaults,overrides}}}};
}
