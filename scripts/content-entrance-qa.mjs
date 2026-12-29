import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync,writeFileSync } from 'node:fs';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-content-entrance-evidence';
mkdirSync(evidenceDir,{recursive:true});

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const pages=['dashboard','transactions','savings','cards','credit','loans','lending','recurring','planning','attention','reports','settings'];
const viewports=[{name:'desktop',width:1280,height:900,mobile:false},{name:'mobile',width:375,height:812,mobile:true}];
const chrome=process.env.MYFINHUB_QA_PRIMARY_BROWSER||execFileSync('bash',['-lc','command -v chromium || command -v chromium-browser || command -v google-chrome'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for loading-shift audit.');
const port=9384;
const profile=`/tmp/myfinhub-content-entrance-qa-chrome-${process.pid}`;
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','about:blank'],{stdio:['ignore','ignore','pipe']});
let browserDiagnostics='',spawnError='';
child.stderr.on('data',chunk=>{browserDiagnostics=(browserDiagnostics+chunk.toString()).slice(-4000)});
child.on('error',error=>{spawnError=error.message});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){
  for(let i=0;i<100;i++){
    if(spawnError||child.exitCode!==null)throw new Error(`Browser bootstrap exited before CDP was ready (exit ${child.exitCode}, spawn ${spawnError||'ok'}): ${browserDiagnostics}`);
    try{const response=await fetch(url);if(response.ok)return}catch{}
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url} with ${chrome}: ${browserDiagnostics||'no browser diagnostics'}`);
}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async eval(expression){const result=await this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime evaluation failed');return result.result.value}
  close(){this.ws?.close()}
}
const assert=(value,message)=>{if(!value)throw new Error(`Content-motion assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();
  try{
    await c.send('Page.enable');await c.send('Runtime.enable');
    await c.send('Page.addScriptToEvaluateOnNewDocument',{source:`globalThis.__MYFINHUB_CLS=0;new PerformanceObserver(list=>{for(const entry of list.getEntries()){if(!entry.hadRecentInput)globalThis.__MYFINHUB_CLS+=entry.value}}).observe({type:'layout-shift',buffered:true});`});
    // Observe natural first-mount and subsequent route motion without resetting,
    // seeking or pausing any animation. The shared collection entrance stays
    // independent of the workspace wrapper's initial opacity.
    await c.send('Page.addScriptToEvaluateOnNewDocument',{source:`
      (()=>{const trace={frames:[],active:true};globalThis.__workspaceMotionTrace=trace;
        let previous=null;
        const sample=phase=>{if(!trace.active)return;const node=document.querySelector('[data-workspace-page]');if(!node)return;
          if(phase==='mount'&&node===previous)return;
          previous=node;const style=getComputedStyle(node);
          if(trace.frames.length<800)trace.frames.push({phase,page:node.dataset.workspacePage,opacity:Number(style.opacity),transform:style.transform,at:performance.now()});
        };
        new MutationObserver(()=>sample('mount')).observe(document,{childList:true,subtree:true});
        const frame=()=>{if(!trace.active)return;sample('frame');requestAnimationFrame(frame)};requestAnimationFrame(frame);
      })();
    `});
    const naturalMotion=[];
    for(const viewport of viewports){
      await c.send('Emulation.setDeviceMetricsOverride',{width:viewport.width,height:viewport.height,deviceScaleFactor:1,mobile:viewport.mobile});
      for(const preference of ['no-preference','reduce']){
        await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:preference}]});
        await c.send('Page.navigate',{url:`${baseUrl}?page=dashboard`});
        let ready=false;
        for(let i=0;i<100;i++){ready=await c.eval("Boolean(document.querySelector('[data-workspace-page=dashboard] h1'))&&Boolean(globalThis.__workspaceMotionTrace?.frames.length)");if(ready)break;await sleep(50)}
        assert(ready,`${viewport.name}/${preference}: natural initial Dashboard mounted`);
        await sleep(350);
        const first=await c.eval("globalThis.__workspaceMotionTrace.frames.filter(row=>row.page==='dashboard')");
        const firstVisible=first.length>0&&first.every(row=>row.opacity>=.99);
        assert(firstVisible,`${viewport.name}/${preference}: initial workspace never fades from invisible: ${JSON.stringify(first.slice(0,4))}`);
        const selector=viewport.mobile?'[data-nav-page="transactions"]':'.sidebar nav button[aria-label="Συναλλαγές"]';
        const point=await c.eval(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)return null;const r=node.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,visible:r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight}})()`);
        assert(point?.visible,`${viewport.name}: Transactions navigation visible`);
        await c.send('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
        await c.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
        ready=false;
        for(let i=0;i<100;i++){ready=await c.eval("Boolean(document.querySelector('[data-workspace-page=transactions] h1'))");if(ready)break;await sleep(50)}
        assert(ready,`${viewport.name}/${preference}: natural navigation reached Transactions`);
        await sleep(350);
        const trace=await c.eval("globalThis.__workspaceMotionTrace.active=false;globalThis.__workspaceMotionTrace.frames");
        const incoming=trace.filter(row=>row.page==='transactions');
        const outgoing=trace.filter(row=>row.page==='dashboard'&&row.at>first.at(-1).at);
        const routeAnimated=incoming.some(row=>row.opacity<.95)||outgoing.some(row=>row.opacity<.95);
        assert(incoming.length>0&&incoming.at(-1).opacity>=.99,`${viewport.name}/${preference}: subsequent route settles visible`);
        assert(preference==='reduce'?!routeAnimated:routeAnimated,`${viewport.name}/${preference}: subsequent route retains only allowed motion`);
        naturalMotion.push({viewport:viewport.name,preference,firstVisible,routeAnimated,first: first.slice(0,3),outgoing:outgoing.filter(row=>row.opacity<.95).slice(0,5),incoming:incoming.slice(0,5),settled:incoming.at(-1)});
      }
    }
    writeFileSync(`${evidenceDir}/natural-workspace-motion.json`,JSON.stringify(naturalMotion,null,2));
    await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    for(const viewport of viewports){
      await c.send('Emulation.setDeviceMetricsOverride',{width:viewport.width,height:viewport.height,deviceScaleFactor:1,mobile:viewport.mobile});
      await c.send('Page.navigate',{url:`${baseUrl}?page=savings&save=loading`});
      for(let i=0;i<100;i++){
        if(await c.eval("Boolean(document.querySelector('.qa-loading-route .skeleton-shape-card'))"))break;
        if(i===99)throw new Error(`${viewport.name}: initial Savings skeleton did not appear`);
        await sleep(60);
      }
      const initialPaint=await c.eval(`(async()=>{
        const {applyThemePreference}=await import('/src/lib/theme.ts');
        applyThemePreference('dark');
        return getComputedStyle(document.querySelector('.qa-loading-route .skeleton-shape-card')).backgroundColor;
      })()`);
      assert(initialPaint==='rgb(24, 36, 58)',`WIN-01 ${viewport.name}: Dark initial skeleton surface ${initialPaint}`);
      const initialShot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      writeFileSync(`${evidenceDir}/savings-loading-${viewport.name}-dark.png`,Buffer.from(initialShot.data,'base64'));
      for(const page of pages){
        const qaUrl=`${baseUrl}?page=${page}`;
        await c.send('Page.navigate',{url:qaUrl});
        for(let i=0;i<100;i++){if(await c.eval("Boolean(document.querySelector('#main-workspace h1'))"))break;if(i===99)throw new Error(`${page} did not become ready`);await sleep(60)}
        await sleep(80);
        await c.eval(`(async()=>{const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference('dark');globalThis.__MYFINHUB_CLS=0})()`);
        // The 350ms refresh skeleton can unmount between separate CDP reads
        // under CI load. Arm the observer before clicking, and capture the
        // route identifier plus overflow in the same actual skeleton frame.
        const armed=await c.eval("(()=>{const key='__MYFINHUB_MOTION_SKELETON_QA__';globalThis[key]?.observer?.disconnect?.();const record={snapshot:null};const sample=()=>{if(record.snapshot)return;const skeleton=document.querySelector('.qa-loading-route .page-skeleton');if(!skeleton)return;const panel=skeleton.querySelector('.skeleton-shape-card,.skeleton-shape-panel');const fill=skeleton.querySelector('.skeleton');record.snapshot={page:skeleton.dataset.skeletonPage||'',overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth,surface:panel?getComputedStyle(panel).backgroundColor:null,placeholder:fill?getComputedStyle(fill).backgroundImage:null}};const observer=new MutationObserver(sample);observer.observe(document.documentElement,{childList:true,subtree:true});globalThis[key]={record,observer};sample();return true})()");
        assert(armed,`${viewport.name}/${page}: skeleton observer is armed`);
        const started=await c.eval(`(()=>{const button=document.querySelector('.top-actions button[aria-label="Ανανέωση δεδομένων"]');if(!button)return false;button.click();return true})()`);
        assert(started,`${viewport.name}/${page}: refresh control is available`);
        let transition=null;
        for(let i=0;i<60;i++){transition=await c.eval("globalThis.__MYFINHUB_MOTION_SKELETON_QA__?.record?.snapshot||null");if(transition)break;await sleep(15)}
        assert(transition,`${viewport.name}/${page}: refresh renders the route skeleton`);
        assert(transition.page===page,`${viewport.name}/${page}: skeleton route was ${transition.page}`);
        assert(transition.surface==='rgb(24, 36, 58)'&&transition.placeholder?.includes('linear-gradient'),`WIN-01 ${viewport.name}/${page}: refresh skeleton must paint semantic Dark surfaces: ${JSON.stringify(transition)}`);
        assert(transition.overflow<=1,`${viewport.name}/${page}: skeleton horizontal overflow ${transition.overflow}px`);
        for(let i=0;i<80;i++){if(!(await c.eval("Boolean(document.querySelector('.qa-loading-route'))")))break;if(i===79)throw new Error(`${viewport.name}/${page}: loading skeleton did not resolve`);await sleep(20)}
        await c.eval("globalThis.__MYFINHUB_MOTION_SKELETON_QA__?.observer?.disconnect?.();delete globalThis.__MYFINHUB_MOTION_SKELETON_QA__");
        // Capture deterministic motion phases after the real skeleton → data
        // transition. Restart only test animations to sample identical frames.
        if(['dashboard','transactions','cards','loans'].includes(page)){
          const selection=page==='dashboard'?'.approved-primary-grid':page==='transactions'?(viewport.mobile?'.mobile-transaction-list':'.transactions-approved-table tbody'):page==='cards'?'.cards-grid':'.loan-list';
          for(const theme of ['light','dark']){
            const appliedTheme=await c.eval(`(async()=>{const mod=await import('/src/lib/theme.ts');mod.applyThemePreference('${theme}');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return {theme:document.documentElement.dataset.theme,canvas:getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim(),expectedCanvas:mod.themeTokens('${theme}')['--canvas']}})()`);
            assert(appliedTheme.theme===theme&&appliedTheme.canvas===appliedTheme.expectedCanvas,`${viewport.name}/${page}: ${theme} theme tokens were not applied: ${JSON.stringify(appliedTheme)}`);
            const count=await c.eval(`(()=>{const root=document.querySelector('${selection}');const nodes=[...root?.children||[]].filter(el=>el.getClientRects().length>0);if(!nodes.length)return 0;for(const node of nodes.slice(0,6)){node.style.animation='none';void node.offsetWidth;node.style.removeProperty('animation')}globalThis.__motionQaAnimations=nodes.flatMap(node=>node.getAnimations()).filter(a=>a.animationName==='rh-bank-in'||a.animationName==='rh-backdrop-in');for(const a of globalThis.__motionQaAnimations)a.pause();return globalThis.__motionQaAnimations.length})()`);
            assert(count>0,`${viewport.name}/${page}: opted-in content has running shared entrance animation`);
            for(const [state,ms] of [['first',0],['mid',90],['settled',600]]){
              await c.eval(`for(const a of globalThis.__motionQaAnimations){a.currentTime=${ms};a.pause()}`);
              const sample=await c.eval(`(()=>{const root=document.querySelector('${selection}'),node=[...root.children].find(el=>el.getClientRects().length>0);const opacity=Number(getComputedStyle(node).opacity),rect=node.getBoundingClientRect();return {opacity,top:rect.top,overflow:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)-innerWidth}})()`);
              assert(sample.overflow<=1,`${viewport.name}/${page}/${state}: horizontal overflow ${sample.overflow}px`);
              if(state==='first')assert(sample.opacity<=0.1,`${viewport.name}/${page}: entrance first frame opacity ${sample.opacity}`);
              if(state==='settled')assert(sample.opacity>=.99,`${viewport.name}/${page}: entrance did not settle ${sample.opacity}`);
              const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
              writeFileSync(`${evidenceDir}/motion-${page}-${viewport.name}-${theme}-${state}.png`,Buffer.from(shot.data,'base64'));
            }
            await c.eval("globalThis.__motionQaAnimations?.forEach(a=>a.cancel());delete globalThis.__motionQaAnimations");
          }
        }
        await sleep(80);
        const cls=Number(await c.eval('globalThis.__MYFINHUB_CLS||0'));
        const overflow=await c.eval('Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth');
        console.log(`${viewport.name}/${page}: skeleton → content CLS ${cls.toFixed(3)} · horizontal overflow ${Math.round(overflow)}px`);
        assert(cls<=0.10,`${viewport.name}/${page}: skeleton/content CLS ${cls.toFixed(3)} > 0.10`);
        assert(overflow<=1,`${viewport.name}/${page}: post-loading horizontal overflow ${overflow}px`);
      }
    }
    // Mandatory OS reduced-motion override: no nonessential collection animation.
    await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await c.send('Page.navigate',{url:`${baseUrl}?page=dashboard`});
    for(let i=0;i<100;i++){if(await c.eval("Boolean(document.querySelector('.approved-primary-grid > *'))"))break;await sleep(50)}
    const reduced=await c.eval("(()=>{const node=document.querySelector('.approved-primary-grid > *');return node?{animation:getComputedStyle(node).animationName,opacity:Number(getComputedStyle(node).opacity)}:null})()");
    assert(reduced?.animation==='none'&&reduced.opacity===1,`OS reduced motion must remove collection entrance: ${JSON.stringify(reduced)}`);
    await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    console.log('Cross-page content entrance frames and OS reduced-motion contract validated.');
    console.log('Skeleton/loading layout-shift audit passed for every route on desktop and narrow mobile.');
  }finally{c.close()}
}finally{
  child.kill('SIGTERM');
}
