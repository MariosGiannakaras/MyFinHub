import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { accountBalances } from '../src/lib/domain.js';
import { moneyToCents } from '../src/lib/money.js';
import type { FinanceData, FinanceEvent } from '../src/types.js';

type BrowserProofOptions={origin:string;email:string;password:string;nextTotp:()=>Promise<string>};

const readabilityReloadProbe=String.raw`function(size,theme,previousDocument,expectedOrigin){
  const root=document.documentElement;
  // Page.reload can acknowledge before the old document has retired.
  // Never treat the outgoing page, incomplete DOM or another origin as proof.
  if(!root||location.origin!==expectedOrigin||!Number.isFinite(performance.timeOrigin)||performance.timeOrigin===previousDocument)return false;
  const sizeLabels={compact:'Συμπαγές',normal:'Κανονικό',large:'Μεγάλο'};
  const themeLabels={system:'Σύστημα',light:'Φωτεινό',dark:'Σκούρο'};
  const sizeControl=document.querySelector('[role=radiogroup][aria-label="Μέγεθος κειμένου"] [role=radio][aria-checked=true]');
  const themeControl=document.querySelector('[role=radiogroup][aria-label="Θέμα εμφάνισης"] [role=radio][aria-checked=true]');
  return root.dataset.textSize===size&&root.dataset.themePreference===theme&&
    sizeControl?.textContent?.trim()===sizeLabels[size]&&themeControl?.textContent?.trim()===themeLabels[theme]&&
    localStorage.getItem('myfinhub.theme')===theme;
}`;

function safeCdpFailureKind(error:unknown){
  const message=error instanceof Error?error.message:'';
  if(message.startsWith('Browser CDP command timed out'))return 'command-timeout';
  if(/Browser CDP (connection closed|is not connected|closed by test harness)/.test(message))return 'connection-unavailable';
  if(message.startsWith('Browser evaluation exception: '))return message.slice('Browser evaluation exception: '.length);
  return 'unclassified-cdp-or-evaluation-failure';
}

class Cdp{
  private id=0;
  private pending=new Map<number,{resolve:(value:any)=>void;reject:(error:Error)=>void}>();
  private listeners=new Map<string,Array<(params:any)=>void>>();
  private ws?:WebSocket;
  constructor(private readonly url:string){}
  private rejectAll(error:Error){for(const entry of this.pending.values())entry.reject(error);this.pending.clear()}
  async open(){
    await new Promise<void>((resolve,reject)=>{
      const ws=new WebSocket(this.url);this.ws=ws;
      let settled=false;
      let timer:ReturnType<typeof setTimeout>;
      const finish=(error?:Error)=>{
        if(settled)return;settled=true;clearTimeout(timer);
        error?reject(error):resolve();
      };
      timer=setTimeout(()=>{
        finish(new Error('Browser CDP WebSocket handshake timed out after 15s.'));
        ws.close();
      },15_000);
      ws.onopen=()=>finish();
      ws.onerror=()=>finish(new Error('Browser CDP WebSocket connection failed.'));
      ws.onclose=()=>{
        const error=new Error('Browser CDP connection closed.');
        this.rejectAll(error);
        finish(error);
      };
      ws.onmessage=event=>{
        let message:any;
        try{message=JSON.parse(String(event.data))}
        catch{this.rejectAll(new Error('Invalid Browser CDP message.'));ws.close();return}
        if(message.id){
          const pending=this.pending.get(message.id);
          if(!pending)return;
          this.pending.delete(message.id);
          message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result);
          return;
        }
        for(const listener of this.listeners.get(message.method)||[])listener(message.params);
      };
    });
  }
  send(method:string,params:Record<string,unknown>={}):Promise<any>{
    if(!this.ws||this.ws.readyState!==WebSocket.OPEN){
      return Promise.reject(new Error('Browser CDP is not connected: '+method));
    }
    const id=++this.id;
    return new Promise<any>((resolve,reject)=>{
      const timer=setTimeout(()=>{
        this.pending.delete(id);
        reject(new Error('Browser CDP command timed out after 25s: '+method));
      },25_000);
      this.pending.set(id,{
        resolve:value=>{clearTimeout(timer);resolve(value)},
        reject:error=>{clearTimeout(timer);reject(error)},
      });
      try{this.ws!.send(JSON.stringify({id,method,params}))}
      catch(error){
        this.pending.delete(id);clearTimeout(timer);
        reject(error instanceof Error?error:new Error(String(error)));
      }
    });
  }
  on(method:string,listener:(params:any)=>void){
    const list=this.listeners.get(method)||[];list.push(listener);this.listeners.set(method,list);
  }
  async call<T=any>(fn:string,args:any[]=[]):Promise<T>{
    // Resolve the function in one CDP command. A separate globalThis handle
    // can become stale between commands on a genuine document reload.
    const result=await this.send('Runtime.evaluate',{expression:'('+fn+')(...'+JSON.stringify(args)+')',returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails){
      // CDP exception descriptions can include application values. Keep only a
      // known error class; preserve failure without logging payloads or source.
      const errorClass=result.exceptionDetails.exception?.className;
      const safeClass=['TypeError','ReferenceError','SyntaxError','RangeError','SecurityError','Error'].includes(errorClass)?errorClass:'unknown';
      throw new Error('Browser evaluation exception: '+safeClass);
    }
    return result.result.value as T;
  }
  close(){this.rejectAll(new Error('Browser CDP closed by test harness.'));this.ws?.close()}
}
function assert(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message)}
function trimDiagnostics(value:string){const text=value.trim();if(!text)return '(no Chromium diagnostics captured)';return text.length>6000?text.slice(-6000):text}
async function stopBrowser(child:ReturnType<typeof spawn>|undefined){
  if(!child||child.exitCode!==null)return;
  await new Promise<void>(resolve=>{
    const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},2000);
    child.once('exit',()=>{clearTimeout(timer);resolve()});
    child.kill('SIGTERM');
  });
}
async function launchBrowser(chrome:string,baseProfile:string){
  let lastError:Error|undefined;
  for(let attempt=1;attempt<=2;attempt+=1){
    const port=9330+attempt;
    const profile=baseProfile+'-'+attempt;
    rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150});
    let diagnostics='',spawnError='';
    const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','about:blank'],{stdio:['ignore','pipe','pipe']});
    const capture=(stream:NodeJS.ReadableStream|null)=>stream?.on('data',chunk=>{diagnostics+=String(chunk);if(diagnostics.length>12000)diagnostics=diagnostics.slice(-12000)});
    capture(child.stdout);capture(child.stderr);child.on('error',error=>{spawnError=error.stack||error.message});
    try{
      for(let i=0;i<100;i+=1){
        if(spawnError)throw new Error('Chromium spawn failed: '+spawnError);
        if(child.exitCode!==null)throw new Error(`Chromium exited before CDP became ready (exit ${child.exitCode}).\n${trimDiagnostics(diagnostics)}`);
        try{const response=await fetch(`http://127.0.0.1:${port}/json/version`);if(response.ok){console.log(`[real-browser] Chromium CDP ready on attempt ${attempt} port ${port}`);return {child,port,profile}}}catch{}
        await sleep(200);
      }
      throw new Error(`Chromium did not expose CDP on port ${port} within 20s.\n${trimDiagnostics(diagnostics)}`);
    }catch(error){
      lastError=error instanceof Error?error:new Error(String(error));
      console.warn(`[real-browser] Chromium bootstrap attempt ${attempt} failed: ${lastError.message}`);
      await stopBrowser(child);rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150});
      if(attempt<2)await sleep(750);
    }
  }
  throw lastError??new Error('Chromium bootstrap failed.');
}

