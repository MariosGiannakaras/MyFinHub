import type { FinanceData, FinanceEvent, SplitPart } from '../src/types.js';
import { isPositiveCentExactMoneyValue, moneyToCents } from '../src/lib/money.js';
import { isValidDateOnly } from '../src/lib/dateOnly.js';
import { lendingOutstandingFor } from '../src/lib/lending.js';
import { effectiveLegacySemantics, effectiveLegacyTransactions } from '../src/lib/domain.js';
import { sharedPurchaseGroupsError, sharedPurchaseTransitionError } from '../src/lib/sharedPurchaseContract.js';
import { loanLiabilityEventError } from '../src/lib/loanLiabilityContract.js';
import { loanLiabilityStateError, loanLiabilityTransitionError } from '../src/lib/loans.js';
import { ApiError } from './http.js';

const CREDIT_ACCOUNT_ID='credit-card';

function invalid(message:string):never{
  throw new ApiError(400,'INVALID_DATA',message);
}

function cents(value:number,name:string){
  const result=moneyToCents(Number(value));
  if(!Number.isSafeInteger(result))invalid(`Invalid ${name}.`);
  return result;
}

function requirePositiveAmount(event:FinanceEvent){
  const amount=cents(event.amount,`event ${event.id} amount`);
  if(event.kind==='reconciliation'){
    if(amount<0)invalid(`Invalid reconciliation amount for event ${event.id}.`);
  }else if(amount<=0)invalid(`Invalid amount for event ${event.id}.`);
  return amount;
}

function assertDistinctPair(from:string|undefined,to:string|undefined,event:FinanceEvent){
  if(!from||!to||from===to)invalid(`Invalid account pair for event ${event.id}.`);
}

function assertLegs(event:FinanceEvent,expected:Array<[string,number]>){
  if(event.legs.length!==expected.length)invalid(`Invalid ledger legs for event ${event.id}.`);
  const actual=new Map<string,number>();
  for(const leg of event.legs){
    if(actual.has(leg.accountId))invalid(`Duplicate ledger account in event ${event.id}.`);
    actual.set(leg.accountId,cents(leg.amount,`event ${event.id} leg`));
  }
  for(const [accountId,amount] of expected){
    if(actual.get(accountId)!==amount)invalid(`Invalid ledger legs for event ${event.id}.`);
  }
}

function validateOptionalDelta(value:number|undefined,expected:number,event:FinanceEvent,name:string){
  if(value===undefined)return;
  if(cents(value,`event ${event.id} ${name}`)!==expected)invalid(`Invalid ${name} for event ${event.id}.`);
}

function validateSplitParts(parts:SplitPart[]|undefined,parentCents:number,context:string){
  if(!parts||parts.length<2)invalid(`Invalid split parts for ${context}.`);
  const ids=new Set<string>();
  let total=0;
  for(const part of parts){
    if(ids.has(part.id))invalid(`Duplicate split part id for ${context}.`);
    ids.add(part.id);
    const amount=cents(part.amount,`${context} split amount`);
    if(amount<=0)invalid(`Invalid split amount for ${context}.`);
    total+=amount;
    if(!Number.isSafeInteger(total))invalid(`Invalid split total for ${context}.`);
  }
  if(total!==parentCents)invalid(`Split parts do not balance for ${context}.`);
}

function validateFundedExpense(event:FinanceEvent,amount:number){
  const funding=event.funding;
  if(!funding||event.kind!=='expense'||funding.length<2||funding.length>12)invalid(`Invalid funded purchase ${event.id}.`);
  const seen=new Set<string>();
  const legs:Array<[string,number]>=[];
  let total=0,credit=0,firstAccount:string|undefined;
  for(const part of funding){
    const centsAmount=cents(part.amount,`funding amount for ${event.id}`);
    if(centsAmount<=0||Math.abs(part.amount*100-centsAmount)>1e-6)invalid(`Invalid cent funding ${event.id}.`);
    if(!part.sourceId||seen.has(`${part.kind}:${part.sourceId}`))invalid(`Duplicate or empty funding source ${event.id}.`);
    seen.add(`${part.kind}:${part.sourceId}`);
    if(part.kind==='credit'){
      if(credit||!event.cardId||part.sourceId!==event.cardId)invalid(`Invalid funded card for ${event.id}.`);
      credit=centsAmount;legs.push([CREDIT_ACCOUNT_ID,-centsAmount]);
    }else if(part.kind==='account'){
      if(part.sourceId===CREDIT_ACCOUNT_ID)invalid(`Invalid cash funding for ${event.id}.`);
      firstAccount??=part.sourceId;
      legs.push([part.sourceId,-centsAmount]);
    }else invalid(`Invalid funding type for ${event.id}.`);
    total+=centsAmount;
    if(!Number.isSafeInteger(total))invalid(`Funding overflow for ${event.id}.`);
  }
  if(total!==amount||!firstAccount||event.accountId!==firstAccount||Boolean(event.cardId)!==Boolean(credit))
    invalid(`Unbalanced multi-funded expense for ${event.id}.`);
  assertLegs(event,legs);
  return credit;
}

