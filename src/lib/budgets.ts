import { expenseAllocations } from './financeProjections.js';
import { categoryKey, categoryPath, categoryTree } from './categories.js';
import { resolveCategoryIdentity, resolveSubcategoryIdentity } from './categoryIdentity.js';
import { moneyToCents, centsToMoney } from './money.js';
import { pendingScheduled } from './scheduled.js';
import { recurringPriceAt } from './recurringVariable.js';
import { activeRecurringItems, nextRecurringDate, recurringCycleRemaining, recurringOverdueDates } from './recurring.js';
import type { FinanceData, MonthlyBudget } from '../types.js';

type BudgetStatus = 'ok' | 'near' | 'exceeded';
type BudgetScope = MonthlyBudget['scope'];

interface BudgetProgress {
  id: string;
  month: string;
  scope: BudgetScope;
  category?: string;
  subcategory?: string;
  carryover: boolean;
  carried: number;
  baseLimit: number;
  limit: number;
  used: number;
  rawUsed: number;
  remaining: number;
  projectedDue: number;
  projectedUsed: number;
  projectedRemaining: number;
  ratio: number;
  alertThreshold: number;
  status: BudgetStatus;
  projectedStatus: BudgetStatus;
}

interface BudgetCommitment {
  id: string;
  date: string;
  category: string;
  subcategory?: string;
  amount: number;
  source: 'scheduled' | 'recurring';
  originalDueDate?:string;
}

const DEFAULT_ALERT_THRESHOLD = .8;
const normalize = (value?:string) => categoryKey(value??'');
const pair = (cat?:string,sub?:string) => `${normalize(cat)}\u001f${normalize(sub)}`;
const cents=(amount:number)=>moneyToCents(amount);
const money=(value:number)=>centsToMoney(value);
const prevMonth=(month:string)=>{
  const [year,m]=month.split('-').map(Number);
  return new Date(Date.UTC(year,m-2,1)).toISOString().slice(0,7);
};

function add(target:Map<string,number>,key:string,amountCents:number){
  if(!key||!Number.isSafeInteger(amountCents)||amountCents===0)return;
  target.set(key,(target.get(key)??0)+amountCents);
}

/** Two views from the SAME posting rows. Never add category+subcategory views
 * together: a split is allocated by its actual parts exactly once. */
function spending(data:FinanceData,month:string,asOf?:string){
  const categories=new Map<string,number>(),subcategories=new Map<string,number>();
  const categoryNames=new Map<string,string>(),subcategoryNames=new Map<string,string>();
  for(const row of expenseAllocations(data,month,asOf)){
    const {category,subcategory,cents:amountCents}=row;
    categoryNames.set(normalize(category),category);
    add(categories,normalize(category),amountCents);
    if(subcategory){
      subcategoryNames.set(pair(category,subcategory),categoryPath(category,subcategory));
      add(subcategories,pair(category,subcategory),amountCents);
    }
  }
  return {categories,subcategories,categoryNames,subcategoryNames};
}

export function categoryBudgetSpending(data:FinanceData,month:string,asOf?:string){
  const allocations=spending(data,month,asOf);
  const result=new Map<string,number>();
  // The actual posting (including a confirmed legacy split part) owns the
  // display label; the budget rollups use normalized identity/aliases.
  for(const [key,value] of allocations.categories)
    result.set(allocations.categoryNames.get(key)??key,money(value));
  return result;
}

export function subcategoryBudgetSpending(data:FinanceData,month:string,asOf?:string){
  const allocations=spending(data,month,asOf);
  const result=new Map<string,number>();
  for(const [key,value] of allocations.subcategories)
    result.set(allocations.subcategoryNames.get(key)??key.replace('\u001f',' › '),money(value));
  return result;
}

