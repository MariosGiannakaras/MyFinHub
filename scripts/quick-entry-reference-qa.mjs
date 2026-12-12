import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-quick-entry-reference-qa';
mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for Quick Entry reference QA.');
const port=9361;
const profile='/tmp/myfinhub-quick-entry-reference-qa-chrome';
rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
const launchBrowser=()=>spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','about:blank'],{stdio:'ignore'});
let child=launchBrowser();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function stopBrowser(){if(child.exitCode!==null)return;child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(1800)]);if(child.exitCode===null)child.kill('SIGKILL')}
async function waitHttp(url){for(let i=0;i<120;i+=1){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(120)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map();this.listeners=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result);return}for(const listener of this.listeners.get(message.method)||[])listener(message.params)}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}on(method,listener){const set=this.listeners.get(method)||new Set();set.add(listener);this.listeners.set(method,set)}async call(fn,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration:fn,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime call failed');return result.result.value}close(){this.ws?.close()}}
const assert=(value,message)=>{if(!value)throw new Error(`Quick Entry reference QA assertion failed: ${message}`)};
const approx=(value,target,tolerance=2)=>Math.abs(value-target)<=tolerance;
try{
  try{
    await waitHttp(`http://127.0.0.1:${port}/json/version`);
  }catch(firstStartError){
    // A headless Chrome process occasionally exits before opening CDP on CI;
    // retry infrastructure startup once, never an application assertion.
    console.warn('Quick Entry QA Chromium CDP startup retry:',String(firstStartError));
    await stopBrowser();
    rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
    child=launchBrowser();
    await waitHttp(`http://127.0.0.1:${port}/json/version`);
  }
  const target=await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');
  const runtimeErrors=[];const failedRequests=[];
  c.on('Runtime.exceptionThrown',params=>runtimeErrors.push(params.exceptionDetails?.text||'runtime exception'));
  c.on('Network.loadingFailed',params=>{if(!params.canceled&&params.errorText!=='net::ERR_ABORTED')failedRequests.push(`${params.errorText||'network failure'} [${params.type||'unknown'}]`)});
  const viewport=(width,height,mobile)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<140;i+=1){if(await c.call(fn,args))return;await sleep(80)}throw new Error(`Timed out waiting for ${label}`)};
  const navigate=async()=>{const url=new URL(baseUrl);url.searchParams.set('page','dashboard');url.searchParams.set('visual','1');url.searchParams.set('motion','reduced');await c.send('Page.navigate',{url:url.href});await waitFor("function(){return document.readyState==='complete'&&(document.querySelector('#main-workspace h1')?.textContent||'').includes('Οι λογαριασμοί μου')}",'Dashboard ready');await sleep(100)};
  const applyTheme=async theme=>c.call(`async function(pref){localStorage.setItem('myfinhub.theme',pref);const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(pref);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}`, [theme]);
  const openQuick=async()=>{const ok=await c.call("function(){const visible=node=>{if(!node)return false;const r=node.getBoundingClientRect(),s=getComputedStyle(node);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};const button=[...document.querySelectorAll('[data-global-quick-entry]')].find(visible);button?.focus({preventScroll:true});button?.click();return Boolean(button)}");assert(ok,'visible global Quick Entry trigger exists');await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal) .generic-kind-grid'))}",'generic Quick Entry open');
    // Framer Motion enters at scale(.97), so getBoundingClientRect() is 989.4px
    // for a 1020px desktop dialog during the first frame. Do not assert modal
    // geometry until its visual box matches its untransformed layout width.
    // The exact 1020px/7px mobile reference assertions remain unchanged.
    await waitFor("function(){const modal=document.querySelector('.quick-modal:not(.contextual-quick-modal)');if(!modal)return false;const r=modal.getBoundingClientRect(),s=getComputedStyle(modal);return modal.offsetWidth>0&&Math.abs(r.width-modal.offsetWidth)<=1&&Number(s.opacity)>=.995}",'Quick Entry Framer modal entrance settles');
  };
  const closeQuick=async()=>{await c.call("function(){document.querySelector('.quick-modal:not(.contextual-quick-modal)>header .icon-button')?.click();return true}");await sleep(60);await c.call("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const discard=dialog?[...dialog.querySelectorAll('button')].find(button=>(button.textContent||'').includes('Απόρριψη')):null;discard?.click();return Boolean(discard)}");await waitFor("function(){return !document.querySelector('.quick-modal:not(.contextual-quick-modal)')}",'Quick Entry close')};
  const nestedDiscard=async theme=>{
    const draft=await c.call("function(){return document.querySelector('.generic-quick-modal [data-autofocus=true]')?.value||''}");
    assert(Boolean(draft),'frequent preset leaves a dirty editable Quick Entry draft');
    const opened=await c.call("function(){const close=document.querySelector('.generic-quick-modal button[aria-label=\"Κλείσιμο καταχώρισης\"]');close?.click();return Boolean(close)}");
    assert(opened,'nested discard opens from the original dirty Quick Entry');
    await waitFor("function(){const d=document.querySelector('.app-confirm-dialog[role=alertdialog]');return Boolean(d&&d.getAttribute('aria-modal')==='true'&&d.getAttribute('aria-labelledby')&&d.getAttribute('aria-describedby')&&d.contains(document.activeElement))}",'nested confirmation labelled and focused');
    assert(await c.call("function(){return document.querySelectorAll('[aria-modal=true]').length===2}"),'nested confirmation preserves the original dialog');
    for(const modifiers of [0,8,0]){
      await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers});
      await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers});
      assert(await c.call("function(){const d=document.querySelector('.app-confirm-dialog[role=alertdialog]');return Boolean(d&&d.contains(document.activeElement))}"),'nested discard keyboard Tab stays in topmost alertdialog');
    }
    await shot(theme+'-quick-entry-nested-discard-desktop');
    await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await waitFor("function(){const q=document.querySelector('.generic-quick-modal');return Boolean(q&&!document.querySelector('.app-confirm-dialog')&&q.contains(document.activeElement))}",'Escape cancels only nested confirmation and restores editor focus');
    const preserved=await c.call("function(){return document.querySelector('.generic-quick-modal [data-autofocus=true]')?.value||''}");
    assert(preserved===draft,'Escape preserves unsaved finance draft');
    assert(await c.call("function(){return document.body.style.position==='fixed'&&document.documentElement.style.overscrollBehavior==='none'}"),'Escape retains the parent Quick Entry scroll lock');
    const reopened=await c.call("function(){const close=document.querySelector('.generic-quick-modal button[aria-label=\"Κλείσιμο καταχώρισης\"]');close?.click();return Boolean(close)}");
    assert(reopened,'dirty draft requests confirmation again');
    await waitFor("function(){const d=document.querySelector('.app-confirm-dialog[role=alertdialog]');return Boolean(d&&d.contains(document.activeElement))}",'reopened nested confirmation focuses');
    assert(await c.call("function(){const d=document.querySelector('.app-confirm-dialog[role=alertdialog]'),b=[...d?.querySelectorAll('button')||[]].find(x=>(x.textContent||'').trim()==='Απόρριψη');b?.click();return Boolean(b)}"),'explicit discard acknowledged');
    await waitFor("function(){return !document.querySelector('.generic-quick-modal,.app-confirm-dialog')}",'explicit discard closes both dialogs');
    await waitFor("function(){return [...document.querySelectorAll('[data-global-quick-entry]')].some(x=>x===document.activeElement)}",'nested discard restores original launcher focus');
    assert(await c.call("function(){return document.body.style.position!=='fixed'&&document.documentElement.style.overscrollBehavior!=='none'}"),'nested discard releases global scroll lock');
    await shot(theme+'-quick-entry-nested-discard-closed-desktop');
  };
  const shot=async name=>{const result=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(result.data,'base64'))};
  const noOverflow=async label=>{const overflow=await c.call("function(){return Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}");assert(overflow<=1,`${label} document overflow ${overflow}px`)};
  const modalMetrics=()=>c.call(`function(){
    const modal=document.querySelector('.quick-modal:not(.contextual-quick-modal)');const kinds=modal?.querySelector('.generic-kind-grid');const kind=[...kinds?.querySelectorAll(':scope>button')||[]];const frequent=modal?.querySelector('.frequent-strip');const chips=[...frequent?.querySelectorAll('button')||[]];const form=modal?.querySelector('.form-grid');const fields=[...form?.querySelectorAll(':scope>.quick-field')||[]];const footer=modal?.querySelector(':scope>footer');const receipt=footer?.querySelector('.receipt-quick-launch');const actions=[...footer?.querySelectorAll(':scope>button')||[]].filter(node=>node!==receipt);const rect=node=>{const r=node?.getBoundingClientRect();return r?{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null};const style=node=>node?getComputedStyle(node):null;const overlap=(a,b)=>a&&b&&Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top))>0;const rr=rect(receipt);const fr=rect(footer);const fs=style(footer);const pl=parseFloat(fs?.paddingLeft||'0')||0;const pr=parseFloat(fs?.paddingRight||'0')||0;const ars=actions.map(rect);return {modal:rect(modal),modalRadius:style(modal)?.borderTopLeftRadius||'',modalDisplay:style(modal)?.display||'',kindDisplay:style(kinds)?.display||'',kindColumns:style(kinds)?.gridTemplateColumns||'',kindCount:kind.length,kindFirst:rect(kind[0]),activeCount:kind.filter(node=>node.getAttribute('aria-pressed')==='true').length,frequentDisplay:style(frequent)?.display||'',frequentColumns:style(frequent)?.gridTemplateColumns||'',chipCount:chips.length,chipFirst:rect(chips[0]),formColumns:style(form)?.gridTemplateColumns||'',fieldCount:fields.length,fieldFirst:rect(fields[0]),footer:fr,footerContent:fr?{left:fr.left+pl,right:fr.right-pr,width:fr.width-pl-pr}:null,receipt:rr,receiptPosition:style(receipt)?.position||'',receiptSmallVisible:Boolean(receipt?.querySelector('small')&&style(receipt.querySelector('small'))?.display!=='none'),frequentLabelVisible:Boolean(frequent?.querySelector(':scope>span')&&style(frequent.querySelector(':scope>span'))?.display!=='none'),footerOverlap:ars.some(a=>overlap(rr,a)),actions:ars};
  }`);

  for(const theme of ['light','dark']){
    console.log(`Quick Entry reference QA: ${theme} desktop`);
    await viewport(1440,1000,false);await navigate();assert(await applyTheme(theme)===theme,`${theme} theme applied`);await openQuick();
    const desktop=await modalMetrics();
    assert(approx(desktop.modal.width,1020,2),`desktop modal width matches 1020 reference: ${JSON.stringify(desktop.modal)}`);
    assert(desktop.modalRadius==='22px',`desktop modal radius is 22px: ${desktop.modalRadius}`);
    assert(desktop.modalDisplay==='grid','desktop modal uses grid shell');
    assert(desktop.kindCount===8&&desktop.activeCount===1,'desktop shows eight intent cards with one selected intent');
    const intentVisual=()=>c.call("function(){const buttons=[...document.querySelectorAll('.generic-kind-grid button')];const selected=buttons.filter(b=>b.getAttribute('aria-pressed')==='true');const paint=b=>{const s=getComputedStyle(b);return [s.backgroundColor,s.borderColor,s.boxShadow].join('|')};return selected.length===1&&buttons.filter(b=>b!==selected[0]).every(b=>paint(b)!==paint(selected[0]))}");
    assert(await intentVisual(),'selected intent visually differs from every resting intent in '+theme);
    assert(await c.call("function(){const button=document.querySelectorAll('.generic-kind-grid button')[1];button?.click();return Boolean(button)}"),'select income intent');
    await waitFor("function(){return document.querySelectorAll('.generic-kind-grid button')[1]?.getAttribute('aria-pressed')==='true'}",'income intent selected');
    assert(await intentVisual(),'selected intent paint follows income selection in '+theme);
    assert(await c.call("function(){const button=document.querySelector('.generic-kind-grid button');button?.click();return Boolean(button)}"),'return to expense intent');
    await waitFor("function(){return document.querySelector('.generic-kind-grid button')?.getAttribute('aria-pressed')==='true'&&Boolean(document.querySelector('.frequent-strip button'))}",'expense intent and presets restored');
    assert(await intentVisual(),'selected intent paint follows expense selection in '+theme);
    assert(desktop.kindColumns.split(' ').length===4,`desktop intent grid has four columns: ${desktop.kindColumns}`);
    assert(desktop.kindFirst&&desktop.kindFirst.height>=93,'desktop intent cards keep 94px reference height');
    assert(desktop.chipCount>0&&desktop.frequentColumns.split(' ').length===6,`desktop frequent strip has six columns: ${desktop.frequentColumns}`);
    assert(desktop.chipFirst&&desktop.chipFirst.height>=49,'desktop frequent actions keep 50px target');
    assert(desktop.formColumns.split(' ').length===3,`desktop form has three columns: ${desktop.formColumns}`);
    assert(desktop.receiptPosition==='static'&&!desktop.footerOverlap,'desktop receipt action is a non-overlapping footer item');
    assert(desktop.receiptSmallVisible,'desktop receipt action exposes scan subtitle');assert(!desktop.frequentLabelVisible,'desktop frequent strip has no persistent section label');
    await noOverflow(`${theme} desktop`);await shot(`${theme}-quick-entry-desktop`);

    const chipState=await c.call("function(){const chip=document.querySelector('.quick-modal .frequent-strip button');if(!chip)return null;const before={pressed:chip.getAttribute('aria-pressed'),cls:chip.className,bg:getComputedStyle(chip).backgroundColor,border:getComputedStyle(chip).borderTopColor};chip.click();return before}");assert(chipState,'frequent action exists');await sleep(260);const chipAfter=await c.call("function(){const chip=document.querySelector('.quick-modal .frequent-strip button');return chip?{pressed:chip.getAttribute('aria-pressed'),cls:chip.className,bg:getComputedStyle(chip).backgroundColor,border:getComputedStyle(chip).borderTopColor}:null}");assert(chipAfter&&chipAfter.pressed===null&&!/active|selected|clicked/i.test(chipAfter.cls),`frequent action does not retain selection state: ${JSON.stringify(chipAfter)}`);assert(chipState.bg===chipAfter.bg&&chipState.border===chipAfter.border,'frequent action returns to resting visual state after activation');

    const dateOpened=await c.call("function(){const input=document.querySelector('.quick-modal .owned-date-shell input');input?.click();return Boolean(input)}");assert(dateOpened,'date field opens owned picker');await waitFor("function(){return Boolean(document.querySelector('.owned-date-popover'))}",'owned date picker');const pop=await c.call("function(){const node=document.querySelector('.owned-date-popover');const r=node?.getBoundingClientRect();const s=node?getComputedStyle(node):null;return r&&s?{width:r.width,radius:s.borderTopLeftRadius,border:s.borderTopColor,bg:s.backgroundColor}:null}");assert(pop&&pop.width<=412&&pop.radius==='18px',`desktop date picker matches reference shell: ${JSON.stringify(pop)}`);await shot(`${theme}-quick-entry-date-desktop`);await c.call("function(){document.querySelector('.owned-date-popover button[aria-label=\"Κλείσιμο ημερολογίου\"]')?.click();return true}");await waitFor("function(){return !document.querySelector('.owned-date-popover')}",'date picker close');await nestedDiscard(theme);

    console.log(`Quick Entry reference QA: ${theme} tablet`);
    await viewport(820,900,false);await navigate();await applyTheme(theme);await openQuick();const tablet=await modalMetrics();
    assert(tablet.kindColumns.split(' ').length===4,'tablet keeps four intent columns');assert(tablet.formColumns.split(' ').length===2,'tablet form uses two columns');assert(tablet.receipt&&tablet.footerContent&&approx(tablet.receipt.left,tablet.footerContent.left,2)&&approx(tablet.receipt.right,tablet.footerContent.right,2)&&approx(tablet.receipt.width,tablet.footerContent.width,3),`tablet receipt action spans footer content width: ${JSON.stringify({receipt:tablet.receipt,footerContent:tablet.footerContent})}`);assert(!tablet.footerOverlap,'tablet footer actions never overlap receipt action');await noOverflow(`${theme} tablet`);await shot(`${theme}-quick-entry-tablet`);await closeQuick();

    console.log(`Quick Entry reference QA: ${theme} mobile`);
    await viewport(375,812,true);await navigate();await applyTheme(theme);await openQuick();
    // Measure the final 375px geometry, not a Framer Motion entrance frame.
    await waitFor("function(){const modal=document.querySelector('.quick-modal:not(.contextual-quick-modal)');if(!modal)return false;const width=modal.getBoundingClientRect().width;return width>=359&&width<=362}",'mobile Quick Entry reference gutters settle');
    const mobile=await modalMetrics();
    assert(mobile.modal&&mobile.modal.width>=359&&mobile.modal.width<=362,`mobile modal respects 7px side gutters: ${JSON.stringify(mobile.modal)}`);assert(mobile.kindDisplay==='flex','mobile intent chooser becomes horizontal strip');assert(mobile.kindFirst&&mobile.kindFirst.width>=138&&mobile.kindFirst.width<=142,'mobile intent cards use 140px reference basis');assert(mobile.formColumns.split(' ').length===1,'mobile form becomes one column');assert(mobile.receipt&&mobile.footer&&mobile.receipt.width>=mobile.footer.width-27,'mobile receipt action spans footer content width');assert(!mobile.receiptSmallVisible,'mobile receipt subtitle is hidden');assert(!mobile.footerOverlap,'mobile footer actions never overlap');assert(!mobile.frequentLabelVisible,'mobile frequent strip has no persistent section label');assert(mobile.actions.length>=2&&approx(mobile.actions[0].top,mobile.actions[1].top,2),'mobile footer actions share one row');for(const action of mobile.actions)assert(action.height>=44,'mobile footer actions meet touch target');await noOverflow(`${theme} mobile`);await shot(`${theme}-quick-entry-mobile`);

    const mobileDate=await c.call("function(){const input=document.querySelector('.quick-modal .owned-date-shell input');input?.click();return Boolean(input)}");assert(mobileDate,'mobile date field opens picker');await waitFor("function(){return Boolean(document.querySelector('.owned-date-popover'))}",'mobile date picker');const mobilePop=await c.call("function(){const node=document.querySelector('.owned-date-popover');const r=node?.getBoundingClientRect();const s=node?getComputedStyle(node):null;return r&&s?{left:r.left,right:r.right,bottom:r.bottom,width:r.width,radius:s.borderTopLeftRadius}:null}");assert(mobilePop&&mobilePop.left<=1&&mobilePop.right>=374&&mobilePop.radius==='20px',`mobile date picker is full-width bottom sheet: ${JSON.stringify(mobilePop)}`);await shot(`${theme}-quick-entry-date-mobile`);await c.call("function(){document.querySelector('.owned-date-popover button[aria-label=\"Κλείσιμο ημερολογίου\"]')?.click();return true}");await waitFor("function(){return !document.querySelector('.owned-date-popover')}",'mobile date picker close');await closeQuick();

    console.log(`Quick Entry reference QA: ${theme} 320px large-text mobile guard`);
    await viewport(320,700,true);await navigate();await applyTheme(theme);await openQuick();
    await c.call("function(){document.documentElement.dataset.textSize='large';return true}");
    const narrow=await modalMetrics();
    assert(narrow.modal&&narrow.modal.left>=-1&&narrow.modal.right<=321&&narrow.modal.bottom<=701,'320px large-text modal stays inside viewport: '+JSON.stringify(narrow.modal));
    assert(narrow.actions.length>=2&&narrow.actions.every(rect=>rect.height>=44)&&!narrow.footerOverlap,'320px large-text footer actions and receipt remain separate, hittable and visible');
    await noOverflow(`${theme} 320px large-text Quick Entry`);
    await shot(`${theme}-quick-entry-large-text-mobile-320`);
    await closeQuick();
  }

  assert(runtimeErrors.length===0,`runtime exceptions: ${runtimeErrors.join(' | ')}`);assert(failedRequests.length===0,`network loading failures: ${failedRequests.join(' | ')}`);
  c.close();console.log('Quick Entry reference rendered QA passed.');
}finally{await stopBrowser();rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100})}