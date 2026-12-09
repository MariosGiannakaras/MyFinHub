import type { FinanceEvent } from '../types.js';
import { isPositiveCentExactMoneyValue, moneyToCents } from './money.js';
import { isValidDateOnly, isValidDateStamp } from './dateOnly.js';

/**
 * Stable explicit grouping of actual postings, never inferred from matching
 * descriptions or amounts. The root is either a neutral same-operation
 * settlement (transfer legs) or a genuine advance (lending receivable).
 * An optional personal expense or expense-only split is a separate canonical posting.
 *
 * The contract uses existing event kinds so all financial projections keep
 * their established accounting semantics. No virtual clearing account,
 * synthetic refund, income, or transient receivable is created.
 */
export function sharedPurchaseGroupsError(events:readonly FinanceEvent[]):string|null{
  const groups=new Map<string,FinanceEvent[]>();
  const ids=new Map<string,number>();
  for(const event of events){
    ids.set(event.id,(ids.get(event.id)??0)+1);
    if(event.sharedPurchaseGroupId===undefined)continue;
    const id=event.sharedPurchaseGroupId;
    if(typeof id!=='string'||!id.trim())return 'Invalid shared purchase group ID.';
    const members=groups.get(id)??[];
    members.push(event);groups.set(id,members);
  }
  for(const event of events){
    if(event.feeForEventId&&groups.has(event.feeForEventId))return 'Linked transfer fee cannot reference a shared purchase.';
  }
  const linkedTotals=new Map<string,number>();
  const byId=new Map(events.map(event=>[event.id,event]));
  for(const repayment of events){
    if(repayment.repaymentForEventId===undefined)continue;
    const root=byId.get(repayment.repaymentForEventId);
    if(!root||root.kind!=='lending'||root.sharedPurchaseGroupId!==root.id||repayment.kind!=='repayment'||repayment.sharedPurchaseGroupId||
      ids.get(repayment.id)!==1||!isValidDateOnly(repayment.date)||repayment.date<root.date||!root.person?.trim()||root.person.trim()!==repayment.person?.trim()||
      !isPositiveCentExactMoneyValue(repayment.amount)||repayment.receivableDelta!==-repayment.amount||!repayment.accountId||repayment.accountId==='credit-card'||
      repayment.fromAccountId||repayment.toAccountId||repayment.cardId||repayment.statementId||repayment.loanId||repayment.recurringId||repayment.feeForEventId||
      repayment.funding!==undefined||repayment.parts!==undefined||repayment.installmentCount!==undefined||repayment.expectedReturnDate||repayment.savingSource||
      Number(repayment.savingAmount??0)!==0||Number(repayment.creditDelta??0)!==0||
      repayment.legs.length!==1||repayment.legs[0]?.accountId!==repayment.accountId||repayment.legs[0]?.amount!==repayment.amount)
      return 'Invalid explicit advance repayment.';
    const total=(linkedTotals.get(root.id)??0)+moneyToCents(repayment.amount);
    if(!Number.isSafeInteger(total)||total>moneyToCents(root.amount))return 'Linked repayments exceed the original advance.';
    linkedTotals.set(root.id,total);
  }
  for(const [id,members] of groups){
    const root=members.find(event=>event.id===id);
    if(!root||members.length>2||!['transfer','lending'].includes(root.kind))return 'Invalid shared purchase root.';
    const own=members.find(event=>event!==root);
    for(const event of members){
      if(ids.get(event.id)!==1||!isValidDateOnly(event.date)||!isValidDateStamp(event.updatedAt)||!isPositiveCentExactMoneyValue(event.amount)||
        event.legs.some(leg=>!isPositiveCentExactMoneyValue(Math.abs(leg.amount)))||
        event.funding!==undefined||(event.kind!=='split'&&event.parts!==undefined)||event.feeForEventId||event.repaymentForEventId!==undefined||
        event.cardId||event.statementId||event.loanId||event.recurringId||event.recurringCycle!==undefined||event.installmentCount!==undefined||
        event.savingSource||Number(event.savingAmount??0)!==0||Number(event.creditDelta??0)!==0)
        return 'Invalid shared purchase member.';
    }
    const source=root.kind==='transfer'?root.fromAccountId:root.accountId;
    if(!source||source==='credit-card'||root.counterpartyId)return 'Invalid shared purchase payment account.';
    if(root.kind==='transfer'){
      const target=root.toAccountId;
      if(!target||target==='credit-card'||root.accountId||root.expectedReturnDate||
        Number(root.receivableDelta??0)!==0||
        root.legs.length!==2||root.legs[0]?.accountId!==source||root.legs[1]?.accountId!==target||
        moneyToCents(root.legs[0].amount)!==-moneyToCents(root.amount)||
        moneyToCents(root.legs[1].amount)!==moneyToCents(root.amount))
        return 'Invalid immediate settlement posting.';
    }else{
      if(!root.person?.trim()||root.fromAccountId||root.toAccountId||
        (root.expectedReturnDate&&(!isValidDateOnly(root.expectedReturnDate)||root.expectedReturnDate<root.date))||
        root.receivableDelta!==root.amount||root.legs.length!==1||
        root.legs[0]?.accountId!==source||moneyToCents(root.legs[0].amount)!==-moneyToCents(root.amount))
        return 'Invalid shared purchase advance.';
    }
    if(own){
      const split=own.kind==='split';
      if(!['expense','split'].includes(own.kind)||own.date!==root.date||own.accountId!==source||(!split&&!own.category?.trim())||own.updatedAt!==root.updatedAt||
        own.fromAccountId||own.toAccountId||own.person||own.expectedReturnDate||
        Number(own.receivableDelta??0)!==0||own.legs.length!==1||
        own.legs[0]?.accountId!==source||moneyToCents(own.legs[0].amount)!==-moneyToCents(own.amount)||
        !Number.isSafeInteger(moneyToCents(own.amount)+moneyToCents(root.amount)))
        return 'Invalid personal expense in shared purchase.';
      if(split){
        const parts=own.parts??[];
        if(parts.length<2||new Set(parts.map(part=>part.id)).size!==parts.length||
          parts.some(part=>!part.id?.trim()||!part.category?.trim()||(part.kind!==undefined&&part.kind!=='expense')||part.recurringId!==undefined||!isPositiveCentExactMoneyValue(part.amount))||
          parts.reduce((sum,part)=>sum+moneyToCents(part.amount),0)!==moneyToCents(own.amount))return 'Invalid personal expense split in shared purchase.';
      }
    }
  }
  return null;
}