function validateEvent(event:FinanceEvent){
  const liabilityError=loanLiabilityEventError(event);
  if(liabilityError)invalid(liabilityError);
  const amount=requirePositiveAmount(event);
  if(event.funding&&event.kind!=='expense')invalid(`Invalid funding kind for ${event.id}.`);
  let fundedCredit=0;
  switch(event.kind){
    case 'loan_payment':{
      if(!event.accountId)invalid(`Missing loan payment account for event ${event.id}.`);
      assertLegs(event,[[event.accountId,-amount]]);
      break;
    }
    case 'expense':{
      if(!event.accountId)invalid(`Missing account for event ${event.id}.`);
      if(event.funding)fundedCredit=validateFundedExpense(event,amount);
      else assertLegs(event,[[event.accountId,-amount]]);
      break;
    }
    case 'income':
    case 'refund':{
      if(!event.accountId)invalid(`Missing account for event ${event.id}.`);
      assertLegs(event,[[event.accountId,amount]]);
      break;
    }
    case 'transfer':{
      if(event.sharedPurchaseGroupId===event.id){
        // Ordered outgoing/incoming postings preserve both actual movements
        // even when the immediately settled share uses the same account.
        if(!event.fromAccountId||!event.toAccountId||event.legs.length!==2||
          event.legs[0]?.accountId!==event.fromAccountId||event.legs[1]?.accountId!==event.toAccountId||
          cents(event.legs[0].amount,'settlement outgoing')!==-amount||cents(event.legs[1].amount,'settlement incoming')!==amount)
          invalid('Invalid immediate settlement legs.');
      }else{
        assertDistinctPair(event.fromAccountId,event.toAccountId,event);
        assertLegs(event,[[event.fromAccountId!,-amount],[event.toAccountId!,amount]]);
      }
      break;
    }
    case 'withdrawal':
    case 'saving_cash_offset':{
      assertDistinctPair(event.fromAccountId,event.toAccountId,event);
      assertLegs(event,[[event.fromAccountId!,-amount],[event.toAccountId!,amount]]);
      break;
    }
    case 'lending':{
      if(!event.accountId)invalid(`Missing account for event ${event.id}.`);
      assertLegs(event,[[event.accountId,-amount]]);
      break;
    }
    case 'repayment':{
      if(!event.accountId)invalid(`Missing account for event ${event.id}.`);
      assertLegs(event,[[event.accountId,amount]]);
      break;
    }
    case 'lending_writeoff':{
      if(!event.person?.trim()||event.accountId||event.fromAccountId||event.toAccountId||event.legs.length)
        invalid(`Invalid non-cash writeoff for event ${event.id}.`);
      if(event.receivableDelta===undefined)
        invalid(`Missing receivable delta for writeoff ${event.id}.`);
      if(Math.abs(event.amount*100-amount)>1e-6||
         Math.abs(event.receivableDelta*100+amount)>1e-6)
        invalid(`Sub-cent writeoff amount or receivable delta for event ${event.id}.`);
      if(event.cardId||event.statementId||event.loanId||event.recurringId||
         event.feeForEventId||event.funding!==undefined||event.parts!==undefined||
         event.savingSource||event.expectedReturnDate)
        invalid(`Cross-domain metadata on noncash writeoff ${event.id}.`);
      break;
    }
    case 'card_purchase':
      assertLegs(event,[[CREDIT_ACCOUNT_ID,-amount]]);
      break;
    case 'card_payment':{
      if(!event.fromAccountId)invalid(`Missing payment account for event ${event.id}.`);
      assertLegs(event,[[event.fromAccountId,-amount],[CREDIT_ACCOUNT_ID,amount]]);
      break;
    }
    case 'reconciliation':{
      if(!event.accountId||event.legs.length!==1||event.legs[0]?.accountId!==event.accountId)invalid(`Invalid reconciliation event ${event.id}.`);
      const delta=Math.abs(cents(event.legs[0].amount,`event ${event.id} reconciliation leg`));
      if(delta!==amount)invalid(`Invalid reconciliation delta for event ${event.id}.`);
      break;
    }
    case 'split':{
      if(!event.accountId)invalid(`Missing account for event ${event.id}.`);
      assertLegs(event,[[event.accountId,-amount]]);
      validateSplitParts(event.parts,amount,`event ${event.id}`);
      break;
    }
  }

  validateOptionalDelta(event.savingAmount,event.kind==='saving_cash_offset'?amount:0,event,'savingAmount');
  validateOptionalDelta(event.receivableDelta,event.kind==='lending'?amount:event.kind==='repayment'||event.kind==='lending_writeoff'?-amount:0,event,'receivableDelta');
  if(event.funding&&fundedCredit>0&&event.creditDelta===undefined)
    invalid(`Missing funded credit delta for event ${event.id}.`);
  validateOptionalDelta(event.creditDelta,event.kind==='card_purchase'?-amount:event.kind==='card_payment'?amount:-fundedCredit,event,'creditDelta');
}