function identities(data:FinanceData,budget:MonthlyBudget){
  const records=data.state.settings.categoryIdentities??{};
  const category=budget.categoryIdentityId?records[budget.categoryIdentityId]:undefined;
  const subcategory=budget.subcategoryIdentityId?records[budget.subcategoryIdentityId]:undefined;
  const cats=new Set([budget.category,category?.label,...(category?.aliases??[])].filter((v):v is string=>Boolean(v)).map(normalize));
  const subs=new Set([budget.subcategory,subcategory?.label,...(subcategory?.aliases??[])].filter((v):v is string=>Boolean(v)).map(normalize));
  return {cats,subs};
}

export function matchingBudget(data:FinanceData,a:MonthlyBudget,b:MonthlyBudget){
  if(a.scope!==b.scope)return false;
  if(a.scope==='overall')return true;
  const aa=identities(data,a),bb=identities(data,b);
  const parentMatches=a.categoryIdentityId&&b.categoryIdentityId
    ?a.categoryIdentityId===b.categoryIdentityId:[...aa.cats].some(name=>bb.cats.has(name));
  if(!parentMatches)return false;
  if(a.scope!=='subcategory')return true;
  return a.subcategoryIdentityId&&b.subcategoryIdentityId
    ?a.subcategoryIdentityId===b.subcategoryIdentityId:[...aa.subs].some(name=>bb.subs.has(name));
}

/** Resolve historical labels/aliases to their still-active path without assigning
 * an unrelated identity. Copies do not implicitly relocate a moved budget. */
export function activeBudgetPath(data:FinanceData,budget:Pick<MonthlyBudget,'scope'|'category'|'subcategory'|'categoryIdentityId'|'subcategoryIdentityId'>){
  if(budget.scope==='overall')return {category:undefined,subcategory:undefined,categoryIdentityId:undefined,subcategoryIdentityId:undefined};
  const settings=data.state.settings,records=settings.categoryIdentities??{};
  const parent=budget.categoryIdentityId?records[budget.categoryIdentityId]:resolveCategoryIdentity(settings,'expense',budget.category??'');
  if(!parent||parent.kind!=='expense'||parent.parentId)return null;
  const category=categoryTree(settings,'expense').find(item=>normalize(item.name)===normalize(parent.label));
  if(!category)return null;
  const categoryIdentityId=records[parent.id]?parent.id:undefined;
  if(budget.scope==='category')return {category:category.name,subcategory:undefined,categoryIdentityId,subcategoryIdentityId:undefined};
  const child=budget.subcategoryIdentityId?records[budget.subcategoryIdentityId]:resolveSubcategoryIdentity(settings,'expense',category.name,budget.subcategory??'');
  if(!child||child.kind!=='expense'||child.parentId!==parent.id)return null;
  const subcategory=category.subcategories.find(label=>normalize(label)===normalize(child.label));
  if(!subcategory)return null;
  return {category:category.name,subcategory,categoryIdentityId,subcategoryIdentityId:records[child.id]?child.id:undefined};
}

function useBudget(data:FinanceData,budget:MonthlyBudget,allocation:ReturnType<typeof spending>){
  if(budget.scope==='overall')return [...allocation.categories.values()].reduce((a,b)=>a+b,0);
  const {cats,subs}=identities(data,budget);
  if(budget.scope==='category')return [...allocation.categories].reduce((n,[key,value])=>n+(cats.has(key)?value:0),0);
  return [...allocation.subcategories].reduce((n,[key,value])=>{
    const [cat,sub]=key.split('\u001f');
    return n+(cats.has(cat)&&subs.has(sub)?value:0);
  },0);
}

function monthlyBudgets(data:FinanceData,month:string){
  return (data.state.budgets??[]).filter(b=>b.month===month&&b.amount>0)
    .slice().sort((a,b)=>a.scope.localeCompare(b.scope)||(a.category??'').localeCompare(b.category??'','el')||a.id.localeCompare(b.id));
}

/** Explicit, known but NOT booked obligations. Never conflate independent
 * Scheduled and Recurring facts by same-looking date/name/amount: no canonical
 * link between these separate source rows is available. Variable recurring
 * amounts are advisory estimates, not known exact due commitments. */
