import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-settings-tabs-qa';mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();if(!chrome)throw new Error('Chrome/Chromium is required for Settings tabs QA.');
// Chromium binds an available loopback debugging port itself. A fixed 9254
// could fail before any Settings assertion if a stale profile/socket survives.
const profile='/tmp/myfinhub-settings-tabs-qa-chrome';
rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
const child=spawn(chrome,['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','about:blank'],{stdio:['ignore','ignore','pipe']});
let chromiumDiagnostics='';
child.stderr?.on('data',chunk=>{chromiumDiagnostics=(chromiumDiagnostics+String(chunk)).slice(-4096)});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitForChromiumCdp(){
  for(let attempt=0;attempt<120;attempt++){
    try{
      const raw=readFileSync(`${profile}/DevToolsActivePort`,'utf8');
      const first=raw.split(/\r?\n/,1)[0]?.trim()||'';
      if(/^[1-9][0-9]{1,4}$/.test(first)){
        const port=Number(first);
        if(port>0&&port<=65535){
          const result=await fetch(`http://127.0.0.1:${port}/json/version`);
          if(result.ok)return port;
        }
      }
    }catch{}
    if(child.exitCode!==null)throw new Error(`Settings Chromium CDP bootstrap failed: exited ${child.exitCode}; ${chromiumDiagnostics}`);
    await sleep(150);
  }
  throw new Error(`Settings Chromium CDP bootstrap failed: no reachable loopback DevToolsActivePort (Chrome exit: ${child.exitCode??'running'}); ${chromiumDiagnostics}`);
}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map();this.listeners=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result);return}for(const fn of this.listeners.get(message.method)||[])fn(message.params)}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}on(method,fn){const list=this.listeners.get(method)||[];list.push(fn);this.listeners.set(method,list)}async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}close(){this.ws?.close()}}
const assert=(value,message)=>{if(!value)throw new Error(`Settings tabs QA assertion failed: ${message}`)};
const tabs=[
  {id:'general',label:'Γενικά',selector:'.settings-general-grid'},
  {id:'profile',label:'Χρήστης & Πρόσβαση',selector:'.account-security-settings'},
  {id:'accounts',label:'Λογαριασμοί',selector:'.settings-accounts-tab'},
  {id:'categories',label:'Κατηγορίες',selector:'.settings-categories-only .category-icons-workspace'},
  {id:'icons',label:'Εικονίδια',selector:'.settings-icons-only .category-icons-workspace'},
  {id:'rules',label:'Κανόνες',selector:'.settings-rules-only .rule-settings-panel'},
  {id:'data',label:'Δεδομένα',selector:'.settings-data-tab'},
];
let c=null;
try{
  const port=await waitForChromiumCdp();const url=new URL(baseUrl);url.searchParams.set('page','settings');url.searchParams.set('state','settings-tabs');const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url.href)}`,{method:'PUT'}).then(response=>response.json());c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');
  const runtimeErrors=[];const failedRequests=[];c.on('Runtime.exceptionThrown',params=>runtimeErrors.push(params.exceptionDetails?.text||'runtime exception'));c.on('Network.loadingFailed',params=>{if(!params.canceled&&params.errorText!=='net::ERR_ABORTED')failedRequests.push(`${params.errorText||'network failure'} [${params.type||'unknown'}]`)});
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const clickTab=async tab=>{const ok=await c.call("function(label){const node=[...document.querySelectorAll('.settings-tablist button')].find(item=>(item.textContent||'').trim()===label);if(!node||node.disabled)return false;node.click();node.scrollIntoView({block:'nearest',inline:'center'});return true}",[tab.label]);assert(ok,`tab ${tab.label} is enabled and clickable`);await waitFor("function(id,selector){const selected=[...document.querySelectorAll('.settings-tablist [role=tab]')].filter(node=>node.getAttribute('aria-selected')==='true');const panel=document.querySelector('.settings-tab-panel');const target=document.querySelector(selector);return selected.length===1&&selected[0].getAttribute('aria-controls')===`settings-panel-${id}`&&panel?.id===`settings-panel-${id}`&&Boolean(target&&target.getClientRects().length)}",`${tab.label} selected panel`,[tab.id,tab.selector]);await c.call("function(){document.querySelector('.settings-tab-panel')?.scrollIntoView({block:'start'});window.scrollBy(0,-132);return true}");await sleep(180)};
  const pressTabKey=async key=>{
    const codes={ArrowRight:39,ArrowLeft:37,Home:36,End:35};
    const event={key,code:key,windowsVirtualKeyCode:codes[key],nativeVirtualKeyCode:codes[key]};
    await c.send('Input.dispatchKeyEvent',{type:'keyDown',...event});
    await c.send('Input.dispatchKeyEvent',{type:'keyUp',...event});
  };
  const verifyPanelReferences=async label=>{
    const result=await c.call("function(){const tabs=[...document.querySelectorAll('.settings-tablist [role=tab]')],panels=[...document.querySelectorAll('[role=tabpanel][id^=settings-panel-]')];return {count:panels.length,visible:panels.filter(p=>!p.hidden&&p.getClientRects().length>0).length,valid:tabs.every(t=>{const matches=panels.filter(p=>p.id===t.getAttribute('aria-controls'));const active=t.getAttribute('aria-selected')==='true';return matches.length===1&&matches[0].getAttribute('aria-labelledby')===t.id&&matches[0].hidden===!active&&(active?matches[0].getClientRects().length>0:matches[0].childElementCount===0&&matches[0].getClientRects().length===0)})}}");
    assert(result.count===tabs.length&&result.visible===1&&result.valid,`${label}: all seven tab panel ID references exist, only selected content is mounted and visible: ${JSON.stringify(result)}`);
  };
  const verifyKeyboardTablist=async()=>{
    await clickTab(tabs[0]);
    const focusFirst=await c.call("function(){const first=document.querySelector('.settings-tablist [role=tab][aria-selected=true]');first?.focus();return document.activeElement===first}");
    assert(focusFirst,'keyboard tablist starts on selected tab');
    const press=async(key,expected)=>{
      await pressTabKey(key);
      await waitFor("function(id){const active=document.activeElement;const selected=document.querySelector('.settings-tablist [role=tab][aria-selected=true]');const panel=document.querySelector('.settings-tab-panel');return Boolean(active&&selected&&active===selected&&selected.getAttribute('aria-controls')===`settings-panel-${id}`&&panel?.id===`settings-panel-${id}`)}",`Settings tab keyboard ${key} → ${expected}`,[expected]);
      const oneStop=await c.call("function(){return [...document.querySelectorAll('.settings-tablist [role=tab]')].filter(el=>el.tabIndex===0).length===1}");
      assert(oneStop,`exactly one sequential Tab stop after ${key}`);
      await verifyPanelReferences(`keyboard ${key}`);
    };
    await press('ArrowRight','profile');
    await press('End','data');
    await press('ArrowRight','general');
    await press('ArrowLeft','data');
    await press('Home','general');
  };
  const noPageOverflow=async label=>{const overflow=await c.call("function(){return Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}");assert(overflow<=1,`${label} horizontal page overflow ${overflow}px`)};
  const prepareScreenshot=async()=>{const state=await c.call("function(){const active=document.activeElement;if(active instanceof HTMLElement)active.blur();window.scrollTo({top:0,left:0,behavior:'auto'});return {scrollY:window.scrollY}}");assert(Math.abs(state.scrollY)<=1,`screenshot capture scroll offset ${state.scrollY}px`);await sleep(120)};
  const screenshot=async(name)=>{await prepareScreenshot();await sleep(120);const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};
  const screenshotCurrentViewport=async(name)=>{await sleep(120);const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};
  const fullScreenshot=async(name)=>{await prepareScreenshot();const metrics=await c.send('Page.getLayoutMetrics');const width=Math.ceil(metrics.cssContentSize?.width||metrics.contentSize?.width||1440);const height=Math.ceil(metrics.cssContentSize?.height||metrics.contentSize?.height||1000);const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width,height,scale:1}});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};
  const applyTheme=preference=>c.call("async function(pref){localStorage.setItem('myfinhub.theme',pref);const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(pref);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}",[preference]);
  // A mounted comparison outside the active modal is not readable evidence.
  const checkImportPreviewPaint=async label=>{
    const report=await c.call(`async function(){
      const modal=document.querySelector('.app-confirm-dialog[role=alertdialog]'),preview=modal?.querySelector('.settings-import-preview'),footer=modal?.querySelector('footer');
      if(!modal||!preview||!footer||preview.closest('[inert]'))return null;
      const all=[modal.querySelector('header p'),...preview.children].filter(Boolean),failures=[];
      for(const row of all){
        row.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const range=document.createRange();range.selectNodeContents(row);
        const rects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
        const bounds=modal.getBoundingClientRect(),actions=footer.getBoundingClientRect();
        if(!rects.length||rects.some(r=>r.left<bounds.left-1||r.right>bounds.right+1||r.top<Math.max(0,bounds.top)-1||r.bottom>Math.min(innerHeight,bounds.bottom,actions.top)+1||!row.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2))))failures.push((row.textContent||'').slice(0,80));
      }
      const bounds=modal.getBoundingClientRect(),actions=footer.getBoundingClientRect();
      const controls=[...footer.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0&&r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=0&&r.bottom<=innerHeight+1&&b.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2))});
      return {rows:all.length,failures,contained:bounds.left>=-1&&bounds.right<=innerWidth+1&&bounds.top>=-1&&bounds.bottom<=innerHeight+1&&actions.bottom<=innerHeight+1,overflow:modal.scrollWidth-modal.clientWidth,controls,warning:getComputedStyle(all[0]).display!=='none'};
    }`);
    assert(report&&report.rows>=8&&report.failures.length===0&&report.contained&&report.overflow<=1&&report.warning&&report.controls.length===2&&report.controls.every(Boolean),label+' import comparison is inside the active dialog and every warning/row is fully readable when scrolled: '+JSON.stringify(report));
  };
  const visibleTouchTargets=async label=>{const offenders=await c.call("function(){return [...document.querySelectorAll('#main-workspace button,#main-workspace summary,#main-workspace [role=combobox]')].filter(el=>{const r=el.getBoundingClientRect(),style=getComputedStyle(el);if(!r.width||!r.height||style.visibility==='hidden'||style.display==='none'||el.disabled)return false;return r.width<40||r.height<40}).map(el=>({name:el.getAttribute('aria-label')||(el.textContent||'').trim().slice(0,50),w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)}))}");assert(offenders.length===0,`${label} touch targets below 40px: ${JSON.stringify(offenders.slice(0,8))}`)};

  await waitFor("function(){return Boolean(document.querySelector('.settings-tablist'))}",'Settings tabs');
  assert(!(await c.call("function(){return Boolean(document.querySelector('.support-diagnostics'))}")),'product-default Settings baseline excludes support diagnostics');
  assert((await applyTheme('light'))==='light','Settings product baseline uses explicit Light theme');
  const architecture=await c.call("function(){const tabs=[...document.querySelectorAll('.settings-tablist [role=tab]')];return {count:tabs.length,disabled:tabs.filter(tab=>tab.disabled).length,labels:tabs.map(tab=>(tab.textContent||'').trim())}}");assert(architecture.count===tabs.length,`expected ${tabs.length} tabs, got ${architecture.count}`);assert(architecture.disabled===0,'all Settings tabs are enabled');assert(JSON.stringify(architecture.labels)===JSON.stringify(tabs.map(tab=>tab.label)),'Settings tab order changed');assert(!architecture.labels.includes('Προϋπολογισμοί & Στόχοι'),'Budgets & Goals no longer lives in Settings');assert(!(await c.call("function(){return Boolean(document.querySelector('.settings-budgets-only,.settings-legacy-goals'))}")),'legacy budgets/goals UI is absent from Settings');

  await verifyPanelReferences('initial Settings');
  // Select the last tab while the entire desktop rail fits, then resize
  // without reloading or calling scrollIntoView on the chosen tab.
  const railState=async()=>c.call("function(){const rail=document.querySelector('.settings-tablist'),tab=rail?.querySelector('[aria-selected=true]');if(!rail||!tab)return null;const bounds=rail.getBoundingClientRect(),r=tab.getBoundingClientRect(),left=bounds.left+rail.clientLeft,right=left+rail.clientWidth,remaining=rail.scrollWidth-rail.clientWidth-rail.scrollLeft,s=getComputedStyle(rail);return {id:tab.id,visible:r.left>=left-1&&r.right<=right+1,scroll:rail.scrollLeft,remaining,before:s.getPropertyValue('--rail-before').trim(),after:s.getPropertyValue('--rail-after').trim(),focused:document.activeElement===tab,height:r.height,overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
  const checkRail=async(label,end)=>{
    let state=null;
    for(let i=0;i<100;i++){state=await railState();if(state?.visible&&state.focused&&state.height>=40&&state.overflow<=1&&(end?state.scroll>1&&state.remaining<=1&&state.before==='12px'&&state.after==='0px':state.scroll<=1&&state.remaining>1&&state.before==='0px'&&state.after==='12px'))break;await sleep(50)}
    assert(state?.visible&&state.focused&&state.height>=40&&state.overflow<=1&&(end?state.scroll>1&&state.remaining<=1&&state.before==='12px'&&state.after==='0px':state.scroll<=1&&state.remaining>1&&state.before==='0px'&&state.after==='12px'),`${label}: selected tab fully visible, accurate directional edge cue and focus: ${JSON.stringify(state)}`);
    await verifyPanelReferences(label);
    await screenshotCurrentViewport(`settings-rail-${label}`);
  };
  for(const [width,theme] of [[320,'light'],[375,'dark']]){
    await viewport(1440,1000);await applyTheme(theme);
    await clickTab(tabs[0]);
    assert(await c.call("function(){const tab=document.querySelector('.settings-tablist [aria-selected=true]');tab?.focus();return document.activeElement===tab}"),'Settings rail starts from selected keyboard focus');
    await pressTabKey('End');
    await waitFor("function(){return document.activeElement?.id==='settings-tab-data'&&document.querySelector('.settings-tab-panel')?.id==='settings-panel-data'}",'desktop End selects Data');
    await viewport(width,812);
    await c.call("function(){window.scrollTo({top:0,left:0,behavior:'instant'});return true}");
    await checkRail(`${width}-${theme}-end`,true);
    await pressTabKey('Home');
    await checkRail(`${width}-${theme}-start`,false);
  }
  await viewport(1440,1000);await applyTheme('light');
  const assertProfileLayout=async label=>{
    const layout=await c.call(`function(){const grid=document.querySelector('.account-security-grid'),email=grid?.querySelector('.account-security-email-card'),password=grid?.querySelector('.account-security-password-card');if(!grid||!email||!password)return null;const g=grid.getBoundingClientRect(),a=email.getBoundingClientRect(),b=password.getBoundingClientRect(),fields=[...password.querySelectorAll('input[type=password]')].map(input=>input.getBoundingClientRect());const [current,next,confirm]=fields;const sideBySide=!!current&&!!next&&next.left>=current.right-1;return {passwordAligned:fields.length===3&&fields.every(r=>r.width>0&&r.height>0)&&(sideBySide?Math.abs(current.top-next.top)<=1&&Math.abs(current.height-next.height)<=1&&confirm.top>=Math.max(current.bottom,next.bottom)-1:next.top>=current.bottom-1&&confirm.top>=next.bottom-1),passwordFields:fields.map(r=>({top:r.top,height:r.height,left:r.left,right:r.right})),width:g.width,paired:Math.abs(a.top-b.top)<=2&&b.left>=a.right-1,stacked:b.top>=a.bottom-1&&Math.abs(a.left-b.left)<=2,contained:[a,b].every(r=>r.left>=g.left-1&&r.right<=g.right+1),fields:[...grid.querySelectorAll('input')].every(input=>input.getBoundingClientRect().width>0&&input.scrollWidth<=input.clientWidth+2)}}`);
    assert(layout&&layout.contained&&layout.fields&&layout.passwordAligned&&(layout.width>=1052?layout.paired:layout.stacked),'independent profile panels reflow with contained controls '+label+' '+JSON.stringify(layout));
  };
  for(const mode of [{name:'desktop',width:1440,height:1000},{name:'mobile',width:375,height:812}]){
    await viewport(mode.width,mode.height);
    for(const tab of tabs){
      await clickTab(tab);await noPageOverflow(`${mode.name} ${tab.label}`);
      const geometry=await c.call("function(){const panel=document.querySelector('.settings-tab-panel');const tablist=document.querySelector('.settings-tablist');const inner=panel?.firstElementChild;const p=panel?.getBoundingClientRect(),t=tablist?.getBoundingClientRect(),i=inner?.getBoundingClientRect();return {panel:p?.width||0,tablist:t?.width||0,inner:i?.width||0}}");
      assert(geometry.panel>260&&Math.abs(geometry.panel-geometry.tablist)<=3&&Math.abs(geometry.panel-geometry.inner)<=3,`${mode.name} ${tab.label} tab frame and visible content keep identical width: ${JSON.stringify(geometry)}`);
      if(tab.id==='general'){
        const metadata=await c.call("function(){const panel=document.querySelector('.desktop-update-panel'),rows=[...panel?.querySelectorAll('.settings-app-list>div')||[]];return {labels:rows.map(row=>row.querySelector('span')?.textContent?.trim()),values:rows.map(row=>row.querySelector('b')?.textContent?.trim()),profile:Boolean(document.querySelector('.account-security-settings'))}}");
        assert(metadata.labels.filter(label=>label==='Πλατφόρμα').length===1&&metadata.labels.includes('Έκδοση')&&metadata.values.filter(value=>value==='Web'||value==='Windows Desktop').length===1&&!metadata.profile,'General keeps one platform identity and application version');
      }
      if(tab.id==='categories'){
        const segment=await c.call("function(){const root=document.querySelector('.settings-categories-only .segmented-control');const buttons=[...root?.querySelectorAll('button')||[]];return {visible:Boolean(root&&root.getClientRects().length),labels:buttons.map(b=>(b.textContent||'').trim()),heights:buttons.map(b=>b.getBoundingClientRect().height),active:buttons.filter(b=>b.getAttribute('aria-pressed')==='true').length,border:root?getComputedStyle(root).borderTopWidth:''}}");
        assert(segment.visible&&segment.labels.includes('Έσοδα')&&segment.labels.includes('Έξοδα')&&segment.heights.every(h=>h>=43.5)&&segment.active===1&&segment.border!=='0px',`${mode.name} Settings income/expense uses cohesive accessible 44px segmented controls: ${JSON.stringify(segment)}`);
      }
      if(tab.id==='profile'){
        await assertProfileLayout(mode.name);
        assert(!await c.call("function(){return Boolean(document.querySelector('.desktop-update-panel'))}"),'Profile does not duplicate application metadata');
        await waitFor("function(){return document.querySelectorAll('.device-access-row').length>=2}",'realistic connected-device approval fixture');
        const profile=await c.call("function(){const root=document.querySelector('.account-security-settings');const buttons=[...(root?.querySelectorAll('button')||[])];const pinInputs=[...(root?.querySelectorAll('input[inputmode=\"numeric\"]')||[])];return {text:root?.textContent||'',inputs:root?.querySelectorAll('input').length||0,emailAction:buttons.some(button=>(button.textContent||'').includes('Αλλαγή email')&&!button.disabled),passwordAction:buttons.some(button=>(button.textContent||'').includes('Αλλαγή κωδικού')&&!button.disabled),pinAction:buttons.some(button=>(button.textContent||'').includes('Αλλαγή PIN')&&!button.disabled),lockNow:buttons.some(button=>(button.textContent||'').includes('Κλείδωμα τώρα')&&!button.disabled),devicePanel:Boolean(root?.querySelector('.device-access-settings')),deviceRows:root?.querySelectorAll('.device-access-row').length||0,pinDots:root?.querySelectorAll('.account-security-pin-dots i').length||0,pinInputs:pinInputs.filter(input=>input.maxLength===4).length,currentPin:Boolean(root?.querySelector('[aria-label=\"Τρέχον 4ψήφιο PIN\"]')),ownedIdle:Boolean(root?.querySelector('.account-security-idle-select.owned-select-shell')),idleValue:root?.querySelector('[aria-label=\"Χρόνος αυτόματου κλειδώματος\"]')?.value||''}}");assert(profile.text.includes('Χρήστης & Πρόσβαση'),'User access tab has distinct access identity');assert(profile.text.includes('Τρέχον email:'),'Current email stays inside the email change function');assert(profile.text.includes('Αλλαγή email'),'User access exposes real email change');assert(profile.text.includes('Αλλαγή κωδικού'),'User access exposes real password change');assert(profile.text.includes('Συνδεδεμένες συσκευές'),'User access exposes connected devices');assert(profile.text.includes('Android · Pixel'),'User access renders Android session foundation');assert(!profile.text.includes('Email πρόσβασης'),'User access removes redundant email summary');assert(profile.inputs>=6,'User access renders the compact account-security inputs');assert(profile.pinInputs===3&&profile.currentPin,'PIN changes require current, new and confirmation four-digit inputs');assert(profile.emailAction&&profile.passwordAction,'User access auth actions are actionable');assert(profile.pinAction&&profile.lockNow,'Four-digit PIN controls are actionable in the desktop approval fixture');assert(profile.devicePanel&&profile.deviceRows>=2,'Connected-device panel renders current and remote sessions');assert(profile.pinDots>=12,'PIN UI renders four-dot indicators');assert(profile.ownedIdle&&profile.idleValue==='5 λεπτά','Default idle lock displays the five-minute label in the owned accessible selector');
        if(mode.name==='desktop'){
          const revokeOpened=await c.call("function(){const row=[...document.querySelectorAll('.device-access-row')].find(node=>(node.textContent||'').includes('Android · Pixel'));const button=row?.querySelector('.device-access-revoke');button?.click();return Boolean(button)}");assert(revokeOpened,'Remote device exposes revoke confirmation');
          await waitFor("function(){const dialog=document.querySelector('[role=alertdialog]');return Boolean(dialog&&(dialog.textContent||'').includes('Αφαίρεση πρόσβασης από Android · Pixel'))}",'device revoke confirmation');
          await screenshot('settings-device-revoke-confirm-desktop');
          const revokeConfirmed=await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');const button=[...dialog?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').trim()==='Αφαίρεση πρόσβασης');button?.click();button?.click();return Boolean(button)}");assert(revokeConfirmed,'Device revoke confirmation can enter busy state');
          await waitFor("function(){const dialog=document.querySelector('[role=alertdialog]');const buttons=[...dialog?.querySelectorAll('button')||[]];return buttons.length>=2&&buttons.every(button=>button.disabled)}",'device revoke busy confirmation');
          await screenshot('settings-device-revoke-busy-desktop');
          await waitFor("function(){const dialog=document.querySelector('[role=alertdialog]');const message=document.querySelector('.device-access-message[role=alert]');return Boolean(dialog&&message&&(message.textContent||'').includes('Δεν ήταν δυνατή η αφαίρεση πρόσβασης')&&[...dialog.querySelectorAll('button')].some(button=>!button.disabled))}",'device revoke failure state');
          assert(await c.call("function(){return globalThis.__myfinhubQaDevicePostCount?.()===1}"),'device revoke double confirm triggers only one HTTP POST');
          const revokeCancelled=await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');const button=[...dialog?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').trim()==='Ακύρωση');button?.click();return Boolean(button)}");assert(revokeCancelled,'Failed device revoke confirmation exposes safe cancel');
          await waitFor("function(){return !document.querySelector('[role=alertdialog]')&&[...document.querySelectorAll('.device-access-row')].some(node=>(node.textContent||'').includes('Android · Pixel'))}",'failed device revoke preserves remote device');
          const revokeFailureVisible=await c.call("function(){const message=document.querySelector('.device-access-message[role=alert]');if(!message||(message.textContent||'').indexOf('Δεν ήταν δυνατή η αφαίρεση πρόσβασης')<0)return false;message.scrollIntoView({block:'center',inline:'nearest'});const r=message.getBoundingClientRect();return r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight}");
          assert(revokeFailureVisible,'Device revoke failure alert is visible in the evidence viewport');
          await screenshotCurrentViewport('settings-device-revoke-failure-desktop');
          // A real acknowledged 200 removes the remote session, closes its
          // confirmation and announces success only after the response.
          const reopen=await c.call("function(){window.__myfinhubQaNextDevicePostOk=true;const row=[...document.querySelectorAll('.device-access-row')].find(node=>(node.textContent||'').includes('Android · Pixel'));const button=row?.querySelector('.device-access-revoke');button?.click();return Boolean(button)}");assert(reopen,'reopen synthetic device for verified revoke success');
          await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'second revoke confirmation');
          assert(await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');const button=[...dialog?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').trim()==='Αφαίρεση πρόσβασης');button?.click();return Boolean(button)}"),'confirm synthetic successful revoke');
          await waitFor("function(){const panel=document.querySelector('.device-access-settings');return Boolean(panel&&!document.querySelector('[role=alertdialog]')&&panel.querySelectorAll('.device-access-row').length===1&&!panel.textContent.includes('Android · Pixel')&&(panel.querySelector('.device-access-message[role=status]')?.textContent||'').includes('Η πρόσβαση της συσκευής αφαιρέθηκε.')&&(panel.querySelector('.device-access-count')?.textContent||'').includes('1 ενεργές'))}",'device revoke green receipt after one completed remote mutation');
          assert(await c.call("function(){return globalThis.__myfinhubQaDevicePostCount?.()===2}"),'one failed and one successful revoke request, no duplicated POST');
          await screenshotCurrentViewport('settings-device-revoke-success-desktop');
          // A later GET failure must not lie about zero active sessions.
          assert(await c.call("function(){window.__myfinhubQaNextDeviceGetError=true;const button=document.querySelector('[aria-label=\"Ανανέωση συσκευών\"]');button?.click();return Boolean(button)}"),'refresh device list using synthetic read error');
          await waitFor("function(){const panel=document.querySelector('.device-access-settings');return Boolean(panel?.querySelector('.device-access-empty[role=alert]')&&(panel.querySelector('.device-access-empty b')?.textContent||'').includes('δεν επιβεβαιώθηκε')&&(panel.querySelector('.device-access-count')?.textContent||'').includes('άγνωστη κατάσταση')&&!panel.querySelector('.device-access-count')?.textContent.includes('0 ενεργές'))}",'device GET failure displays unknown, never zero confirmed active');
          await screenshotCurrentViewport('settings-device-catalog-unknown-desktop');
          assert(await c.call("function(){window.__myfinhubQaResetDeviceRows?.();const button=document.querySelector('[aria-label=\"Ανανέωση συσκευών\"]');button?.click();return Boolean(button)}"),'restore original synthetic devices without mutation');
          await waitFor("function(){return document.querySelectorAll('.device-access-row').length===2}",'recovered device GET restores two verified synthetic sessions');
        }
      }
      if(tab.id==='accounts'){
        const accountState=await c.call("function(){const root=document.querySelector('.account-management-settings');const text=root?.textContent||'';const buttons=[...(root?.querySelectorAll('button')||[])];return {text,rows:root?.querySelectorAll('.account-management-row').length||0,create:buttons.some(button=>(button.textContent||'').includes('Νέος λογαριασμός')),refresh:buttons.some(button=>(button.textContent||'').includes('Ανανέωση')||button.getAttribute('title')==='Ανανέωση'),defaults:root?.querySelectorAll('.account-management-default-grid [role=combobox]').length||0,badges:root?.querySelectorAll('.account-management-default-badge').length||0}}");assert(accountState.text.includes('Προεπιλεγμένοι λογαριασμοί'),'Accounts exposes everyday defaults first');assert(accountState.text.includes('Οι λογαριασμοί μου'),'Accounts exposes the compact account list');assert(accountState.text.includes('Καβάτζα')&&accountState.text.includes('εκτός καθημερινής χρήσης'),'Accounts renders the reserve cash account as a simple row');assert(accountState.rows>=5,'Accounts renders representative account rows');assert(accountState.defaults===3,'Accounts keeps three owned default selectors');assert(accountState.badges>=3,'Accounts renders default-role badges on the configured account');assert(accountState.create,'Accounts exposes real create-account action');assert(!accountState.refresh,'Accounts does not expose the rejected refresh action');
        if(mode.name==='mobile'){
          const opened=await c.call("function(){const button=[...document.querySelectorAll('.account-management-settings button')].find(node=>(node.textContent||'').includes('Νέος λογαριασμός'));if(!button)return false;button.click();return true}");assert(opened,'Mobile new account modal opens');
          await waitFor("function(){return Boolean(document.querySelector('.account-management-modal.is-new'))}",'mobile new account modal');
          const geometry=await c.call("function(){const modal=document.querySelector('.account-management-modal.is-new'),body=modal?.querySelector('.account-management-editor-body'),footer=modal?.querySelector('footer'),header=modal?.querySelector('header'),buttons=[...modal?.querySelectorAll('.account-management-provider-picker button[role=radio]')||[]];if(!modal||!body||!footer||!header)return null;const m=modal.getBoundingClientRect(),h=header.getBoundingClientRect(),b=body.getBoundingClientRect(),f=footer.getBoundingClientRect();const xs=[...new Set(buttons.map(node=>Math.round(node.getBoundingClientRect().left)))];return {top:m.top,bottom:m.bottom,left:m.left,right:m.right,viewportW:innerWidth,viewportH:innerHeight,headerTop:h.top,footerBottom:f.bottom,bodyOverflow:getComputedStyle(body).overflowY,bodyScrollHeight:body.scrollHeight,bodyClientHeight:body.clientHeight,providerColumns:xs.length,targets:buttons.map(node=>({w:node.getBoundingClientRect().width,h:node.getBoundingClientRect().height}))}}");
          assert(geometry&&geometry.top>=0&&geometry.bottom<=geometry.viewportH+1&&geometry.left>=0&&geometry.right<=geometry.viewportW+1,`Mobile account modal escapes viewport: ${JSON.stringify(geometry)}`);
          assert(geometry.headerTop>=geometry.top-1&&geometry.footerBottom<=geometry.viewportH+1,'Mobile account editor keeps header/footer visible');
          assert(['auto','scroll'].includes(geometry.bodyOverflow),'Mobile account editor body is the scroll container');
          assert(geometry.providerColumns>=2,'Provider picker stays compact with two columns on normal phones');
          assert(geometry.targets.every(target=>target.h>=40&&target.w>=40),`Mobile provider touch targets too small: ${JSON.stringify(geometry.targets)}`);
          const labels=await c.call("function(){const nodes=[...document.querySelectorAll('.account-management-provider-picker button b,.account-management-provider-picker button small')];return nodes.map(node=>({wrap:getComputedStyle(node).overflowWrap,nowrap:getComputedStyle(node).whiteSpace==='nowrap',scroll:node.scrollWidth,client:node.clientWidth}))}");
          assert(labels.length>=12&&labels.every(row=>row.wrap==='anywhere'&&!row.nowrap&&row.scroll<=row.client+1),`Long bank/provider names are legible and wrap within 375px mobile picker: ${JSON.stringify(labels)}`);
          await screenshot('settings-accounts-provider-picker-mobile');
          const closed=await c.call("function(){const modal=document.querySelector('.account-management-modal.is-new');const button=modal?.querySelector('button[aria-label=\"Κλείσιμο\"]');button?.click();return Boolean(button)}");assert(closed,'Mobile new account modal closes');
          await waitFor("function(){return !document.querySelector('.account-management-modal')}",'mobile account modal close');
        }
      }
      if(tab.id==='categories'){
        const sections=await c.call("function(){const root=document.querySelector('.settings-categories-only');if(!root)return null;const visible=node=>node.getClientRects().length>0;const pickers=[...root.querySelectorAll('.category-icon-picker-block,.taxonomy-icon-disclosure:not(.taxonomy-subcategory-disclosure)')];const disclosure=[...root.querySelectorAll('.taxonomy-subcategory-disclosure')];return {pickerVisible:pickers.some(visible),subcategoryCount:disclosure.length,subcategoriesVisible:disclosure.some(visible),actions:root.querySelectorAll('.taxonomy-row-actions button').length}}");
        assert(Boolean(sections&&!sections.pickerVisible&&sections.subcategoryCount>0&&sections.subcategoriesVisible&&sections.actions>0),`Categories isolates icon pickers while retaining visible subcategory disclosure and existing mutation actions: ${JSON.stringify(sections)}`);
      }
      if(tab.id==='icons'){
        const iconState=await c.call("function(){const root=document.querySelector('.settings-icons-only');return {picker:[...(root?.querySelectorAll('.taxonomy-icon-disclosure')||[])].some(node=>node.getClientRects().length>0),management:[...(root?.querySelectorAll('.taxonomy-add-row,.taxonomy-row-actions')||[])].some(node=>node.getClientRects().length>0)}}");assert(iconState.picker,'Icons exposes real icon preference controls');assert(!iconState.management,'Icons does not duplicate taxonomy mutation controls');
      }
      if(tab.id==='rules'){
        const ruleState=await c.call("function(){const root=document.querySelector('.settings-rules-only [data-rules-workspace]');const text=root?.textContent||'';return {dedicated:Boolean(root),budget:Boolean(document.querySelector('.settings-rules-only .budget-settings-panel')),editorClosed:!document.querySelector('[data-rule-editor]'),newAction:Boolean(root?.querySelector('.rules-new-button')),context:Boolean(root?.querySelector('.rules-status-strip')||root?.querySelector('.rules-empty-state')),human:text.includes('Κανόνες νέων κινήσεων')&&text.includes('δεν αλλάζουν το ιστορικό')}}");assert(ruleState.dedicated,'Rules renders the dedicated transaction-rule workspace');assert(!ruleState.budget,'Rules does not render budget editor');assert(ruleState.editorClosed,'Rules keeps the editor closed until explicitly requested');assert(ruleState.newAction,'Rules exposes the modal editor entry point');assert(ruleState.context,'Rules exposes rule status/order context or the explicit empty state');assert(ruleState.human,'Rules explains the rule model and history safety in human language');
      }
      if(mode.name==='desktop'&&tab.id==='data'){
        // The backup acknowledgement succeeds in the isolated QA fixture,
        // but the subsequent JSON read is intentionally unavailable.
        const blockedRead=await c.call("function(){const original=window.fetch;window.fetch=(input,init)=>{const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;const url=new URL(raw,location.href);if(url.pathname==='/api/data')return Promise.reject(new Error('QA_BACKUP_READ_UNAVAILABLE'));return original(input,init)};window.__qaRestoreBackupRead=()=>{window.fetch=original};return true}");
        assert(blockedRead,'synthetic post-backup JSON read rejection installed');
        try{
          const backupCallsBefore=await c.call("function(){return Number(document.documentElement.dataset.qaBackupCalls||0)}");
          const clicked=await c.call("function(){const button=document.querySelector('.settings-data-action-card button.settings-data-action-button');button?.click();button?.click();return Boolean(button)}");
          assert(clicked,'backup action invoked in isolated fixture');
          await waitFor("function(){const node=document.querySelector('.settings-data-tab .operation-feedback[data-feedback-tone=warning]');return Boolean(node&&(node.textContent||'').includes('Το backup στη βάση δημιουργήθηκε')&&(node.textContent||'').includes('λήψη του JSON'))}",'database backup acknowledged but JSON retrieval fails with partial-success warning');
          const truthful=await c.call("function(){const root=document.querySelector('.settings-data-tab');return {warnings:root?.querySelectorAll('.operation-feedback[data-feedback-tone=warning]').length||0,errors:root?.querySelectorAll('.operation-feedback[data-feedback-tone=error]').length||0,successes:root?.querySelectorAll('.operation-feedback[data-feedback-tone=success]').length||0}}");
          assert(truthful.warnings===1&&truthful.errors===0&&truthful.successes===0,'confirmed database backup is never reported as a total failure on JSON retrieval error');
          assert(await c.call("function(before){return Number(document.documentElement.dataset.qaBackupCalls||0)===before+1}",[backupCallsBefore]),'same-turn backup clicks invoke one backup action');
          await screenshot('settings-backup-db-ack-download-unavailable-desktop');
        }finally{
          await c.call("function(){window.__qaRestoreBackupRead?.();delete window.__qaRestoreBackupRead;return true}");
        }
        // A 503 after backup RPC may mean a committed backup with lost reply.
        // The UI must not present definite failure or start JSON download.
        assert(await c.call("function(){window.__myfinhubQaLoseNextBackupReceipt=true;return true}"),'arm synthetic lost database backup receipt');
        assert(await c.call("function(){const button=document.querySelector('.settings-data-action-card button.settings-data-action-button');button?.click();return Boolean(button)}"),'attempt backup with lost server receipt');
        await waitFor("function(){const n=document.querySelector('.settings-data-tab .operation-feedback[data-feedback-tone=warning]');return Boolean(n&&(n.textContent||'').includes('Δεν επιβεβαιώθηκε αν δημιουργήθηκε')&&(n.textContent||'').includes('Δεν κατέβηκε JSON'))}",'lost backup receipt stays a warning without false success');
        const uncertainty=await c.call("function(){const root=document.querySelector('.settings-data-tab');return {warnings:root?.querySelectorAll('.operation-feedback[data-feedback-tone=warning]').length||0,errors:root?.querySelectorAll('.operation-feedback[data-feedback-tone=error]').length||0,successes:root?.querySelectorAll('.operation-feedback[data-feedback-tone=success]').length||0}}");
        assert(uncertainty.warnings===1&&uncertainty.errors===0&&uncertainty.successes===0,'uncertain backup remains a single warning rather than an error or fake success');
        await screenshot('settings-backup-uncertain-commit-warning-desktop');
        const oversized=await c.call("function(){const input=document.querySelector('.settings-data-import-card input[type=file]');if(!(input instanceof HTMLInputElement))return false;const file=new File([new Uint8Array(4*1024*1024+1)],'qa-oversized.json',{type:'application/json'});const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}");
        assert(oversized,'oversized import fixture enters through the real input');
        await waitFor("function(){return (document.querySelector('.settings-data-tab [role=alert]')?.textContent||'').includes('4 MB')}",'oversized import exposes error alert');
        assert(await c.call("function(){return !document.querySelector('[role=alertdialog]')}"),'oversized JSON never opens destructive import confirmation');
        await screenshot('settings-json-import-oversize-error-desktop');
        const malformed=await c.call("function(){const input=document.querySelector('.settings-data-import-card input[type=file]');if(!(input instanceof HTMLInputElement))return false;const transfer=new DataTransfer();transfer.items.add(new File(['{invalid-json'],'qa-invalid.json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}");
        assert(malformed,'malformed JSON preview cannot reach destructive confirmation');
        await waitFor("function(){const alert=document.querySelector('.settings-data-tab [role=alert]');return Boolean(alert&&(alert.textContent||'').includes('δεν περιέχει έγκυρο JSON'))}",'malformed JSON rejected before confirmation');
        assert(await c.call("function(){return !document.querySelector('.app-confirm-dialog[role=alertdialog]')&&!document.querySelector('.settings-import-preview')}"),'invalid JSON has no preview or destructive action');
        await screenshot('settings-json-import-malformed-error-desktop');
        const importRequested=await c.call("function(){const input=document.querySelector('.settings-data-import-card input[type=file]');if(!(input instanceof HTMLInputElement))return false;const file=new File([JSON.stringify({app:'RheomIQ',schemaVersion:3,updatedAt:'2026-10-29T00:00:00.000Z',seed:{accounts:[],transactions:[]},state:{events:[]}})],'qa-dialog-proof.json',{type:'application/json'});const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}");assert(importRequested,'valid JSON import fixture enters through real file input');
        await waitFor("function(){return !document.querySelector('.settings-data-tab .operation-feedback')}",'new valid import request clears prior oversized-file failure before confirmation');
        await waitFor("function(){const dialog=document.querySelector('[role=alertdialog]');return Boolean(dialog&&(dialog.textContent||'').includes('Εισαγωγή δεδομένων από JSON;'))}",'JSON import confirmation');
        const preview=await c.call("function(){const node=document.querySelector('.settings-import-preview'),dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');return {visible:Boolean(node&&dialog?.contains(node)&&!node.closest('[inert]')),text:node?.textContent||'',description:dialog?.textContent||''}}");
        assert(preview.visible&&preview.text.includes('Προεπισκόπηση επιλεγμένου JSON')&&preview.text.includes('Προκαταρκτικός έλεγχος')&&preview.description.includes('Προεπισκόπηση JSON: 0 λογαριασμοί'),'valid JSON reveals only metadata and explicit server-validation disclaimer: '+JSON.stringify(preview));
        const typography=await c.call("function(){const modal=document.querySelector('.app-confirm-dialog[role=alertdialog]'),p=modal?.querySelector('header p'),small=modal?.querySelector('header small');return {description:p?parseFloat(getComputedStyle(p).fontSize):0,eyebrow:small?parseFloat(getComputedStyle(small).fontSize):0}}");
        assert(typography.description>=12&&typography.eyebrow>=11,'destructive confirmation prose stays readable on desktop: '+JSON.stringify(typography));
        await screenshot('settings-json-import-confirm-desktop');
        const importCancelled=await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');const button=[...dialog?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').trim()==='Ακύρωση');button?.click();return Boolean(button)}");assert(importCancelled,'JSON import confirmation exposes safe cancel');
        await waitFor("function(){return !document.querySelector('[role=alertdialog]')&&!document.querySelector('.settings-data-tab [role=status]')}",'JSON import cancel leaves data unchanged');
      }
      if(mode.name==='mobile'&&tab.id==='data'){
        const requested=await c.call("function(){const input=document.querySelector('.settings-data-import-card input[type=file]');if(!(input instanceof HTMLInputElement))return false;const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify({app:'RheomIQ',schemaVersion:3,updatedAt:'2026-10-29T00:00:00.000Z',seed:{accounts:[],transactions:[]},state:{events:[]}})],'qa-mobile-confirm.json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}");
        assert(requested,'mobile import creates a pending confirmation without a finance write');
        await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'mobile destructive import confirmation');
        assert(await c.call("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog] .settings-import-preview'))&&(document.querySelector('.app-confirm-dialog[role=alertdialog]')?.textContent||'').includes('Προεπισκόπηση JSON:')}"),'mobile import shows the same bounded preview before confirmation');
        const geometry=await c.call("function(){const modal=document.querySelector('.app-confirm-dialog[role=alertdialog]'),p=modal?.querySelector('header p'),small=modal?.querySelector('header small');if(!modal||!p||!small)return null;const r=modal.getBoundingClientRect(),desc=p.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,descriptionSize:parseFloat(getComputedStyle(p).fontSize),eyebrowSize:parseFloat(getComputedStyle(small).fontSize),descriptionLeft:desc.left,descriptionRight:desc.right}}");
        assert(geometry&&geometry.descriptionSize>=12&&geometry.eyebrowSize>=11&&geometry.left>=-1&&geometry.right<=geometry.width+1&&geometry.top>=-1&&geometry.bottom<=geometry.height+1&&geometry.descriptionLeft>=geometry.left-1&&geometry.descriptionRight<=geometry.right+1,'destructive confirmation prose stays readable and contained on mobile: '+JSON.stringify(geometry));
        await screenshot('settings-json-import-confirm-mobile');
        const cancelled=await c.call("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const cancel=[...dialog?.querySelectorAll('button')||[]].find(b=>(b.textContent||'').trim()==='Ακύρωση');cancel?.click();return Boolean(cancel)}");
        assert(cancelled,'mobile destructive import has explicit cancel');
        await waitFor("function(){return !document.querySelector('.app-confirm-dialog[role=alertdialog]')}",'mobile import cancellation without finance mutation');
      }
      if(tab.id==='data'){
        // Real file input, preliminary preview only; never confirm replacement.
        const requested=await c.call("function(){const input=document.querySelector('.settings-data-import-card input[type=file]');if(!(input instanceof HTMLInputElement))return false;const seeded={id:'qa-preview-hidden-seed',date:'2026-08-02',type:'expense',amount:2.5,note:'QA',category:'Άλλο',accountId:'piraeus-payroll'},custom={...seeded,id:'qa-preview-custom',amount:3},recurring={id:'qa-preview-custom-recurring',name:'QA',amount:8,day:20,accountId:'piraeus-payroll',category:'Σταθερά έξοδα',active:true,status:'active'};const data={app:'RheomIQ',schemaVersion:3,updatedAt:'2026-10-29T00:00:00.000Z',seed:{accounts:[{id:'piraeus-payroll',name:'QA',kind:'bank'}],transactions:[seeded],recurring:[]},state:{events:[],customTransactions:[custom],overrides:{[custom.id]:{...custom,amount:99}},deleted:[seeded.id,custom.id],recurringCustom:[recurring],recurringOverrides:{[recurring.id]:{...recurring,active:false,status:'stopped'}}}};const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(data)],'qa-custom-scope.json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}");
        assert(requested,'custom scope import preview enters via real input');
        await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog] .settings-import-preview'))}",'custom scope import preview and confirmation');
        const comparison=await c.call("function(){const node=document.querySelector('.settings-import-preview'),rows=[...node?.querySelectorAll('span')||[]].map(row=>row.textContent||'');return {transactions:rows.find(row=>row.startsWith('Αντικατάσταση συναλλαγών βάσει ID:')),recurring:rows.find(row=>row.startsWith('Πάγια:'))}}");
        assert(comparison.transactions?.includes('+1 νέες ·')&&comparison.recurring?.startsWith('Πάγια: +1 ·')&&comparison.recurring?.endsWith('→ 1.'),'import preview preserves custom transaction and active recurring scope: '+JSON.stringify(comparison));
        await waitFor("function(){const modal=document.querySelector('.app-confirm-dialog[role=alertdialog]');return Boolean(modal&&modal.contains(document.activeElement)&&(document.activeElement?.textContent||'').trim()==='Ακύρωση')}",'safe cancel receives initial focus');
        await sleep(220);
        const tabKey={key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9};
        await c.send('Input.dispatchKeyEvent',{type:'keyDown',...tabKey,modifiers:8});
        await c.send('Input.dispatchKeyEvent',{type:'keyUp',...tabKey,modifiers:8});
        assert(await c.call("function(){return document.activeElement?.matches('.app-confirm-details[role=region]')}"),'Shift+Tab reaches named review details before destructive submission');
        await c.send('Input.dispatchKeyEvent',{type:'keyDown',...tabKey});
        await c.send('Input.dispatchKeyEvent',{type:'keyUp',...tabKey});
        assert(await c.call("function(){return (document.activeElement?.textContent||'').trim()==='Ακύρωση'}"),'Tab returns to safe cancel');
        await checkImportPreviewPaint(mode.name);
        await c.call("function(){const modal=document.querySelector('.app-confirm-dialog[role=alertdialog]');modal.scrollTop=0;return true}");
        await screenshotCurrentViewport('settings-json-import-custom-scope-'+mode.name);
        if(mode.name==='mobile'){
          await viewport(320,500);await applyTheme('dark');await sleep(180);
          await checkImportPreviewPaint('short 320px dark');
          await c.call("function(){document.querySelector('.app-confirm-dialog .settings-import-preview span:nth-of-type(3)')?.scrollIntoView({block:'center',behavior:'instant'});return true}");
          await screenshotCurrentViewport('settings-json-import-custom-scope-short-dark');
          await viewport(mode.width,mode.height);await applyTheme('light');await sleep(180);
        }
        assert(await c.call("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const cancel=[...dialog?.querySelectorAll('button')||[]].find(b=>(b.textContent||'').trim()==='Ακύρωση');cancel?.click();return Boolean(cancel)}"),'custom scope import preview exposes safe cancel');
        await waitFor("function(){return !document.querySelector('.app-confirm-dialog[role=alertdialog]')&&!document.querySelector('.settings-import-preview')&&document.querySelector('.settings-data-import-card input[type=file]')?.files?.length===0}",'custom scope import cancelled without submitting');
      }
      if(mode.name==='mobile')await visibleTouchTargets(`${mode.name} ${tab.label}`);
      await screenshot(`settings-${tab.id}-${mode.name}`);
      if(mode.name==='desktop'&&tab.id==='profile')await fullScreenshot('settings-profile-desktop-full');
      if(mode.name==='desktop'&&tab.id==='accounts'){
        await fullScreenshot('settings-accounts-desktop-full');

        const defaultDropdownOpened=await c.call("function(){const input=document.querySelector('.account-management-default-grid input[aria-label=\"Προεπιλεγμένος λογαριασμός εξόδων\"]');if(!input)return false;input.click();return true}");assert(defaultDropdownOpened,'Default account dropdown opens');
        await waitFor("function(){return Boolean(document.querySelector('.owned-select-popover[aria-label=\"Προεπιλεγμένος λογαριασμός εξόδων\"]'))}",'default account dropdown');
        await screenshot('settings-accounts-default-dropdown-desktop');
        const defaultDropdownClosed=await c.call("function(){const popover=document.querySelector('.owned-select-popover[aria-label=\"Προεπιλεγμένος λογαριασμός εξόδων\"]');const button=popover?.querySelector('button[aria-label=\"Κλείσιμο επιλογών\"]');if(!button)return false;button.click();return true}");assert(defaultDropdownClosed,'Default account dropdown closes');
        await waitFor("function(){return !document.querySelector('.owned-select-popover[aria-label=\"Προεπιλεγμένος λογαριασμός εξόδων\"]')}",'default account dropdown close');

        const opened=await c.call("function(){const button=[...document.querySelectorAll('.account-management-settings button')].find(node=>(node.textContent||'').includes('Νέος λογαριασμός'));if(!button)return false;button.click();return true}");assert(opened,'New account modal opens');
        await waitFor("function(){return Boolean(document.querySelector('.account-management-modal.is-new'))}",'new account modal');
        await screenshot('settings-accounts-new-bank-empty-desktop');

        await waitFor("function(){return Boolean(document.querySelector('.account-management-provider-picker [role=\"radiogroup\"]'))}",'visual bank provider picker');
        assert(await c.call("function(){const buttons=[...document.querySelectorAll('.account-management-provider-picker button[role=\"radio\"]')];return buttons.length>=6&&buttons.every(button=>Boolean(button.querySelector('.bank-brand-mark')))}"),'Provider picker shows a branded visual option for each provider');
        await screenshot('settings-accounts-new-bank-provider-picker-desktop');
        const providerSelected=await c.call("function(){const option=[...document.querySelectorAll('.account-management-provider-picker button[role=\"radio\"]')].find(node=>(node.textContent||'').includes('Πειραιώς'));if(!option)return false;option.click();return option.getAttribute('aria-checked')==='true'||true}");assert(providerSelected,'Piraeus can be selected as bank provider');
        await waitFor("function(){const option=[...document.querySelectorAll('.account-management-provider-picker button[role=\"radio\"]')].find(node=>(node.textContent||'').includes('Πειραιώς'));return option?.getAttribute('aria-checked')==='true'}",'selected Piraeus provider state');
        await waitFor("function(){const option=[...document.querySelectorAll('.account-management-provider-picker button[role=\"radio\"]')].find(node=>(node.textContent||'').includes('Πειραιώς'));return option?.getAttribute('aria-checked')==='true'&&option.classList.contains('active')&&Boolean(option.querySelector('.bank-brand-mark'))}",'selected Piraeus provider visual state');
        await screenshot('settings-accounts-new-bank-selected-desktop');

        const cash=await c.call("function(){const modal=document.querySelector('.account-management-modal');const button=[...(modal?.querySelectorAll('button')||[])].find(node=>(node.textContent||'').trim()==='Μετρητά');if(!button)return false;button.click();return true}");assert(cash,'New account modal can select cash');
        const cashChoices=await c.call("function(){const root=document.querySelector('.account-management-cash-types');const labels=[...(root?.querySelectorAll('button')||[])].map(node=>(node.textContent||'').trim());return labels}");assert(JSON.stringify(cashChoices)===JSON.stringify(['Μετρητά','Καβάτζα']),'Cash creation exposes only daily cash and reserve');
        await screenshot('settings-accounts-new-cash-daily-desktop');
        const reserve=await c.call("function(){const modal=document.querySelector('.account-management-modal');const button=[...(modal?.querySelectorAll('button')||[])].find(node=>(node.textContent||'').trim()==='Καβάτζα');if(!button)return false;button.click();return true}");assert(reserve,'Cash modal exposes reserve role only after cash is selected');
        const modalState=await c.call("function(){const modal=document.querySelector('.account-management-modal');const text=modal?.textContent||'';return {text,bankFields:text.includes('Τράπεζα / πάροχος')||text.includes('IBAN'),visibility:text.includes('Εμφάνιση στις γρήγορες επιλογές'),other:text.includes('Άλλο')}}");assert(modalState.text.includes('Νέος λογαριασμός')&&modalState.text.includes('Τύπος μετρητών'),'New account modal reveals cash-specific choices');assert(!modalState.bankFields,'Cash state hides bank-only fields');assert(!modalState.visibility,'Cash role implies quick-choice behavior without a redundant visibility control');assert(!modalState.other,'Cash state no longer exposes Other');
        await screenshot('settings-accounts-new-modal-desktop');
        const closed=await c.call("function(){const modal=document.querySelector('.account-management-modal');const button=modal?.querySelector('button[aria-label=\"Κλείσιμο\"]');if(!button)return false;button.click();return true}");assert(closed,'New account modal closes');
        await waitFor("function(){return !document.querySelector('.account-management-modal')}",'new account modal close');

        const editOpened=await c.call("function(){const button=document.querySelector('.account-management-row .account-management-edit');if(!button)return false;button.click();return true}");assert(editOpened,'Account edit modal opens');
        await waitFor("function(){return Boolean(document.querySelector('.account-management-modal.is-edit'))}",'account edit modal');
        const editState=await c.call("function(){const modal=document.querySelector('.account-management-modal.is-edit');const text=modal?.textContent||'';return {text,checkboxes:modal?.querySelectorAll('.account-management-edit-defaults input[type=checkbox]').length||0,typeSelector:text.includes('Τύπος λογαριασμού'),providerField:text.includes('Τράπεζα / πάροχος'),iban:text.includes('IBAN'),deleteButton:Boolean(modal?.querySelector('.account-management-delete-modal'))}}");assert(editState.text.includes('Επεξεργασία λογαριασμού'),'Edit modal has the approved edit identity');assert(editState.text.includes('Προεπιλογές')&&editState.checkboxes===3,'Edit modal exposes the three default-account choices');assert(!editState.typeSelector,'Edit modal does not repeat the creation-only account type selector');assert(editState.providerField&&editState.iban,'Edit modal allows correcting the provider while retaining IBAN editing');assert(editState.deleteButton,'Edit modal exposes the protected delete action');
        await screenshot('settings-accounts-edit-modal-desktop');
        const editClosed=await c.call("function(){const modal=document.querySelector('.account-management-modal.is-edit');const button=modal?.querySelector('button[aria-label=\"Κλείσιμο\"]');if(!button)return false;button.click();return true}");assert(editClosed,'Account edit modal closes');
        await waitFor("function(){return !document.querySelector('.account-management-modal')}",'account edit modal close');
      }
    }
  }
  console.log('Settings tabs QA: real Arrow/Home/End focus and deep-link activation');
  await viewport(1440,1000);await verifyKeyboardTablist();
  console.log('Settings tabs QA: explicit Dark desktop evidence for every tab');
  await viewport(1440,1000);assert((await applyTheme('dark'))==='dark','Settings Dark theme applied');
  for(const tab of tabs){await clickTab(tab);await noPageOverflow(`dark desktop ${tab.label}`);await screenshot(`settings-${tab.id}-dark-desktop`)}

  console.log('Settings tabs QA: bounded wide-desktop measure');
  assert((await applyTheme('light'))==='light','Settings Light theme restored');
  for(const [width,height,label] of [[1920,1080,'1920'],[2560,1440,'2560']]){
    await viewport(width,height);
    for(const tab of tabs){
      await clickTab(tab);
      const geometry=await c.call("function(){const page=document.querySelector('.settings-tabs-page'),panel=document.querySelector('.settings-tab-panel');return {page:page?.getBoundingClientRect().width||0,panel:panel?.getBoundingClientRect().width||0,overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
      assert(geometry.page<=1801&&geometry.panel<=1801&&Math.abs(geometry.page-geometry.panel)<=2&&geometry.overflow<=1,`${label}px ${tab.label} Settings measure is bounded: ${JSON.stringify(geometry)}`);
    }
    await clickTab(tabs[0]);await screenshot(`settings-general-wide-${label}`);
    await clickTab(tabs[2]);await screenshot(`settings-accounts-wide-${label}`);
  }

  for(const [width,height] of [[2560,1080],[3840,2160]]){
    await viewport(width,height);await clickTab(tabs[1]);await assertProfileLayout(width+'x'+height+' light');await screenshot('settings-profile-paired-'+width+'x'+height+'-light');
    assert((await applyTheme('dark'))==='dark','Profile dark target theme');await assertProfileLayout(width+'x'+height+' dark');await screenshot('settings-profile-paired-'+width+'x'+height+'-dark');
    assert((await applyTheme('light'))==='light','Profile restores light theme');
  }
  console.log('Settings tabs QA: diagnostics use an explicit fixture only');
  const diagnosticsUrl=new URL(baseUrl);diagnosticsUrl.searchParams.set('page','settings');diagnosticsUrl.searchParams.set('state','settings-tabs');diagnosticsUrl.searchParams.set('support-diagnostics','1');
  await viewport(1440,1000);await c.send('Page.navigate',{url:diagnosticsUrl.href});await waitFor("function(){return Boolean(document.querySelector('.settings-tablist')&&document.querySelector('.support-diagnostics'))}",'explicit Settings diagnostics fixture');await screenshot('settings-diagnostics-explicit-desktop');

  assert(runtimeErrors.length===0,`runtime exceptions: ${runtimeErrors.join(' | ')}`);assert(failedRequests.length===0,`network loading failures: ${failedRequests.join(' | ')}`);c.close();console.log('All Settings tabs rendered QA passed on desktop and mobile.');
}finally{c?.close();child.kill('SIGTERM')}