function validateLinkedFees(events:FinanceEvent[]){
  const byId=new Map(events.map(event=>[event.id,event]));
  const seen=new Set<string>();
  for(const event of events){
    if(!event.feeForEventId)continue;
    if(event.kind!=='expense'||!event.accountId)invalid(`Invalid linked fee type for event ${event.id}.`);
    if(seen.has(event.feeForEventId))invalid(`Duplicate linked fee for ${event.feeForEventId}.`);
    seen.add(event.feeForEventId);
    const principal=byId.get(event.feeForEventId);
    if(!principal||!['transfer','withdrawal','card_payment'].includes(principal.kind))
      invalid(`Missing or invalid linked fee principal for event ${event.id}.`);
    if(principal.id===event.id||principal.date!==event.date||principal.fromAccountId!==event.accountId)
      invalid(`Invalid linked fee account or date for event ${event.id}.`);
  }
}
export function validateFinanceStateSemantics(state:FinanceData['state']){
  for(const event of state.events??[])validateEvent(event);
  validateLinkedFees(state.events??[]);
  const groupError=sharedPurchaseGroupsError(state.events??[]);
  if(groupError)invalid(groupError);
}

function accountIds(data:FinanceData){
  const ids=new Set<string>(data.seed.accounts.map(account=>account.id));
  for(const account of data.state.settings.customAccounts??[])ids.add(account.id);
  for(const account of Object.values(data.state.settings.accountOverrides??{}))ids.add(account.id);
  ids.add(CREDIT_ACCOUNT_ID);
  return ids;
}

function requireAccount(ids:Set<string>,value:string|undefined,name:string,{allowCredit=false}={}){
  if(!value)return;
  if(!ids.has(value)||(value===CREDIT_ACCOUNT_ID&&!allowCredit))invalid(`Invalid ${name} account reference.`);
}

function validateRecurringAccounts(data:FinanceData,ids:Set<string>){
  for(const [index,item] of data.seed.recurring.entries())requireAccount(ids,item.accountId,`seed.recurring[${index}]`);
  for(const [index,item] of (data.state.recurringCustom??[]).entries())requireAccount(ids,item.accountId,`state.recurringCustom[${index}]`);
  for(const [id,item] of Object.entries(data.state.recurringOverrides??{}))requireAccount(ids,item.accountId,`state.recurringOverrides.${id}`);
}