export function budgetProjectedCommitments(data:FinanceData,month:string,asOf:string):BudgetCommitment[]{
  const end=`${month}-${new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate()}`;
  if(end<asOf)return [];
  const result:BudgetCommitment[]=[];
  const scheduled=pendingScheduled(data).filter(item=>item.kind==='expense'&&item.dueDate>asOf&&item.dueDate<=end&&
    item.dueDate.startsWith(month+'-')&&!item.completedEventId&&item.category&&Number(item.amount)>0);
  for(const item of scheduled)result.push({id:item.id,date:item.dueDate,category:item.category!,subcategory:item.subcategory,
    amount:Number(item.amount),source:'scheduled'});
  // A budget can target a later month than the next occurrence after asOf.
  // Resolve the target month with the one canonical Recurring cadence engine.
  const monthStart=`${month}-01`;
  const targetAsOf=monthStart>asOf?monthStart:asOf;
  for(const item of activeRecurringItems(data)){
    if(!item.category)continue;
    const nextDate=nextRecurringDate(data,item,targetAsOf);
    // Current-period known fixed arrears are an assumed settlement today,
    // just as in liquidity forecasting. Never rewrite a closed past budget.
    const overdue=month===asOf.slice(0,7)?recurringOverdueDates(data,item,asOf):[];
    for(const due of [...overdue,...(nextDate&&nextDate.startsWith(month+'-')&&nextDate>=asOf?[nextDate]:[])]){
      const price=recurringPriceAt(item,due);
      if(!price||price.amountMode==='variable')continue;
      const remaining=recurringCycleRemaining(data,item,due,end);
      if(remaining===null||remaining<=0)continue;
      const past=due<asOf;
      result.push({id:past?item.id+':'+due:item.id,date:past?asOf:due,category:item.category,subcategory:item.subcategory,
        amount:remaining,source:'recurring',...(past?{originalDueDate:due}:{})});
    }
  }
  return result;
}

/** On status-only surfaces, skip unrendered future commitments. Reports and
 * budget editors retain the full default, nonposting projection contract. */
export function budgetProgress(data:FinanceData,month:string,asOf?:string,includeProjectedDue=true):BudgetProgress[]{
  const selected=monthlyBudgets(data,month);
  if(!selected.length)return [];
  const previousSpending=new Map<string,ReturnType<typeof spending>>();
  const spent=(m:string,cutoff?:string)=>{
    const key=`${m}:${cutoff??''}`;
    const cached=previousSpending.get(key);
    if(cached)return cached;
    const s=spending(data,m,cutoff);previousSpending.set(key,s);return s;
  };
  const previousCarry=(budget:MonthlyBudget,depth:number):number=>{
    if(!budget.carryover||depth>24)return 0;
    const previousMonth=prevMonth(budget.month);
    const parent=monthlyBudgets(data,previousMonth).find(b=>matchingBudget(data,budget,b));
    if(!parent)return 0;
    const before=cents(parent.amount)+previousCarry(parent,depth+1);
    const used=Math.max(0,useBudget(data,parent,spent(previousMonth)));
    return Math.max(0,before-used);
  };
  const actual=spent(month,asOf);
  const commitments=asOf&&includeProjectedDue?budgetProjectedCommitments(data,month,asOf):[];
  // Prepare each independent obligation once, not once per budget. Preserve
  // the existing normalized pair matching and per-obligation cents/order.
  const projected=commitments.map(obligation=>({
    category:normalize(obligation.category),
    subcategoryKeys:obligation.subcategory?pair(obligation.category,obligation.subcategory).split('\u001f'):undefined,
    cents:cents(obligation.amount)
  }));
  return selected.map(budget=>{
    const usedCents=useBudget(data,budget,actual);
    const carriedCents=previousCarry(budget,0);
    const baseCents=cents(budget.amount),limitCents=baseCents+carriedCents;
    const used=Math.max(0,usedCents);
    const future=!projected.length?0:budget.scope==='overall'?projected.reduce((sum,row)=>sum+row.cents,0):(()=>{
      const {cats,subs}=identities(data,budget);
      return projected.reduce((sum,row)=>{
        if(budget.scope==='category')return sum+(cats.has(row.category)?row.cents:0);
        const keys=row.subcategoryKeys;
        return sum+(keys&&cats.has(keys[0])&&subs.has(keys[1])?row.cents:0);
      },0);
    })();
    const threshold=Math.min(.99,Math.max(.5,Number(budget.alertThreshold??DEFAULT_ALERT_THRESHOLD)));
    const ratio=limitCents>0?used/limitCents:0,projectedUsed=Math.max(0,usedCents+future);
    const projectedRatio=limitCents>0?projectedUsed/limitCents:0;
    const status=(r:number):BudgetStatus=>r>1?'exceeded':r>=threshold?'near':'ok';
    return {id:budget.id,month,scope:budget.scope,category:budget.category,subcategory:budget.subcategory,
      carryover:Boolean(budget.carryover),carried:money(carriedCents),baseLimit:money(baseCents),limit:money(limitCents),
      used:money(used),rawUsed:money(usedCents),remaining:money(limitCents-used),
      projectedDue:money(future),projectedUsed:money(projectedUsed),projectedRemaining:money(limitCents-projectedUsed),
      ratio,alertThreshold:threshold,status:status(ratio),projectedStatus:status(projectedRatio)};
  });
}