export async function runRealStackBrowserProof({origin,email,password,nextTotp}:BrowserProofOptions){
  const chrome=execFileSync('bash',['-lc','command -v chromium || command -v chromium-browser || command -v google-chrome'],{encoding:'utf8'}).trim();
  assert(chrome,'Chromium is required for the real-stack browser proof.');
  const evidenceDir='/tmp/myfinhub-real-stack-browser';
  const baseProfile='/tmp/myfinhub-real-stack-browser-profile';
  mkdirSync(evidenceDir,{recursive:true});
  let c:Cdp|undefined;
  let child:ReturnType<typeof spawn>|undefined;
  let profile='';
  try{
    const launched=await launchBrowser(chrome,baseProfile);
    child=launched.child;profile=launched.profile;const port=launched.port;
    // Create a deterministic blank CDP target; Chromium can acknowledge CDP
    // before /json/new?URL has actually navigated under CI runner pressure.
    const target=await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'}).then(response=>response.json()) as any;
    c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');
    await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    const runtimeErrors:string[]=[];const apiFailures:string[]=[];const apiResponses:string[]=[];
    c.on('Runtime.exceptionThrown',params=>runtimeErrors.push(params.exceptionDetails?.text||'runtime exception'));
    c.on('Network.responseReceived',params=>{
      const url=String(params.response?.url||'');const status=Number(params.response?.status||0);
      if(!url.startsWith(origin+'/api/'))return;
      const pathname=new URL(url).pathname;apiResponses.push(`${status} ${pathname}`);
      if(status<400)return;
      if(status===401&&pathname==='/api/auth/session')return;
      apiFailures.push(`${status} ${pathname}`);
    });
    // These are read-only readiness predicates, not action retries. A hard
    // navigation can briefly retire the execution context while polling.
    const waitFor=async(fn:string,label:string,args:any[]=[])=>{
      for(let i=0;i<160;i++){
        try{if(await c!.call(fn,args))return}
        catch(error){if(!(error instanceof Error)||!/(Cannot find context with specified id|Execution context was destroyed|Cannot find execution context)/i.test(error.message))throw new Error('Readiness check '+label+' failed',{cause:error})}
        await sleep(100);
      }
      throw new Error('Timed out waiting for '+label);
    };
    const setSelector=async(selector:string,value:string)=>{const ok=await c!.call<boolean>("function(selector,value){const input=document.querySelector(selector);if(!(input instanceof HTMLInputElement||input instanceof HTMLTextAreaElement))return false;const proto=input instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;setter?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[selector,value]);assert(ok,'Missing input '+selector)};
    const setByLabel=async(label:string,value:string)=>{const ok=await c!.call<boolean>("function(label,value){const visible=node=>{if(!(node instanceof HTMLElement))return false;const style=getComputedStyle(node),rect=node.getBoundingClientRect();return style.display!=='none'&&style.visibility!=='hidden'&&Number(style.opacity)!==0&&rect.width>0&&rect.height>0};const direct=[...document.querySelectorAll('input,textarea,select')].find(node=>visible(node)&&node.getAttribute('aria-label')===label);const wrapper=[...document.querySelectorAll('label')].find(node=>visible(node)&&(node.textContent||'').replace(/\\s+/g,' ').includes(label));const control=direct??wrapper?.querySelector('input,textarea,select')??wrapper?.parentElement?.querySelector('input,textarea,select');if(control instanceof HTMLSelectElement){control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));return true}if(!(control instanceof HTMLInputElement||control instanceof HTMLTextAreaElement))return false;const proto=control instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;setter?.call(control,value);control.dispatchEvent(new Event('input',{bubbles:true}));control.dispatchEvent(new Event('change',{bubbles:true}));return true}",[label,value]);assert(ok,'Missing field '+label)};
    const clickText=async(selector:string,text:string)=>{const ok=await c!.call<boolean>("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>item.getClientRects().length>0&&(item.textContent||'').trim().includes(text));if(!(node instanceof HTMLElement))return false;node.click();return true}",[selector,text]);assert(ok,'Missing control '+text)};
    // Bind selection to the actual control and its own portalled dialog/listbox,
    // never an identically named background control or exiting dialog.
    const selectOwnedOption=async(label:string,optionText:string)=>{
      const triggerId=await c!.call<string>("function(label){const visible=node=>node instanceof HTMLElement&&node.getClientRects().length>0&&!node.closest('[inert],[hidden],[aria-hidden=true],details:not([open])');const root=[...document.querySelectorAll('.quick-modal')].find(visible)||document;const controls=[...root.querySelectorAll('input[role=combobox]')].filter(visible);const direct=controls.find(node=>node.getAttribute('aria-label')===label);const labels=[...root.querySelectorAll('label')].filter(visible);const name=node=>(node.querySelector(':scope > span')?.textContent||'').trim();const row=labels.find(node=>name(node)===label)||labels.find(node=>name(node).includes(label));const input=direct||row?.querySelector('input[role=combobox]');if(!(input instanceof HTMLInputElement)||!visible(input)||input.disabled||!input.id||document.getElementById(input.id)!==input||input.hasAttribute('aria-controls'))return '';input.focus();if(document.activeElement!==input)return '';input.click();return input.id}",[label]);
      assert(triggerId,'Missing active owned selector '+label);
      await waitFor("function(id){const input=document.getElementById(id);const popup=document.getElementById(input?.getAttribute('aria-controls')||'');return Boolean(input?.getAttribute('aria-expanded')==='true'&&input.getAttribute('aria-haspopup')==='dialog'&&popup?.matches('[role=dialog][aria-modal=true]')&&popup.querySelector('[role=listbox]')&&popup.getClientRects().length>0&&!popup.closest('[inert]'))}",label+' own options',[triggerId]);
      const controlId=await c!.call<string>("function(id){return document.getElementById(id)?.getAttribute('aria-controls')||''}",[triggerId]);
      assert(controlId,'Missing owned selector dialog '+label);
      const selected=await c!.call<boolean>("function(id,optionText){const list=document.getElementById(id)?.querySelector('[role=listbox]');const option=[...list?.querySelectorAll('[role=option]:not(:disabled)')||[]].find(node=>(node.textContent||'').trim()===optionText&&node.getClientRects().length>0);if(!(option instanceof HTMLElement))return false;option.click();return true}",[controlId,optionText]);
      assert(selected,'Missing owned option '+label+' → '+optionText);
      await waitFor("function(triggerId,popupId,optionText){const input=document.getElementById(triggerId);return Boolean(input&&input.value===optionText&&input.getAttribute('aria-expanded')==='false'&&!input.hasAttribute('aria-controls')&&!document.getElementById(popupId)&&document.activeElement===input)}",label+' committed selected value '+optionText,[triggerId,controlId,optionText]);
    };
    const chooseOwnedDateOffset=async(label:string,days:number)=>{
      const opened=await c!.call<boolean>("function(label){const visible=node=>Boolean(node instanceof HTMLElement&&node.getClientRects().length>0);const row=[...document.querySelectorAll('label')].find(node=>visible(node)&&(node.querySelector(':scope > span')?.textContent||'').trim().includes(label));const input=row?.querySelector('.owned-date-shell input[aria-haspopup=dialog]');if(!(input instanceof HTMLInputElement))return false;input.click();return true}",[label]);
      assert(opened,'Missing owned date selector '+label);
      await waitFor("function(){return Boolean(document.querySelector('.owned-date-popover[role=dialog]'))}",label+' calendar');
      const target=await c!.call<string>("function(days){const dialog=document.querySelector('.owned-date-popover[role=dialog]');if(!(dialog instanceof HTMLElement))return '';const selected=dialog.querySelector('[role=gridcell][aria-selected=true]')||dialog.querySelector('[role=gridcell][data-today=true]');const source=selected?.getAttribute('data-date')||'';if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(source))return '';const [year,month,day]=source.split('-').map(Number);const date=new Date(Date.UTC(year,month-1,day));date.setUTCDate(date.getUTCDate()+days);const target=[date.getUTCFullYear(),String(date.getUTCMonth()+1).padStart(2,'0'),String(date.getUTCDate()).padStart(2,'0')].join('-');const button=dialog.querySelector(`[role=gridcell][data-date=\"${target}\"]:not(:disabled)`);if(!(button instanceof HTMLElement))return '';button.click();return target}",[days]);
      assert(Boolean(target),'Owned date selector could not choose '+days+' day offset for '+label);
      await waitFor("function(){return !document.querySelector('.owned-date-popover[role=dialog]')}",label+' calendar close');
      return target;
    };
    const clickAria=async(label:string)=>{const ok=await c!.call<boolean>("function(label){const node=[...document.querySelectorAll('button[aria-label]')].find(item=>item.getClientRects().length>0&&item.getAttribute('aria-label')===label);if(!(node instanceof HTMLElement))return false;node.click();return true}",[label]);assert(ok,'Missing aria control '+label)};
    const waitCardState=async(nickname:string,active:boolean,present=true,last4?:string)=>waitFor("async function(nickname,active,present,last4){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const card=(payload.data?.state?.cards||[]).find(item=>item.nickname===nickname);return present?Boolean(card&&Boolean(card.active)===active&&(!last4||(card.last4===last4&&card.vaultRef===card.id))):!card}",present?'persisted card '+nickname:'deleted card '+nickname,[nickname,active,present,last4]);
    const waitExpenseCategory=async(name:string,subcategory:string|null=null,present=true)=>waitFor("async function(name,subcategory,present){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const tree=payload.data?.state?.settings?.expenseCategoryTree||[];const category=tree.find(item=>item.name===name);if(!present)return !category;if(!category)return false;return subcategory?Array.isArray(category.subcategories)&&category.subcategories.includes(subcategory):true}",present?'persisted category '+name:'retired category '+name,[name,subcategory,present]);
    const waitIconChoice=async(choice:string)=>waitFor("async function(choice){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return Object.values(payload.data?.state?.settings?.categoryIcons||{}).includes(choice)}",'persisted icon '+choice,[choice]);
    const revealFinancialAssertions=async()=>{
      await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length>0)}",'actual shared privacy control');
      assert(await c!.call<boolean>("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length>0);if(!(b instanceof HTMLButtonElement))return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'Explicit reveal for actual financial assertions.');
      await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length>0&&node.getAttribute('aria-pressed')==='true')}",'actual revealed financial assertions');
    };
    const search=async(value:string)=>setByLabel('Αναζήτηση συναλλαγών',value);
    // Legacy fixture is dated October 2026. Search honors selected reporting
    // month, whereas modern Quick Entry uses today's actual month.
    const readPeriod=()=>c!.call<string>("function(){return document.querySelector('.period-control>span:not(.app-tooltip)')?.textContent?.trim()||''}");
    const selectPeriod=async(label:string,direction:'previous'|'next')=>{
      for(let step=0;step<120;step++){
        const current=await readPeriod();
        assert(Boolean(current),'Reporting month selector is missing.');
        if(current===label)return;
        const moved=await c!.call<boolean>("function(direction){const wanted=direction==='previous'?'Προηγούμενος μήνας':'Επόμενος μήνας';const button=[...document.querySelectorAll('.period-control button')].find(node=>node.getAttribute('aria-label')?.startsWith(wanted));if(!(button instanceof HTMLButtonElement)||button.disabled)return false;button.click();return true}",[direction]);
        assert(moved,'Could not navigate reporting month from '+current+' to '+label);
        await waitFor("function(previous){return (document.querySelector('.period-control>span:not(.app-tooltip)')?.textContent?.trim()||'')!==previous}",'reporting period navigation',[current]);
      }
      throw new Error('Could not reach reporting month '+label+' within 120 calendar steps');
    };
    const seedPeriod=(()=>{const label=new Intl.DateTimeFormat('el-GR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date('2026-10-01T00:00:00.000Z'));return label.charAt(0).toUpperCase()+label.slice(1)})();
    const waitApiEvent=async(note:string,present:boolean)=>waitFor("async function(note,present){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const exists=(payload.data?.state?.events||[]).some(item=>item.note===note);return present?exists:!exists}",'persisted event '+note,[note,present]);
    const waitApiEventKind=async(note:string,kind:string)=>waitFor("async function(note,kind){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.events||[]).some(item=>item.note===note&&item.kind===kind)}",'persisted '+kind+' event '+note,[note,kind]);
    const waitAttentionDecision=async(id:string,status:string|null)=>waitFor("async function(id,status){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const decision=payload.data?.state?.attentionDecisions?.[id];return status===null?!decision:decision?.status===status}",status===null?'cleared attention decision '+id:'persisted '+status+' attention decision '+id,[id,status]);
    const openQuickEntry=async()=>{const opened=await c!.call<boolean>("function(){const button=[...document.querySelectorAll('[data-global-quick-entry]')].find(node=>node.getClientRects().length>0);if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(opened,'Global Quick Entry is not visible.');await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))}",'Quick Entry')};
    const submitQuickEntry=async()=>{await clickText('.quick-modal footer button','Καταχώριση');await waitFor("function(){return !document.querySelector('.quick-modal')}",'Quick Entry close')};
    const expandAttentionGroups=async()=>{await c!.call("function(){for(const button of document.querySelectorAll('.attention-approved-group-link'))if((button.textContent||'').includes('Προβολή όλων'))button.click();return true}");await sleep(80)};
    const waitLegacy=async(text:string,deleted:boolean)=>waitFor("async function(text,deleted){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const overrides=JSON.stringify(payload.data?.state?.overrides||{});const tombstones=JSON.stringify(payload.data?.state?.deleted||[]);return overrides.includes(text)&&(deleted?tombstones.includes('qa-seed-income'):!tombstones.includes('qa-seed-income'))}",'persisted legacy state',[text,deleted]);
    const waitCreditState=async(paid:boolean)=>waitFor("async function(paid){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const events=payload.data?.state?.events||[];const purchase=events.find(item=>item.kind==='card_purchase'&&item.cardId==='qa-credit-card'&&item.note==='Real Browser Credit Purchase');if(!purchase?.statementId)return false;const payment=events.find(item=>item.kind==='card_payment'&&item.cardId==='qa-credit-card'&&item.statementId===purchase.statementId);return paid?Boolean(payment):!payment}",paid?'persisted credit payment':'persisted credit purchase',[paid]);
    const installDownloadObserver=async()=>assert(await c!.call<boolean>("function(){globalThis.__myfinhubQaDownloads=[];const observer=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLAnchorElement&&node.download)globalThis.__myfinhubQaDownloads.push(node.download)});observer.observe(document.body,{childList:true,subtree:true});globalThis.__myfinhubQaDownloadObserver=observer;return true}"),'Download observer could not be installed.');
    const importFile=async(mode:'invalid'|'valid')=>{const ok=await c!.call<boolean>("async function(mode){const input=document.querySelector('.settings-data-import-card input[type=file]');if(!(input instanceof HTMLInputElement))return false;let data;if(mode==='invalid'){data={app:'RheomIQ',schemaVersion:3}}else{const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();data=structuredClone(payload.data);data.updatedAt=new Date().toISOString();data.state.settings={...data.state.settings,accountNames:{...(data.state.settings?.accountNames||{}),'qa-cash':'Imported QA Cash'}}}const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(data)],mode+'.json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[mode]);assert(ok,'Data import file could not be attached.')};
    const currentRevision=()=>c!.call<string>("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return '';const payload=await response.json();return String(payload.revision||'')}");
    const waitStateText=async(value:string,present=true)=>waitFor("async function(value,present){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const exists=JSON.stringify(payload.data?.state||{}).includes(value);return present?exists:!exists}",present?'persisted state '+value:'removed state '+value,[value,present]);
    const waitRecurringStatus=async(name:string,status:string)=>waitFor("async function(name,status){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.recurringCustom||[]).some(item=>item.name===name&&(item.status|| (item.active?'active':'stopped'))===status)}",'recurring '+name+' '+status,[name,status]);
    const waitScheduledStatus=async(note:string,status:string)=>waitFor("async function(note,status){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.scheduled||[]).some(item=>item.note===note&&item.status===status)}",'scheduled '+note+' '+status,[note,status]);
    const waitBudgetAmount=async(amount:number)=>waitFor("async function(amount){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.budgets||[]).some(item=>item.scope==='overall'&&Number(item.amount)===amount)}",'overall budget '+amount,[amount]);
    const waitRule=async(name:string)=>waitFor("async function(name){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.transactionRules||[]).some(item=>item.name===name&&item.enabled!==false)}",'rule '+name,[name]);
    const waitApiEventCategory=async(note:string,category:string)=>waitFor("async function(note,category){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.events||[]).some(item=>item.note===note&&item.category===category)}",'categorized event '+note,[note,category]);
    const shot=async(name:string)=>{const result=await c!.send('Page.captureScreenshot',{format:'png',fromSurface:true});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(result.data,'base64'))};
    // Finance screenshots must show the settled rendered state, not an
    // opacity/transformation intermediate from the route or modal entrance.
    const settledIntentShot=async(name:string,modal:boolean)=>{
      await waitFor("function(modal){const root=modal?document.querySelector('.quick-modal'):document.querySelector('#main-workspace');if(!(root instanceof HTMLElement)||!root.getClientRects().length)return false;if(!modal&&document.querySelector('.quick-modal'))return false;for(let node=root;node;node=node.parentElement){if(Number(getComputedStyle(node).opacity)<.995||node.getAnimations().some(animation=>animation.playState==='running'&&Number.isFinite(animation.effect?.getComputedTiming().endTime)))return false}const items=modal?[...root.querySelectorAll('header,.entry-body,footer')]:[root.firstElementChild,...root.querySelectorAll('.transactions-approved-table tbody tr')].filter(Boolean);return items.length>0&&items.every(node=>Number(getComputedStyle(node).opacity)>=.995)&&!root.getAnimations({subtree:true}).some(animation=>animation.playState==='running'&&Number.isFinite(animation.effect?.getComputedTiming().endTime))}",name+' visually settled',[modal]);
      await shot(name);
    };

    console.log('[real-browser] stage login');
    const loginUrl=origin+'/#/transactions';
    const navigateLogin=async()=>{
      const navigation=await c!.send('Page.navigate',{url:loginUrl});
      if(navigation.errorText)throw new Error('Real browser login navigation failed: '+navigation.errorText);
    };
    // Explicitly navigate the CDP tab; reloading an about:blank bootstrap tab
    // cannot reach login and hides real app/transport failures.
    await navigateLogin();
    try{
      await waitFor("function(){return location.protocol!=='about:'&&Boolean(document.querySelector('#login-title'))}",'login screen');
    }catch(error){
      const state=await c.call("function(){return {url:location.href,ready:document.readyState,path:location.pathname,hash:location.hash,title:document.title,login:Boolean(document.querySelector('#login-title')),mfa:Boolean(document.querySelector('#mfa-title')),workspace:Boolean(document.querySelector('#main-workspace'))}}").catch(()=>null);
      console.warn('[real-browser] initial login paint unavailable; bounded explicit-navigation retry',JSON.stringify({page:state,apiResponses:apiResponses.slice(-8),runtimeExceptionCount:runtimeErrors.length,reason:error instanceof Error?error.message:String(error)}));
      try{await shot('login-bootstrap-first-paint')}catch{}
      await navigateLogin();
      await waitFor("function(){return location.protocol!=='about:'&&Boolean(document.querySelector('#login-title'))}",'login screen after navigation retry');
    }
    await setSelector('#login-email',email);await setSelector('#login-password',password);await clickText('.login-submit','Σύνδεση');
    await waitFor("function(){return document.querySelector('#mfa-title')?.textContent==='Επαλήθευση'}",'MFA challenge');
    // The owner-approved TOTP auto-check starts on the sixth digit, no submit button.
    await setSelector('#mfa-code',await nextTotp());
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγ')}",'transactions workspace');await revealFinancialAssertions();

    console.log('[real-browser] stage modern-create-reload');
    const opened=await c.call<boolean>("function(){const button=[...document.querySelectorAll('[data-global-quick-entry]')].find(node=>node.getClientRects().length>0);if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(opened,'Global Quick Entry is not visible.');
    await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))}",'Quick Entry');
    await clickText('.generic-kind-grid button','Έξοδο');await setByLabel('Ποσό','12.34');await setByLabel('Σχόλιο','Real Browser Expense');await clickText('.quick-modal footer button','Καταχώριση');
    await waitFor("function(){return !document.querySelector('.quick-modal')}",'Quick Entry close');await waitApiEvent('Real Browser Expense',true);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after create');await revealFinancialAssertions();await search('Real Browser Expense');
    await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Real Browser Expense'))}",'persisted modern row');

    console.log('[real-browser] stage quick-entry-intent-matrix-reload');
    const addQuickIntent=async(label:string,note:string,kind:string,amount:string|null,configure?:()=>Promise<void>)=>{await openQuickEntry();await clickText('.generic-kind-grid button',label);if(amount!==null)await setByLabel('Ποσό',amount);if(configure)await configure();await setByLabel('Σχόλιο',note);await submitQuickEntry();await waitApiEventKind(note,kind)};
    await addQuickIntent('Έσοδο','Real Browser Quick Income','income','21.10');
    await addQuickIntent('Μεταφορά','Real Browser Quick Transfer','transfer','5.10',async()=>{await selectOwnedOption('Από','Synthetic QA Bank Account');await selectOwnedOption('Προς','Synthetic QA Savings')});
    await addQuickIntent('Ανάληψη','Real Browser Quick Withdrawal','withdrawal','6.20',async()=>{
      // The isolated fixture deliberately defaults expenses to its cash wallet.
      // A withdrawal must default to bank→cash without manual correction.
      const pair=await c!.call<string[]>("function(){return ['Από','Προς'].map(label=>[...document.querySelectorAll('.quick-modal label')].find(row=>row.querySelector(':scope > span')?.textContent===label)?.querySelector('input[role=combobox]')?.value||'')}");
      assert(pair[0]==='Synthetic QA Bank Account'&&pair[1]==='Local Real Stack QA','Withdrawal defaults must use bank-to-cash roles, not the expense default.');
      for(const [label,expected] of [['Από','Synthetic QA Bank Account'],['Προς','Local Real Stack QA']]){
        const opened=await c!.call<boolean>("function(label){const input=[...document.querySelectorAll('.quick-modal label')].find(row=>row.querySelector(':scope > span')?.textContent===label)?.querySelector('input[role=combobox]');if(!(input instanceof HTMLInputElement))return false;input.click();return true}",[label]);
        assert(opened,'Withdrawal selector missing '+label);
        await waitFor("function(){return Boolean(document.querySelector('.owned-select-popover [role=option]'))}",'withdrawal role-filtered options');
        const options=await c!.call<string[]>("function(){return [...document.querySelectorAll('.owned-select-popover [role=option]:not(:disabled)')].map(node=>node.textContent?.trim()||'')}");
        assert(options.includes(expected)&&!options.includes('Synthetic QA Savings')&&!options.includes(label==='Από'?'Local Real Stack QA':'Synthetic QA Bank Account'),'Withdrawal exposes an incompatible account role.');
        await clickText('.owned-select-popover button[role=option]',expected);
        await waitFor("function(){return !document.querySelector('.owned-select-popover')}",'withdrawal role selector close');
      }
      await settledIntentShot('quick-entry-withdrawal-bank-to-cash',true);
    });
    await addQuickIntent('Αποταμίευση','Real Browser Quick Saving','saving_cash_offset','7.30',async()=>{await selectOwnedOption('Από','Synthetic QA Bank Account');await selectOwnedOption('Προς','Synthetic QA Savings')});
    await addQuickIntent('Επιστροφή','Real Browser Quick Refund','refund','8.40');
    await addQuickIntent('Διόρθωση','Real Browser Quick Reconciliation','reconciliation',null,async()=>{
      await selectOwnedOption('Λογαριασμός','Synthetic QA Bank Account');
      await setByLabel('Επαληθευμένο υπόλοιπο στη συγκεκριμένη ημερομηνία','123.45');
      await waitFor("function(){const modal=document.querySelector('.quick-modal');const row=[...modal?.querySelectorAll('label')||[]].find(node=>(node.querySelector(':scope > span')?.textContent||'').trim()==='Λογαριασμός');return row?.querySelector('input[role=combobox]')?.value==='Synthetic QA Bank Account'}",'reconciliation bank selected after editing verified balance');
      // Verify that the real browser cannot persist a correction silently.
      const review=await c!.call<boolean>("function(){const modal=document.querySelector('.quick-modal');if(!modal)return false;const candidates=[...modal.querySelectorAll('[aria-label]')].some(node=>node.getAttribute('aria-label')==='Κινήσεις προς σύγκριση');return Boolean(candidates&&modal.querySelector('.reconcile-preview')?.textContent?.includes('Υπολογισμένο υπόλοιπο στις')&&modal.querySelector('input[type=checkbox]'))}");
      assert(review,'Reconciliation must compare dated canonical movements and require owner review.');
      await clickText('.quick-modal footer button','Καταχώριση');
      await waitFor("function(){return (document.querySelector('#quick-add-error')?.textContent||'').includes('Επιβεβαίωσε')}",'unconfirmed reconciliation must fail closed');
      assert(Boolean(await c!.call("function(){return Boolean(document.querySelector('.quick-modal'))}")),'Unconfirmed bank correction unexpectedly closed the real editor.');
      const confirmed=await c!.call<boolean>("function(){const checkbox=document.querySelector('.quick-modal input[type=checkbox]');if(!(checkbox instanceof HTMLInputElement))return false;checkbox.click();return checkbox.checked}");
      assert(confirmed,'Real owner review checkbox could not be confirmed.');
      await waitFor("function(){return !document.querySelector('.quick-modal #quick-add-error')}",'confirmed reconciliation create clears stale confirmation error');
      await waitFor("function(){const modal=document.querySelector('.quick-modal');const row=[...modal?.querySelectorAll('label')||[]].find(node=>(node.querySelector(':scope > span')?.textContent||'').trim()==='Λογαριασμός');return row?.querySelector('input[role=combobox]')?.value==='Synthetic QA Bank Account'&&Boolean(modal?.querySelector('input[type=checkbox]:checked'))}",'reconciliation confirmed on intended bank before write');
      await settledIntentShot('quick-entry-bank-reconciliation-create',true);
    });
    const originalCorrectionData=await c!.call<FinanceData|null>("async function(){const response=await fetch('/api/data',{cache:'no-store'});return response.ok?(await response.json()).data:null}");
    assert(originalCorrectionData,'Original reconciliation readback unavailable.');
    const originalCorrectionMatches=(originalCorrectionData.state.events??[]).filter(event=>event.note==='Real Browser Quick Reconciliation');
    const originalCorrection=originalCorrectionMatches[0];
    assert(originalCorrectionMatches.length===1&&originalCorrection.kind==='reconciliation'&&originalCorrection.accountId==='qa-bank-account'
      &&originalCorrection.legs.length===1&&originalCorrection.legs[0].accountId==='qa-bank-account'
      &&moneyToCents(accountBalances(originalCorrectionData,originalCorrection.date)['qa-bank-account'])===12345,
      'Reconciliation create must settle the intended bank to 123.45: '+JSON.stringify({event:originalCorrection,bankBalance:originalCorrection?accountBalances(originalCorrectionData,originalCorrection.date)['qa-bank-account']:null}));
    await addQuickIntent('Σύνθετη αγορά','Real Browser Quick Split','split',null,async()=>{await setByLabel('Περιγραφή μέρους 1','Real Browser Part A');await setByLabel('Ποσό μέρους 1','3.25');await setByLabel('Περιγραφή μέρους 2','Real Browser Part B');await setByLabel('Ποσό μέρους 2','4.75')});
    const quickIntentMatrix=[['Real Browser Quick Income','income'],['Real Browser Quick Transfer','transfer'],['Real Browser Quick Withdrawal','withdrawal'],['Real Browser Quick Saving','saving_cash_offset'],['Real Browser Quick Refund','refund'],['Real Browser Quick Reconciliation','reconciliation'],['Real Browser Quick Split','split']];
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after Quick Entry intent matrix');await revealFinancialAssertions();
    await waitFor("async function(expected){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const events=payload.data?.state?.events||[];return expected.every(([note,kind])=>events.some(item=>item.note===note&&item.kind===kind))}",'persisted Quick Entry intent matrix',[quickIntentMatrix]);
    await search('Real Browser Quick');await waitFor("function(){const text=document.querySelector('#main-workspace')?.textContent||'';return ['Real Browser Quick Income','Real Browser Quick Transfer','Real Browser Quick Withdrawal','Real Browser Quick Saving','Real Browser Quick Refund','Real Browser Quick Reconciliation','Real Browser Quick Split'].every(note=>text.includes(note))}",'Quick Entry intent matrix rows');
    await settledIntentShot('quick-entry-intents-persisted',false);
    console.log('[real-browser] stage withdrawal-edit-exact-legs');
    const withdrawalBefore=await c!.call<{id:string;createdAt:string;date:string;source:string}|null>("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return null;const payload=await response.json();const events=(payload.data?.state?.events||[]).filter(item=>item.note==='Real Browser Quick Withdrawal');const event=events[0];if(events.length!==1||event?.kind!=='withdrawal'||event.amount!==6.2||event.fromAccountId!=='qa-bank-account'||event.toAccountId!=='qa-cash'||event.legs?.length!==2||!event.legs.some(leg=>leg.accountId==='qa-bank-account'&&leg.amount===-6.2)||!event.legs.some(leg=>leg.accountId==='qa-cash'&&leg.amount===6.2))return null;return {id:event.id,createdAt:event.createdAt,date:event.date,source:event.source}}");
    assert(withdrawalBefore,'Persisted withdrawal must have exact bank debit and cash credit.');
    await search('Real Browser Quick Withdrawal');
    await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Real Browser Quick Withdrawal'))}",'withdrawal row');
    const editWithdrawal=await c!.call<boolean>("function(){const row=[...document.querySelectorAll('[data-transaction-source=event]')].find(item=>(item.textContent||'').includes('Real Browser Quick Withdrawal'));const button=row?.querySelector('button[aria-label^=\"Επεξεργασία\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");
    assert(editWithdrawal,'Withdrawal edit action is missing.');
    await waitFor("function(){return document.querySelector('#quick-add-title')?.textContent==='Επεξεργασία κίνησης'}",'withdrawal editor');
    await setByLabel('Ποσό','6.21');
    await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
    await waitFor("function(){return !document.querySelector('.quick-modal')}",'withdrawal edit close');
    await c.send('Page.reload',{ignoreCache:true});
    await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after withdrawal edit');await revealFinancialAssertions();
    await waitFor("async function(before){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const events=(payload.data?.state?.events||[]).filter(item=>item.note==='Real Browser Quick Withdrawal');const event=events[0];return events.length===1&&event?.id===before.id&&event.createdAt===before.createdAt&&event.date===before.date&&event.source===before.source&&event.kind==='withdrawal'&&event.amount===6.21&&event.fromAccountId==='qa-bank-account'&&event.toAccountId==='qa-cash'&&event.legs?.length===2&&event.legs.some(leg=>leg.accountId==='qa-bank-account'&&leg.amount===-6.21)&&event.legs.some(leg=>leg.accountId==='qa-cash'&&leg.amount===6.21)}",'withdrawal same-ID exact legs after edit and reload',[withdrawalBefore]);
    await search('Real Browser Quick Withdrawal');
    await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Real Browser Quick Withdrawal')&&(row.textContent||'').includes('6,21'))}",'edited withdrawal row');
    await settledIntentShot('quick-entry-withdrawal-edit-persisted',false);

    // Reuse the actual create fixtures. Prove the remaining six generic
    // editors on the same real authenticated stack, not a second harness.
    console.log('[real-browser] stage remaining-quick-intent-edit-exact-legs');
    const readIntentData=async()=>{
      const data=await c!.call<FinanceData|null>("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return null;return (await response.json()).data||null}");
      assert(data,'Canonical intent data unavailable.');
      return data;
    };
    const findIntent=(data:FinanceData,note:string)=>{
      const matches=(data.state.events??[]).filter(event=>event.note===note);
      assert(matches.length===1,'Expected exactly one persisted intent: '+note);
      return matches[0];
    };
    type ExpectedLeg=readonly [accountId:string,cents:number];
    const assertIntentLegs=(event:FinanceEvent,amountCents:number,legs:readonly ExpectedLeg[])=>{
      assert(moneyToCents(event.amount)===amountCents&&event.legs.length===legs.length
        &&legs.every(([id,cents])=>event.legs.filter(leg=>leg.accountId===id&&moneyToCents(leg.amount)===cents&&Math.abs(leg.amount*100-cents)<1e-6).length===1),
        'Unexpected persisted amount/account legs for '+event.note+': '+JSON.stringify(event.legs));
    };
    const assertIntentIdentity=(before:FinanceEvent,after:FinanceEvent)=>{
      assert(after.id===before.id&&after.kind===before.kind&&after.createdAt===before.createdAt&&after.date===before.date&&after.source===before.source,
        'Edited intent lost identity/date/source: '+before.note);
    };
    const openIntentEdit=async(before:FinanceEvent)=>{
      await search(before.note);
      const rowPredicate="function(id){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>row.getClientRects().length>0&&row.getAttribute('data-transaction-id')===id)}";
      await waitFor(rowPredicate,before.note+' exact row',[before.id]);
      const opened=await c!.call<boolean>("function(id){const row=[...document.querySelectorAll('.transactions-approved-table [data-transaction-source=event]')].find(item=>item.getClientRects().length>0&&item.getAttribute('data-transaction-id')===id);if(!(row instanceof HTMLElement))return false;row.click();return true}",[before.id]);
      assert(opened,'Missing visible transaction row: '+before.note);
      await waitFor("function(id,note){const row=[...document.querySelectorAll('.transactions-approved-table [data-transaction-id]')].find(item=>item.getAttribute('data-transaction-id')===id);const panel=document.querySelector('.transactions-detail-panel');const edit=panel?.querySelector('button.edit');return row?.getAttribute('aria-selected')==='true'&&panel?.querySelector('.transactions-detail-hero b')?.textContent===note&&Boolean(edit&&edit.getClientRects().length>0&&!edit.closest('[hidden],[inert]'))}",before.note+' visible selected detail editor',[before.id,before.note]);
      await clickText('.transactions-detail-panel button.edit','Επεξεργασία');
      await waitFor("function(){return document.querySelector('#quick-add-title')?.textContent==='Επεξεργασία κίνησης'}",before.note+' editor');
    };
    const saveIntentEdit=async()=>{
      await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
      await waitFor("function(){return !document.querySelector('.quick-modal')}",'durable intent edit close');
    };
    const initialIntents=await readIntentData();
    const beforeIncome=findIntent(initialIntents,'Real Browser Quick Income');
    const beforeTransfer=findIntent(initialIntents,'Real Browser Quick Transfer');
    const beforeSaving=findIntent(initialIntents,'Real Browser Quick Saving');
    const beforeRefund=findIntent(initialIntents,'Real Browser Quick Refund');
    const beforeSplit=findIntent(initialIntents,'Real Browser Quick Split');
    const beforeReconciliation=findIntent(initialIntents,'Real Browser Quick Reconciliation');
    assertIntentLegs(beforeIncome,2110,[['qa-cash',2110]]);
    assertIntentLegs(beforeTransfer,510,[['qa-bank-account',-510],['qa-savings',510]]);
    assertIntentLegs(beforeSaving,730,[['qa-bank-account',-730],['qa-savings',730]]);
    assertIntentLegs(beforeRefund,840,[['qa-cash',840]]);
    assertIntentLegs(beforeSplit,800,[['qa-cash',-800]]);
    assert(beforeIncome.kind==='income'&&beforeIncome.accountId==='qa-cash'&&beforeRefund.kind==='refund'&&beforeRefund.accountId==='qa-cash'
      &&beforeTransfer.kind==='transfer'&&beforeTransfer.fromAccountId==='qa-bank-account'&&beforeTransfer.toAccountId==='qa-savings'
      &&beforeSaving.kind==='saving_cash_offset'&&beforeSaving.fromAccountId==='qa-bank-account'&&beforeSaving.toAccountId==='qa-savings'&&moneyToCents(beforeSaving.savingAmount??0)===730
      &&beforeSplit.kind==='split'&&beforeSplit.accountId==='qa-cash'&&beforeSplit.parts?.length===2
      &&beforeSplit.parts[0].label==='Real Browser Part A'&&moneyToCents(beforeSplit.parts[0].amount)===325
      &&beforeSplit.parts[1].label==='Real Browser Part B'&&moneyToCents(beforeSplit.parts[1].amount)===475,
      'Original generic intent account/part contract differs from the fixture.');
    // The earlier withdrawal edit reduced this day's verified bank balance
    // by exactly one cent. The correction itself has not yet been edited.
    assert(beforeReconciliation.kind==='reconciliation'&&beforeReconciliation.accountId==='qa-bank-account'&&beforeReconciliation.legs.length===1
      &&moneyToCents(accountBalances(initialIntents,beforeReconciliation.date)['qa-bank-account'])===12344,
      'Original reconciliation must preserve the verified as-of balance minus the earlier one-cent withdrawal edit: '+JSON.stringify({event:beforeReconciliation,withdrawalDate:withdrawalBefore.date,bankBalance:accountBalances(initialIntents,beforeReconciliation.date)['qa-bank-account']}));
    assertIntentLegs(beforeReconciliation,Math.abs(moneyToCents(beforeReconciliation.legs[0].amount)),[['qa-bank-account',moneyToCents(beforeReconciliation.legs[0].amount)]]);

    await openIntentEdit(beforeIncome);
    await setByLabel('Ποσό','21.11');await selectOwnedOption('Λογαριασμός','Synthetic QA Bank Account');await saveIntentEdit();
    await openIntentEdit(beforeTransfer);
    await setByLabel('Ποσό','5.11');await selectOwnedOption('Από','Local Real Stack QA');await saveIntentEdit();
    await openIntentEdit(beforeSaving);
    await setByLabel('Ποσό','7.31');await saveIntentEdit();
    await openIntentEdit(beforeRefund);
    await setByLabel('Ποσό','8.41');await saveIntentEdit();
    await openIntentEdit(beforeSplit);
    await setByLabel('Ποσό μέρους 1','3,26');
    await selectOwnedOption('Κατηγορία ή υποκατηγορία μέρους 1','Rule Applied');
    await settledIntentShot('quick-entry-split-shared-edit',true);
    await saveIntentEdit();

    // Reconciliation excludes its original leg, and must require owner
    // confirmation again even though this is an existing event.
    const beforeCorrectionData=await readIntentData();
    const currentBankCents=moneyToCents(accountBalances(beforeCorrectionData,beforeReconciliation.date)['qa-bank-account']);
    const withoutCorrection={...beforeCorrectionData,state:{...beforeCorrectionData.state,events:(beforeCorrectionData.state.events??[]).filter(event=>event.id!==beforeReconciliation.id)}};
    const baseBankCents=moneyToCents(accountBalances(withoutCorrection,beforeReconciliation.date)['qa-bank-account']);
    const correctionTargetCents=12346;
    const correctionDeltaCents=correctionTargetCents-baseBankCents;
    assert(Number.isSafeInteger(correctionDeltaCents)&&correctionDeltaCents!==0,'Synthetic reconciliation needs a nonzero exact adjustment.');
    await openIntentEdit(beforeReconciliation);
    const prefilledBankCents=await c!.call<number>("function(){const label=[...document.querySelectorAll('.quick-modal label')].find(row=>(row.textContent||'').includes('Επαληθευμένο υπόλοιπο στη συγκεκριμένη ημερομηνία'));const field=label?.querySelector('input');return field?Math.round(Number(field.value.replace(',','.'))*100):NaN}");
    assert(prefilledBankCents===currentBankCents,'Reconciliation edit must prefill the current historical as-of balance.');
    const preRejectedRevision=await currentRevision();
    await setByLabel('Επαληθευμένο υπόλοιπο στη συγκεκριμένη ημερομηνία','123.46');
    await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
    await waitFor("function(){return (document.querySelector('#quick-add-error')?.textContent||'').includes('Επιβεβαίωσε')}",'edited reconciliation rejects unconfirmed adjustment');
    assert(await currentRevision()===preRejectedRevision,'Unconfirmed reconciliation edit changed the canonical revision.');
    const confirmedEdit=await c!.call<boolean>("function(){const checkbox=document.querySelector('.quick-modal input[type=checkbox]');if(!(checkbox instanceof HTMLInputElement))return false;checkbox.click();return checkbox.checked}");
    assert(confirmedEdit,'Reconciliation edit confirmation unavailable.');
    await waitFor("function(){return !document.querySelector('.quick-modal #quick-add-error')}",'confirmed reconciliation edit clears stale confirmation error');
    await settledIntentShot('quick-entry-reconciliation-confirmed-edit',true);
    await saveIntentEdit();

    await c.send('Page.reload',{ignoreCache:true});
    await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after remaining six intent edits');await revealFinancialAssertions();
    const editedIntents=await readIntentData();
    const income=findIntent(editedIntents,beforeIncome.note),transfer=findIntent(editedIntents,beforeTransfer.note);
    const saving=findIntent(editedIntents,beforeSaving.note),refund=findIntent(editedIntents,beforeRefund.note);
    const split=findIntent(editedIntents,beforeSplit.note),correction=findIntent(editedIntents,beforeReconciliation.note);
    for(const [before,after] of [[beforeIncome,income],[beforeTransfer,transfer],[beforeSaving,saving],[beforeRefund,refund],[beforeSplit,split],[beforeReconciliation,correction]])assertIntentIdentity(before,after);
    assertIntentLegs(income,2111,[['qa-bank-account',2111]]);
    assertIntentLegs(transfer,511,[['qa-cash',-511],['qa-savings',511]]);
    assertIntentLegs(saving,731,[['qa-bank-account',-731],['qa-savings',731]]);
    assertIntentLegs(refund,841,[['qa-cash',841]]);
    assertIntentLegs(split,801,[['qa-cash',-801]]);
    assertIntentLegs(correction,Math.abs(correctionDeltaCents),[['qa-bank-account',correctionDeltaCents]]);
    assert(income.accountId==='qa-bank-account'&&transfer.fromAccountId==='qa-cash'&&transfer.toAccountId==='qa-savings'
      &&saving.fromAccountId==='qa-bank-account'&&saving.toAccountId==='qa-savings'&&moneyToCents(saving.savingAmount??0)===731&&saving.savingSource===beforeSaving.savingSource
      &&refund.accountId==='qa-cash'&&split.accountId==='qa-cash'&&correction.accountId==='qa-bank-account',
      'Edited generic intent lost its actual account/source/target/result metadata.');
    assert(split.parts?.length===2&&beforeSplit.parts?.length===2
      &&split.parts[0].id===beforeSplit.parts[0].id&&split.parts[0].label===beforeSplit.parts[0].label
      &&split.parts[0].category==='Rule Applied'&&moneyToCents(split.parts[0].amount)===326
      &&split.parts[1].id===beforeSplit.parts[1].id&&split.parts[1].label===beforeSplit.parts[1].label
      &&split.parts[1].category===beforeSplit.parts[1].category&&split.parts[1].subcategory===beforeSplit.parts[1].subcategory
      &&moneyToCents(split.parts[1].amount)===475,
      'Split edit changed an unrelated part or failed to persist exact cents/category.');
    assert(moneyToCents(accountBalances(editedIntents,correction.date)['qa-bank-account'])===correctionTargetCents,
      'Edited reconciliation failed to settle the exact verified as-of bank balance after reload.');
    await search('Real Browser Quick');
    await waitFor("function(expected){const rows=[...document.querySelectorAll('[data-transaction-source=event]')].filter(row=>row.getClientRects().length>0);return expected.every(id=>rows.some(row=>row.getAttribute('data-transaction-id')===id))}",'six same-ID edited intent rows after reload',[[income.id,transfer.id,saving.id,refund.id,split.id,correction.id]]);
    await settledIntentShot('quick-entry-six-edits-persisted',false);

    await search('Real Browser Expense');await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Real Browser Expense'))}",'modern expense row after intent matrix');

    console.log('[real-browser] stage modern-edit-delete-undo');
    const editModern=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-transaction-source=event]')].find(item=>(item.textContent||'').includes('Real Browser Expense'));const button=row?.querySelector('button[aria-label^=\"Επεξεργασία\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(editModern,'Modern edit action is missing.');
    await waitFor("function(){return document.querySelector('#quick-add-title')?.textContent==='Επεξεργασία κίνησης'}",'modern editor');await setByLabel('Ποσό','13.45');await setByLabel('Σχόλιο','Real Browser Expense Edited');await clickText('.quick-modal button','Εφαρμογή αλλαγών');await waitApiEvent('Real Browser Expense Edited',true);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after edit');await revealFinancialAssertions();await search('Real Browser Expense Edited');
    await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Real Browser Expense Edited')&&(row.textContent||'').includes('13,45'))}",'edited modern row');
    const deleteModern=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-transaction-source=event]')].find(item=>(item.textContent||'').includes('Real Browser Expense Edited'));const button=row?.querySelector('button[aria-label^=\"Διαγραφή\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(deleteModern,'Modern delete action is missing.');
    await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'modern delete confirm');await clickText('.app-confirm-dialog button','Διαγραφή');await waitApiEvent('Real Browser Expense Edited',false);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after delete');await revealFinancialAssertions();
    const undoModern=await c.call<boolean>("function(){const button=document.querySelector('button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]');if(!(button instanceof HTMLButtonElement)||button.disabled)return false;button.click();return true}");assert(undoModern,'Durable modern undo is unavailable after reload.');await waitApiEvent('Real Browser Expense Edited',true);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after undo');await revealFinancialAssertions();await search('Real Browser Expense Edited');await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Real Browser Expense Edited'))}",'modern undo persisted');await shot('modern-transaction-persisted');

    console.log('[real-browser] stage legacy-edit-delete-undo');
    const previousPeriod=await readPeriod();
    await selectPeriod(seedPeriod,'previous');
    await search('Synthetic real-stack seed income');await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=legacy]')].some(row=>(row.textContent||'').includes('Synthetic real-stack seed income'))}",'legacy seed row');
    const editLegacy=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-transaction-source=legacy]')].find(item=>(item.textContent||'').includes('Synthetic real-stack seed income'));const button=row?.querySelector('button[aria-label^=\"Επεξεργασία\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(editLegacy,'Legacy edit action is missing.');
    await waitFor("function(){return Boolean(document.querySelector('.legacy-transaction-editor[role=dialog]'))}",'legacy editor');await setByLabel('Ποσό ιστορικής κίνησης','101.25');await setByLabel('Περιγραφή ιστορικής κίνησης','Synthetic real-stack seed income override');await clickText('.legacy-transaction-editor button','Αποθήκευση διόρθωσης');await waitLegacy('Synthetic real-stack seed income override',false);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after legacy edit');await revealFinancialAssertions();await selectPeriod(seedPeriod,'previous');await search('Synthetic real-stack seed income override');await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=legacy][data-legacy-override=true]')].some(row=>(row.textContent||'').includes('Synthetic real-stack seed income override'))}",'legacy override after reload');
    const deleteLegacy=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-transaction-source=legacy]')].find(item=>(item.textContent||'').includes('Synthetic real-stack seed income override'));const button=row?.querySelector('button[aria-label^=\"Διαγραφή\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(deleteLegacy,'Legacy delete action is missing.');
    await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'legacy delete confirm');await clickText('[role=alertdialog] button','Διαγραφή');await waitLegacy('Synthetic real-stack seed income override',true);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after legacy delete');await revealFinancialAssertions();
    const undoLegacy=await c.call<boolean>("function(){const button=document.querySelector('button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]');if(!(button instanceof HTMLButtonElement)||button.disabled)return false;button.click();return true}");assert(undoLegacy,'Durable legacy undo is unavailable after reload.');await waitLegacy('Synthetic real-stack seed income override',false);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after legacy undo');await revealFinancialAssertions();await selectPeriod(seedPeriod,'previous');await search('Synthetic real-stack seed income override');await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=legacy][data-legacy-override=true]')].some(row=>(row.textContent||'').includes('Synthetic real-stack seed income override'))}",'legacy undo persisted');await shot('legacy-transaction-persisted');

    await selectPeriod(previousPeriod,'next');
    console.log('[real-browser] stage credit-purchase-payment-reload');
    await clickText('.sidebar nav button','Πιστωτική');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πιστωτική Κάρτα')}",'credit workspace');
    await clickText('.page-heading .heading-actions button','Νέα αγορά');
    await waitFor("function(){return Boolean(document.querySelector('[aria-labelledby=\"credit-purchase-title\"]'))}",'credit purchase dialog');
    const beforeInvalidCreditPurchase=await currentRevision();
    for(const malformed of ['1e1','0x10','25.501']){
      await setByLabel('Ποσό',malformed);await clickText('.credit-dialog button','Καταχώριση αγοράς');
      await waitFor("function(){return Boolean(document.querySelector('#credit-purchase-error[role=alert]'))&&document.querySelector('.credit-dialog .money-input-control')?.getAttribute('aria-invalid')==='true'}",'invalid direct credit purchase amount');
      assert(await currentRevision()===beforeInvalidCreditPurchase,'Malformed credit purchase changed the canonical revision.');
    }
    await setByLabel('Ποσό','25.50');await setByLabel('Περιγραφή','Real Browser Credit Purchase');await clickText('.credit-dialog button','Καταχώριση αγοράς');
    await waitFor("function(){return !document.querySelector('[aria-labelledby=\"credit-purchase-title\"]')}",'credit purchase close');await waitCreditState(false);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πιστωτική Κάρτα')}",'credit reload after purchase');await revealFinancialAssertions();
    await waitFor("function(){const row=[...document.querySelectorAll('.credit-purchases-table tbody tr')].find(item=>(item.textContent||'').includes('Real Browser Credit Purchase'));const statement=document.querySelector('[data-primary-credit-statement]');return Boolean(row&&(row.textContent||'').includes('25,50')&&statement&&(statement.textContent||'').includes('25,50'))}",'credit purchase + statement after reload');
    await shot('credit-purchase-persisted');

    await clickText('.page-heading .heading-actions button','Αποπληρωμή');
    await waitFor("function(){return (document.querySelector('#context-quick-title')?.textContent||'').includes('Πληρωμή δήλωσης πιστωτικής')}",'credit statement payment');
    await clickText('.contextual-quick-modal button','Επιβεβαίωση πληρωμής');await waitFor("function(){return !document.querySelector('.contextual-quick-modal')}",'credit payment close');await waitCreditState(true);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πιστωτική Κάρτα')}",'credit reload after payment');await revealFinancialAssertions();
    await waitFor("function(){const statement=document.querySelector('[data-primary-credit-statement]');const payment=document.querySelector('.credit-payments-table tbody tr');const used=[...document.querySelectorAll('.credit-card-stage-stats>div')].find(item=>(item.querySelector(':scope>span')?.textContent||'').includes('Χρησιμοποιημένο'));return Boolean(statement&&(statement.textContent||'').includes('Εξοφλημένη')&&payment&&(payment.textContent||'').includes('25,50')&&(used?.textContent||'').includes('0,00'))}",'paid credit state after reload');
    await shot('credit-payment-persisted');

    console.log('[real-browser] stage reports-credit-drillthrough');
    await clickText('.sidebar nav button','Αναφορές');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Αναφορές')}",'reports after credit payment');
    await waitFor("function(){return [...document.querySelectorAll('.report-activity-list>div')].some(row=>(row.textContent||'').includes('Real Browser Credit Purchase'))}",'credit purchase shown in recent Reports');
    const openedCredit=await c.call<boolean>("function(){const row=[...document.querySelectorAll('.report-activity-list>div')].find(node=>(node.textContent||'').includes('Real Browser Credit Purchase'));const button=[...row?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Στην πιστωτική'));button?.click();return Boolean(button)}");
    assert(openedCredit,'Credit purchase must link to the Credit workspace, not hidden Transactions.');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πιστωτική Κάρτα')}",'credit domain from report');
    await waitFor("function(){return [...document.querySelectorAll('.credit-purchases-table tbody tr')].some(row=>(row.textContent||'').includes('Real Browser Credit Purchase'))}",'correct credit card and original purchase in drilldown');
    // AppShell's AnimatePresence route wrapper can still be partly transparent
    // after the Credit DOM and finance rows are complete. Capturing at this
    // stage produces a washed-out false visual regression from Reports.
    await waitFor("function(){const workspace=document.querySelector('#main-workspace');const route=workspace?.firstElementChild;const credit=route?.querySelector('.credit-card-redesign-page');const purchase=credit?.querySelector('.credit-purchases-table tbody tr');if(!(route instanceof HTMLElement)||!(credit instanceof HTMLElement)||!(purchase instanceof HTMLElement)||purchase.getClientRects().length===0)return false;const entranceRunning=route.getAnimations({subtree:true}).some(anim=>anim.playState==='running'&&(anim.animationName==='rh-bank-in'||anim.animationName==='rh-backdrop-in'));return !entranceRunning&&Number(getComputedStyle(route).opacity)>=.995&&Number(getComputedStyle(credit).opacity)>=.995&&Number(getComputedStyle(purchase).opacity)>=.995}",'credit drillthrough route transition and purchase row visually settled');
    await shot('reports-credit-drillthrough');

    console.log('[real-browser] stage savings-goal-transfer-reload');
    await clickText('.sidebar nav button','Αποταμίευση');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Αποταμίευση')}",'savings workspace');
    await clickText('.savings-goals button','Νέος στόχος');
    await waitFor("function(){return Boolean(document.querySelector('#savings-goal-editor-title'))}",'savings goal editor');
    await setByLabel('Όνομα στόχου','Real Browser Savings Goal');await setByLabel('Στόχος ποσού','250');await clickText('.savings-dialog button','Αποθήκευση στόχου');
    await waitStateText('Real Browser Savings Goal');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Αποταμίευση')}",'savings reload after goal');await revealFinancialAssertions();
    await waitFor("function(){return document.body.textContent.includes('Real Browser Savings Goal')}",'savings goal after reload');
    await clickText('.savings-action','Μεταφορά στην άκρη');
    await waitFor("function(){return (document.querySelector('#context-quick-title')?.textContent||'').includes('Μεταφορά στην αποταμίευση')}",'savings transfer modal');
    await setByLabel('Ποσό','20');await setByLabel('Σχόλιο','Real Browser Savings Transfer');await clickText('.contextual-quick-modal button','Καταχώριση');
    await waitStateText('Real Browser Savings Transfer');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Αποταμίευση')}",'savings reload after transfer');await revealFinancialAssertions();
    await waitFor("function(){return document.body.textContent.includes('Real Browser Savings Transfer')}",'savings transfer after reload');
    await shot('savings-domain-persisted');

    console.log('[real-browser] stage loan-create-reload');
    await clickText('.sidebar nav button','Δόσεις & Δάνεια');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δόσεις & Δάνεια')}",'loans workspace');
    await clickText('.page-heading button','Νέο');
    await waitFor("function(){return Boolean(document.querySelector('#loan-editor-title'))}",'loan create editor');
    await setByLabel('Όνομα','Real Browser Loan');await setByLabel('Συνολικό ποσό','120');await setByLabel('Αριθμός δόσεων','3');await clickText('.loan-editor-dialog button','Δημιουργία');
    await waitStateText('Real Browser Loan');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δόσεις & Δάνεια')}",'loan reload');await revealFinancialAssertions();
    await waitFor("function(){return [...document.querySelectorAll('.loan-list-row[data-loan-lifecycle=active]')].some(row=>(row.textContent||'').includes('Real Browser Loan'))}",'loan after reload');
    await shot('loan-domain-persisted');

    console.log('[real-browser] stage lending-repayment-reload');
    await clickText('.sidebar nav button','Δανεικά / Οφειλές');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δανεικά / Οφειλές')}",'lending workspace');
    await clickText('.lending-selected-toolbar button','Νέο άτομο');
    await waitFor("function(){return Boolean(document.querySelector('#lending-dialog-title'))}",'lending create editor');
    await setByLabel('Πρόσωπο','Real Browser Person');
    const beforeInvalidLending=await currentRevision();
    for(const malformed of ['1e2','0x20','42.001']){
      await setByLabel('Ποσό',malformed);await clickText('.lending-dialog button','Καταχώριση');
      await waitFor("function(){return Boolean(document.querySelector('#lending-dialog-error[role=alert]'))}",'invalid direct lending amount');
      assert(await currentRevision()===beforeInvalidLending,'Malformed lending amount changed the canonical revision.');
    }
    await setByLabel('Ποσό','42');await setByLabel('Σχόλιο','Real Browser Lending');await clickText('.lending-dialog button','Καταχώριση');
    await waitStateText('Real Browser Lending');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δανεικά / Οφειλές')}",'lending reload after create');await revealFinancialAssertions();
    await waitStateText('Real Browser Lending');
    await clickText('.lending-quick-action.repayment','Νέα επιστροφή');
    await waitFor("function(){return (document.querySelector('#context-quick-title')?.textContent||'').includes('Επιστροφή δανεικών')}",'lending repayment modal');
    await setByLabel('Ποσό','12');await setByLabel('Σχόλιο','Real Browser Repayment');await clickText('.contextual-quick-modal button','Καταχώριση');
    await waitStateText('Real Browser Repayment');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δανεικά / Οφειλές')}",'lending reload after repayment');await revealFinancialAssertions();
    await waitStateText('Real Browser Repayment');
    const revealLending=await c.call<boolean>("function(){const button=document.querySelector('.privacy-toggle');if(!(button instanceof HTMLButtonElement))return false;if(button.getAttribute('aria-pressed')!=='true')button.click();return true}");assert(revealLending,'Lending privacy control is unavailable.');
    await waitFor("function(){return document.body.textContent.includes('Real Browser Person')}",'lending person after reload');
    await shot('lending-domain-persisted');

    console.log('[real-browser] stage recurring-create-pause-reload');
    await clickText('.sidebar nav button','Πάγια');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πάγια')}",'recurring workspace');
    await clickText('.page-heading button','Νέο πάγιο');
    await waitFor("function(){return Boolean(document.querySelector('#recurring-editor-title'))}",'recurring create editor');
    await setByLabel('Όνομα','Real Browser Recurring');await setByLabel('Προκαθορισμένο ποσό','19.90');await clickText('.editor-dialog button','Αποθήκευση');
    await waitRecurringStatus('Real Browser Recurring','active');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πάγια')}",'recurring reload after create');await revealFinancialAssertions();
    await waitFor("function(){return [...document.querySelectorAll('[data-recurring-status=active]')].some(row=>(row.textContent||'').includes('Real Browser Recurring'))}",'recurring after reload');
    const pauseRecurring=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-recurring-status=active]')].find(item=>(item.textContent||'').includes('Real Browser Recurring'));const button=row?.querySelector('button[aria-label^=\"Παύση\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(pauseRecurring,'Recurring pause action is unavailable.');
    await waitRecurringStatus('Real Browser Recurring','paused');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πάγια')}",'recurring reload after pause');await revealFinancialAssertions();
    const openInactive=await c.call<boolean>("function(){const root=document.querySelector('[data-inactive-recurring-history]');if(!(root instanceof HTMLDetailsElement))return false;root.open=true;return true}");assert(openInactive,'Inactive recurring history is unavailable.');
    await waitFor("function(){return [...document.querySelectorAll('[data-recurring-status=paused]')].some(row=>(row.textContent||'').includes('Real Browser Recurring'))}",'paused recurring after reload');
    // A data-complete Recurring route can still be mid-frame in the shared
    // staggered collection entrance. Screenshots must prove painted content,
    // not the transient 0-opacity start of a valid normal-motion animation.
    await waitFor("function(){const root=document.querySelector('.recurring-approved-page');if(!(root instanceof HTMLElement))return false;const items=[...root.querySelectorAll('[data-content-entrance=grid] > *,[data-content-entrance=list] > *,[data-content-entrance=table] > tr')].filter(node=>node.getClientRects().length>0);const running=root.getAnimations({subtree:true}).some(anim=>anim.playState==='running'&&(anim.animationName==='rh-bank-in'||anim.animationName==='rh-backdrop-in'));return items.length>=3&&!running&&items.every(node=>Number(getComputedStyle(node).opacity)>=.995)}",'recurring screenshot content entrance visually settled');
    await shot('recurring-domain-persisted');

    console.log('[real-browser] stage recurring-pay-edit-linked-reload');
    const resumeRecurring=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-recurring-status=paused]')].find(item=>(item.textContent||'').includes('Real Browser Recurring'));const button=row?.querySelector('button[aria-label^=\"Ενεργοποίηση\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");
    assert(resumeRecurring,'Paused recurring must be restorable before recording a real payment.');
    await waitRecurringStatus('Real Browser Recurring','active');
    await waitFor("function(){return [...document.querySelectorAll('[data-recurring-status=active]')].some(row=>(row.textContent||'').includes('Real Browser Recurring'))}",'active recurring after restore');
    const ownPay=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-recurring-status=active]')].find(item=>(item.textContent||'').includes('Real Browser Recurring'));const button=row?.querySelector('button[aria-label^=\"Πληρωμή\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");
    assert(ownPay,'Real recurring payment must originate from its dedicated page.');
    await waitFor("function(){return Boolean(document.querySelector('.contextual-quick-modal'))}",'real recurring contextual payment');
    await clickText('.contextual-quick-modal button','Επιβεβαίωση πληρωμής');
    await waitFor("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const row=(payload.data?.state?.recurringCustom||[]).find(item=>item.name==='Real Browser Recurring');return Boolean(row&&(payload.data?.state?.events||[]).some(event=>event.recurringId===row.id&&event.kind==='expense'&&event.note==='Πληρωμή: Real Browser Recurring'))}",'persisted genuine linked recurring payment');
    await clickText('.sidebar nav button','Συναλλαγές');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')}",'transactions owns linked edit');
    await search('Πληρωμή: Real Browser Recurring');
    await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Πληρωμή: Real Browser Recurring'))}",'linked recurring transaction visible');
    const editPaidRecurring=await c.call<boolean>("function(){const row=[...document.querySelectorAll('[data-transaction-source=event]')].find(item=>(item.textContent||'').includes('Πληρωμή: Real Browser Recurring'));const button=row?.querySelector('button[aria-label^=\"Επεξεργασία\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");
    assert(editPaidRecurring,'Linked recurring transaction is editable in Transactions.');
    await waitFor("function(){return Boolean(document.querySelector('[data-linked-recurring-payment]'))}",'recurring provenance disclosure');
    assert(await c.call<boolean>("function(){return !document.querySelector('.generic-kind-grid')&&Boolean(document.querySelector('[data-linked-recurring-payment]'))}"),'linked recurring payment cannot silently change economic kind');
    await setByLabel('Ποσό','21.45');
    await setByLabel('Σχόλιο','Real Browser Recurring Payment Edited');
    await clickText('.quick-modal button','Εφαρμογή αλλαγών');
    await waitFor("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const recurring=(payload.data?.state?.recurringCustom||[]).find(item=>item.name==='Real Browser Recurring');const events=(payload.data?.state?.events||[]).filter(event=>event.recurringId===recurring?.id&&event.kind==='expense');return Boolean(recurring&&events.length===1&&events[0].note==='Real Browser Recurring Payment Edited'&&Math.abs(events[0].amount-21.45)<0.001)}",'edited linked recurring payment keeps exact owner ID and no duplicate');
    await c.send('Page.reload',{ignoreCache:true});
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')}",'reload after linked recurring edit');await revealFinancialAssertions();
    await waitFor("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const recurring=(payload.data?.state?.recurringCustom||[]).find(item=>item.name==='Real Browser Recurring');return Boolean(recurring&&(payload.data?.state?.events||[]).some(event=>event.recurringId===recurring.id&&event.note==='Real Browser Recurring Payment Edited'))}",'linked payment survives real DB reload');
    await shot('recurring-payment-linked-edit-persisted');

    console.log('[real-browser] stage planning-create-complete-reload');
    await clickText('.sidebar nav button','Προγραμματισμός');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning workspace');
    await clickText('#main-workspace button','Νέα προγραμματισμένη');
    await waitFor("function(){return Boolean(document.querySelector('.planning-editor[role=dialog]'))}",'planning editor');
    await setByLabel('Ποσό','33.30');await setByLabel('Περιγραφή','Real Browser Scheduled');await clickText('.planning-editor button','Προσθήκη στο πρόγραμμα');
    await waitScheduledStatus('Real Browser Scheduled','pending');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning reload after create');await revealFinancialAssertions();
    await waitFor("function(){return [...document.querySelectorAll('.scheduled-row')].some(row=>(row.textContent||'').includes('Real Browser Scheduled'))}",'scheduled row after reload');

    console.log('[real-browser] stage attention-decisions-reload');
    await clickText('#main-workspace button','Νέα προγραμματισμένη');await waitFor("function(){return Boolean(document.querySelector('.planning-editor[role=dialog]'))}",'attention dismiss scheduled editor');
    const attentionDismissDue=await chooseOwnedDateOffset('Προγραμματισμένη ημερομηνία',4);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(attentionDismissDue),'Owned date selector did not return a canonical Attention date.');
    await setByLabel('Ποσό','8.80');await setByLabel('Περιγραφή','Real Browser Attention Dismiss');await clickText('.planning-editor button','Προσθήκη στο πρόγραμμα');
    await waitScheduledStatus('Real Browser Attention Dismiss','pending');
    await clickText('.sidebar nav button','Έλεγχος');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Έλεγχος')}",'Attention workspace');await expandAttentionGroups();
    const snoozedAttentionId=await c.call<string>("function(note){const row=[...document.querySelectorAll('.attention-row')].find(item=>(item.textContent||'').includes(note));const button=[...row?.querySelectorAll('button[aria-label]')||[]].find(item=>(item.getAttribute('aria-label')||'').startsWith('Αναβολή'));if(!(button instanceof HTMLElement))return '';button.click();return row?.getAttribute('data-attention-id')||''}",['Real Browser Scheduled']);assert(Boolean(snoozedAttentionId),'Scheduled Attention snooze action is unavailable.');
    await waitAttentionDecision(snoozedAttentionId,'snoozed');await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Έλεγχος')}",'Attention reload after snooze');await revealFinancialAssertions();
    await waitFor("function(id){return !document.querySelector(`[data-attention-id=\"${id}\"]`)}",'snoozed Attention row hidden after reload',[snoozedAttentionId]);
    const undoSnooze=await c.call<boolean>("function(){const button=document.querySelector('button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]');if(!(button instanceof HTMLButtonElement)||button.disabled)return false;button.click();return true}");assert(undoSnooze,'Durable Attention snooze undo is unavailable after reload.');await waitAttentionDecision(snoozedAttentionId,null);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Έλεγχος')}",'Attention reload after snooze undo');await revealFinancialAssertions();await expandAttentionGroups();
    await waitFor("function(id){return Boolean(document.querySelector(`[data-attention-id=\"${id}\"]`))}",'Attention row restored after durable undo',[snoozedAttentionId]);
    const dismissedAttentionId=await c.call<string>("function(note){const row=[...document.querySelectorAll('.attention-row')].find(item=>(item.textContent||'').includes(note));const button=[...row?.querySelectorAll('button[aria-label]')||[]].find(item=>(item.getAttribute('aria-label')||'').startsWith('Απόκρυψη'));if(!(button instanceof HTMLElement))return '';button.click();return row?.getAttribute('data-attention-id')||''}",['Real Browser Attention Dismiss']);assert(Boolean(dismissedAttentionId),'Dismissible future Attention action is unavailable.');
    await waitAttentionDecision(dismissedAttentionId,'dismissed');await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Έλεγχος')}",'Attention reload after dismiss');await revealFinancialAssertions();
    await waitFor("function(id){return !document.querySelector(`[data-attention-id=\"${id}\"]`)}",'dismissed Attention row hidden after reload',[dismissedAttentionId]);await shot('attention-decisions-persisted');
    await clickText('.sidebar nav button','Προγραμματισμός');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'Planning after Attention decisions');
    await waitFor("function(){return [...document.querySelectorAll('.scheduled-row')].some(row=>(row.textContent||'').includes('Real Browser Scheduled'))}",'scheduled row restored for completion');
    const completeScheduled=await c.call<boolean>("function(){const row=[...document.querySelectorAll('.scheduled-row')].find(item=>(item.textContent||'').includes('Real Browser Scheduled'));const button=[...row?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Ολοκλήρωση'));if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(completeScheduled,'Scheduled completion action is unavailable.');
    await waitFor("function(){return Boolean(document.querySelector('.completion-dialog'))}",'scheduled completion dialog');
    await setByLabel('Πραγματικό ποσό','30');await clickText('.completion-dialog button','Καταχώριση πραγματικής κίνησης');
    await waitScheduledStatus('Real Browser Scheduled','completed');await waitApiEvent('Real Browser Scheduled',true);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning reload after completion');await revealFinancialAssertions();
    await waitFor("function(){return [...document.querySelectorAll('.scheduled-history-list>div')].some(row=>(row.textContent||'').includes('Real Browser Scheduled')&&(row.textContent||'').includes('Ολοκληρώθηκε'))}",'completed schedule after reload');
    await shot('planning-domain-persisted');

    console.log('[real-browser] stage budget-create-reload');
    await clickText('.sidebar nav button','Αναφορές');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Αναφορές')}",'reports workspace for budget');
    await waitFor("function(){return Boolean(document.querySelector('#report-budgets>summary'))}",'budget management disclosure');
    const budgetDisclosure=await c.call<boolean>("function(){const details=document.querySelector('#report-budgets');const summary=details?.querySelector(':scope > summary');if(!(details instanceof HTMLDetailsElement)||!(summary instanceof HTMLElement)||!summary.getClientRects().length)return false;if(!details.open){summary.focus();if(document.activeElement!==summary)return false;summary.click()}return details.open}");
    assert(budgetDisclosure,'Budget management disclosure must open before interacting with its controls.');
    await waitFor("function(){const details=document.querySelector('#report-budgets');const input=details?.querySelector('.budget-editor-grid input[role=combobox]');return Boolean(details?.open&&input?.getClientRects().length&&!input.closest('details:not([open])')&&!input.disabled)}",'visible budget editor');
    await selectOwnedOption('Τύπος ορίου','Συνολικό όριο');await setByLabel('Όριο €','777');await setByLabel('Προειδοποίηση %','80');await clickText('[data-budget-management] button','Αποθήκευση προϋπολογισμού');
    await waitBudgetAmount(777);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Αναφορές')}",'reports reload after budget');await revealFinancialAssertions();
    await waitFor("function(){return [...document.querySelectorAll('.budget-setting-row')].some(row=>(row.textContent||'').includes('Συνολικό όριο')&&(row.textContent||'').includes('777'))}",'budget after reload');
    await shot('budget-domain-persisted');

    console.log('[real-browser] stage rule-create-apply-reload');
    await clickText('.sidebar nav button','Ρυθμίσεις');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings workspace for rules');
    // This proof runs against the disposable real-stack fixture, not the
    // resetting qa.html seed. Wait for server readback before reloading.
    const oldTextSize=await c.call<string>("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)throw Error('settings readback failed');const payload=await response.json();return payload.data?.state?.settings?.textSize??'normal'}");
    assert(['compact','normal','large'].includes(oldTextSize),'unexpected persisted text size');
    const oldTheme=await c.call<string>("function(){return localStorage.getItem('myfinhub.theme')||'system'}");
    assert(['system','light','dark'].includes(oldTheme),'unexpected persisted theme');
    const nextTextSize=oldTextSize==='large'?'normal':'large';
    const chooseSize=async(size:string)=>{
      const label=size==='large'?'Μεγάλο':size==='compact'?'Συμπαγές':'Κανονικό';
      await clickText('[role=radiogroup][aria-label="Μέγεθος κειμένου"] button',label);
      await waitFor("async function(size){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.settings?.textSize??'normal')===size&&document.documentElement.dataset.textSize===size}",'durable text-size '+size,[size]);
    };
    const nextTheme=oldTheme==='dark'?'light':'dark';
    const chooseTheme=async(theme:string)=>{
      const label=theme==='dark'?'Σκούρο':theme==='light'?'Φωτεινό':'Σύστημα';
      await clickText('[role=radiogroup][aria-label="Θέμα εμφάνισης"] button',label);
      await waitFor("function(theme){return document.documentElement.dataset.themePreference===theme&&localStorage.getItem('myfinhub.theme')===theme}",'local theme '+theme,[theme]);
    };
    await chooseSize(nextTextSize);await chooseTheme(nextTheme);
    const previousDocument=await c.call<number>("function(){return performance.timeOrigin}");
    assert(Number.isFinite(previousDocument),'Missing document identity before readability reload.');
    await c.send('Page.reload',{ignoreCache:true});
    try{
      await waitFor(readabilityReloadProbe,'readability preferences survive authenticated reload',[nextTextSize,nextTheme,previousDocument,origin]);
    }catch(error){
      // Capture bounded diagnostic evidence, then preserve the original failed
      // assertion. Never repeat the reload, reapply preferences or retry writes.
      const diagnostic=await c.call(`function(previousDocument,expectedOrigin){const root=document.documentElement;return {newDocument:performance.timeOrigin!==previousDocument,expectedOrigin:location.origin===expectedOrigin,readyState:document.readyState,hasRoot:Boolean(root),hasWorkspace:Boolean(document.querySelector('#main-workspace')),hasLogin:Boolean(document.querySelector('#login-title')),hasReadabilityControls:Boolean(document.querySelector('[aria-label="Μέγεθος κειμένου"]'))}}`,[previousDocument,origin]).catch(()=>null);
      console.warn('[real-browser] readability reload diagnostic',JSON.stringify({kind:safeCdpFailureKind(error instanceof Error?error.cause:undefined),page:diagnostic}));
      try{await shot('settings-readability-reload-failure')}catch{}
      throw error;
    }
    await shot('settings-readability-persisted');
    await chooseSize(oldTextSize);await chooseTheme(oldTheme);
    await clickText('.settings-tablist button','Κανόνες');await waitFor("function(){return Boolean(document.querySelector('[data-rules-workspace]'))}",'rules workspace');
    await clickText('[data-rules-workspace] button','Νέος κανόνας');await waitFor("function(){return Boolean(document.querySelector('[data-rule-editor]'))}",'rule editor');
    await setByLabel('Όνομα αυτοματισμού','Real Browser Rule');await setByLabel('Κείμενο περιγραφής','Real Browser Rule Match');await selectOwnedOption('Κατηγορία / υποκατηγορία','Rule Applied');
    await selectOwnedOption('Πότε να λειτουργεί','Καταχώριση και εισαγωγή');
    await clickText('[data-rule-editor] button','Δημιουργία κανόνα');
    await waitRule('Real Browser Rule');
    await waitFor("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.transactionRules||[]).some(item=>item.name==='Real Browser Rule'&&JSON.stringify(item.scopes)===JSON.stringify(['manual','imported']))}",'dual-scope rule persisted in owner+AAL2 FinanceData');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings reload after rule');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Κανόνες');await waitFor("function(){return [...document.querySelectorAll('.rule-settings-list article')].some(row=>(row.textContent||'').includes('Real Browser Rule'))}",'rule after reload');
    const editPersistedRule=await c.call<boolean>("function(){const button=document.querySelector('button[aria-label=\"Επεξεργασία αυτοματισμού Real Browser Rule\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");
    assert(editPersistedRule,'Reloaded Rules editor is reachable');
    await waitFor("function(){const root=document.querySelector('[data-rule-editor]');if(!root)return false;const row=[...root.querySelectorAll('label')].find(node=>(node.querySelector(':scope > span')?.textContent||'').includes('Πότε να λειτουργεί'));return row?.querySelector('input[role=combobox]')?.value==='Καταχώριση και εισαγωγή'}",'dual scopes retained after hard reload');
    await setByLabel('Όνομα αυτοματισμού','Real Browser Rule Edited');
    await clickText('[data-rule-editor] button','Αποθήκευση αλλαγών');
    await waitFor("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return (payload.data?.state?.transactionRules||[]).some(item=>item.name==='Real Browser Rule Edited'&&JSON.stringify(item.scopes)===JSON.stringify(['manual','imported']))}",'unrelated rule edit retains the dual-scope persisted contract');
    await c.send('Page.reload',{ignoreCache:true});
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'Settings after dual-scope edit reload');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Κανόνες');
    await waitFor("function(){return [...document.querySelectorAll('.rule-settings-list article')].some(row=>(row.textContent||'').includes('Real Browser Rule Edited')&&(row.textContent||'').includes('χειροκίνητη καταχώριση')&&(row.textContent||'').includes('εισαγωγή'))}",'two scope labels present after second reload');
    await shot('rule-two-scope-edit-persisted');
    await clickText('.sidebar nav button','Συναλλαγές');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')}",'transactions for rule application');
    const openRuleQuick=await c.call<boolean>("function(){const button=document.querySelector('[data-global-quick-entry]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(openRuleQuick,'Global Quick Entry is unavailable for rule application.');
    await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))}",'rule Quick Entry');
    await setByLabel('Ποσό','7.77');await setByLabel('Σχόλιο','Real Browser Rule Match');await clickText('.quick-modal button','Καταχώριση');
    await waitApiEventCategory('Real Browser Rule Match','Rule Applied');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')}",'transactions reload after rule match');await revealFinancialAssertions();await search('Real Browser Rule Match');
    await waitFor("function(){return [...document.querySelectorAll('[data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Real Browser Rule Match')&&(row.textContent||'').includes('Rule Applied'))}",'rule-applied transaction after reload');
    await shot('rule-domain-persisted');

    console.log('[real-browser] stage rule-delete-durable-reload');
    await clickText('.sidebar nav button','Ρυθμίσεις');
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'Settings for durable rule deletion');
    await clickText('.settings-tablist button','Κανόνες');
    await waitFor("function(){return [...document.querySelectorAll('.rule-settings-list article')].some(row=>(row.textContent||'').includes('Real Browser Rule Edited'))}",'persisted Rules prior to deletion');
    const requestDeleteRule=await c.call<boolean>("function(){const button=document.querySelector('button[aria-label=\"Διαγραφή αυτοματισμού Real Browser Rule Edited\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");
    assert(requestDeleteRule,'Rules deletion control is reachable');
    await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog'))}",'Rules delete confirmation');
    await clickText('.app-confirm-dialog button','Διαγραφή κανόνα');
    await waitFor("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return !(payload.data?.state?.transactionRules||[]).some(item=>item.name==='Real Browser Rule Edited')}",'Rules delete committed in protected finance revision');
    await c.send('Page.reload',{ignoreCache:true});
    await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'Settings after rule delete reload');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Κανόνες');
    await waitFor("function(){return ![...document.querySelectorAll('.rule-settings-list article')].some(row=>(row.textContent||'').includes('Real Browser Rule Edited'))}",'Rules deletion durable after reload');
    await shot('rule-delete-durable-persisted');

    console.log('[real-browser] stage cards-lifecycle-reload');
    await clickText('.sidebar nav button','Κάρτες');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Κάρτες')}",'cards workspace');
    const openCreateCard=await c.call<boolean>("function(){const button=[...document.querySelectorAll('.bank-add-btn')].find(node=>node.getClientRects().length>0);if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(openCreateCard,'Cards add action is unavailable.');
    await waitFor("function(){return Boolean(document.querySelector('.card-create-modal'))}",'card create editor');
    await setByLabel('Όνομα κάρτας','Real Browser Lifecycle Card');
    const selectDesign=await c.call<boolean>("function(){const option=[...document.querySelectorAll('.card-create-modal .design-option')].find(node=>node.getClientRects().length>0);if(!(option instanceof HTMLElement))return false;option.click();return true}");assert(selectDesign,'Card design option is unavailable.');
    await clickText('.card-create-modal button','Προσθήκη κάρτας');
    await waitFor("function(){return Boolean(document.querySelector('.app-card-details-inline'))&&document.body.textContent.includes('Real Browser Lifecycle Card')}",'new card secure-details step');
    await setByLabel('Αριθμός κάρτας','4242 4242 4242 4242');await setByLabel('Λήξη κάρτας','12/30');await setByLabel('CVV κάρτας','123');await clickAria('Αποθήκευση στοιχείων κάρτας');
    // A new card is durably staged without secrets first. Do not reload merely
    // because its empty profile appeared; wait for vault + final finance receipt.
    await waitFor("function(){return !document.querySelector('.app-card-details-inline')}",'new card details closed after final durable save');
    await waitCardState('Real Browser Lifecycle Card',true,true,'4242');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Κάρτες')}",'cards reload after create');await revealFinancialAssertions();
    await waitFor("function(){return [...document.querySelectorAll('.prototype-payment-card')].some(card=>(card.textContent||'').includes('Real Browser Lifecycle Card')&&(card.textContent||'').includes('4242'))}",'created card after reload');
    const archiveCard=async()=>{const requested=await c!.call<boolean>("function(){const card=[...document.querySelectorAll('.prototype-payment-card')].find(node=>node.getClientRects().length>0&&(node.textContent||'').includes('Real Browser Lifecycle Card'));const button=card?.querySelector('button[aria-label=\"Αρχειοθέτηση κάρτας\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(requested,'Lifecycle card archive action is unavailable.');await waitFor("function(){const card=[...document.querySelectorAll('.prototype-payment-card')].find(node=>(node.textContent||'').includes('Real Browser Lifecycle Card'));return Boolean(card?.querySelector('.r-card-archive-confirm'))}",'card archive confirmation');const committed=await c!.call<boolean>("function(){const card=[...document.querySelectorAll('.prototype-payment-card')].find(node=>(node.textContent||'').includes('Real Browser Lifecycle Card'));const button=card?.querySelector('.r-card-archive-keyboard');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(committed,'Card archive keyboard confirmation is unavailable.');await waitCardState('Real Browser Lifecycle Card',false)};
    await archiveCard();
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Κάρτες')}",'cards reload after archive');await revealFinancialAssertions();
    const restoreCard=await c.call<boolean>("function(){const details=[...document.querySelectorAll('.cards-archive')].find(node=>(node.textContent||'').includes('Real Browser Lifecycle Card'));if(!(details instanceof HTMLDetailsElement))return false;details.open=true;const row=[...details.querySelectorAll('.card-archive-row')].find(node=>(node.textContent||'').includes('Real Browser Lifecycle Card'));const button=[...row?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Επαναφορά'));if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(restoreCard,'Archived card restore action is unavailable.');
    await waitCardState('Real Browser Lifecycle Card',true);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Κάρτες')}",'cards reload after restore');await revealFinancialAssertions();
    await waitFor("function(){return [...document.querySelectorAll('.prototype-payment-card')].some(card=>(card.textContent||'').includes('Real Browser Lifecycle Card')&&(card.textContent||'').includes('4242'))}",'restored card after reload');
    await shot('cards-lifecycle-persisted');
    await archiveCard();
    const deleteCard=await c.call<boolean>("function(){const details=[...document.querySelectorAll('.cards-archive')].find(node=>(node.textContent||'').includes('Real Browser Lifecycle Card'));if(!(details instanceof HTMLDetailsElement))return false;details.open=true;const row=[...details.querySelectorAll('.card-archive-row')].find(node=>(node.textContent||'').includes('Real Browser Lifecycle Card'));const button=[...row?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Οριστική διαγραφή'));if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(deleteCard,'Archived card permanent-delete action is unavailable.');
    await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'card permanent-delete confirmation');await clickText('.app-confirm-dialog button','Οριστική διαγραφή');await waitCardState('Real Browser Lifecycle Card',false,false);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Κάρτες')}",'cards reload after permanent delete');await revealFinancialAssertions();
    await waitFor("function(){return ![...document.querySelectorAll('.prototype-payment-card,.card-archive-row')].some(node=>(node.textContent||'').includes('Real Browser Lifecycle Card'))}",'deleted card absent after reload');

    console.log('[real-browser] stage taxonomy-icons-reload');
    await clickText('.sidebar nav button','Ρυθμίσεις');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings workspace for taxonomy');
    await clickText('.settings-tablist button','Κατηγορίες');await waitFor("function(){return Boolean(document.querySelector('.category-icons-workspace'))}",'taxonomy workspace');
    await setSelector('.taxonomy-add-row input','Real Browser Taxonomy');await clickText('.taxonomy-add-row .save-button','Προσθήκη');await waitExpenseCategory('Real Browser Taxonomy');
    await setSelector('.taxonomy-add-row input','Real Browser Target');await clickText('.taxonomy-add-row .save-button','Προσθήκη');await waitExpenseCategory('Real Browser Target');
    const sourceCategoryId=await c.call<string>("function(){const card=[...document.querySelectorAll('.category-taxonomy-card')].find(node=>(node.querySelector('.category-taxonomy-title b')?.textContent||'').trim()==='Real Browser Taxonomy');return card?.getAttribute('data-category-id')||''}");assert(sourceCategoryId,'Created taxonomy category has no stable id.');
    const addSubcategory=await c.call<boolean>("function(id){const card=[...document.querySelectorAll('.category-taxonomy-card')].find(node=>node.getAttribute('data-category-id')===id);const input=card?.querySelector('.taxonomy-add-subcategory input');if(!(input instanceof HTMLInputElement))return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(input,'Real Browser Sub');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));const button=[...card.querySelectorAll('.taxonomy-add-subcategory button')].find(node=>(node.textContent||'').includes('Προσθήκη'));if(!(button instanceof HTMLElement))return false;button.click();return true}",[sourceCategoryId]);assert(addSubcategory,'Taxonomy subcategory add action is unavailable.');
    await waitExpenseCategory('Real Browser Taxonomy','Real Browser Sub');
    await clickAria('Μεταφορά Real Browser Sub σε άλλη κατηγορία');await waitFor("function(){return Boolean(document.querySelector('.taxonomy-move-editor [role=combobox]'))}",'subcategory move editor');
    const openMove=await c.call<boolean>("function(){const input=document.querySelector('.taxonomy-move-editor [role=combobox]');if(!(input instanceof HTMLInputElement))return false;input.click();return true}");assert(openMove,'Taxonomy move target selector is unavailable.');
    await waitFor("function(){return Boolean(document.querySelector('.owned-select-popover [role=listbox]'))}",'taxonomy move options');await clickText('.owned-select-popover [role=option]','Real Browser Target');await clickText('.taxonomy-move-editor .save-button','Μεταφορά');
    await waitExpenseCategory('Real Browser Target','Real Browser Sub');
    await clickAria('Απόσυρση κατηγορίας Real Browser Taxonomy');await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'taxonomy retirement confirmation');await clickText('.app-confirm-dialog button','Απόσυρση');await waitExpenseCategory('Real Browser Taxonomy',null,false);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings reload after taxonomy');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Κατηγορίες');await waitFor("function(){return Boolean(document.querySelector('.category-icons-workspace'))}",'taxonomy workspace after reload');
    await waitFor("function(){const target=[...document.querySelectorAll('.category-taxonomy-card')].find(node=>(node.querySelector('.category-taxonomy-title b')?.textContent||'').trim()==='Real Browser Target');return Boolean(target)&&[...target.querySelectorAll('.taxonomy-subcategory-main b')].some(node=>(node.textContent||'').trim()==='Real Browser Sub')&&![...document.querySelectorAll('.category-taxonomy-title b')].some(node=>(node.textContent||'').trim()==='Real Browser Taxonomy')}",'taxonomy persisted after reload');
    await shot('taxonomy-domain-persisted');

    await clickText('.settings-tablist button','Εικονίδια');await waitFor("function(){return Boolean(document.querySelector('.settings-icons-only .category-icon-assignment-workspace'))}",'icons workspace');
    await clickText('.settings-icons-only .category-icon-pack-switcher-global button','Phosphor');await waitFor("function(){const button=[...document.querySelectorAll('.settings-icons-only .category-icon-pack-switcher-global button')].find(item=>(item.querySelector('b')?.textContent||'').trim()==='Phosphor');return button?.getAttribute('aria-pressed')==='true'}",'Phosphor icon family');
    const openIconTarget=await c.call<boolean>("function(){const rows=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category .category-icon-unified-main')];const row=rows.find(item=>(item.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()==='Real Browser Target');if(!(row instanceof HTMLElement))return false;row.click();return true}");assert(openIconTarget,'Created category is unavailable in icon workspace.');
    await waitFor("function(){const group=document.querySelector('.settings-icons-only [data-icon-selection-panel] .category-icon-options[aria-label=\\\"Εικονίδια Phosphor\\\"]');return [...group?.querySelectorAll('button:not(:disabled) [data-category-icon]')||[]].some(node=>(node.getAttribute('data-category-icon')||'').startsWith('phosphor:'))}",'Phosphor catalog choices loaded');
    const iconChoice=await c.call<string>("function(){const buttons=[...document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options .category-icon-option:not(:disabled)')].filter(node=>(node.querySelector('[data-category-icon]')?.getAttribute('data-category-icon')||'').startsWith('phosphor:'));const button=buttons[1]||buttons[0];const key=button?.querySelector('[data-category-icon]')?.getAttribute('data-category-icon')||'';if(!(button instanceof HTMLElement)||!key)return '';button.click();return key}");assert(iconChoice.startsWith('phosphor:'),'Expected a Phosphor category icon choice.');
    await waitIconChoice(iconChoice);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings reload after icon preference');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Εικονίδια');await waitFor("function(){return Boolean(document.querySelector('.settings-icons-only .category-icon-assignment-workspace'))}",'icons workspace after reload');
    await waitFor("function(choice){const rows=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category .category-icon-unified-main')];const row=rows.find(item=>(item.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()==='Real Browser Target');return row?.querySelector('[data-category-icon]')?.getAttribute('data-category-icon')===choice}",'icon preference after reload',[iconChoice]);
    await shot('icon-preference-persisted');

    console.log('[real-browser] stage provider-storage-create-bind-reload');
    await clickText('.sidebar nav button','Ρυθμίσεις');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings workspace for provider');
    await clickText('.settings-tablist button','Λογαριασμοί');await waitFor("function(){return Boolean(document.querySelector('.provider-management'))}",'provider management');
    // A mounted provider section can still be loading its owner-scoped catalog.
    // A disabled create button silently ignores .click(); wait for a verified
    // catalog instead of reporting a misleading missing-editor timeout.
    await waitFor("function(){const button=[...document.querySelectorAll('.provider-management button')].find(node=>(node.textContent||'').includes('Νέος πάροχος'));return button instanceof HTMLButtonElement&&!button.disabled}",'verified provider catalog enables new provider');
    await clickText('.provider-management button','Νέος πάροχος');await waitFor("function(){return Boolean(document.querySelector('.provider-editor-modal'))}",'new provider editor');
    await setByLabel('Όνομα','Real Browser Provider');await setByLabel('Σύντομο όνομα','RB Provider');
    await waitFor("function(){const input=document.querySelector('.provider-id-field input');return input instanceof HTMLInputElement&&input.value==='real-browser-provider'}",'provider slug');
    await clickText('.provider-editor-footer button','Συνέχεια στις εικόνες');await waitFor("function(){return Boolean(document.querySelector('.provider-branding-panel'))}",'provider branding');
    const chooseProviderSlot=async(label:string)=>{const opened=await c!.call<boolean>("function(label){const card=[...document.querySelectorAll('.provider-slot-card')].find(node=>node.getClientRects().length>0&&(node.textContent||'').includes(label));const button=card?.querySelector('.provider-slot-select');if(!(button instanceof HTMLElement))return false;button.click();return true}",[label]);assert(opened,'Provider slot is unavailable: '+label);await waitFor("function(){return Boolean(document.querySelector('.provider-asset-picker[aria-modal=true]'))}",'provider asset picker '+label)};
    await chooseProviderSlot('Βασικό λογότυπο');await clickText('.provider-asset-picker button','Ανέβασμα νέας');
    const providerAssetAttached=await c.call<boolean>("function(){const input=document.querySelector('.provider-management > input[type=file]');if(!(input instanceof HTMLInputElement))return false;const svg='<svg xmlns=\\'http://www.w3.org/2000/svg\\' viewBox=\\'0 0 120 60\\'><rect width=\\'120\\' height=\\'60\\' rx=\\'10\\' fill=\\'#234\\'/><path d=\\'M20 40h80V20H20z\\' fill=\\'#fff\\'/></svg>';const transfer=new DataTransfer();transfer.items.add(new File([svg],'real-browser-provider.svg',{type:'image/svg+xml'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}");assert(providerAssetAttached,'Provider asset file could not be attached.');
    await waitFor("function(){return [...document.querySelectorAll('.provider-slot-card')].some(card=>(card.textContent||'').includes('Βασικό λογότυπο')&&(card.textContent||'').includes('real-browser-provider.svg'))}",'provider logo pending assignment');
    await chooseProviderSlot('Βασικό λεκτικό σήμα');await clickText('.provider-picker-asset','real-browser-provider.svg');
    await waitFor("function(){return [...document.querySelectorAll('.provider-slot-card')].filter(card=>(card.textContent||'').includes('real-browser-provider.svg')).length>=2&&document.body.textContent.includes('χρησιμοποιείται σε 2 θέσεις')}",'provider asset reuse');
    await clickText('.provider-editor-footer button','Δημιουργία παρόχου');
    await waitFor("function(){return !document.querySelector('.provider-editor-modal')&&(document.querySelector('.provider-management-message')?.textContent||'').includes('Real Browser Provider')}",'provider save success');
    await waitFor("async function(){const response=await fetch('/api/account-metadata?resource=financial-providers',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();const provider=(payload.providers||[]).find(item=>item.id==='real-browser-provider');if(!provider||provider.assets?.length!==1)return false;const logo=provider.bindings?.find(item=>item.role==='logo'&&item.variant==='universal');const wordmark=provider.bindings?.find(item=>item.role==='wordmark'&&item.variant==='universal');const asset=provider.assets[0];return Boolean(logo&&wordmark&&logo.assetKey===asset.assetKey&&wordmark.assetKey===asset.assetKey&&String(asset.url||'').includes('/storage/v1/object/public/financial-provider-assets/providers/real-browser-provider/'))}",'provider API + Storage binding');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings reload after provider');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Λογαριασμοί');await waitFor("function(){return [...document.querySelectorAll('.provider-list-row')].some(row=>(row.textContent||'').includes('Real Browser Provider')&&(row.textContent||'').includes('1 εικόνα')&&(row.textContent||'').includes('2 χρήσεις'))}",'provider after hard reload');
    const reopenProvider=await c.call<boolean>("function(){const row=[...document.querySelectorAll('.provider-list-row')].find(node=>(node.textContent||'').includes('Real Browser Provider'));const button=row?.querySelector('.provider-edit-action');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(reopenProvider,'Persisted provider edit action is unavailable.');
    await waitFor("function(){return Boolean(document.querySelector('.provider-editor-modal'))}",'persisted provider editor');await clickText('.provider-editor-tabs button','Εικόνες');
    await waitFor("function(){const cards=[...document.querySelectorAll('.provider-slot-card')];const logo=cards.find(card=>(card.textContent||'').includes('Βασικό λογότυπο'));const wordmark=cards.find(card=>(card.textContent||'').includes('Βασικό λεκτικό σήμα'));const image=document.querySelector('.provider-library-item img');return Boolean(logo&&wordmark&&(logo.textContent||'').includes('real-browser-provider.svg')&&(wordmark.textContent||'').includes('real-browser-provider.svg')&&document.querySelectorAll('.provider-library-item').length===1&&image instanceof HTMLImageElement&&image.complete&&image.naturalWidth>0)}",'provider persisted branding editor');
    await sleep(240);await shot('provider-storage-persisted');await clickAria('Κλείσιμο');

    console.log('[real-browser] stage account-create-delete-reload');
    await clickText('.sidebar nav button','Ρυθμίσεις');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings workspace for accounts');
    await clickText('.settings-tablist button','Λογαριασμοί');await waitFor("function(){return Boolean(document.querySelector('.account-management-settings'))}",'account management');
    await clickText('.account-management-settings button','Νέος λογαριασμός');
    await waitFor("function(){return Boolean(document.querySelector('.account-management-modal.is-new'))}",'new account editor');
    await clickText('.account-management-modal.is-new button','Μετρητά');await setByLabel('Όνομα λογαριασμού','Real Browser Temp Cash');await clickText('.account-management-modal.is-new button','Δημιουργία λογαριασμού');
    await waitStateText('Real Browser Temp Cash');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings reload after account create');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Λογαριασμοί');await waitFor("function(){return [...document.querySelectorAll('.account-management-row')].some(row=>(row.textContent||'').includes('Real Browser Temp Cash'))}",'account after reload');
    await shot('account-domain-created');
    const deleteAccount=await c.call<boolean>("function(){const row=[...document.querySelectorAll('.account-management-row')].find(item=>(item.textContent||'').includes('Real Browser Temp Cash'));const button=row?.querySelector('button[aria-label=\"Διαγραφή Real Browser Temp Cash\"]');if(!(button instanceof HTMLElement))return false;button.click();return true}");assert(deleteAccount,'Temporary account delete action is unavailable.');
    await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'account delete confirmation');await clickText('.app-confirm-dialog button','Διαγραφή');await waitStateText('Real Browser Temp Cash',false);
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings reload after account delete');await revealFinancialAssertions();
    await clickText('.settings-tablist button','Λογαριασμοί');await waitFor("function(){return ![...document.querySelectorAll('.account-management-row')].some(row=>(row.textContent||'').includes('Real Browser Temp Cash'))}",'account deletion after reload');

    console.log('[real-browser] stage data-management-backup-import');
    await clickText('.sidebar nav button','Ρυθμίσεις');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'settings workspace');
    await clickText('.settings-tablist button','Δεδομένα');await waitFor("function(){return Boolean(document.querySelector('.settings-data-tab'))}",'settings data tab');
    assert(await c.call<boolean>("function(){const g=document.querySelector('.settings-import-guide');const summary=g?.querySelector('summary');if(!summary)return false;summary.click();return g.open&&g.textContent.includes('schemaVersion')&&g.textContent.includes('Card Vault')&&g.textContent.includes('δεν αναιρείται με Undo/Redo')}"),'Import guide should expose JSON structure and irreversible contract.');
    await installDownloadObserver();
    await clickText('.settings-data-action-button','Backup & λήψη');
    await waitFor("function(){return (document.querySelector('.logic-note[role=status]')?.textContent||'').includes('αντίγραφο ασφαλείας δημιουργήθηκε')}",'backup success feedback');
    await waitFor("function(){return (globalThis.__myfinhubQaDownloads||[]).some(name=>/^MyFinHub-backup-.*\\.json$/.test(name))}",'JSON export download');
    assert(apiResponses.includes('200 /api/backup'),'Backup action did not reach the real API successfully.');

    // Deliberately malformed JSON must fail in the preview BEFORE opening
    // the destructive confirmation and BEFORE a network import attempt.
    // A separate real API test still proves authoritative server-side 400.
    const beforeInvalid=await currentRevision();assert(beforeInvalid,'Could not read the pre-validation revision.');
    const importResponsesBefore=apiResponses.filter(item=>item.endsWith(' /api/import')).length;
    await importFile('invalid');
    await waitFor("function(){const feedback=document.querySelector('.operation-feedback[data-feedback-tone=error][role=alert]');return !document.querySelector('.app-confirm-dialog[role=alertdialog]')&&Boolean(feedback&&feedback.textContent?.includes('Δεν έγινε εισαγωγή'))}",'invalid import rejected in client preview before destructive confirmation');
    const alertVisible=await c.call<boolean>("function(){const alert=document.querySelector('.operation-feedback[data-feedback-tone=error][role=alert]');if(!(alert instanceof HTMLElement))return false;alert.scrollIntoView({block:'center',behavior:'instant'});const rect=alert.getBoundingClientRect();return rect.width>220&&rect.height>20&&rect.top>=0&&rect.bottom<=window.innerHeight&&getComputedStyle(alert).visibility==='visible'}");
    assert(alertVisible,'Malformed import rejection must be visibly painted within the screenshot viewport.');
    await sleep(160);
    await shot('data-management-invalid-import-preview-rejected');
    const afterInvalid=await currentRevision();
    const importResponsesAfter=apiResponses.filter(item=>item.endsWith(' /api/import')).length;
    assert(afterInvalid===beforeInvalid,'Malformed preview changed the canonical finance revision.');
    assert(importResponsesAfter===importResponsesBefore,'Malformed client preview contacted destructive import API.');
    assert(await c.call<boolean>("function(){return !document.querySelector('.settings-import-preview')&&!document.querySelector('.app-confirm-dialog[role=alertdialog]')}"),'Malformed preview exposed an actionable import confirmation.');

    await importFile('valid');
    await waitFor("function(){const preview=document.querySelector('.app-confirm-dialog[role=alertdialog] .settings-import-preview');return Boolean(preview&&!preview.closest('[inert]'))}",'valid import confirmation');
    assert(apiResponses.filter(item=>item.endsWith(' /api/import')).length===importResponsesAfter,'Valid preliminary preview contacted destructive import API before confirmation.');
    await clickText('.app-confirm-dialog button','Εισαγωγή');
    await waitFor("function(){return (document.querySelector('.logic-note[role=status]')?.textContent||'').includes('Η εισαγωγή ολοκληρώθηκε')}",'valid import success');
    await waitFor("async function(){const response=await fetch('/api/data',{cache:'no-store'});if(!response.ok)return false;const payload=await response.json();return payload.data?.state?.settings?.accountNames?.['qa-cash']==='Imported QA Cash'}",'persisted valid import');
    await c.send('Page.reload',{ignoreCache:true});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after valid import');await revealFinancialAssertions();
    await clickText('.sidebar nav button','Dashboard');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('λογαριασμοί')}",'dashboard after import');
    await waitFor("function(){return document.body.textContent.includes('Imported QA Cash')}",'imported account name after reload');
    const historyButton=await c.call<boolean>("function(){const button=document.querySelector('button[aria-label=\"Ιστορικό αλλαγών\"]');if(!(button instanceof HTMLButtonElement))return false;button.click();return true}");assert(historyButton,'Change History action is missing.');
    await waitFor("function(){const dialog=document.querySelector('[aria-labelledby=\"change-history-title\"]');return Boolean(dialog&&(dialog.textContent||'').includes('Εισαγωγή δεδομένων')&&(dialog.textContent||'').includes('δεν αναιρείται μέσω Undo/Redo'))}",'import history point');
    assert(await c.call<boolean>("function(){const b=[...document.querySelectorAll('button[aria-label]')].find(n=>n.getAttribute('aria-label')==='Αναίρεση τελευταίας αλλαγής');return Boolean(b&&b.disabled)}"),'Import boundary must disable unsafe history Undo.');
    // DOM/text readiness alone can capture the 160ms History entrance at
    // intermediate opacity, producing misleading proof of visual contrast.
    // Wait for both modal and backdrop to be fully painted before screenshot.
    await waitFor("function(){const dialog=document.querySelector('.change-history-dialog'),backdrop=dialog?.closest('.command-backdrop');if(!(dialog instanceof HTMLElement)||!(backdrop instanceof HTMLElement))return false;const animations=backdrop.getAnimations({subtree:true}).filter(item=>item.playState==='running');return animations.length===0&&Number(getComputedStyle(dialog).opacity)>=.995&&Number(getComputedStyle(backdrop).opacity)>=.995}",'history dialog visually settled after import');
    await shot('data-management-import-history-persisted');

    // Exercise actual App.tsx lazy adapters and same-route focus tokens, not
    // the independent synthetic /qa.html route owner. No finance mutation.
    console.log('[real-browser] stage app-route-focus-and-not-found');
    const routeRevision=await currentRevision();
    assert(routeRevision,'Missing finance revision before read-only navigation proof.');
    // The previous History screenshot intentionally retains the open dialog.
    // A hard reload closes it without writing or fabricating client state.
    await c.send('Page.reload',{ignoreCache:true});
    await c.send('Page.bringToFront');
    await waitFor("function(){const route=document.querySelector('#main-workspace')?.firstElementChild;return route instanceof HTMLElement&&Boolean(route.querySelector('h1'))&&Number(getComputedStyle(route).opacity)>=.995&&!document.querySelector('[aria-modal=true]')}",'real app after history reload and settled route');
    // Observe actual focus transitions without moving focus or reading field values.
    await c.call("function(){const trace=[];globalThis.__routeFocusTrace=trace;document.addEventListener('focusin',event=>{const node=event.target;if(!(node instanceof HTMLElement))return;trace.push({tag:node.tagName,id:node.id,commandInput:node.hasAttribute('data-command-input'),accountRow:node.matches('.account-management-row'),inModal:Boolean(node.closest('[aria-modal=true]'))});if(trace.length>24)trace.shift()})}");
    const selectAccountCommand=async(title:string,id:string)=>{
      console.log('[real-browser] account command '+id);
      // Use real pointer activation on the actual topbar control, not an
      // artificial .click() that skips the browser's launcher focus behavior.
      const point=await c!.call<{x:number;y:number}|null>("function(){const button=document.querySelector('.topbar button[aria-label=\"Αναζήτηση και εντολές\"]');if(!(button instanceof HTMLButtonElement)||button.disabled)return null;const rect=button.getBoundingClientRect();const x=rect.left+rect.width/2,y=rect.top+rect.height/2;return rect.width>0&&rect.height>0&&button.contains(document.elementFromPoint(x,y))?{x,y}:null}");
      assert(point,'Actual command launcher is not visible and pointer-reachable.');
      await c!.send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
      await c!.send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
      try{
        await waitFor("function(){const input=document.querySelector('[data-command-input=true]');return input instanceof HTMLInputElement&&document.activeElement===input}",'actual command palette autofocus '+id);
      }catch(error){
        const diagnostic=await c!.call("function(){const input=document.querySelector('[data-command-input=true]'),active=document.activeElement,modal=document.querySelector('.command-palette');return {hash:location.hash,documentFocused:document.hasFocus(),palette:Boolean(modal),inputPresent:Boolean(input),inputRects:input?.getClientRects().length??0,activeTag:active?.tagName,activeId:active?.id,activeInModal:Boolean(active?.closest('[aria-modal=true]')),focusTrace:globalThis.__routeFocusTrace||[]}}");
        console.error('[real-browser] command autofocus diagnostic',JSON.stringify({id,diagnostic,runtimeExceptionCount:runtimeErrors.length}));
        await shot('app-command-autofocus-failure-'+id);
        throw error;
      }
      await c!.call("function(){const input=document.querySelector('[data-command-input=true]');if(input instanceof HTMLInputElement)input.select()}");
      await c!.send('Input.insertText',{text:title});
      await waitFor("function(title){return [...document.querySelectorAll('#command-results [role=option]')].some(row=>(row.querySelector('.command-result-copy b')?.textContent||'').trim()==='Διαχείριση · '+title)}",'exact actual account command',[title]);
      const selected=await c!.call<boolean>("function(title){const row=[...document.querySelectorAll('#command-results [role=option]')].find(node=>(node.querySelector('.command-result-copy b')?.textContent||'').trim()==='Διαχείριση · '+title);if(!(row instanceof HTMLButtonElement))return false;row.click();return true}",[title]);
      assert(selected,'Could not activate exact account management command.');
      await waitFor("function(id){const row=document.activeElement;const route=document.querySelector('#main-workspace')?.firstElementChild;return location.hash==='#/settings/accounts'&&!document.querySelector('.command-palette')&&row instanceof HTMLElement&&row.matches('.account-management-row')&&row.dataset.accountId===id&&row.getClientRects().length>0&&route instanceof HTMLElement&&Number(getComputedStyle(route).opacity)>=.995}",'actual same-route account focus '+id,[id]);
    };
    await selectAccountCommand('Imported QA Cash','qa-cash');
    await selectAccountCommand('Synthetic QA Bank Account','qa-bank-account');
    await selectAccountCommand('Imported QA Cash','qa-cash');
    await shot('app-command-account-same-route-focus');
    await c.call("function(){location.hash='#/qa-nonexistent-route'}");
    await waitFor("function(){const heading=document.querySelector('#not-found-title');return heading instanceof HTMLElement&&!heading.hasAttribute('tabindex')&&document.activeElement?.matches('.not-found-screen[aria-labelledby=not-found-title]')&&!document.querySelector('.app-shell')&&!document.querySelector('#main-workspace')}",'actual lazy not-found privacy and main focus');
    await shot('app-not-found-desktop');
    await c.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await waitFor("function(){const root=document.querySelector('.not-found-screen');return innerWidth===390&&root instanceof HTMLElement&&root.getClientRects().length>0&&document.documentElement.scrollWidth<=innerWidth+1}",'actual mobile not-found containment');
    await shot('app-not-found-mobile');
    await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await clickText('.not-found-actions button','Dashboard');
    await waitFor("function(){return location.hash==='#/dashboard'&&Boolean(document.querySelector('#main-workspace h1')?.textContent?.includes('λογαριασμοί'))&&!document.querySelector('.not-found-screen')}",'actual lazy not-found return to Dashboard');
    assert(await currentRevision()===routeRevision,'Read-only route/focus proof changed canonical finance revision.');

    console.log('[real-browser] stage shared-session-privacy');
    const privacyRoutes=[['dashboard','Dashboard'],['transactions','Συναλλαγές'],['savings','Αποταμίευση'],['cards','Κάρτες'],['credit','Πιστωτική'],['loans','Δόσεις & Δάνεια'],['lending','Δανεικά / Οφειλές'],['recurring','Πάγια'],['planning','Προγραμματισμός'],['attention','Έλεγχος'],['reports','Αναφορές'],['settings','Ρυθμίσεις']] as const;
    const waitPrivacy=async(page:string,visible:boolean)=>waitFor(`function(page,visible){const route=document.querySelector('#main-workspace [data-workspace-page]');const button=[...route?.querySelectorAll('.privacy-toggle')||[]].filter(node=>node.getClientRects().length>0&&!node.closest('[inert]'));return route instanceof HTMLElement&&route.getAttribute('data-workspace-page')===page&&Number(getComputedStyle(route).opacity)>=.995&&!document.querySelector('[aria-modal=true]')&&button.length===1&&button[0].getAttribute('aria-pressed')===String(visible)&&(button[0].textContent||'').includes(visible?'Απόκρυψη':'Εμφάνιση')}`,'actual privacy '+page+' '+visible,[page,visible]);
    const togglePrivacy=async()=>assert(await c!.call<boolean>(`function(){const button=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length>0);if(!(button instanceof HTMLButtonElement))return false;button.click();return true}`),'Actual privacy control reachable.');
    await waitPrivacy('dashboard',false);
    for(const [width,height,mobile] of [[1440,1000,false],[834,1112,false],[390,844,true]] as const){
      await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
      let visible=false;
      for(const [page,label] of privacyRoutes){
        console.log('[real-browser] privacy route '+width+' '+page+' '+(visible?'revealed':'masked'));
        if(mobile){
          const direct=await c.call<boolean>(`function(page){const button=[...document.querySelectorAll('.mobile-nav button[data-nav-page]')].find(node=>node.getAttribute('data-nav-page')===page);if(!(button instanceof HTMLButtonElement))return false;button.click();return true}`,[page]);
          if(!direct){
            assert(await c.call<boolean>(`function(){const button=document.querySelector('.mobile-nav button[aria-label="Άλλα — Περισσότερες ενότητες"]');if(!(button instanceof HTMLButtonElement))return false;button.click();return true}`),'Actual mobile additional navigation reachable.');
            await waitFor("function(){return !!document.querySelector('.mobile-more-menu')}",'actual mobile route menu');
            await clickText('.mobile-more-menu nav button',label);
          }
        }else await clickText('.sidebar nav button',label);
        await waitPrivacy(page,visible);
        await togglePrivacy();visible=!visible;
        await waitPrivacy(page,visible);
      }
      // Twelve toggles leave the session masked. Reveal from Settings, then a
      // genuine hard reload must remount the app with its default mask.
      await togglePrivacy();await waitPrivacy('settings',true);
      await c.send('Page.reload',{ignoreCache:true});
      await waitPrivacy('settings',false);
      await shot('app-shared-privacy-reset-'+width);
    }
    await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    assert(await currentRevision()===routeRevision,'Privacy toggles or read-only navigation changed finance revision.');
    await togglePrivacy();await waitPrivacy('settings',true);
    assert(await c.call<boolean>(`function(){const button=document.querySelector('.topbar button[aria-label="Αποσύνδεση"]');if(!(button instanceof HTMLButtonElement))return false;button.click();return true}`),'Actual logout reachable while amounts revealed.');
    await waitFor("function(){return !!document.querySelector('#login-title')&&!document.querySelector('.app-shell')&&!document.querySelector('[data-expense-analysis]')}",'logout retires revealed finance workspace');
    await navigateLogin();
    await waitFor("function(){return !!document.querySelector('#login-title')}",'login after privacy retirement');
    await setSelector('#login-email',email);await setSelector('#login-password',password);await clickText('.login-submit','Σύνδεση');
    await waitFor("function(){return document.querySelector('#mfa-title')?.textContent==='Επαλήθευση'}",'MFA challenge after privacy retirement');
    await setSelector('#mfa-code',await nextTotp());
    await waitPrivacy('transactions',false);
    assert(await currentRevision()===routeRevision,'Logout and new authenticated session changed finance revision.');
    await shot('app-shared-privacy-new-session');


    assert(runtimeErrors.length===0,'Browser runtime errors: '+runtimeErrors.join(' | '));
    assert(apiFailures.length===0,'Unexpected browser API failures: '+apiFailures.join(' | '));
    console.log('[real-browser] PASS actual browser auth + modern/legacy/quick-intents/credit/savings/loans/lending/recurring/planning/attention/budgets/rules/cards/taxonomy/icons/providers/accounts/data-management persistence across hard reload');
  }finally{c?.close();await stopBrowser(child);await sleep(300);if(profile)rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150})}
}