function validateHistoricalRecurringLinks(data:FinanceData,ids:Set<string>){
  const recurringIds=new Set([...data.seed.recurring,...(data.state.recurringCustom??[])].map(item=>item.id));
  for(const tx of effectiveLegacyTransactions(data)){
    const semantic=effectiveLegacySemantics(data,tx);
    if(tx.recurringId){
      if(tx.type!=='expense'||semantic.kind!=='expense'||!tx.accountId||!recurringIds.has(tx.recurringId)||!isPositiveCentExactMoneyValue(tx.amount))
        invalid('Invalid historical recurring payment attribution.');
      requireAccount(ids,tx.accountId,'historical recurring payment');
    }
    const linked=semantic.parts.filter(part=>part.recurringId!==undefined);
    if(linked.length){
      if(tx.type!=='expense'||tx.recurringId||!tx.accountId||!isPositiveCentExactMoneyValue(tx.amount))
        invalid('Invalid historical recurring split attribution.');
      requireAccount(ids,tx.accountId,'historical recurring split');
      validateSplitParts(semantic.parts,moneyToCents(tx.amount),'historical recurring split');
      if(semantic.parts.some(part=>!isPositiveCentExactMoneyValue(part.amount))||linked.some(part=>(part.kind??'expense')!=='expense'||!recurringIds.has(part.recurringId??'')))
        invalid('Invalid historical recurring split component.');
    }
  }
  for(const event of data.state.events??[]){
    if(event.parts?.some(part=>part.recurringId!==undefined))invalid('Historical recurring split link on modern event.');
    if(event.recurringCycle&&(
      event.kind!=='expense'||!recurringIds.has(event.recurringId??'')||
      !isValidDateOnly(event.recurringCycle.dueDate)||typeof event.recurringCycle.settled!=='boolean'))
      invalid('Invalid explicit recurring cycle attribution.');
  }
}

function validateLoanAccounts(data:FinanceData,ids:Set<string>){
  const rows=[...data.seed.loans,...Object.values(data.state.loanOverrides??{}),...(data.state.customLoans??[])];
  rows.forEach((loan,index)=>requireAccount(ids,loan.defaultAccountId,`loan[${index}]`));
}

function validateScheduledAccounts(data:FinanceData,ids:Set<string>){
  for(const [index,item] of (data.state.scheduled??[]).entries()){
    if(item.kind==='transfer'){
      requireAccount(ids,item.fromAccountId,`state.scheduled[${index}].fromAccountId`);
      requireAccount(ids,item.toAccountId,`state.scheduled[${index}].toAccountId`);
    }else{
      requireAccount(ids,item.accountId,`state.scheduled[${index}].accountId`);
    }
  }
}

function validateEventAccounts(data:FinanceData,ids:Set<string>){
  for(const [index,event] of (data.state.events??[]).entries()){
    requireAccount(ids,event.accountId,`state.events[${index}].accountId`);
    requireAccount(ids,event.fromAccountId,`state.events[${index}].fromAccountId`);
    requireAccount(ids,event.toAccountId,`state.events[${index}].toAccountId`);
    for(const [legIndex,leg] of event.legs.entries())requireAccount(ids,leg.accountId,`state.events[${index}].legs[${legIndex}]`,{allowCredit:true});
  }
}

function validateSettingsAccounts(data:FinanceData,ids:Set<string>){
  const settings=data.state.settings;
  requireAccount(ids,settings.defaultExpenseAccount,'state.settings.defaultExpenseAccount');
  requireAccount(ids,settings.defaultIncomeAccount,'state.settings.defaultIncomeAccount');
  requireAccount(ids,settings.defaultLoanAccount,'state.settings.defaultLoanAccount');
  for(const [index,id] of (settings.excludedFromAvailable??[]).entries())requireAccount(ids,id,`state.settings.excludedFromAvailable[${index}]`);
}

function validateRuleAccounts(data:FinanceData,ids:Set<string>){
  for(const [index,rule] of (data.state.transactionRules??[]).entries())requireAccount(ids,rule.match.accountId,`state.transactionRules[${index}].match.accountId`);
}

