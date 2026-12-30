import { execFileSync } from 'node:child_process';
import {launchQaBrowser} from './qa-browser-cdp-startup.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { inspectIconPresentation, inspectSettledPresentation } from './icon-presentation-check.mjs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'visual-qa/runtime-evidence';
mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for UI/UX QA.');
let browserSession;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async eval(expression){const result=await this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime evaluation failed');return result.result.value}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
const assert=(value,message)=>{if(!value)throw new Error(`UI/UX browser QA assertion failed: ${message}`)};
const PAGE_HEADINGS={dashboard:'Οι λογαριασμοί μου',transactions:'Συναλλαγές',savings:'Αποταμίευση',cards:'Κάρτες',credit:'Πιστωτική Κάρτα',loans:'Δόσεις & Δάνεια',lending:'Δανεικά / Οφειλές',recurring:'Πάγια & Συνδρομές',planning:'Προγραμματισμός & πρόβλεψη ρευστότητας',attention:'Έλεγχος',reports:'Αναφορές',settings:'Ρυθμίσεις'};
const PAGE_IDS=Object.keys(PAGE_HEADINGS);

function inspectDensityGeometry(page){
  const main=document.querySelector('#main-workspace');
  if(!main)throw new Error('Missing main workspace');
  const round=n=>Math.round(n*10)/10;
  const visible=node=>{if(!node)return false;const r=node.getBoundingClientRect(),s=getComputedStyle(node);return r.width>0&&r.height>0&&s.visibility==='visible'};
  const select=selector=>[...main.querySelectorAll(selector)].filter(visible);
  const rect=node=>{
    if(!visible(node))return null;
    const r=node.getBoundingClientRect();
    let left=0,top=0,right=innerWidth,bottom=innerHeight;
    for(let ancestor=node.parentElement;ancestor&&ancestor!==document.body&&ancestor!==document.documentElement;ancestor=ancestor.parentElement){
      const s=getComputedStyle(ancestor),a=ancestor.getBoundingClientRect();
      if(/^(auto|scroll|hidden|clip)$/.test(s.overflowX)){left=Math.max(left,a.left+ancestor.clientLeft);right=Math.min(right,a.left+ancestor.clientLeft+ancestor.clientWidth)}
      if(/^(auto|scroll|hidden|clip)$/.test(s.overflowY)){top=Math.max(top,a.top+ancestor.clientTop);bottom=Math.min(bottom,a.top+ancestor.clientTop+ancestor.clientHeight)}
    }
    return {x:round(r.x),y:round(r.y),width:round(r.width),height:round(r.height),bottom:round(r.bottom),fullyVisible:r.left>=left-1&&r.right<=right+1&&r.top>=top-1&&r.bottom<=bottom+1,visibleHeight:round(Math.max(0,Math.min(r.bottom,bottom)-Math.max(r.top,top))),viewportVerticalDistanceToFit:round(Math.max(0,r.bottom-innerHeight))};
  };
  const rectFirst=selector=>rect(select(selector)[0]);
  const group=selector=>{
    const boxes=select(selector).map(rect);
    const heights=boxes.map(x=>x.height).sort((a,b)=>a-b);
    const middle=Math.floor(heights.length/2);
    return {selector,count:boxes.length,medianHeight:heights.length?round(heights.length%2?heights[middle]:(heights[middle-1]+heights[middle])/2):null,p90Height:heights.length?heights[Math.ceil(heights.length*.9)-1]:null,fullyVisible:boxes.filter(x=>x.fullyVisible).length,first:boxes[0]??null};
  };
  const panel=node=>{
    const r=rect(node),outer=node.getBoundingClientRect();
    const intervals=[...node.children].filter(visible).map(child=>{const b=child.getBoundingClientRect();return [Math.max(outer.top,b.top),Math.min(outer.bottom,b.bottom)]}).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
    let covered=0,end=outer.top;
    for(const [a,b] of intervals){if(b>end){covered+=b-Math.max(a,end);end=b}}
    const s=getComputedStyle(node);
    return {box:r,childCount:intervals.length,directChildUnoccupiedVerticalPx:round(Math.max(0,outer.height-covered)),padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],gap:s.gap};
  };
  const configs={
    recurring:{rows:{active:'[data-recurring-status=active]',paid:'.recurring-paid-history > article',summary:'.recurring-summary-card'},panels:'.recurring-summary-grid,.recurring-cycle-overview,.recurring-active-workspace,.inactive-recurring',task:'.recurring-actions .pay-action,.mobile-recurring-list .mobile-pay-action',activity:'.recurring-active-workspace'},
    lending:{rows:{people:'.lending-person-row,.receivable-person-grid > article',history:'.lending-approved-table tbody tr,.mobile-lending-history > article',metrics:'.lending-metric-grid > article'},panels:'.lending-people-panel,.lending-selected-panel,.lending-quick-panel,.lending-selected-history,.receivable-hero,.receivable-person-grid',task:'.lending-quick-action.lending,.receivable-action.lent',activity:'.lending-selected-history,.mobile-lending-history'},
    credit:{rows:{purchases:'.credit-purchases-table tbody tr',repayments:'.credit-payments-table tbody tr'},panels:'.credit-card-stage,.credit-card-stage-stats,[data-credit-purchases],[data-credit-repayments],[data-credit-statements],[data-credit-rates]',task:'.credit-card-next-payment button',activity:'[data-credit-purchases]'},
    savings:{rows:{actions:'.savings-action',goals:'.savings-goal-row',sources:'.savings-source-list > div',recent:'.saving-history > div'},panels:'.savings-action-section,.savings-month-card,.savings-hero,.savings-sources-compact,.savings-recent-compact,.savings-goals',task:'.savings-action',activity:'.savings-action-section'},
  };
  const config=configs[page];
  const sidebar=document.querySelector('.sidebar');
  const labels=[...(sidebar?.querySelectorAll('nav button span')??[])].filter(visible);
  const panels=config?select(config.panels):select('.page-stack > section,.page-stack > article,.page-stack > .panel');
  const tableWrappers=select('.semantic-table-wrap,.desktop-finance-table');
  const actions=select('button,a[href],summary').filter(node=>!node.disabled&&node.getAttribute('aria-disabled')!=='true');
  return {
    viewport:{width:innerWidth,height:innerHeight,devicePixelRatio:devicePixelRatio},theme:document.documentElement.dataset.theme,textSize:document.documentElement.dataset.textSize,
    rail:{box:rect(sidebar),visibleLabelCount:labels.length},workspace:rect(main),documentOverflowX:Math.max(0,document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth,documentHeight:Math.max(document.documentElement.scrollHeight,document.body.scrollHeight),workspaceScrollHeight:main.scrollHeight,
    heading:rectFirst('h1'),firstTask:config?rectFirst(config.task):null,activity:config?rectFirst(config.activity):null,
    layout:page==='recurring'?{table:rectFirst('.recurring-approved-table-wrap'),list:rectFirst('.mobile-recurring-list'),listPayments:select('.mobile-recurring-list .mobile-pay-action').length}:page==='savings'?{month:rectFirst('.savings-month-card'),goals:rectFirst('.savings-goals'),trend:rectFirst('.savings-trend-card')}:page==='lending'?{people:rectFirst('.lending-people-list,.receivable-person-grid')}:page==='credit'?{context:rectFirst('.credit-context'),statements:rectFirst('[data-credit-statements]'),rates:rectFirst('[data-credit-rates]'),payments:rectFirst('[data-credit-repayments]'),ordered:Boolean(main.querySelector('[data-credit-purchases]')?.compareDocumentPosition(main.querySelector('.credit-context'))&Node.DOCUMENT_POSITION_FOLLOWING)}:undefined,
    visibleActionCount:actions.map(rect).filter(x=>x.fullyVisible).length,actionCount:actions.length,
    groups:config?Object.fromEntries(Object.entries(config.rows).map(([name,selector])=>[name,group(selector)])):Object.fromEntries(select('table').map((table,index)=>['table'+index,{count:[...table.querySelectorAll('tbody tr')].filter(visible).length}])),
    panels:panels.map(panel),scrollableTables:tableWrappers.map(node=>({box:rect(node),scrollWidth:node.scrollWidth,clientWidth:node.clientWidth,horizontalOverflow:Math.max(0,node.scrollWidth-node.clientWidth)}))
  };
}

try{
  browserSession=await launchQaBrowser({binary:chrome,firstPort:9229,profileBase:'/tmp/myfinhub-ui-ux-qa-chrome'});
  const {port}=browserSession;
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');
  await c.send('Page.addScriptToEvaluateOnNewDocument',{source:`globalThis.__MYFINHUB_QA_ERRORS=[];addEventListener('error',event=>{globalThis.__MYFINHUB_QA_ERRORS.push(String(event.error?.message||event.message||'window error'))});addEventListener('unhandledrejection',event=>{globalThis.__MYFINHUB_QA_ERRORS.push(String(event.reason?.message||event.reason||'unhandled rejection'))});`});
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<100;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const waitHeading=text=>waitFor("function(text){return (document.querySelector('#main-workspace h1')?.textContent||'').includes(text)}",`heading ${text}`,[text]);
  const urlFor=params=>{const url=new URL(baseUrl);for(const [key,value] of Object.entries(params)){if(value!==undefined&&value!==null&&value!=='')url.searchParams.set(key,String(value))}return url.href};
  const navigate=async(params,heading)=>{const targetUrl=urlFor(params);let navigationError=null;for(let attempt=1;attempt<=3;attempt+=1){try{await c.send('Page.navigate',{url:targetUrl});await waitFor("function(target){return location.href===target&&document.readyState!=='loading'&&Boolean(document.querySelector('#root>*'))}",`navigation ${targetUrl} attempt ${attempt}`,[targetUrl]);navigationError=null;break}catch(error){navigationError=error;if(attempt<3)await sleep(250)}}if(navigationError)throw navigationError;if(heading)await waitHeading(heading);else await waitFor("function(){return document.readyState==='complete'&&Boolean(document.querySelector('#root>*'))}",'document ready');await sleep(80)};
  const clickText=async(selector,text)=>{const clicked=await c.call("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>(item.textContent||'').trim().includes(text));if(!node)return false;node.click();return true}",[selector,text]);assert(clicked,`missing clickable ${text}`)};
  const clickAria=async label=>{const clicked=await c.call("function(label){const node=[...document.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')===label);if(!node)return false;node.click();return true}",[label]);assert(clicked,`missing accessible button ${label}`)};
  const screenshot=async name=>{const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};
  const pressEscape=async()=>{const args={key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27};await c.send('Input.dispatchKeyEvent',{type:'keyDown',...args});await c.send('Input.dispatchKeyEvent',{type:'keyUp',...args})};
  const noOverflow=async label=>{const overflow=await c.eval('Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-window.innerWidth');assert(overflow<=1,`${label} overflow ${overflow}px`)};
  const noUnnamedControls=async label=>{const offenders=await c.eval(`(()=>[...document.querySelectorAll('button,summary,a[href]')].filter(el=>{const r=el.getBoundingClientRect();if(r.width===0||r.height===0||getComputedStyle(el).visibility==='hidden')return false;const labelled=el.getAttribute('aria-label')||el.getAttribute('title')||(el.textContent||'').trim();const by=el.getAttribute('aria-labelledby');const byText=by?by.split(/\\s+/).map(id=>document.getElementById(id)?.textContent||'').join(' ').trim():'';return !labelled&&!byText}).map(el=>el.outerHTML.slice(0,180)))()`);assert(offenders.length===0,`${label} unnamed controls: ${offenders.join(' | ')}`)};
  const noUndisclosedIconActions=async label=>{const offenders=await c.eval(`(()=>[...document.querySelectorAll('.workspace button')].filter(el=>{const r=el.getBoundingClientRect();if(r.width===0||r.height===0||getComputedStyle(el).visibility==='hidden'||el.disabled||!el.querySelector('svg'))return false;const clone=el.cloneNode(true);clone.querySelectorAll('svg,.sr-only').forEach(node=>node.remove());const visibleText=(clone.textContent||'').trim();if(visibleText)return false;const name=(el.getAttribute('aria-label')||'').trim();if(name.toLowerCase().startsWith('κλείσιμο'))return false;return !(el.getAttribute('title')||el.closest('.app-tooltip'))}).map(el=>({name:el.getAttribute('aria-label')||'',html:el.outerHTML.slice(0,180)})))()`);assert(offenders.length===0,`${label} icon-only actions without tooltip/hint: ${JSON.stringify(offenders.slice(0,8))}`)};
  const touchTargets=async label=>{const offenders=await c.eval(`(()=>[...document.querySelectorAll('.workspace button,.workspace summary,.mobile-nav button,.topbar button')].filter(el=>{const r=el.getBoundingClientRect();if(r.width===0||r.height===0||getComputedStyle(el).visibility==='hidden'||el.disabled)return false;return r.width<40||r.height<40}).map(el=>({name:el.getAttribute('aria-label')||(el.innerText||'').trim().slice(0,50),w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)})))()`);assert(offenders.length===0,`${label} touch targets below 40px: ${JSON.stringify(offenders.slice(0,8))}`)};
  const noHeaderCollision=async label=>{const metrics=await c.eval(`(()=>{const brand=document.querySelector('.mobile-brand .brand-mark');const actions=document.querySelector('.top-actions');if(!brand||!actions)return null;const b=brand.getBoundingClientRect(),a=actions.getBoundingClientRect();return {brandRight:Math.round(b.right),actionsLeft:Math.round(a.left),gap:Math.round(a.left-b.right)}})()`);assert(metrics&&metrics.gap>=2,`${label} mobile header brand/action collision: ${JSON.stringify(metrics)}`)};
  const desktopHeadingActions=async label=>{const problems=await c.eval(`(()=>{const failures=[];for(const group of document.querySelectorAll('.page-heading>.heading-actions')){if(!group.getClientRects().length)continue;const buttons=[...group.querySelectorAll(':scope>button')].filter(b=>b.getClientRects().length),g=group.getBoundingClientRect();for(const button of buttons){const r=button.getBoundingClientRect();if(r.left<g.left-1||r.right>g.right+1||r.top<g.top-1||r.bottom>g.bottom+1||button.scrollWidth>button.clientWidth+1||getComputedStyle(button).whiteSpace!=='nowrap')failures.push(button.textContent.trim()||button.getAttribute('aria-label'));for(const svg of button.querySelectorAll(':scope>svg'))if(getComputedStyle(svg).flexShrink!=='0')failures.push('shrinking icon: '+button.textContent.trim());}}return failures})()`);assert(problems.length===0,`${label} desktop heading action geometry: ${JSON.stringify(problems)}`)};
  const noRuntimeErrors=async label=>{const errors=await c.eval('globalThis.__MYFINHUB_QA_ERRORS||[]');assert(errors.length===0,`${label} runtime errors: ${errors.join(' | ')}`)};
  // A wider desktop viewport must not surrender usable workspace to shell chrome.
  const assertAdaptiveShell=async()=>{
    const observations=[],failures=[];
    const scenarios=[
      ...['recurring','savings','dashboard','transactions'].map(page=>({page,text:'normal',widths:[680,681,768,834,980,981,1024,1064,1065,1099,1100,1199,1200,1279,1280,1440]})),
      {page:'recurring',text:'large',widths:[680,681,768,1199,1200,1279,1280,1440]},
    ];
    for(const {page,text,widths} of scenarios){
      let previous=null;
      for(const width of widths){
        const label=page+' '+text+' '+width;
        try{
          await c.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});await navigate({page,text},PAGE_HEADINGS[page]);
          const metrics=await c.call(function(){
            const main=document.querySelector('#main-workspace'),rail=document.querySelector('.sidebar'),bar=document.querySelector('.topbar');
            const links=[...(rail?.querySelectorAll('nav button')??[])],rr=rail?.getBoundingClientRect();
            const clipped=links.filter(b=>{
              if(b.scrollWidth>b.clientWidth+1)return true;
              const span=b.querySelector('span');if(!span?.getClientRects().length)return false;
              const range=document.createRange();range.selectNodeContents(span);
              const br=b.getBoundingClientRect();
              return [...range.getClientRects()].some(x=>x.left<br.left-1||x.right>br.right+1||x.top<br.top-1||x.bottom>br.bottom+1);
            }).map(b=>b.getAttribute('aria-label'));
            const pseudo=getComputedStyle(bar,'::before');
            return {width:main.getBoundingClientRect().width+(innerWidth-document.documentElement.clientWidth),rail:rr?.width??0,mobileNav:Boolean(document.querySelector('.mobile-nav')?.getClientRects().length),
              unnamed:links.filter(b=>!b.getAttribute('aria-label')||b.title!==b.getAttribute('aria-label')).length,
              clipped,labels:links.filter(b=>b.querySelector('span')?.getClientRects().length).length,
              barGap:parseFloat(getComputedStyle(bar).top),backing:parseFloat(pseudo.height),pointer:pseudo.pointerEvents,
              overflow:Math.max(0,Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth)};
          }.toString());
          observations.push({page,text,width,metrics});
          assert(metrics.unnamed===0&&metrics.clipped.length===0&&metrics.overflow<=1,'adaptive shell named/contained '+label+': '+JSON.stringify(metrics));
          assert(metrics.labels===(width>=1200?12:0),'rail label visibility matches compact/full mode '+label);
          assert(Math.abs(metrics.barGap-metrics.backing)<=1&&metrics.pointer==='none','sticky backdrop covers actual shell gap '+label);
          assert(!previous||previous.rail===0||metrics.width>=previous.width-2,'workspace width must not decrease as viewport grows '+label+': '+JSON.stringify({previous,metrics}));
          assert(width===680?metrics.rail===0&&metrics.mobileNav:metrics.rail>=88&&!metrics.mobileNav,'desktop-mode reflow navigation boundary '+label+': '+JSON.stringify(metrics));
          if(width===981)assert(metrics.width>=850,'981px desktop recovers the lost workspace');
          if(width>=1280)assert(Math.abs(metrics.rail-260)<=1,'full-width desktop rail retained');
          previous=metrics;
        }catch(error){failures.push({page,text,width,error:String(error.message||error)});console.error(label,error.message||error);await screenshot('adaptive-shell-failure-'+page+'-'+text+'-'+width);}
      }
    }
    writeFileSync(evidenceDir+'/adaptive-shell-regression.json',JSON.stringify({observations,failures},null,2)+'\n');
    return failures;
  };
  const assertPriorityDensity=(scenario,metrics)=>{
    const {page,width,state,text}=scenario;
    if(page==='recurring'&&width<=768&&width>=680&&['normal','recurring-cycles'].includes(state)){
      const l=metrics.layout,active=metrics.groups.active;
      assert(l.list&&!l.table&&l.listPayments===active.count&&active.count===(state==='recurring-cycles'?5:2)&&metrics.firstTask&&metrics.scrollableTables.every(t=>t.horizontalOverflow<=1),'recurring content-width list preserves payment access '+width+': '+JSON.stringify(l));
      if(state==='recurring-cycles')assert(metrics.groups.paid.count===2,'narrow actual paid/partial history retained');
    }
    if(page==='recurring'&&text==='normal'){
      const active=metrics.groups.active;
      if(state==='normal'&&[981,1024].includes(width)){
        assert(active.count===2&&active.medianHeight<=150&&active.p90Height<=180&&active.fullyVisible>=1&&metrics.scrollableTables.every(t=>t.horizontalOverflow<=1),'recurring measured density '+width+': '+JSON.stringify(active));
      }
      if(state==='recurring-rich'&&width===1024)assert(active.count===9&&active.medianHeight<=170&&active.p90Height<=200&&active.fullyVisible>=1,'recurring rich measured density '+JSON.stringify(active));
      if(state==='normal'&&width===834)assert(active.count===2&&active.medianHeight<=160&&metrics.scrollableTables.every(t=>t.horizontalOverflow<=373),'recurring tablet measured density '+JSON.stringify(active));
      if(state==='normal'&&width>=1440)assert(metrics.groups.summary.medianHeight<=100&&metrics.activity?.y<=465,'recurring compact summary and task reachability '+width);
      if(state==='recurring-cycles'&&width>=981)assert(metrics.groups.paid.count===2,'actual paid and partial history retained '+width);
      if(state==='normal'&&width===1440)assert(active.medianHeight<=102.3&&active.p90Height<=121.9&&active.fullyVisible===2,'recurring desktop density non-regression '+JSON.stringify(active));
      if(state==='normal'&&[2560,3840].includes(width))assert(active.medianHeight<=76.8&&active.p90Height<=85.6&&active.fullyVisible===2,'recurring wide density non-regression '+JSON.stringify(active));
    }
    if(page==='savings'&&text==='normal'&&['normal','savings-goal-receipts'].includes(state)){
      const actions=metrics.groups.actions;
      const limit=width===981?140:width===1024?130:width===1440||width===2560||width===3840?110:null;
      if(limit!==null)assert(actions.count===3&&actions.fullyVisible===3&&actions.medianHeight<=limit,'savings measured density '+width+': '+JSON.stringify(actions));
      if([981,1024,1440,2560,3840].includes(width))assert(metrics.layout.month&&metrics.layout.goals&&!metrics.layout.trend&&metrics.groups.goals.count===(state==='savings-goal-receipts'?2:1)&&metrics.groups.goals.medianHeight<=100&&metrics.groups.sources.count===3&&metrics.groups.recent.count===1,'savings compact masked workspace and retained goal/source/recent roles '+width+': '+JSON.stringify(metrics.layout));
      if([981,1024].includes(width))assert(metrics.layout.goals.y<=850&&metrics.groups.goals.fullyVisible>=1,'savings masked goals reachability '+width+': '+JSON.stringify(metrics.layout.goals));
    }
    if(page==='credit'&&text==='normal'&&['normal','credit-limit-long'].includes(state)){
      const l=metrics.layout;assert(l.ordered&&l.payments?.y>=metrics.activity?.bottom-2&&l.statements?.y>=l.payments.bottom-2&&l.rates?.y>=l.statements.bottom-2&&l.context?.y<=l.statements.y+1,'credit activity and context DOM/visual order '+width);
      if([981,1024,1099].includes(width))assert(metrics.firstTask?.fullyVisible&&metrics.activity?.y<=950&&metrics.activity.y>metrics.firstTask.y,'credit measured activity-first density '+width+': '+JSON.stringify({task:metrics.firstTask,activity:metrics.activity}));
      if([1440,2560,3840].includes(width))assert(metrics.firstTask?.fullyVisible&&metrics.activity?.y<=693&&metrics.groups.purchases.fullyVisible>=2,'credit desktop density non-regression '+width);
    }
    if(page==='lending'&&text==='normal'&&['normal','lending-rich'].includes(state)){
      if(width===1099)assert(metrics.groups.metrics.count===3&&metrics.layout.people?.height<=233&&metrics.firstTask,'lending available-width master/detail retains three metrics and contextual actions');
      const history=metrics.groups.history;
      if(state==='normal'&&[834,981,1024].includes(width))assert(history.count===1&&history.medianHeight<=135&&history.fullyVisible===1,'lending intermediate history density '+width+': '+JSON.stringify(history));
      if(state==='lending-rich'&&width===1024)assert(history.count===8&&history.medianHeight<=170&&history.p90Height<=180&&metrics.activity?.y<=850&&metrics.layout.people?.height<=251&&metrics.groups.people.count===6,'lending rich history density and contained people list '+JSON.stringify({history,activity:metrics.activity,people:metrics.layout.people}));
      if(state==='lending-rich'&&width===1440)assert(metrics.activity?.y<=660&&metrics.layout.people?.height<=233&&metrics.groups.people.count===6,'lending rich desktop task reachability '+JSON.stringify(metrics.layout));
      if(state==='normal'&&[1440,2560,3840].includes(width))assert(metrics.groups.metrics.medianHeight<=82&&metrics.activity?.y<=630&&history.fullyVisible===1&&metrics.firstTask?.fullyVisible,'lending desktop measured density '+width+': '+JSON.stringify({summary:metrics.groups.metrics,activity:metrics.activity}));
    }
    if(['recurring','savings','credit','lending'].includes(page))assert(metrics.documentOverflowX<=1,'priority density document overflow '+page+' '+width);
  };
  const auditPage=async({page,width,height,state,text='normal',shot=false})=>{await viewport(width,height);await navigate({page,state,text},PAGE_HEADINGS[page]);const label=`${page} ${state||'normal'} ${text} ${width}`;await noOverflow(label);await noUnnamedControls(label);if(width>680)await noUndisclosedIconActions(label);if(width>=1100)await desktopHeadingActions(label);if(width<=680){await touchTargets(label);await noHeaderCollision(label)}await noRuntimeErrors(label);if(shot)await screenshot(`${width<=680?'mobile':'desktop'}-${page}-${state||'normal'}-${text}-${width}`)};

  const assertRecurringMaskedCurrency=async label=>{
    await waitFor("function(){return document.querySelector('.recurring-approved-page .privacy-toggle')?.getAttribute('aria-pressed')==='false'&&[...document.querySelectorAll('.recurring-workspace-table .recurring-pending')].some(node=>node.getClientRects().length&&node.textContent.includes('••••••'))}",'masked recurring cycle rows');
    const proof=await c.call(function(){
      const nodes=[...document.querySelectorAll('.recurring-workspace-table td small')].filter(node=>node.getClientRects().length);
      let count=0,pending=0;const failures=[];
      for(const node of nodes){
        const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
        while(walker.nextNode()){
          const text=walker.currentNode,textValue=text.data;
          for(let offset=textValue.indexOf('••••••');offset!==-1;offset=textValue.indexOf('••••••',offset+6)){
            const token=textValue.slice(offset,offset+8);
            if(!token.endsWith('€'))continue;
            count++;if(node.classList.contains('recurring-pending'))pending++;
            const range=document.createRange();range.setStart(text,offset);range.setEnd(text,offset+8);
            const rects=[...range.getClientRects()],cell=node.closest('td').getBoundingClientRect();
            const oneLine=rects.length>0&&rects.every(r=>Math.abs(r.top-rects[0].top)<=1);
            const contained=rects.every(r=>r.left>=cell.left-1&&r.right<=cell.right+1);
            if(token!=='••••••\u00a0€'||!oneLine||!contained)failures.push({token,oneLine,contained,text:textValue});
          }
        }
      }
      return {count,pending,failures};
    }.toString());
    assert(proof.count>0&&proof.pending>0&&proof.failures.length===0,'masked recurring currency stays together within the cell '+label+': '+JSON.stringify(proof));
  };


  if(process.argv.includes('--desktop-density-baseline-only')){
    // Diagnostic only: capture the pre-fix state, including existing overflow,
    // without weakening or replacing any ordinary/Ready QA assertions.
    const priorities=['recurring','lending','credit','savings'];
    const scenarios=[];
    for(const [width,height] of [[1440,1000],[2560,1080],[3840,2160]])for(const page of PAGE_IDS)scenarios.push({page,width,height,state:'normal',text:'normal'});
    for(const width of [834,980,981,1024,1099,1100,1280])for(const page of priorities)scenarios.push({page,width,height:1000,state:'normal',text:'normal'});
    for(const [page,state] of [['recurring','recurring-rich'],['lending','lending-rich'],['credit','credit-limit-long'],['savings','savings-goal-receipts']]){
      for(const width of [1024,1440])scenarios.push({page,width,height:1000,state,text:'normal'});
      scenarios.push({page,width:1440,height:1000,state:'extreme',text:'large'},{page,width:1440,height:1000,state:'minimal',text:'normal'});
    }
    for(const width of [680,681,768])scenarios.push({page:'recurring',width,height:1000,state:'normal',text:'normal'});
    for(const width of [720,981,1440])scenarios.push({page:'recurring',width,height:1000,state:'recurring-cycles',text:'normal'});
    for(const page of priorities)scenarios.push({page,width:720,height:540,state:'normal',text:'large',dpr:2});
    const results=[],failures=[];
    const save=()=>writeFileSync(evidenceDir+'/desktop-density-baseline.json',JSON.stringify({schemaVersion:1,scenarios:results,failures},null,2)+'\n');
    for(const scenario of scenarios){
      const {page,width,height,state,text,dpr}=scenario;
      const name=['density',page,width+'x'+height,state,text,...(dpr?['dpr'+dpr]:[])].join('-');
      try{
        if(dpr)await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:false});else await viewport(width,height);
        await navigate({page,state:state==='normal'?undefined:state,text},PAGE_HEADINGS[page]);
        let settled;
        for(let attempt=0;attempt<120;attempt++){
          settled=await c.call(inspectSettledPresentation.toString(),[null,false]);
          if(settled.ready)break;
          await sleep(50);
        }
        assert(settled?.ready,'settled density evidence '+name);
        await noRuntimeErrors(name);
        const metrics=await c.call(inspectDensityGeometry.toString(),[page]);
        assert(metrics.heading&&metrics.workspace,'visible density workspace '+name);
        if(dpr)assert(metrics.viewport.width===width&&metrics.viewport.devicePixelRatio===dpr,'desktop-mode CSS-equivalent 200% reflow '+name);
        await screenshot(name);
        results.push({scenario,metrics,screenshot:name+'.png'});
        assertPriorityDensity(scenario,metrics);
      }catch(error){failures.push({scenario,error:String(error.message||error)});console.error(name,error.message||error)}
      save();
    }
    const shellFailures=await assertAdaptiveShell();
    c.close();
    assert(failures.length===0&&shellFailures.length===0,'density baseline capture failures: '+failures.length+'; adaptive shell failures: '+shellFailures.length);
    console.log('Desktop density diagnostic captured '+results.length+' ordinary viewport cases.');
  }else if(process.argv.includes('--desktop-targets-only')){
  // Owner-selected design evidence: reuse the existing route/interaction
  // assertions, combining density and data stress instead of a Cartesian matrix.
  console.log('UI/UX QA: owner-selected desktop data and interaction states');
  const targetSettledShot=async name=>{
    let settled;
    for(let attempt=0;attempt<120;attempt++){
      settled=await c.call(inspectSettledPresentation.toString(),[null,false]);
      if(settled.ready)break;
      await sleep(50);
    }
    assert(settled?.ready,'settled target evidence '+name+': '+JSON.stringify(settled));
    await screenshot(name);
  };
  const targetDialogBounds=async(selector,label)=>{
    const bounds=await c.call("function(selector){const node=document.querySelector(selector);if(!node)return null;const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,viewportWidth:innerWidth,viewportHeight:innerHeight}}",[selector]);
    assert(bounds&&bounds.width>0&&bounds.height>0&&bounds.left>=-1&&bounds.right<=bounds.viewportWidth+1&&bounds.top>=-1&&bounds.bottom<=bounds.viewportHeight+1,'desktop target dialog stays inside viewport '+label+': '+JSON.stringify(bounds));
    await noUnnamedControls(label);
  };
  for(const [width,height] of [[2560,1080],[3840,2160]]){
    const target=`desktop-target-${width}x${height}`;
    for(const [state,text] of [['minimal','compact'],['extreme','large']]){
      for(const page of PAGE_IDS){
        await auditPage({page,width,height,state,text});
        await targetSettledShot(`${target}-${page}-${state}-${text}`);
        if(page==='recurring'&&state==='extreme'&&text==='large')await assertRecurringMaskedCurrency(target);
      }
    }
    await viewport(width,height);
    for(const save of ['loading','saving','error','conflict']){
      await navigate({page:'dashboard',save},PAGE_HEADINGS.dashboard);
      await noOverflow(`${target} ${save}`);await noRuntimeErrors(`${target} ${save}`);
      await targetSettledShot(`${target}-save-${save}`);
    }
    for(const screen of ['login','login-error','auth-unavailable','mfa','mfa-error','mfa-enroll','mfa-enroll-error','desktop-lock','404']){
      await navigate({screen},null);
      if(screen==='desktop-lock')await waitFor("function(){return Boolean(document.querySelector('.desktop-app-lock-screen[data-phase=locked] input'))}",'target PIN lock ready');
      await noOverflow(`${target} ${screen}`);await noUnnamedControls(`${target} ${screen}`);await noRuntimeErrors(`${target} ${screen}`);
      await targetSettledShot(`${target}-${screen}`);
    }
    await navigate({page:'dashboard'},PAGE_HEADINGS.dashboard);
    await clickAria('Γρήγορη κίνηση');
    await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'target Quick Entry dialog');
    await targetSettledShot(`${target}-quick-entry`);await targetDialogBounds('.quick-modal',`${target} Quick Entry`);
    assert(await c.call("function(){const input=document.querySelector('.quick-modal .owned-date-shell .owned-input');if(!input)return false;input.click();return true}"),'target date input opens');
    await waitFor("function(){return Boolean(document.querySelector('.owned-date-popover'))}",'target date popover');
    await targetSettledShot(`${target}-date-popover`);await targetDialogBounds('.owned-date-popover',`${target} date popover`);
    for(const [page,label,selector] of [
      ['savings','Μεταφορά στην άκρη','.contextual-quick-modal'],
      ['cards','Προσθήκη τράπεζας','.picker[role=dialog]'],
      ['credit','Νέα αγορά','.credit-dialog'],
      ['loans','Νέο','.loan-editor-dialog'],
      ['lending','Νέο άτομο','.lending-dialog'],
      ['recurring','Νέο πάγιο','.editor-dialog'],
      ['planning','Νέα προγραμματισμένη','.planning-editor'],
    ]){
      await navigate({page},PAGE_HEADINGS[page]);await clickText('button',label);
      await waitFor("function(selector){return Boolean(document.querySelector(selector))}",`target ${page} dialog`,[selector]);
      await targetSettledShot(`${target}-dialog-${page}`);
      await targetDialogBounds(selector,`${target} ${page}`);
      await pressEscape();
      await waitFor("function(selector){return !document.querySelector(selector)}",`target ${page} dialog Escape close`,[selector]);
    }
  }

    c.close();console.log('Owner-selected desktop interaction QA passed.');
  }else{
  console.log('UI/UX QA: masked recurring currency at owner-selected targets');
  for(const [width,height] of [[2560,1080],[3840,2160]]){
    await auditPage({page:'recurring',width,height,state:'extreme',text:'large'});
    await c.call("async function(){await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return true}");
    await screenshot(`desktop-target-${width}x${height}-recurring-extreme-large-masked-currency`);
    await assertRecurringMaskedCurrency(width+'x'+height);
  }
  const shellFailures=await assertAdaptiveShell();
  assert(shellFailures.length===0,'adaptive shell regressions: '+JSON.stringify(shellFailures));
  // Targeted geometry gates supplement the existing interaction/domain matrix.
  for(const [page,width,state] of [['recurring',981,'normal'],['recurring',1024,'recurring-rich'],['recurring',1440,'normal'],['savings',981,'normal'],['savings',1024,'savings-goal-receipts'],['savings',1440,'normal'],['credit',981,'normal'],['credit',1024,'credit-limit-long'],['credit',1440,'normal'],['lending',981,'normal'],['lending',1024,'lending-rich'],['lending',1440,'normal'],['lending',1440,'lending-rich'],['lending',1099,'normal'],['recurring',720,'recurring-cycles'],['recurring',981,'recurring-cycles']]){
    await viewport(width,1000);await navigate({page,state:state==='normal'?undefined:state,text:'normal'},PAGE_HEADINGS[page]);
    let settled;
    for(let attempt=0;attempt<120;attempt++){settled=await c.call(inspectSettledPresentation.toString(),[null,false]);if(settled.ready)break;await sleep(50);}
    assert(settled?.ready,'settled priority density '+page+' '+width);
    await screenshot('priority-density-'+page+'-'+width+'-'+state);
    assertPriorityDensity({page,width,state,text:'normal'},await c.call(inspectDensityGeometry.toString(),[page]));
  }
  console.log('UI/UX QA: full desktop route matrix');
  for(const page of PAGE_IDS)await auditPage({page,width:1440,height:1000,text:'normal',shot:true});
  console.log('UI/UX QA: full mobile route matrix');
  for(const page of PAGE_IDS)await auditPage({page,width:375,height:812,text:'normal',shot:true});
  console.log('UI/UX QA: minimal states desktop + mobile');
  for(const page of PAGE_IDS){await auditPage({page,width:1440,height:1000,state:'minimal',shot:true});await auditPage({page,width:375,height:812,state:'minimal',shot:true})}
  console.log('UI/UX QA: empty states desktop + mobile');
  for(const page of PAGE_IDS){await auditPage({page,width:1440,height:1000,state:'empty',shot:true});await auditPage({page,width:375,height:812,state:'empty',shot:true})}
  console.log('UI/UX QA: extreme data desktop + narrow mobile');
  for(const page of PAGE_IDS){await auditPage({page,width:1440,height:1000,state:'extreme',shot:true});await auditPage({page,width:320,height:700,state:'extreme',shot:true})}
  console.log('UI/UX QA: Compact and Large typography across desktop + mobile');
  for(const text of ['compact','large'])for(const page of PAGE_IDS){await auditPage({page,width:1440,height:1000,text});await auditPage({page,width:375,height:812,text})}

  console.log('UI/UX QA: authentication screens');
  await viewport(375,812);for(const screen of ['login','mfa','mfa-enroll']){await navigate({screen},null);await noOverflow(`${screen} 375`);await noUnnamedControls(`${screen} 375`);await touchTargets(`${screen} 375`);await noRuntimeErrors(`${screen} 375`);await screenshot(`mobile-${screen}`)}
  await navigate({screen:'login',error:'1'},null);assert(await c.eval("Boolean(document.querySelector('[role=alert]'))"),'login error is announced');await screenshot('mobile-login-invalid');
  await navigate({screen:'mfa',error:'1'},null);assert(await c.eval("Boolean(document.querySelector('[role=alert]'))"),'MFA error is announced');await screenshot('mobile-mfa-invalid');
  await c.send('Network.setBlockedURLs',{urls:['*/api/auth/session*']});
  await c.send('Page.navigate',{url:new URL('/',baseUrl).href});
  // A failed session probe must NOT mount financial content just to show the
  // old auth error page. The app-lock bootstrap owns this fail-closed error.
  await waitFor("function(){const screen=document.querySelector('.desktop-app-lock-screen[data-phase=error] .desktop-app-lock-card[role=alert]');return Boolean(screen&&screen.textContent.includes('Δεν ήταν δυνατός ο έλεγχος της συνεδρίας')&&screen.querySelector('button')&&document.querySelector('.desktop-app-lock-preview')&&!document.querySelector('.desktop-app-lock-underlay')&&!document.querySelector('[data-desktop-lock-probe=protected]'))}",'actual app auth unavailable state');
  await noOverflow('auth unavailable 375');await screenshot('mobile-auth-unavailable');
  await c.send('Network.setBlockedURLs',{urls:[]});

  console.log('UI/UX QA: PIN verification invalidated by a newer lock');
  await navigate({screen:'desktop-lock'},null);
  await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await waitFor("function(){return Boolean(document.querySelector('.desktop-app-lock-screen[data-phase=locked] input'))}",'initial locked PIN probe');
  assert(await c.eval("getComputedStyle(document.querySelector('.desktop-app-lock-icon')).animationName==='none'"),'idle PIN icon does not move continuously');
  const enterPin=()=>c.call("function(){const input=document.querySelector('input[aria-label=\"4ψήφιο PIN εφαρμογής\"]');if(!input||input.disabled)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'2468');input.dispatchEvent(new Event('input',{bubbles:true}));return true}");
  await c.eval('globalThis.__qaPinRace.hold()');
  assert(await enterPin(),'PIN input accepts synthetic correct PIN');
  await waitFor("function(){return globalThis.__qaPinRace.held()}",'held verification response');
  await c.eval("window.dispatchEvent(new Event('myfinhub:app-lock-now'));globalThis.__qaPinRace.release()");
  await waitFor("function(){return globalThis.__qaPinRace.lockCalls()===1&&document.querySelector('.desktop-app-lock-screen[data-phase=locked] input')?.disabled===false}",'stale successful verification revoked before retry');
  assert(await c.eval("!document.querySelector('[data-desktop-lock-probe=protected]')"),'stale PIN receipt cannot mount protected workspace');
  await screenshot('mobile-pin-stale-verification-locked');
  assert(await enterPin(),'fresh PIN can be verified after stale receipt cleanup');
  await waitFor("function(){return Boolean(document.querySelector('[data-desktop-lock-probe=protected]'))}",'fresh PIN unlocks protected probe');
  assert(await c.call("function(){const button=document.querySelector('[data-desktop-lock-probe=protected] .privacy-toggle');if(button?.getAttribute('aria-pressed')!=='false')return false;button.click();return true}"),'unlocked workspace starts masked and can be deliberately revealed');
  await waitFor("function(){return document.querySelector('[data-lock-privacy]')?.textContent==='100,00 €'}",'synthetic protected amount revealed');
  await c.eval("window.dispatchEvent(new Event('myfinhub:app-lock-now'))");
  await waitFor("function(){return Boolean(document.querySelector('.desktop-app-lock-screen[data-phase=locked] input'))&&!document.querySelector('[data-desktop-lock-probe=protected]')}",'explicit lock removes protected probe');
  assert(await enterPin(),'fresh PIN after explicit lock');
  await waitFor("function(){return document.querySelector('[data-desktop-lock-probe=protected] .privacy-toggle')?.getAttribute('aria-pressed')==='false'&&document.querySelector('[data-lock-privacy]')?.textContent==='•••••• €'}",'lock remount resets revealed visibility');
  await screenshot('mobile-pin-privacy-reset');
  await c.eval("window.dispatchEvent(new Event('myfinhub:app-lock-now'))");
  await waitFor("function(){return Boolean(document.querySelector('.desktop-app-lock-screen[data-phase=locked] input'))&&!document.querySelector('[data-desktop-lock-probe=protected]')}",'lock probe ready for interrupted-success regression');
  await c.eval(`(()=>{globalThis.__qaSawPinSuccess=false;const observer=new MutationObserver(()=>{if(document.querySelector('.desktop-app-lock-card.is-success')){observer.disconnect();globalThis.__qaSawPinSuccess=true;window.dispatchEvent(new Event('myfinhub:app-lock-now'))}});observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']})})()`);
  assert(await enterPin(),'PIN ready for delayed success test');
  await waitFor("function(){return globalThis.__qaSawPinSuccess===true}",'success animation interrupted by lock');
  await sleep(350);
  assert(await c.eval("!document.querySelector('[data-desktop-lock-probe=protected]')&&Boolean(document.querySelector('.desktop-app-lock-screen[data-phase=locked]'))"),'success animation cannot override a newer lock');
  await screenshot('mobile-pin-stale-animation-locked');

  console.log('UI/UX QA: persistence and error states');
  await viewport(1440,1000);await navigate({page:'dashboard',save:'error'},PAGE_HEADINGS.dashboard);assert(await c.eval("document.querySelector('.persistence-notice.error')?.textContent.includes('Η αποθήκευση δεν ολοκληρώθηκε')"),'friendly persistence error copy');await screenshot('desktop-persistence-error');
  await navigate({page:'dashboard',save:'conflict'},PAGE_HEADINGS.dashboard);assert(await c.eval("document.querySelector('.persistence-notice.conflict')?.textContent.includes('Υπάρχουν νεότερα δεδομένα')"),'friendly conflict copy');await screenshot('desktop-persistence-conflict');
  console.log('UI/UX QA: recoverable post-commit card secret cleanup');
  await navigate({page:'dashboard',save:'cleanup-pending'},PAGE_HEADINGS.dashboard);
  assert(await c.eval("Boolean(document.querySelector('.card-cleanup-notice[role=alert] button'))"),'vault cleanup failure exposes alert with recovery action');
  await screenshot('desktop-card-vault-cleanup-retry');
  await clickText('.card-cleanup-notice button','Επανάληψη καθαρισμού');
  assert(await c.eval("!document.querySelector('.card-cleanup-notice')"),'successful synthetic vault cleanup clears pending alert');
  await viewport(375,812);
  await navigate({page:'dashboard',save:'cleanup-pending'},PAGE_HEADINGS.dashboard);
  assert(await c.eval("Boolean(document.querySelector('.card-cleanup-notice button'))"),'mobile vault cleanup retry stays reachable');
  await screenshot('mobile-card-vault-cleanup-retry');
  await viewport(1440,1000);
  await navigate({page:'dashboard',save:'loading'},PAGE_HEADINGS.dashboard);assert(await c.eval("Boolean(document.querySelector('.persistence-toast.loading'))"),'loading persistence state');await screenshot('desktop-persistence-loading');
  await navigate({page:'dashboard',save:'saving'},PAGE_HEADINGS.dashboard);await waitFor("function(){return document.querySelector('[data-save-progress=saving]')!==null}",'receipt-backed top progress pending');assert(await c.eval("(()=>{const bar=document.querySelector('[data-save-progress=saving]');if(!bar)return false;const rect=bar.getBoundingClientRect();const progress=bar.querySelector('[role=progressbar]');return rect.top===0&&rect.height>=3&&rect.height<=6&&progress?.getAttribute('aria-valuenow')===null&&!document.querySelector('.persistence-toast.saving')})()"),'saving state is a noncompleted top-edge bar without duplicate toast');await screenshot('desktop-persistence-saving');
  await navigate({page:'dashboard'},PAGE_HEADINGS.dashboard);await clickText('[data-qa-crash]','QA render failure');await waitFor("function(){return Boolean(document.querySelector('.workspace-error'))}",'page error boundary');assert(await c.eval("!document.querySelector('.workspace-error')?.textContent.includes('synthetic-render-failure')"),'error boundary hides raw exception');await screenshot('desktop-page-error-recovery');

  console.log('UI/UX QA: tooltip semantics, hover, touch behavior');
  await navigate({page:'dashboard'},PAGE_HEADINGS.dashboard);const tooltipSemantics=await c.eval("(()=>{const button=document.querySelector('.top-actions button[aria-label=\"Ανανέωση δεδομένων\"]');if(!button)return null;button.focus();const id=button.getAttribute('aria-describedby');const bubble=id?document.getElementById(id):null;const r=button.getBoundingClientRect();return {focused:document.activeElement===button,described:Boolean(bubble&&bubble.getAttribute('role')==='tooltip'&&bubble.textContent.trim()),x:r.left+r.width/2,y:r.top+r.height/2}})()");assert(tooltipSemantics?.focused&&Number.isFinite(tooltipSemantics.x)&&Number.isFinite(tooltipSemantics.y),'keyboard tooltip semantics and focus');await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:tooltipSemantics.x,y:tooltipSemantics.y});await waitFor("function(){const bubble=document.querySelector('.top-actions .app-tooltip-bubble[data-positioned]');return Boolean(bubble&&getComputedStyle(bubble).visibility==='visible'&&Number(getComputedStyle(bubble).opacity)>.9)}",'measured tooltip placement');const tooltipVisual=await c.eval("(()=>{const button=document.querySelector('.top-actions button[aria-label=\"Ανανέωση δεδομένων\"]');const bubble=button?.closest('.app-tooltip')?.querySelector('.app-tooltip-bubble');if(!bubble)return false;const s=getComputedStyle(bubble),r=bubble.getBoundingClientRect();return s.visibility==='visible'&&Number(s.opacity)>.9&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()");assert(tooltipVisual,'hover tooltip is visible and viewport-contained');await screenshot('desktop-refresh-hover-tooltip');
  // Genuine pointer travel through the measured gap into hoverable content,
  // without relying on keyboard focus to hold the bubble open.
  await c.eval("document.activeElement?.blur()");
  const tooltipTravel=await c.eval(`(()=>{const a=document.querySelector('.top-actions button[aria-label="Ανανέωση δεδομένων"]'),b=a?.closest('.app-tooltip')?.querySelector('.app-tooltip-bubble');if(!a||!b)return null;const r=a.getBoundingClientRect(),t=b.getBoundingClientRect(),s=b.dataset.placedSide;const x=(Math.max(r.left,t.left)+Math.min(r.right,t.right))/2,y=(Math.max(r.top,t.top)+Math.min(r.bottom,t.bottom))/2;return {side:s,bridge:s==='bottom'?{x,y:(r.bottom+t.top)/2}:s==='top'?{x,y:(r.top+t.bottom)/2}:s==='right'?{x:(r.right+t.left)/2,y}:{x:(r.left+t.right)/2,y},bubble:{x:(t.left+t.right)/2,y:(t.top+t.bottom)/2}}})()`);
  assert(tooltipTravel?.side,'refresh tooltip exposes actual placement side');
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',...tooltipTravel.bridge});
  await waitFor("function(){const b=document.querySelector('.top-actions button[aria-label=\"Ανανέωση δεδομένων\"]')?.closest('.app-tooltip');return Boolean(b?.matches(':hover')&&!b.matches(':focus-within')&&b.querySelector('[data-positioned]'))}",'hover tooltip remains open through anchor gap');
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',...tooltipTravel.bubble});
  await waitFor("function(){const b=document.querySelector('.top-actions button[aria-label=\"Ανανέωση δεδομένων\"]')?.closest('.app-tooltip');return Boolean(b?.querySelector('.app-tooltip-bubble:hover[data-positioned]')&&!b.matches(':focus-within'))}",'hover tooltip text remains reachable without focus');
  await screenshot('desktop-refresh-tooltip-hoverable');
  // Window capture dismisses the tooltip synchronously. Hiding the hovered
  // descendant can then trigger pointer exit and observer cleanup before
  // CDP returns, legitimately removing the transient dismissal marker.
  // Observe real Escape in a later listener on the SAME window capture
  // target, before pointer-exit cleanup. stopPropagation intentionally
  // prevents reaching document capture; verify that separately.
  assert(await c.call(`function(){
    const anchor=document.querySelector('.top-actions button[aria-label="Ανανέωση δεδομένων"]')?.closest('.app-tooltip');
    const bubble=anchor?.querySelector('.app-tooltip-bubble');
    if(!anchor||!bubble||!bubble.matches(':hover[data-positioned]')||anchor.matches(':focus-within')||anchor.hasAttribute('data-tooltip-dismissed')||getComputedStyle(bubble).visibility!=='visible')return false;
    delete globalThis.__qaTooltipEscapeWitness;
    const documentWitness=event=>{if(event.key==='Escape')globalThis.__qaTooltipReachedDocument=true};
    delete globalThis.__qaTooltipReachedDocument;
    document.addEventListener('keydown',documentWitness,true);
    window.addEventListener('keydown',event=>{
      globalThis.__qaTooltipEscapeWitness={trusted:event.isTrusted,key:event.key,prevented:event.defaultPrevented,dismissed:anchor.hasAttribute('data-tooltip-dismissed'),positioned:bubble.hasAttribute('data-positioned'),display:getComputedStyle(bubble).display,focused:anchor.matches(':focus-within')};
      setTimeout(()=>document.removeEventListener('keydown',documentWitness,true),0);
    },{capture:true,once:true});
    return true;
  }`),'hover-only tooltip visible before real Escape');
  await pressEscape();
  const escapeWitness=await c.eval('globalThis.__qaTooltipEscapeWitness');
  assert(escapeWitness?.trusted&&escapeWitness.key==='Escape'&&escapeWitness.prevented&&escapeWitness.dismissed&&!escapeWitness.positioned&&escapeWitness.display==='none'&&!escapeWitness.focused,'hover tooltip Escape dismisses synchronously before observer cleanup');
  assert(!await c.eval('Boolean(globalThis.__qaTooltipReachedDocument)'),'visible hover tooltip Escape does not reach document capture');
  await waitFor("function(){const b=document.querySelector('.top-actions button[aria-label=\\\"Ανανέωση δεδομένων\\\"]')?.closest('.app-tooltip'),t=b?.querySelector('.app-tooltip-bubble');return Boolean(b&&t&&!t.hasAttribute('data-positioned')&&getComputedStyle(t).display==='none'&&(b.hasAttribute('data-tooltip-dismissed')||!b.matches(':hover,:focus-within')))}",'hover tooltip Escape dismisses and stays hidden after cleanup');
  await c.eval('delete globalThis.__qaTooltipEscapeWitness;delete globalThis.__qaTooltipReachedDocument');
  // Hiding the hovered descendant can queue mouseleave after the Escape
  // event. Moving directly back to its ancestor is not a proven new entry.
  // Establish a real pointer exit and observer cleanup before re-entering.
  const neutral=await c.eval(`(()=>{for(const el of document.querySelectorAll('#main-workspace h1,#main-workspace h2,.workspace')){const r=el.getBoundingClientRect(),x=Math.round((r.left+r.right)/2),y=Math.round((r.top+r.bottom)/2),hit=document.elementFromPoint(x,y);if(hit&&!hit.closest('.app-tooltip')&&x>0&&y>0&&x<innerWidth&&y<innerHeight)return {x,y}}return null})()`);
  assert(neutral,'tooltip has a neutral pointer destination outside its anchor');
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',...neutral});
  const tooltipState="function(){const a=document.querySelector('.top-actions button[aria-label=\"Ανανέωση δεδομένων\"]'),b=a?.closest('.app-tooltip'),t=b?.querySelector('.app-tooltip-bubble');return {hover:Boolean(b?.matches(':hover')),focus:Boolean(b?.matches(':focus-within')),dismissed:Boolean(b?.matches('[data-tooltip-dismissed]')),positioned:Boolean(t?.matches('[data-positioned]')),display:t?getComputedStyle(t).display:null,opacity:t?getComputedStyle(t).opacity:null}}";
  await waitFor('function(){const s=('+tooltipState+')();return !s.hover&&!s.focus&&!s.dismissed&&!s.positioned&&s.display==="none"}','tooltip genuine pointer exit and cleanup');
  const reentry=await c.eval(`(()=>{const a=document.querySelector('.top-actions button[aria-label="Ανανέωση δεδομένων"]'),r=a?.getBoundingClientRect();if(!r)return null;const x=r.left+r.width/2,y=r.top+r.height/2;return document.elementFromPoint(x,y)?.closest('button')===a?{x,y}:null})()`);
  assert(reentry,'refresh trigger is still hit-test reachable');
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',...reentry});
  try{
    await waitFor('function(){const s=('+tooltipState+')();return s.hover&&!s.focus&&!s.dismissed&&s.positioned&&s.display!=="none"&&Number(s.opacity)>.9}','tooltip reopens on new pointer entry');
  }catch(error){
    console.error('Tooltip pointer reentry failure',JSON.stringify(await c.call(tooltipState)));
    await screenshot('desktop-refresh-tooltip-reentry-failure');throw error;
  }
  await screenshot('desktop-refresh-tooltip-reentered');
  await c.send('Input.dispatchMouseEvent',{type:'mousePressed',x:tooltipSemantics.x,y:tooltipSemantics.y,button:'left',clickCount:1});await sleep(60);assert(await c.eval("document.querySelector('.top-actions button[aria-label=\"Ανανέωση δεδομένων\"]')?.matches(':active')"),'refresh action exposes real pressed state');await screenshot('desktop-refresh-pressed');await c.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:tooltipSemantics.x,y:tooltipSemantics.y,button:'left',clickCount:1});await viewport(375,812);await navigate({page:'dashboard'},PAGE_HEADINGS.dashboard);assert(await c.eval("getComputedStyle(document.querySelector('.app-tooltip-bubble')).display==='none'"),'touch layout suppresses sticky tooltip bubbles while retaining accessible names');

  // Real touch input can synthesize mouse/focus events. Do not let a
  // pointer-focused control retain a visual tooltip after touch activation.
  await c.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await navigate({page:'dashboard'},PAGE_HEADINGS.dashboard);
  const touchTarget=await c.eval(`(()=>{for(const b of document.querySelectorAll('.period-control .app-tooltip button:not(:disabled),.top-actions .app-tooltip button:not(:disabled)')){const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;if(r.width&&r.height&&document.elementFromPoint(x,y)?.closest('button')===b)return {x,y}}return null})()`);
  assert(touchTarget,'real touch target is visible and hit-testable');
  await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touchTarget]});
  await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await sleep(220);
  assert(await c.eval("!Array.from(document.querySelectorAll('.app-tooltip-bubble[data-positioned]')).some(el=>getComputedStyle(el).visibility==='visible'&&getComputedStyle(el).display!=='none')"),'touch activation does not leave a sticky tooltip');
  await screenshot('mobile-tooltip-touch-activation');
  await c.send('Emulation.setTouchEmulationEnabled',{enabled:false});

  // Disabled auth submit retains a readable neutral surface in each actual
  // resolved owner theme, rather than only changing the URL query string.
  const priorTheme=await c.eval("localStorage.getItem('myfinhub.theme')");
  for(const theme of ['light','dark']){
    await c.call("function(theme){localStorage.setItem('myfinhub.theme',theme)}",[theme]);
    await navigate({screen:'login'},null);
    const state=await c.eval(`(()=>{const b=document.querySelector('.login-submit');if(!b)return null;const probe=document.createElement('span');probe.style.color='var(--text-secondary)';probe.style.background='var(--surface-inset)';b.append(probe);const s=getComputedStyle(b),p=getComputedStyle(probe),label=getComputedStyle(b.querySelector('.login-submit-label'));const result={theme:document.documentElement.dataset.theme,disabled:b.disabled,opacity:Number(s.opacity),neutral:s.backgroundColor===p.backgroundColor&&s.backgroundImage==='none',text:s.color===p.color&&label.color===p.color,cursor:s.cursor};probe.remove();return result})()`);
    assert(state?.theme===theme&&state.disabled&&state.opacity===1&&state.neutral&&state.text&&state.cursor==='not-allowed','shared disabled auth action remains readable '+theme+': '+JSON.stringify(state));
    await screenshot('login-disabled-shared-'+theme);
  }
  await c.call("function(value){if(value===null)localStorage.removeItem('myfinhub.theme');else localStorage.setItem('myfinhub.theme',value)}",[priorTheme]);

  console.log('UI/UX QA: sorting semantics and stable direction controls');
  await viewport(1440,1000);await navigate({page:'transactions'},PAGE_HEADINGS.transactions);const transactionDates=()=>c.eval("(()=>{const parse=value=>{const [day,month,year]=String(value||'').trim().split('/').map(Number);return year*10000+month*100+day};return [...document.querySelectorAll('.transaction-semantic-table tbody tr td:first-child')].map(node=>parse(node.textContent))})()");await clickText('.sort-direction-control button','ASC');await sleep(80);const ascTransactionTitles=await c.eval("[...document.querySelectorAll('.transaction-semantic-table tbody tr .transaction-title-line b')].map(node=>(node.textContent||'').trim())");const ascTransactionDates=await transactionDates();assert(ascTransactionTitles.length>=2&&ascTransactionTitles[0]==='Supermarket'&&ascTransactionDates.every((value,index)=>index===0||value>=ascTransactionDates[index-1]),'ASC transaction ordering');assert((await c.eval("document.querySelector('.transaction-semantic-table thead th')?.getAttribute('aria-sort')"))==='ascending','ASC transaction aria-sort');await clickText('.sort-direction-control button','DESC');await sleep(80);const descTransactionDates=await transactionDates();assert(descTransactionDates.length>=2&&descTransactionDates.every((value,index)=>index===0||value<=descTransactionDates[index-1]),'DESC transaction ordering');assert((await c.eval("document.querySelector('.transaction-semantic-table thead th')?.getAttribute('aria-sort')"))==='descending','DESC transaction aria-sort');
  await navigate({page:'loans'},PAGE_HEADINGS.loans);await clickText('.sort-direction-control button','ASC');await sleep(80);assert((await c.eval("document.querySelector('.loan-list-row h3')?.textContent"))==='Laptop','ASC loan ordering');await clickText('.sort-direction-control button','DESC');await sleep(80);assert((await c.eval("document.querySelector('.loan-list-row h3')?.textContent"))==='QA Long Loan','DESC loan ordering');
  await navigate({page:'credit'},PAGE_HEADINGS.credit);const purchaseControls=await c.eval("document.querySelectorAll('.sort-direction-control').length");assert(purchaseControls>=2,'credit purchase and repayment sort controls');await c.call("function(){document.querySelectorAll('.sort-direction-control')[0]?.querySelectorAll('button')[0]?.click();return true}");await sleep(80);assert((await c.eval("document.querySelector('.credit-purchases-table tbody tr td:nth-child(2) b')?.textContent"))==='Ακουστικά','ASC credit purchase ordering');await c.call("function(){document.querySelectorAll('.sort-direction-control')[0]?.querySelectorAll('button')[1]?.click();return true}");await sleep(80);assert((await c.eval("document.querySelector('.credit-purchases-table tbody tr td:nth-child(2) b')?.textContent"))==='Βιβλία','DESC credit purchase ordering');

  console.log('UI/UX QA: all text sizes change real computed typography');
  await navigate({page:'settings',text:'normal'},PAGE_HEADINGS.settings);const normalHeading=await c.eval("parseFloat(getComputedStyle(document.querySelector('.page-heading h1')).fontSize)");await clickText('.text-size-picker button','Συμπαγές');await waitFor("function(){return document.documentElement.dataset.textSize==='compact'}",'compact text-size state');const compactHeading=await c.eval("parseFloat(getComputedStyle(document.querySelector('.page-heading h1')).fontSize)");assert(compactHeading<normalHeading,'compact text setting decreases heading size');await clickText('.text-size-picker button','Μεγάλο');await waitFor("function(){return document.documentElement.dataset.textSize==='large'}",'large text-size state');const largeHeading=await c.eval("parseFloat(getComputedStyle(document.querySelector('.page-heading h1')).fontSize)");assert(largeHeading>normalHeading,'large text setting increases heading size');await clickText('.sidebar nav button','Αναφορές');await waitHeading(PAGE_HEADINGS.reports);assert(await c.eval("document.documentElement.dataset.textSize==='large'"),'text size persists across route navigation');

  console.log('UI/UX QA: modal/overlay interaction contract');
  await navigate({page:'dashboard'},PAGE_HEADINGS.dashboard);await clickAria('Γρήγορη κίνηση');await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'Quick Add modal');assert(await c.eval("document.body.style.position==='fixed'"),'modal locks background scroll');await screenshot('desktop-quick-add-focused');assert(await c.call("function(){const input=document.querySelector('.quick-modal .owned-date-shell .owned-input');if(!input)return false;input.click();return true}"),'date input opens');await waitFor("function(){return Boolean(document.querySelector('.owned-date-popover'))}",'date popover');await screenshot('desktop-date-popover-open');await pressEscape();await waitFor("function(){return !document.querySelector('.owned-date-popover')}",'date popover closes with Escape');assert(await c.eval("Boolean(document.querySelector('.quick-modal'))"),'first Escape leaves parent modal open');await pressEscape();await waitFor("function(){return !document.querySelector('.quick-modal')}",'parent modal closes with second Escape');assert(await c.eval("document.body.style.position!=='fixed'"),'closing modal restores background scroll');await clickAria('Γρήγορη κίνηση');await waitFor("function(){return Boolean(document.querySelector('.modal-backdrop'))}",'Quick Add backdrop');await c.eval("document.querySelector('.modal-backdrop').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))");await waitFor("function(){return !document.querySelector('.quick-modal')}",'backdrop closes Quick Add');
  for(const [page,buttonText,dialogSelector] of [['savings','Μεταφορά στην άκρη','.contextual-quick-modal'],['cards','Προσθήκη τράπεζας','.picker[role=dialog]'],['credit','Νέα αγορά','.credit-dialog'],['loans','Νέο','.loan-editor-dialog'],['lending','Νέο άτομο','.lending-dialog'],['recurring','Νέο πάγιο','.editor-dialog']]){await navigate({page},PAGE_HEADINGS[page]);await clickText('button',buttonText);await waitFor(`function(){return Boolean(document.querySelector('${dialogSelector}'))}`,`${page} dialog`);await screenshot(`desktop-dialog-${page}-opening`);await sleep(240);assert(await c.eval("document.body.style.position==='fixed'"),`${page} dialog scroll lock`);await noUnnamedControls(`${page} dialog`);if((await c.eval('innerWidth'))>680)await noUndisclosedIconActions(`${page} dialog`);assert(await c.call("function(selector){const dialog=document.querySelector(selector);if(!dialog)return false;const style=getComputedStyle(dialog),r=dialog.getBoundingClientRect();return Number(style.opacity)>=.99&&r.width>0&&r.height>0}",[dialogSelector]),`${page} dialog settles fully visible`);await screenshot(`desktop-dialog-${page}-settled`);await pressEscape();await waitFor(`function(){return !document.querySelector('${dialogSelector}')}`,`${page} dialog Escape close`)}

  console.log('UI/UX QA: validation and user-facing feedback');
  await navigate({page:'savings'},PAGE_HEADINGS.savings);
  await clickText('button','Μεταφορά στην άκρη');
  await waitFor("function(){return Boolean(document.querySelector('.contextual-quick-modal .editor-actions'))}",'contextual savings form ready');
  await clickText('.contextual-quick-modal .editor-actions button','Καταχώριση');
  // The contextual savings editor uses the shared positive-money contract.
  // Its old "μεγαλύτερο από μηδέν" copy was superseded by explicit
  // two-decimal guidance. Verify the actual accessible failure and invalid
  // amount field, not a retired literal or an unpainted React state.
  await waitFor("function(){const dialog=document.querySelector('.contextual-quick-modal'),notice=dialog?.querySelector('.form-error[role=alert]'),amount=dialog?.querySelector('input[aria-invalid=true]');return Boolean(notice&&amount&&(notice.textContent||'').includes('Συμπλήρωσε θετικό ποσό')&&(notice.textContent||'').includes('δύο δεκαδικά ψηφία')&&dialog?.getClientRects().length)}",'saving validation addresses the user and flags the amount');
  await screenshot('desktop-validation-savings');
  await navigate({page:'lending'},PAGE_HEADINGS.lending);await clickText('button','Νέο άτομο');await clickText('.editor-actions button','Καταχώριση');assert(await c.eval("document.querySelector('.form-error')?.textContent.includes('Γράψε το όνομα')"),'lending validation is actionable');await screenshot('desktop-validation-lending');
  await navigate({page:'cards'},PAGE_HEADINGS.cards);await clickText('button','Προσθήκη τράπεζας');await clickText('.modal-actions button','Προσθήκη τράπεζας');await waitFor("function(){const dialog=document.querySelector('[aria-labelledby=new-bank-title]'),notice=dialog?.querySelector('#new-bank-error[role=alert]'),field=dialog?.querySelector('input[aria-label=\\\"Όνομα τράπεζας\\\"]');return Boolean(notice?.textContent.includes('1 έως 36 χαρακτήρες')&&field?.getAttribute('aria-invalid')==='true'&&field?.getAttribute('aria-describedby')==='new-bank-error')}",'bank validation is actionable');await screenshot('desktop-validation-bank');

  console.log('UI/UX QA: analytics deterministic insight states');
  await navigate({page:'reports'},PAGE_HEADINGS.reports);await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');assert(await c.eval("document.querySelectorAll('.report-insight').length>=3"),'reports show deterministic insight callouts');assert(await c.eval("Boolean(document.querySelector('.credit-report-drilldown'))"),'reports expose credit drill-down');assert(await c.eval("Boolean(document.querySelector('.category-momentum-list'))"),'reports expose category momentum');await navigate({page:'reports',state:'empty'},PAGE_HEADINGS.reports);await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');assert(await c.eval("document.body.textContent.includes('Δεν υπάρχει ακόμη αρκετό ιστορικό εξόδων')"),'reports show insufficient-history state');

  console.log('UI/UX QA: semantic explanatory note contrast in real Attention surfaces');
  for(const [width,height] of [[1440,1000],[900,1000],[899,1000],[768,1024],[320,740]]){
    await viewport(width,height);
    await navigate({page:'attention'},PAGE_HEADINGS.attention);
    for(const theme of ['light','dark']){
      const applied=await c.call("async function(theme){const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference(theme);await document.fonts.ready;return document.documentElement.dataset.theme}",[theme]);
      assert(applied===theme,'Attention explanation theme applied');
      // Attention intentionally has two compositions at the 900px breakpoint.
      // Test the actual visible explanatory copy, never the hidden sibling.
      const desktop=width>=900;
      const noteSelector=desktop?'.attention-approved-tip':'section.forecast-assumption-note';
      const selector=desktop?'.attention-approved-tip b,.attention-approved-tip small':'section.forecast-assumption-note,section.forecast-assumption-note b';
      assert(await c.call("function(desktop){const visible=node=>Boolean(node?.getClientRects().length&&getComputedStyle(node).visibility!=='hidden');return visible(document.querySelector('.attention-approved-desktop'))===desktop&&visible(document.querySelector('.attention-canonical-mobile'))===!desktop}",[desktop]),'Attention explanation follows the actual responsive composition '+width);
      assert(await c.call("function(selector){const note=document.querySelector(selector);if(!note||!note.getClientRects().length)return false;note.scrollIntoView({block:'center',behavior:'instant'});return true}",[noteSelector]),'real Attention explanation is reachable '+width+'/'+theme);
      const unobscured=async()=>{
        return c.call("function(selector){const note=document.querySelector(selector),r=note?.getBoundingClientRect();if(!r||r.width<=0||r.height<=0)return {ready:false,reason:'hidden'};const walker=document.createTreeWalker(note,NodeFilter.SHOW_TEXT);const ranges=[];while(walker.nextNode()){const node=walker.currentNode;if(!node.textContent.trim())continue;const range=document.createRange();range.selectNodeContents(node);for(const box of range.getClientRects())if(box.width>0&&box.height>0)ranges.push(box)}const blocked=ranges.filter(box=>box.left<0||box.right>innerWidth+1||box.top<0||box.bottom>innerHeight+1||[.1,.5,.9].some(x=>{const hit=document.elementFromPoint(box.left+box.width*x,box.top+box.height/2);return !hit||!note.contains(hit)}));return {ready:r.top>=0&&r.bottom<=innerHeight+1&&ranges.length>0&&blocked.length===0,rect:[r.left,r.top,r.right,r.bottom],viewport:[innerWidth,innerHeight],ranges:ranges.length,blocked:blocked.length}}",[noteSelector]);
      };
      let visibleProof=null;
      for(let attempt=0;attempt<80;attempt++){
        visibleProof=await unobscured();
        if(visibleProof.ready)break;
        await sleep(50);
      }
      assert(visibleProof?.ready,'Attention explanation is unobscured '+width+'/'+theme+': '+JSON.stringify(visibleProof));
      const proof=await c.call(inspectIconPresentation.toString(),[selector,'text']);
      assert(proof.theme===theme&&proof.count===2&&proof.failures.length===0,'actual Attention explanatory text contrast >=4.5:1 '+width+'/'+theme+': '+JSON.stringify(proof));
      if(width===768&&theme==='dark'){
        const old=await c.call("function(){const note=document.querySelector('section.forecast-assumption-note');const value=note.style.getPropertyValue('color'),priority=note.style.getPropertyPriority('color');note.style.setProperty('color','#52627d','important');return {value,priority}}");
        try{
          const rejected=await c.call(inspectIconPresentation.toString(),['section.forecast-assumption-note','text']);
          assert(rejected.count===1&&rejected.failures.some(item=>item.reason==='contrast'&&item.ratio<4.5),'original hardcoded dark note color rejected by actual contrast guard');
        }finally{
          await c.call("function(old){const note=document.querySelector('section.forecast-assumption-note');if(old.value)note.style.setProperty('color',old.value,old.priority);else note.style.removeProperty('color')}",[old]);
        }
        const restored=await c.call(inspectIconPresentation.toString(),[selector,'text']);
        assert(restored.count===2&&restored.failures.length===0,'semantic note contrast restored after negative control');
      }
      let settled=null;
      for(let attempt=0;attempt<80;attempt++){
        settled=await c.call(inspectSettledPresentation.toString(),[theme]);
        if(settled.ready)break;
        await sleep(50);
      }
      assert(settled?.ready,'settled Attention note capture');
      await screenshot('attention-explanation-'+width+'-'+theme);
    }
  }

  c.close();console.log(`UI/UX browser QA passed. Evidence: ${evidenceDir}`);
  }
}finally{await browserSession?.stop()}