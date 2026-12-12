import { useEffect, useRef, type ReactNode, type CSSProperties } from 'react';
import type { CreditEditorFace } from './CardDetailsDialog';
import { useFinancialProviders } from '../hooks/useFinancialProviders';
import { bankBrandAsset, bankBrandCardMark, bankBrandKey } from '../lib/bankBrands';
import { cardBrandSurfaceTone, defaultDesignForCard } from '../lib/cardDesigns';
import { CARD_TILT_REST, cardPointerTiltAllowed, cardPointerTiltTransform } from '../lib/cardPointerTilt';
import { providerBrandUrl } from '../lib/providerBrandAssets';
import type { FinancialProvider } from '../lib/financialProviders';
import { cardNetworkBrand } from '../lib/cardNetworks';
import { copyTextWithFallback } from '../lib/copyTextWithFallback';
import { authScopeEpoch, subscribeAuthScopeReset } from '../lib/authScopedCache';
import { CardVaultClientError, cardVaultErrorMessage, revealCardSecret } from '../lib/cardVaultClient';
import type { CardBank, PaymentCard } from '../types';
import payzyProLogo from '../assets/canonical-credit-card/payzy-pro-logo.png';
import '../styles/canonical-credit-card-stack.css';
import '../styles/canonical-credit-card-host.css';

type Secrets={pan?:string;expiry?:string;cvv?:string};
type RuntimeCard={
  source:PaymentCard;
  id:string;
  bankId:string;
  bankLabel:string;
  template:string;
  name:string;
  kind:PaymentCard['kind'];
  formFactor:PaymentCard['formFactor'];
  network:PaymentCard['network'];
  last4?:string;
};

type StackLayout={
  y:number;s:number;op:number;rz:number;tz:number;z:number;sat:number;bright:number;
  x?:string;
};

type DragState={
  el:HTMLElement;
  startX:number;
  startY:number;
  lastY:number;
};

function formatPan(value:string){return value.replace(/\D/g,'').replace(/(.{4})/g,'$1 ').trim();}
function maskNumber(value?:string,last4?:string){
  const digits=String(value??'').replace(/\D/g,'');
  const suffix=digits.slice(-4)||String(last4??'').replace(/\D/g,'').slice(-4);
  if(!suffix)return '•••• •••• •••• ••••';
  return `•••• •••• •••• ${suffix.padStart(4,'•')}`;
}
function maskExpiry(){return '••/••';}
function maskCvv(value?:string){return '•'.repeat(Math.max(3,String(value??'').length));}
function esc(value:unknown){
  return String(value??'').replace(/[&<>"']/g,char=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
  }[char] as string));
}
function icon(name:'eye'|'eyeoff'|'copy'|'trash'|'x'|'pencil'|'key'){
  if(name==='eye')return '<svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.7"/></svg>';
  if(name==='eyeoff')return '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.2A10.8 10.8 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.8M6.1 6.1C3.8 7.7 2.5 12 2.5 12s3.5 6 9.5 6a10.9 10.9 0 0 0 4-.8M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  if(name==='copy')return '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="11" rx="2.5"/><rect x="4" y="4" width="11" height="11" rx="2.5"/></svg>';
  if(name==='trash')return '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>';
  if(name==='pencil')return '<svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>';
  if(name==='key')return '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="m11 12 8-8m-3 3 2 2m-5 1 2 2"/></svg>';
  return '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>';
}
function templateTheme(template:string){
  if(template==='revolut')return 'card-revolut-gradient';
  if(template==='payzy')return 'card-payzy-virtual';
  if(template==='viva')return 'card-viva-business';
  if(template==='custom')return 'card-custom';
  const allowed=/^(revolut|piraeus|alpha|payzy|viva)-[a-z0-9-]+$/;
  return allowed.test(template)?`card-${template}`:'card-custom';
}
function kindLabel(card:RuntimeCard){
  if(card.formFactor==='virtual')return 'Virtual';
  return card.kind==='credit'?'Credit':card.kind==='prepaid'?'Prepaid':'Debit';
}
function hashHue(text:string){
  let hue=0;
  for(const char of String(text??''))hue=(hue*31+char.charCodeAt(0))%360;
  return hue;
}
function cardInlineStyle(card:RuntimeCard){
  return card.template==='custom'?` style="--custom-hue:${hashHue(card.bankLabel)}"`:'';
}
function brandMarkup(card:RuntimeCard,providers:FinancialProvider[]){
  const label=card.bankLabel||'Card';
  const provider=providers.find(item=>item.id===card.bankId);
  const remoteUrl=providerBrandUrl(provider,'wordmark',cardBrandSurfaceTone(card.source));
  if(remoteUrl)return `<img class="brand-logo-img provider-brand-img" src="${esc(remoteUrl)}" alt="" data-bank-brand="${esc(card.bankId)}" data-bank-logo-source="provider-storage" />`;
  const key=bankBrandKey(card.bankId,label);
  const asset=bankBrandAsset(key);
  const mark=asset?bankBrandCardMark(asset):label;
  const source=asset?.source??'fallback';
  const metadata=`data-bank-brand="${esc(key)}" data-bank-logo-source="${esc(source)}"`;
  if(card.template.startsWith('revolut'))return `<span class="card-bank-name revolut-wordmark" ${metadata}>${esc(mark)}</span>`;
  if(card.template.startsWith('piraeus-')){
    if(card.template==='piraeus-green')return `<span class="card-bank-name" ${metadata}><span class="piraeus-slashes" style="margin-right:7px"><i></i><i></i><i></i></span>${esc(mark)}</span>`;
    return `<span class="card-bank-name piraeus-logo" ${metadata}><span class="piraeus-slashes"><i></i><i></i><i></i></span>${esc(mark)}</span>`;
  }
  if(card.template.startsWith('alpha')){
    if(card.template==='alpha')return `<span class="card-bank-name" ${metadata}>${esc(mark)}</span><span class="alpha-enter">enter</span>`;
    return `<span class="card-bank-name" ${metadata}>${esc(mark)}</span><span class="alpha-bonus-word">bonus</span>`;
  }
  if(card.template.startsWith('viva')){
    if(asset?.source==='local-image')return `<img class="brand-logo-img viva-brand-img" src="${esc(asset.src)}" alt="" ${metadata} />`;
    return `<span class="card-bank-name" ${metadata}>${esc(mark)}</span>`;
  }
  if(card.template.startsWith('payzy')){
    const src=card.template==='payzy-pro'?payzyProLogo:asset?.source==='local-image'?asset.src:null;
    if(src)return `<img class="brand-logo-img payzy-brand-img" src="${esc(src)}" alt="" ${metadata} />`;
    return `<span class="card-bank-name" ${metadata}>${esc(mark)}</span>`;
  }
  return `<span class="brand-mark custom-mark" ${metadata}>${esc(label.slice(0,1))}</span><span class="card-bank-name">${esc(label)}</span>`;
}
function networkMarkup(card:RuntimeCard){
  const type=esc(kindLabel(card));
  const brand=cardNetworkBrand(card.network);
  if(!brand)return `<div class="card-network other-network" data-network="OTHER"><span class="card-network-main">CARD</span><span class="card-network-type">${type}</span></div>`;
  return `<div class="card-network card-network-assets ${brand.id}-network" data-network="${brand.dataNetwork}"><span class="card-network-badge"><img class="card-network-logo ${brand.id}-logo" src="${esc(brand.src)}" alt="${esc(brand.label)}" /></span><span class="card-network-type">${type}</span></div>`;
}
function stackLayout(i:number):StackLayout{
  return [
    {y:0,s:1,op:1,rz:0,tz:0,z:30,sat:1,bright:1},
    {y:14,s:.972,op:.99,rz:-.5,tz:-8,z:29,sat:.95,bright:.98},
    {y:26,s:.944,op:.95,rz:.5,tz:-16,z:28,sat:.90,bright:.95},
    {y:37,s:.916,op:.89,rz:0,tz:-24,z:27,sat:.86,bright:.92},
  ][i]??{y:42,s:.89,op:.84,rz:0,tz:-30,z:26,sat:.82,bright:.89};
}
function applyLayout(el:HTMLElement,index:number,overrides:Partial<StackLayout>={}){
  const l={...stackLayout(index),...overrides};
  el.style.setProperty('--z',String(l.z));
  el.style.setProperty('--x',l.x??'0px');
  el.style.setProperty('--y',`${l.y}px`);
  el.style.setProperty('--tz',`${l.tz}px`);
  el.style.setProperty('--rz',`${l.rz}deg`);
  el.style.setProperty('--s',String(l.s));
  el.style.setProperty('--op',String(l.op));
  el.style.setProperty('--sat',String(l.sat));
  el.style.setProperty('--bright',String(l.bright));
}
function toRuntimeCard(card:PaymentCard,banks:CardBank[]):RuntimeCard{
  const bank=banks.find(item=>item.id===card.bankId);
  const design=defaultDesignForCard(card);
  return {source:card,id:card.id,bankId:card.bankId,bankLabel:bank?.name??card.bankId,template:design?.id??card.designId??'custom',name:card.nickname,kind:card.kind,formFactor:card.formFactor,network:card.network,last4:card.last4};
}