function validateWriteoffOutstanding(data:FinanceData){
  const writeoffs=(data.state.events??[]).filter(event=>event.kind==='lending_writeoff');
  for(const item of writeoffs){
    const person=item.person?.trim();
    if(!person)invalid(`Writeoff requires person for event ${item.id}.`);
    const opening=(data.seed.lending??[]).filter(row=>row.person?.trim()===person)
      .reduce((sum,row)=>sum+cents(row.outstanding,`legacy outstanding ${person}`),0);
    const delta=(data.state.events??[]).filter(event=>event.person?.trim()===person&&event.date<=item.date)
      .reduce((sum,event)=>sum+cents(event.receivableDelta??0,`receivable delta ${event.id}`),0);
    if(!Number.isSafeInteger(opening+delta)||opening+delta<0)
      invalid(`Writeoff exceeds as-of outstanding for ${item.id}.`);
  }
  // A previously confirmed writeoff must not allow a later dated repayment
  // to silently push this person's receivable negative.
  const people=new Set(writeoffs.map(event=>event.person?.trim()).filter((name):name is string=>Boolean(name)));
  for(const person of people){
    let running=(data.seed.lending??[]).filter(row=>row.person?.trim()===person)
      .reduce((sum,row)=>sum+cents(row.outstanding,`legacy opening ${person}`),0);
    const events=(data.state.events??[]).filter(event=>event.person?.trim()===person)
      .sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    for(const event of events){
      running+=cents(event.receivableDelta??0,`receivable delta ${event.id}`);
      if(!Number.isSafeInteger(running)||running<0)
        invalid(`Writeoff/repayment exceeds outstanding for ${event.id}.`);
    }
  }
}


/**
 * Mutation-only, full-seed guard for dated receivable reductions.
 *
 * The ordinary state-only validator cannot know the imported seed balance.
 * Check the proposed daily balance at every old/new repayment, writeoff and
 * dated legacy decrease; a later lending must not conceal an earlier deficit.
 * Preserve pre-existing imported anomalies when an unrelated mutation does
 * not worsen them. Currency comparison is cent-exact and no history is edited.
 *
 * This is an API-side preflight paired with the revision-locked persistence
 * RPC, not a substitute for a DB-enforced guard against direct RPC callers.
 */
export function validateMutableReceivableChronology(next:FinanceData,previous:FinanceData){
  const checkpoints=new Map<string,Set<string>>();
  const record=(person:unknown,date:unknown)=>{
    if(typeof person!=='string'||typeof date!=='string'||!isValidDateOnly(date))return;
    const name=person.trim();
    if(!name)return;
    const dates=checkpoints.get(name)??new Set<string>();
    dates.add(date);
    checkpoints.set(name,dates);
  };
  for(const document of [previous,next]){
    for(const event of document.state.events??[]){
      if(event.kind==='repayment'||event.kind==='lending_writeoff')record(event.person,event.date);
    }
    for(const legacy of document.seed.lending??[]){
      for(const entry of legacy.entries??[]){
        if(Number(entry.repaid)>0||Number(entry.haircut)>0)record(legacy.person,entry.date);
      }
    }
  }
  for(const [person,dates] of checkpoints){
    for(const date of dates){
      const proposed=moneyToCents(lendingOutstandingFor(next,person,date));
      const original=moneyToCents(lendingOutstandingFor(previous,person,date));
      if(!Number.isSafeInteger(proposed)||!Number.isSafeInteger(original))
        invalid('Invalid dated receivable balance.');
      if(proposed<0&&proposed<Math.min(original,0))
        invalid('Dated receivable repayment exceeds outstanding.');
    }
  }
}

/**
 * Revisioned mutable-save preflight: check only newly written money fields.
 * An unchanged imported historical value (even a sub-cent legacy anomaly)
 * must not make unrelated owner edits fail. The existing state semantic check
 * continues to validate event/leg relationships on the entire document.
 */
