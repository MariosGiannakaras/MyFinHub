import { accountBalances } from './domain.js';
import { expenseAllocations } from './financeProjections.js';
import { calendarMonthRange, monthOnlyToUtcDate } from './dateOnly.js';
import { categoryKey, categoryPath } from './categories.js';
import { transactionNoteParts } from './ui.js';
import { centsToMoney } from './money.js';
import { creditCards, creditDebtForCard, creditLimitForCard } from './cards.js';
import { lendingRows } from './lending.js';
import { activeLongTermLoanObligations } from './loans.js';
import { recurringMonthlyTotal } from './recurring.js';
import { operationalMonthlyFlow, savingsBreakdown } from './savings.js';
import { availableReportingMonth, reportingPeriodEndDate } from './reportingPeriod.js';
import type { FinanceData } from '../types.js';

function reportMonths(month:string,count=6){
  calendarMonthRange(month);
  return Array.from({length:count},(_,index)=>availableReportingMonth(month,index-(count-1))).filter((value):value is string=>value!==null);
}
function reportMonthLabel(month:string){const date=monthOnlyToUtcDate(month);if(!date)throw new Error('Μη έγκυρος μήνας.');return new Intl.DateTimeFormat('el-GR',{month:'short',year:'2-digit',timeZone:'UTC'}).format(date)}
export function monthEnd(month:string){return calendarMonthRange(month).end}

export function reportFlowSeries(data:FinanceData,month:string,count=6,asOf?:string){return reportMonths(month,count).map(value=>{const flow=operationalMonthlyFlow(data,value,asOf);return {month:value,label:reportMonthLabel(value),income:flow.income,expense:flow.expense,saving:flow.saving}})}

export function primaryAccountSeries(data:FinanceData,month:string,ids=['piraeus-payroll','piraeus-savings'],count=6,asOf?:string){return reportMonths(month,count).map(value=>{const balances=accountBalances(data,asOf?reportingPeriodEndDate(value,asOf):monthEnd(value));const row:Record<string,string|number>={month:value,label:reportMonthLabel(value)};for(const id of ids)row[id]=balances[id]||0;return row})}

export function subcategoryTotals(data:FinanceData,month:string,asOf?:string){
  const totals=new Map<string,{name:string;cents:number}>();
  for(const row of expenseAllocations(data,month,asOf)){
    const label=categoryPath(row.category,row.subcategory),key=categoryKey(label);
    totals.set(key,{name:label,cents:(totals.get(key)?.cents??0)+row.cents});
  }
  return [...totals.values()].map(({name,cents})=>({name,value:Math.max(0,centsToMoney(cents))})).filter(row=>row.value>.005).sort((a,b)=>b.value-a.value);
}

function relativeChange(current:number,previous:number|null){return previous===null?null:previous===0?(current===0?0:null):(current-previous)/Math.abs(previous)}
function average(values:number[]){return values.length?values.reduce((sum,value)=>sum+value,0)/values.length:0}

export function categoryMomentum(data:FinanceData,month:string,limit=10,asOf?:string){
  const current=subcategoryTotals(data,month,asOf);
  const previousMonth=availableReportingMonth(month,-1);
  const previous=previousMonth?new Map(subcategoryTotals(data,previousMonth).map(row=>[categoryKey(row.name),row.value])):null;
  return current.slice(0,limit).map(row=>{const previousValue=previous?(previous.get(categoryKey(row.name))??0):null;return {...row,previous:previousValue,change:relativeChange(row.value,previousValue)}});
}

type ReportExpenseCounterparty={key:string;title:string;category:string;amount:number;share:number|null;count:number;lastDate:string};

export function reportExpenseCounterparties(data:FinanceData,month:string,limit=5,asOf?:string):ReportExpenseCounterparty[]{
  const directory=new Map((data.state.counterparties??[]).map(item=>[item.id,item.displayName]));
  const grouped=new Map<string,{key:string;title:string;category:string;cents:number;sources:Set<string>;lastDate:string}>();
  for(const row of expenseAllocations(data,month,asOf)){
    // Only positive purchase allocations belong in this deliberately gross
    // ranking. Refunds remain signed in the net category/budget reports.
    if(row.cents<=0)continue;
    const category=categoryPath(row.category,row.subcategory);
    const identity=row.counterpartyId?directory.get(row.counterpartyId):undefined;
    const title=identity||transactionNoteParts({note:row.note,kind:'expense',category:row.category,subcategory:row.subcategory}).title;
    const key=JSON.stringify([row.counterpartyId?'id':'description',row.counterpartyId||title.toLocaleLowerCase('el-GR'),categoryKey(category)]);
    const current=grouped.get(key)??{key,title,category,cents:0,sources:new Set<string>(),lastDate:row.date};
    current.cents+=row.cents;current.sources.add(row.sourceId);
    if(row.date>current.lastDate)current.lastDate=row.date;
    grouped.set(key,current);
  }
  const rows=[...grouped.values()].sort((a,b)=>b.cents-a.cents||b.lastDate.localeCompare(a.lastDate)||a.title.localeCompare(b.title,'el'));
  const gross=rows.reduce((sum,row)=>sum+row.cents,0);
  return rows.slice(0,Math.max(0,limit)).map(row=>({key:row.key,title:row.title,category:row.category,amount:centsToMoney(row.cents),count:row.sources.size,lastDate:row.lastDate,share:gross>0?row.cents/gross:null}));
}

