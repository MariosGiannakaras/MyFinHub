import type { CreditStatementRecord, CreditStatementStatus, FinanceData, FinanceEvent, StatementBoundaryRule } from '../types.js';
import { creditPurchaseAmount, creditStatementId, isCreditPurchase, statementCloseDateForPurchase, statementOpenDateForClose } from './creditStatementPosting.js';
export { creditPurchaseAmount, statementCloseDateForPurchase, statementOpenDateForClose, statementDueDateForClose, cardStatementConfiguration, prepareCreditStatementEvent } from './creditStatementPosting.js';

type CreditStatementCycle={
  id:string;
  cardId:string;
  openDate:string;
  closeDate:string;
  purchaseIds:string[];
  purchaseTotal:number;
};

type CreditStatementView=CreditStatementRecord&{
  purchaseIds:string[];
  paymentIds:string[];
  purchaseTotal:number;
  paymentTotal:number;
  remaining:number;
  status:CreditStatementStatus;
};

function roundMoney(value:number){return Math.round((value+Number.EPSILON)*100)/100}

export function groupCardPurchasesByStatement(events:FinanceEvent[],cardId:string,closingDay:number,boundary:StatementBoundaryRule):CreditStatementCycle[]{
  const groups=new Map<string,CreditStatementCycle>();
  for(const event of events){
    if(!isCreditPurchase(event)||event.cardId!==cardId||!/^\d{4}-\d{2}-\d{2}$/.test(event.date)||!Number.isFinite(event.amount)||event.amount<=0)continue;
    const closeDate=statementCloseDateForPurchase(event.date,closingDay,boundary);
    const id=creditStatementId(cardId,closeDate);
    const group=groups.get(id)??{id,cardId,openDate:statementOpenDateForClose(closeDate,closingDay,boundary),closeDate,purchaseIds:[],purchaseTotal:0};
    group.purchaseIds.push(event.id);
    group.purchaseTotal+=creditPurchaseAmount(event);
    groups.set(id,group);
  }
  return [...groups.values()].map(group=>({...group,purchaseIds:[...group.purchaseIds],purchaseTotal:roundMoney(group.purchaseTotal)})).sort((a,b)=>b.closeDate.localeCompare(a.closeDate));
}

function creditStatementRecords(data:FinanceData,cardId?:string){
  return (data.state.creditStatements??[]).filter(item=>!cardId||item.cardId===cardId).slice().sort((a,b)=>b.closeDate.localeCompare(a.closeDate)||b.id.localeCompare(a.id));
}

export function creditStatementEvents(data:FinanceData,statementId:string){
  return (data.state.events??[]).filter(event=>event.statementId===statementId&&(isCreditPurchase(event)||event.kind==='card_payment')).slice().sort((a,b)=>a.date.localeCompare(b.date)||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
}

function creditStatementStatus(record:CreditStatementRecord,remaining:number,asOf:string):CreditStatementStatus{
  if(remaining<=.005)return 'paid';
  if(asOf<record.closeDate)return 'open';
  if(asOf>=record.dueDate)return 'due';
  return 'closed';
}

export function creditStatementView(data:FinanceData,record:CreditStatementRecord,asOf:string):CreditStatementView{
  // Statement views are an as-of snapshot. Later repayments cannot settle an
  // earlier snapshot, just as creditDebtForCard excludes future-dated events.
  const events=creditStatementEvents(data,record.id).filter(event=>event.date<=asOf);
  const purchases=events.filter(isCreditPurchase);
  const payments=events.filter(event=>event.kind==='card_payment');
  const purchaseTotal=roundMoney(purchases.reduce((sum,event)=>sum+creditPurchaseAmount(event),0));
  const paymentTotal=roundMoney(payments.reduce((sum,event)=>sum+Number(event.amount||0),0));
  const remaining=roundMoney(Math.max(0,purchaseTotal-paymentTotal));
  return {...record,purchaseIds:purchases.map(event=>event.id),paymentIds:payments.map(event=>event.id),purchaseTotal,paymentTotal,remaining,status:creditStatementStatus(record,remaining,asOf)};
}

export function creditStatementViews(data:FinanceData,cardId:string,asOf:string){
  return creditStatementRecords(data,cardId).map(record=>creditStatementView(data,record,asOf));
}

export function creditStatementById(data:FinanceData,statementId:string,asOf:string){
  const record=(data.state.creditStatements??[]).find(item=>item.id===statementId);return record?creditStatementView(data,record,asOf):undefined;
}

export function recommendedPayableStatement(data:FinanceData,cardId:string,asOf:string){
  const priority:Record<CreditStatementStatus,number>={due:0,closed:1,open:2,paid:3};
  return creditStatementViews(data,cardId,asOf).filter(item=>item.remaining>.005).sort((a,b)=>priority[a.status]-priority[b.status]||a.dueDate.localeCompare(b.dueDate)||a.closeDate.localeCompare(b.closeDate))[0];
}

export function unlinkedCreditStatementEvents(data:FinanceData,cardId:string){
  return (data.state.events??[]).filter(event=>event.cardId===cardId&&(isCreditPurchase(event)||event.kind==='card_payment')&&!event.statementId);
}
