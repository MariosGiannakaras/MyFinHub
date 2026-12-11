import type { FinanceData, FinanceEvent, LegacyTransaction } from '../types.js';
import { allAccounts, effectiveLegacySemantics } from './domain.js';
import { categoryKey, categoryTree } from './categories.js';
import { isPositiveCentExactMoneyValue, moneyToCents } from './money.js';

type OrdinaryKind='expense'|'income'|'refund'|'transfer';
export const transactionIdentityKey=(row:{source:'legacy'|'event';id:string})=>row.source+':'+row.id;

export function duplicateContext(data:FinanceData){
  return {
    accounts:new Set(allAccounts(data).filter(account=>account.kind!=='credit').map(account=>account.id)),
    expense:categoryTree(data.state.settings,'expense'),income:categoryTree(data.state.settings,'income'),
    linked:new Set([...(data.state.events??[]).flatMap(event=>event.feeForEventId?[event.feeForEventId]:[]),
      ...(data.state.scheduled??[]).flatMap(item=>item.completedEventId?[item.completedEventId]:[])])
  };
}

/** A copy opens a new ordinary draft; it never duplicates a booked identity,
 * grouped payment, repayment, provider/card/cycle or retired taxonomy path. */
export function transactionDuplicateDraft(data:FinanceData,context:ReturnType<typeof duplicateContext>,row:{source:'legacy'|'event';legacy?:LegacyTransaction;eventObj?:FinanceEvent}){
  const item=row.source==='event'?row.eventObj:row.legacy;
  if(!item||!isPositiveCentExactMoneyValue(item.amount))return null;
  let kind:OrdinaryKind,category=item.category,subcategory=item.subcategory;
  if(row.source==='legacy'){
    const tx=row.legacy!;
    const semantic=effectiveLegacySemantics(data,tx);
    if(semantic.kind!==tx.type||semantic.parts.length||tx.recurringId||!['expense','income','transfer'].includes(tx.type))return null;
    kind=tx.type as OrdinaryKind;category=semantic.category;subcategory=semantic.subcategory;
  }else{
    const event=row.eventObj!;
    if(!['expense','income','transfer','refund'].includes(event.kind)||context.linked.has(event.id)||
      event.parts?.length||event.funding?.length||event.person||event.counterpartyId||event.loanId||
      event.loanAllocation||event.installmentCount!==undefined||event.recurringId||event.recurringCycle||
      event.cardId||event.statementId||event.feeForEventId||event.repaymentForEventId||
      event.sharedPurchaseGroupId||event.expectedReturnDate||event.savingSource||event.savingAmount||
      event.receivableDelta||event.creditDelta)return null;
    kind=event.kind as OrdinaryKind;
    const expected=moneyToCents(event.amount);
    if(kind==='transfer'){
      if(event.legs.length!==2||!event.legs.some(leg=>leg.accountId===event.fromAccountId&&moneyToCents(leg.amount)===-expected)||
        !event.legs.some(leg=>leg.accountId===event.toAccountId&&moneyToCents(leg.amount)===expected))return null;
    }else if(event.legs.length!==1||event.legs[0].accountId!==event.accountId||
      moneyToCents(event.legs[0].amount)!==(kind==='expense'?-expected:expected))return null;
  }
  const base={note:item.note,amount:item.amount};
  if(kind==='transfer'){
    const fromAccountId=item.fromAccountId,toAccountId=item.toAccountId;
    if(!fromAccountId||!toAccountId||fromAccountId===toAccountId||!context.accounts.has(fromAccountId)||!context.accounts.has(toAccountId))return null;
    return {kind,prefill:{...base,fromAccountId,toAccountId}};
  }
  if(!item.accountId||!context.accounts.has(item.accountId)||!category)return null;
  const active=context[kind==='income'?'income':'expense'].find(entry=>categoryKey(entry.name)===categoryKey(category!));
  if(!active)return null;
  const child=subcategory?active.subcategories.find(label=>categoryKey(label)===categoryKey(subcategory!)):undefined;
  if(subcategory&&!child)return null;
  return {kind,prefill:{...base,accountId:item.accountId,category:active.name,subcategory:child}};
}
