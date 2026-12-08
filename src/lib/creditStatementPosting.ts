import type { CreditStatementRecord, FinanceData, FinanceEvent, PaymentCard, StatementBoundaryRule } from '../types.js';
/** The statement liability is the credit-funded share, not full purchase price. */
export function creditPurchaseAmount(event:FinanceEvent){
  if(event.kind==='card_purchase')return Number(event.amount||0);
  if(event.kind==='expense'&&event.funding)return Math.max(0,-Number(event.creditDelta||0));
  return 0;
}
export const isCreditPurchase=(event:FinanceEvent)=>creditPurchaseAmount(event)>.005;

function parseDate(date:string){
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if(!match)throw new Error('Invalid statement date.');
  return {year:Number(match[1]),month:Number(match[2]),day:Number(match[3])};
}

function isoDate(year:number,month:number,day:number){return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`}
function monthShift(year:number,month:number,delta:number){const date=new Date(Date.UTC(year,month-1+delta,1));return {year:date.getUTCFullYear(),month:date.getUTCMonth()+1}}
function lastDay(year:number,month:number){return new Date(Date.UTC(year,month,0)).getUTCDate()}
function normalizedBillingDay(day:number){const value=Math.floor(Number(day));if(!Number.isFinite(value)||value<1||value>31)throw new Error('Billing day must be between 1 and 31.');return value}
function dateAtBillingDay(year:number,month:number,billingDay:number){return isoDate(year,month,Math.min(normalizedBillingDay(billingDay),lastDay(year,month)))}

export function creditStatementId(cardId:string,closeDate:string){return `${cardId}:${closeDate}`}

export function statementCloseDateForPurchase(date:string,closingDay:number,boundary:StatementBoundaryRule){
  const parsed=parseDate(date);
  const closeThisMonth=dateAtBillingDay(parsed.year,parsed.month,closingDay);
  const belongsThisMonth=boundary==='include-closing-day'?date<=closeThisMonth:date<closeThisMonth;
  if(belongsThisMonth)return closeThisMonth;
  const next=monthShift(parsed.year,parsed.month,1);
  return dateAtBillingDay(next.year,next.month,closingDay);
}

export function statementOpenDateForClose(closeDate:string,closingDay:number,boundary:StatementBoundaryRule='include-closing-day'){
  const parsed=parseDate(closeDate);
  const previous=monthShift(parsed.year,parsed.month,-1);
  const previousClose=parseDate(dateAtBillingDay(previous.year,previous.month,closingDay));
  const offsetDays=boundary==='next-cycle'?0:1;
  const openDate=new Date(Date.UTC(previousClose.year,previousClose.month-1,previousClose.day+offsetDays));
  return isoDate(openDate.getUTCFullYear(),openDate.getUTCMonth()+1,openDate.getUTCDate());
}

export function statementDueDateForClose(closeDate:string,dueDay:number){
  const parsed=parseDate(closeDate);
  const sameMonth=dateAtBillingDay(parsed.year,parsed.month,dueDay);
  if(sameMonth>closeDate)return sameMonth;
  const next=monthShift(parsed.year,parsed.month,1);
  return dateAtBillingDay(next.year,next.month,dueDay);
}

export function cardStatementConfiguration(card:PaymentCard){
  const closing=Number(card.statementClosingDay);const due=Number(card.statementDueDay);
  if(card.kind!=='credit'||!Number.isInteger(closing)||closing<1||closing>31||!Number.isInteger(due)||due<1||due>31)return null;
  const boundary=card.statementBoundaryRule;
  if(boundary!=='include-closing-day'&&boundary!=='next-cycle')return null;
  return {closingDay:closing,dueDay:due,boundary};
}

function statementRecordForPurchase(card:PaymentCard,date:string,now=new Date().toISOString()):CreditStatementRecord|null{
  const config=cardStatementConfiguration(card);if(!config)return null;
  const closeDate=statementCloseDateForPurchase(date,config.closingDay,config.boundary);
  return {id:creditStatementId(card.id,closeDate),cardId:card.id,openDate:statementOpenDateForClose(closeDate,config.closingDay,config.boundary),closeDate,dueDate:statementDueDateForClose(closeDate,config.dueDay),boundaryRule:config.boundary,createdAt:now,updatedAt:now};
}

export function prepareCreditStatementEvent(data:FinanceData,event:FinanceEvent,now=event.updatedAt||new Date().toISOString()){
  const statements=[...(data.state.creditStatements??[])];
  if(event.statementId){
    const statement=statements.find(item=>item.id===event.statementId);
    if(!statement||event.cardId!==statement.cardId||(!isCreditPurchase(event)&&event.kind!=='card_payment'))return {event:{...event,statementId:undefined},statements};
    return {event,statements};
  }
  if(!isCreditPurchase(event)||!event.cardId)return {event,statements};
  const card=(data.state.cards??[]).find(item=>item.id===event.cardId&&item.kind==='credit');
  if(!card)return {event,statements};
  const record=statementRecordForPurchase(card,event.date,now);if(!record)return {event,statements};
  const existing=statements.find(item=>item.id===record.id);
  if(!existing)statements.push(record);
  return {event:{...event,statementId:record.id},statements};
}