export function CanonicalCreditCardStack({cards,banks,selectedCardId,onActiveCardChange,onArchiveCard,onEditCard,onEditDetails,detailsEditor}:{cards:PaymentCard[];banks:CardBank[];selectedCardId?:string;onActiveCardChange?:(cardId:string)=>void;onArchiveCard:(card:PaymentCard)=>void|Promise<void>;onEditCard?:(card:PaymentCard)=>void;onEditDetails?:(card:PaymentCard)=>void;detailsEditor?:{card:PaymentCard;render:(face:CreditEditorFace)=>ReactNode};}){
  const providerCatalog=useFinancialProviders();
  const providerRef=useRef(providerCatalog.providers);
  providerRef.current=providerCatalog.providers;
  const stageRef=useRef<HTMLDivElement>(null);
  const dotsRef=useRef<HTMLDivElement>(null);
  const statusRef=useRef<HTMLDivElement>(null);
  const renderRef=useRef<()=>void>(()=>{});
  const cardsRef=useRef<RuntimeCard[]>(cards.map(card=>toRuntimeCard(card,banks)));
  const orderRef=useRef<string[]>(cards.map(card=>card.id));
  const secretsRef=useRef(new Map<string,Secrets>());
  const revealedRef=useRef(new Set<string>());
  const archiveRef=useRef(onArchiveCard);
  const activeChangeRef=useRef(onActiveCardChange);
  const editCardRef=useRef(onEditCard);
  const editDetailsRef=useRef(onEditDetails);
  const editing=Boolean(detailsEditor);
  const wasEditing=useRef(false);
  archiveRef.current=onArchiveCard;
  activeChangeRef.current=onActiveCardChange;
  editCardRef.current=onEditCard;
  editDetailsRef.current=onEditDetails;

  useEffect(()=>{
    if(editing){wasEditing.current=true;secretsRef.current.clear();revealedRef.current.clear();return}
    const stage=stageRef.current!,dots=dotsRef.current!,statusNode=statusRef.current!;
    if(!stage||!dots||!statusNode)return;
    let swiping=false;
    let drag:DragState|null=null;
    let ghostNode:HTMLElement|null=null;
    let deleteMode=false;
    const timers=new Set<number>();
    // A single visible status belongs to the whole stack; serialize every
    // sensitive field copy before vault retrieval and clipboard writes.
    let copyInFlight=false;
    let effectActive=true;
    const later=(fn:()=>void,ms:number)=>{const id=window.setTimeout(()=>{timers.delete(id);fn()},ms);timers.add(id);return id;};
    const announce=(message:string,tone:'success'|'error'='success')=>{
      statusNode.setAttribute('role',tone==='error'?'alert':'status');
      statusNode.setAttribute('aria-live',tone==='error'?'assertive':'polite');
      statusNode.textContent=message;
    };
    const currentCard=(id:string)=>cardsRef.current.find(card=>card.id===id);

    async function loadSecrets(card:RuntimeCard){
      const epoch=authScopeEpoch();
      const cached=secretsRef.current.get(card.id);if(cached)return cached;
      let server:Awaited<ReturnType<typeof revealCardSecret>>={};
      try{server=await revealCardSecret(card.id)}catch(error){
        if(!(error instanceof CardVaultClientError&&error.code==='CARD_SECRET_NOT_FOUND')){
          if(effectActive&&stage.isConnected&&epoch===authScopeEpoch()&&currentCard(card.id)&&orderRef.current[0]===card.id)announce(cardVaultErrorMessage(error),'error');
          return null;
        }
      }
      if(!effectActive||!stage.isConnected||epoch!==authScopeEpoch())return null;
      const result:Secrets={...server};secretsRef.current.set(card.id,result);return result;
    }

    function renderCard(card:RuntimeCard,stackIndex:number){
      const revealed=stackIndex===0&&revealedRef.current.has(card.id),secret=secretsRef.current.get(card.id);
      const number=revealed&&secret?.pan?formatPan(secret.pan):maskNumber(secret?.pan,card.last4);
      const expiry=revealed&&secret?.expiry?secret.expiry:maskExpiry();
      const cvv=revealed&&secret?.cvv?secret.cvv:maskCvv(secret?.cvv);
      const revealLabel=`${revealed?'Απόκρυψη':'Εμφάνιση'} στοιχείων`;
      const cardLabel=`${card.name} · ${card.bankLabel}`;
      const management=stackIndex===0?`<button class="card-icon-btn edit-profile-btn" type="button" data-id="${esc(card.id)}" aria-label="Επεξεργασία κάρτας ${esc(card.name)}" title="Επεξεργασία κάρτας">${icon('pencil')}</button><button class="card-icon-btn edit-details-btn" type="button" data-id="${esc(card.id)}" aria-label="Ασφαλή στοιχεία ${esc(card.name)}" title="Ασφαλή στοιχεία">${icon('key')}</button>`:'';
      return `<div class="stack-card${stackIndex===0?' top':''}" data-card-id="${esc(card.id)}"${stackIndex===0?'':' inert aria-hidden="true"'}><div class="card-slot"><article class="payment-card ${templateTheme(card.template)}" data-card-tone="${cardBrandSurfaceTone(card.source)}" data-tilt data-revealed="${revealed?'true':'false'}" aria-label="${esc(cardLabel)}"${cardInlineStyle(card)}><div class="card-inner"><header class="card-header"><div class="card-brand-block"><div class="card-brand">${brandMarkup(card,providerRef.current)}</div><div class="card-nickname">${esc(card.name)}</div></div><div class="card-toolbar"><button class="card-icon-btn reveal-btn" type="button" data-id="${esc(card.id)}" aria-pressed="${revealed?'true':'false'}" aria-label="${esc(revealLabel)}" title="${esc(revealLabel)}">${icon(revealed?'eyeoff':'eye')}</button>${management}<button class="card-icon-btn delete-btn" type="button" data-id="${esc(card.id)}" aria-label="Αρχειοθέτηση κάρτας" title="Αρχειοθέτηση κάρτας">${icon('trash')}</button></div></header><div class="card-body"><div class="card-number-wrap"><div class="card-number ${revealed?'':'masked'}${revealed&&secret?.pan&&secret.pan.replace(/\D/g,'').length>16?' card-number-long':''}" data-secret="number">${esc(number)}</div><button class="copy-mini copy-btn" type="button" data-field="pan" data-card-id="${esc(card.id)}" aria-label="Αντιγραφή αριθμού" title="Αντιγραφή αριθμού">${icon('copy')}</button></div><div class="card-fields"><div class="card-field" data-card-field="expiry"><span class="card-field-label">VALID THRU</span><div class="card-field-line"><span class="card-field-value ${revealed?'':'masked'}" data-secret="expiry">${esc(expiry)}</span><button class="copy-mini copy-btn" type="button" data-field="expiry" data-card-id="${esc(card.id)}" aria-label="Αντιγραφή λήξης" title="Αντιγραφή λήξης">${icon('copy')}</button></div></div><div class="card-field" data-card-field="cvv"><span class="card-field-label">CVV</span><div class="card-field-line"><span class="card-field-value ${revealed?'':'masked'}" data-secret="cvv">${esc(cvv)}</span><button class="copy-mini copy-btn" type="button" data-field="cvv" data-card-id="${esc(card.id)}" aria-label="Αντιγραφή CVV" title="Αντιγραφή CVV">${icon('copy')}</button></div></div>${networkMarkup(card)}</div></div></div></article></div></div>`;
    }
    function clearGhost(){if(ghostNode){ghostNode.remove();ghostNode=null}}
    function render(){
      clearGhost();const cardById=new Map(cardsRef.current.map(card=>[card.id,card])),existingIds=new Set(cardById.keys());
      orderRef.current=orderRef.current.filter(id=>existingIds.has(id));const orderedIds=new Set(orderRef.current);
      for(const card of cardsRef.current)if(!orderedIds.has(card.id)){orderRef.current.push(card.id);orderedIds.add(card.id)}
      const orderedCards=orderRef.current.map(id=>cardById.get(id)).filter((card):card is RuntimeCard=>Boolean(card));
      for(const id of revealedRef.current)if(id!==orderRef.current[0])revealedRef.current.delete(id);
      // A durable data/provider refresh replaces imperative DOM nodes. Keep
      // keyboard focus on the same active card and action, never a covered card.
      const focused=document.activeElement;
      const focusedButton=focused instanceof HTMLButtonElement&&stage.contains(focused)?focused:null;
      const armedCard=deleteMode?stage.querySelector<HTMLElement>('.payment-card.delete-armed'):null;
      const focusedConfirmation=Boolean(armedCard?.querySelector('.delete-confirm')?.contains(focused));
      const focusedId=(focusedButton??(focusedConfirmation?armedCard:null))?.closest<HTMLElement>('.stack-card')?.dataset.cardId;
      const action=focusedConfirmation?'delete-btn':focusedButton&&['reveal-btn','edit-profile-btn','edit-details-btn','delete-btn','copy-btn'].find(name=>focusedButton.classList.contains(name));
      if(deleteMode){deleteMode=false;stage.classList.remove('delete-mode')}
      const field=focusedButton?.dataset.field;
      stage.innerHTML=orderedCards.map((card,index)=>renderCard(card,index)).join('');Array.from(stage.children).forEach((element,index)=>applyLayout(element as HTMLElement,index));
      stage.classList.toggle('single-card',orderedCards.length===1);
      const focusedDot=dots.contains(document.activeElement);
      const activeId=orderRef.current[0]??null;dots.innerHTML=cardsRef.current.length>1?cardsRef.current.map((card,index)=>`<button type="button" class="dot${card.id===activeId?' active':''}" data-dot-id="${esc(card.id)}" aria-label="${esc(`Κάρτα ${index+1} από ${cardsRef.current.length}: ${card.name}`)}" aria-current="${card.id===activeId?'true':'false'}" tabindex="${card.id===activeId?0:-1}"></button>`).join(''):'';const activeDot=dots.querySelector<HTMLElement>('.dot.active');
      if(focusedDot)(activeDot??stage).focus({preventScroll:true});
      else if((focusedButton||focusedConfirmation)&&focusedId===activeId&&document.activeElement===document.body){
        const replacement=action?[...stage.querySelectorAll<HTMLButtonElement>(`.stack-card.top .${action}`)].find(button=>action!=='copy-btn'||button.dataset.field===field):null;
        (replacement??stage).focus({preventScroll:true});
      }
      if(activeDot)requestAnimationFrame(()=>{
        // scrollIntoView on a nested pagination dot also scrolls the document.
        // After repeated card changes that used to move the entire physical
        // stack out of the viewport, making further pointer drags impossible.
        if(!activeDot.isConnected||!dots.isConnected||dots.scrollWidth<=dots.clientWidth+1)return;
        const containerRect=dots.getBoundingClientRect(),dotRect=activeDot.getBoundingClientRect();
        const left=dots.scrollLeft+(dotRect.left-containerRect.left)-(containerRect.width-dotRect.width)/2;
        dots.scrollTo({left,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      });bindTopCard();attachTilt();
    }
    renderRef.current=render;

    function updateSecretDom(card:RuntimeCard,cardEl:HTMLElement,revealed:boolean){
      const secret=secretsRef.current.get(card.id),numberEl=cardEl.querySelector<HTMLElement>('[data-secret="number"]'),expiryEl=cardEl.querySelector<HTMLElement>('[data-secret="expiry"]'),cvvEl=cardEl.querySelector<HTMLElement>('[data-secret="cvv"]');
      if(!numberEl||!expiryEl||!cvvEl)return;
      numberEl.textContent=revealed&&secret?.pan?formatPan(secret.pan):maskNumber(secret?.pan,card.last4);numberEl.classList.toggle('masked',!revealed);numberEl.classList.toggle('card-number-long',Boolean(revealed&&secret?.pan&&secret.pan.replace(/\D/g,'').length>16));
      expiryEl.textContent=revealed&&secret?.expiry?secret.expiry:maskExpiry();expiryEl.classList.toggle('masked',!revealed);
      cvvEl.textContent=revealed&&secret?.cvv?secret.cvv:maskCvv(secret?.cvv);cvvEl.classList.toggle('masked',!revealed);cardEl.dataset.revealed=revealed?'true':'false';
      const button=cardEl.querySelector<HTMLButtonElement>('.reveal-btn');if(button){const label=revealed?'Απόκρυψη στοιχείων':'Εμφάνιση στοιχείων';button.innerHTML=icon(revealed?'eyeoff':'eye');button.setAttribute('aria-pressed',revealed?'true':'false');button.setAttribute('aria-label',label);button.setAttribute('title',label)}
    }
    async function toggleReveal(id:string,cardEl:HTMLElement|null){
      const card=currentCard(id);if(!card||!cardEl)return;
      if(revealedRef.current.has(id)){revealedRef.current.delete(id);updateSecretDom(card,cardEl,false);return}
      const epoch=authScopeEpoch();
      const secret=await loadSecrets(card);
      // Do not reveal a formerly selected card when its vault read resolves
      // after restack, re-render or unmount. A detached node is not authority.
      if(!effectActive||epoch!==authScopeEpoch()||!currentCard(id)||orderRef.current[0]!==id||!cardEl.isConnected)return;
      if(!secret||(!secret.pan&&!secret.expiry&&!secret.cvv))return;
      revealedRef.current.add(id);updateSecretDom(card,cardEl,true);
    }
    async function copyField(id:string,field:keyof Secrets){
      if(copyInFlight)return;
      const card=currentCard(id);if(!card)return;
      copyInFlight=true;announce('');
      const epoch=authScopeEpoch();
      try{
        const secret=secretsRef.current.get(id)??await loadSecrets(card);
        if(!secret)return; // Keep the vault failure, not a false missing-value result.
        // The selected card may change or the stack may unmount while its
        // confidential vault read is pending. Do not copy an old card's PAN.
        if(!effectActive||!stage.isConnected||epoch!==authScopeEpoch()||!currentCard(id)||orderRef.current[0]!==id)return;
        const value=secret[field]??'';
        if(!value){announce('Δεν υπάρχει αποθηκευμένη τιμή για αντιγραφή','error');return}
        await copyTextWithFallback(value);
        // A pending copy must not overwrite status after switching/archiving cards.
        if(effectActive&&stage.isConnected&&epoch===authScopeEpoch()&&currentCard(id)&&orderRef.current[0]===id)announce('Αντιγράφηκε');
      }catch{
        if(effectActive&&stage.isConnected&&epoch===authScopeEpoch()&&currentCard(id)&&orderRef.current[0]===id)announce('Δεν ήταν δυνατή η αντιγραφή','error');
      }finally{copyInFlight=false}
    }
    function bindTopCard(){const top=stage.querySelector<HTMLElement>('.stack-card.top');if(!top)return;top.querySelector<HTMLButtonElement>('.reveal-btn')?.addEventListener('click',event=>{event.stopPropagation();const button=event.currentTarget as HTMLButtonElement;void toggleReveal(button.dataset.id??'',top.querySelector<HTMLElement>('.payment-card'))});top.querySelectorAll<HTMLButtonElement>('.copy-btn').forEach(button=>button.addEventListener('click',event=>{event.stopPropagation();const target=event.currentTarget as HTMLButtonElement;void copyField(target.dataset.cardId??'',target.dataset.field as keyof Secrets)}));top.querySelector<HTMLButtonElement>('.edit-profile-btn')?.addEventListener('click',event=>{event.stopPropagation();const card=currentCard((event.currentTarget as HTMLButtonElement).dataset.id??'');if(card)editCardRef.current?.(card.source)});top.querySelector<HTMLButtonElement>('.edit-details-btn')?.addEventListener('click',event=>{event.stopPropagation();const card=currentCard((event.currentTarget as HTMLButtonElement).dataset.id??'');if(card&&!swiping&&!drag&&!deleteMode&&editDetailsRef.current){effectActive=false;revealedRef.current.clear();secretsRef.current.clear();updateSecretDom(card,top.querySelector<HTMLElement>('.payment-card')!,false);editDetailsRef.current?.(card.source)}});top.querySelector<HTMLButtonElement>('.delete-btn')?.addEventListener('click',event=>{event.stopPropagation();const button=event.currentTarget as HTMLButtonElement;armDelete(button.dataset.id??'',top.querySelector<HTMLElement>('.payment-card'))});}
    function attachTilt(){stage.querySelectorAll<HTMLElement>('[data-tilt]').forEach(card=>{
      let frame:number|null=null,baseRect:DOMRect|null=null;
      const reset=()=>{if(frame!==null)cancelAnimationFrame(frame);frame=null;baseRect=null;card.style.transform=CARD_TILT_REST};
      card.addEventListener('pointerenter',event=>{
        if(!cardPointerTiltAllowed(event.pointerType)){reset();return}
        baseRect=card.getBoundingClientRect();
      });
      card.addEventListener('pointermove',event=>{
        if(!cardPointerTiltAllowed(event.pointerType)||card.classList.contains('delete-armed')){reset();return}
        if(!baseRect)baseRect=card.getBoundingClientRect();
        const next=cardPointerTiltTransform(baseRect,event.clientX,event.clientY);
        if(frame!==null)cancelAnimationFrame(frame);
        frame=requestAnimationFrame(()=>{card.style.transform=next;frame=null});
      });
      card.addEventListener('pointerleave',reset);
      card.addEventListener('pointercancel',reset);
    })}
    function startDrag(event:PointerEvent){if(orderRef.current.length<2||deleteMode||swiping||stage.querySelector('.payment-card.delete-armed')||event.button!==0||(event.target as Element).closest('button')||(event.target as Element).closest('.delete-confirm'))return;const top=stage.querySelector<HTMLElement>('.stack-card.top');if(!top)return;const activeCard=top.querySelector<HTMLElement>('.payment-card');if(activeCard)activeCard.style.transform='perspective(1000px) rotateY(0deg) rotateX(0deg) translate3d(0,0,0)';drag={el:top,startX:event.clientX,startY:event.clientY,lastY:event.clientY};stage.classList.add('dragging');top.classList.add('dragging');top.setPointerCapture(event.pointerId);top.addEventListener('pointermove',moveDrag);top.addEventListener('pointerup',endDrag);top.addEventListener('pointercancel',endDrag)}
    function moveDrag(event:PointerEvent){if(!drag)return;const dy=event.clientY-drag.startY,dx=event.clientX-drag.startX;drag.lastY=event.clientY;const limited=Math.max(-124,Math.min(124,dy)),p=Math.min(1,Math.abs(limited)/124);drag.el.style.setProperty('--x',`${dx*.04}px`);drag.el.style.setProperty('--y',`${limited}px`);drag.el.style.setProperty('--tz',`${p*10}px`);drag.el.style.setProperty('--rz',`${dx/52}deg`);drag.el.style.setProperty('--s',String(1-p*.03));drag.el.style.setProperty('--op',String(1-p*.08));const second=stage.children[1] as HTMLElement|undefined,third=stage.children[2] as HTMLElement|undefined;if(second)applyLayout(second,1,{y:14-p*14,s:.972+p*.028,op:.99+p*.01,tz:-8+p*8});if(third)applyLayout(third,2,{y:26-p*5,s:.944+p*.012,op:.95+p*.01,tz:-16+p*4})}
    function endDrag(event:PointerEvent){if(!drag)return;const dy=event.clientY-drag.startY,velocity=event.clientY-drag.lastY,el=drag.el;el.removeEventListener('pointermove',moveDrag);el.removeEventListener('pointerup',endDrag);el.removeEventListener('pointercancel',endDrag);el.classList.remove('dragging');stage.classList.remove('dragging');drag=null;if(Math.abs(dy)>72||Math.abs(velocity)>16)animateRestack(dy<0?-1:1);else render()}
    function maskDecoration(node:HTMLElement){
      node.setAttribute('aria-hidden','true');node.inert=true;
      node.querySelectorAll<HTMLElement>('[data-revealed]').forEach(card=>{card.dataset.revealed='false'});
      if(node.hasAttribute('data-revealed'))node.dataset.revealed='false';
      node.querySelectorAll<HTMLElement>('[data-secret]').forEach(field=>{field.textContent='••••';field.classList.add('masked');field.classList.remove('card-number-long')});
    }
    function createGhost(top:HTMLElement){clearGhost();ghostNode=top.cloneNode(true) as HTMLElement;maskDecoration(ghostNode);ghostNode.classList.remove('top','dragging','restacking');ghostNode.classList.add('ghost-back','restacking');ghostNode.querySelectorAll('.delete-confirm').forEach(node=>node.remove());ghostNode.querySelectorAll<HTMLElement>('button').forEach(button=>{button.tabIndex=-1});stage.appendChild(ghostNode);applyLayout(ghostNode,3,{op:0,s:.88,y:24,tz:-40,z:4,sat:.84,bright:.88});requestAnimationFrame(()=>{if(ghostNode)applyLayout(ghostNode,3,{op:.89,s:.916,y:37,tz:-24,z:4,sat:.84,bright:.90})})}
    function animateRestack(directionSign:number){if(swiping||orderRef.current.length<2)return;swiping=true;const top=stage.querySelector<HTMLElement>('.stack-card.top');if(!top){swiping=false;return}createGhost(top);top.classList.add('restacking');const second=stage.children[1] as HTMLElement|undefined,third=stage.children[2] as HTMLElement|undefined,fourth=stage.children[3] as HTMLElement|undefined;requestAnimationFrame(()=>{top.style.setProperty('--x','0px');top.style.setProperty('--y',`${directionSign<0?-58:58}px`);top.style.setProperty('--tz','12px');top.style.setProperty('--rz',`${directionSign<0?-1.4:1.4}deg`);top.style.setProperty('--s','.96');top.style.setProperty('--op','.94');if(second)applyLayout(second,0,{z:30});if(third)applyLayout(third,1,{z:29});if(fourth)applyLayout(fourth,2,{z:28})});later(()=>{top.style.setProperty('--y',`${directionSign<0?-8:8}px`);top.style.setProperty('--tz','-44px');top.style.setProperty('--rz','0deg');top.style.setProperty('--s','.90');top.style.setProperty('--op','0');top.style.setProperty('--sat','.82');top.style.setProperty('--bright','.88')},150);later(()=>{const first=orderRef.current.shift();if(first)orderRef.current.push(first);render();swiping=false;const active=orderRef.current[0];if(active)activeChangeRef.current?.(active)},470)}
    function armDelete(id:string,cardEl:HTMLElement|null){if(swiping||!cardEl||cardEl.querySelector('.delete-confirm'))return;deleteMode=true;stage.classList.add('delete-mode');cardEl.classList.add('delete-armed');cardEl.style.setProperty('--delete-p','0');const overlay=document.createElement('div');overlay.className='delete-confirm';overlay.innerHTML=`<div class="delete-confirm-head"><div class="delete-confirm-copy"><b>Αρχειοθέτηση κάρτας;</b><small>Σύρε το κόκκινο χειριστήριο μέχρι τέρμα δεξιά. Η κάρτα μεταφέρεται στο αρχείο και μπορεί να επανέλθει.</small></div><button class="delete-cancel" type="button" aria-label="Ακύρωση" title="Ακύρωση">${icon('x')}</button></div><div class="delete-slider" style="--p:0" role="slider" tabindex="0" aria-label="Σύρε για αρχειοθέτηση κάρτας. Με πληκτρολόγιο χρησιμοποίησε τα βέλη ή End και μετά Enter." aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="0%"><span class="delete-slider-label">ΣΥΡΕ ΓΙΑ ΑΡΧΕΙΟΘΕΤΗΣΗ</span><span class="delete-slider-thumb" aria-hidden="true">${icon('trash')}</span></div>`;cardEl.querySelector('.card-inner')?.appendChild(overlay);cardEl.querySelectorAll<HTMLElement>('.card-header,.card-body').forEach(node=>{node.inert=true});['pointerdown','pointermove','pointerup','pointercancel','click'].forEach(type=>overlay.addEventListener(type,event=>event.stopPropagation()));const cancel=overlay.querySelector<HTMLButtonElement>('.delete-cancel'),slider=overlay.querySelector<HTMLElement>('.delete-slider'),thumb=overlay.querySelector<HTMLElement>('.delete-slider-thumb');if(!cancel||!slider||!thumb)return;cancel.addEventListener('pointerdown',event=>{event.preventDefault();event.stopPropagation()});cancel.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();disarmDelete(cardEl);cardEl.querySelector<HTMLButtonElement>('.delete-btn')?.focus({preventScroll:true})});let dragging=false,p=0,pointerId:number|null=null;const setProgress=(value:number)=>{p=Math.max(0,Math.min(1,value));slider.style.setProperty('--p',String(p));cardEl.style.setProperty('--delete-p',String(p));const travel=Math.max(0,slider.clientWidth-thumb.offsetWidth-10);thumb.style.transform=`translateX(${p*travel}px)`;const percent=Math.round(p*100);slider.setAttribute('aria-valuenow',String(percent));slider.setAttribute('aria-valuetext',`${percent}%`)};const progressFromEvent=(event:PointerEvent)=>{const rect=slider.getBoundingClientRect(),thumbW=thumb.offsetWidth||44;return (event.clientX-rect.left-thumbW/2)/(rect.width-thumbW)};const move=(event:PointerEvent)=>{if(!dragging||event.pointerId!==pointerId)return;event.preventDefault();event.stopPropagation();setProgress(progressFromEvent(event))};slider.addEventListener('pointerdown',event=>{if(event.pointerType==='mouse'&&event.button!==0)return;event.preventDefault();event.stopPropagation();dragging=true;pointerId=event.pointerId;try{slider.setPointerCapture(pointerId)}catch{}setProgress(progressFromEvent(event))});slider.addEventListener('pointermove',move);const finish=(event:PointerEvent)=>{if(!dragging||event.pointerId!==pointerId)return;event.preventDefault();event.stopPropagation();dragging=false;try{slider.releasePointerCapture(pointerId)}catch{}pointerId=null;if(p>=.90){setProgress(1);void commitDelete(id,cardEl);return}setProgress(0)};slider.addEventListener('pointerup',finish);slider.addEventListener('pointercancel',()=>{if(dragging){dragging=false;pointerId=null;setProgress(0)}});slider.addEventListener('keydown',event=>{let next=p,handled=true;switch(event.key){case 'ArrowRight':case 'ArrowUp':next=Math.min(1,p+.10);break;case 'ArrowLeft':case 'ArrowDown':next=Math.max(0,p-.10);break;case 'Home':next=0;break;case 'End':next=1;break;case 'Enter':case ' ':if(p>=.90){event.preventDefault();event.stopPropagation();setProgress(1);void commitDelete(id,cardEl)}return;default:handled=false}if(handled){event.preventDefault();event.stopPropagation();setProgress(next)}});requestAnimationFrame(()=>slider.focus({preventScroll:true}))}
    function disarmDelete(cardEl:HTMLElement|null){if(!cardEl)return;cardEl.querySelector('.delete-confirm')?.remove();cardEl.querySelectorAll<HTMLElement>('.card-header,.card-body').forEach(node=>{node.inert=false});cardEl.classList.remove('delete-armed');cardEl.style.removeProperty('--delete-p');deleteMode=false;stage.classList.remove('delete-mode')}
    async function commitDelete(id:string,cardEl:HTMLElement|null){if(swiping||!cardEl?.isConnected||orderRef.current[0]!==id)return;const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.motion==='reduced',stackCard=cardEl.closest<HTMLElement>('.stack-card');disarmDelete(cardEl);if(!stackCard||reduce){await finalizeRemove(id);return}swiping=true;const flash=document.createElement('div');flash.className='delete-flash';stackCard.appendChild(flash);cardEl.classList.add('delete-collapsing');const layer=document.createElement('div');layer.className='shred-layer';const pieces:Promise<unknown>[]=[];const slices=9;for(let i=0;i<slices;i++){const wrap=document.createElement('div');wrap.className='shred-slice';const topInset=i*(100/slices),bottomInset=100-(i+1)*(100/slices);wrap.style.clipPath=`inset(${topInset}% 0 ${Math.max(0,bottomInset)}% 0 round 22px)`;const clone=cardEl.cloneNode(true) as HTMLElement;maskDecoration(clone);clone.classList.remove('delete-collapsing');clone.querySelectorAll('.delete-confirm').forEach(node=>node.remove());clone.querySelectorAll('button').forEach(button=>button.remove());wrap.appendChild(clone);layer.appendChild(wrap);const side=i%2===0?-1:1,x=side*(44+Math.random()*68),y=(i-(slices/2))*4+(Math.random()*8-4),rot=side*(4+Math.random()*8);pieces.push(wrap.animate([{transform:'translate3d(0,0,0) rotateZ(0deg)',opacity:1,filter:'blur(0px)'},{offset:.28,transform:'translate3d(0,-4px,0) rotateZ(0deg)',opacity:1},{transform:`translate3d(${x}px, ${26+y}px, 0) rotateZ(${rot}deg)`,opacity:0,filter:'blur(2px)'}],{duration:560+Math.random()*140,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'}).finished.catch(()=>undefined))}stackCard.appendChild(layer);await Promise.all(pieces);await finalizeRemove(id)}
    async function finalizeRemove(id:string){deleteMode=false;stage.classList.remove('delete-mode');const card=currentCard(id);if(!card){swiping=false;return}swiping=true;try{await archiveRef.current(card.source)}catch{if(effectActive){announce('Δεν επιβεβαιώθηκε η αρχειοθέτηση της κάρτας','error');render();if(document.activeElement===document.body)stage.querySelector<HTMLButtonElement>('.stack-card.top .delete-btn')?.focus({preventScroll:true})}return}finally{swiping=false}if(!effectActive)return;cardsRef.current=cardsRef.current.filter(item=>item.id!==id);orderRef.current=orderRef.current.filter(cardId=>cardId!==id);revealedRef.current.delete(id);secretsRef.current.delete(id);render();announce('Η κάρτα αρχειοθετήθηκε');const active=orderRef.current[0];if(active)activeChangeRef.current?.(active)}
    function selectDot(id:string){
      if(swiping||drag||deleteMode||orderRef.current[0]===id||!currentCard(id))return;
      orderRef.current=[id,...orderRef.current.filter(cardId=>cardId!==id)];
      render();
      activeChangeRef.current?.(id);
    }
    const dotClick=(event:MouseEvent)=>{
      const target=(event.target as Element).closest<HTMLButtonElement>('button[data-dot-id]');
      if(!target)return;
      target.focus({preventScroll:true});
      selectDot(target.dataset.dotId??'');
    };
    const dotKey=(event:KeyboardEvent)=>{
      const target=(event.target as Element).closest<HTMLButtonElement>('button[data-dot-id]');
      if(!target||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const cards=cardsRef.current,index=cards.findIndex(card=>card.id===target.dataset.dotId);
      if(index<0||cards.length<2)return;
      event.preventDefault();
      const next=event.key==='Home'?0:event.key==='End'?cards.length-1:(index+(event.key==='ArrowRight'?1:-1)+cards.length)%cards.length;
      selectDot(cards[next].id);
    };
    const unsubscribeScope=subscribeAuthScopeReset(()=>{
      secretsRef.current.clear();revealedRef.current.clear();
      const top=stage.querySelector<HTMLElement>('.stack-card.top .payment-card'),active=currentCard(orderRef.current[0]);
      if(top&&active)updateSecretDom(active,top,false);
      clearGhost();
    });
    dots.addEventListener('click',dotClick);
    dots.addEventListener('keydown',dotKey);
    const keydown=(event:KeyboardEvent)=>{if(event.key==='Escape'){const armed=stage.querySelector<HTMLElement>('.stack-card.top .payment-card.delete-armed');if(armed){event.preventDefault();disarmDelete(armed);armed.querySelector<HTMLButtonElement>('.delete-btn')?.focus({preventScroll:true})}return}if(event.target!==stage)return;if(event.key==='ArrowUp'){event.preventDefault();animateRestack(-1)}else if(event.key==='ArrowDown'){event.preventDefault();animateRestack(1)}};stage.addEventListener('pointerdown',startDrag);stage.addEventListener('keydown',keydown);render();if(wasEditing.current){wasEditing.current=false;stage.querySelector<HTMLButtonElement>('.stack-card.top .edit-details-btn')?.focus({preventScroll:true})}return()=>{effectActive=false;unsubscribeScope();secretsRef.current.clear();revealedRef.current.clear();stage.removeEventListener('pointerdown',startDrag);stage.removeEventListener('keydown',keydown);dots.removeEventListener('click',dotClick);dots.removeEventListener('keydown',dotKey);timers.forEach(id=>clearTimeout(id));timers.clear();clearGhost();renderRef.current=()=>{}};
  },[editing]);

  useEffect(()=>{const next=cards.map(card=>toRuntimeCard(card,banks));cardsRef.current=next;const ids=new Set(next.map(card=>card.id));orderRef.current=orderRef.current.filter(id=>ids.has(id));for(const card of next)if(!orderRef.current.includes(card.id))orderRef.current.push(card.id);if(selectedCardId&&ids.has(selectedCardId)&&orderRef.current[0]!==selectedCardId)orderRef.current=[selectedCardId,...orderRef.current.filter(id=>id!==selectedCardId)];for(const id of [...revealedRef.current])if(!ids.has(id))revealedRef.current.delete(id);for(const id of [...secretsRef.current.keys()])if(!ids.has(id))secretsRef.current.delete(id);renderRef.current();},[cards,banks,selectedCardId]);

  const multiCard=cards.length>1;
  if(detailsEditor){
    const draft=toRuntimeCard(detailsEditor.card,banks);
    const face:CreditEditorFace={className:templateTheme(draft.template),style:draft.template==='custom'?{'--custom-hue':hashHue(draft.bankLabel)} as CSSProperties:undefined,brand:<span style={{display:'contents'}} dangerouslySetInnerHTML={{__html:brandMarkup(draft,providerCatalog.providers)}}/>,kind:kindLabel(draft)};
    // React owns this entire face. No editable input is ever a stage child of
    // renderCard/innerHTML or reachable by the stack ghost animation.
    return <section key="credit-editor" id="myfinhub-card-stack" className="mfh-card-stack credit-inline-mode" aria-label="Επεξεργασία πιστωτικής κάρτας"><div className="demo-shell"><div className="card-demo"><div className="stack-stage credit-editor-stage"><div className="card-slot">{detailsEditor.render(face)}</div></div></div></div></section>;
  }
  return <section key="credit-deck" className={`mfh-card-stack ${multiCard?'multi-card-mode':'single-card-mode'}`} id="myfinhub-card-stack" aria-label={multiCard?'Στοίβα πιστωτικών καρτών':'Πιστωτική κάρτα'}><div className="demo-shell"><div className="card-demo"><div ref={stageRef} className="stack-stage" tabIndex={multiCard?0:-1} aria-label={multiCard?'Στοίβα καρτών. Σύρε κάθετα ή χρησιμοποίησε τα πλήκτρα πάνω και κάτω για αλλαγή κάρτας.':'Πιστωτική κάρτα'}/><div className="meta" aria-label={multiCard?'Θέση στη στοίβα καρτών':undefined}><div ref={dotsRef} className="dots" role={multiCard?'group':undefined} aria-label={multiCard?'Επιλογή κάρτας':undefined}/>{multiCard?<span className="stack-drag-hint" aria-hidden="true">Σύρε κάθετα για αλλαγή κάρτας</span>:null}</div></div></div><div ref={statusRef} className="sr-status" role="status" aria-live="polite"/></section>;
}
