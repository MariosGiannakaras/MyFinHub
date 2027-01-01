import type { CreditRateVersion, PaymentCard } from '../types.js';
import { isValidDateOnly } from './dateOnly.js';
import { moneyToCents } from './money.js';
import { parseMoneyInputAmount } from './moneyInput.js';

// The persisted rate contract allows four decimal places in percent units.
function annualRateUnits(value:number):number|null{
  if(!Number.isFinite(value)||value<0||value>100)return null;
  const scaled=value*10000,units=Math.round(scaled);
  return Math.abs(units-scaled)<=0.00001?units:null;
}

/** Unknown legacy rates remain unknown; no invented historical default. */
export function creditRateAt(card:PaymentCard,asOf:string):CreditRateVersion|null{
  return [...(card.creditRateHistory??[])].filter(row=>row.effectiveFrom<=asOf).sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom))[0]??null;
}

/** Add a non-retroactive effective-dated version without rewriting existing periods. */
export function addCreditRate(card:PaymentCard,annualPercent:number,effectiveFrom:string,today:string):PaymentCard{
  if(card.kind!=='credit')throw new Error('Το επιτόκιο αφορά μόνο πιστωτική κάρτα.');
  if(!isValidDateOnly(effectiveFrom)||!isValidDateOnly(today)||effectiveFrom<today)throw new Error('Η ημερομηνία ισχύος δεν μπορεί να είναι παλαιότερη από σήμερα.');
  if(annualRateUnits(annualPercent)===null)throw new Error('Συμπλήρωσε ετήσιο επιτόκιο 0–100% με έως τέσσερα δεκαδικά.');
  const history=card.creditRateHistory??[];
  if(history.some(version=>version.effectiveFrom===effectiveFrom))throw new Error('Υπάρχει ήδη επιτόκιο με αυτή την ημερομηνία ισχύος.');
  // A newly announced rate may start before another already scheduled future rate.
  // Keep both versions: only the ordering changes, never a previous value.
  return {...card,creditRateHistory:[...history,{effectiveFrom,annualPercent}].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom))};
}

interface CreditPayoffEstimate {
  feasible:boolean;
  months:number;
  totalInterest:number;
  totalPaid:number;
  remaining:number;
}

/** Convert only exact, displayable cents back to the existing Number model. */
function estimateMoney(cents:bigint):number|null{
  if(cents<0n||cents>BigInt(Number.MAX_SAFE_INTEGER))return null;
  const amount=Number(cents)/100;
  const parsed=parseMoneyInputAmount(String(amount));
  return parsed!==null&&moneyToCents(parsed)===Number(cents)?parsed:null;
}

// Preserve the existing small numeric tolerance for an aggregate debt (e.g.
// 0.1 + 0.2), but never invent a representable cent value near the limit.
function estimateCents(value:number):bigint|null{
  if(!Number.isFinite(value)||value<0)return null;
  const cents=Math.round(value*100);
  if(!Number.isSafeInteger(cents)||Math.abs(value*100-cents)>0.00001)return null;
  const exact=BigInt(cents),amount=estimateMoney(exact);
  return amount!==null&&Math.abs(value-amount)<=0.0000001?exact:null;
}

function payoffResult(feasible:boolean,months:number,interest:bigint,paid:bigint,remaining:bigint):CreditPayoffEstimate|null{
  const totalInterest=estimateMoney(interest),totalPaid=estimateMoney(paid),balance=estimateMoney(remaining);
  if(totalInterest===null||totalPaid===null||balance===null)return null;
  return {feasible,months,totalInterest,totalPaid,remaining:balance};
}

/** Advisory fixed-payment monthly simulation in exact cents; creates no finance events. */
export function estimateCreditPayoff(balance:number,annualPercent:number,monthlyPayment:number,maxMonths=360):CreditPayoffEstimate|null{
  if(!Number.isInteger(maxMonths)||maxMonths<1||maxMonths>600)return null;
  const units=annualRateUnits(annualPercent),fixedPayment=estimateCents(monthlyPayment);
  const initialBalance=estimateCents(balance);
  if(units===null||fixedPayment===null||fixedPayment<=0n||initialBalance===null)return null;
  let remaining:bigint=initialBalance;
  if(remaining===0n)return payoffResult(true,0,0n,0n,0n);
  const rate=BigInt(units),monthlyDenominator=12000000n;
  let interestPaid=0n,amountPaid=0n;
  for(let months=1;months<=maxMonths&&remaining>0n;months++){
    // Round nonnegative monthly interest half-up without floating products
    // or an unsafe principal + interest / accumulated payment intermediate.
    const interest=(remaining*rate+monthlyDenominator/2n)/monthlyDenominator;
    if(fixedPayment<=interest)return payoffResult(false,months-1,interestPaid,amountPaid,remaining);
    const due=remaining+interest,payment=fixedPayment<due?fixedPayment:due;
    remaining=due-payment;interestPaid+=interest;amountPaid+=payment;
    if(remaining===0n)return payoffResult(true,months,interestPaid,amountPaid,remaining);
  }
  return payoffResult(false,maxMonths,interestPaid,amountPaid,remaining);
}