export function validateChangedFinanceEventCents(next:FinanceData,previous:FinanceData){
  const liabilityTransitionError=loanLiabilityTransitionError(previous,next);
  if(liabilityTransitionError)invalid(liabilityTransitionError);
  const transitionError=sharedPurchaseTransitionError(previous.state.events??[],next.state.events??[]);
  if(transitionError)invalid(transitionError);
  const prior=new Map((previous.state.events??[]).map(event=>[event.id,event]));
  const moneyFields=(event:FinanceEvent)=>{
    const fields=new Map<string,number>([['amount',event.amount]]);
    for(const leg of event.legs)fields.set('leg:'+leg.accountId,leg.amount);
    for(const part of event.parts??[])fields.set('part:'+part.id,part.amount);
    for(const part of event.funding??[])fields.set('funding:'+part.kind+':'+part.sourceId,part.amount);
    for(const name of ['savingAmount','receivableDelta','creditDelta'] as const){
      if(event[name]!==undefined)fields.set(name,event[name]!);
    }
    return fields;
  };
  for(const event of next.state.events??[]){
    const old=prior.get(event.id);
    // A client that cannot preserve the explicit cycle must not silently
    // turn the same payment back into a legacy inferred-month settlement.
    if(old?.recurringCycle&&(!event.recurringCycle||event.kind!=='expense'||event.recurringId!==old.recurringId))
      invalid('Existing recurring cycle attribution must be preserved.');
    // Historical liability-as-card records are readable, but new or edited
    // generic loan settlements must not credit the synthetic card liability.
    if(event.kind==='card_payment'&&event.loanId&&!event.cardId&&JSON.stringify(old)!==JSON.stringify(event))
      invalid('Generic loan liability payments require an explicit principal and interest contract.');
    const oldFields=old&&old.kind===event.kind?moneyFields(old):null;
    for(const [name,value] of moneyFields(event)){
      if(oldFields?.has(name)&&Object.is(oldFields.get(name),value))continue;
      const centsValue=moneyToCents(value);
      if(!Number.isSafeInteger(centsValue)||Math.abs(value*100-centsValue)>1e-6)
        invalid(`Sub-cent mutable event field ${event.id} ${name}.`);
    }
  }
}

/**
 * Mutable configuration amounts are persisted separately from ledger events.
 * Preserve unchanged imported/seed values; fail closed for owner edits and
 * newly added loans, obligations, goals, planned movements and budgets.
 */
export function validateChangedFinanceDraftCents(next:FinanceData,previous:FinanceData){
  // Old clients must not silently strip the entire owner-authored analytical extension.
  // Deliberate clearing keeps an empty preferences object; history moves use their own RPC.
  if(previous.state.settings.expenseAnalysis!==undefined&&next.state.settings.expenseAnalysis===undefined)
    invalid('Existing expense analysis preferences must be preserved.');
  const check=<T extends {id:string}>(scope:string,fields:(keyof T)[],current:readonly T[],original:readonly T[])=>{
    const old=new Map(original.map(item=>[item.id,item]));
    for(const item of current){
      const before=old.get(item.id);
      for(const field of fields){
        const value=item[field];
        if(value===undefined)continue;
        if(before&&Object.is(before[field],value))continue;
        if(typeof value!=='number')invalid(`Invalid mutable ${scope} ${item.id} ${String(field)}.`);
        const centsValue=moneyToCents(value);
        if(!Number.isSafeInteger(centsValue)||Math.abs(value*100-centsValue)>1e-6)
          invalid(`Sub-cent mutable ${scope} ${item.id} ${String(field)}.`);
      }
    }
  };
  const nextState=next.state,oldState=previous.state;
  const nextRecurring=new Map([...(next.seed.recurring??[]),...(nextState.recurringCustom??[]),...Object.values(nextState.recurringOverrides??{})].map(item=>[item.id,item]));
  const oldRecurring=new Map([...(previous.seed.recurring??[]),...(oldState.recurringCustom??[]),...Object.values(oldState.recurringOverrides??{})].map(item=>[item.id,item]));
  for(const before of oldRecurring.values()){
    if(!before.priceHistory?.length)continue;
    const after=nextRecurring.get(before.id);
    if(!after?.priceHistory||before.priceHistory.some(point=>!after.priceHistory!.some(current=>current.effectiveDate===point.effectiveDate)))
      invalid('Existing recurring price evidence must be preserved.');
  }
  check('recurring',['amount','estimateMin','estimateMax'],
    [...(nextState.recurringCustom??[]),...Object.values(nextState.recurringOverrides??{})],
    [...(previous.seed.recurring??[]),...(oldState.recurringCustom??[]),...Object.values(oldState.recurringOverrides??{})]);
  check('loan',['total','installment','legacyPaidAmount','forgivenAmount'],
    [...(nextState.customLoans??[]),...Object.values(nextState.loanOverrides??{})],
    [...(previous.seed.loans??[]),...(oldState.customLoans??[]),...Object.values(oldState.loanOverrides??{})]);
  check('scheduled',['amount'],nextState.scheduled??[],oldState.scheduled??[]);
  check('budget',['amount'],nextState.budgets??[],oldState.budgets??[]);
  check('saving-goal',['targetAmount'],nextState.savingsGoals??[],oldState.savingsGoals??[]);
  check('lending-settlement',['total'],nextState.lendingPlans??[],oldState.lendingPlans??[]);
  check('credit-card',['creditLimit'],nextState.cards??[],oldState.cards??[]);
  check('settings',['monthlyBudget','creditLimit'],
    [{id:'finance-settings',...nextState.settings}],[{id:'finance-settings',...oldState.settings}]);
  check('legacy-transaction',['amount'],
    [...(nextState.customTransactions??[]),...Object.values(nextState.overrides??{})],
    [...(previous.seed.transactions??[]),...(oldState.customTransactions??[]),...Object.values(oldState.overrides??{})]);
  for(const [transactionId,decision] of Object.entries(nextState.reviewDecisions??{})){
    check('review-split '+transactionId,['amount'],decision.parts??[],oldState.reviewDecisions?.[transactionId]?.parts??[]);
  }
}

