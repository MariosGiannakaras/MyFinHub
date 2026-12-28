import type { FinanceData } from '../src/types.js';
import { isValidDateOnly, isValidDateStamp } from '../src/lib/dateOnly.js';
import { ApiError } from './http.js';

function invalid():never{throw new ApiError(400,'INVALID_DATA','The finance data is invalid.');}
function text(value:unknown,max:number){return typeof value==='string'&&value.length>0&&value.length<=max;}
function billingDay(value:unknown){return Number.isInteger(value)&&Number(value)>=1&&Number(value)<=31;}
function isoDate(value:unknown){return isValidDateOnly(value);}
function enumValue(value:unknown,allowed:readonly string[]){return typeof value==='string'&&allowed.includes(value);}

export function validateCardStateExtensions(state:FinanceData['state']){
  for(const card of state.cards??[]){
    if(card.formFactor!==undefined&&!enumValue(card.formFactor,['physical','virtual']))invalid();
    if(card.designId!==undefined&&!text(card.designId,200))invalid();
    if(card.archivedAt!==undefined&&!isValidDateStamp(card.archivedAt))invalid();
    if(card.creditLimit!==undefined&&(!Number.isFinite(Number(card.creditLimit))||Number(card.creditLimit)<0))invalid();
    if(card.statementClosingDay!==undefined&&!billingDay(card.statementClosingDay))invalid();
    if(card.statementDueDay!==undefined&&!billingDay(card.statementDueDay))invalid();
    if(card.statementBoundaryRule!==undefined&&!enumValue(card.statementBoundaryRule,['include-closing-day','next-cycle']))invalid();
    if(card.kind!=='credit'&&(card.statementClosingDay!==undefined||card.statementDueDay!==undefined||card.statementBoundaryRule!==undefined))invalid();
    if(card.active===false&&!card.archivedAt){
      // Legacy archived cards are still valid; the timestamp is added on the next mutation.
    }
  }

  if(state.deletedCards!==undefined&&!Array.isArray(state.deletedCards))invalid();
  if((state.deletedCards?.length??0)>1_000)invalid();
  const cardsById=new Map((state.cards??[]).map(card=>[card.id,card]));
  const pending=state.pendingCardSecretDeletes??[];
  if(new Set(pending).size!==pending.length)invalid();
  for(const cardId of pending){
    if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(cardId)||cardsById.has(cardId))invalid();
  }
  const deletedCardIds=new Set<string>();
  for(const deleted of state.deletedCards??[]){
    if(!deleted||typeof deleted!=='object'||Array.isArray(deleted))invalid();
    if(Object.keys(deleted).some(key=>!['id','kind','createdAt','deletedAt'].includes(key)))invalid();
    if(!text(deleted.id,200)||deleted.kind!=='credit'||!isValidDateStamp(deleted.createdAt)||!isValidDateStamp(deleted.deletedAt))invalid();
    if(cardsById.has(deleted.id)||deletedCardIds.has(deleted.id))invalid();
    deletedCardIds.add(deleted.id);
  }

  if(state.creditStatements!==undefined&&!Array.isArray(state.creditStatements))invalid();
  if((state.creditStatements?.length??0)>10_000)invalid();
  const statementsById=new Map<string,NonNullable<FinanceData['state']['creditStatements']>[number]>();
  for(const statement of state.creditStatements??[]){
    if(!statement||typeof statement!=='object'||Array.isArray(statement))invalid();
    if(Object.keys(statement).some(key=>!['id','cardId','openDate','closeDate','dueDate','boundaryRule','createdAt','updatedAt'].includes(key)))invalid();
    if(!text(statement.id,300)||!text(statement.cardId,200)||!isoDate(statement.openDate)||!isoDate(statement.closeDate)||!isoDate(statement.dueDate))invalid();
    if(statement.openDate>statement.closeDate||statement.dueDate<=statement.closeDate)invalid();
    if(!enumValue(statement.boundaryRule,['include-closing-day','next-cycle'])||!isValidDateStamp(statement.createdAt)||!isValidDateStamp(statement.updatedAt))invalid();
    if(statementsById.has(statement.id))invalid();
    const card=cardsById.get(statement.cardId);if(card&&card.kind!=='credit')invalid();
    if(!card&&!deletedCardIds.has(statement.cardId))invalid();
    statementsById.set(statement.id,statement);
  }

  for(const event of state.events??[]){
    if(event.cardId!==undefined&&!text(event.cardId,200))invalid();
    const fundedExpense=event.kind==='expense'&&event.funding?.some(part=>part.kind==='credit'&&part.sourceId===event.cardId);
    if(event.cardId!==undefined&&event.kind!=='card_purchase'&&event.kind!=='card_payment'&&!fundedExpense)invalid();
    if(event.cardId!==undefined){
      const card=cardsById.get(event.cardId);
      if(card&&card.kind!=='credit')invalid();
      if(!card&&!deletedCardIds.has(event.cardId))invalid();
    }
    if(event.statementId!==undefined){
      if(!text(event.statementId,300)||(event.kind!=='card_purchase'&&event.kind!=='card_payment'&&!fundedExpense)||!event.cardId)invalid();
      const statement=statementsById.get(event.statementId);if(!statement||statement.cardId!==event.cardId)invalid();
    }
  }
}