export function reportLoanBurden(data:FinanceData,asOf?:string){
  const rows=activeLongTermLoanObligations(data,asOf).map(row=>({id:row.loan.id,name:row.loan.name,amount:row.nextAmount,outstanding:row.outstanding,remainingInstallments:row.remainingInstallments}));
  return {total:rows.reduce((sum,row)=>sum+row.amount,0),count:rows.length,rows};
}

export function creditCardSnapshots(data:FinanceData,asOf:string){
  return creditCards(data,{includeArchived:true}).map(card=>{
    const debt=creditDebtForCard(data,card.id,asOf);const limit=card.active===false?0:creditLimitForCard(data,card);
    return {id:card.id,nickname:card.nickname,bankId:card.bankId,active:card.active!==false,debt,limit,available:Math.max(0,limit-debt),usage:limit>0?debt/limit:0};
  }).sort((a,b)=>b.debt-a.debt||a.nickname.localeCompare(b.nickname,'el'));
}

function creditPortfolioSnapshot(data:FinanceData,asOf:string){
  const cards=creditCardSnapshots(data,asOf);
  const active=cards.filter(card=>card.active);
  const debt=cards.reduce((sum,card)=>sum+card.debt,0);
  const limit=active.reduce((sum,card)=>sum+card.limit,0);
  const available=Math.max(0,limit-debt);
  return {
    activeCards:active.length,
    totalCards:cards.length,
    debt,
    limit,
    available,
    usage:limit>0?debt/limit:0,
    cards,
  };
}

export function reportInsightModel(data:FinanceData,month:string,asOf?:string){
  const flow=operationalMonthlyFlow(data,month,asOf);
  const previousMonth=availableReportingMonth(month,-1);
  const previous=previousMonth?operationalMonthlyFlow(data,previousMonth):null;
  const recent=previousMonth?reportFlowSeries(data,previousMonth,3):[];
  const trailingExpenseAverage=average(recent.map(row=>row.expense));
  const categories=subcategoryTotals(data,month,asOf);
  const previousCategories=new Map((previousMonth?subcategoryTotals(data,previousMonth):[]).map(row=>[categoryKey(row.name),row.value]));
  const topCategory=categories[0];
  const recurring=recurringMonthlyTotal(data);
  const credit=creditPortfolioSnapshot(data,asOf?reportingPeriodEndDate(month,asOf):monthEnd(month));
  const topPrevious=previousMonth?(topCategory?previousCategories.get(categoryKey(topCategory.name))??0:0):null;
  return {
    month,
    incomeChange:relativeChange(flow.income,previous?.income??null),
    expenseChange:relativeChange(flow.expense,previous?.expense??null),
    savingChange:relativeChange(flow.saving,previous?.saving??null),
    netFlow:flow.income-flow.expense,
    savingsRate:flow.income>0?flow.saving/flow.income:null,
    previousSavingsRate:previous&&previous.income>0?previous.saving/previous.income:null,
    trailingExpenseAverage,
    trailingMonthCount:recent.length,
    expenseVsTrailingAverage:trailingExpenseAverage>0?(flow.expense-trailingExpenseAverage)/trailingExpenseAverage:null,
    recurringBurden:flow.income>0?recurring/flow.income:null,
    topCategory:topCategory?{
      name:topCategory.name,
      value:topCategory.value,
      share:flow.expense>0?topCategory.value/flow.expense:null,
      change:relativeChange(topCategory.value,topPrevious),
    }:null,
    credit,
    sufficientExpenseHistory:recent.some(row=>row.expense>0),
  };
}

export function operationalReportSnapshot(data:FinanceData,month:string,asOf?:string){
  const flow=operationalMonthlyFlow(data,month,asOf);const previousMonth=availableReportingMonth(month,-1);const previous=previousMonth?operationalMonthlyFlow(data,previousMonth):null;const cutoff=asOf?reportingPeriodEndDate(month,asOf):monthEnd(month);const balances=accountBalances(data,cutoff);const credit=creditPortfolioSnapshot(data,cutoff);const receivables=lendingRows(data,cutoff).reduce((sum,row)=>sum+row.outstanding,0);const recurring=recurringMonthlyTotal(data);const savings=savingsBreakdown(data,month,asOf);const budget=data.state.settings.monthlyBudget??0;
  return {flow,previous,balances,creditDebt:credit.debt,creditLimit:credit.limit,creditUsage:credit.usage,creditAvailable:credit.available,creditCards:credit.activeCards,creditCardRows:credit.cards,receivables,recurring,savings,budget,budgetRemaining:budget-flow.expense};
}
