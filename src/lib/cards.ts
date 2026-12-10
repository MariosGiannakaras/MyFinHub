import type { CardBank, CardKind, FinanceData, FinanceEvent, PaymentCard } from '../types.js';
import { FINANCIAL_PROVIDERS, type FinancialProvider } from './financialProviders.js';

const LEGACY_CARD_BANK_LABELS:Record<string,string>={
  piraeus:'ΠΕΙΡΑΙΩΣ',
  revolut:'REVOLUT',
  alpha:'ALPHA BANK',
  payzy:'MAGENTA PAY',
  viva:'VIVA',
};

const CARD_BANK_ORDER:Record<string,number>={
  piraeus:10,
  revolut:20,
  alpha:30,
  payzy:40,
  viva:50,
  national:51,
  eurobank:52,
  paypal:53,
};

function providerCardBanks(providers:FinancialProvider[]):CardBank[]{
  return providers.map(provider=>({
    id:provider.id,
    name:LEGACY_CARD_BANK_LABELS[provider.id]??provider.displayName,
    order:CARD_BANK_ORDER[provider.id]??54+provider.sortOrder/1000,
  }));
}

export const DEFAULT_CARD_BANKS:CardBank[]=providerCardBanks(FINANCIAL_PROVIDERS);

export function cardBanks(data:FinanceData,providers:FinancialProvider[]=FINANCIAL_PROVIDERS){
  const custom=data.state.cardBanks??[];
  const byId=new Map<string,CardBank>();
  for(const bank of [...providerCardBanks(providers),...custom])byId.set(bank.id,bank);
  return [...byId.values()].sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name,'el'));
}

export function allCards(data:FinanceData){
  return [...(data.state.cards??[])].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
}

function storedCards(data:FinanceData,{includeArchived=false}:{includeArchived?:boolean}={}){
  return allCards(data).filter(card=>card.kind!=='credit'&&(includeArchived||card.active!==false));
}

export function cardWorkspaceBanks(data:FinanceData,providers:FinancialProvider[]=FINANCIAL_PROVIDERS){
  const represented=new Set(storedCards(data,{includeArchived:true}).map(card=>card.bankId));
  return cardBanks(data,providers).filter(bank=>bank.custom||represented.has(bank.id));
}

export function cardDomainBankCount(data:FinanceData){
  return new Set(storedCards(data,{includeArchived:true}).map(card=>card.bankId)).size;
}

export function cardsForBank(data:FinanceData,bankId:string){
  return storedCards(data).filter(card=>card.bankId===bankId&&card.active!==false);
}

export function archivedCardsForBank(data:FinanceData,bankId:string){
  return storedCards(data,{includeArchived:true}).filter(card=>card.bankId===bankId&&card.active===false).sort((a,b)=>(b.archivedAt??b.updatedAt).localeCompare(a.archivedAt??a.updatedAt));
}

export function creditCards(data:FinanceData,{includeArchived=false}:{includeArchived?:boolean}={}){
  return allCards(data).filter(card=>card.kind==='credit'&&(includeArchived||card.active!==false));
}

export function deletedCreditCards(data:FinanceData){
  return [...(data.state.deletedCards??[])].filter(card=>card.kind==='credit').sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
}

/**
 * Legacy credit events created before cardId linkage used one shared liability.
 * Keep their historical owner deterministic even if that oldest credit profile
 * is later permanently deleted: deleted tombstones retain only id/timestamps.
 */
export function legacyCreditOwnerId(data:FinanceData){
  const identities=[
    ...creditCards(data,{includeArchived:true}).map(card=>({id:card.id,createdAt:card.createdAt})),
    ...deletedCreditCards(data).map(card=>({id:card.id,createdAt:card.createdAt})),
  ];
  return identities.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id))[0]?.id;
}

export function primaryCreditCard(data:FinanceData){
  return creditCards(data,{includeArchived:true})[0];
}

export function archivedCardMatch(data:FinanceData,args:{bankId:string;kind:CardKind;last4?:string}){
  const last4=args.last4?.replace(/\D/g,'');
  if(last4?.length!==4)return undefined;
  return allCards(data).filter(card=>card.active===false).find(card=>card.bankId===args.bankId&&card.kind===args.kind&&card.last4===last4);
}