export function normalizeBudget(input:MonthlyBudget):MonthlyBudget{
  const amount=Number(input.amount);
  if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(input.month))throw new Error('Διάλεξε έγκυρο μήνα για το budget.');
  if(!Number.isFinite(amount)||amount<=0||!Number.isSafeInteger(cents(amount))||Math.abs(amount*100-cents(amount))>1e-6)
    throw new Error('Το όριο budget πρέπει να είναι θετικό ποσό σε ακριβή λεπτά ευρώ.');
  const category=input.scope==='overall'?undefined:input.category?.trim();
  const subcategory=input.scope==='subcategory'?input.subcategory?.trim():undefined;
  if(input.scope!=='category'&&input.scope!=='subcategory'&&input.scope!=='overall')
    throw new Error('Διάλεξε έγκυρο τύπο προϋπολογισμού.');
  if(input.scope!=='overall'&&!category)throw new Error('Διάλεξε κατηγορία για το συγκεκριμένο budget.');
  if(input.scope==='subcategory'&&!subcategory)throw new Error('Διάλεξε υποκατηγορία για το όριο.');
  const threshold=Number(input.alertThreshold??DEFAULT_ALERT_THRESHOLD);
  if(!Number.isFinite(threshold))throw new Error('Συμπλήρωσε έγκυρο ποσοστό προειδοποίησης.');
  const alertThreshold=Math.min(.99,Math.max(.5,threshold));
  return {...input,amount:money(cents(amount)),category,subcategory,
    categoryIdentityId:input.scope==='overall'?undefined:input.categoryIdentityId,
    subcategoryIdentityId:input.scope==='subcategory'?input.subcategoryIdentityId:undefined,
    carryover:input.carryover===true,alertThreshold};
}

export function budgetStableId(month:string,scope:BudgetScope,category?:string,subcategory?:string,categoryId?:string,subcategoryId?:string){
  const suffix=scope==='overall'?'overall':scope==='subcategory'
    ?`sub:${encodeURIComponent(categoryId||normalize(category))}:${encodeURIComponent(subcategoryId||normalize(subcategory))}`
    :encodeURIComponent(normalize(category));
  return `budget:${month}:${suffix}`;
}

/** Copy only active, absent budget identities; preserve existing limits and carryover semantics. */
export function copyableBudgetDefinitions(data:FinanceData,fromMonth:string,toMonth:string){
  if(fromMonth===toMonth)return [];
  const rows=data.state.budgets??[];
  const target=rows.filter(row=>row.month===toMonth);
  const result:MonthlyBudget[]=[];
  for(const previous of rows.filter(row=>row.month===fromMonth)){
    const path=activeBudgetPath(data,previous);
    if(!path)continue;
    const next=normalizeBudget({...previous,...path,month:toMonth,id:budgetStableId(toMonth,previous.scope,path.category,path.subcategory,path.categoryIdentityId,path.subcategoryIdentityId)});
    if([...target,...result].some(row=>row.id===next.id||matchingBudget(data,row,next)))continue;
    // IDs must also be unique across the full collection.
    if(rows.some(row=>row.id===next.id))continue;
    result.push(next);
  }
  return result;
}

