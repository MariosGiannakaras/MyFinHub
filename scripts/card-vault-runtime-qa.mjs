import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-card-vault-runtime-qa';
mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for card-vault runtime QA.');
const port=9362;
const profile='/tmp/myfinhub-card-vault-runtime-qa-chrome';
rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<100;i+=1){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(120)}throw new Error(`Timed out waiting for ${url}`)}
async function stopBrowser(process){
  if(!process||process.exitCode!==null)return;
  await new Promise(resolve=>{
    let settled=false;
    const finish=()=>{if(settled)return;settled=true;clearTimeout(forceTimer);clearTimeout(giveUpTimer);resolve()};
    const forceTimer=setTimeout(()=>{if(process.exitCode===null){try{process.kill('SIGKILL')}catch{}}},2000);
    const giveUpTimer=setTimeout(finish,3500);
    process.once('exit',finish);
    if(process.exitCode!==null){finish();return}
    try{process.kill('SIGTERM')}catch{finish()}
  });
}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async call(fn,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration:fn,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function failed');return result.result.value}
  close(){this.ws?.close()}
}
const assert=(value,message)=>{if(!value)throw new Error(`Card-vault runtime QA assertion failed: ${message}`)};
function vaultFixture(initialSecret){
  const original=globalThis.fetch.bind(globalThis);
  const state={secret:initialSecret,calls:[],nextPutReceipt:null,holdNextRead:false,releaseRead:null,readReleased:false};
  globalThis.__myfinhubQaCardVault=state;
  globalThis.fetch=async function(input,init){
    const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const url=new URL(raw,location.href);const method=String(init?.method||'GET').toUpperCase();
    if(url.pathname!=='/api/card-secrets')return original(input,init);
    let body={};try{body=JSON.parse(typeof init?.body==='string'?init.body:'{}')}catch{}
    state.calls.push({method,cardId:body.cardId||null});
    if(method==='POST'){
      if(state.holdNextRead){state.holdNextRead=false;const snapshot=state.secret;await new Promise(resolve=>{state.releaseRead=resolve});state.readReleased=true;return new Response(JSON.stringify(snapshot),{status:200,headers:{'content-type':'application/json'}})}
      if(!state.secret)return new Response(JSON.stringify({code:'CARD_SECRET_NOT_FOUND',error:'missing'}),{status:404,headers:{'content-type':'application/json'}});
      return new Response(JSON.stringify(state.secret),{status:200,headers:{'content-type':'application/json'}});
    }
    if(method==='PUT'){
      if(state.nextPutReceipt==='reject'){state.nextPutReceipt=null;return new Response(JSON.stringify({code:'INVALID_CARD_PAN'}),{status:400,headers:{'content-type':'application/json'}})}
      state.secret={pan:body.pan||undefined,expiry:body.expiry||undefined,cvv:body.cvv||state.secret?.cvv||undefined};
      const digits=String(body.pan||'').replace(/\D/g,'');
      if(state.nextPutReceipt==='hold'){
        state.nextPutReceipt=null;
        await new Promise(resolve=>{state.releasePut=resolve});
      }
      if(state.nextPutReceipt==='missing'){
        state.nextPutReceipt=null;
        // Server committed the encrypted secret; only the reply body is lost.
        return new Response(JSON.stringify({}),{status:200,headers:{'content-type':'application/json'}});
      }
      return new Response(JSON.stringify({saved:true,last4:digits.slice(-4)||null}),{status:200,headers:{'content-type':'application/json'}});
    }
    if(method==='DELETE'){
      state.secret=null;
      return new Response(JSON.stringify({deleted:true}),{status:200,headers:{'content-type':'application/json'}});
    }
    return new Response(JSON.stringify({code:'METHOD_NOT_ALLOWED'}),{status:405,headers:{'content-type':'application/json'}});
  };
  return true;
}

