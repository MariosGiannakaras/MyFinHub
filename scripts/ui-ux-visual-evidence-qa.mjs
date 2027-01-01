import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertSyntheticVisualQaUrl, visualEvidenceContext, verifyFullPageEvidence, assertRowsInPng, requiresRoutineTablePixelProof, dashboardChartPaint, validDashboardChartPaint, waitForStableDashboardCharts, assertDashboardChartsInPng, validDashboardChartPixels, captureNaturalDashboardChartPixels, captureSettledDashboardFullDocument } from './visual-evidence-store.mjs';
import { transactionPaintState, settleTransactionCapture, releaseTransactionCapture } from './transaction-paint-probe.mjs';

const context=visualEvidenceContext();
const {appVersion,timeZone,timestamp,generatedAt,shortSha,evidenceRoot}=context;
const baseUrl=assertSyntheticVisualQaUrl(process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html');
mkdirSync(evidenceRoot,{recursive:true});
const coverage=JSON.parse(readFileSync('docs/audits/WHOLE_APP_RENDERED_STATE_COVERAGE_649.json','utf8'));
const matrix=process.env.MYFINHUB_UX_FULL_ROUTE_MATRIX==='1'?'route-theme':'baseline';
const diagnosticStrategy=process.env.MYFINHUB_UX_DASHBOARD_COMPOSITOR_DIAGNOSTIC||null;
if(diagnosticStrategy!==null&&!['hint','cdp'].includes(diagnosticStrategy))throw new Error('Invalid diagnostic compositor strategy');
const diagnosticFailures=[];
const diagnosticVariant=process.env.MYFINHUB_UX_DASHBOARD_COMPOSITOR_VARIANT||null;
if(diagnosticVariant!==null&&(!diagnosticStrategy||!['reversed','scrollbars','compositor'].includes(diagnosticVariant)))throw new Error('Invalid diagnostic compositor variant');
const diagnosticChromeFlags=diagnosticVariant==='scrollbars'?['--hide-scrollbars']:diagnosticVariant==='compositor'?['--run-all-compositor-stages-before-draw']:[];
const chrome=execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for visual evidence QA.');
const port=9231;
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--user-data-dir=/tmp/myfinhub-ui-visual-evidence-chrome','--no-sandbox','--disable-gpu',...diagnosticChromeFlags,'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<80;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}close(){this.ws?.close()}}
const pages={dashboard:'Οι λογαριασμοί μου',transactions:'Συναλλαγές',savings:'Αποταμίευση',cards:'Κάρτες',credit:'Πιστωτική Κάρτα',loans:'Δόσεις & Δάνεια',lending:'Δανεικά / Οφειλές',recurring:'Πάγια & Συνδρομές',planning:'Προγραμματισμός & πρόβλεψη ρευστότητας',attention:'Έλεγχος',reports:'Αναφορές',settings:'Ρυθμίσεις'};
const viewports=matrix==='route-theme'?coverage.routeMatrix.requiredViewports.map(({id,width,height})=>({mode:id,width,height})):[{mode:'desktop',width:1440,height:1000},{mode:'mobile',width:375,height:812}];
const themes=matrix==='route-theme'?(diagnosticVariant==='reversed'?[...coverage.routeMatrix.themes].reverse():coverage.routeMatrix.themes):[null];
const screenshots=[];
// Exact retired composition classes, not prefixes of active semantic roles.
const retiredWorkspaceClasses=["report-kpis","useful-report-kpis","report-comparison","account-report-list","category-icon-list","report-pressure-card","dashboard-grid","lower-grid","chart-panel","pie-layout","quick-panel"];
for(const page of Object.keys(pages)){const dir=resolve(evidenceRoot,page);mkdirSync(dir,{recursive:true});for(const name of readdirSync(dir))if(name.includes('__full-page__')&&name.endsWith('.png'))rmSync(resolve(dir,name),{force:true})}
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  let target=null,c=null;
  const openViewportTarget=async()=>{
    if(target){
      c.close();
      const closed=await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
      if(!closed.ok)throw new Error('Failed to close previous viewport CDP target');
    }
    const response=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'});
    if(!response.ok)throw new Error('Failed to create isolated viewport CDP target');
    target=await response.json();
    if(!target.id||!target.webSocketDebuggerUrl)throw new Error('Missing isolated viewport CDP identity');
    c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');
  };
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  const waitForDashboardSteadyState=async()=>{
    const mobile=await c.call("function(){return matchMedia('(max-width:680px)').matches}");
    if(mobile){
      for(let i=0;i<120;i++){
        const ready=await c.call("function(){const disclosure=document.querySelector('.dashboard-mobile-disclosure');const charts=document.querySelector('.approved-chart-grid');return disclosure?.getAttribute('aria-expanded')==='false'&&charts?.classList.contains('mobile-collapsed')&&Boolean(document.querySelector('.dashboard-mobile-summary-donut'))}");
        if(ready)return;
        await sleep(100);
      }
      throw new Error('Timed out waiting for collapsed mobile Dashboard analytics');
    }
    return waitForStableDashboardCharts(c,'fully painted desktop Dashboard charts');
  };
  let checkedDashboardChartGuard=false;
  const assertDashboardChartGuard=async()=>{
    if(checkedDashboardChartGuard)return;
    // Demonstrate the actual browser probe rejects a missing sector, then
    // restore the live synthetic chart before capture. No production motion
    // override, fixed delay, or forced chart completion.
    const summarySvgSelector='.summary-donut .recharts-surface';
    const original=await c.call("function(selector){const path=document.querySelector(selector)?.querySelector('path.recharts-sector');const d=path?.getAttribute('d');if(!d)throw new Error('Missing settled Dashboard sector');path.setAttribute('d','');return d}",[summarySvgSelector]);
    try{
      if(validDashboardChartPaint(await c.call(dashboardChartPaint.toString())))throw new Error('Dashboard capture guard accepted an incomplete ring');
    }finally{
      await c.call("function(selector,d){document.querySelector(selector).querySelector('path.recharts-sector').setAttribute('d',d)}",[summarySvgSelector,original]);
    }
    await waitForDashboardSteadyState();
    checkedDashboardChartGuard=true;
    console.log('Dashboard capture guard: incomplete ring rejected; live chart restored');
  };
  // Capture both essential states: private on fresh load, then deliberate reveal for money-bearing visual evidence.
  // Never require Recharts to render while privacy hides the underlying numeric series.
  const revealDashboardForVisualEvidence=async()=>{
    // Keep this test strict: only the three monetary KPI fields are counted here.
    // The donut's independent percentage labels are checked separately.
    // No amount text is returned to Node, so failure diagnostics stay privacy-safe.
    let last=null;
    for(let i=0;i<100;i++){
      last=await c.call("function(){const toggle=document.querySelector('.dashboard-approved-heading .privacy-toggle');const primary=[...document.querySelectorAll('.approved-account-card[data-balance-visibility=\"masked\"] .approved-balance')];const summary=[...document.querySelectorAll('.summary-income > div > b,.summary-expense > div > b,.summary-net > div:first-child > b')];const sectors=[...document.querySelectorAll('.summary-donut span b')];const charts=[...document.querySelectorAll('.summary-donut .recharts-surface,.approved-bar-wrap .recharts-surface,.approved-category-donut .recharts-surface')];const isHidden=node=>node.textContent.includes('•')&&!/\\d/.test(node.textContent);const allAccounts=[...document.querySelectorAll('.approved-account-card[data-account-id]')];return {toggle:toggle?.getAttribute('aria-pressed')||null,accounts:allAccounts.length,primary:primary.length,primaryMasked:primary.filter(isHidden).length,summary:summary.length,summaryMasked:summary.filter(isHidden).length,sectors:sectors.length,sectorsMasked:sectors.filter(isHidden).length,charts:charts.length}}");
      if(last.toggle==='false'&&last.accounts>0&&last.primary===last.accounts&&last.primaryMasked===last.primary&&last.summary===3&&last.summaryMasked===3&&last.sectors===2&&last.sectorsMasked===2&&last.charts===0)break;
      await sleep(100);
    }
    if(!last||last.toggle!=='false'||last.accounts<1||last.primary!==last.accounts||last.primaryMasked!==last.primary||last.summary!==3||last.summaryMasked!==3||last.sectors!==2||last.sectorsMasked!==2||last.charts!==0)
      throw new Error(`Dashboard default privacy assertion failed (counts and flags only): ${JSON.stringify(last)}`);
    await c.call("function(){const toggle=document.querySelector('.dashboard-approved-heading .privacy-toggle');if(!toggle)throw new Error('Dashboard privacy toggle missing');toggle.click();return true}");
    for(let i=0;i<100;i++){if(await c.call("function(){return document.querySelector('.dashboard-approved-heading .privacy-toggle')?.getAttribute('aria-pressed')==='true'}"))return;await sleep(100)}
    throw new Error('Dashboard privacy did not reveal after explicit toggle');
  };
    const assertReportCreditLayout=async()=>{
    const geometry=await c.call("function(){const grid=document.querySelector('.report-upcoming-card .report-operations-grid.report-credit-portfolio');const card=grid?.querySelector('.report-credit-portfolio-card');const copy=card?.querySelector('div');if(!grid||!card||!copy)return null;const outer=grid.getBoundingClientRect(),box=card.getBoundingClientRect(),text=copy.getBoundingClientRect();return {gridWidth:outer.width,cardWidth:box.width,copyWidth:text.width,rightOverflow:Math.max(0,box.right-outer.right,text.right-box.right),viewportOverflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)}}");
    if(!geometry||geometry.cardWidth<geometry.gridWidth*.9||geometry.copyWidth<geometry.cardWidth*.5||geometry.rightOverflow>2||geometry.viewportOverflow>2)
      throw new Error(`Reports credit portfolio nested grid is clipped: ${JSON.stringify(geometry)}`);
  };
  // A route title can paint before its staggered table/list rows. Wait for
  // finite content-entrance animations and (for Transactions) actual opaque
  // populated rows; do not turn a premature screenshot into a ledger-loss finding.
  function routeCollectionPaint(){
    const visible=node=>{const rect=node.getBoundingClientRect(),style=getComputedStyle(node);return rect.width>0&&rect.height>0&&style.display!=='none'&&style.visibility!=='hidden'};
    const nodes=[...document.querySelectorAll('[data-content-entrance] > *,table[data-content-entrance="table"] tbody > tr')].filter(visible);
    const workspace=document.querySelector('#main-workspace');
    const effectiveOpacity=node=>{
      let value=1;
      for(let parent=node;parent;parent=parent.parentElement)value*=Number(getComputedStyle(parent).opacity);
      return value;
    };
    const pending=nodes.filter(node=>node.getAnimations().some(anim=>
      (anim.pending||anim.playState==='running'||anim.playState==='paused')&&
      Number.isFinite(anim.effect?.getComputedTiming()?.endTime))).length;
    const collectionFaded=nodes.filter(node=>effectiveOpacity(node)<.98).length;
    const workspacePainted=Boolean(workspace&&visible(workspace)&&effectiveOpacity(workspace)>=.98);
    const pendingImages=[...document.images].filter(img=>{
      const rect=img.getBoundingClientRect();
      return rect.width>0&&rect.height>0&&rect.top<innerHeight+40&&rect.bottom>=-40&&!img.complete;
    }).length;
    const desktopRows=[...document.querySelectorAll('.transactions-approved-table tbody tr')];
    const mobileRows=[...document.querySelectorAll('.mobile-transaction-row')];
    const isMobile=matchMedia('(max-width:680px)').matches;
    const rows=(isMobile?mobileRows:desktopRows).filter(visible);
    const faded=rows.filter(row=>Number.parseFloat(getComputedStyle(row).opacity)<.98).length;
    return {nodes:nodes.length,pending,pendingImages,collectionFaded,workspacePainted,rows:rows.length,faded,mode:isMobile?'mobile':'desktop',
      geometry:nodes.map(node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)})};
  }
  const collectionReady=state=>state.workspacePainted&&!state.pending&&!state.collectionFaded&&!state.pendingImages;
  const waitForVisualPaint=async(page)=>{
    await c.call("async function(){if(document.fonts?.ready)await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}");
    let last=null,lastPaint=null,previous=null;
    for(let attempt=0;attempt<80;attempt++){
      last=await c.call(routeCollectionPaint.toString());
      if(page==='transactions')lastPaint=await c.call(transactionPaintState.toString());
      if(collectionReady(last)&&(page!=='transactions'||lastPaint?.ready)){
        if(previous&&JSON.stringify(previous.geometry)===JSON.stringify(last.geometry))return last;
        previous=last;
        await c.call("async function(){await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}");
      }else previous=null;
      await sleep(50);
    }
    throw new Error('Visual evidence did not reach painted content state for '+page+': '+JSON.stringify({animations:last&&{...last,geometry:undefined},ledger:lastPaint}));
  };
  // Exercise the same live probe with a real paused delayed CSS entrance.
  // Never leave this synthetic node in captured product content.
  let checkedCollectionGuard=false;
  const assertCollectionGuard=async page=>{
    if(checkedCollectionGuard)return;
    const reduced=await c.call("function(){return matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.motion==='reduced'}");
    if(reduced)throw new Error('Paused collection negative control requires normal motion before any static capture override');
    const before=await waitForVisualPaint(page);
    try{
      await c.call("async function(){const root=document.createElement('div');root.id='qa-route-collection-probe';root.dataset.contentEntrance='list';root.style.cssText='position:fixed;top:0;left:0;pointer-events:none';const child=document.createElement('div');child.style.cssText='width:16px;height:16px;animation:rh-bank-in 190ms ease 1s backwards paused';root.append(child);document.body.append(root);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}");
      const blocked=await c.call(routeCollectionPaint.toString());
      if(collectionReady(blocked)||blocked.pending<=before.pending||blocked.collectionFaded<=before.collectionFaded)
        throw new Error('Route capture guard accepted a paused transparent collection entrance');
    }finally{
      await c.call("function(){document.getElementById('qa-route-collection-probe')?.remove()}");
    }
    const restored=await waitForVisualPaint(page);
    if(restored.nodes!==before.nodes)throw new Error('Route capture guard fixture changed collection inventory');
    checkedCollectionGuard=true;
    console.log('Route capture guard: paused transparent entrance rejected; live collection restored');
  };
  const navigate=async(page,heading,theme)=>{const url=new URL(baseUrl);url.searchParams.set('page',page);url.searchParams.set('visual','1');await c.send('Page.navigate',{url:url.href});for(let i=0;i<100;i++){if(await c.call("function(text){return document.readyState==='complete'&&(document.querySelector('#main-workspace h1')?.textContent||'').includes(text)}",[heading]))break;if(i===99)throw new Error(`Timed out waiting for visual route ${page}`);await sleep(100)}if(theme){const resolved=await c.call("async function(theme){const mod=await import('/src/lib/theme.ts');mod.setThemePreference(theme);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return document.documentElement.dataset.theme}",[theme]);if(resolved!==theme)throw new Error('Requested route theme did not resolve: '+theme)}await waitForVisualPaint(page);if(page==='dashboard'){await revealDashboardForVisualEvidence();const proof=await waitForDashboardSteadyState();if(proof)await assertDashboardChartGuard()}if(page==='reports')await assertReportCreditLayout();const visibleQaControl=await c.call("function(){const node=document.querySelector('[data-qa-crash]');if(!node)return false;const style=getComputedStyle(node),rect=node.getBoundingClientRect();return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0}");if(visibleQaControl)throw new Error(`QA-only crash control is visible in visual capture for ${page}`)};
  const assertMobileCreditHistory=async()=>{
    const state=await c.call(`function(){
      const rows=[...document.querySelectorAll('.credit-purchases-table tbody tr,.credit-payments-table tbody tr')];
      const allRows=[...document.querySelectorAll('.credit-card-redesign-page .semantic-table tbody tr')];
      const label=cell=>getComputedStyle(cell,'::before').content;
      const validLabels=allRows.every(row=>{
        const cells=[...row.querySelectorAll('td')],headers=[...row.closest('table').querySelectorAll('thead th')].map(node=>node.textContent.trim());
        if(!cells.length||cells.length!==headers.length||!cells.every((cell,i)=>cell.dataset.label===headers[i]&&label(cell)===JSON.stringify(headers[i])))return false;
        const first=cells[0],next=first.nextSibling,expected=label(first);
        try{row.append(first);return label(first)===expected&&cells.every(cell=>label(cell)===JSON.stringify(cell.dataset.label))}finally{row.insertBefore(first,next)}
      });
      const details=rows.map(row=>{const amount=row.querySelector('td.amount'),actions=row.querySelector('td.actions'),amountRect=amount?.getBoundingClientRect(),actionsRect=actions?.getBoundingClientRect();return {amountVisible:Boolean(amountRect&&amountRect.width>0&&amountRect.left>=0&&amountRect.right<=innerWidth+1),actionsVisible:Boolean(actionsRect&&actionsRect.width>0&&actionsRect.left>=0&&actionsRect.right<=innerWidth+1)}});
      return {rows:details.length,details,validLabels,overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth};
    }`);
    if(!state.rows)throw new Error('Visual QA expected populated mobile credit history rows');
    if(!state.validLabels)throw new Error('Mobile credit history labels must match semantic headers and survive sibling reorder');
    if(state.overflow>1||state.details.some(item=>!item.amountVisible||!item.actionsVisible))throw new Error(`Mobile credit history is clipped or unreadable: ${JSON.stringify(state)}`);
  };
  let checkedDashboardRasterGuard=false;
  const fullPage=async(page,mode,width,height,theme,dashboardNaturalCharts)=>{
    let captureOverride=false,collectionOverride=false;
    if(!checkedCollectionGuard)throw new Error('Collection negative control must pass before any full-page capture');
    const painted=await waitForVisualPaint(page);
    try{
    if(page==='transactions'){
      const before=await c.call(transactionPaintState.toString());
      if(!before.ready)throw new Error('Unsettled Transactions before screenshot override: '+JSON.stringify(before));
      await c.call(settleTransactionCapture.toString());captureOverride=true;
      const after=await c.call(transactionPaintState.toString());
      if(!after.ready||after.expected!==before.expected||after.total!==before.total)
        throw new Error('Screenshot entrance stabilization changed Transactions ledger state: '+JSON.stringify({before,after}));
    }else if(painted.nodes&&!(page==='dashboard'&&width>680)){
      // Static Dashboard already uses OS reduced motion; the verified shared
      // capture preparation leaves its actual collection styles untouched.
      // Chromium full-page rasterization can resurrect completed backwards-fill
      // entrance layers. Apply only the existing shared collection animation
      // scope, after live paint is proven. Preserve measured geometry/opacity;
      // never force visibility or change production motion.
      collectionOverride=true;
      await c.call("async function(){if(document.querySelector('style[data-route-collection-capture-only]'))throw new Error('Duplicate collection capture override');const style=document.createElement('style');style.dataset.routeCollectionCaptureOnly='true';style.textContent=':is([data-content-entrance=grid] > *,[data-content-entrance=list] > *,[data-content-entrance=table] > tr,table[data-content-entrance=table] tbody > tr){animation:none!important}';document.head.append(style);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}");
      const after=await c.call(routeCollectionPaint.toString());
      if(!collectionReady(after)||after.nodes!==painted.nodes||JSON.stringify(after.geometry)!==JSON.stringify(painted.geometry))
        throw new Error('Route collection capture override changed live paint or geometry');
    }
      if(page==='savings'){
        const separated=await c.call("function(){const nodes=[...document.querySelectorAll('.savings-goals-empty')].filter(node=>node.getClientRects().length);return nodes.length===1&&nodes.every(node=>(node.textContent||'').includes('Δεν έχεις προσωπικό στόχο. Το κοινό υπόλοιπο αποταμίευσης'))}");
        if(!separated)throw new Error('Savings no-goal explanation must retain its visible sentence boundary');
      }
      const retired=await c.call("function(names){return names.filter(name=>document.getElementsByClassName(name).length>0)}",[retiredWorkspaceClasses]);
      if(retired.length)throw new Error('Retired workspace composition class mounted in '+page+'/'+mode+': '+retired.join(', '));
      const dashboardCapture=page==='dashboard'&&width>680?(diagnosticStrategy?await captureSettledDashboardFullDocument(c,width,height,diagnosticStrategy):await captureSettledDashboardFullDocument(c,width,height)):undefined;
      const dashboardChartPaintProof=dashboardCapture?.geometry;
      const dashboardCapturePreparation=dashboardCapture?.preparation;
      const settledCollection=dashboardCapture?await c.call(routeCollectionPaint.toString()):painted;
      if(!collectionReady(settledCollection)||settledCollection.nodes!==painted.nodes)throw new Error('Dashboard capture changed settled collection inventory or paint');
      if(dashboardChartPaintProof)console.log('Settled Dashboard chart proof '+mode+'/'+(theme??'observed')+': '+JSON.stringify(dashboardChartPaintProof));
      const metrics=await c.send('Page.getLayoutMetrics');const size=metrics.cssContentSize||metrics.contentSize;
      const captureWidth=dashboardCapture?.capture.width??Math.max(1,Math.ceil(size.width)),captureHeight=dashboardCapture?.capture.height??Math.max(1,Math.min(16000,Math.ceil(size.height)));
      const observed=await c.call("function(){const url=new URL(location.href);return {theme:document.documentElement.dataset.theme,motionPreference:matchMedia('(prefers-reduced-motion: reduce)').matches?'reduce':'no-preference',observedViewport:{width:innerWidth,height:innerHeight},fixture:{path:url.pathname,page:url.searchParams.get('page'),visual:url.searchParams.get('visual')==='1'},privacyControls:[...document.querySelectorAll('.privacy-toggle[aria-pressed]')].map(node=>node.getAttribute('aria-pressed')==='true')}}");
      const shot=dashboardCapture?.shot??await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:captureWidth,height:captureHeight,scale:1}});
      const dashboardChartPixels=dashboardCapture?.pixels;
      if(dashboardChartPaintProof){
        if(observed.motionPreference!=='reduce')throw new Error('Dashboard static full-page evidence requires actual reduced-motion preference');
        if(!validDashboardChartPixels(dashboardChartPixels,dashboardChartPaintProof))throw new Error('Dashboard full-page PNG has missing chart pixels: '+JSON.stringify(dashboardChartPixels));
        if(!checkedDashboardRasterGuard){
          const blank=await c.call("function(width,height){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,width,height);return canvas.toDataURL('image/png').split(',')[1]}",[captureWidth,captureHeight]);
          if(validDashboardChartPixels(await c.call(assertDashboardChartsInPng.toString(),[blank,'document']),dashboardChartPaintProof))throw new Error('Dashboard raster guard accepted blank PNG');
          checkedDashboardRasterGuard=true;
          console.log('Dashboard raster guard rejected blank PNG with complete live geometry');
        }
        console.log('Dashboard raster proof '+mode+'/'+(theme??'observed')+': '+JSON.stringify({pixels:dashboardChartPixels,preparation:dashboardCapturePreparation}));
      }
      // Reuse the final-capture pixel probe after actual settled live paint.
      const needsPixelProof=requiresRoutineTablePixelProof(page,width);
      const rowPixelProof=needsPixelProof?await c.call(assertRowsInPng.toString(),[page,shot.data]):undefined;
      if(needsPixelProof&&(!rowPixelProof||rowPixelProof.count<2||rowPixelProof.failures.length))
        throw new Error('Routine PNG has missing synthetic table row text: '+page+'/'+mode+' '+JSON.stringify(rowPixelProof));
      const fileName=`${appVersion}__${timestamp}__full-page__${mode}-${width}x${height}${theme?'-'+theme:''}.png`;
      const bytes=Buffer.from(shot.data,'base64');
      const surfaceDir=resolve(evidenceRoot,page);writeFileSync(resolve(surfaceDir,fileName),bytes);
      screenshots.push({file:`visual-qa/${page}/${fileName}`,page,state:'LATEST',viewport:{mode,width,height},capture:{width:captureWidth,height:captureHeight},...observed,rowPixelProof,dashboardChartPaint:dashboardChartPaintProof,dashboardChartPixels,dashboardNaturalCharts,dashboardCapturePreparation,collectionPaint:{nodes:settledCollection.nodes,pending:settledCollection.pending,faded:settledCollection.collectionFaded,workspacePainted:settledCollection.workspacePainted,pendingImages:settledCollection.pendingImages},truncated:Math.ceil(size.height)>16000,sha256:createHash('sha256').update(bytes).digest('hex')});
      if(theme&&observed.theme!==theme)throw new Error('Route capture theme mismatch: '+page+'/'+mode+'/'+theme);
    }finally{
      if(captureOverride)await c.call(releaseTransactionCapture.toString());
      if(collectionOverride)await c.call("function(){document.querySelector('style[data-route-collection-capture-only]')?.remove()}");
    }
  };
  for(const item of viewports){
    if(diagnosticStrategy&&item.width<=680)continue;
    // Never carry Chromium mobile emulation/compositor state into a desktop
    // target. The original matrix failed on the first tablet after 48 mobile
    // cells while isolated desktop/tablet diagnostics passed.
    await openViewportTarget();
    await viewport(item.width,item.height);
    console.log('Isolated route viewport target '+item.mode+' '+target.id);
    for(const theme of themes)for(const [page,heading] of Object.entries(pages)){
      if(diagnosticStrategy&&page!=='dashboard')continue;
      const staticDashboard=page==='dashboard'&&item.width>680;
      if(staticDashboard)await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
      try{
        await navigate(page,heading,theme);
        await assertCollectionGuard(page);
        let natural;
        if(staticDashboard){
          const geometry=await waitForDashboardSteadyState();
          natural=await captureNaturalDashboardChartPixels(c,geometry);
          console.log('Dashboard normal-motion viewport raster proof '+item.mode+'/'+(theme??'observed')+': '+JSON.stringify(natural.pixels));
          // Re-navigate the same synthetic fixture with the actual OS media
          // override before chart mount. This is static evidence, not a
          // retry of a failed natural-motion assertion or a product change.
          await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
          await navigate(page,heading,theme);
        }
        if(item.width<=680&&page==='credit')await assertMobileCreditHistory();
        await fullPage(page,item.mode,item.width,item.height,theme,natural);
        console.log('Captured route cell '+page+'/'+item.mode+'/'+(theme??'observed'));
      }catch(error){
        if(!diagnosticStrategy)throw error;
        diagnosticFailures.push({page,width:item.width,height:item.height,theme,error:String(error.message||error)});
        console.error('Diagnostic compositor cell rejected '+JSON.stringify(diagnosticFailures.at(-1)));
      }finally{
        if(staticDashboard)await c.send('Emulation.setEmulatedMedia',{features:[]});
      }
    }
  }
  c.close();
  if(diagnosticStrategy){
    writeFileSync(resolve(evidenceRoot,'compositor-diagnostic.json'),JSON.stringify({kind:'diagnostic-only-no-acceptance',strategy:diagnosticStrategy,variant:diagnosticVariant,chromeFlags:diagnosticChromeFlags,themeOrder:themes,source:context.source,screenshots,failures:diagnosticFailures},null,2)+'\n');
    if(diagnosticFailures.length||screenshots.length!==4)throw new Error('Diagnostic compositor cells not all proven: '+JSON.stringify(diagnosticFailures));
    console.log('Four diagnostic cells passed; no routine or route-theme receipt emitted.');
  }else{
  const manifest={schemaVersion:2,layout:'surface-first-latest-only',matrix,appVersion,captureId:`${timestamp}__${shortSha}`,generatedAt,timeZone,source:context.source,baseUrl,screenshots};writeFileSync(resolve(evidenceRoot,'manifest.json'),`${JSON.stringify(manifest,null,2)}\n`);const receipt=verifyFullPageEvidence({context,coverage,matrix});writeFileSync(resolve(evidenceRoot,'route-coverage.json'),JSON.stringify(receipt,null,2)+'\n');console.log(`Full-page visual evidence QA passed: ${appVersion} (${receipt.captures} verified ${matrix} screenshots across ${Object.keys(pages).length} surfaces).`);
  }
}finally{child.kill('SIGTERM')}
