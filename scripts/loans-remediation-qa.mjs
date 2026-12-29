import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';
mkdirSync(evidenceDir,{recursive:true});
const chrome=execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for Loans remediation QA.');
const port=9249;
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--user-data-dir=/tmp/myfinhub-loans-remediation-qa-chrome','--no-sandbox','--disable-gpu','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<80;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
const assert=(value,message)=>{if(!value)throw new Error(`Loans remediation QA assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  const viewport=async(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const navigate=async(state='loans-long',textSize='normal')=>{const url=new URL(baseUrl);url.searchParams.set('page','loans');url.searchParams.set('state',state);url.searchParams.set('text',textSize);await c.send('Page.navigate',{url:url.href});await waitFor(state==='empty'?"function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δόσεις & Δάνεια')&&Boolean(document.querySelector('.loan-history.is-empty'))}":"function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δόσεις & Δάνεια')&&[...document.querySelectorAll('.loan-list-row h3')].some(node=>(node.textContent||'').includes('QA 120 δόσεις'))}",state==='empty'?'empty Loans fixture':'long-installment Loans fixture');await waitFor("function(){const button=document.querySelector('#main-workspace .privacy-toggle');return button?.getAttribute('aria-pressed')==='false'&&[...document.querySelectorAll('.loan-money .animated-amount')].every(node=>node.classList.contains('masked'))}",'masked loan amounts on reload');assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');button?.click();return Boolean(button)}"),'explicit Loans reveal');await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='true'&&[...document.querySelectorAll('.loan-money .animated-amount')].every(node=>!node.classList.contains('masked'))}",'revealed loan amounts');await sleep(100)};
  const shot=async name=>{const result=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(result.data,'base64'))};
  const state=()=>c.call(`function(){const row=[...document.querySelectorAll('.loan-list-row')].find(node=>(node.querySelector('h3')?.textContent||'').includes('QA 120 δόσεις')),progress=row?.querySelector('.installment-segments'),main=row?.querySelector('.loan-list-main'),meta=row?.querySelector('.loan-list-meta'),actions=row?.querySelector('.loan-list-actions'),history=document.querySelector('.loan-history'),note=document.querySelector('.loan-progress-note'),secondary=row?.querySelector('.loan-list-main h3+small');const rect=node=>{const r=node?.getBoundingClientRect();return r?{left:r.left,right:r.right,width:r.width,height:r.height}:null};const style=node=>node?getComputedStyle(node):null;return {row:rect(row),main:rect(main),progress:rect(progress),meta:rect(meta),actions:rect(actions),segments:progress?.querySelectorAll('i').length||0,paid:progress?.querySelectorAll('i.paid').length||0,visualSegments:progress?.getAttribute('data-visual-segments')||'',visualPaid:progress?.getAttribute('data-visual-paid')||'',ariaNow:progress?.getAttribute('aria-valuenow')||'',ariaMax:progress?.getAttribute('aria-valuemax')||'',historyEmpty:history?.classList.contains('is-empty')||false,historyHeight:rect(history)?.height||0,historyShadow:style(history)?.boxShadow||'',noteHeight:rect(note)?.height||0,noteBg:style(note)?.backgroundColor||'',secondaryColor:style(secondary)?.color||'',textSecondary:getComputedStyle(document.documentElement).getPropertyValue('--text-secondary').trim(),overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}`);

  const semanticLoanColour=()=>c.call(`function(){const glyph=document.querySelector('.loan-list-row:not(.self-loan) .account-mark svg');if(!glyph)return false;const probe=document.createElement('span');probe.style.color='var(--finance-installment)';document.body.append(probe);const expected=getComputedStyle(probe).color;probe.remove();return getComputedStyle(glyph).color===expected}`);
  console.log('Loans remediation QA: proportional long-installment progress and wide geometry');
  for(const width of [1440,1920,2560]){await viewport(width,1100);await navigate();const current=await state();assert(current.segments===60&&current.paid===30&&current.visualSegments==='60'&&current.visualPaid==='30','120-installment loan at 60 paid renders 30/60 proportional visual buckets');assert(current.ariaNow==='60'&&current.ariaMax==='120','ARIA preserves authoritative true installment totals');assert(await semanticLoanColour(),'loan identity uses the shared installment role');assert(current.main.width<=1321&&current.progress.width<=1321&&current.meta.width<=1321&&current.actions.width<=1321,'loan inner reading units stay bounded at 1320px');assert(current.overflow<=1,'Loans desktop has no horizontal overflow');assert(current.historyEmpty&&current.historyHeight<=55,'zero-history Completed disclosure stays lightweight');assert(current.noteHeight<=55,'progress explanation remains subordinate to active financial content');await shot(`loans-long-${width}`)}

  console.log('Loans remediation QA: future-dated linked payment does not settle current installments');
  await viewport(1440,1100);await navigate();
  const beforeFuture=await state();await navigate('loans-future');const afterFuture=await state();
  assert(beforeFuture.ariaNow==='60'&&afterFuture.ariaNow==='60'&&afterFuture.visualPaid===beforeFuture.visualPaid,'future loan installment must not change current paid count or visual progress');
  await shot('loans-future-installment-ignored');

  console.log('Loans remediation QA: dark secondary readability');
  await c.call("async function(){localStorage.setItem('myfinhub.theme','dark');const mod=await import('/src/lib/theme.ts');mod.applyThemePreference('dark');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}");
  await viewport(1440,1100);await navigate();const dark=await state();
  assert(dark.secondaryColor&&dark.secondaryColor!=='rgba(0, 0, 0, 0)','dark secondary metadata remains visibly styled');
  assert(dark.overflow<=1,'dark Loans desktop remains overflow-safe');assert(await semanticLoanColour(),'dark loan identity uses the shared installment role');
  await shot('loans-long-dark-1440');

  console.log('Loans remediation QA: 320px and 375px installment accessibility, empty and completed states');
  for(const [width,height] of [[375,812],[320,700]]){
    await viewport(width,height);await navigate('loans-long');
    const mobile=await c.call("function(){const row=document.querySelector('.loan-list-row'),progress=row?.querySelector('.installment-segments'),actions=[...(row?.querySelectorAll('.loan-list-actions button')||[])].filter(button=>button.getClientRects().length);const rect=row?.getBoundingClientRect();return {row:Boolean(row),within:Boolean(rect&&rect.left>=-1&&rect.right<=innerWidth+1),progressNow:progress?.getAttribute('aria-valuenow'),progressMax:progress?.getAttribute('aria-valuemax'),actions:actions.length,touch:actions.map(button=>{const r=button.getBoundingClientRect();return Math.min(r.width,r.height)}),overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
    assert(mobile.row&&mobile.within&&mobile.progressNow==='60'&&mobile.progressMax==='120','mobile Loans keeps true installment counts and bounded cards: '+JSON.stringify(mobile));
    assert(await semanticLoanColour(),'mobile loan identity uses the shared installment role');
    assert(mobile.overflow<=1&&mobile.actions>0&&mobile.touch.every(size=>size>=40),'mobile Loans actions stay present and safely hittable without horizontal scrolling: '+JSON.stringify(mobile));
    const activeVisible=await c.call("function(){const row=document.querySelector('.loan-list-row[data-loan-lifecycle=active]'),title=row?.querySelector('h3');if(!title)return {visible:false};title.scrollIntoView({block:'center',behavior:'instant'});const rect=title.getBoundingClientRect(),bar=document.querySelector('.topbar')?.getBoundingClientRect();return {visible:rect.top>=(bar?.bottom??0)+8&&rect.bottom<=innerHeight-56,title:title.textContent||'',top:rect.top,bottom:rect.bottom}}");
    assert(activeVisible.visible,'Loans active mobile screenshot must display the actual loan title below the toolbar: '+JSON.stringify(activeVisible));
    await sleep(100);
    await shot(`loans-long-mobile-${width}`);
    if(width===320){
      const actionVisible=await c.call("function(){const actions=document.querySelector('.loan-list-row[data-loan-lifecycle=active] .loan-list-actions');if(!actions)return {visible:false};actions.scrollIntoView({block:'center',behavior:'instant'});const rect=actions.getBoundingClientRect(),bar=document.querySelector('.topbar')?.getBoundingClientRect();return {visible:rect.top>=(bar?.bottom??0)+8&&rect.top<innerHeight-80&&rect.right<=innerWidth+1,top:rect.top,right:rect.right}}");
      assert(actionVisible.visible,'320px Loans screenshot must actually display the installment payment controls: '+JSON.stringify(actionVisible));
      await sleep(100);
      await shot('loans-mobile-actions-320');
    }
  }
  console.log('Loans remediation QA: complete selected sort label and real keyboard selection');
  const sortLabelState=()=>c.call(`function(){
    const input=document.querySelector('.loan-sort-controls input[role=combobox]'),label=input?.parentElement?.querySelector('.owned-select-wrapped-label');
    if(!input||!label)return null;
    const box=label.getBoundingClientRect(),r=input.getBoundingClientRect(),range=document.createRange(),style=getComputedStyle(label);
    range.selectNodeContents(label);
    const fragments=[...range.getClientRects()];
    return {value:input.value,label:label.textContent,ariaHidden:label.getAttribute('aria-hidden'),name:input.getAttribute('aria-label'),width:r.width,height:r.height,font:parseFloat(style.fontSize),lines:fragments.length,contained:fragments.length>0&&fragments.every(f=>f.left>=box.left-1&&f.right<=box.right-parseFloat(style.paddingRight)+1&&f.top>=box.top-1&&f.bottom<=box.bottom+1),reachable:input===document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2),overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth};
  }`);
  const press=async(key,code=key,virtualKey)=>{const event={key,code,windowsVirtualKeyCode:virtualKey,nativeVirtualKeyCode:virtualKey};await c.send('Input.dispatchKeyEvent',{type:'keyDown',...event,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await c.send('Input.dispatchKeyEvent',{type:'keyUp',...event})};
  for(const [width,height] of [[320,740],[375,812]])for(const theme of ['light','dark'])for(const text of ['normal','large']){
    await viewport(width,height);await navigate('loans-long',text);
    await c.call("async function(theme){const mod=await import('/src/lib/theme.ts');mod.setThemePreference(theme)}",[theme]);
    await waitFor("function(theme,text){return document.documentElement.dataset.theme===theme&&document.documentElement.dataset.textSize===text&&!!document.querySelector('.loan-sort-controls .owned-select-wrapped-label')}",'actual Loans readability preferences',[theme,text]);
    const label=width+'-'+theme+'-'+text;
    const current=await sortLabelState();
    if(!(current?.contained&&current.reachable))await shot('loans-sort-failure-'+label);
    assert(current&&current.value==='Δόσεις που απομένουν'&&current.label===current.value&&current.ariaHidden==='true'&&current.name&&current.contained&&current.reachable&&current.height>=40&&current.overflow<=1,'complete selected Loans sort label and reachable control '+label+' '+JSON.stringify(current));
    if(width===320)await shot('loans-sort-readable-'+label);
    if(width===320&&text==='large'){
      assert(await c.call("function(){const input=document.querySelector('.loan-sort-controls input[role=combobox]');input.focus();return document.activeElement===input}"),'Loans sort input receives focus');
      await press('Enter','Enter',13);
      await waitFor("function(){return !!document.querySelector('.owned-option-list [role=option][aria-selected=true]')}",'Loans sort dialog opens');
      await press('End','End',35);
      await waitFor("function(){return document.activeElement?.textContent.trim()==='Όνομα'}",'Loans sort End reaches name');
      await c.call("function(){window.__qaLoanSortKeys=[];const capture=e=>{const target=e.target;if(target instanceof HTMLElement&&target.closest('.owned-select-popover,.loan-sort-controls'))window.__qaLoanSortKeys.push({type:e.type,key:e.key??null,trusted:e.isTrusted,role:target.getAttribute('role'),label:target.textContent?.trim().slice(0,40)})};document.addEventListener('keydown',capture,true);document.addEventListener('click',capture,true)}");
      await press('Enter','Enter',13);
      try{
        await waitFor("function(){const input=document.querySelector('.loan-sort-controls input[role=combobox]');return input.value==='Όνομα'&&!document.querySelector('.owned-option-list')&&document.activeElement===input}",'Loans sort keyboard commits and restores input focus');
      }catch(error){
        const detail=await c.call("function(){const input=document.querySelector('.loan-sort-controls input[role=combobox]'),active=document.activeElement;return {value:input?.value,expanded:input?.getAttribute('aria-expanded'),activeRole:active?.getAttribute('role'),activeTag:active?.tagName,activeLabel:active?.textContent?.trim().slice(0,40),activeIsInput:active===input,dialog:!!document.querySelector('.owned-option-list'),events:window.__qaLoanSortKeys}}");
        console.error('Loans sort activation/focus witness '+JSON.stringify(detail));
        await shot('loans-sort-keyboard-failure-'+label);throw error;
      }
      assert(await c.call("function(){return window.__qaLoanSortKeys.some(event=>event.type==='keydown'&&event.key==='Enter'&&event.trusted&&event.role==='option')&&window.__qaLoanSortKeys.some(event=>event.type==='click'&&event.trusted&&event.role==='option')}"),'Loans sort commits using a trusted keyboard activation, not an injected click');
      const selected=await sortLabelState();
      assert(selected.label==='Όνομα'&&selected.value===selected.label&&selected.contained,'wrapped sort paint follows committed value');
    }
  }

  await viewport(320,700);await navigate('empty');
  const emptyState=await c.call("function(){const history=document.querySelector('.loan-history.is-empty');return {empty:Boolean(history),active:document.querySelectorAll('.loan-list-row[data-loan-lifecycle=active]').length,overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
  assert(emptyState.empty&&emptyState.active===0&&emptyState.overflow<=1,'empty Loans stays explicit and accessible on narrow mobile');
  await shot('loans-empty-mobile-320');
  await navigate('loans-completed');
  const completed=await c.call("function(){const details=document.querySelector('.loan-history'),summary=details?.querySelector('summary');if(!details||!summary)return {found:false};summary.click();const item=details.querySelector('.loan-list-row[data-loan-lifecycle=completed]');const p=item?.querySelector('.installment-segments');return {found:Boolean(item),expanded:details.open,active:document.querySelectorAll('.loan-list-row[data-loan-lifecycle=active]').length,overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
  assert(completed.found&&completed.expanded&&completed.active===0&&completed.overflow<=1,'fully paid Loans are archived in expandable historical view without active payment actions: '+JSON.stringify(completed));
  const completedVisible=await c.call("function(){const title=document.querySelector('.loan-history .loan-list-row[data-loan-lifecycle=completed] h3');if(!title)return {visible:false};title.scrollIntoView({block:'center',behavior:'instant'});const rect=title.getBoundingClientRect(),bar=document.querySelector('.topbar')?.getBoundingClientRect();return {visible:rect.top>=(bar?.bottom??0)+8&&rect.bottom<=innerHeight-56&&rect.right<=innerWidth+1,top:rect.top,bottom:rect.bottom,right:rect.right,title:title.textContent||''}}");
  assert(completedVisible.visible,'Completed Loans mobile screenshot must actually show its historical loan below the toolbar: '+JSON.stringify(completedVisible));
  await sleep(120);
  await shot('loans-completed-mobile-320');

  c.close();console.log(`Loans remediation QA passed. Evidence: ${evidenceDir}`);
}finally{child.kill('SIGTERM')}