export function restoreCard(card:PaymentCard,now=new Date().toISOString()):PaymentCard{
  const {archivedAt:_archivedAt,...rest}=card;
  return {...rest,active:true,updatedAt:now};
}

export function archiveCardRecord(card:PaymentCard,now=new Date().toISOString()):PaymentCard{
  return {...card,active:false,archivedAt:now,updatedAt:now};
}

export function creditEventsForCard(data:FinanceData,cardId:string){
  const legacyOwnerId=legacyCreditOwnerId(data);
  return (data.state.events??[]).filter((event:FinanceEvent)=>{
    if(event.kind!=='card_purchase'&&event.kind!=='card_payment'&&!(event.kind==='expense'&&event.funding?.some(part=>part.kind==='credit')))return false;
    if(event.cardId)return event.cardId===cardId;
    return legacyOwnerId===cardId;
  });
}

export function creditDebtForCard(data:FinanceData,cardId:string,asOf:string){
  return Math.max(0,creditEventsForCard(data,cardId).reduce((sum,event)=>{
    if(event.date>asOf)return sum;
    if(event.kind==='card_purchase')return sum+Number(event.amount||0);
    if(event.kind==='expense'&&event.funding)
      return sum+event.funding.filter(part=>part.kind==='credit').reduce((credit,part)=>credit+Number(part.amount||0),0);
    if(event.kind==='card_payment')return sum-Number(event.amount||0);
    return sum;
  },0));
}

export function creditLimitForCard(data:FinanceData,card:PaymentCard){
  const explicit=Number(card.creditLimit);
  if(Number.isFinite(explicit)&&explicit>=0)return explicit;
  const legacy=Number(data.state.settings.creditLimit);
  return Number.isFinite(legacy)&&legacy>=0?legacy:0;
}


export function canPermanentlyDeleteCreditCard(data:FinanceData,cardId:string,asOf:string){
  const card=allCards(data).find(item=>item.id===cardId);
  return card?.kind==='credit'&&card.active===false&&creditDebtForCard(data,cardId,asOf)<=0.005;
}

export function withCardProfileDeleted(data:FinanceData,card:PaymentCard,deletedAt=new Date().toISOString(),asOf=deletedAt.slice(0,10)):FinanceData{
  const cards=data.state.cards??[];
  if(!cards.some(item=>item.id===card.id))return data;
  if(card.kind==='credit'&&card.active!==false)throw new Error('CREDIT_CARD_MUST_BE_ARCHIVED');
  if(card.kind==='credit'&&!canPermanentlyDeleteCreditCard(data,card.id,asOf))throw new Error('CREDIT_CARD_HAS_OUTSTANDING_BALANCE');
  const linkedEvents=(data.state.events??[]).filter(event=>event.cardId===card.id&&(event.kind==='card_purchase'||event.kind==='card_payment'||(event.kind==='expense'&&Boolean(event.funding))));
  if(card.kind!=='credit'&&linkedEvents.length)throw new Error('NON_CREDIT_CARD_HAS_FINANCE_HISTORY');
  const deletedCards=card.kind==='credit'
    ? [...(data.state.deletedCards??[]).filter(item=>item.id!==card.id),{id:card.id,kind:'credit' as const,createdAt:card.createdAt,deletedAt}]
    : data.state.deletedCards??[];
  return {...data,state:{...data.state,cards:cards.filter(item=>item.id!==card.id),deletedCards}};
}

export function withCardSecretCleanupPending(data:FinanceData,card:PaymentCard,deletedAt:string,asOf:string):FinanceData{
  if(!(data.state.cards??[]).some(item=>item.id===card.id))throw new Error('CARD_PROFILE_NOT_FOUND');
  const removed=withCardProfileDeleted(data,card,deletedAt,asOf);
  const pending=removed.state.pendingCardSecretDeletes??[];
  return {...removed,state:{...removed.state,pendingCardSecretDeletes:pending.includes(card.id)?pending:[...pending,card.id]}};
}
export function withCardSecretCleanupComplete(data:FinanceData,cardId:string):FinanceData{
  const pending=data.state.pendingCardSecretDeletes??[];
  if(!pending.includes(cardId))return data;
  if((data.state.cards??[]).some(card=>card.id===cardId))throw new Error('CARD_PROFILE_STILL_ACTIVE');
  return {...data,state:{...data.state,pendingCardSecretDeletes:pending.filter(id=>id!==cardId)}};
}

