import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { assertSyntheticVisualQaUrl, visualEvidenceContext } from './visual-evidence-store.mjs';

if(process.argv.includes('--validate-only')){
  console.log('Final screenshot harness module validation passed.');
  process.exit(0);
}

const context=visualEvidenceContext();
const {repositoryRoot,appVersion,timeZone,timestamp,generatedAt,sourceSha,shortSha,sourceBranch,evidenceRoot}=context;
if(process.env.MYFINHUB_FINAL_SCREENSHOTS!=='1')throw new Error('Final screenshot capture requires MYFINHUB_FINAL_SCREENSHOTS=1.');
const baseUrl=assertSyntheticVisualQaUrl(process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html');
// Validate the synthetic source before deleting local artifacts or launching Chromium.
rmSync(evidenceRoot,{recursive:true,force:true});
mkdirSync(evidenceRoot,{recursive:true});
const browser=process.env.MYFINHUB_QA_PRIMARY_BROWSER||execFileSync('bash',['-lc','command -v chromium || command -v chromium-browser || command -v google-chrome'],{encoding:'utf8'}).trim();
if(!browser)throw new Error('Chrome/Chromium is required for final screenshots.');
const basePort=9238;
const profileBase='/tmp/myfinhub-final-screenshots-chrome';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const cleanProfile=profile=>{try{rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150})}catch{}};
const trimDiagnostics=value=>{const text=String(value||'').trim();return text?text.slice(-6000):'(no browser stderr/stdout captured)'};
async function stopBrowser(child){if(!child||child.exitCode!==null)return;await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},2000);child.once('exit',()=>{clearTimeout(timer);resolve()});child.kill('SIGTERM')})}
async function launchBrowser(){
  let lastError=null;
  for(let attempt=0;attempt<2;attempt+=1){
    const port=basePort+attempt;
    const profile=`${profileBase}-${attempt+1}`;
    cleanProfile(profile);
    let diagnostics='',spawnError='';
    const child=spawn(browser,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','about:blank'],{stdio:['ignore','pipe','pipe']});
    const capture=stream=>stream?.on('data',chunk=>{diagnostics+=chunk.toString();if(diagnostics.length>12000)diagnostics=diagnostics.slice(-12000)});
    capture(child.stdout);capture(child.stderr);child.on('error',error=>{spawnError=error.stack||error.message});
    try{
      for(let i=0;i<100;i+=1){
        if(spawnError)throw new Error(`Browser spawn failed: ${spawnError}`);
        if(child.exitCode!==null)throw new Error(`Browser exited before CDP became ready (exit ${child.exitCode}).\n${trimDiagnostics(diagnostics)}`);
        try{const response=await fetch(`http://127.0.0.1:${port}/json/version`);if(response.ok)return {child,port,profile}}catch{}
        await sleep(200);
      }
      throw new Error(`Browser did not expose CDP port ${port} within 20s.\n${trimDiagnostics(diagnostics)}`);
    }catch(error){
      lastError=error;
      await stopBrowser(child);
      cleanProfile(profile);
      if(attempt===0)await sleep(750);
    }
  }
  throw lastError??new Error('Final screenshot browser bootstrap failed.');
}
let browserSession=null;
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
const pages={dashboard:'Οι λογαριασμοί μου',transactions:'Συναλλαγές',savings:'Αποταμίευση',cards:'Κάρτες',credit:'Πιστωτική Κάρτα',loans:'Δόσεις & Δάνεια',lending:'Δανεικά / Οφειλές',recurring:'Πάγια & Συνδρομές',planning:'Προγραμματισμός & πρόβλεψη ρευστότητας',attention:'Έλεγχος',reports:'Αναφορές',settings:'Ρυθμίσεις'};
const settingsTabs=['profile','accounts','categories','icons','rules','data'];
const authScreens=[
  {screen:'login',state:'login'},
  {screen:'login-error',state:'login-error'},
  {screen:'auth-unavailable',state:'auth-unavailable'},
  {screen:'session-expired',state:'session-expired'},
  {screen:'session-revoked',state:'session-revoked'},
  {screen:'mfa',state:'mfa'},
  {screen:'mfa-error',state:'mfa-error'},
  {screen:'mfa-enroll',state:'mfa-enroll'},
  {screen:'mfa-enroll-error',state:'mfa-enroll-error'},
];
const utilityScreens=['404'];
const viewports=[{mode:'desktop',width:1440,height:1000},{mode:'tablet',width:834,height:1112},{mode:'mobile',width:375,height:812}];
const themes=['light','dark'];
const screenshots=[];
// Verify the PNG itself, not only the DOM/computed animation state. A
// full-document Chromium capture can otherwise contain blank table rows
// even though the same exact-head settled viewport evidence is readable.
async function assertRowsInPng(surface,encoded){
  const selector=surface==='transactions'?'.transactions-approved-table tbody tr[data-transaction-id]':'.recurring-workspace-table tr[data-recurring-status=active]';
  const labelSelector=surface==='transactions'?'.transactions-description-main':'.semantic-list-title b';
  const rows=[...document.querySelectorAll(selector)].filter(row=>row.getClientRects().length);
  const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),char=>char.charCodeAt(0))],{type:'image/png'}));
  const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
  const pixels=canvas.getContext('2d',{willReadFrequently:true});pixels.drawImage(bitmap,0,0);bitmap.close();
  const colorCanvas=document.createElement('canvas');colorCanvas.width=colorCanvas.height=1;
  const colorContext=colorCanvas.getContext('2d',{willReadFrequently:true});
  const failures=[];
  for(const [index,row] of rows.entries()){
    const label=row.querySelector(labelSelector);
    if(!label||!label.textContent?.trim()){failures.push(index+1);continue}
    colorContext.clearRect(0,0,1,1);colorContext.fillStyle=getComputedStyle(label).color;colorContext.fillRect(0,0,1,1);
    const fg=colorContext.getImageData(0,0,1,1).data;
    const range=document.createRange();range.selectNodeContents(label);const bounds=label.getBoundingClientRect();let matched=0;
    for(const rect of range.getClientRects()){
      const left=Math.max(0,Math.floor(Math.max(rect.left,bounds.left)+scrollX));
      const top=Math.max(0,Math.floor(Math.max(rect.top,bounds.top)+scrollY));
      const right=Math.min(canvas.width,Math.ceil(Math.min(rect.right,bounds.right)+scrollX));
      const bottom=Math.min(canvas.height,Math.ceil(Math.min(rect.bottom,bounds.bottom)+scrollY));
      if(right<=left||bottom<=top)continue;
      const data=pixels.getImageData(left,top,right-left,bottom-top).data;
      for(let i=0;i<data.length;i+=4){
        if(Math.hypot(data[i]-fg[0],data[i+1]-fg[1],data[i+2]-fg[2])<=48)matched++;
      }
    }
    if(matched<3)failures.push(index+1);
  }
  return {count:rows.length,failures};
}
const requiresStaticTableCapture=(surface,state,mode)=>state==='page'&&mode!=='mobile'&&(surface==='transactions'||surface==='recurring');
const clean=value=>String(value).replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'')||'capture';