/** Strict import-only boundary for confirmed legacy allocations. Stored reads and
 * unrelated edits remain compatible with historical anomalies; a new replacement
 * document must not introduce an unbalanced or fractional-cent confirmed split. */
export function validateImportedReviewAllocations(data:FinanceData,previous?:FinanceData){
  const seededIds=new Set((data.seed.transactions??[]).map(tx=>tx.id));
  const customIds=new Set((data.state.customTransactions??[]).map(tx=>tx.id));
  const transactions=new Map((data.seed.transactions??[]).map(tx=>[tx.id,data.state.overrides?.[tx.id]??tx]));
  for(const tx of data.state.customTransactions??[])transactions.set(tx.id,tx);
  const oldTransactions=new Map((previous?.seed.transactions??[]).map(tx=>[tx.id,previous?.state.overrides?.[tx.id]??tx]));
  for(const tx of previous?.state.customTransactions??[])oldTransactions.set(tx.id,tx);
  for(const [id,decision] of Object.entries(data.state.reviewDecisions??{})){
    if(decision.status!=='confirmed'||decision.semanticKind!=='split')continue;
    const tx=transactions.get(id);
    const oldDecision=previous?.state.reviewDecisions?.[id],oldTx=oldTransactions.get(id);
    // Keep imported anomalies readable and allow unrelated saves. Changing a
    // confirmed allocation or its parent amount requires complete validation.
    if(previous&&oldDecision&&JSON.stringify(oldDecision)===JSON.stringify(decision)&&JSON.stringify(oldTx)===JSON.stringify(tx)&&
       (seededIds.has(id)&&customIds.has(id))===((previous.seed.transactions??[]).some(row=>row.id===id)&&(previous.state.customTransactions??[]).some(row=>row.id===id)))continue;
    if(!tx||tx.id!==id)invalid('Confirmed allocation has no matching historical transaction.');
    if(seededIds.has(id)&&customIds.has(id))invalid('Ambiguous historical transaction identity for confirmed allocation.');
    const ids=accountIds(data);
    for(const accountId of [tx.accountId,tx.fromAccountId,tx.toAccountId])requireAccount(ids,accountId,'confirmed allocation',{allowCredit:true});
    const parent=cents(Math.abs(tx.amount),'import split parent amount');
    if(parent<=0||Math.abs(Math.abs(tx.amount)*100-parent)>1e-6)invalid('Invalid cent-exact import split parent.');
    validateSplitParts(decision.parts,parent,'confirmed import split');
    for(const part of decision.parts??[]){
      const value=cents(part.amount,'import split part');
      if(Math.abs(part.amount*100-value)>1e-6)invalid('Sub-cent confirmed import split part.');
    }
  }
}

export function validateCompleteFinanceSemantics(data:FinanceData){
  validateFinanceStateSemantics(data.state);
  const liabilityError=loanLiabilityStateError(data);
  if(liabilityError)invalid(liabilityError);
  validateWriteoffOutstanding(data);
  const ids=accountIds(data);
  validateSettingsAccounts(data,ids);
  validateRecurringAccounts(data,ids);
  validateHistoricalRecurringLinks(data,ids);
  validateLoanAccounts(data,ids);
  validateScheduledAccounts(data,ids);
  validateEventAccounts(data,ids);
  validateRuleAccounts(data,ids);
}