let c=null;
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'}).then(response=>response.json());
  c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  // Coerce inside Chromium, before CDP returnByValue serializes the result.
  // A truthy DOM node is a valid readiness condition, not a serializable value.
  const waitFor=async(fn,label,args=[])=>{const predicate=`async function(...args){return Boolean(await (${fn})(...args))}`;for(let i=0;i<150;i+=1){if(await c.call(predicate,args))return;await sleep(80)}throw new Error(`Timed out waiting for ${label}`)};
  const setInput=async(label,value)=>{const ok=await c.call("function(label,value){const input=[...document.querySelectorAll('input,textarea')].find(node=>node.getAttribute('aria-label')===label);if(!input)return false;const proto=input instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;setter?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[label,value]);assert(ok,`missing input ${label}`);await sleep(60)};
  const pressEscape=async()=>{await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27})};
  const clickAria=async label=>{const ok=await c.call("function(label){const button=[...document.querySelectorAll('button')].find(node=>node.getAttribute('aria-label')===label&&node.getClientRects().length>0);button?.click();return Boolean(button)}",[label]);assert(ok,`missing button ${label}`);await sleep(80)};
  const clickText=async(selector,text)=>{const ok=await c.call("function(selector,text){const button=[...document.querySelectorAll(selector)].find(node=>node.getClientRects().length>0&&(node.textContent||'').includes(text));button?.click();return Boolean(button)}",[selector,text]);assert(ok,`missing ${selector} containing ${text}`);await sleep(80)};
  const screenshot=async name=>{const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};

  const url=new URL(baseUrl);url.searchParams.set('page','cards');url.searchParams.set('card-vault','ready');
  await c.send('Page.navigate',{url:url.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').trim()==='Κάρτες'}",'Cards page');
  assert(await c.call(vaultFixture.toString(),[null]),'initial synthetic server vault installed');

  console.log('Card Vault runtime QA: incomplete expiry stays local, no numeric value validation');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){return Boolean(document.querySelector('.app-card-details-inline'))&&!document.querySelector('.app-card-details-inline input:disabled')}",'inline secure details editor ready');
  await setInput('Αριθμός κάρτας','4242 4242 4242 4242');
  await setInput('Λήξη κάρτας','1');
  await setInput('CVV κάρτας','12');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return Boolean(document.querySelector('.app-card-details-inline [role=alert]'))}",'incomplete expiry alert');assert(await c.call("function(){const editor=document.querySelector('.app-card-details-inline'),error=editor?.querySelector('[role=alert]');return Boolean(editor&&!editor.querySelector('footer,.app-card-details-help,.app-card-details-notice,.card-cvv-preserve-hint')&&error?.classList.contains('sr-only')&&editor.querySelectorAll('.card-toolbar button').length>=1)}"),'validation feedback stays screen-reader accessible without visual card appendages');
  assert(!(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.some(call=>call.method==='PUT')}")),'incomplete expiry must not reach PUT');

  // Owner 4×4 card input: reject impossible expiry month and 2-digit CVV
  // before any encrypted vault write; no extra visible card error panels.
  await setInput('Λήξη κάρτας','13/30');
  await setInput('CVV κάρτας','123');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return (document.querySelector('.app-card-details-inline [role=alert]')?.textContent||'').includes('έγκυρο μήνα')}",'invalid 13th expiry month');
  assert(!(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.some(call=>call.method==='PUT')}")),'invalid month must not reach vault PUT');

  await setInput('Λήξη κάρτας','11/30');
  await setInput('CVV κάρτας','12');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return (document.querySelector('.app-card-details-inline [role=alert]')?.textContent||'').includes('3 ψηφία')}",'two-digit CVV is rejected');
  assert(!(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.some(call=>call.method==='PUT')}")),'short CVV must not reach vault PUT');

  console.log('Card Vault runtime QA: save and reveal through server boundary');
  await setInput('Λήξη κάρτας','11/30');
  await setInput('CVV κάρτας','123');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return !document.querySelector('.app-card-details-inline')}",'secure details save closes');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){const pan=document.querySelector('textarea[aria-label=\"Αριθμός κάρτας\"]'),exp=document.querySelector('input[aria-label=\"Λήξη κάρτας\"]'),cvv=document.querySelector('input[aria-label=\"CVV κάρτας\"]');return pan?.value==='4242 4242 4242 4242'&&exp?.value==='11/30'&&cvv?.value==='123'}",'saved server secret reveal');
  await screenshot('card-vault-revealed-before-reload');
  await pressEscape();

  const saved=await c.call("function(){return globalThis.__myfinhubQaCardVault.secret}");
  assert(saved?.pan==='4242424242424242'&&saved?.expiry==='11/30'&&saved?.cvv==='123','synthetic server retained normalized secret before reload');
  const preload=`(${vaultFixture.toString()})(${JSON.stringify(saved)})`;
  await c.send('Page.addScriptToEvaluateOnNewDocument',{source:preload});

  console.log('Card Vault runtime QA: hard reload re-reveals server secret');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').trim()==='Κάρτες'}",'Cards after hard reload');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){const pan=document.querySelector('textarea[aria-label=\"Αριθμός κάρτας\"]'),exp=document.querySelector('input[aria-label=\"Λήξη κάρτας\"]'),cvv=document.querySelector('input[aria-label=\"CVV κάρτας\"]');return pan?.value==='4242 4242 4242 4242'&&exp?.value==='11/30'&&cvv?.value==='123'}",'server secret after hard reload');
  await setInput('Λήξη κάρτας','11/31');
  await setInput('CVV κάρτας','987');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return !document.querySelector('.app-card-details-inline')}",'updated secure details close');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){return document.querySelector('input[aria-label=\"Λήξη κάρτας\"]')?.value==='11/31'&&document.querySelector('input[aria-label=\"CVV κάρτας\"]')?.value==='987'}",'updated secret reveal');
  await pressEscape();

  console.log('Card Vault runtime QA: explicit delete clears subsequent reveal');
  const deleted=await c.call("async function(){const module=await import('/src/lib/cardVaultClient.ts');await module.deleteCardSecret('qa-debit-card');return globalThis.__myfinhubQaCardVault.calls.at(-1)}");
  assert(deleted?.method==='DELETE'&&deleted?.cardId==='qa-debit-card','explicit DELETE reaches server-vault boundary');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){const pan=document.querySelector('textarea[aria-label=\"Αριθμός κάρτας\"]'),exp=document.querySelector('input[aria-label=\"Λήξη κάρτας\"]'),cvv=document.querySelector('input[aria-label=\"CVV κάρτας\"]');return pan&&!pan.disabled&&pan.value===''&&exp?.value===''&&cvv?.value===''}",'deleted secret returns empty secure editor');
  const calls=await c.call("function(){return globalThis.__myfinhubQaCardVault.calls}");
  assert(calls.some(call=>call.method==='PUT')&&calls.some(call=>call.method==='POST')&&calls.some(call=>call.method==='DELETE'),'runtime exercised PUT, POST and DELETE vault methods');
  await screenshot('card-vault-empty-after-delete');
  console.log('Card Vault runtime QA: confirmed secret write but failed FinanceData profile receipt');
  const failureUrl=new URL(baseUrl);
  failureUrl.searchParams.set('page','cards');failureUrl.searchParams.set('card-vault','ready');
  failureUrl.searchParams.set('card-profile-save-failure','1');
  await c.send('Page.navigate',{url:failureUrl.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').trim()==='Κάρτες'}",'Cards partial-save fixture');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){return Boolean(document.querySelector('.app-card-details-inline'))&&!document.querySelector('.app-card-details-inline input:disabled')}",'partial card save inline editor');
  await setInput('Αριθμός κάρτας','5555 5555 5555 9999');
  await setInput('Λήξη κάρτας','12/30');
  await setInput('CVV κάρτας','123');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return (document.querySelector('.app-card-details-inline [role=alert]')?.textContent||'').includes('το προφίλ δεν επιβεβαιώθηκε')}",'vault committed but finance profile receipt failed');
  const partial=await c.call("function(){return {editing:Boolean(document.querySelector('.app-card-details-inline')),error:document.querySelector('.app-card-details-inline [role=alert]')?.textContent||'',vault:globalThis.__myfinhubQaCardVault.secret,calls:globalThis.__myfinhubQaCardVault.calls}}");
  assert(partial.editing&&partial.error.includes('Τα ασφαλή στοιχεία αποθηκεύτηκαν στο vault')&&partial.vault?.pan==='5555555555559999'&&partial.calls.some(call=>call.method==='PUT'),'partial vault save must keep inline editor and acknowledge durable secret');
  assert(await c.call("function(){return document.querySelector('.app-card-details-inline button[aria-label=\"Αποθήκευση στοιχείων κάρτας\"]')?.disabled===true}"),'confirmed vault, unverified profile must lock repeated Save');
  await screenshot('card-vault-finance-profile-failure');

  console.log('Card Vault runtime QA: encrypted PUT committed with malformed HTTP 200 acknowledgment');
  await c.send('Page.navigate',{url:url.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').trim()==='Κάρτες'}",'Cards unverified receipt fixture');
  assert(await c.call("function(){globalThis.__myfinhubQaCardVault.nextPutReceipt='missing';return true}"),'unverified synthetic receipt setup');
  await c.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){return Boolean(document.querySelector('.app-card-details-inline'))&&!document.querySelector('.app-card-details-inline textarea:disabled')}",'mobile secure inline editor');
  await setInput('Αριθμός κάρτας','4242 4242 4242 4242');
  await setInput('Λήξη κάρτας','12/31');
  await setInput('CVV κάρτας','123');
  assert(await c.call("function(){const field=document.querySelector('.app-card-details-inline textarea[data-autofocus]');field?.focus();return !!field&&document.activeElement===field}"),'start uncertain save with real editor keyboard focus');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){const panel=document.querySelector('.app-card-details-inline');return Boolean(panel?.querySelector('.form-error')?.textContent?.includes('ίσως ολοκληρώθηκε')&&panel.querySelector('button[aria-label=\"Αποθήκευση στοιχείων κάρτας\"]')?.disabled)}",'visible mobile unverified save warning');
  const unknown=await c.call("function(){const state=globalThis.__myfinhubQaCardVault;return {puts:state.calls.filter(c=>c.method==='PUT').length,pan:state.secret?.pan,warning:document.querySelector('.app-card-details-inline .form-error')?.textContent||'',overflow:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)-innerWidth}}");
  assert(unknown.puts===1&&unknown.pan==='4242424242424242','synthetic vault must commit once before losing acknowledgment');
  assert(unknown.overflow<=1,'mobile unverified vault warning overflows viewport');
  assert(!unknown.warning.includes('4242424242424242')&&!unknown.warning.includes('123'),'uncertain warning must never reveal PAN/CVV');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  assert(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.filter(c=>c.method==='PUT').length===1}"),'unknown vault outcome must not allow duplicate PUT');
  await screenshot('card-vault-unverified-mobile');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await screenshot('card-vault-unverified-desktop');

  console.log('Card Vault runtime QA: stale owner auth-scope read cannot paint previously returned PAN/CVV');
  await waitFor("function(){const panel=document.querySelector('.app-card-details-inline');return !!panel&&!panel.hasAttribute('aria-busy')&&panel.contains(document.activeElement)&&document.activeElement.matches('textarea:not(:disabled),input:not(:disabled),button:not(:disabled)')}",'retained unverified editor restores reachable keyboard focus');
  await pressEscape();
  await waitFor("function(){return !document.querySelector('.app-card-details-inline')&&document.activeElement?.matches('[data-command-card-id=qa-debit-card] button[aria-label^=\\\"Επεξεργασία κάρτας\\\"]:not(:disabled)')}",'close unverified vault editor before stale scope proof and restore original pencil');
  assert(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.filter(c=>c.method==='PUT').length===1}"),'Escape after uncertain receipt must not replay vault PUT');
  // Start an independent owner-session read from a fresh QA fixture. The
  // preceding malformed receipt case intentionally leaves uncertain editor
  // state; it must not determine whether this separate auth proof reaches POST.
  await c.send('Page.navigate',{url:url.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').trim()==='Κάρτες'&&Boolean(globalThis.__myfinhubQaCardVault)}",'fresh Cards owner fixture for stale auth read');
  const installed=await c.call(`function(){
    const original=globalThis.fetch.bind(globalThis);
    const state={reads:0,pending:[],released:0,original};
    globalThis.__qaVaultOldAuth=state;
    globalThis.fetch=async(input,init)=>{
      const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
      if(new URL(raw,location.href).pathname==='/api/card-secrets'&&String(init?.method||'GET').toUpperCase()==='POST'){
        state.reads++;
        return new Promise(resolve=>{state.pending.push(resolve)});
      }
      return original(input,init);
    };
    return true;
  }`);
  assert(installed,'synthetic stale vault auth boundary fixture installed');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  const preflight=await c.call("function(){const q=globalThis.__qaVaultOldAuth;const editor=document.querySelector('.app-card-details-inline');return {reads:q?.reads||0,pending:q?.pending?.length||0,editor:Boolean(editor),loading:Boolean(editor?.querySelector('textarea:disabled')),alert:Boolean(editor?.querySelector('[role=alert]'))}}");
  console.log('Card Vault stale-auth preflight (no secrets):',JSON.stringify(preflight));
  await waitFor("function(){return globalThis.__qaVaultOldAuth?.reads>=1&&globalThis.__qaVaultOldAuth.pending.length===globalThis.__qaVaultOldAuth.reads&&!!document.querySelector('.app-card-details-inline textarea:disabled')}",'stale vault read genuinely pending before reauth');
  assert(await c.call(`function(){
    // The old owner read can complete after a newer browser login/MFA.
    // This is a synthetic browser auth event, never a production credential.
    const state=globalThis.__qaVaultOldAuth;
    // React StrictMode can replay the mounted editor effect. Every request
    // issued before the auth boundary must finish as an old-session response.
    const pending=state.pending.slice();
    if(!pending.length||pending.length!==state.reads)return false;
    window.dispatchEvent(new Event('myfinhub:auth-scope-reset'));
    for(const resolve of pending)resolve(new Response(JSON.stringify({
      pan:'4111111111111111',expiry:'12/30',cvv:'123',
    }),{status:200,headers:{'content-type':'application/json'}}));
    state.released=pending.length;
    state.pending.length=0;
    return true;
  }`),'stale read callback completed after auth scope retirement');
  await waitFor("function(){const editor=document.querySelector('.app-card-details-inline'),alert=editor?.querySelector('[role=alert]'),pan=editor?.querySelector('textarea[aria-label=\"Αριθμός κάρτας\"]'),cvv=editor?.querySelector('input[aria-label=\"CVV κάρτας\"]');return !!editor&&!!alert&&alert.classList.contains('sr-only')&&(alert.textContent||'').includes('σύνδεση άλλαξε')&&pan?.value===''&&cvv?.value===''&&!pan.disabled}",'stale vault read is discarded, empty secure fields stay visible, error announced to screen readers');
  const staleResult=await c.call("function(){const q=globalThis.__qaVaultOldAuth;return {reads:q?.reads,released:q?.released,pending:q?.pending?.length,error:document.querySelector('.app-card-details-inline [role=alert]')?.textContent||'',pan:document.querySelector('.app-card-details-inline textarea[aria-label=\"Αριθμός κάρτας\"]')?.value||'',cvv:document.querySelector('.app-card-details-inline input[aria-label=\"CVV κάρτας\"]')?.value||''}}");
  assert(staleResult.reads>=1&&staleResult.released===staleResult.reads&&staleResult.pending===0&&staleResult.error.includes('σύνδεση άλλαξε')&&!staleResult.pan&&!staleResult.cvv,'real Chromium discarded every pending old-session Card Vault read without rendering secrets');
  await screenshot('card-vault-stale-auth-scope-read-desktop');
  await c.call("function(){globalThis.fetch=globalThis.__qaVaultOldAuth.original;delete globalThis.__qaVaultOldAuth;return true}");

  console.log('Card Vault runtime QA: credit inline receipt and session boundaries');
  const creditUrl=new URL(baseUrl);creditUrl.searchParams.set('page','credit');creditUrl.searchParams.set('state','credit-stack');creditUrl.searchParams.set('card-vault','credit-ready');
  const openCredit=async()=>{
    assert(await c.call("function(){const button=document.querySelector('.stack-card.top .edit-details-btn');if(!button)return false;button.click();return true}"),'open selected credit secure face');
    await waitFor("function(){const e=document.querySelector('.credit-inline-mode .app-card-details-inline');return !!e&&!!e.querySelector('textarea:not(:disabled)')&&!e.hasAttribute('aria-busy')&&!document.querySelector('.stack-card,.ghost-back')&&e.contains(document.activeElement)}",'credit secure face ready without stack clones');
  };
  // Every independent case gets a new document and an empty call ledger.
  // Never reuse the previous case's already-mounted card or uncertain receipt.
  let creditCase=0;
  const creditReady=async()=>{
    const fresh=new URL(creditUrl);fresh.searchParams.set('vault-case',String(++creditCase));
    await c.send('Page.navigate',{url:fresh.href});
    await waitFor("function(href){return location.href===href&&!!document.querySelector('.stack-card.top .edit-details-btn')&&globalThis.__myfinhubQaCardVault?.calls.length===0}",'fresh credit synthetic fixture',[fresh.href]);
  };
  await creditReady();
  const creditId=await c.call("function(){return document.querySelector('.stack-card.top').dataset.cardId}");
  await openCredit();
  await waitFor("function(){return document.querySelector('.card-inline-pan')?.value==='4242 4242 4242 4242'}",'credit vault readback loads exact selected identity');
  await setInput('Αριθμός κάρτας','5555 5555 5555 9999');
  await setInput('Λήξη κάρτας','12/31');
  await setInput('CVV κάρτας','123');
  assert(await c.call("function(){globalThis.__myfinhubQaCardVault.nextPutReceipt='reject';return true}"),'credit rejected receipt setup');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){const e=document.querySelector('.credit-inline-mode .app-card-details-inline');return Boolean(e?.querySelector('[role=alert]')?.textContent?.includes('16 ψηφία')&&e.querySelector('button.card-inline-save:not(:disabled)'))}",'definite credit rejection preserves retryable draft');
  assert(await c.call("function(id){const q=globalThis.__myfinhubQaCardVault;return q.calls.filter(x=>x.method==='PUT').length===1&&q.calls.every(x=>x.cardId===id)&&q.secret.pan==='4242424242424242'}",[creditId]),'rejected credit write leaves server secret unchanged and targets only selected identity');
  await c.call("function(){globalThis.__myfinhubQaCardVault.nextPutReceipt='hold';const b=document.querySelector('.card-inline-save');b.focus();b.click();b.click();return true}");
  await waitFor("function(){return typeof globalThis.__myfinhubQaCardVault.releasePut==='function'&&document.querySelector('.card-inline-save')?.disabled&&document.querySelector('.credit-inline-mode button[aria-label^=\"Ακύρωση επεξεργασίας\"]')?.disabled}",'held credit receipt disables repeated save');
  await pressEscape();
  assert(await c.call("function(){return !!document.querySelector('.credit-inline-mode .app-card-details-inline')&&globalThis.__myfinhubQaCardVault.calls.filter(x=>x.method==='PUT').length===2}"),'Escape cannot cancel an in-flight credit write or replay it');
  await c.call("function(){globalThis.__myfinhubQaCardVault.releasePut();return true}");
  await waitFor("function(id){return document.querySelector('.stack-card.top')?.dataset.cardId===id&&!document.querySelector('.app-card-details-inline')&&document.querySelector('.stack-card.top .payment-card')?.dataset.revealed==='false'}",'confirmed credit receipt returns same masked card',[creditId]);
  await c.call("function(){document.querySelector('.stack-card.top .reveal-btn').click();return true}");
  await waitFor("function(){return document.querySelector('.stack-card.top [data-secret=number]')?.textContent==='5555 5555 5555 9999'}",'credit reveal after edit re-reads current vault value');
  await c.call("function(){window.dispatchEvent(new Event('myfinhub:auth-scope-reset'));return true}");
  await waitFor("function(){return document.querySelector('.stack-card.top .payment-card')?.dataset.revealed==='false'&&!document.querySelector('.stack-card.top [data-secret=number]')?.textContent?.includes('5555 5555')}",'auth retirement masks previously revealed credit cache');
  await openCredit();
  await waitFor("function(){return document.querySelector('.card-inline-pan')?.value==='5555 5555 5555 9999'}",'credit editor read after new scope');
  await c.call("function(){window.dispatchEvent(new Event('myfinhub:auth-scope-reset'));return true}");
  await waitFor("function(){const e=document.querySelector('.credit-inline-mode .app-card-details-inline');return e?.querySelector('.card-inline-pan')?.value===''&&e.querySelector('.card-inline-cvv')?.value===''&&e.querySelector('.card-inline-save')?.disabled&&e.querySelector('[role=alert]')?.textContent?.includes('σύνδεση άλλαξε')}",'auth retirement clears loaded credit fields and forbids stale write');
  await screenshot('credit-inline-retired-scope');
  await pressEscape();
  await waitFor("function(){return !document.querySelector('.app-card-details-inline')}",'retired credit editor closed');

  await c.send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await creditReady();await openCredit();
  await setInput('Αριθμός κάρτας','4242 4242 4242 4242');await setInput('Λήξη κάρτας','12/31');await setInput('CVV κάρτας','123');
  await c.call("function(){globalThis.__myfinhubQaCardVault.nextPutReceipt='missing';return true}");
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){const e=document.querySelector('.credit-inline-mode .app-card-details-inline');return e?.querySelector('.form-error')?.textContent?.includes('ίσως ολοκληρώθηκε')&&e.querySelector('.card-inline-save')?.disabled}",'credit unknown receipt keeps visible recovery and blocks replay');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  assert(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.filter(x=>x.method==='PUT').length===1}"),'credit unknown receipt cannot produce a duplicate PUT');
  await screenshot('credit-inline-unverified-mobile');
  await clickAria('Ακύρωση επεξεργασίας στοιχείων κάρτας');
  await waitFor("function(){return !document.querySelector('.app-card-details-inline')}",'mobile closes unverified credit editor');

  // Use fresh synthetic fixture; test creation without inheriting uncertain state.
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await creditReady();
  const originalCount=await c.call("function(){return document.querySelectorAll('.stack-card').length}");
  await clickText('[data-credit-create-opener]','Προσθήκη πιστωτικής');
  await waitFor("function(){return !!document.querySelector('.card-create-modal')}",'new credit profile editor');
  await setInput('Όνομα κάρτας','QA Inline Credit');
  await c.call("function(){document.querySelector('.card-create-modal .design-option').click();return true}");
  await clickText('.card-create-modal button','Προσθήκη κάρτας');
  await waitFor("function(){const e=document.querySelector('[data-credit-new-draft] .app-card-details-inline');return !!e&&e.textContent.includes('QA Inline Credit')&&!document.querySelector('[data-credit-new-draft] .credit-card-stage-stats')}",'new credit uses own physical draft, not another card balance');
  await setInput('Αριθμός κάρτας','4242 4242 4242 4242');await setInput('Λήξη κάρτας','12/31');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return document.querySelector('.app-card-details-inline [role=alert]')?.textContent?.includes('CVV 3 ψηφίων')}",'new credit requires CVV before any write');
  assert(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.filter(x=>x.method==='PUT').length===0}"),'invalid new credit does not write vault');
  await setInput('CVV κάρτας','123');await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(count){const top=document.querySelector('.stack-card.top');return !document.querySelector('.app-card-details-inline')&&top?.textContent?.includes('QA Inline Credit')&&document.querySelectorAll('.stack-card').length===count+1}",'new credit confirmed vault and profile receipts select the newly created card',[originalCount]);
  assert(await c.call("function(){const q=globalThis.__myfinhubQaCardVault,top=document.querySelector('.stack-card.top');return q.calls.filter(x=>x.method==='PUT').length===1&&q.calls.find(x=>x.method==='PUT').cardId===top.dataset.cardId}"),'new credit vault receipt belongs to newly selected card ID');
  await screenshot('credit-inline-created-masked');

  // Retire a genuinely pending deck read by opening the React-owned face.
  await creditReady();
  await c.call("function(){const q=globalThis.__myfinhubQaCardVault;q.holdNextRead=true;document.querySelector('.stack-card.top .reveal-btn').click();return true}");
  await waitFor("function(){return typeof globalThis.__myfinhubQaCardVault.releaseRead==='function'}",'credit deck read pending before edit');
  await openCredit();
  await pressEscape();
  await waitFor("function(){return !!document.querySelector('.stack-card.top .edit-details-btn')&&!document.querySelector('.app-card-details-inline')}",'credit editor cancelled before old deck read resolves');
  await c.call("function(){const q=globalThis.__myfinhubQaCardVault;q.releaseRead();return true}");
  await waitFor("function(){return globalThis.__myfinhubQaCardVault.readReleased}",'obsolete deck read delivered');
  await sleep(100);
  assert(await c.call("function(){return document.querySelector('.stack-card.top .payment-card')?.dataset.revealed==='false'&&document.querySelectorAll('.stack-card [data-secret=number]').length>0&&[...document.querySelectorAll('.stack-card [data-secret=number]')].every(n=>n.textContent.includes('••••'))}"),'retired deck read never paints secrets after edit cancellation');
  await screenshot('credit-inline-stale-deck-read');

  // Full legacy read stays intact; strict new-write policy still rejects it.
  for(const [width,height,mobile] of [[1440,1000,false],[320,812,true]]){
    await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await creditReady();
    await c.call("function(){globalThis.__myfinhubQaCardVault.secret={pan:'42424242424242424242424242424242',expiry:'12/31',cvv:'123'};return true}");
    await openCredit();
    const legacy=await c.call("function(){const field=document.querySelector('.card-inline-pan'),face=field.closest('.payment-card'),pan=field.getBoundingClientRect();return {digits:field.value.replace(/[^0-9]/g,'').length,rows:field.rows,fit:field.scrollHeight<=field.clientHeight+2&&field.scrollWidth<=field.clientWidth+2,headerClear:[...face.querySelectorAll('.card-toolbar button')].every(b=>{const r=b.getBoundingClientRect();return r.bottom<=pan.top+1||r.top>=pan.bottom-1||r.right<=pan.left+1||r.left>=pan.right-1}),clones:document.querySelectorAll('.stack-card,.ghost-back').length}}");
    assert(legacy.digits===32&&legacy.rows===2&&legacy.fit&&legacy.headerClear&&legacy.clones===0,'full legacy PAN readable in isolated editor at '+width);
    await clickAria('Αποθήκευση στοιχείων κάρτας');
    await waitFor("function(){return document.querySelector('.app-card-details-inline [role=alert]')?.textContent?.includes('16 ψηφία')}",'legacy PAN requires explicit valid replacement');
    assert(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.every(x=>x.method!=='PUT')&&globalThis.__myfinhubQaCardVault.secret.pan.length===32}"),'legacy read and rejected write do not truncate stored value');
    await screenshot('credit-inline-legacy-'+width);
    if(mobile){
      const point=await c.call("function(){const b=document.querySelector('.credit-inline-mode button[aria-label^=\\\"Ακύρωση επεξεργασίας\\\"]');b.scrollIntoView({block:'center',behavior:'instant'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}");
      await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else await pressEscape();
    await waitFor("function(){return !document.querySelector('.app-card-details-inline')&&document.querySelector('.stack-card.top .payment-card')?.dataset.revealed==='false'}",'legacy cancel returns masked card via keyboard/touch');
  }

  // First-card creation exercises the empty state, cancel, then durable creation.
  const firstUrl=new URL(creditUrl);firstUrl.searchParams.set('state','credit-first-card');
  await c.send('Page.navigate',{url:firstUrl.href});
  await waitFor("function(){return !!document.querySelector('.credit-card-empty')&&!document.querySelector('.stack-card')&&globalThis.__myfinhubQaCardVault?.calls.length===0}",'first credit empty state');
  const draftFirst=async()=>{
    await clickText('[data-credit-create-opener]','Προσθήκη πιστωτικής');
    await waitFor("function(){return !!document.querySelector('.card-create-modal')}",'first card profile');
    await setInput('Όνομα κάρτας','QA First Credit');
    await c.call("function(){document.querySelector('.card-create-modal .design-option').click();return true}");
    await clickText('.card-create-modal button','Προσθήκη κάρτας');
    await waitFor("function(){return !!document.querySelector('[data-credit-new-draft] .card-inline-pan')&&!document.querySelector('.stack-card')}",'first card face draft');
  };
  await draftFirst();await clickAria('Ακύρωση επεξεργασίας στοιχείων κάρτας');
  await waitFor("function(){return !!document.querySelector('.credit-card-empty')&&!document.querySelector('.app-card-details-inline')&&document.activeElement?.matches('[data-credit-create-opener]')}",'first card cancel restores empty state and opener');
  assert(await c.call("function(){return globalThis.__myfinhubQaCardVault.calls.length===0}"),'first card cancel writes nothing');
  await draftFirst();await setInput('Αριθμός κάρτας','4242 4242 4242 4242');await setInput('Λήξη κάρτας','12/31');await setInput('CVV κάρτας','123');
  await clickAria('Αποθήκευση στοιχείων κάρτας');
  await waitFor("function(){return document.querySelectorAll('.stack-card').length===1&&document.querySelector('.stack-card.top')?.textContent.includes('QA First Credit')&&!document.querySelector('.app-card-details-inline')}",'first credit appears only after save');
  assert(await c.call("function(){const q=globalThis.__myfinhubQaCardVault,top=document.querySelector('.stack-card.top');return q.calls.filter(x=>x.method==='PUT').length===1&&q.calls.find(x=>x.method==='PUT').cardId===top.dataset.cardId&&top.querySelector('.payment-card').dataset.revealed==='false'}"),'first credit receipt targets new identity and returns masked');
  await screenshot('credit-inline-first-card-mobile');

  // Shared debit owner must discard cached reveal on edit exit and auth retirement.
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await c.send('Page.navigate',{url:url.href});
  await waitFor("function(){return !!document.querySelector('[data-command-card-id=qa-debit-card]')&&!!globalThis.__myfinhubQaCardVault}",'fresh debit reveal fixture');
  await c.call("function(){document.querySelector('[data-command-card-id=qa-debit-card] .card-icon-reveal').click();return true}");
  await waitFor("function(){return document.querySelector('[data-command-card-id=qa-debit-card] .card-icon-reveal')?.getAttribute('aria-pressed')==='true'}",'debit reveal before edit');
  await clickAria('Επεξεργασία κάρτας QA Debit');
  await waitFor("function(){return !!document.querySelector('.app-card-details-inline textarea:not(:disabled)')}",'debit edit loaded');
  await pressEscape();
  await waitFor("function(){return document.querySelector('[data-command-card-id=qa-debit-card] .card-icon-reveal')?.getAttribute('aria-pressed')==='false'}",'debit cancel does not restore stale revealed PAN');
  await c.call("function(){document.querySelector('[data-command-card-id=qa-debit-card] .card-icon-reveal').click();return true}");
  await waitFor("function(){return document.querySelector('[data-command-card-id=qa-debit-card] .card-icon-reveal')?.getAttribute('aria-pressed')==='true'}",'debit fresh reveal');
  await c.call("function(){window.dispatchEvent(new Event('myfinhub:auth-scope-reset'));return true}");
  await waitFor("function(){return document.querySelector('[data-command-card-id=qa-debit-card] .card-icon-reveal')?.getAttribute('aria-pressed')==='false'}",'debit revealed face masks on auth retirement');
  await screenshot('debit-inline-retired-scope-masked');

  console.log('Card Vault runtime QA passed: receipt provenance, no replay, old-auth secret isolation, and desktop/mobile warning.');
}finally{
  try{c?.close()}catch{}
  await stopBrowser(child);
  await sleep(250);
  try{rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150})}
  catch(error){console.warn(`Card Vault runtime QA profile cleanup deferred: ${error instanceof Error?error.message:String(error)}`)}
}