export function historicalCardLabel(data:FinanceData,cardId:string){
  const current=allCards(data).find(card=>card.id===cardId);
  if(current)return cardLabel(current);
  if(deletedCreditCards(data).some(card=>card.id===cardId))return 'Διαγραμμένη κάρτα';
  return 'Άγνωστη κάρτα';
}

export function cardLabel(card:PaymentCard){return card.nickname.trim()||`${card.kind==='credit'?'Πιστωτική':card.kind==='prepaid'?'Prepaid':'Χρεωστική'} ${card.last4?`•••• ${card.last4}`:''}`.trim()}
export function cardKindLabel(card:PaymentCard){return card.kind==='credit'?'Πιστωτική':card.kind==='prepaid'?'Prepaid':'Χρεωστική'}

/** Includes archived and credit cards, not just the debit workspace. */
function reservedCardBankId(id:string,providers:FinancialProvider[]){
  return DEFAULT_CARD_BANKS.some(bank=>bank.id===id)||providers.some(provider=>provider.id===id);
}

/** Bank display metadata only: preserve the ID, card references and ledger. */
export function withCustomCardBankName(data:FinanceData,id:string,name:string,expectedName:string|null,providers:FinancialProvider[]=FINANCIAL_PROVIDERS):FinanceData{
  const records=data.state.cardBanks??[];
  const existing=records.find(bank=>bank.id===id);
  const label=name.trim().toUpperCase();
  if(!label||label.length>36)throw new Error('Το όνομα της τράπεζας πρέπει να έχει 1 έως 36 χαρακτήρες.');
  if(!id||id.length>100||reservedCardBankId(id,providers))throw new Error('Η ταυτότητα της τράπεζας δεν είναι διαθέσιμη.');
  if(expectedName===null?(Boolean(existing)||records.length>=100):(!existing?.custom||existing.name!==expectedName))
    throw new Error('Η λίστα τραπεζών έχει αλλάξει. Ανανέωσε τα στοιχεία.');
  if(cardBanks(data,providers).some(bank=>bank.id!==id&&bank.name.localeCompare(label,'el',{sensitivity:'base'})===0))
    throw new Error('Η ονομασία χρησιμοποιείται ήδη.');
  const bank:CardBank=existing?{...existing,name:label}:{id,name:label,order:Math.max(60,...cardBanks(data,providers).map(item=>item.order+10)),custom:true};
  if(bank.order>100000)throw new Error('Ξεπεράστηκε το όριο ταξινόμησης τραπεζών.');
  return {...data,state:{...data.state,cardBanks:existing?records.map(item=>item.id===id?bank:item):[...records,bank]}};
}

export function canDeleteCustomCardBank(data:FinanceData,id:string,providers:FinancialProvider[]=FINANCIAL_PROVIDERS){return (data.state.cardBanks??[]).some(bank=>bank.id===id&&bank.custom===true)&&!reservedCardBankId(id,providers)&&!(data.state.cards??[]).some(card=>card.bankId===id)}

export function withoutUnusedCustomCardBank(data:FinanceData,id:string,providers:FinancialProvider[]=FINANCIAL_PROVIDERS,expectedName?:string):FinanceData{
  if(!canDeleteCustomCardBank(data,id,providers)||(expectedName!==undefined&&!(data.state.cardBanks??[]).some(bank=>bank.id===id&&bank.name===expectedName)))
    throw new Error('Η τράπεζα χρησιμοποιείται, έχει αλλάξει ή δεν είναι προσαρμοσμένη.');
  return {...data,state:{...data.state,cardBanks:(data.state.cardBanks??[]).filter(bank=>bank.id!==id)}};
}
