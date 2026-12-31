import { inspectIconPresentation, inspectSettledPresentation } from './icon-presentation-check.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';
mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for Planning forecast QA.');
// Use the same isolated CDP bootstrap already proven by the Reports/Provider QA owners.
const port=await new Promise((resolve,reject)=>{
  const listener=createServer();
  listener.once('error',reject);
  listener.listen(0,'127.0.0.1',()=>{
    const address=listener.address();
    listener.close(error=>{
      if(error)reject(error);
      else if(!address||typeof address==='string')reject(new Error('Planning QA could not reserve a Chromium CDP port.'));
      else resolve(address.port);
    });
  });
});
const profile=await mkdtemp(join(tmpdir(),'myfinhub-planning-forecast-qa-chrome-'));
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','about:blank'],{stdio:['ignore','ignore','pipe']});
let chromiumDiagnostics='';
child.stderr?.on('data',chunk=>{chromiumDiagnostics=(chromiumDiagnostics+chunk.toString()).slice(-4096)});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<120;i++){try{const response=await fetch(url);if(response.ok)return}catch{}if(child.exitCode!==null||child.signalCode!==null)throw new Error(`Chromium exited before CDP ready (exit ${child.exitCode}, signal ${child.signalCode}): ${chromiumDiagnostics}`);await sleep(150)}throw new Error(`Timed out waiting for ${url} (Chrome exit ${child.exitCode}, signal ${child.signalCode}): ${chromiumDiagnostics}`)}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map();this.listeners=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result);return}for(const fn of this.listeners.get(message.method)||[])fn(message.params)}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}on(method,fn){const list=this.listeners.get(method)||[];list.push(fn);this.listeners.set(method,list)}async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}close(){this.ws?.close()}}
const assert=(value,message)=>{if(!value)throw new Error(`Planning forecast QA assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');
  const runtimeErrors=[];const failedRequests=[];c.on('Runtime.exceptionThrown',params=>runtimeErrors.push(params.exceptionDetails?.text||'runtime exception'));c.on('Network.loadingFailed',params=>{if(!params.canceled&&params.errorText!=='net::ERR_ABORTED')failedRequests.push(`${params.errorText||'network failure'} [${params.type||'unknown'}]`)});
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  const urlFor=(state='',text='normal')=>{const url=new URL(baseUrl);url.searchParams.set('page','planning');if(state)url.searchParams.set('state',state);if(text!=='normal')url.searchParams.set('text',text);return url.href};
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const navigate=async(state='',width=1440,height=1000,text='normal')=>{await viewport(width,height);await c.send('Page.navigate',{url:urlFor(state,text)});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός & πρόβλεψη')}",'planning heading');await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='false'&&!document.querySelector('.planning-portfolio-trend .recharts-wrapper')&&!document.querySelector('.forecast-chart .recharts-wrapper')}",'Planning masked reload');assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');button?.click();return Boolean(button)}"),'explicit Planning reveal');await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='true'}",'Planning revealed');await sleep(160)};
  const screenshot=async name=>{let settled;for(let attempt=0;attempt<120;attempt++){settled=await c.call(inspectSettledPresentation.toString(),[null,true]);if(settled.ready)break;await sleep(50)}assert(settled?.ready,'settled Planning capture '+name+': '+JSON.stringify(settled));const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};
  const noOverflow=async label=>{const value=await c.call("function(){return Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}");assert(value<=1,`${label} horizontal overflow ${value}px`)};
  const noUnnamed=async label=>{const offenders=await c.call("function(){return [...document.querySelectorAll('#main-workspace button,#main-workspace summary')].filter(el=>{const r=el.getBoundingClientRect();if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden')return false;return !(el.getAttribute('aria-label')||el.getAttribute('title')||(el.textContent||'').trim())}).map(el=>el.outerHTML.slice(0,150))}");assert(offenders.length===0,`${label} unnamed controls: ${offenders.join(' | ')}`)};
  const touchTargets=async label=>{const offenders=await c.call("function(){return [...document.querySelectorAll('#main-workspace button,#main-workspace summary,.mobile-nav button,.topbar button')].filter(el=>{const r=el.getBoundingClientRect();if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden'||el.disabled)return false;return r.width<40||r.height<40}).map(el=>({name:el.getAttribute('aria-label')||(el.textContent||'').trim().slice(0,45),w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)}))}");assert(offenders.length===0,`${label} touch targets below 40px: ${JSON.stringify(offenders.slice(0,8))}`)};
  const clickText=async(selector,text)=>{const clicked=await c.call("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>(item.textContent||'').trim().includes(text));if(!node)return false;node.click();return true}",[selector,text]);assert(clicked,`missing clickable ${text}`)};
  const setInput=async(label,value)=>{const changed=await c.call("function(label,value){const labels=[...document.querySelectorAll('label')];const target=labels.find(node=>(node.querySelector(':scope > span')?.textContent||'').includes(label));const input=target?.querySelector('input');if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[label,value]);assert(changed,`missing input ${label}`)};
  const currentLiquidity=()=>c.call("function(){return document.querySelector('.planning-summary-grid>article:nth-child(3) b')?.textContent||''}");
  const approvedDesktopState=()=>c.call("function(){const grid=document.querySelector('.planning-account-cards'),trend=document.querySelector('.planning-portfolio-trend'),cards=[...document.querySelectorAll('.planning-account-card')],states=cards.map(card=>card.getAttribute('data-forecast-state')||''),area=[...document.querySelectorAll('.planning-portfolio-trend .recharts-area path')].find(path=>{try{const b=path.getBBox();return b.width>2&&b.height>2}catch{return false}}),stable=cards.find(card=>card.getAttribute('data-forecast-state')==='stable'),material=cards.find(card=>card.getAttribute('data-forecast-state')!=='stable');const gridStyle=grid?getComputedStyle(grid):null,stableStyle=stable?getComputedStyle(stable):null,materialStyle=material?getComputedStyle(material):null;const firstStable=states.indexOf('stable'),lastMaterial=Math.max(-1,...states.map((state,index)=>state&&state!=='stable'?index:-1));return {trend:Boolean(trend),paintedArea:Boolean(area),kpis:document.querySelectorAll('.planning-approved-forecast .planning-forecast-kpi').length,cards:cards.length,states,semanticStates:states.every(state=>['negative','low','declining','growing','stable'].includes(state)),materialBeforeStable:firstStable<0||lastMaterial<firstStable,falseChevrons:document.querySelectorAll('.planning-account-card>header .lucide-chevron-right').length,gridColumns:gridStyle?.gridTemplateColumns.trim().split(/\\s+/).filter(Boolean).length||0,gridWidth:grid?.getBoundingClientRect().width||0,stableShadow:stableStyle?.boxShadow||'',materialShadow:materialStyle?.boxShadow||''}}");
  const pressEscape=async()=>{for(const type of ['keyDown','keyUp'])await c.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27})};

  console.log('Planning QA: desktop forecast hierarchy and 30/60/90 controls');
  await navigate();assert((await c.call("function(){return document.querySelectorAll('.planning-summary-grid>article').length}"))===4,'four planning summary cards');assert((await c.call("function(){return document.querySelectorAll('.horizon-control button').length}"))===3,'30/60/90 controls');assert(await c.call("function(){return document.body.textContent.includes('ντετερμινιστική προβολή')&&document.body.textContent.includes('Οι εσωτερικές μεταφορές')}") ,'deterministic assumptions are explicit');for(const horizon of ['60 ημέρες','90 ημέρες','30 ημέρες']){await clickText('.horizon-control button',horizon);await sleep(80);assert(await c.call("function(text){return [...document.querySelectorAll('.horizon-control button')].some(button=>button.textContent.includes(text)&&button.getAttribute('aria-pressed')==='true')}",[horizon]),`${horizon} selection is reflected`)}
  for(const [width,theme,textSize='normal'] of [[1442,'light'],[1343,'dark'],[1202,'light','compact'],[1200,'dark','large'],[1100,'dark'],[1100,'dark','large']]){
    await navigate('planning-overdue',width,931,textSize);
    const result=await c.call(`async function(theme){
      const {applyThemePreference}=await import('/src/lib/theme.ts');
      applyThemePreference(theme);
      await document.fonts.ready;
      const scrollport=document.querySelector('.planning-approved-table-wrap');
      scrollport.style.overflowY='scroll';
      scrollport.style.scrollbarGutter='stable';
      const row=document.querySelector('[data-planning-row="qa-scheduled-transfer"]');
      const pill=row?.querySelector('.planning-status-pill');
      const label=pill?.querySelector('span');
      const pillRect=pill?.getBoundingClientRect(),labelRect=label?.getBoundingClientRect();
      const dot=pill?.querySelector('i')?.getBoundingClientRect();
      const marks=[...row?.querySelectorAll('.bank-brand-mark')||[]];
      const halos=marks.map(mark=>getComputedStyle(mark).boxShadow);
      const right=scrollport.getBoundingClientRect().left+scrollport.clientWidth;
      const contained=control=>{
        const cell=control.closest('td');
        const bounds=control.getBoundingClientRect();
        const text=[...control.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim());
        if(!text)return false;
        const range=document.createRange();
        range.selectNodeContents(text);
        const lines=[...range.getClientRects()];
        return control.scrollWidth<=control.clientWidth+1&&bounds.right<=Math.min(right,cell.getBoundingClientRect().right)-1&&lines.length===1&&lines[0].right<=bounds.right;
      };
      const kinds=[...scrollport.querySelectorAll('.planning-kind-chip')];
      const actions=[...scrollport.querySelectorAll('.planning-row-menu>summary')];
      const kindFit=kinds.some(kind=>kind.textContent.trim()==='Πληρωμή')&&kinds.every(contained);
      const menuFit=actions.length>0&&actions.every(contained);
      return {label:label?.textContent,kindFit,menuFit,fits:!!(pillRect&&labelRect&&dot&&dot.width>=6&&labelRect.right<=pillRect.right-4&&pillRect.right<=pill.parentElement.getBoundingClientRect().right),halos};
    }`,[theme]);
    assert(result.label==='Ληξιπρόθεσμη'&&result.fits,`WIN-07 full overdue label at ${width}/${theme}: ${JSON.stringify(result)}`);
    assert(result.kindFit&&result.menuFit,`WIN-07 Planning movement type and action remain contained at ${width}/${textSize}: ${JSON.stringify(result)}`);
    assert(result.halos.length===2&&result.halos.every(shadow=>shadow==='none'),`WIN-08 provider marks without halos: ${JSON.stringify(result.halos)}`);
    // Planning retains light logo plates even in dark mode. Check actual
    // registered image selection on both the scheduled table and forecast cards.
    await waitFor("function(theme){const marks=[...document.querySelectorAll('.planning-approved [data-bank-logo-source=provider-storage],.planning-account-cards [data-bank-logo-source=provider-storage],.planning-approved-table [data-bank-logo-source=provider-storage]')].filter(node=>node.getClientRects().length);return document.documentElement.dataset.theme===theme&&marks.length>0&&marks.every(node=>node.dataset.bankBrandTone==='light'&&node.querySelector('img')?.complete&&node.querySelector('img')?.naturalWidth>0)}",'Planning fixed light provider artwork loads',[theme]);
    const art=await c.call("function(){const marks=[...document.querySelectorAll('.planning-account-cards [data-bank-brand=revolut][data-bank-logo-source=provider-storage]')].filter(node=>node.getClientRects().length);return marks.map(node=>({url:new URL(node.querySelector('img').src).pathname,background:getComputedStyle(node).backgroundImage,filter:getComputedStyle(node.querySelector('img')).filter}))}");
    assert(art.length>0&&art.every(mark=>mark.url.endsWith('/revolut-logo-light.svg')&&mark.background!=='none'&&mark.filter==='none'),'Planning Revolut uses matching light plate artwork '+width+'/'+theme+': '+JSON.stringify(art));
    const labels=await c.call(inspectIconPresentation.toString(),['.planning-account-route>span>b,.planning-account-card>header>b,.planning-account-horizons small','label']);
    assert(labels.count>=4&&labels.failures.length===0,`Planning account names and horizon labels remain fully readable at ${width}/${theme}/${textSize}: ${JSON.stringify(labels)}`);
    await noOverflow('Planning account identity '+width);
    await screenshot(`planning-overdue-marks-${width}-${theme}-${textSize}`);
  }
  await navigate();
  let approved=await approvedDesktopState();assert(approved.trend&&approved.paintedArea&&approved.kpis===3,'approved Planning paints one aggregate portfolio trend alongside the 30/60/90 KPIs');assert(approved.cards>0&&approved.semanticStates&&approved.materialBeforeStable,'forecast account cards use semantic risk/movement states and prioritize material trajectories before stable accounts');assert(approved.falseChevrons===0,'forecast account cards do not expose a false navigation chevron');assert(approved.gridColumns===4&&approved.gridWidth<=1321,'1440px Planning keeps the approved bounded four-column account rhythm');
  await clickText('.planning-detail-toggle','Αναλυτική πρόβλεψη');await waitFor("function(){const details=document.querySelector('#planning-approved-details'),button=document.querySelector('.planning-detail-toggle');if(!details||details.hidden)return false;const rect=details.getBoundingClientRect();return button?.getAttribute('aria-expanded')==='true'&&rect.top<innerHeight&&rect.bottom>0}",'nearby Planning forecast details');await screenshot('planning-forecast-details-nearby');await clickText('.planning-detail-toggle','Αναλυτική πρόβλεψη');await waitFor("function(){return Boolean(document.querySelector('#planning-approved-details')?.hidden)}",'Planning forecast details close');
  await noOverflow('planning desktop');await noUnnamed('planning desktop');await screenshot('planning-forecast-desktop');
  for(const [width,height,label] of [[1920,1080,'1920'],[2560,1440,'2560']]){await navigate('',width,height);approved=await approvedDesktopState();assert(approved.gridColumns===4&&approved.gridWidth<=1321,`${label}px Planning keeps four bounded forecast columns instead of auto-fit proliferation: ${JSON.stringify(approved)}`);await noOverflow(`planning wide ${label}`);await screenshot(`planning-forecast-wide-${label}`)}
  await navigate();

  console.log('Planning QA: modal focus and Escape');
  await clickText('button','Νέα προγραμματισμένη');await waitFor("function(){return Boolean(document.querySelector('.planning-editor[role=dialog]'))}",'planning editor');assert(await c.call("function(){return document.querySelector('.planning-editor input[data-autofocus=true]')===document.activeElement}"),'scheduled editor autofocus');await pressEscape();await waitFor("function(){return !document.querySelector('.planning-editor')}",'planning editor Escape close');

  console.log('Planning QA: create does not change actual balance, complete is atomic, undo/redo restores both sides');
  const before=await currentLiquidity();await clickText('button','Νέα προγραμματισμένη');await setInput('Ποσό','44.55');await setInput('Περιγραφή','QA scheduled create');await clickText('.planning-editor .save-button','Προσθήκη στο πρόγραμμα');await waitFor("function(){return [...document.querySelectorAll('.scheduled-row')].some(row=>row.textContent.includes('QA scheduled create'))}",'created scheduled row');const afterCreate=await currentLiquidity();assert(afterCreate===before,'pending scheduled creation does not affect current liquidity');
  const editScheduled=await c.call("function(){const row=[...document.querySelectorAll('.scheduled-row')].find(node=>node.textContent.includes('QA scheduled create'));const button=row?.querySelector('button[aria-label^=\"Επεξεργασία\"]');button?.click();return Boolean(button)}");assert(editScheduled,'scheduled edit action opens');
  await waitFor("function(){return Boolean(document.querySelector('.planning-editor[role=dialog]'))}",'scheduled edit dialog');
  await setInput('Περιγραφή','QA scheduled updated');
  await setInput('Ποσό','45.50');
  await clickText('.planning-editor .save-button','Αποθήκευση αλλαγών');
  await waitFor("function(){const rows=[...document.querySelectorAll('.scheduled-row')];return rows.some(row=>row.textContent.includes('QA scheduled updated'))&&!rows.some(row=>row.textContent.includes('QA scheduled create'))}",'scheduled edit save');
  assert((await currentLiquidity())===before,'editing pending scheduled item still does not affect current liquidity');
  const opened=await c.call("function(){const row=[...document.querySelectorAll('.scheduled-row')].find(node=>node.textContent.includes('QA scheduled updated'));const button=[...row?.querySelectorAll('button')||[]].find(node=>node.textContent.includes('Ολοκλήρωση'));button?.click();return Boolean(button)}");assert(opened,'completion action opens');await waitFor("function(){return Boolean(document.querySelector('.completion-dialog'))}",'completion dialog');await setInput('Πραγματικό ποσό','40');await clickText('.completion-dialog .save-button','Καταχώριση πραγματικής κίνησης');await waitFor("function(){return [...document.querySelectorAll('.scheduled-history-list>div')].some(row=>row.textContent.includes('QA scheduled updated')&&row.textContent.includes('Ολοκληρώθηκε'))}",'completed scheduled history');const afterComplete=await currentLiquidity();assert(afterComplete!==before,'completion posts a real same-day event and changes current liquidity');await c.call("function(){document.querySelector('.top-actions button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]')?.click();return true}");await waitFor("function(){return [...document.querySelectorAll('.scheduled-row')].some(row=>row.textContent.includes('QA scheduled updated'))}",'undo completion');assert((await currentLiquidity())===before,'undo restores actual balance and scheduled pending state together');await c.call("function(){document.querySelector('.top-actions button[aria-label=\"Επαναφορά τελευταίας αναιρεμένης αλλαγής\"]')?.click();return true}");await waitFor("function(){return [...document.querySelectorAll('.scheduled-history-list>div')].some(row=>row.textContent.includes('QA scheduled updated')&&row.textContent.includes('Ολοκληρώθηκε'))}",'redo completion');assert((await currentLiquidity())===afterComplete,'redo reapplies completed scheduled item and actual event together');

  console.log('Planning QA: skip and cancel preserve audit history through owned confirmations');
  const skipped=await c.call("function(){const row=document.querySelector('[data-scheduled-id=\"qa-scheduled-transfer\"]');const button=row?.querySelector('button[aria-label^=\"Παράλειψη\"]');button?.click();return Boolean(button)}");assert(skipped,'skip action exists');await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'skip confirmation');assert(await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');return Boolean(dialog&&dialog.textContent.includes('Παράλειψη προγραμματισμένης'))}"),'skip uses app-owned confirmation');await sleep(180);await screenshot('confirm-planning-skip');await clickText('[role=alertdialog] .save-button','Παράλειψη');await waitFor("function(){return !document.querySelector('[role=alertdialog]')}",'skip confirmation close');await waitFor("function(){return [...document.querySelectorAll('.scheduled-history-list>div')].some(row=>row.textContent.includes('Μεταφορά στον στόχο')&&row.textContent.includes('Παραλείφθηκε'))}",'skipped history');const cancelled=await c.call("function(){const row=document.querySelector('[data-scheduled-id=\"qa-scheduled-expense\"]');const button=row?.querySelector('button[aria-label^=\"Ακύρωση\"]');button?.click();return Boolean(button)}");assert(cancelled,'cancel action exists');await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'cancel confirmation');assert(await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');return Boolean(dialog&&dialog.getAttribute('data-tone')==='destructive'&&dialog.textContent.includes('Ακύρωση προγραμματισμένης'))}"),'cancel uses destructive app-owned confirmation');
  assert(await c.call("function(){const buttons=[...document.querySelectorAll('[role=alertdialog] footer button')];return buttons.length===2&&buttons[0].textContent.trim()==='Διατήρηση'&&buttons[1].textContent.trim()==='Ακύρωση'&&buttons[0].classList.contains('secondary')&&buttons[1].classList.contains('destructive-action')}"),'scheduled cancellation shows separate safe keep and destructive action labels');
  await clickText('[role=alertdialog] footer button','Διατήρηση');
  await waitFor("function(){return !document.querySelector('[role=alertdialog]')}",'safe keep closes cancellation confirmation');
  assert(await c.call("function(){const row=document.querySelector('[data-scheduled-id=qa-scheduled-expense]');return Boolean(row&&row.querySelector('button[aria-label^=Ακύρωση]')&&!row.textContent.includes('Ακυρώθηκε'))}"),'safe keep retains pending scheduled item without a cancellation write');
  const reopened=await c.call("function(){const button=document.querySelector('[data-scheduled-id=qa-scheduled-expense] button[aria-label^=Ακύρωση]');button?.click();return Boolean(button)}");
  assert(reopened,'destructive cancellation remains available after safe keep');
  await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'reopened scheduled cancellation confirmation');
  await sleep(180);await screenshot('confirm-planning-cancel');await clickText('[role=alertdialog] .save-button','Ακύρωση');await waitFor("function(){return !document.querySelector('[role=alertdialog]')}",'cancel confirmation close');await waitFor("function(){return [...document.querySelectorAll('.scheduled-history-list>div')].some(row=>row.textContent.includes('Ετήσια ασφάλεια')&&row.textContent.includes('Ακυρώθηκε'))}",'cancelled history');await noOverflow('planning lifecycle desktop');

  console.log('Planning QA: rejected create, completion and lifecycle receipts preserve state');
  const rejectedUrl=new URL(urlFor());rejectedUrl.searchParams.set('scheduled-save-failure','1');
  await viewport(1440,1000);
  await c.send('Page.navigate',{url:rejectedUrl.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning receipt fixture');await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'Planning rejected receipt fixture');
  await clickText('button','Νέα προγραμματισμένη');
  await waitFor("function(){return Boolean(document.querySelector('.planning-editor[role=dialog]'))}",'Planning create editor');
  await setInput('Ποσό','80');
  await clickText('.planning-editor .editor-actions button','Προσθήκη στο πρόγραμμα');
  await waitFor("function(){return Boolean(document.querySelector('.planning-editor #scheduled-editor-error[role=alert]'))}",'Planning rejected create receipt');
  assert(await c.call("function(){return Boolean(document.querySelector('.planning-editor'))&&document.querySelector('.planning-editor input[data-autofocus]')?.value==='80'}"),'rejected create retains editor and amount');
  await screenshot('planning-scheduled-create-receipt-failure-desktop');
  // Reproduce the failure at the actual mobile viewport. A desktop error
  // followed by a resize would not prove the mobile alert is visible.
  await viewport(390,844);
  await c.send('Page.navigate',{url:rejectedUrl.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning receipt fixture');await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))&&[...document.querySelectorAll('button')].some(node=>(node.textContent||'').includes('Νέα προγραμματισμένη'))}",'mobile rejected receipt fixture');
  await clickText('button','Νέα προγραμματισμένη');
  await waitFor("function(){return Boolean(document.querySelector('.planning-editor[role=dialog]'))}",'mobile Planning create dialog');
  await setInput('Ποσό','80');
  await clickText('.planning-editor .editor-actions button','Προσθήκη στο πρόγραμμα');
  await waitFor("function(){const dialog=document.querySelector('.planning-editor');const alert=dialog?.querySelector('#scheduled-editor-error[role=alert]');const footer=dialog?.querySelector('.editor-actions');if(!alert||!footer)return false;const e=alert.getBoundingClientRect(),f=footer.getBoundingClientRect(),d=dialog.getBoundingClientRect();return e.height>0&&e.top>=d.top&&e.bottom<=f.top-2}",'mobile scheduled save error is visible above sticky footer');
  await noOverflow('Planning rejected create receipt mobile');
  await screenshot('planning-scheduled-create-receipt-failure-mobile');

  await viewport(1440,1000);
  await c.send('Page.navigate',{url:rejectedUrl.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning receipt fixture');await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');
  await waitFor("function(){return Boolean(document.querySelector('.scheduled-row'))}",'Planning scheduled row');
  await clickText('.scheduled-row .scheduled-actions button','Ολοκλήρωση');
  await waitFor("function(){return Boolean(document.querySelector('.completion-dialog'))}",'Planning completion editor');
  await clickText('.completion-dialog .editor-actions button','Καταχώριση πραγματικής κίνησης');
  await waitFor("function(){return Boolean(document.querySelector('.completion-dialog #scheduled-complete-error[role=alert]'))}",'Planning rejected atomic completion');
  assert(await c.call("function(){return Boolean(document.querySelector('.completion-dialog'))&&document.querySelector('.scheduled-history-list')?.textContent?.includes('Ολοκληρώθηκε')!==true}"),'failed completion keeps scheduled item pending');
  await screenshot('planning-scheduled-complete-receipt-failure-desktop');

  await c.send('Page.navigate',{url:rejectedUrl.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning receipt fixture');await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');
  await waitFor("function(){return Boolean(document.querySelector('[data-scheduled-id=qa-scheduled-transfer]'))}",'Planning lifecycle row');
  const failedSkip=await c.call("function(){const node=document.querySelector('[data-scheduled-id=qa-scheduled-transfer] button[aria-label^=Παράλειψη]');node?.click();return Boolean(node)}");
  assert(failedSkip,'Planning skip confirms correct row');
  await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'Planning skip dialog');
  await clickText('[role=alertdialog] button','Παράλειψη');
  await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog] [role=alert]'))}",'Planning rejected skip receipt error');
  await screenshot('planning-scheduled-skip-receipt-failure-desktop');

  console.log('Planning QA: pending scheduled receipt keeps confirmation locked until durable success');
  const pendingUrl=new URL(urlFor());pendingUrl.searchParams.set('scheduled-save-pending','1');
  await c.send('Page.navigate',{url:pendingUrl.href});
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Προγραμματισμός')}",'planning receipt fixture');await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');
  await waitFor("function(){return Boolean(document.querySelector('[data-scheduled-id=qa-scheduled-transfer]'))}",'Planning pending fixture');
  const pendingSkip=await c.call("function(){const node=document.querySelector('[data-scheduled-id=qa-scheduled-transfer] button[aria-label^=Παράλειψη]');node?.click();return Boolean(node)}");
  assert(pendingSkip,'Planning pending skip exists');
  await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'Planning pending skip confirmation');
  await clickText('[role=alertdialog] button','Παράλειψη');
  await waitFor("function(){return document.querySelector('[role=alertdialog][aria-busy=true] button:last-child')?.disabled===true}",'Planning pending receipt blocks duplicate confirmation');
  await viewport(390,844);
  await noOverflow('Planning pending receipt mobile');
  await screenshot('planning-scheduled-skip-receipt-pending-mobile');
  await c.call("function(){globalThis.__myfinhubQaCompleteScheduledReceipt?.();return true}");
  await waitFor("function(){return !document.querySelector('[role=alertdialog]')}",'Planning confirm closes after receipt');
  await waitFor("function(){return [...document.querySelectorAll('.scheduled-history-list>div')].some(row=>row.textContent.includes('Μεταφορά στον στόχο')&&row.textContent.includes('Παραλείφθηκε'))}",'Planning skip committed on receipt');

  console.log('Planning QA: negative and extreme forecast states');
  await navigate('forecast-negative');assert(await c.call("function(){return Boolean(document.querySelector('.forecast-account.danger'))&&document.body.textContent.includes('Αρνητικό από')}") ,'negative account date is explicit');await screenshot('planning-forecast-negative');await navigate('extreme',1440,1000);await noOverflow('planning extreme desktop');const extremeInitial=await c.call("function(){return {rows:document.querySelectorAll('.scheduled-row').length,more:(document.querySelector('.planning-scheduled-more')?.textContent||'').trim()}}");assert(extremeInitial.rows>0&&extremeInitial.rows<=12,`extreme scheduled list should start bounded: ${JSON.stringify(extremeInitial)}`);assert(extremeInitial.more.includes('Προβολή περισσότερων'),`extreme scheduled list should expose progressive expansion: ${JSON.stringify(extremeInitial)}`);await clickText('.planning-scheduled-more','Προβολή περισσότερων');await waitFor("function(before){return document.querySelectorAll('.scheduled-row').length>before}",'extreme scheduled list expansion',[extremeInitial.rows]);const extremeExpanded=await c.call("function(){return document.querySelectorAll('.scheduled-row').length}");assert(extremeExpanded>extremeInitial.rows,`extreme scheduled list expands beyond initial slice: ${extremeInitial.rows} -> ${extremeExpanded}`);await navigate('extreme',1100,720);
  const compactForecast=await c.call("function(){const summary=document.querySelector('.planning-forecast-summary'),intro=summary?.querySelector('.planning-forecast-intro'),kpis=[...summary?.querySelectorAll('.planning-forecast-kpi')||[]],action=summary?.querySelector('.planning-detail-toggle');if(!summary||!intro||kpis.length!==3||!action)return null;const box=summary.getBoundingClientRect(),ib=intro.getBoundingClientRect(),ab=action.getBoundingClientRect(),rects=kpis.map(k=>k.getBoundingClientRect());return {within:rects.every(rect=>rect.left>=box.left-1&&rect.right<=box.right+1),separateRows:rects.every(rect=>rect.top>=ib.bottom-1&&rect.bottom<=ab.top+1),disjoint:rects.every((rect,i)=>i===0||rect.left>=rects[i-1].right-1),numbersFit:kpis.every(k=>{const b=k.querySelector('b');return b&&b.scrollWidth<=b.clientWidth+1})}}");
  assert(compactForecast&&compactForecast.within&&compactForecast.separateRows&&compactForecast.disjoint&&compactForecast.numbersFit,'1100px Planning forecast KPIs must be readable without overlap: '+JSON.stringify(compactForecast));
  const negativeAxis=await c.call("function(){const root=document.querySelector('.planning-portfolio-trend'),ticks=[...root.querySelectorAll('svg text')].filter(node=>(node.textContent||'').includes('€'));if(!root)return null;const bounds=root.getBoundingClientRect();return {rootLeft:bounds.left,rootRight:bounds.right,ticks:ticks.map(node=>{const box=node.getBoundingClientRect();return {label:(node.textContent||'').trim(),left:box.left,right:box.right,width:box.width}})}}");
  assert(negativeAxis&&negativeAxis.ticks.length>=2&&negativeAxis.ticks.every(tick=>(tick.label.startsWith('-')||tick.label.startsWith('−'))&&tick.left>=negativeAxis.rootLeft+8&&tick.right<=negativeAxis.rootRight-8),'1100px extreme negative portfolio axis must retain visible minus signs without clipping: '+JSON.stringify(negativeAxis));
  await screenshot('planning-forecast-extreme-compact-desktop');
  const scrollOwner=await c.call("function(){const node=document.querySelector('.planning-approved-table-wrap');if(!node)return null;node.scrollIntoView({block:'center',behavior:'instant'});node.focus();return {focused:document.activeElement===node,tabIndex:node.tabIndex,role:node.getAttribute('role'),label:document.getElementById(node.getAttribute('aria-labelledby'))?.textContent}}");
  assert(scrollOwner?.focused&&scrollOwner.tabIndex===0&&scrollOwner.role==='region'&&scrollOwner.label==='Προγραμματισμένες κινήσεις','scheduled scrollport is named and keyboard reachable');
  await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35});
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35});
  await waitFor("function(){const node=document.querySelector('.planning-approved-table-wrap');return node&&node.scrollHeight-node.clientHeight>0&&Math.abs(node.scrollTop-(node.scrollHeight-node.clientHeight))<=1}",'keyboard End reaches final scheduled row');
  const wheelTarget=await c.call("function(){const n=document.querySelector('.planning-approved-table-wrap'),r=n.getBoundingClientRect();return {x:r.left+r.width/2,y:(Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2,max:n.scrollHeight-n.clientHeight}}");
  await c.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:wheelTarget.x,y:wheelTarget.y,deltaX:0,deltaY:-180});
  await waitFor("function(){const n=document.querySelector('.planning-approved-table-wrap');return n.scrollTop<n.scrollHeight-n.clientHeight-1}",'physical wheel reaches earlier scheduled rows');
  await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35});
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35});
  await waitFor("function(){const n=document.querySelector('.planning-approved-table-wrap');return Math.abs(n.scrollTop-(n.scrollHeight-n.clientHeight))<=1}",'keyboard returns to final scheduled row after wheel');
  const reachability=await c.call("function(){const scroller=document.querySelector('.planning-approved-table-wrap'),rows=[...document.querySelectorAll('.planning-approved-table tbody tr')],last=rows.at(-1);if(!scroller||!last)return null;const max=scroller.scrollHeight-scroller.clientHeight;scroller.scrollIntoView({block:'end',behavior:'instant'});scroller.scrollTop=scroller.scrollHeight;const bounds=scroller.getBoundingClientRect(),row=last.getBoundingClientRect();const summary=last.querySelector('.planning-row-menu>summary');summary?.click();return {count:rows.length,max,scrollTop:scroller.scrollTop,scrollWithin:max>0&&Math.abs(scroller.scrollTop-max)<=1,lastRowVisible:row.bottom<=bounds.bottom+1&&row.top>=bounds.top-1,popupExists:Boolean(summary)}}");
  assert(reachability&&reachability.count>=18&&reachability.scrollWithin&&reachability.lastRowVisible&&reachability.popupExists,'200%-equivalent Planning desktop must scroll to last scheduled row: '+JSON.stringify(reachability));
  await sleep(100);
  const popupVisibility=await c.call("function(){const scroller=document.querySelector('.planning-approved-table-wrap'),last=document.querySelector('.planning-approved-table tbody tr:last-child'),popup=last?.querySelector('.planning-row-menu[open]>div');if(!scroller||!popup)return null;const outer=scroller.getBoundingClientRect(),rect=popup.getBoundingClientRect(),midX=(rect.left+rect.right)/2,midY=(rect.top+rect.bottom)/2,hit=document.elementFromPoint(midX,midY);return {top:rect.top,bottom:rect.bottom,scrollerTop:outer.top,scrollerBottom:outer.bottom,popupHeight:rect.height,within:rect.top>=outer.top-1&&rect.bottom<=outer.bottom+1,withinViewport:rect.top>=0&&rect.bottom<=innerHeight+1,hitInside:Boolean(hit&&popup.contains(hit))}}");
  await screenshot('planning-scheduled-last-row-menu-1100');
  assert(popupVisibility&&popupVisibility.within&&popupVisibility.withinViewport&&popupVisibility.hitInside,'Planning last-row action menu must remain visible and clickable within nested scroll viewport: '+JSON.stringify(popupVisibility));
  await navigate('extreme',1202,931,'compact');
  const firstAction=await c.call(`async function(){
    const {applyThemePreference}=await import('/src/lib/theme.ts');
    applyThemePreference('dark');
    await document.fonts.ready;
    const scroller=document.querySelector('.planning-approved-table-wrap');
    const summary=scroller?.querySelector('tbody summary');
    if(!summary)return null;
    const trigger=summary.getBoundingClientRect();
    const action=document.querySelector('.planning-detail-toggle').getBoundingClientRect();
    const numbers=[...document.querySelectorAll('.planning-forecast-kpi>b')];
    const amount=scroller.querySelector('tbody td.amount>b');
    const fitsOnOneLine=element=>{
      const owner=element.getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents(element);
      const rects=[...range.getClientRects()];
      return rects.length>0&&rects.every(rect=>Math.abs(rect.top-rects[0].top)<1&&rect.left>=owner.left-1&&rect.right<=owner.right+1);
    };
    const forecastFits=numbers.length===3&&numbers.every(number=>fitsOnOneLine(number)&&number.getBoundingClientRect().top>=action.bottom);
    return {x:(trigger.left+trigger.right)/2,y:(trigger.top+trigger.bottom)/2,height:Math.ceil(trigger.bottom)+100,tableBottom:scroller.getBoundingClientRect().bottom,pageTop:scrollY,forecastFits,amountFits:fitsOnOneLine(amount)};
  }`);
  assert(firstAction&&firstAction.height<firstAction.tableBottom&&firstAction.pageTop===0,'Planning outer viewport must cut across the first row menu area before scrolling: '+JSON.stringify(firstAction));
  assert(firstAction.forecastFits&&firstAction.amountFits,'1202px Planning must keep large forecast and scheduled amounts on one line: '+JSON.stringify(firstAction));
  await viewport(1202,firstAction.height);
  await c.send('Input.dispatchMouseEvent',{type:'mousePressed',x:firstAction.x,y:firstAction.y,button:'left',clickCount:1});
  await c.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:firstAction.x,y:firstAction.y,button:'left',clickCount:1});
  await waitFor("function(){return Boolean(document.querySelector('.planning-row-menu[open]>div'))}",'first Planning row actions open');
  await sleep(100);
  const firstPopup=await c.call(`function(){
    const popup=document.querySelector('.planning-row-menu[open]>div');
    const bounds=popup.getBoundingClientRect();
    const scroller=popup.closest('.planning-approved-table-wrap');
    return {top:bounds.top,bottom:bounds.bottom,viewport:innerHeight,tableTop:scroller.getBoundingClientRect().top,tableBottom:scroller.getBoundingClientRect().bottom,scrollable:popup.scrollHeight>popup.clientHeight,background:getComputedStyle(popup).backgroundColor,x:(bounds.left+bounds.right)/2,y:(bounds.top+bounds.bottom)/2,pageTop:scrollY,tableScroll:scroller.scrollTop};
  }`);
  await screenshot('planning-scheduled-first-row-viewport');
  assert(firstPopup.top>=Math.max(0,firstPopup.tableTop)-1&&firstPopup.bottom<=Math.min(firstPopup.viewport,firstPopup.tableBottom)+1&&firstPopup.scrollable,'Planning first-row action menu must fit the outer viewport and scroll internally: '+JSON.stringify(firstPopup));
  assert(firstPopup.background!=='rgba(0, 0, 0, 0)','Planning first-row menu has a visible background over adjacent rows');
  await c.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:firstPopup.x,y:firstPopup.y,deltaX:0,deltaY:180});
  await waitFor(`function(){
    const popup=document.querySelector('.planning-row-menu[open]>div');
    const last=popup?.lastElementChild;
    const rect=last?.getBoundingClientRect();
    return popup?.scrollTop>0&&rect&&last.contains(document.elementFromPoint((rect.left+rect.right)/2,(rect.top+rect.bottom)/2));
  }`,'last action is clickable after scrolling inside first-row popup');
  const unchangedScroll=await c.call("function(before){return scrollY===before.pageTop&&document.querySelector('.planning-approved-table-wrap').scrollTop===before.tableScroll}",[firstPopup]);
  assert(unchangedScroll,'scrolling the constrained Planning menu keeps page and table in place');
  await screenshot('planning-scheduled-first-row-viewport-scrolled');
  await navigate('extreme',320,700);await noOverflow('planning extreme 320');await touchTargets('planning extreme 320');
  const mobileBefore=await c.call("function(){return document.querySelectorAll('.scheduled-row').length}");
  assert(await c.call("function(){const b=document.querySelector('.planning-scheduled-more');b?.focus();b?.click();return Boolean(b)}"),'narrow pending expansion reachable');
  await waitFor("function(n){const rows=[...document.querySelectorAll('.scheduled-row')];return rows.length>n&&document.activeElement===rows[n]}",'mobile pending expansion focuses first newly available row',[mobileBefore]);
  const mobileLast=await c.call("function(){const row=[...document.querySelectorAll('.scheduled-row')].at(-1),button=row?.querySelector('.scheduled-actions button');button?.focus();return Boolean(button&&document.activeElement===button)}");
  assert(mobileLast,'last narrow pending row action is keyboard reachable');
  await noOverflow('planning expanded extreme 320');await screenshot('planning-scheduled-last-row-mobile-320');
  assert(await c.call("function(){return [...document.querySelectorAll('[data-forecast-source-summary]')].some(n=>n.textContent.includes('καταχωρισμένες με μελλοντική ημερομηνία'))}"),'all four projection source counts are disclosed');

  console.log('Planning QA: empty, typography and mobile responsive states');
  await navigate('empty',1440,1000);assert(await c.call("function(){return document.body.textContent.includes('Δεν υπάρχουν αρκετές γνωστές μελλοντικές ροές')&&document.body.textContent.includes('Δεν υπάρχουν pending προγραμματισμένες κινήσεις')}") ,'empty/insufficient forecast state is explicit');await noOverflow('planning empty desktop');
  await navigate('',1440,1000,'compact');const compact=await c.call("function(){return parseFloat(getComputedStyle(document.querySelector('.page-heading h1')).fontSize)}");await navigate('',1440,1000,'large');const large=await c.call("function(){return parseFloat(getComputedStyle(document.querySelector('.page-heading h1')).fontSize)}");assert(large>compact,`Planning typography preference changes computed heading size (${compact} -> ${large})`);
  for(const width of [1100,1360,1440,2560]){
    await navigate('extreme',width,1000,'large');
    const readable=await c.call(`function(){
      const title=document.querySelector('.planning-page .page-heading h1'),description=title?.parentElement?.querySelector('p'),table=document.querySelector('.planning-approved-table');
      const floor=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ux-dense-label-size'));
      const nodes=[...table?.querySelectorAll('thead th,tbody td>b,tbody td>small,.planning-kind-chip,.planning-status-pill,.planning-row-menu>summary')||[]];
      const forecast=document.querySelector('.planning-forecast-summary');
      const summary=forecast?.getBoundingClientRect();
      const numbers=[...forecast?.querySelectorAll('.planning-forecast-kpi>b')||[]];
      const forecastFits=summary&&forecast.scrollWidth<=forecast.clientWidth+1&&numbers.length===3&&numbers.every(number=>number.scrollWidth<=number.clientWidth+1&&number.getBoundingClientRect().right<=summary.right);
      return Boolean(title&&description&&nodes.length&&getComputedStyle(title).color!=='rgba(0, 0, 0, 0)'&&getComputedStyle(title,'::before').content==='none'&&description.scrollHeight<=description.clientHeight+1&&nodes.every(node=>parseFloat(getComputedStyle(node).fontSize)>=floor-.1)&&forecastFits);
    }`);
    assert(readable,'Planning actual Greek heading, description and dense table follow large text roles at '+width);
    await noOverflow('planning large text '+width);
    await screenshot('planning-readable-large-'+width);
  }
  await navigate('',1440,1000,'large');
  await navigate('',375,812);await noOverflow('planning mobile');await noUnnamed('planning mobile');await touchTargets('planning mobile');assert(await c.call("function(){const control=document.querySelector('.horizon-control');const actions=document.querySelector('.scheduled-actions');return Boolean(control&&actions&&getComputedStyle(control).width!=='0px')}") ,'mobile keeps horizon and scheduled actions usable');await screenshot('planning-forecast-mobile');

  console.log('Planning QA: responsive scheduled names and forecast status presentation');
  for(const [width,height] of [[768,1024],[834,1112],[375,812]]){
    await navigate('',width,height);
    for(const theme of ['light','dark']){
      assert(await c.call("async function(theme){const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference(theme);await document.fonts.ready;return document.documentElement.dataset.theme===theme}",[theme]),'responsive Planning theme applied');
      const labels=await c.call(inspectIconPresentation.toString(),['.scheduled-row .scheduled-title b','label']);
      const statuses=await c.call(inspectIconPresentation.toString(),['.scheduled-row .scheduled-status,.forecast-account>span,.forecast-assumptions summary','text']);
      const structure=await c.call("function(){const rows=[...document.querySelectorAll('.scheduled-row')].filter(n=>n.getClientRects().length);return {count:rows.length,names:rows.map(r=>r.querySelector('.scheduled-title b')?.textContent),contained:rows.every(r=>{const b=r.getBoundingClientRect();const title=r.querySelector('.scheduled-title b'),actions=r.querySelector('.scheduled-actions');const t=title.getBoundingClientRect(),a=actions.getBoundingClientRect();return getComputedStyle(title).textOverflow!=='ellipsis'&&t.right<=b.right+1&&a.left>=b.left-1&&a.right<=b.right+1&&a.top>=t.bottom-1})}}");
      assert(labels.count===structure.count&&labels.count>=2&&labels.failures.length===0&&structure.contained,'responsive Planning scheduled names are complete and actions contained '+width+'/'+theme+': '+JSON.stringify({labels,structure}));
      assert(statuses.theme===theme&&statuses.count>=12&&statuses.failures.length===0,'responsive Planning scheduled and forecast status text contrast >=4.5:1 '+width+'/'+theme+': '+JSON.stringify(statuses));
      await noOverflow('responsive Planning '+width+'/'+theme);
      // Keep amount and currency together in the actual lower flow list, including
      // masked values and the mobile disclosure. Text wraps in the label lane.
      const showFlows=await c.call("function(){const list=document.querySelector('.forecast-movement-list'),button=document.querySelector('.planning-mobile-disclosure');if(list?.getClientRects().length)return true;if(button?.getClientRects().length&&button.getAttribute('aria-expanded')==='false'){button.click();return true}return false}");
      assert(showFlows,'responsive Planning exposes known flows');
      await waitFor("function(){return Boolean(document.querySelector('.forecast-movement-list')?.getClientRects().length)}",'visible forecast flows');
      const movementProof=[];
      for(const revealed of [true,false]){
        assert(await c.call("function(revealed){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(n=>n.getClientRects().length);if(!b)return false;if((b.getAttribute('aria-pressed')==='true')!==revealed)b.click();return true}",[revealed]),'forecast privacy control');
        await waitFor("function(revealed){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(n=>n.getClientRects().length);const amounts=[...document.querySelectorAll('.forecast-movement-list>div>strong')];return b?.getAttribute('aria-pressed')===String(revealed)&&amounts.length>=2&&amounts.every(n=>n.textContent.includes('••••••')!==revealed)}",'forecast flow privacy state',[revealed]);
        const amounts=await c.call("function(){const rows=[...document.querySelectorAll('.forecast-movement-list>div')].filter(n=>n.getClientRects().length);const failures=[];for(const row of rows){const a=row.querySelector('strong'),label=row.querySelector('span'),range=document.createRange();range.selectNodeContents(a);const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0),box=row.getBoundingClientRect(),l=label.getBoundingClientRect(),s=a.getBoundingClientRect();const single=rects.length>0&&rects.every(r=>Math.abs(r.top-rects[0].top)<=1);const fits=rects.every(r=>r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1);const separated=s.right<=l.left+1||s.left>=l.right-1||s.top>=l.bottom-1||s.bottom<=l.top+1;if(!single||!fits||!separated)failures.push({text:a.textContent,single,fits,separated})}return {count:rows.length,failures}}");
        assert(amounts.count>=2&&amounts.failures.length===0,'responsive Planning keeps forecast amount and currency together '+width+'/'+theme+'/'+revealed+': '+JSON.stringify(amounts));
        movementProof.push({revealed,...amounts});
        if(width===768){await c.call("function(){document.querySelector('.forecast-movement-list').scrollIntoView({block:'start',behavior:'instant'})}");await screenshot('planning-responsive-flows-'+width+'-'+theme+'-'+(revealed?'revealed':'masked'))}
      }
      assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(n=>n.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'restore Planning reveal for next theme');
      await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(n=>n.getClientRects().length&&n.getAttribute('aria-pressed')==='true')}",'Planning reveal restored');
      await noOverflow('responsive Planning flows '+width+'/'+theme);
      writeFileSync(`${evidenceDir}/planning-responsive-${width}-${theme}.json`,JSON.stringify({width,height,theme,labels,statuses,structure,movementProof},null,2));
      await c.call("function(){document.querySelector('.scheduled-panel').scrollIntoView({block:'start',behavior:'instant'})}");
      await screenshot('planning-responsive-scheduled-'+width+'-'+theme);
      await c.call("function(){document.querySelector('.forecast-account-grid').scrollIntoView({block:'start',behavior:'instant'})}");
      await screenshot('planning-responsive-forecast-'+width+'-'+theme);
    }
  }

  console.log('Planning QA: isolated what-if scenario remains nonposting and mobile-safe');
  await navigate('',1440,1000);
  const realBeforeScenario=await currentLiquidity();
  await clickText('[data-forecast-scenario-panel] button','Δοκιμή σεναρίου');
  await waitFor("function(){return !!document.querySelector('.forecast-scenario-content')}",'scenario panel expanded');
  await clickText('.forecast-scenario-actions button','Προσθήκη υπόθεσης');
  await waitFor("function(){return document.querySelectorAll('.forecast-scenario-row').length===1}",'first scenario row');
  const rejectAndCorrectScenario=async(label)=>{
    for(const invalid of ['1e3','0x10','1.000','999999999999999999999999999999']){
      await setInput('Ποσό (€)',invalid);
      await waitFor("function(value){const panel=document.querySelector('[data-forecast-scenario-panel]'),input=panel?.querySelector('.forecast-scenario-row input[aria-label=\"Ποσό υπόθεσης 1\"]');return Boolean(input&&input.value===value&&input.getAttribute('aria-invalid')==='true'&&panel.querySelector('[role=alert]')&&!panel.querySelector('[data-scenario-results]'))}",'invalid scenario lexical amount rejected '+label+' '+invalid,[invalid]);
      assert((await currentLiquidity())===realBeforeScenario,'invalid scenario amount leaves actual liquidity unchanged '+label);
    }
    await setInput('Ποσό (€)','150.25');
    await waitFor("function(){const input=document.querySelector('.forecast-scenario-row input[aria-label=\"Ποσό υπόθεσης 1\"]');return Boolean(input&&input.getAttribute('aria-invalid')!=='true'&&document.querySelector('[data-scenario-results]'))}",'corrected scenario restores projection '+label);
  };
  await rejectAndCorrectScenario('desktop');
  await setInput('Ποσό (€)','150.25');
  await waitFor("function(){return Boolean(document.querySelector('[data-scenario-results]'))}",'hypothetical projection result');
  const scenarioDesktop=await c.call("function(){const node=document.querySelector('[data-forecast-scenario-panel]');return {text:node?.textContent||'',scenarioRows:document.querySelectorAll('.forecast-scenario-row').length,hasResult:!!document.querySelector('[data-scenario-results]')}}");
  assert(scenarioDesktop.scenarioRows===1&&scenarioDesktop.hasResult&&scenarioDesktop.text.includes('Χωρίς υποθέσεις')&&scenarioDesktop.text.includes('Με τις υποθέσεις'),'scenario compares baseline and hypothetical cash without booking');
  assert((await currentLiquidity())===realBeforeScenario,'scenario input does not change actual cash balance');
  await c.call("function(){document.querySelector('[data-forecast-scenario-panel]')?.scrollIntoView({block:'start'});return true}");
  await screenshot('planning-whatif-desktop');
  await viewport(375,812);
  await noOverflow('scenario open mobile 375');
  await noUnnamed('scenario open mobile 375');
  await c.call("function(){document.querySelector('[data-forecast-scenario-panel]')?.scrollIntoView({block:'start'});return true}");
  await screenshot('planning-whatif-mobile');
  // The stacked 375px form is taller than one viewport: capture real outcome
  // separately instead of treating an off-screen DOM assertion as visual proof.
  const visibleResults=await c.call("function(){const panel=document.querySelector('[data-scenario-results]');if(!panel)return false;panel.scrollIntoView({block:'center',behavior:'instant'});return panel.getClientRects().length>0}");
  assert(visibleResults,'mobile scenario result is available for direct visual review');
  await sleep(180);
  await screenshot('planning-whatif-mobile-results');
  await rejectAndCorrectScenario('mobile');
  await clickText('.forecast-scenario-actions button','Καθαρισμός');
  await waitFor("function(){return !document.querySelector('[data-scenario-results]')&&document.querySelectorAll('.forecast-scenario-row').length===0}",'hypothesis removal restores initial forecast');
  assert((await currentLiquidity())===realBeforeScenario,'clearing hypothetical changes leaves real money intact');
  await viewport(1440,1000);

  console.log('Planning QA: shared empty-scenario explanation contrast');
  for(const [width,height] of [[375,812],[1440,1000]]){
    await viewport(width,height);
    for(const theme of ['light','dark']){
      assert(await c.call("async function(theme){const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference(theme);await document.fonts.ready;return document.documentElement.dataset.theme===theme}",[theme]),'scenario explanation theme applied');
      const selector='[data-forecast-scenario-panel] .forecast-assumption-note';
      await waitFor("function(selector){const note=document.querySelector(selector);return Boolean(note&&note.getClientRects().length&&note.textContent.includes('Δεν αλλάζει κανένα πραγματικό υπόλοιπο'))}",'empty scenario explanation mounted',[selector]);
      assert(await c.call("function(selector){const note=document.querySelector(selector);if(!note)return false;note.scrollIntoView({block:'center',behavior:'instant'});return true}",[selector]),'scenario explanation reachable');
      await waitFor("function(selector){const note=document.querySelector(selector),r=note?.getBoundingClientRect();if(!r||r.width<=0||r.height<=0||r.top<0||r.bottom>innerHeight+1)return false;const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return Boolean(hit&&note.contains(hit))}",'scenario explanation unobscured',[selector]);
      const proof=await c.call(inspectIconPresentation.toString(),[selector,'text']);
      assert(proof.theme===theme&&proof.count===1&&proof.failures.length===0,'actual empty scenario explanatory text contrast >=4.5:1 '+width+'/'+theme+': '+JSON.stringify(proof));
      assert((await currentLiquidity())===realBeforeScenario,'scenario explanation does not change actual liquidity');
      await screenshot('planning-empty-scenario-explanation-'+width+'-'+theme);
    }
  }

  assert(runtimeErrors.length===0,`runtime exceptions: ${runtimeErrors.join(' | ')}`);assert(failedRequests.length===0,`network loading failures: ${failedRequests.join(' | ')}`);if(process.platform==='win32')await Promise.race([c.send('Browser.close'),sleep(750)]);
  c.close();console.log('Planning and forecast rendered QA passed.');
}finally{child.kill('SIGTERM');await sleep(250);await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
