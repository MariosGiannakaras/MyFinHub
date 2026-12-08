import type { FinanceData } from '../types.js';
import { accountBalances, allAccounts, availableMoney, receivableAssets } from './domain.js';
import { creditCards, creditEventsForCard, deletedCreditCards } from './cards.js';
import { evidencedLoanPrincipal, isExternalLoanLiability, isSelfLoan, loanOutstanding } from './loans.js';
import { centsToMoney, moneyToCents } from './money.js';

/** One read-only, date-scoped financial position. Use the same real ledger
 * legs, legacy snapshots and receivables as the account workspaces. Never
 * add credit-card debt to the aggregate credit liability a second time. */
export function financialPosition(data:FinanceData,asOf:string,balances=accountBalances(data,asOf)){
  const accounts=allAccounts(data);
  let cashAssets=0,negativeBalances=0,creditDebt=0,externalPrincipal=0;
  let uncertainCredit=false;
  const residualCredit=new Map<string,number>();
  for(const account of accounts){
    const value=moneyToCents(balances[account.id]??0);
    if(account.kind==='credit')residualCredit.set(account.id,value);
    else if(value>=0)cashAssets+=value;
    else negativeBalances-=value;
  }
  // The aggregate credit account includes every card. Partition its actual
  // legs using the existing ownership projection, including tombstones;
  // the remainder is historical/unassigned credit, not another card debt.
  // Positive credit balances must not cancel a different card's liability.
  // The established ledger does not certify positive card balances as
  // withdrawable assets: retain uncertainty instead of inventing an asset.
  const cards=[...creditCards(data,{includeArchived:true}),...deletedCreditCards(data)];
  const assigned=new Set<string>();
  for(const card of cards){
    let signed=0;
    for(const event of creditEventsForCard(data,card.id)){
      if(event.date>asOf||assigned.has(event.id))continue;
      assigned.add(event.id);
      for(const leg of event.legs){
        if(!residualCredit.has(leg.accountId))continue;
        const cents=moneyToCents(leg.amount);
        signed+=cents;
        residualCredit.set(leg.accountId,residualCredit.get(leg.accountId)!-cents);
      }
    }
    creditDebt+=Math.max(0,-signed);
    uncertainCredit||=signed>0;
  }
  for(const signed of residualCredit.values()){
    creditDebt+=Math.max(0,-signed);
    uncertainCredit||=signed>0;
  }
  const receivables=moneyToCents(receivableAssets(data,asOf));
  const unknownLoans:string[]=[];
  const loans=[...(data.seed.loans??[]).map(loan=>data.state.loanOverrides?.[loan.id]??loan),...(data.state.customLoans??[])];
  for(const loan of loans){
    if(isSelfLoan(loan))continue;
    if(isExternalLoanLiability(loan)){
      const evidence=evidencedLoanPrincipal(data,loan,asOf);
      if(evidence.status==='known')externalPrincipal+=moneyToCents(evidence.principal);
      else unknownLoans.push(loan.id);
    }else if(loanOutstanding(data,loan,asOf)>.005){
      // A remaining gross installment schedule does not establish present
      // principal. Legacy outstanding obligations are incomplete evidence.
      unknownLoans.push(loan.id);
    }
  }
  const assets=cashAssets+receivables;
  const liabilities=negativeBalances+creditDebt+externalPrincipal;
  const complete=unknownLoans.length===0&&!uncertainCredit;
  const knownSubtotal=centsToMoney(assets-liabilities);
  return {asOf,available:centsToMoney(moneyToCents(availableMoney(data,asOf,balances))),
    cashAssets:centsToMoney(cashAssets),receivables:centsToMoney(receivables),assets:centsToMoney(assets),
    creditDebt:centsToMoney(creditDebt),negativeBalances:centsToMoney(negativeBalances),
    externalPrincipal:centsToMoney(externalPrincipal),knownLiabilities:centsToMoney(liabilities),
    knownSubtotal,netWorth:complete?knownSubtotal:null,complete,unknownLoans,uncertainCredit};
}