export function withCopiedBudgetDefinitions(data:FinanceData,fromMonth:string,toMonth:string,now=new Date().toISOString()):FinanceData{
  const copies=copyableBudgetDefinitions(data,fromMonth,toMonth).map(row=>({...row,createdAt:now,updatedAt:now}));
  if(!copies.length)throw new Error('Δεν υπάρχουν διαθέσιμα όρια προς αντιγραφή.');
  if((data.state.budgets??[]).length+copies.length>10000)throw new Error('Ξεπεράστηκε το όριο προϋπολογισμών.');
  return {...data,state:{...data.state,budgets:[...(data.state.budgets??[]),...copies]}};
}

function sameBudgetSnapshot(a:MonthlyBudget,b:MonthlyBudget){
  return a.id===b.id&&a.month===b.month&&a.scope===b.scope&&a.category===b.category&&a.subcategory===b.subcategory&&
    a.categoryIdentityId===b.categoryIdentityId&&a.subcategoryIdentityId===b.subcategoryIdentityId&&a.amount===b.amount&&
    a.alertThreshold===b.alertThreshold&&a.carryover===b.carryover&&a.createdAt===b.createdAt&&a.updatedAt===b.updatedAt;
}

/** Replace precisely the reviewed definition, or create a new distinct one. */
export function withBudgetDefinition(data:FinanceData,requested:MonthlyBudget,expected:MonthlyBudget|null):FinanceData{
  const rows=data.state.budgets??[],next=normalizeBudget(requested);
  const original=expected?rows.find(row=>row.id===expected.id):undefined;
  if(expected&&(!original||!sameBudgetSnapshot(original,expected)))throw new Error('Ο προϋπολογισμός έχει αλλάξει. Ανανέωσε τα στοιχεία.');
  const sameScope=original&&original.month===next.month&&matchingBudget(data,original,next);
  // Existing historical/retired paths may be edited in place, never recreated as new ones.
  const unchangedPath=original&&original.scope===next.scope&&original.month===next.month&&original.category===next.category&&original.subcategory===next.subcategory&&original.categoryIdentityId===next.categoryIdentityId&&original.subcategoryIdentityId===next.subcategoryIdentityId;
  const path=unchangedPath?null:activeBudgetPath(data,next);
  if(!unchangedPath&&!path)throw new Error('Η κατηγορία δεν είναι ενεργή. Διάλεξε διαθέσιμη κατηγορία.');
  const candidate={...next,...(path??{}),id:sameScope?original.id:next.id,createdAt:original?.createdAt??next.createdAt};
  if(rows.some(row=>row.id!==original?.id&&(row.id===candidate.id||(row.month===candidate.month&&matchingBudget(data,row,candidate)))))throw new Error('Υπάρχει ήδη όριο για αυτή την περίοδο και κατηγορία.');
  if(!original&&rows.length>=10000)throw new Error('Ξεπεράστηκε το όριο προϋπολογισμών.');
  return {...data,state:{...data.state,budgets:original?rows.map(row=>row.id===original.id?candidate:row):[...rows,candidate]}};
}

export function withoutBudgetDefinition(data:FinanceData,expected:MonthlyBudget):FinanceData{
  const rows=data.state.budgets??[];
  const original=rows.find(row=>row.id===expected.id);
  if(!original||!sameBudgetSnapshot(original,expected))throw new Error('Ο προϋπολογισμός έχει αλλάξει. Ανανέωσε τα στοιχεία.');
  return {...data,state:{...data.state,budgets:rows.filter(row=>row.id!==expected.id)}};
}