/** Reject partial edits from clients that rebuild individual event JSON. */
export function sharedPurchaseTransitionError(previous:readonly FinanceEvent[],next:readonly FinanceEvent[]):string|null{
  const before=new Map(previous.map(event=>[event.id,event]));
  const after=new Map(next.map(event=>[event.id,event]));
  for(const old of previous){
    const current=after.get(old.id);
    if(current&&current.repaymentForEventId!==old.repaymentForEventId)
      return 'Advance repayment attribution cannot be changed by an individual event edit.';
    if(current&&current.sharedPurchaseGroupId!==old.sharedPurchaseGroupId)
      return 'Shared purchase membership cannot be changed by an individual event edit.';
    const id=old.sharedPurchaseGroupId;
    const personalFields=(event:FinanceEvent)=>[event.kind,event.amount,event.date,event.accountId,event.note,event.category,event.subcategory,event.counterpartyId,
      event.parts?.map(part=>[part.id,part.label,part.category,part.subcategory,part.amount,part.kind??'expense'])];
    if(id&&old.id!==id&&current&&JSON.stringify(personalFields(current))!==JSON.stringify(personalFields(old))){
      const root=after.get(id);
      if(root&&root.updatedAt===before.get(id)?.updatedAt)return 'Edit the personal posting through its shared purchase editor.';
    }
    if(id&&old.id!==id&&!current){
      const root=after.get(id);
      if(root&&root.updatedAt===before.get(id)?.updatedAt)
        return 'Remove the personal posting through its shared purchase editor.';
    }
  }
  return null;
}