try{
  browserSession=await launchBrowser();
  const {port}=browserSession;
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(r=>r.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');
  let activeTheme='light';
  const applyTheme=async preference=>{const resolved=await c.call(`async function(pref){localStorage.setItem('myfinhub.theme',pref);const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(pref);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}`,[preference]);if(resolved!==preference)throw new Error(`Theme ${preference} did not resolve before final capture (got ${resolved}).`);activeTheme=preference};
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  const waitFor=async(fn,args=[],label='page')=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}const state=await c.call("function(){return {route:location.pathname+location.search,theme:document.documentElement.dataset.theme,viewport:{width:innerWidth,height:innerHeight},privacy:[...document.querySelectorAll('.privacy-toggle[aria-pressed]')].map(node=>node.getAttribute('aria-pressed')),charts:document.querySelectorAll('.recharts-surface').length}}");throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(state)}`)};
  const navigatePage=async(page,heading)=>{
    const url=new URL(baseUrl);url.searchParams.set('page',page);url.searchParams.set('visual','1');
    await c.send('Page.navigate',{url:url.href});
    await waitFor("function(text){return document.readyState==='complete'&&(document.querySelector('#main-workspace h1')?.textContent||'').includes(text)}",[heading],page);
    await applyTheme(activeTheme);
    // The final capture route must assert the *injected* semantic-theme style:
    // isolated Cards source QA cannot detect runtime !important overrides.
    if(page==='cards'){
      const bankAdd=await c.call("function(){const button=document.querySelector('.cards-bank-column .bank-add-btn'),glyph=button?.querySelector('svg');if(!button||!glyph)return null;const b=getComputedStyle(button),g=getComputedStyle(glyph);return {width:innerWidth,buttonColor:b.color,glyphColor:g.color,glyphStroke:g.stroke}}");
      const blue='rgb(47, 111, 237)';
      if(!bankAdd||bankAdd.buttonColor!==blue||bankAdd.glyphColor!==blue||
          (bankAdd.glyphStroke!==blue&&bankAdd.glyphStroke!=='currentcolor')){
        throw new Error(`Cards bank-add icon contrast regression: ${activeTheme} ${JSON.stringify(bankAdd)}`);
      }
    }
    if(page==='dashboard'){
      // Final evidence is loopback-only synthetic data. Respect the app's
      // masked initial state; use its actual disclosure control explicitly
      // so the chart acceptance cannot wait for deliberately hidden SVGs.
      const initialPrivacy=await c.call(`function(){
        const control=document.querySelector('.dashboard-approved .privacy-toggle[aria-pressed]');
        if(!(control instanceof HTMLButtonElement)||control.disabled||!control.getClientRects().length)return null;
        return control.getAttribute('aria-pressed');
      }`);
      if(initialPrivacy!=='false'&&initialPrivacy!=='true')throw new Error('Dashboard synthetic privacy control unavailable');
      if(initialPrivacy==='false'){
        const disclosed=await c.call(`function(){
          const control=document.querySelector('.dashboard-approved .privacy-toggle[aria-pressed="false"]');
          if(!(control instanceof HTMLButtonElement)||control.disabled)return false;
          control.click();return true;
        }`);
        if(!disclosed)throw new Error('Dashboard synthetic privacy disclosure did not execute');
      }
      await waitFor("function(){const control=document.querySelector('.dashboard-approved .privacy-toggle[aria-pressed=true]'),cards=[...document.querySelectorAll('.dashboard-approved [data-balance-visibility]')];return !!control&&cards.length>0&&cards.every(card=>card.dataset.balanceVisibility==='visible')}",[],'Dashboard synthetic amounts explicitly revealed');
      await waitFor("function(){if(innerWidth<=680)return true;const selectors=['.summary-donut .recharts-surface','.approved-bar-wrap .recharts-surface','.approved-category-donut .recharts-surface'];return selectors.every(selector=>Boolean(document.querySelector(selector)))}",[],'Dashboard deferred charts');
      await waitFor("function(){if(innerWidth<=680)return true;const visibleShape=selector=>[...document.querySelectorAll(selector)].some(node=>{try{const box=node.getBBox();return box.width>2&&box.height>2}catch{return false}});return visibleShape('.approved-bar-wrap .recharts-rectangle')&&visibleShape('.summary-donut .recharts-sector')&&visibleShape('.approved-category-donut .recharts-sector')}",[],'Dashboard painted charts');
      // Mobile retains its intentional collapsed heavy analytics and
      // lightweight summary. Do not turn the default capture into a
      // different expansion state merely to satisfy desktop selectors.
      await waitFor("function(){if(innerWidth>680)return true;return document.querySelector('.dashboard-mobile-disclosure')?.getAttribute('aria-expanded')==='false'&&!!document.querySelector('.summary-donut .dashboard-mobile-summary-donut')&&!document.querySelector('.approved-bar-wrap .recharts-surface')}",[],'Dashboard mobile collapsed analytics and summary');
    }
    if(page==='credit'&&await c.call("function(){return innerWidth<=680}")){
      const geometry=await c.call("function(){const card=document.querySelector('#myfinhub-card-stack .stack-card.top .payment-card'),network=card?.querySelector('.card-network.card-network-assets');if(!card||!network)return null;const outer=card.getBoundingClientRect(),inner=network.getBoundingClientRect();return {card:{left:outer.left,top:outer.top,right:outer.right,bottom:outer.bottom,width:outer.width,height:outer.height},network:{left:inner.left,top:inner.top,right:inner.right,bottom:inner.bottom,width:inner.width,height:inner.height},bottomInset:outer.bottom-inner.bottom,rightInset:outer.right-inner.right}}");
      if(!geometry||geometry.bottomInset<4||geometry.rightInset<0)throw new Error(`Mobile Credit network mark escapes card safe area: ${JSON.stringify(geometry)}`);
    }
    const visibleQaControl=await c.call("function(){const node=document.querySelector('[data-qa-crash]');if(!node)return false;const style=getComputedStyle(node),rect=node.getBoundingClientRect();return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0}");
    if(visibleQaControl)throw new Error(`QA-only crash control is visible in final capture for ${page}`);
    await sleep(260);
  };
  const navigateAuth=async(screen)=>{
    const url=new URL(baseUrl);url.searchParams.set('screen',screen);url.searchParams.set('visual','1');
    await c.send('Page.navigate',{url:url.href});
    await waitFor("function(){return document.readyState==='complete'&&Boolean(document.querySelector('.login-card h1'))}",[],screen);
    await applyTheme(activeTheme);
    await waitFor("function(){const card=document.querySelector('.login-card');return !card||[...card.getAnimations({subtree:true})].filter(animation=>/^rh-login-(card|content)-in$/.test(animation.animationName||'')).every(animation=>animation.playState!=='running')}",[],'auth entrance motion settled before final capture');
    await c.call("function(){return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))}");
    const errorMessages={
      'login-error':'Τα στοιχεία σύνδεσης δεν είναι σωστά.',
      'auth-unavailable':'Η υπηρεσία σύνδεσης δεν είναι διαθέσιμη προσωρινά. Δοκίμασε ξανά σε λίγο.',
      'session-expired':'Η συνεδρία έληξε. Συνδέσου ξανά για να συνεχίσεις.',
      'session-revoked':'Η πρόσβαση αυτής της συσκευής έχει ανακληθεί. Συνδέσου ξανά.',
      'mfa-error':'Ο κωδικός επαλήθευσης δεν είναι σωστός.',
      'mfa-enroll-error':'Δεν ήταν δυνατή η έναρξη ρύθμισης Authenticator. Δοκίμασε ξανά.',
    };
    if(Object.hasOwn(errorMessages,screen)){
      const alert=await c.call("function(){const node=document.querySelector('.login-error[role=alert]'),span=node?.querySelector('span');if(!span)return null;const box=span.getBoundingClientRect(),computed=getComputedStyle(span);return {text:span.textContent?.trim(),width:box.width,height:box.height,visibility:computed.visibility,display:computed.display,opacity:computed.opacity}}");
      if(alert?.text!==errorMessages[screen]||alert.width<30||alert.height<10||alert.visibility!=='visible'||alert.display==='none'||Number(alert.opacity)<=0)throw new Error(`Unreadable ${screen} auth alert before screenshot capture: ${JSON.stringify(alert)}`);
    }
  };
  const navigateUtility=async(screen)=>{
    const url=new URL(baseUrl);url.searchParams.set('screen',screen);url.searchParams.set('visual','1');
    await c.send('Page.navigate',{url:url.href});
    await waitFor("function(){return document.readyState==='complete'&&Boolean(document.querySelector('#not-found-title'))}",[],screen);
    await applyTheme(activeTheme);
    await sleep(220);
  };
  const captureSettingsNestedStates=async(tab,theme,item)=>{
    const captureNested=async state=>{await sleep(240);return capture('settings',state,theme,item.mode,item.width,item.height)};
    const closeAndWait=async(selector,closeSelector,label)=>{
      const closed=await c.call("function(rootSelector,buttonSelector){const root=document.querySelector(rootSelector);const button=root?.querySelector(buttonSelector);button?.click();return Boolean(button)}",[selector,closeSelector]);
      if(!closed)throw new Error('Missing close action for '+label);
      await waitFor("function(selector){return !document.querySelector(selector)}",[selector],label+' close');
    };
    if(tab==='accounts'){
      const providerOpened=await c.call("function(){const button=document.querySelector('.provider-edit-action');button?.click();return Boolean(button)}");
      if(!providerOpened)throw new Error('Missing provider edit action for final nested Settings evidence');
      await waitFor("function(){return Boolean(document.querySelector('.provider-editor-modal'))}",[],'provider editor');
      await captureNested('provider-editor-details');
      const brandingOpened=await c.call("function(){const button=[...document.querySelectorAll('.provider-editor-tabs [role=tab]')].find(node=>(node.textContent||'').trim()==='Εικόνες');button?.click();return Boolean(button)}");
      if(!brandingOpened)throw new Error('Missing provider branding tab');
      await waitFor("function(){return document.querySelector('.provider-editor-tabs [role=tab][aria-selected=true]')?.textContent?.trim()==='Εικόνες'}",[],'provider branding tab');
      await captureNested('provider-editor-branding');
      const pickerOpened=await c.call("function(){const button=document.querySelector('.provider-editor-modal .provider-slot-select');button?.click();return Boolean(button)}");
      if(!pickerOpened)throw new Error('Missing provider asset slot action');
      await waitFor("function(){return Boolean(document.querySelector('.provider-asset-picker[role=dialog]'))}",[],'provider asset picker');
      await captureNested('provider-asset-picker');
      await closeAndWait('.provider-asset-picker','button[aria-label=\"Κλείσιμο επιλογής εικόνας\"]','provider asset picker');
      await closeAndWait('.provider-editor-modal','button[aria-label=\"Κλείσιμο\"]','provider editor');

      const accountOpened=await c.call("function(){const button=document.querySelector('.account-management-create');button?.click();return Boolean(button)}");
      if(!accountOpened)throw new Error('Missing new-account action');
      await waitFor("function(){return Boolean(document.querySelector('.account-management-modal.is-new'))}",[],'new account editor');
      await captureNested('account-editor-new');
      await closeAndWait('.account-management-modal','button[aria-label=\"Κλείσιμο\"]','account editor');
    }
    if(tab==='categories'){
      const opened=await c.call("function(){const button=document.querySelector('.settings-categories-only .category-taxonomy-head .taxonomy-row-actions button[aria-label^=\"Μετονομασία \"]');button?.click();return Boolean(button)}");
      if(!opened)throw new Error('Missing category rename action');
      await waitFor("function(){return Boolean(document.querySelector('.settings-categories-only .taxonomy-inline-editor'))}",[],'category rename editor');
      await captureNested('category-rename-editor');
      const cancel=await c.call("function(){const button=document.querySelector('.settings-categories-only .taxonomy-inline-editor button[aria-label=\"Ακύρωση μετονομασίας\"]');button?.click();return Boolean(button)}");
      if(!cancel)throw new Error('Missing category rename cancel action');
      await waitFor("function(){return !document.querySelector('.settings-categories-only .taxonomy-inline-editor')}",[],'category rename close');
    }
    if(tab==='icons'){
      const opened=await c.call("function(){const button=document.querySelector('.settings-icons-only .category-icon-unified-main');button?.click();return Boolean(button)}");
      if(!opened)throw new Error('Missing icon assignment row');
      await waitFor("function(){return Boolean(document.querySelector('.settings-icons-only [data-icon-selection-panel]'))}",[],'icon selection editor');
      await captureNested('icon-selection-editor');
      const close=await c.call("function(){const button=document.querySelector('.settings-icons-only .category-icon-selection-close');button?.click();return Boolean(button)}");
      if(!close)throw new Error('Missing icon selection close action');
      await waitFor("function(){return !document.querySelector('.settings-icons-only [data-icon-selection-panel]')}",[],'icon selection close');
    }
    if(tab==='rules'){
      const opened=await c.call("function(){const button=document.querySelector('.settings-rules-only .rules-new-button');button?.click();return Boolean(button)}");
      if(!opened)throw new Error('Missing new-rule action');
      await waitFor("function(){return Boolean(document.querySelector('.settings-rules-only [data-rule-editor]'))}",[],'rule editor');
      await captureNested('rule-editor-new');
      const close=await c.call("function(){const button=document.querySelector('.settings-rules-only [data-rule-editor] button[aria-label=\"Κλείσιμο επεξεργασίας κανόνα\"]');button?.click();return Boolean(button)}");
      if(!close)throw new Error('Missing rule editor close action');
      await waitFor("function(){return !document.querySelector('.settings-rules-only [data-rule-editor]')}",[],'rule editor close');
    }
    if(tab==='data'){
      // The bounded preview rejects an empty object before confirmation.
      // Use the same actual synthetic finance document as the QA workspace,
      // not a fabricated production-shaped stub or a relaxed validator.
      const opened=await c.call(`async function(){
        const input=document.querySelector('.settings-data-import-card input[type=file]');
        if(!(input instanceof HTMLInputElement))return null;
        const {qaFinanceData}=await import('/src/qaFixture.ts');
        const fixture=qaFinanceData();
        const transfer=new DataTransfer();
        transfer.items.add(new File([JSON.stringify(fixture)],'myfinhub-visual-evidence.json',{type:'application/json'}));
        input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
        return {accounts:fixture.seed.accounts.length,transactions:fixture.seed.transactions.length,events:fixture.state.events?.length??0,schemaVersion:fixture.schemaVersion};
      }`);
      if(!opened||opened.accounts<1||opened.transactions<1)throw new Error('Missing nonempty synthetic Settings import fixture');
      await waitFor("function(expected){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]'),preview=document.querySelector('.settings-import-preview');return !!dialog&&!!preview&&(dialog.textContent||'').includes('Εισαγωγή δεδομένων από JSON')&&(dialog.textContent||'').includes('Προεπισκόπηση JSON: '+expected.accounts+' λογαριασμοί, '+expected.transactions+' αρχικές συναλλαγές, '+expected.events+' συμβάντα, έκδοση '+expected.schemaVersion)&&(preview.textContent||'').includes('Προκαταρκτικός έλεγχος')}",[opened],'data import confirmation with synthetic preview counts');
      await captureNested('data-import-confirmation');
      const cancel=await c.call("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const button=[...(dialog?.querySelectorAll('button')||[])].find(node=>(node.textContent||'').trim()==='Ακύρωση'&&!node.disabled);button?.click();return Boolean(button)}");
      if(!cancel)throw new Error('Missing data import cancel action');
      await waitFor("function(){const input=document.querySelector('.settings-data-import-card input[type=file]');return !document.querySelector('.app-confirm-dialog[role=alertdialog]')&&!document.querySelector('.settings-import-preview')&&input instanceof HTMLInputElement&&input.files?.length===0}",[],'data import confirmation close and preview cleanup');
    }
  };

  const settleCapture=async(surface,state,mode)=>{
    // Whole-document evidence must not freeze staggered row entrances or
    // scroll-dependent sticky chrome midway through a tab transition.
    if(state==='page'||state.startsWith('tab-')){
      await c.call("function(){window.scrollTo({top:0,left:0,behavior:'instant'});return true}");
    }
    await c.call("async function(){await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return true}");
    await waitFor(`function(){
      return document.getAnimations().every(animation=>{
        const timing=animation.effect?.getComputedTiming();
        return !timing||!Number.isFinite(timing.endTime)||(!animation.pending&&animation.playState!=='running');
      });
    }`,[],surface+'/'+state+' finite entrance motion settled before final capture');
    if(state==='page'&&(surface==='transactions'||surface==='recurring')){
      await waitFor(`function(surface,mode){
        const selector=surface==='transactions'?(mode==='mobile'?'.mobile-transaction-row':'.transactions-approved-table tbody tr[data-transaction-id]'):(mode==='mobile'?'.mobile-recurring-row[data-recurring-status=active]':'.recurring-workspace-table tr[data-recurring-status=active]');
        const rows=[...document.querySelectorAll(selector)].filter(row=>row.getClientRects().length);
        // The known nonempty synthetic fixture cannot pass with blank rows.
        return rows.length>=2&&rows.every(row=>{
          if(!row.textContent?.trim())return false;
          for(let element=row;element;element=element.parentElement){
            const style=getComputedStyle(element);
            if(style.display==='none'||style.visibility!=='visible'||Number(style.opacity)<.99)return false;
          }
          return true;
        });
      }`,[surface,mode],surface+' visible synthetic rows fully painted');
    }
    await c.call("function(){return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))}");
  };
  const assertCaptureContrast=async(surface,state,mode)=>{
    if(state!=='page')return;
    // Use actual resolved theme colors, not source-only token assertions.
    // These formerly light-literal surfaces have opaque semantic backgrounds.
    const pairs=await c.call(`function(surface,mode){
      const selectors=surface==='lending'&&mode!=='desktop'?['.receivable-hero>div>span','.receivable-hero>div>small']:
        (surface==='credit'||surface==='recurring')&&mode==='tablet'?['.semantic-table thead th']:
        surface==='transactions'&&mode==='mobile'?['.mobile-row-actions .transaction-mobile-action']:
        surface==='savings'&&mode==='mobile'?['.savings-mobile-legacy .saving-route>svg']:[];
      const rgb=value=>{const match=value.match(/^rgba?\\(([^)]+)\\)$/);if(!match)return null;const values=match[1].split(',').map(Number);return values.length>=3&&values.every(Number.isFinite)?values:null};
      const luminance=values=>values.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
      const visible=node=>{const rect=node.getBoundingClientRect();return rect.width>2&&rect.height>2&&getComputedStyle(node).visibility==='visible'};
      return selectors.flatMap(selector=>{
        const nodes=[...document.querySelectorAll(selector)].filter(visible);
        if(!nodes.length)return [{selector,ratio:null,required:4.5}];
        return nodes.map(node=>{
          const fg=rgb(getComputedStyle(node).color);let bg=null;
          for(let el=node;el;el=el.parentElement){
            const style=getComputedStyle(el),color=rgb(style.backgroundColor);
            if(color&&(color[3]??1)===1){bg=color;break}
            if(style.backgroundImage!=='none'||(color&&(color[3]??1)>0))break;
          }
          const values=fg&&bg?[luminance(fg),luminance(bg)]:null;
          return {selector,ratio:values?(Math.max(...values)+.05)/(Math.min(...values)+.05):null,required:node instanceof SVGElement?3:4.5};
        });
      });
    }`,[surface,mode]);
    const failures=pairs.filter(pair=>pair.ratio===null||pair.ratio<pair.required);
    if(failures.length)throw new Error(`Final capture contrast regression ${surface}/${mode}: ${JSON.stringify(failures.slice(0,8))}`);
  };
  const capture=async(surface,state,theme,mode,width,height)=>{
    await settleCapture(surface,state,mode);
    await assertCaptureContrast(surface,state,mode);
    const evidence=await c.call("function(){const url=new URL(location.href);return {fixturePath:url.pathname,fixtureQuery:url.search,theme:document.documentElement.dataset.theme,motionPreference:matchMedia('(prefers-reduced-motion: reduce)').matches?'reduce':'no-preference',privacyControls:[...document.querySelectorAll('.privacy-toggle[aria-pressed]')].map(node=>({label:node.getAttribute('aria-label')||node.textContent?.trim()||'',pressed:node.getAttribute('aria-pressed')==='true'}))}}");
    if(evidence.theme!==theme)throw new Error(`Final capture theme mismatch for ${surface}/${state}: ${evidence.theme}`);
    const metrics=await c.send('Page.getLayoutMetrics');const size=metrics.cssContentSize||metrics.contentSize;
    const captureWidth=Math.max(1,Math.ceil(size.width));const captureHeight=Math.max(1,Math.min(16000,Math.ceil(size.height)));
    const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:captureWidth,height:captureHeight,scale:1}});
    const dir=resolve(evidenceRoot,clean(surface));mkdirSync(dir,{recursive:true});
    const fileName=`${appVersion}__${timestamp}__${clean(state)}-${theme}__${mode}-${width}x${height}.png`;
    const path=resolve(dir,fileName);const bytes=Buffer.from(shot.data,'base64');writeFileSync(path,bytes);
    let rowPixelProof=null;
    if(requiresStaticTableCapture(surface,state,mode)){
      if(evidence.motionPreference!=='reduce')throw new Error('Static table capture requires the actual OS reduced-motion override');
      rowPixelProof=await c.call(assertRowsInPng.toString(),[surface,shot.data]);
      if(!rowPixelProof||rowPixelProof.count<2||rowPixelProof.failures.length)throw new Error(`Final PNG has missing synthetic table row text: ${surface}/${theme}/${mode} ${JSON.stringify(rowPixelProof)}`);
    }
    console.log(`Captured ${surface}/${state} ${theme} ${mode} (${screenshots.length+1})`);
    screenshots.push({file:relative(repositoryRoot,path).replaceAll('\\','/'),surface,state,theme,viewport:{mode,width,height},capture:{width:captureWidth,height:captureHeight},fixture:{path:evidence.fixturePath,query:evidence.fixtureQuery},privacyControls:evidence.privacyControls,motionPreference:evidence.motionPreference,rowPixelProof,sha256:createHash('sha256').update(bytes).digest('hex')});
  };

  for(const theme of themes){
    await applyTheme(theme);
    for(const item of viewports){
      await viewport(item.width,item.height);
      for(const [page,heading] of Object.entries(pages)){
        // Static full-document table evidence uses the real OS accessibility
        // override from before navigation. Normal-motion rendered QA remains
        // mandatory and independently proves first/mid/settled viewport frames.
        const staticTable=requiresStaticTableCapture(page,'page',item.mode);
        if(staticTable)await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
        await navigatePage(page,heading);
        await capture(page,'page',theme,item.mode,item.width,item.height);
        if(staticTable)await c.send('Emulation.setEmulatedMedia',{features:[]});
        if(page==='settings'){
          for(const tab of settingsTabs){
            const clicked=await c.call('function(tab){const node=document.querySelector(\'[aria-controls="settings-panel-'+tab+'"]\');if(!node)return false;node.click();return true}',[tab]);
            if(!clicked)throw new Error(`Missing Settings tab ${tab}`);
            await waitFor('function(tab){return document.querySelector(\'[aria-controls="settings-panel-'+tab+'"]\')?.getAttribute("aria-selected")==="true"}',[tab],`settings tab ${tab}`);
            await sleep(180);
            await capture('settings',`tab-${tab}`,theme,item.mode,item.width,item.height);
            await captureSettingsNestedStates(tab,theme,item);
          }
        }
      }
      for(const auth of authScreens){await navigateAuth(auth.screen);await capture('auth',auth.state,theme,item.mode,item.width,item.height)}
      for(const screen of utilityScreens){await navigateUtility(screen);await capture('not-found','route-404',theme,item.mode,item.width,item.height)}
    }
  }
  c.close();
  const settingsNestedStateCount=8;
  const expectedScreenshots=themes.length*viewports.length*(Object.keys(pages).length+settingsTabs.length+authScreens.length+utilityScreens.length+settingsNestedStateCount);
  if(screenshots.length!==expectedScreenshots)throw new Error(`Expected ${expectedScreenshots} final screenshots, captured ${screenshots.length}.`);
  const manifest={schemaVersion:2,kind:'final-release-screenshots',appVersion,captureId:`${timestamp}__${shortSha}`,generatedAt,timeZone,source:context.source,baseUrl,count:screenshots.length,screenshots};
  writeFileSync(resolve(evidenceRoot,'manifest.json'),`${JSON.stringify(manifest,null,2)}\n`);
  console.log(`Final screenshot QA passed: ${screenshots.length} screenshots across light/dark application pages, Settings tabs and nested editors, auth success/failure states and the 404 surface.`);
}finally{
  if(browserSession){
    await stopBrowser(browserSession.child);
    cleanProfile(browserSession.profile);
  }
}
