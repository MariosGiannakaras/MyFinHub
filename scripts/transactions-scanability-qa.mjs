import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { transactionPaintState, settleTransactionCapture, releaseTransactionCapture } from './transaction-paint-probe.mjs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-transactions-scanability-qa';
mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for Transactions scanability QA.');
const port=9248;
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--user-data-dir=/tmp/myfinhub-transactions-scanability-qa-chrome','--no-sandbox','--disable-gpu','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<100;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
function expandedSplitPainted(){
  const row=document.querySelector('.transactions-approved-table [data-transaction-kind=split]');
  const toggle=row?.querySelector('.transaction-split-toggle');
  const details=document.getElementById(toggle?.getAttribute('aria-controls')||'');
  if(!row||!details)return false;
  const expansion=details.closest('tr'),parts=[...details.querySelectorAll('.transaction-split-part')];
  if(!expansion||parts.length!==5)return false;
  const nodes=[row,expansion,...parts];
  return nodes.every(node=>{
    const rect=node.getBoundingClientRect();
    if(rect.width<=0||rect.height<=0||rect.left<0||rect.right>innerWidth+1||rect.top<0||rect.bottom>innerHeight+1)return false;
    let opacity=1;
    for(let n=node;n;n=n.parentElement){
      const style=getComputedStyle(n);
      if(style.visibility==='hidden'||style.display==='none')return false;
      opacity*=Number(style.opacity);
    }
    return opacity>=.98&&!node.getAnimations({subtree:true}).some(anim=>anim.playState==='running'&&Number.isFinite(anim.effect?.getComputedTiming()?.endTime))&&node.contains(document.elementFromPoint((rect.left+rect.right)/2,(rect.top+rect.bottom)/2));
  });
}
const assert=(value,message)=>{if(!value)throw new Error(`Transactions scanability QA assertion failed: ${message}`)};
let c=null;
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${baseUrl}?page=transactions`)}`,{method:'PUT'}).then(response=>response.json());
  c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<100;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  let transactionNavigation=0;const navigate=async(url,width=1280,height=900)=>{await viewport(width,height);const target=new URL(url);target.searchParams.set('qaNavigation',String(++transactionNavigation));await c.send('Page.navigate',{url:target.href});await waitFor("function(url){return location.href===url&&document.readyState==='complete'}",'fresh transaction document',[target.href]);await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')&&Boolean(document.querySelector('.transactions-workspace'))}",'Transactions workspace');await waitFor("function(){const button=document.querySelector('#main-workspace .privacy-toggle');const amounts=[...document.querySelectorAll('.transactions-summary-card:not(.count) strong')];const count=document.querySelector('.transactions-summary-card.count strong');return button?.getAttribute('aria-pressed')==='false'&&amounts.length===3&&amounts.every(node=>node.textContent?.includes('••••••'))&&!!count&&/^\\d+$/.test(count.textContent.trim())}",'masked transaction summary after reload');assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');button?.click();return Boolean(button)}"),'explicit transaction reveal');await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='true'&&[...document.querySelectorAll('.transactions-summary-card:not(.count) strong')].every(node=>!node.textContent?.includes('••••••'))}",'revealed transaction summary')};
  const navigatePage=async(page,heading,width=1280,height=900)=>{await viewport(width,height);const url=new URL(baseUrl);url.searchParams.set('page',page);url.searchParams.set('state','large');await c.send('Page.navigate',{url:url.href});await waitFor("function(text){return (document.querySelector('#main-workspace h1')?.textContent||'').includes(text)}",`${page} large workspace`,[heading]);await sleep(120)};
  const clickText=async(selector,text)=>{const ok=await c.call("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>(item.textContent||'').includes(text)&&item.getClientRects().length>0);if(!node)return false;node.click();return true}",[selector,text]);assert(ok,`could not click ${text}`);await sleep(100)};
  const clickAria=async label=>{const ok=await c.call("function(label){const node=[...document.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')===label&&item.getClientRects().length>0);if(!node)return false;node.click();return true}",[label]);assert(ok,`could not click ${label}`);await sleep(100)};
  const setInput=async(selector,value)=>{const ok=await c.call("function(selector,value){const input=[...document.querySelectorAll(selector)].find(item=>item.getClientRects().length>0);if(!(input instanceof HTMLInputElement))return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[selector,value]);assert(ok,`could not set ${selector}`);await sleep(100)};
  const setAriaInput=(label,value)=>setInput(`input[aria-label=\"${label}\"]`,value);
  const chooseOwned=async(label,option)=>{assert(await c.call("function(label){const input=[...document.querySelectorAll(`input[role=\"combobox\"][aria-label=\"${label}\"]`)].find(item=>item.getClientRects().length>0);if(!input)return false;input.click();return true}",[label]),`could not open ${label}`);await waitFor("function(label){return Boolean([...document.querySelectorAll(`.owned-select-popover[aria-label=\"${label}\"]`)].find(item=>item.getClientRects().length>0))}",`${label} options`,[label]);assert(await c.call("function(label,option){const dialog=[...document.querySelectorAll(`.owned-select-popover[aria-label=\"${label}\"]`)].find(item=>item.getClientRects().length>0);const button=[...(dialog?.querySelectorAll('[role=option]')||[])].find(item=>(item.textContent||'').trim().includes(option));if(!button)return false;button.click();return true}",[label,option]),`could not choose ${option}`);await sleep(120)};
  const scrollTo=async selector=>{assert(await c.call("function(selector){const node=document.querySelector(selector);if(!node)return false;node.scrollIntoView({block:'center',inline:'nearest'});return true}",[selector]),`could not scroll to ${selector}`);await sleep(160)};
  const shot=async name=>{const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(image.data,'base64'))};
  const shotFullPage=async name=>{
    const before=await c.call(transactionPaintState.toString());
    assert(before.ready,'Transactions screenshot requires all claimed rows painted');
    await c.call(settleTransactionCapture.toString());
    try{
      const after=await c.call(transactionPaintState.toString());
      assert(after.ready&&after.expected===before.expected&&after.total===before.total,
        'settled screenshot motion override preserves exact ledger count and layout');
      const metrics=await c.send('Page.getLayoutMetrics');const size=metrics.cssContentSize||metrics.contentSize;
      const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:Math.ceil(size.width),height:Math.min(16000,Math.ceil(size.height)),scale:1}});
      writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'));
    }finally{
      await c.call(releaseTransactionCapture.toString());
    }
  };
  const shotElement=async(name,selector)=>{await scrollTo(selector);const rect=await c.call("function(selector){const node=document.querySelector(selector);if(!node)return null;const r=node.getBoundingClientRect();return {x:Math.max(0,r.left+scrollX-12),y:Math.max(0,r.top+scrollY-12),width:Math.min(document.documentElement.scrollWidth,Math.max(1,r.width+24)),height:Math.max(1,r.height+24)}}",[selector]);assert(rect,`missing screenshot target ${selector}`);const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{...rect,scale:1}});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(image.data,'base64'))};

  console.log('Transactions QA: desktop baseline hierarchy');
  await navigate(`${baseUrl}?page=transactions`,1280,900);
  // Use real routed navigation, not a QA-only state override, to exercise
  // the single in-session eye control across the newly migrated pages.
  const route=async(label,page)=>{assert(await c.call("function(label){const button=[...document.querySelectorAll('.sidebar nav button')].find(node=>node.querySelector('span')?.textContent?.trim()===label);button?.click();return Boolean(button)}",[label]),'navigate '+label);await waitFor("function(page){return document.querySelector('.app-shell')?.getAttribute('data-page')===page&&Boolean(document.querySelector('#main-workspace .privacy-toggle'))}",'route '+page,[page])};
  await route('Αποταμίευση','savings');
  await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='true'&&!!document.querySelector('.savings-trend-chart')}",'Savings inherits revealed session');
  assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');button?.click();return Boolean(button)}"),'mask shared session from Savings');
  await route('Δόσεις & Δάνεια','loans');
  await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='false'&&[...document.querySelectorAll('.loan-money .animated-amount')].every(node=>node.classList.contains('masked'))}",'Loans inherits masked session');
  await route('Συναλλαγές','transactions');
  await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='false'&&[...document.querySelectorAll('.transactions-summary-card:not(.count) strong')].every(node=>node.textContent?.includes('••••••'))}",'Transactions inherits masked session');
  assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');button?.click();return Boolean(button)}"),'restore explicit reveal for existing ledger assertions');
  await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='true'&&[...document.querySelectorAll('.transactions-summary-card:not(.count) strong')].every(node=>!node.textContent?.includes('••••••'))}",'revealed ledger after route roundtrip');
  // Intercept only the explicit synthetic fixture download, preserving the
  // production Blob creation path. Never write private finance data to QA.
  assert(await c.call("function(){const button=document.querySelector('[data-transaction-export]');return !!button&&!button.disabled}"),'revealed transaction export enabled');
  await c.call("function(){window.__txExportCapture=[];const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;const blobs=new Map();URL.createObjectURL=function(blob){const url=create.call(URL,blob);blobs.set(url,blob);return url};HTMLAnchorElement.prototype.click=function(){if(this.download.startsWith('myfinhub-transactions-')){const blob=blobs.get(this.href);if(blob)blob.arrayBuffer().then(buffer=>window.__txExportCapture.push({name:this.download,type:blob.type,bytes:[...new Uint8Array(buffer).slice(0,4)],length:buffer.byteLength}));return}return click.call(this)};window.__restoreTxExport=()=>{URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click;delete window.__txExportCapture;delete window.__restoreTxExport};return true}");
  try{
    for(const [index,label,extension,mime] of [[0,'Excel (.xlsx)','xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],[1,'TXT (.txt)','txt','text/plain'],[2,'CSV (.csv)','csv','text/csv']]){
      assert(await c.call("function(){const button=document.querySelector('[data-transaction-export]');if(!button||button.disabled||document.querySelector('#transaction-export-formats'))return false;button.click();return true}"),'open compact transaction export choices '+extension);
      await waitFor("function(){return document.querySelector('[data-transaction-export]')?.getAttribute('aria-expanded')==='true'&&document.querySelectorAll('#transaction-export-formats button').length===3}",'on-demand export formats');
      assert(await c.call("function(extension,label){const button=document.querySelector('#transaction-export-formats [data-export-format='+extension+']');if(!button||button.textContent.trim()!==label)return false;button.click();return true}",[extension,label]),'explicit transaction export '+extension);
      await waitFor("function(){return !document.querySelector('#transaction-export-formats')&&document.activeElement===document.querySelector('[data-transaction-export]')}",'format choice closes disclosure and returns focus');
      await waitFor("function(index){return window.__txExportCapture.length===index+1}",'transaction export '+extension,[index]);
      const captured=await c.call("function(index){return window.__txExportCapture[index]}",[index]);
      assert(captured.name.endsWith('.'+extension)&&captured.type.startsWith(mime)&&captured.length>4,'correct transaction download type and filename '+extension);
      assert(extension==='xlsx'?captured.bytes.join(',')==='80,75,3,4':captured.bytes.slice(0,3).join(',')==='239,187,191','real ZIP workbook or UTF-8 BOM '+extension);
    }
    await c.call("function(){document.querySelector('#main-workspace .privacy-toggle').click();return true}");
    await waitFor("function(){return document.querySelector('[data-transaction-export]')?.disabled&&!document.querySelector('#transaction-export-formats')}",'masked transaction export disabled');
    await c.call("function(){document.querySelector('[data-transaction-export]').click();return true}");
    assert(await c.call("function(){return window.__txExportCapture.length===3}"),'masked click creates no transaction file');
    await shot('transactions-export-masked-desktop');
    await c.call("function(){document.querySelector('#main-workspace .privacy-toggle').click();return true}");
    await waitFor("function(){return !document.querySelector('[data-transaction-export]')?.disabled}",'revealed transaction export reenabled');
    await c.call("function(){const button=document.querySelector('[data-transaction-export]');button.focus();button.click();return true}");
    await waitFor("function(){return document.querySelectorAll('#transaction-export-formats button').length===3}",'visible export format choices');
    await shot('transactions-export-excel-desktop');
    await c.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await waitFor("function(){return !document.querySelector('#transaction-export-formats')}",'Escape closes export disclosure');
  }finally{await c.call("function(){window.__restoreTxExport?.();return true}")}

  const baseline=await c.call("function(){const workspace=document.querySelector('.transactions-workspace');const rows=[...document.querySelectorAll('.transaction-semantic-table tbody .transaction-row')];const headers=[...document.querySelectorAll('.transaction-semantic-table thead th')];const controls=[...document.querySelectorAll('.desktop-finance-table.transaction-filter-controls input[role=combobox]')].filter(item=>item.getClientRects().length>0);const legacy=rows.find(row=>row.getAttribute('data-transaction-source')==='legacy');const event=rows.find(row=>row.getAttribute('data-transaction-source')==='event'&&!['card_purchase','card_payment'].includes(row.getAttribute('data-transaction-kind')));return {rows:rows.length,headers:headers.map(node=>(node.textContent||'').trim()),headerComboboxes:document.querySelectorAll('.transaction-semantic-table thead [role=combobox]').length,controls:controls.length,hasInternalProvenance:(workspace?.textContent||'').includes('MyFinHub'),hasInternalKind:(workspace?.textContent||'').includes('saving_cash_offset'),legacyActions:legacy?.querySelectorAll('.row-actions button').length||0,eventActions:event?.querySelectorAll('.row-actions button').length||0,hasDescriptions:rows.every(row=>Boolean(row.querySelector('.transaction-description-cell b'))),hasAmounts:rows.every(row=>Boolean(row.querySelector('td.amount'))),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(baseline.rows>=5,'baseline transaction rows render');assert(baseline.controls===2,'desktop type/account filters share one compact surface');assert(baseline.headerComboboxes===0,'desktop table headers contain no filter widgets');assert(baseline.headers.length===6&&baseline.headers.includes('Περιγραφή')&&baseline.headers.includes('Λογαριασμός')&&baseline.headers.includes('Ποσό'),'desktop semantic headers remain concise');assert(!baseline.hasInternalProvenance&&!baseline.hasInternalKind,'internal provenance and raw event-kind labels are absent');assert(baseline.legacyActions===2&&baseline.eventActions===2,'legacy and new rows expose consistent edit/delete actions');assert(baseline.hasDescriptions&&baseline.hasAmounts,'primary description and amount hierarchy is present');assert(!baseline.overflow,'desktop baseline has no page overflow');
  const dateControlState=()=>c.call("function(){const range=document.querySelector('.transactions-approved-filters .transactions-approved-date');const shells=[...document.querySelectorAll('.transactions-approved-filters .transactions-approved-date .owned-date-shell')];const separator=[...document.querySelectorAll('.transactions-approved-filters .transactions-approved-date>span')].find(node=>!node.classList.contains('owned-date-shell'));const rect=node=>node?.getBoundingClientRect()||null;const first=rect(shells[0]),second=rect(shells[1]),middle=rect(separator);return {rangeWidth:range?.getBoundingClientRect().width||0,shellWidths:shells.map(node=>node.getBoundingClientRect().width),ordered:Boolean(first&&middle&&second&&first.right<=middle.left+1&&middle.right<=second.left+1),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  let dateControls=await dateControlState();assert(dateControls.rangeWidth>=229.5&&dateControls.shellWidths.length===2&&dateControls.shellWidths.every(width=>width>=104)&&dateControls.ordered&&!dateControls.overflow,'desktop date range keeps both full date controls separated and readable');
  await viewport(1112,834);await sleep(180);dateControls=await dateControlState();assert(dateControls.rangeWidth>=229.5&&dateControls.shellWidths.every(width=>width>=104)&&dateControls.ordered&&!dateControls.overflow,'tablet-width desktop filters reflow without crowding the date range');
  await viewport(834,1112);await sleep(180);const tabletTable=await c.call("function(){const ledger=document.querySelector('.transactions-ledger-panel'),detail=document.querySelector('.transactions-detail-panel'),table=document.querySelector('.transactions-approved-table'),wrap=document.querySelector('.transactions-approved-table-wrap');const headers=[...document.querySelectorAll('.transactions-approved-table thead th')].filter(node=>node.getClientRects().length>0);const lr=ledger?.getBoundingClientRect(),dr=detail?.getBoundingClientRect(),tr=table?.getBoundingClientRect(),wr=wrap?.getBoundingClientRect();return {stacked:Boolean(lr&&dr&&dr.top>=lr.bottom-1),tableContained:Boolean(tr&&wr&&tr.left>=wr.left-1&&tr.right<=wr.right+1),headerFits:headers.every(node=>node.scrollWidth<=node.clientWidth+1),headers:headers.map(node=>({text:node.textContent,client:node.clientWidth,scroll:node.scrollWidth,rect:node.getBoundingClientRect().toJSON()})),ledger:lr?.toJSON(),detail:dr?.toJSON(),table:tr?.toJSON(),wrap:wr?.toJSON(),wrapScroll:wrap.scrollWidth,viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");writeFileSync(`${evidenceDir}/tablet-geometry.json`,JSON.stringify(tabletTable,null,2));await shot('transactions-tablet-desktop');assert(tabletTable.stacked&&tabletTable.headerFits&&!tabletTable.overflow,'tablet transaction table stacks details, scrolls inside its own region when needed, and keeps headers readable: '+JSON.stringify(tabletTable));
  // Positioned visually-hidden labels must remain inside the scrollport
  // containing block; exercise the old boundary as a diagnostic negative.
  const containment=await c.call("function(){const wrap=document.querySelector('.transactions-approved-table-wrap');const original=wrap.style.position;const before=document.documentElement.scrollWidth;const labels=[...wrap.querySelectorAll('.sr-only')].filter(n=>n.getClientRects().length).map(n=>({position:getComputedStyle(n).position,contained:wrap.contains(n.offsetParent),right:n.getBoundingClientRect().right}));let uncontained;try{wrap.style.position='static';uncontained=document.documentElement.scrollWidth}finally{wrap.style.position=original}return {before,uncontained,restored:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth,labels,position:getComputedStyle(wrap).position}}");
  writeFileSync(`${evidenceDir}/tablet-scroll-containment.json`,JSON.stringify(containment,null,2));
  assert(containment.position==='relative'&&containment.before<=containment.viewport+2&&containment.restored===containment.before&&containment.labels.some(label=>label.position==='absolute'&&label.contained),'tablet scrollport contains positioned accessible labels: '+JSON.stringify(containment));
  // A fitting outer table is insufficient if ordinary Greek words split
  // into orphan letters. Inspect actual text ranges, scroll ownership and
  // keyboard access to the existing rightmost row actions.
  for(const [width,height,theme] of [[768,1024,'light'],[768,1024,'dark'],[834,1112,'light']]){
    await viewport(width,height);
    await c.call("async function(theme){const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference(theme);await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)}",[theme]);
    const summary=await c.call(`function(){const cards=[...document.querySelectorAll('.transactions-approved-summary .transactions-summary-card')];const failures=[];const values=cards.map(card=>{const amount=card.querySelector('.transactions-summary-copy strong');const bounds=card.getBoundingClientRect();const range=document.createRange();range.selectNodeContents(amount);for(const r of range.getClientRects())if(r.left<bounds.left-1||r.right>bounds.right+1||r.top<bounds.top-1||r.bottom>bounds.bottom+1)failures.push(amount.textContent);return amount.textContent});return {count:cards.length,columns:new Set(cards.map(card=>Math.round(card.getBoundingClientRect().left))).size,values,failures}}`);
    assert(summary.count===4&&summary.columns===2&&summary.values.every(value=>value&&!value.includes('••••••'))&&summary.failures.length===0,'tablet revealed summary amounts stay within their own cards '+width+'/'+theme+': '+JSON.stringify(summary));
    const readable=await c.call(`function(){
      const wrap=document.querySelector('.transactions-approved-table-wrap'),hint=document.querySelector('.transactions-ledger-scroll-hint');
      const labels=[...wrap.querySelectorAll('tbody .transactions-category-cell>span:not(.finance-icon)')];
      const failures=[];let words=0;
      for(const label of labels){
        const node=label.firstChild;
        if(!node||node.nodeType!==Node.TEXT_NODE)continue;
        for(const match of node.textContent.matchAll(/\\p{L}{4,20}/gu)){
          if((node.textContent[match.index-1]||'').match(/\\p{L}/u)||(node.textContent[match.index+match[0].length]||'').match(/\\p{L}/u))continue;
          words++;
          const range=document.createRange();range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);
          const lines=new Set([...range.getClientRects()].filter(rect=>rect.width>0).map(rect=>Math.round(rect.top)));
          if(lines.size!==1)failures.push(match[0]);
        }
      }
      wrap.scrollLeft=0;wrap.focus({preventScroll:true});
      const right=wrap.scrollWidth-wrap.clientWidth;
      return {words,failures,right,focused:document.activeElement===wrap,region:wrap.getAttribute('role'),hint:Boolean(hint?.getClientRects().length),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2};
    }`);
    assert(readable.words>=15&&readable.failures.length===0&&readable.right>0&&readable.focused&&readable.region==='region'&&readable.hint&&!readable.overflow,'tablet ordinary category words stay whole in a named bounded scrollport '+width+'/'+theme+': '+JSON.stringify(readable));
    await c.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await waitFor("function(){return document.querySelector('.transactions-approved-table-wrap').scrollLeft>0}",'tablet keyboard horizontal scrolling');
    const actions=await c.call("function(){const wrap=document.querySelector('.transactions-approved-table-wrap');wrap.scrollLeft=wrap.scrollWidth;const action=wrap.querySelector('tbody .row-context-button');const bounds=wrap.getBoundingClientRect(),r=action?.getBoundingClientRect();return Boolean(r&&r.left>=bounds.left-1&&r.right<=bounds.right+1&&wrap.scrollLeft>0)}");
    assert(actions,'tablet rightmost transaction actions remain reachable in '+theme);
    await shot('transactions-tablet-right-'+width+'-'+theme);
    await c.call("function(){const wrap=document.querySelector('.transactions-approved-table-wrap');wrap.scrollLeft=0;wrap.blur();wrap.scrollIntoView({block:'start',inline:'nearest',behavior:'instant'})}");
    await shot('transactions-tablet-readable-'+width+'-'+theme);
  }
  await viewport(1280,900);await sleep(180);
  await shot('transactions-baseline-desktop');
  for(const [width,theme] of [[1442,'light'],[1343,'dark']]){
    await viewport(width,931);
    const actual=await c.call(`async function(theme){
      const {applyThemePreference}=await import('/src/lib/theme.ts');
      applyThemePreference(theme);
      const range=document.querySelector('.transactions-approved-date');
      const shells=[...range.querySelectorAll('.owned-date-shell')];
      const transparent='rgba(0, 0, 0, 0)';
      const surface=getComputedStyle(range).backgroundColor;
      const expected=theme==='dark'?'rgb(17, 28, 46)':'rgb(255, 255, 255)';
      return {surface,expected,children:shells.length===2&&shells.every(shell=>[shell,shell.querySelector('input')].every(el=>getComputedStyle(el).backgroundColor===transparent))};
    }`,[theme]);
    assert(actual.surface===actual.expected&&actual.children,`WIN-02 one semantic date paint layer at ${width}/${theme}: ${JSON.stringify(actual)}`);
    await shot(`transactions-date-range-${width}-${theme}`);
    await c.call("function(){document.querySelector('.transactions-approved-date input').click()}");
    await waitFor("function(){return Boolean(document.querySelector('.owned-date-popover [role=grid]'))}",'Transactions filter calendar');
    await shot(`transactions-date-picker-${width}-${theme}`);
    await clickAria('Κλείσιμο ημερολογίου');
  }
  await c.call("async function(){const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference('light')}");
  await viewport(1280,900);

  console.log('Transactions QA: remediation hierarchy, selection and comments');
  const hierarchy=await c.call("function(){const shell=document.querySelector('.transactions-approved-shell'),selector=document.querySelector('.transactions-approved-table input[type=radio]'),countDelta=document.querySelector('.transactions-summary-card.count .transactions-summary-copy>span'),header=document.querySelector('.transactions-approved-table th:nth-child(2)'),filter=document.querySelector('.transactions-approved-filters .owned-select-shell');const ss=selector?getComputedStyle(selector):null,hs=header?getComputedStyle(header):null,fs=filter?getComputedStyle(filter):null;return {shellWidth:shell?.getBoundingClientRect().width||0,selectorType:selector?.getAttribute('type')||'',selectorRadius:ss?.borderRadius||'',countClass:countDelta?.className||'',headerSize:parseFloat(hs?.fontSize||'0'),filterSize:parseFloat(fs?.fontSize||'0'),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(hierarchy.selectorType==='radio'&&hierarchy.selectorRadius==='50%','desktop row selector renders as a truthful circular radio');assert(hierarchy.countClass.includes('neutral')&&!hierarchy.countClass.includes('positive')&&!hierarchy.countClass.includes('negative'),'transaction-count month-over-month delta is informational rather than good/bad');assert(hierarchy.headerSize>=10&&hierarchy.filterSize>=11,'desktop ledger and filters retain readable dense typography');assert(!hierarchy.overflow,'Transactions remediation baseline has no overflow');
  // Exercise native input activation, not synthetic row-click shortcuts.
  const secondRadio=await c.call("function(){const radios=[...document.querySelectorAll('.transactions-approved-table tbody input[type=radio]')];const radio=radios.find(node=>!node.checked);if(!radio)return false;radio.focus();return document.activeElement===radio&&radio.getBoundingClientRect().width>=24}");
  assert(secondRadio,'unselected desktop radio is keyboard reachable and has a practical hit area');
  await c.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
  await waitFor("function(){const checked=document.querySelectorAll('.transactions-approved-table tbody input:checked');return checked.length===1&&checked[0]===document.activeElement&&checked[0].closest('tr').classList.contains('is-selected')&&!!document.querySelector('.transactions-detail-panel')}",'keyboard Space selects exactly one native radio');
  const radioPoint=await c.call("function(){const radio=[...document.querySelectorAll('.transactions-approved-table tbody input[type=radio]')].find(node=>!node.checked);if(!radio)return null;radio.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});const r=radio.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}");
  assert(radioPoint,'unselected desktop radio pointer target');
  await c.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...radioPoint});
  await c.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...radioPoint});
  await waitFor("function(){const checked=document.querySelectorAll('.transactions-approved-table tbody input:checked');return checked.length===1&&checked[0]===document.activeElement&&checked[0].closest('tr').classList.contains('is-selected')}",'pointer selects exactly one native radio');
  assert(await c.call("function(){return !document.querySelector('.transactions-approved-table thead .transactions-approved-check')}"),'no decorative select-all affordance in single-select header');
  await shot('transactions-native-selection-desktop');
  for(const [width,height,label] of [[1440,1000,'1440'],[1920,1080,'1920'],[2560,1440,'2560']]){await navigate(`${baseUrl}?page=transactions`,width,height);const wide=await c.call("function(){const workspace=document.querySelector('.workspace'),shell=document.querySelector('.transactions-approved-shell'),grid=document.querySelector('.transactions-approved-grid'),detail=document.querySelector('.transactions-detail-panel');const wr=workspace?.getBoundingClientRect(),sr=shell?.getBoundingClientRect(),gr=grid?.getBoundingClientRect(),dr=detail?.getBoundingClientRect();return {workspace:wr?.width||0,shell:sr?.width||0,grid:gr?.width||0,detail:dr?.width||0,left:wr&&sr?sr.left-wr.left:0,right:wr&&sr?wr.right-sr.right:0,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");assert(wide.workspace>0&&wide.shell>0&&wide.shell>=wide.workspace-wide.left-wide.right-2&&wide.grid<=wide.shell+1&&wide.detail<=341&&Math.abs(wide.left-wide.right)<=2&&!wide.overflow,`${label}px Transactions fills the available desktop workspace with a bounded detail panel: ${JSON.stringify(wide)}`);const visibleActions=await c.call("function(){const table=document.querySelector('.transactions-approved-table'),wrap=document.querySelector('.transactions-approved-table-wrap'),button=document.querySelector('.transactions-approved-table tbody .row-context-button');const tr=table?.getBoundingClientRect(),wr=wrap?.getBoundingClientRect(),br=button?.getBoundingClientRect();return {tableWidth:tr?.width||0,wrapWidth:wr?.width||0,scrollWidth:wrap?.scrollWidth||0,buttonRight:br?.right||0,wrapRight:wr?.right||0,buttonLeft:br?.left||0,wrapLeft:wr?.left||0}}");
    const detailActions=await c.call("function(){const rail=document.querySelector('.transactions-detail-panel'),buttons=[...document.querySelectorAll('.transactions-detail-actions button')],rects=buttons.map(button=>button.getBoundingClientRect()),railRect=rail?.getBoundingClientRect();return {count:rects.length,withinRail:!!railRect&&rects.every(rect=>rect.left>=railRect.left-1&&rect.right<=railRect.right+1),labels:buttons.map(button=>button.textContent.trim()),aboveFold:rects.every(rect=>rect.top>=0&&rect.bottom<=innerHeight+1),buttons:rects.map(rect=>({bottom:rect.bottom,left:rect.left,right:rect.right}))}}");
    assert((detailActions.count===2||detailActions.count===3)&&detailActions.labels.includes('Επεξεργασία')&&detailActions.labels.includes('Διαγραφή')&&(detailActions.count===2||detailActions.labels.includes('Αντιγραφή'))&&detailActions.withinRail&&detailActions.aboveFold,
      `${label}px selected transaction exposes edit/delete actions without scrolling below the viewport: ${JSON.stringify(detailActions)}`);
    assert(visibleActions.tableWidth>0&&visibleActions.scrollWidth<=visibleActions.wrapWidth+2&&visibleActions.buttonRight<=visibleActions.wrapRight+1&&visibleActions.buttonLeft>=visibleActions.wrapLeft-1,
      `${label}px Transactions displays the real detail action without internal horizontal scrolling: ${JSON.stringify(visibleActions)}`);
    await shot(`transactions-wide-${label}`)}
  // Preserve the intermediate-width regression and exercise both owner-selected
  // extra-wide viewports with real revealed extreme values at large text size.
  const stressGeometry=()=>c.call(`function(){
    const table=document.querySelector('.transactions-approved-table'),wrap=document.querySelector('.transactions-approved-table-wrap'),label=document.querySelector('.transaction-desktop-scope>span');
    const headers=[...table.querySelectorAll('thead th')].map(node=>node.getBoundingClientRect().width);
    const longAccounts=[...table.querySelectorAll('.transactions-account-name')].filter(node=>node.textContent.trim().length>40);
    const balances=[...table.querySelectorAll('tbody td.balance')];
    const largeBalances=balances.filter(node=>[...node.textContent].filter(ch=>ch>='0'&&ch<='9').length>=7).length;
    const range=document.createRange(),failures=[];
    for(const node of [...longAccounts,...table.querySelectorAll('tbody td:nth-child(5),tbody td.amount,tbody td.balance')]){
      const cell=node.closest('td').getBoundingClientRect();
      range.selectNodeContents(node);
      for(const rect of range.getClientRects())if(rect.left<cell.left-1||rect.right>cell.right+1||rect.top<cell.top-1||rect.bottom>cell.bottom+1)failures.push({column:node.closest('td').cellIndex,text:node.textContent.trim().slice(0,100),textWidth:rect.width,cellWidth:cell.width});
    }
    const wrapper=wrap.getBoundingClientRect(),actions=[...table.querySelectorAll('tbody .row-context-button')];
    const actionsContained=actions.length>0&&actions.every(node=>{const r=node.getBoundingClientRect(),cell=node.closest('td').getBoundingClientRect();return r.left>=Math.max(cell.left,wrapper.left)-1&&r.right<=Math.min(cell.right,wrapper.right)+1});
    range.selectNodeContents(label);const labelLines=[...range.getClientRects()].filter(rect=>rect.width>0);
    return {accountWidth:headers[3],dateWidth:headers[4],categoryWidth:headers[1],longAccounts:longAccounts.length,largeBalances,labelLines:labelLines.length,failures,actionsContained,scroll:wrap.scrollWidth-wrap.clientWidth,detail:!!document.querySelector('.transactions-detail-panel')};
  }`);
  const stressFailures=[];
  const validateStress=(value,message)=>{if(!value){stressFailures.push(message);console.error('Transactions stress geometry failure: '+message)}};
  for(const [width,height,text,label] of [[1440,1000,'normal','desktop'],[2560,1080,'large','2560x1080'],[3840,2160,'large','3840x2160']]){
    try{
      await navigate(`${baseUrl}?page=transactions&state=extreme&text=${text}`,width,height);
      await waitFor("function(){return !!document.querySelector('.transactions-detail-panel')&&[...document.querySelectorAll('.transactions-approved-table .transactions-account-name')].some(node=>node.textContent.trim().length>40)}",'long account stress fixture with visible details');
      await c.call("async function(){await document.fonts.ready;return true}");
      const stressOpen=await stressGeometry();
      await shot(`transactions-long-account-detail-open-${label}`);
      validateStress(stressOpen.detail&&stressOpen.longAccounts>0&&stressOpen.largeBalances>0&&(width!==1440||stressOpen.accountWidth>stressOpen.categoryWidth&&stressOpen.accountWidth>stressOpen.dateWidth)&&stressOpen.labelLines===1&&stressOpen.failures.length===0&&stressOpen.actionsContained&&stressOpen.scroll<=2,'long account ledger allocates readable space without clipping dates, amounts or balance '+label+': '+JSON.stringify(stressOpen));
      assert(await c.call("function(){const button=document.querySelector('.transactions-approved-table tbody tr.is-selected .row-context-button');button?.click();return Boolean(button)}"),'selected stress detail close');
      await waitFor("function(){return document.querySelector('.transactions-approved-grid')?.classList.contains('detail-closed')}",'stress ledger detail closed');
      const stressClosed=await stressGeometry();
      await shot(`transactions-long-account-detail-closed-${label}`);
      validateStress(!stressClosed.detail&&stressClosed.longAccounts>0&&stressClosed.largeBalances>0&&(width!==1440||stressClosed.accountWidth>=stressOpen.accountWidth)&&stressClosed.labelLines===1&&stressClosed.failures.length===0&&stressClosed.actionsContained&&stressClosed.scroll<=2,'full-width long account ledger remains contained '+label+': '+JSON.stringify(stressClosed));
    }catch(error){stressFailures.push(label+': '+(error instanceof Error?error.message:String(error)));console.error('Transactions stress case failed: '+stressFailures.at(-1))}
  }
  await navigate(`${baseUrl}?page=transactions&state=split-review`,1280,900);const commentTarget=await c.call("function(){const row=[...document.querySelectorAll('.transactions-approved-table tbody .transaction-row')].find(node=>(node.textContent||'').includes('Επιστροφή: 5€'));row?.click();return Boolean(row)}");assert(commentTarget,'multiline transaction fixture is selectable in desktop ledger');await waitFor("function(){const row=document.querySelector('.transactions-detail-comment-row');return Boolean(row&&row.getClientRects().length&&(row.textContent||'').includes('Αγορά: 15€'))}",'visible desktop transaction comment');await shot('transactions-visible-comment-desktop');
  await navigate(`${baseUrl}?page=transactions`,1280,900);

  console.log('Transactions QA: filter controls remain functional');
  const baselineCount=baseline.rows;
  await chooseOwned('Φίλτρο τύπου κίνησης','Έσοδο');await waitFor("function(){const rows=[...document.querySelectorAll('.transaction-semantic-table tbody .transaction-row')];return rows.length>0&&rows.every(row=>row.getAttribute('data-transaction-kind')==='income')}",'income type filter');
  await chooseOwned('Φίλτρο τύπου κίνησης','Όλοι οι τύποι');await waitFor("function(count){return document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length===count}",'type filter reset',[baselineCount]);
  await chooseOwned('Φίλτρο λογαριασμού','Μισθοδοσία');const accountFiltered=await c.call("function(){return document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length}");assert(accountFiltered>0&&accountFiltered<=baselineCount,'account filter keeps a valid subset');
  await chooseOwned('Φίλτρο λογαριασμού','Όλοι οι λογαριασμοί');await waitFor("function(count){return document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length===count}",'account filter reset',[baselineCount]);
  const newest=await c.call("function(){return document.querySelector('.transaction-semantic-table tbody .transaction-row td')?.textContent||''}");await clickText('.sort-direction-control button','ASC');await waitFor("function(before){const current=document.querySelector('.transaction-semantic-table tbody .transaction-row td')?.textContent||'';return current&&current!==before}",'ascending sort',[newest]);
  await setInput('.transaction-searchbar input','Supermarket');await waitFor("function(){const rows=document.querySelectorAll('.transaction-semantic-table tbody .transaction-row');return rows.length===1&&(rows[0].textContent||'').includes('Supermarket')}",'search filter');
  await setInput('.transaction-searchbar input','κανένα-τέτοιο-αποτέλεσμα');await waitFor("function(){return Boolean(document.querySelector('.transaction-empty-state'))}",'zero-result state');
  await setInput('.transaction-searchbar input','');await waitFor("function(){return document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length>0}",'search reset');


  console.log('Transactions QA: dated and categorized ledger filters');
  // The real August fixture has entries on both days; [0-9] survives the CDP string boundary.
  await clickText('.sort-direction-control button','DESC');
  await waitFor("function(){const day=document.querySelector('.transactions-approved-table tbody .transaction-row td:nth-child(5)')?.textContent||'';return day.startsWith('26')}",'descending recent-first date order restored');
  const calendarDayNumbers=await c.call("function(){return [...new Set([...document.querySelectorAll('.transactions-approved-table tbody .transaction-row')].map(row=>Number((row.cells[4]?.textContent||'').match(/[0-9]+/)?.[0]||0)))].filter(day=>day>=1&&day<=31).sort((a,b)=>a-b)}");
  assert(calendarDayNumbers.includes(24)&&calendarDayNumbers.includes(25),'real fixture exposes different dated transactions for filter proof');
  const selectDate=async(label,iso)=>{
    assert(await c.call("function(name){const input=[...document.querySelectorAll('input[aria-label]')].find(node=>node.getClientRects().length>0&&node.getAttribute('aria-label')===name);if(!input||!input.readOnly)return false;input.click();return true}",[label]),label+' owned calendar is reachable');
    await waitFor("function(name){return Boolean([...document.querySelectorAll('.owned-date-popover')].find(node=>node.getAttribute('aria-label')===name))}",label+' calendar opens',[label]);
    assert(await c.call("function(name,value){const popup=[...document.querySelectorAll('.owned-date-popover')].find(node=>node.getAttribute('aria-label')===name);const cell=[...(popup?.querySelectorAll('[data-date]')||[])].find(node=>node.getAttribute('data-date')===value);if(!cell||cell.disabled)return false;cell.click();return true}",[label,iso]),label+' permits '+iso);
  };
  // The canonical ledger now includes the neutral card-payment posting that
  // previously affected balances but was excluded from transaction history.
  const expectedRangeIds=['approved-24-dei','approved-25-salary','approved-payroll-payment-24'].sort();
  const assertRangeIds=(ids,label)=>assert(JSON.stringify([...ids].sort())===JSON.stringify(expectedRangeIds),label+': '+JSON.stringify(ids));
  // August 1 contains many historical fixtures, so an end-date-only filter
  // would correctly remain capped at 20 visible rows and prove no total change.
  await selectDate('Από ημερομηνία','2026-08-24');
  await selectDate('Έως ημερομηνία','2026-08-25');
  await waitFor("function(){const rows=[...document.querySelectorAll('.transactions-approved-table tbody .transaction-row')];return rows.length>0&&rows.every(row=>{const day=Number((row.cells[4]?.textContent||'').match(/[0-9]+/)?.[0]||0);return day>=24&&day<=25})}",'end-date filtered transactions');
  const dated=await c.call("function(){const count=document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length;return {count,ids:[...document.querySelectorAll('.transactions-approved-table tbody .transaction-row')].map(row=>row.dataset.transactionId),semantic:document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length,footer:document.querySelector('.transactions-ledger-footer')?.textContent||'',overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(dated.count>0&&dated.count<baselineCount&&dated.semantic===dated.count
    &&dated.footer.includes('Εμφανίζονται '+dated.count+' από '+dated.count+' συναλλαγές')&&!dated.overflow,
    'end-date filter preserves exact filtered/semantic rows, truthful count and viewport containment');
  assertRangeIds(dated.ids,'desktop dated ledger retains all three exact fixture records');
  await shot('transactions-date-range-filter-desktop');
  await selectDate('Έως ημερομηνία','2026-08-31');
  await selectDate('Από ημερομηνία','2026-08-01');
  await waitFor("function(n){return document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length===n}",'date filter restores all rows',[baselineCount]);

  // This rare but persisted fixture category filters below the 20-row cap.
  const chosenCategory='Τηλεπικοινωνίες';
  assert(await c.call("function(){const input=[...document.querySelectorAll('input[role=combobox][aria-label=\"Φίλτρο κατηγορίας\"]')].find(node=>node.getClientRects().length>0);if(!input)return false;input.click();return true}"),'category selector opens');
  await waitFor("function(){return Boolean(document.querySelector('.owned-select-popover[aria-label=\"Φίλτρο κατηγορίας\"]'))}",'category selector options');
  assert(await c.call("function(value){const list=document.querySelector('.owned-select-popover[aria-label=\"Φίλτρο κατηγορίας\"]');const item=[...(list?.querySelectorAll('[role=option]')||[])].find(node=>(node.textContent||'').trim()===value);if(!item)return false;item.click();return true}",[chosenCategory]),'exact persisted category option selected');
  await waitFor("function(value){const rows=[...document.querySelectorAll('.transactions-approved-table tbody .transaction-row')];return rows.length>0&&rows.every(row=>(row.querySelector('.transactions-category-cell > span:last-child')?.textContent||'').trim()===value)}",'exact category filtered transactions',[chosenCategory]);
  const categorized=await c.call("function(){const count=document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length;return {count,semantic:document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length,footer:document.querySelector('.transactions-ledger-footer')?.textContent||''}}");
  assert(categorized.count>0&&categorized.count<=baselineCount&&categorized.semantic===categorized.count
    &&categorized.footer.includes('Εμφανίζονται '+categorized.count+' από '+categorized.count+' συναλλαγές'),
    'exact category keeps row identity, semantic parity and truthful footer');
  await shot('transactions-category-filter-desktop');
  await chooseOwned('Φίλτρο κατηγορίας','Όλες οι κατηγορίες');
  await waitFor("function(n){return document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length===n}",'category filter reset',[baselineCount]);


  console.log('Transactions QA: independent all-history scope and complete TXT export');
  const visibleScopes=()=>c.call("function(){return [...document.querySelectorAll('input[aria-label=\\\"Εύρος περιόδου συναλλαγών\\\"]')].filter(n=>n.getClientRects().length>0).length}");
  assert(await visibleScopes()===1,'one visible ledger scope per responsive layout (desktop)');
  await chooseOwned('Εύρος περιόδου συναλλαγών','Όλο το ιστορικό');
  await waitFor("function(){const footer=document.querySelector('.transactions-ledger-footer')?.textContent||'';return Number(footer.match(/από ([0-9]+) συναλλαγές/)?.[1]||0)>20}",'all-history ledger exceeds initial page');
  const allCount=await c.call("function(){return Number(document.querySelector('.transactions-ledger-footer').textContent.match(/από ([0-9]+) συναλλαγές/)[1])}");
  await c.call("function(){const original=URL.createObjectURL,click=HTMLAnchorElement.prototype.click,blobs=new Map();window.__txAllExport=null;URL.createObjectURL=function(b){const u=original.call(URL,b);blobs.set(u,b);return u};HTMLAnchorElement.prototype.click=function(){if(this.download.endsWith('.txt')&&this.download.startsWith('myfinhub-transactions-')){const b=blobs.get(this.href);b?.text().then(t=>{const lines=t.split('\\r\\n').slice(1),dates=lines.map(l=>l.split('\\t')[0]);window.__txAllExport={count:lines.length,ordered:dates.every((d,i)=>!i||d<=dates[i-1]),name:this.download}});return}return click.call(this)};window.__txRestoreAll=()=>{URL.createObjectURL=original;HTMLAnchorElement.prototype.click=click};return true}");
  try{
    await c.call("function(){document.querySelector('[data-transaction-export]').click();return true}");
    await c.call("function(){document.querySelector('[data-export-format=txt]').click();return true}");
    await waitFor("function(){return !!window.__txAllExport}",'full TXT capture');
    const exported=await c.call("function(){return window.__txAllExport}");
    assert(exported.count===allCount&&exported.ordered&&exported.name.includes('-all.txt'),'all-history TXT contains every filtered ledger row in date order');
  }finally{await c.call("function(){window.__txRestoreAll();return true}")}
  await c.call("function(){document.querySelector('.period-control button[aria-label=\\\"Προηγούμενος μήνας\\\"]').click();return true}");
  await waitFor("function(n){return Number(document.querySelector('.transactions-ledger-footer')?.textContent?.match(/από ([0-9]+) συναλλαγές/)?.[1]||0)===n}",'all history remains independent of reporting month',[allCount]);
  await c.call("function(){document.querySelector('.period-control button[aria-label^=\\\"Επόμενος μήνας\\\"]').click();return true}");
  await chooseOwned('Εύρος περιόδου συναλλαγών','Επιλεγμένος μήνας');
  await waitFor("function(n){return document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length===n}",'month scope restores original rows',[baselineCount]);
  await viewport(375,812);await sleep(180);assert(await visibleScopes()===1,'one visible ledger scope per responsive layout (mobile)');
  await viewport(1280,900);await sleep(180);

  // A collapsed disclosure unmounts its panel. A present aria-controls must
  // resolve to the one actual detail node, including after reactivation.
  const assertDisclosureReference=async(selector,expanded,label)=>{
    await waitFor("function(selector,expanded){const toggle=document.querySelector(selector);return Boolean(toggle&&toggle.getAttribute('aria-expanded')===String(expanded))}",label+' disclosure settles',[selector,expanded]);
    const result=await c.call("function(selector){const toggle=document.querySelector(selector),id=toggle?.getAttribute('aria-controls'),target=id?document.getElementById(id):null;return {id,valid:!!target&&target.matches('.transaction-split-details')&&[...document.querySelectorAll('[id]')].filter(node=>node.id===id).length===1}}",[selector]);
    assert(expanded?Boolean(result.id&&result.valid):result.id===null,label+' disclosure reference matches mounted detail');
  };
  const setDisclosure=async(selector,expanded,label)=>{
    assert(await c.call("function(selector,expanded){const toggle=document.querySelector(selector);if(!toggle)return false;if(toggle.getAttribute('aria-expanded')!==String(expanded))toggle.click();return true}",[selector,expanded]),label+' disclosure reachable');
    await assertDisclosureReference(selector,expanded,label);
  };

  console.log('Transactions QA: large split disclosure');
  await clickAria('Γρήγορη κίνηση');await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'Quick Entry');await clickText('.generic-kind-grid button','Σύνθετη αγορά');
  await setAriaInput('Περιγραφή μέρους 1','Τρόφιμα εβδομάδας');await setAriaInput('Ποσό μέρους 1','40');await setAriaInput('Περιγραφή μέρους 2','Είδη σπιτιού');await setAriaInput('Ποσό μέρους 2','25');
  for(let i=0;i<3;i+=1)await clickText('.split-box .text-button','Προσθήκη μέρους');
  await setAriaInput('Περιγραφή μέρους 3','Φροντίδα');await setAriaInput('Ποσό μέρους 3','15');await setAriaInput('Περιγραφή μέρους 4','Μετακίνηση');await setAriaInput('Ποσό μέρους 4','10');await setAriaInput('Περιγραφή μέρους 5','Λοιπά');await setAriaInput('Ποσό μέρους 5','5');
  await clickText('.quick-modal footer button','Καταχώριση');await waitFor("function(){return !document.querySelector('.quick-modal')}",'large split save');await setInput('.transaction-searchbar input','Τρόφιμα εβδομάδας');await waitFor("function(){return Boolean(document.querySelector('[data-transaction-kind=split]'))}",'large split search result');
  let split=await c.call("function(){const row=document.querySelector('.transactions-approved-table [data-transaction-kind=split]');const toggle=row?.querySelector('.transaction-split-toggle');const details=document.getElementById(toggle?.getAttribute('aria-controls')||'');return {expanded:toggle?.getAttribute('aria-expanded'),label:(toggle?.textContent||'').trim(),parts:details?.querySelectorAll('.transaction-split-part').length||0,amount:row?.querySelector('td.amount')?.textContent||''}}");assert(split.expanded==='false'&&split.parts===0&&split.label.includes('5 μέρη'),'five-part split is compact by default');assert(split.amount.includes('95,00'),'split parent shows the derived total');
  const desktopSplitToggle='.transactions-approved-table [data-transaction-kind=split] .transaction-split-toggle';
  await assertDisclosureReference(desktopSplitToggle,false,'initial desktop split');
  assert(await c.call("function(){const button=document.querySelector('[data-transaction-kind=split] .transaction-split-toggle');if(!button)return false;button.click();return true}"),'split toggle is actionable');await waitFor("function(){const toggle=document.querySelector('.transactions-approved-table [data-transaction-kind=split] .transaction-split-toggle');return document.getElementById(toggle?.getAttribute('aria-controls')||'')?.querySelectorAll('.transaction-split-part').length===5}",'five split parts');split=await c.call("function(){const row=document.querySelector('.transactions-approved-table [data-transaction-kind=split]'),toggle=row?.querySelector('.transaction-split-toggle'),details=document.getElementById(toggle?.getAttribute('aria-controls')||'');return {expanded:toggle?.getAttribute('aria-expanded'),parts:details?.querySelectorAll('.transaction-split-part').length||0,text:details?.textContent||''}}");assert(split.expanded==='true'&&split.parts===5&&split.text.includes('Τρόφιμα εβδομάδας')&&split.text.includes('Λοιπά'),'expanded split exposes all authoritative parts');
  const inspectExpandedSplit=()=>c.call(`function(){const row=document.querySelector('.transactions-approved-table [data-transaction-kind=split]'),toggle=row?.querySelector('.transaction-split-toggle'),details=document.getElementById(toggle?.getAttribute('aria-controls')||'');if(!row||!details)return {ok:false};const expansion=details.closest('tr'),cell=details.closest('td'),parts=[...details.querySelectorAll('.transaction-split-part')];return {ok:expansion===row.nextElementSibling&&cell?.colSpan===8&&!expansion.hasAttribute('data-transaction-id')&&parts.length===5&&parts.every(part=>{const r=part.getBoundingClientRect();return [...part.children].every(node=>{const b=node.getBoundingClientRect();return b.width>0&&b.left>=r.left-1&&b.right<=r.right+1&&node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1&&getComputedStyle(node).textOverflow!=='ellipsis'})}),width:details.getBoundingClientRect().width,descriptionWidth:row.cells[2].getBoundingClientRect().width,amounts:parts.map(part=>part.querySelector('b')?.textContent)}}`);
  let expanded=await inspectExpandedSplit();
  assert(expanded.ok&&expanded.width>expanded.descriptionWidth&&expanded.amounts.join('|').includes('40,00'),'expanded desktop split uses the full ledger row with readable labels and amounts '+JSON.stringify(expanded));
  // A geometry-complete row may still be in the shared finite entrance,
  // and a full-page CDP clip may re-rasterize completed animation layers.
  // First prove normal live viewport paint; use the existing capture-only
  // settlement only for crops, never for the product assertion.
  const captureLiveExpandedSplit=async label=>{
    assert(await c.call("function(){const toggle=document.querySelector('.transactions-approved-table [data-transaction-kind=split] .transaction-split-toggle');const details=document.getElementById(toggle?.getAttribute('aria-controls')||'');if(!details)return false;details.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});return true}"),'expanded split screenshot target exists '+label);
    await waitFor(expandedSplitPainted.toString(),'fully painted expanded split '+label);
    const current=await inspectExpandedSplit();
    assert(current.ok&&current.amounts.length===5&&current.amounts.every((amount,i)=>amount===expanded.amounts[i]),'painted split preserves all five readable authoritative amounts '+label+' '+JSON.stringify(current));
    await shot('transactions-large-split-'+label+'-viewport');
    return current;
  };
  const beforeCapture=await captureLiveExpandedSplit('desktop');
  await c.call(settleTransactionCapture.toString());
  try{
    assert(JSON.stringify(await inspectExpandedSplit())===JSON.stringify(beforeCapture),'capture-only settlement preserves exact split geometry and values');
    await shotElement('transactions-large-split-desktop','[data-transaction-kind=split]');
    await shotElement('transactions-large-split-desktop-details','.transactions-approved-table .transaction-split-expanded-row');
  }finally{await c.call(releaseTransactionCapture.toString())}
  await setDisclosure(desktopSplitToggle,false,'collapsed desktop split');
  await setDisclosure(desktopSplitToggle,true,'reopened desktop split');
  const splitTheme=async theme=>{
    const actual=await c.call("async function(theme){const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference(theme);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return document.documentElement.dataset.theme}",[theme]);
    assert(actual===theme,'split target uses requested theme '+theme);
  };
  for(const [width,height] of [[2560,1080],[3840,2160]]){
    await viewport(width,height);
    for(const theme of ['light','dark']){
      await splitTheme(theme);
      assert(await c.call("function(){const toggle=document.querySelector('.transactions-approved-table [data-transaction-kind=split] .transaction-split-toggle');if(!toggle||!toggle.getClientRects().length)return false;if(toggle.getAttribute('aria-expanded')!=='true')toggle.click();return true}"),'split disclosure reachable at '+width+'x'+height+' '+theme);
      await waitFor("function(){const toggle=document.querySelector('.transactions-approved-table [data-transaction-kind=split] .transaction-split-toggle');return document.getElementById(toggle?.getAttribute('aria-controls')||'')?.querySelectorAll('.transaction-split-part').length===5}",'expanded split at desktop target');
      await captureLiveExpandedSplit(width+'x'+height+'-'+theme);
    }
  }
  await splitTheme('light');

  console.log('Transactions QA: mobile hierarchy');
  await viewport(375,812);await sleep(180);
  const mobile=await c.call("function(){const list=document.querySelector('.mobile-transaction-list');const rows=[...document.querySelectorAll('.mobile-transaction-row')];const splitRow=document.querySelector('[data-mobile-transaction-kind=split]');const toggle=splitRow?.querySelector('.transaction-split-toggle');const actions=[...document.querySelectorAll('.mobile-row-actions button')].filter(item=>item.getClientRects().length>0);const filter=document.querySelector('.mobile-transaction-filters');const labels=[...(filter?.querySelectorAll(':scope > .filter-label')||[])];const widths=labels.map(label=>label.getBoundingClientRect().width);const tops=labels.map(label=>label.getBoundingClientRect().top);const scope=filter?.querySelector('.mobile-transaction-scope-row'),scopeControl=scope?.querySelector('.owned-select-shell'),reset=scope?.querySelector('button');const sr=scope?.getBoundingClientRect(),cr=scopeControl?.getBoundingClientRect(),rr=reset?.getBoundingClientRect();return {scopeFits:Boolean(sr&&cr&&rr&&cr.width>0&&cr.height>=40&&rr.height>=40&&cr.left>=sr.left-1&&rr.right<=sr.right+1&&cr.right<=rr.left+1),listVisible:list?getComputedStyle(list).display!=='none':false,desktopVisible:[...document.querySelectorAll('.desktop-finance-table:not(.transaction-filter-controls)')].some(item=>item.getClientRects().length>0),rows:rows.length,hasDescriptions:rows.every(row=>Boolean(row.querySelector('.mobile-transaction-identity b'))),hasAmounts:rows.every(row=>Boolean(row.querySelector('.mobile-transaction-main>strong'))),actionHeights:actions.map(button=>button.getBoundingClientRect().height),toggleHeight:toggle?.getBoundingClientRect().height||0,filterLabels:labels.length,filterStacked:tops.length===3&&tops.every((top,index)=>index===0||top>tops[index-1]+20),dateShells:[...(filter?.querySelectorAll('.mobile-transaction-date .owned-date-shell')||[])].map(node=>node.getBoundingClientRect().width),filterWidths:widths,filterHeight:filter?.getBoundingClientRect().height||0,rawKind:(document.querySelector('.transactions-workspace')?.textContent||'').includes('saving_cash_offset'),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  console.log('Transactions QA mobile filter geometry: '+JSON.stringify(mobile));await shot('transactions-mobile-filters-geometry-375');
  assert(mobile.listVisible&&!mobile.desktopVisible&&mobile.rows>0,'mobile uses the dedicated transaction list');assert(mobile.hasDescriptions&&mobile.hasAmounts,'mobile preserves description and amount hierarchy');assert(mobile.actionHeights.length>0&&mobile.actionHeights.every(height=>height>=43.5),'mobile edit/delete controls preserve touch targets');assert(mobile.toggleHeight>=43.5,'mobile split disclosure preserves a touch target');assert(mobile.filterLabels===3&&mobile.filterStacked&&mobile.scopeFits&&mobile.filterWidths.every(width=>width>260)&&mobile.dateShells.length===2&&mobile.dateShells.every(width=>width>=110)&&mobile.filterHeight<390,'mobile filters include 3 full-width selects, date range and reset within 390px without overflow: '+JSON.stringify(mobile));assert(!mobile.rawKind,'mobile hides raw internal event-kind labels');assert(!mobile.overflow,'mobile transaction page has no horizontal overflow');
  const mobileSplitToggle='[data-mobile-transaction-kind=split] .transaction-split-toggle';
  await assertDisclosureReference(mobileSplitToggle,false,'initial mobile split');
  await scrollTo('[data-mobile-transaction-kind=split]');assert(await c.call("function(){const button=document.querySelector('[data-mobile-transaction-kind=split] .transaction-split-toggle');if(!button)return false;if(button.getAttribute('aria-expanded')!=='true')button.click();return true}"),'mobile split toggle is actionable');await waitFor("function(){return document.querySelectorAll('[data-mobile-transaction-kind=split] .transaction-split-part').length===5}",'mobile five split parts');await shotElement('transactions-large-split-mobile','[data-mobile-transaction-kind=split]');
  await assertDisclosureReference(mobileSplitToggle,true,'expanded mobile split');
  await setDisclosure(mobileSplitToggle,false,'collapsed mobile split');
  await setDisclosure(mobileSplitToggle,true,'reopened mobile split');

  console.log('Transactions QA: mobile category/date parity and explicit reset');
  await navigate(baseUrl+'?page=transactions',375,812);
  await chooseOwned('Φίλτρο κατηγορίας','Τηλεπικοινωνίες');
  await waitFor("function(){const rows=[...document.querySelectorAll('.mobile-transaction-row')];return rows.length===1&&rows[0].textContent.includes('Cosmote')}",'mobile category selects actual one-row result');
  assert(await c.call("function(){const foot=document.querySelector('.mobile-transaction-progress')?.textContent||'';return foot.includes('Εμφανίζονται 1 από 1 συναλλαγές')&&Boolean(document.querySelector('.mobile-transaction-filter-reset button'))}"),'mobile category count and reset are visible');
  await shot('transactions-mobile-category-filter-375');
  assert(await c.call("function(){const btn=document.querySelector('.mobile-transaction-filter-reset button');btn?.click();return Boolean(btn)}"),'mobile reset is operable');
  await waitFor("function(){return document.querySelectorAll('.mobile-transaction-row').length>=10&&document.querySelectorAll('.mobile-transaction-filter-reset button').length===0}",'mobile category reset restores full period');
  await selectDate('Από ημερομηνία','2026-08-24');
  await selectDate('Έως ημερομηνία','2026-08-25');
  await waitFor("function(ids){const rows=[...document.querySelectorAll('.mobile-transaction-row')];return JSON.stringify(rows.map(row=>row.dataset.transactionId).sort())===JSON.stringify(ids)&&rows.some(node=>node.dataset.transactionId==='approved-25-salary'&&node.textContent.includes('Μισθοδοσία Αυγούστου'))&&rows.some(node=>node.dataset.transactionId==='approved-24-dei'&&node.textContent.includes('ΔΕΗ'))&&rows.some(node=>node.dataset.transactionId==='approved-payroll-payment-24'&&node.dataset.mobileTransactionKind==='card_payment'&&node.textContent.includes('μόνο ανάγνωση'))}",'mobile date range keeps three exact existing records',[expectedRangeIds]);
  const mobileDate=await c.call("function(){const dates=[...document.querySelectorAll('.mobile-transaction-date .owned-date-shell')].map(el=>el.getBoundingClientRect().width);const labels=[...document.querySelectorAll('.mobile-transaction-date .owned-input')].map(el=>el.value);const foot=document.querySelector('.mobile-transaction-progress')?.textContent||'';return {dates,labels,foot,fonts:[...document.querySelectorAll('.mobile-transaction-date .owned-input')].map(el=>parseFloat(getComputedStyle(el).fontSize)),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(mobileDate.dates.length===2&&mobileDate.dates.every(width=>width>=110)&&mobileDate.fonts.length===2&&mobileDate.fonts.every(size=>size>=15.9)&&mobileDate.labels.join('|')==='24/8/2026|25/8/2026'&&mobileDate.foot.includes('Εμφανίζονται 3 από 3 συναλλαγές')&&!mobileDate.overflow,'375px mobile date filter is truthful and contained');
  await shot('transactions-mobile-date-filter-375');
  await viewport(320,760);await sleep(180);
  const narrowMobile=await c.call("function(){const dates=[...document.querySelectorAll('.mobile-transaction-date .owned-date-shell')].map(el=>el.getBoundingClientRect());return {dates:dates.map(rect=>rect.width),controls:[...document.querySelectorAll('.mobile-transaction-date .owned-input')].map(el=>{const style=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d');if(ctx)ctx.font=style.font;return {label:el.value,font:parseFloat(style.fontSize),fits:!!ctx&&ctx.measureText(el.value).width<=el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)+1}}),fonts:[...document.querySelectorAll('.mobile-transaction-date .owned-input')].map(el=>parseFloat(getComputedStyle(el).fontSize)),within:dates.every(rect=>rect.left>=-1&&rect.right<=innerWidth+1),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  console.log('Transactions QA 320px date text: '+JSON.stringify(narrowMobile));
  await scrollTo('.mobile-transaction-date');
  await shot('transactions-mobile-date-filter-320');
  assert(narrowMobile.dates.length===2&&narrowMobile.dates.every(width=>width>=100)&&narrowMobile.fonts.length===2&&narrowMobile.fonts.every(size=>size>=15.9)&&narrowMobile.controls.map(item=>item.label).join('|')==='24/8/2026|25/8/2026'&&narrowMobile.controls.every(item=>item.fits)&&narrowMobile.within&&!narrowMobile.overflow,'320px date controls remain readable without horizontal overflow');
  await viewport(375,812);await sleep(120);
  assert(await c.call("function(){const btn=document.querySelector('.mobile-transaction-filter-reset button');btn?.click();return Boolean(btn)}"),'mobile date range reset is available');
  await waitFor("function(){return document.querySelectorAll('.mobile-transaction-row').length>=10}",'mobile date reset restores full month');

  console.log('Transactions QA: long-content case');
  await navigate(`${baseUrl}?page=transactions&state=extreme`,375,812);await setInput('.transaction-searchbar input','Πολύ μεγάλη περιγραφή συναλλαγής');await waitFor("function(){return [...document.querySelectorAll('.mobile-transaction-row')].some(item=>(item.textContent||'').includes('Πολύ μεγάλη περιγραφή συναλλαγής'))}",'extreme long transaction search');
  const extreme=await c.call("function(){const row=[...document.querySelectorAll('.mobile-transaction-row')].find(item=>(item.textContent||'').includes('Πολύ μεγάλη περιγραφή συναλλαγής'));if(!row)return null;const title=row.querySelector('.mobile-transaction-identity b')?.getBoundingClientRect();const amount=row.querySelector('.mobile-transaction-main>strong')?.getBoundingClientRect();return {hasRow:true,overlap:Boolean(title&&amount&&title.right>amount.left&&title.bottom>amount.top&&amount.bottom>title.top),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");assert(extreme?.hasRow,'extreme long transaction renders');assert(!extreme.overlap,'long description does not overlap the amount');assert(!extreme.overflow,'extreme mobile list has no horizontal overflow');
  await c.call("function(){const row=[...document.querySelectorAll('.mobile-transaction-row')].find(item=>(item.textContent||'').includes('Πολύ μεγάλη περιγραφή συναλλαγής'));if(!row)return false;row.dataset.qaExtremeTarget='true';return true}");await shotElement('transactions-extreme-mobile','[data-qa-extreme-target="true"]');
  await setInput('.transaction-searchbar input','Unicode δοκιμή');await waitFor("function(){return [...document.querySelectorAll('.mobile-transaction-row')].some(item=>(item.textContent||'').includes('Unicode δοκιμή'))}",'Unicode extreme transaction search');
  const unicode=await c.call("function(){const row=[...document.querySelectorAll('.mobile-transaction-row')].find(item=>(item.textContent||'').includes('Unicode δοκιμή'));if(!row)return null;const text=row.textContent||'';return {text,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2,hasUnexpectedMarkup:Boolean(row.querySelector('script,img,iframe,object,embed'))}}");
  assert(unicode?.text.includes('👩🏽‍💻')&&unicode.text.includes('Café')&&unicode.text.includes('«ειδικά»')&&unicode.text.includes('Α'.repeat(120)),'Unicode, combining marks, punctuation and unbroken text remain intact');
  assert(!unicode.overflow&&!unicode.hasUnexpectedMarkup,'Unicode/unbroken transaction remains contained and text-only');


  console.log('Transactions QA: 200% zoom, long Greek notes and keyboard-reachable mobile actions');
  await navigate(`${baseUrl}?page=transactions&state=extreme`,640,900);
  assert(await c.call("async function(){document.documentElement.style.zoom='200%';await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return document.documentElement.style.zoom==='200%'}"),'actual 200% browser zoom applied to Transactions');
  await setInput('.transaction-searchbar input','Πολύ μεγάλη περιγραφή συναλλαγής');
  await waitFor("function(){return [...document.querySelectorAll('.mobile-transaction-row')].some(node=>node.getClientRects().length>0&&(node.textContent||'').includes('Πολύ μεγάλη περιγραφή συναλλαγής'))}",'200% zoom long Greek transaction row');
  const zoom200=await c.call("function(){const row=[...document.querySelectorAll('.mobile-transaction-row')].find(node=>node.getClientRects().length>0&&(node.textContent||'').includes('Πολύ μεγάλη περιγραφή συναλλαγής'));const first=row?.querySelector('.mobile-transaction-identity b')?.getBoundingClientRect();const money=row?.querySelector('.mobile-transaction-main>strong')?.getBoundingClientRect();const visible=node=>node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden';const targets=[...document.querySelectorAll('.mobile-transaction-row,.mobile-transaction-row .mobile-transaction-main,.mobile-transaction-row .mobile-row-actions button,.mobile-transaction-date .owned-date-shell,.transaction-searchbar input')].filter(visible);const clipped=targets.map(node=>({label:node.getAttribute('aria-label')||node.className||node.tagName,left:node.getBoundingClientRect().left,right:node.getBoundingClientRect().right})).filter(item=>item.left<-.5||item.right>innerWidth+.5);const action=row?.querySelector('.mobile-row-actions button');action?.focus({preventScroll:true});return {zoom:document.documentElement.style.zoom,mobile:matchMedia('(max-width:680px)').matches,rowPresent:Boolean(row),clipped,overlap:Boolean(first&&money&&first.right>money.left&&first.bottom>money.top&&money.bottom>first.top),focused:document.activeElement===action,overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
  assert(zoom200.zoom==='200%'&&zoom200.mobile&&zoom200.rowPresent&&zoom200.focused
    &&zoom200.clipped.length===0&&!zoom200.overlap&&zoom200.overflow<=1,
    '200% Transactions zoom keeps long Greek note, dates, action focus and amount inside viewport: '+JSON.stringify(zoom200));
  // The header is shared across routes. At 200% zoom the media width stays
  // 640px, but the brand grid track becomes narrower than the brand lockup.
  const sharedHeader=()=>c.call("function(){const topbar=document.querySelector('.topbar');const brand=document.querySelector('.mobile-brand .brand-home-button');const mark=document.querySelector('.mobile-brand .brand-mark-icon');const copy=document.querySelector('.mobile-brand .brand-mark-copy');const search=document.querySelector('.top-actions .top-action-command');const actions=[...document.querySelectorAll('.top-actions button')].filter(node=>node.getClientRects().length>0);const r=node=>node?.getBoundingClientRect();const bar=r(topbar),b=r(brand),m=r(mark),s=r(search),brandBox=r(document.querySelector('.mobile-brand'));const actionBounds=actions.map(r);return {brandContainer:document.querySelector('.mobile-brand')?{width:brandBox?.width,type:getComputedStyle(document.querySelector('.mobile-brand')).containerType}:null,bar:bar?{left:bar.left,right:bar.right}:null,brand: b?{left:b.left,right:b.right}:null,mark:m?{left:m.left,right:m.right,width:m.width,height:m.height}:null,search:s?{left:s.left,right:s.right}:null,copyVisible:Boolean(copy&&copy.getClientRects().length&&getComputedStyle(copy).display!=='none'),actions:actionBounds.length,actionContained:Boolean(bar&&actionBounds.every(box=>box.left>=bar.left-1&&box.right<=bar.right+1)),buttonOrder:actionBounds.every((box,index)=>index===0||actionBounds[index-1].right<=box.left+1),separate:Boolean(b&&s&&b.right<=s.left-3),label:brand?.getAttribute('aria-label')||'',overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
  const zoomHeader=await sharedHeader();
  // Query the browser's real accessibility name, not merely the DOM attribute.
  const brandRoot=await c.send('DOM.getDocument');
  const brandNode=await c.send('DOM.querySelector',{nodeId:brandRoot.root.nodeId,selector:'.mobile-brand .brand-home-button'});
  assert(brandNode.nodeId>0,'mobile brand exists in accessibility query');
  const brandAx=await c.send('Accessibility.getPartialAXTree',{nodeId:brandNode.nodeId,fetchRelatives:false});
  const brandName=brandAx.nodes.find(node=>node.role?.value==='button')?.name?.value||'';
  assert(brandName.includes('MyFinHub')&&brandName.includes('Dashboard'),'200% zoom brand accessible name retains product and destination: '+brandName);
  assert(zoomHeader.actions>=3&&!zoomHeader.copyVisible&&zoomHeader.actionContained&&zoomHeader.buttonOrder
    &&zoomHeader.separate&&zoomHeader.mark?.width>=25&&zoomHeader.label.includes('Dashboard')&&zoomHeader.overflow<=1,
    '200% zoom AppShell brand/search/history controls must remain distinct and actionable: '+JSON.stringify(zoomHeader));
  await scrollTo('.mobile-transaction-row');
  await shot('transactions-extreme-200pct-zoom-mobile');
  // Check the same shared header without zoom, including its existing
  // 320px icon-only rule. This must not regress normal mobile branding.
  await c.call("function(){document.documentElement.style.zoom='100%';return true}");
  for(const width of [390,320]){
    await viewport(width,844);
    const header=await sharedHeader();
    assert(header.actions>=3&&header.actionContained&&header.buttonOrder&&header.separate
      &&header.mark?.width>=25&&header.overflow<=1,
      width+'px standard mobile AppShell controls must not overlap: '+JSON.stringify(header));
    await shot('transactions-shell-header-'+width);
  }

  console.log('Transactions QA: realistic large-data continuous scrolling/search boundary');
  await navigate(`${baseUrl}?page=transactions&state=large`,1280,900);
  const large=await c.call("function(){const visible=[...document.querySelectorAll('.transactions-approved-table tbody .transaction-row')];const semantic=[...document.querySelectorAll('.transaction-semantic-table tbody .transaction-row')];const footer=document.querySelector('.transactions-ledger-footer')?.textContent||'';return {visible:visible.length,semantic:semantic.length,first:visible[0]?.textContent||'',footer,domRows:document.querySelectorAll('.transaction-row,.mobile-transaction-row').length,pager:Boolean(document.querySelector('.transactions-pagination,.transactions-page-size,.mobile-transaction-pagination')),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(large.visible>=20&&large.visible<=140&&large.semantic===large.visible,'large dataset first paint stays bounded while both semantic and visual rows match');
  const initialLedgerCount=/Εμφανίζονται\s+(\d+)\s+από\s+(\d+)\s+συναλλαγές/.exec(large.footer);
  assert(initialLedgerCount&&Number(initialLedgerCount[1])===large.visible&&Number(initialLedgerCount[2])>=1500,
    `large dataset keeps a truthful initial visible/total count (including baseline transactions): ${JSON.stringify(large)}`);
  assert(large.domRows<500&&!large.pager&&!large.overflow,'large continuous list has no pagination and bounded initial DOM');
  // I05.04: screenshot only a fully painted 20-row ledger, not a misleading
  // footer count while sibling rows are still transparent.
  const waitForFirstPaint=async mode=>{
    let state=null;
    for(let i=0;i<100;i++){
      state=await c.call(transactionPaintState.toString());
      if(state.ready&&state.total>=1500&&state.mode===mode)return state;
      await sleep(60);
    }
    throw new Error('Transactions initial paint differs from footer count: '+JSON.stringify(state));
  };
  const firstDesktopPaint=await waitForFirstPaint('desktop');
  assert(firstDesktopPaint.rendered===large.visible,'all initially claimed desktop ledger rows are painted');
  await shotFullPage('transactions-first-20-painted-desktop');
  await viewport(375,812);
  const firstMobilePaint=await waitForFirstPaint('mobile');
  assert(firstMobilePaint.rendered===large.visible,'all initially claimed mobile ledger rows are painted');
  await shotFullPage('transactions-first-20-painted-mobile');
  await viewport(1280,900);
  await c.call("function(){document.querySelector('.transactions-ledger-footer')?.scrollIntoView({block:'end'});return true}");
  await waitFor("function(previous){return document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length>previous}",'continuous ledger reveals additional rows on scroll',[large.visible]);
  const appended=await c.call("function(){const visual=document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length;const semantic=document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length;const footer=document.querySelector('.transactions-ledger-footer')?.textContent||'';return {visual,semantic,footer,pager:Boolean(document.querySelector('.transactions-pagination,.transactions-page-size'))}}");
  const appendedLedgerCount=/Εμφανίζονται\s+(\d+)\s+από\s+(\d+)\s+συναλλαγές/.exec(appended.footer);
  assert(appended.visual>large.visible&&appended.visual===appended.semantic&&!appended.pager
    &&appendedLedgerCount&&Number(appendedLedgerCount[1])===appended.visual
    &&Number(appendedLedgerCount[2])===Number(initialLedgerCount[2]),
    `progressive appended rows preserve semantic parity, unchanged total and truthful visible count: ${JSON.stringify({large,appended})}`);
  await shot('transactions-large-progressive-desktop');
  const readability=await c.call("function(){const row=document.querySelector('.transactions-approved-table tbody .transaction-row');const cells=row?[...row.cells]:[];return {nowrap:cells.slice(1,4).some(cell=>getComputedStyle(cell).whiteSpace==='nowrap'),ellipsis:cells.slice(1,4).some(cell=>getComputedStyle(cell).textOverflow==='ellipsis'),scroll:document.querySelector('.transactions-approved-table-wrap')?.scrollWidth>0}}");
  assert(!readability.nowrap&&!readability.ellipsis&&readability.scroll,'desktop transaction text cells wrap instead of ellipsis or clipping');

  console.log('Transactions QA: large-data mutation latency remains interactive');
  await clickAria('Γρήγορη κίνηση');await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'large-data Quick Entry');
  await clickText('.generic-kind-grid button','Έξοδο');
  await setInput('.quick-modal input[inputmode="decimal"]','1.23');
  await setInput('.quick-modal input[placeholder="Σύντομη περιγραφή μόνο αν χρειάζεται"]','Large dataset mutation latency target');
  assert(await c.call("function(){globalThis.__myfinhubLargeMutationStarted=performance.now();const button=[...document.querySelectorAll('.quick-modal footer button')].find(node=>(node.textContent||'').includes('Καταχώριση'));button?.click();return Boolean(button)}"),'large-data mutation submit exists');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'large-data mutation completion');
  const mutationLatency=await c.call("function(){return performance.now()-Number(globalThis.__myfinhubLargeMutationStarted||performance.now())}");
  assert(mutationLatency<2000,`large-data mutation remains interactive (<2s, observed ${Math.round(mutationLatency)}ms)`);
  await setInput('.transaction-searchbar input','Large dataset mutation latency target');
  await waitFor("function(){const rows=document.querySelectorAll('.transactions-approved-table tbody .transaction-row');return rows.length===1&&(rows[0].textContent||'').includes('Large dataset mutation latency target')}",'large-data mutation visible after save');
  await setInput('.transaction-searchbar input','');
  await waitFor("function(){return document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length>=20}",'large dataset continuous list restored after mutation');

  assert(await c.call("function(){return !document.querySelector('.transactions-pagination,.mobile-transaction-pagination,.transactions-page-size')}"),'legacy page controls remain absent after mutation');
  await setInput('.transaction-searchbar input','Large dataset unique search target');await waitFor("function(){const rows=document.querySelectorAll('.transactions-approved-table tbody .transaction-row');return rows.length===1&&(rows[0].textContent||'').includes('Large dataset unique search target')}",'large dataset unique search');
  const largeSearch=await c.call("function(){return {visible:document.querySelectorAll('.transactions-approved-table tbody .transaction-row').length,mobile:document.querySelectorAll('.mobile-transaction-row').length,footer:document.querySelector('.transactions-ledger-footer')?.textContent||''}}");
  assert(largeSearch.visible===1&&largeSearch.footer.includes('από 1'),'large dataset search collapses deterministically to one row');
  await viewport(375,812);await sleep(160);
  const largeMobile=await c.call("function(){return {rows:document.querySelectorAll('.mobile-transaction-row').length,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(largeMobile.rows===1&&!largeMobile.overflow,'large dataset filtered result remains bounded and readable on mobile');

  console.log('Transactions QA: large recurring/planning/budget/rule/history boundaries');
  await navigatePage('recurring','Πάγια',1280,900);
  const largeRecurring=await c.call("function(){return {rows:document.querySelectorAll('.recurring-workspace-table tr[data-recurring-status=\"active\"]').length,more:Boolean(document.querySelector('.desktop-recurring-more')),nodes:document.querySelectorAll('*').length,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(largeRecurring.rows===24&&largeRecurring.more&&largeRecurring.nodes<5000&&!largeRecurring.overflow,'desktop recurring keeps a bounded first page and progressive disclosure');
  await viewport(375,812);await sleep(120);
  const largeRecurringMobile=await c.call("function(){return {rows:document.querySelectorAll('.mobile-recurring-row').length,more:Boolean(document.querySelector('.mobile-recurring-more')),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(largeRecurringMobile.rows===12&&largeRecurringMobile.more&&!largeRecurringMobile.overflow,'mobile recurring keeps the existing 12-row progressive disclosure');

  await navigatePage('planning','Προγραμματισμός',1280,900);
  const largePlanning=await c.call("function(){return {rows:document.querySelectorAll('.planning-approved-table [data-planning-row]').length,more:Boolean(document.querySelector('.planning-approved-scheduled-more')),mobileRows:document.querySelectorAll('.scheduled-row').length,nodes:document.querySelectorAll('*').length,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(largePlanning.rows===24&&largePlanning.more&&largePlanning.nodes<5000&&!largePlanning.overflow,'desktop planning bounds scheduled rows while preserving progressive disclosure');

  await navigatePage('reports','Αναφορές',1280,900);
  const largeReports=await c.call("function(){const budgets=document.querySelectorAll('.budget-setting-row').length;const more=Boolean(document.querySelector('.budget-settings-more'));const svgNodes=[...document.querySelectorAll('.report-chart-frame svg')].reduce((sum,svg)=>sum+svg.querySelectorAll('*').length,0);return {budgets,more,svgNodes,nodes:document.querySelectorAll('*').length,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(largeReports.budgets===24&&largeReports.more&&largeReports.svgNodes<1500&&largeReports.nodes<5000&&!largeReports.overflow,'large Reports bounds budget DOM while keeping charts contained');
  assert(await c.call("function(){const button=document.querySelector('button[aria-label=\"Ιστορικό αλλαγών\"]');button?.click();return Boolean(button)}"),'large history dialog opens');
  await waitFor("function(){return document.querySelectorAll('.command-results [role=listitem]').length===100}",'100-point bounded history');
  const historyState=await c.call("function(){const dialog=document.querySelector('.change-history-dialog');const rows=dialog?.querySelectorAll('.command-results [role=listitem]')||[];const results=dialog?.querySelector('.command-results');const bounds=dialog?.getBoundingClientRect();return {rows:rows.length,text:dialog?.querySelector('.command-result-meta')?.textContent||'',scrollable:Boolean(results&&results.scrollHeight>results.clientHeight),contained:Boolean(bounds&&bounds.left>=-1&&bounds.right<=innerWidth+1&&bounds.top>=-1&&bounds.bottom<=innerHeight+1),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  // The server stores snapshot points, not a chronological audit of Undo clicks.
  // Keep all 100 available points, bounded within the scrollable History modal.
  assert(historyState.rows===100&&historyState.text.includes('100 αποθηκευμένα σημεία')&&historyState.scrollable&&historyState.contained&&!historyState.overflow,`durable history retains all 100 snapshot points inside bounded modal: ${JSON.stringify(historyState)}`);
  await shot('transactions-large-history-100-snapshots');
  await c.call("function(){document.querySelector('button[aria-label=\"Κλείσιμο ιστορικού\"]')?.click();return true}");

  await navigatePage('settings','Ρυθμίσεις',1280,900);
  assert(await c.call("function(){const button=[...document.querySelectorAll('.settings-tablist button')].find(item=>(item.textContent||'').trim()==='Κανόνες');button?.click();return Boolean(button)}"),'large Rules settings tab opens');
  await waitFor("function(){return document.querySelectorAll('.rule-settings-list>article').length===24}",'bounded large rule list');
  const largeRules=await c.call("function(){return {rows:document.querySelectorAll('.rule-settings-list>article').length,more:Boolean(document.querySelector('.rule-settings-more')),nodes:document.querySelectorAll('*').length,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");
  assert(largeRules.rows===24&&largeRules.more&&largeRules.nodes<5000&&!largeRules.overflow,'large transaction-rule management uses progressive disclosure');
  const heap=await c.send('Runtime.getHeapUsage');
  assert(Number(heap.usedSize)<256*1024*1024,`large-data QA keeps renderer heap below 256 MiB (used ${Math.round(Number(heap.usedSize)/1024/1024)} MiB)`);

  console.log('Transactions QA: empty state');
  await navigate(`${baseUrl}?page=transactions&state=empty`,1280,900);
  const empty=await c.call("function(){return {state:(document.querySelector('.transaction-empty-state')?.textContent||'').trim(),desktopRows:document.querySelectorAll('.transaction-semantic-table tbody .transaction-row').length,mobileRows:document.querySelectorAll('.mobile-transaction-row').length,expense:document.querySelector('.transactions-summary-card.expense strong')?.textContent?.trim()||'',net:document.querySelector('.transactions-summary-card.net strong')?.textContent?.trim()||'',expenseNeutral:document.querySelector('.transactions-summary-card.expense strong')?.classList.contains('neutral'),netNeutral:document.querySelector('.transactions-summary-card.net strong')?.classList.contains('neutral')}}");assert(empty.state.includes('Δεν υπάρχουν συναλλαγές σε αυτή την περίοδο')&&empty.desktopRows===0&&empty.mobileRows===0,'empty state replaces empty transaction structures');assert(empty.expense.startsWith('0,00')&&empty.net.startsWith('0,00')&&empty.expenseNeutral&&empty.netNeutral,'empty EUR finance summary displays neutral zero instead of false debit/credit sign');await shot('transactions-empty-desktop');

  console.log('Transactions QA: explicit grouped purchase and credit history');
  await clickAria('Γρήγορη κίνηση');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'group Quick Entry');
  await setInput('.quick-modal input[data-autofocus="true"]','5');
  await chooseOwned('Πλήρωσα για άλλον','Άμεση εξυπηρέτηση');
  await setAriaInput('Ποσό για άλλον','2.50');
  assert(await c.call("function(){return [...document.querySelectorAll('.quick-modal [role=status]')].some(node=>(node.textContent||'').includes('2,50')&&(node.textContent||'').includes('δεν δημιουργεί οφειλή'))}"),'shared purchase preview separates own expense and pass-through');
  await waitFor("function(){const modal=document.querySelector('.generic-quick-modal');return Boolean(modal&&Number(getComputedStyle(modal).opacity)>=.999&&Number(getComputedStyle(modal.closest('.modal-backdrop')).opacity)>=.999)}",'settled grouped Quick Entry');
  await shot('transactions-shared-purchase-entry-desktop');
  for(const [width,height,name] of [[834,1112,'tablet'],[375,812,'mobile'],[320,780,'narrow']]){
    await viewport(width,height);
    await sleep(180);
    await scrollTo('.quick-modal .logic-note[role=status]');
    assert(await c.call("function(){const modal=document.querySelector('.quick-modal'),preview=modal?.querySelector('.logic-note[role=status]');const fields=[...(modal?.querySelectorAll('input[aria-label=\"Ποσό για άλλον\"],input[aria-label=\"Λογαριασμός άμεσης επιστροφής\"],input[aria-label=\"Πλήρωσα για άλλον\"]')||[])];return Boolean(modal&&preview&&fields.length===3&&modal.scrollWidth<=modal.clientWidth+2&&preview.scrollWidth<=preview.clientWidth+1&&fields.every(input=>{const rect=input.getBoundingClientRect();return rect.width>0&&rect.left>=-1&&rect.right<=innerWidth+1})&&preview.textContent.includes('2,50')&&preview.textContent.includes('δεν δημιουργεί οφειλή'))}"),name+' grouped entry controls and personal-share preview are contained');
    assert(await c.call("function(){const fields=[...document.querySelectorAll('.generic-quick-modal .quick-field')].filter(field=>field.querySelector('input[aria-label=\\\"Κατανομή προσωπικού εξόδου\\\"],input[aria-label=\\\"Ειδική περίπτωση συναλλαγής\\\"]'));return fields.length===2&&fields.every(field=>{const label=field.firstElementChild,input=field.querySelector('input[role=combobox]');const box=field.getBoundingClientRect(),caption=label.getBoundingClientRect(),value=input.getBoundingClientRect(),style=getComputedStyle(input);const contentTop=value.top+parseFloat(style.borderTopWidth)+parseFloat(style.paddingTop);const contentBottom=value.bottom-parseFloat(style.borderBottomWidth)-parseFloat(style.paddingBottom);const lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.2;const textTop=contentTop+Math.max(0,(contentBottom-contentTop-lineHeight)/2);return field.dataset.filled==='true'&&input.value.length>0&&caption.bottom<=textTop+1&&caption.left>=box.left-1&&caption.right<=box.right+1})}"),name+' grouped select captions do not overlap selected values');
    assert(await c.call("function(){const input=document.querySelector('.quick-modal input[aria-label=\\\"Πλήρωσα για άλλον\\\"]');if(!input||input.value!=='Άμεση εξυπηρέτηση')return false;const style=getComputedStyle(input),ctx=document.createElement('canvas').getContext('2d');if(!ctx)return false;ctx.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;return ctx.measureText(input.value).width<=input.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)+1}"),name+' complete compact shared mode label fits selected control');
    await shot('transactions-shared-purchase-entry-'+name);
  }
  await viewport(1280,900);await sleep(180);
  await clickText('.quick-modal footer button','Καταχώριση');
  await waitFor("function(){return !document.querySelector('.quick-modal')&&document.querySelectorAll('.transactions-approved-table tr[data-transaction-kind=shared_settlement]').length===1}",'group saved once');
  const groupSelector='.transactions-approved-table tr[data-transaction-kind=shared_settlement]';
  const inspectGroup=()=>c.call("function(selector){const row=document.querySelector(selector);return {count:document.querySelectorAll('.transactions-approved-table tbody tr').length,id:row?.getAttribute('data-transaction-id'),amount:row?.querySelector('td.amount')?.textContent||'',text:row?.textContent||'',parts:row?.querySelectorAll('.transaction-split-part').length||0,expense:document.querySelector('.transactions-summary-card.expense strong')?.textContent||''}}",[groupSelector]);
  const firstGroup=await inspectGroup();
  assert(firstGroup.count===1&&firstGroup.amount.includes('5,00')&&firstGroup.expense.includes('2,50'),'gross and personal spending remain independent');
  const selectGroup=async()=>{
    assert(await c.call("function(selector){const row=document.querySelector(selector);if(!row||!row.getClientRects().length)return false;row.click();return true}",[groupSelector]),'group details reachable through visible row');
    await waitFor("function(){const panel=document.querySelector('.transactions-detail-actions');return Boolean(panel&&panel.getClientRects().length&&panel.querySelector('button.edit'))}",'visible group detail actions');
  };
  const desktopDetails='.transactions-detail-panel [data-shared-purchase-details]';
  const inspectGroupLayout=async(selector,label)=>{
    await waitFor("function(selector){const root=document.querySelector(selector);if(!root||root.querySelectorAll('.transaction-split-part').length!==4)return false;let opacity=1;for(let n=root;n;n=n.parentElement)opacity*=Number(getComputedStyle(n).opacity);return root.getClientRects().length>0&&opacity>=.98}",'settled four grouped audit details',[selector]);
    const layout=await c.call("function(selector){const root=document.querySelector(selector),parts=[...root.querySelectorAll('.transaction-split-part')];return {labels:parts.map(part=>part.firstElementChild.textContent),clear:parts.every(part=>{const [label,context,amount]=part.children,a=label.getBoundingClientRect(),b=context.getBoundingClientRect(),c=amount.getBoundingClientRect();return a.width>0&&b.width>0&&a.right<=c.left+1&&b.top>=Math.max(a.bottom,c.bottom)-1&&[label,context,amount].every(node=>node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1)}),contained:root.scrollWidth<=root.clientWidth+1&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+2}}",[selector]);
    assert(layout.labels.join('|')==='Συνολική πληρωμή|Προσωπικό έξοδο|Πληρωμή για άλλον|Άμεση επιστροφή (όχι έσοδο)'&&layout.clear&&layout.contained,label+' grouped audit labels and context are fully readable: '+JSON.stringify(layout));
  };
  assert(firstGroup.text.includes('Δικό μου:')&&firstGroup.parts===0,'desktop ledger remains compact with personal share');
  await selectGroup();
  await inspectGroupLayout(desktopDetails,'desktop');
  const desktopGroupToggle=desktopDetails+' .transaction-split-toggle';
  await assertDisclosureReference(desktopGroupToggle,true,'initial desktop group');
  await setDisclosure(desktopGroupToggle,false,'collapsed desktop group');
  await setDisclosure(desktopGroupToggle,true,'reopened desktop group');
  await inspectGroupLayout(desktopDetails,'desktop reopened');
  await shotElement('transactions-shared-purchase-desktop',desktopDetails);
  await viewport(834,1112);await sleep(180);
  await inspectGroupLayout(desktopDetails,'tablet');
  await shotElement('transactions-shared-purchase-tablet',desktopDetails);
  await viewport(375,812);await sleep(180);
  const mobileGroupToggle='[data-mobile-transaction-kind=shared_settlement] .transaction-split-toggle';
  await assertDisclosureReference(mobileGroupToggle,false,'initial mobile group');
  await setDisclosure(mobileGroupToggle,true,'expanded mobile group');
  await setDisclosure(mobileGroupToggle,false,'collapsed mobile group');
  await setDisclosure(mobileGroupToggle,true,'reopened mobile group');
  const mobileGroup='[data-mobile-transaction-kind=shared_settlement]';
  await inspectGroupLayout(mobileGroup,'375px mobile');
  await shotElement('transactions-shared-purchase-mobile',mobileGroup);
  await viewport(320,780);await sleep(180);
  await inspectGroupLayout(mobileGroup,'320px mobile');
  await shotElement('transactions-shared-purchase-narrow',mobileGroup);
  await viewport(1280,900);await sleep(180);
  await selectGroup();
  await clickText('.transactions-detail-actions button.edit','Επεξεργασία');
  await waitFor(`function(){return Boolean(document.querySelector('.quick-modal input[aria-label="Ποσό για άλλον"]'))}`,'group edit mode');
  await setInput('.quick-modal input[data-autofocus="true"]','6');
  await setAriaInput('Ποσό για άλλον','3');
  await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'group edit receipt');
  const edited=await inspectGroup();
  assert(edited.id===firstGroup.id&&edited.count===1&&edited.amount.includes('6,00')&&edited.expense.includes('3,00'),'group edit preserves identity and changes only its own share');
  await selectGroup();
  await clickText('.transactions-detail-actions button.delete','Διαγραφή');
  await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'group deletion confirmation');
  await clickText('.app-confirm-dialog[role=alertdialog] button','Διαγραφή');
  await waitFor("function(selector){return !document.querySelector(selector)}",'group deletion',[groupSelector]);
  await clickAria('Αναίρεση τελευταίας αλλαγής');
  await waitFor("function(selector){return Boolean(document.querySelector(selector))}",'group undo',[groupSelector]);
  assert((await inspectGroup()).id===firstGroup.id,'undo restores exact grouped identity');
  await clickAria('Επαναφορά τελευταίας αναιρεμένης αλλαγής');
  await waitFor("function(selector){return !document.querySelector(selector)}",'group redo',[groupSelector]);
  // Extend the same grouped editor; no second posting or independent save.
  await clickAria('Γρήγορη κίνηση');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'multi-category grouped Quick Entry');
  await setInput('.quick-modal input[data-autofocus="true"]','20');
  await chooseOwned('Πλήρωσα για άλλον','Άμεση εξυπηρέτηση');
  await setAriaInput('Ποσό για άλλον','5');
  await chooseOwned('Κατανομή προσωπικού εξόδου','Πολλές κατηγορίες');
  await setAriaInput('Περιγραφή μέρους 1','QA Food');
  await setAriaInput('Περιγραφή μέρους 2','QA Coffee');
  await setAriaInput('Ποσό μέρους 1','12');
  await setAriaInput('Ποσό μέρους 2','3');
  await clickText('.quick-modal footer button','Καταχώριση');
  await waitFor("function(){return !document.querySelector('.quick-modal')&&document.querySelectorAll('.transactions-approved-table tr[data-transaction-kind=shared_settlement]').length===1}",'multi-category group saved once');
  const splitGroup=await inspectGroup();
  assert(splitGroup.count===1&&splitGroup.amount.includes('20,00')&&splitGroup.expense.includes('15,00'),'grouped personal parts reconcile independently of neutral third-party share');
  await selectGroup();
  await waitFor("function(){const details=document.querySelector('.transactions-detail-panel [data-shared-purchase-details]');return details?.querySelectorAll('.transaction-split-part').length===6&&details.textContent.includes('QA Food')&&details.textContent.includes('QA Coffee')}",'all personal allocation audit rows');
  await shotElement('transactions-shared-split-desktop',desktopDetails);
  await clickText('.transactions-detail-actions button.edit','Επεξεργασία');
  await waitFor("function(){return document.querySelector('.quick-modal input[aria-label=\"Ποσό μέρους 1\"]')?.value.includes('12')}",'existing categorized personal allocations reopen');
  await setAriaInput('Ποσό μέρους 1','11');
  await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal .form-error'))}",'mismatched allocation rejected before write');
  await setAriaInput('Ποσό μέρους 2','4');
  await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'categorized personal allocation edit receipt');
  assert((await inspectGroup()).id===splitGroup.id&&(await inspectGroup()).expense.includes('15,00'),'split edit preserves root and personal total');

  for(const [width,height,label] of [[834,1112,'tablet'],[375,812,'mobile']]){
    await viewport(width,height);await sleep(180);
    const selector=width<=680?'[data-mobile-transaction-kind=shared_settlement]':desktopDetails;
    if(width<=680)assert(await c.call(`function(){const b=document.querySelector('[data-mobile-transaction-kind=shared_settlement] .transaction-split-toggle');if(!b)return false;if(b.getAttribute('aria-expanded')!=='true')b.click();return true}`),'grouped split mobile disclosure');
    await waitFor(`function(selector){const root=document.querySelector(selector);return root?.querySelectorAll('.transaction-split-part').length===6&&root.textContent.includes('QA Food')&&root.textContent.includes('QA Coffee')}`,'all six grouped allocation rows '+label,[selector]);
    await shotElement('transactions-shared-split-'+label,selector);
  }
  assert(await c.call("function(){const b=document.querySelector('#main-workspace .privacy-toggle');b?.click();return Boolean(b)}"),'grouped split shared privacy mask');
  await waitFor(`function(){const root=document.querySelector('[data-mobile-transaction-kind=shared_settlement] [data-shared-purchase-details]');const values=[...(root?.querySelectorAll('.transaction-split-part b')||[])];return values.length===6&&values.every(node=>node.textContent.includes('••••••'))}`,'grouped split masks all six amounts');
  await shotElement('transactions-shared-split-masked-mobile','[data-mobile-transaction-kind=shared_settlement]');
  assert(await c.call("function(){const b=document.querySelector('#main-workspace .privacy-toggle');b?.click();return Boolean(b)}"),'restore explicit reveal after grouped split mask');
  await viewport(1280,900);await sleep(180);await selectGroup();
  const groupMode=mode=>c.call(`function(mode){const url=new URL(location.href);if(mode)url.searchParams.set('group-save',mode);else url.searchParams.delete('group-save');history.replaceState(history.state,'',url.href);return true}`,[mode]);
  const groupCounters=()=>c.call("function(){return {attempts:Number(document.documentElement.dataset.qaGroupedAttempts||0),writes:Number(document.documentElement.dataset.qaGroupedWrites||0)}}");
  await clickText('.transactions-detail-actions button.edit','Επεξεργασία');
  await waitFor("function(){return !!document.querySelector('.quick-modal')}",'grouped split receipt editor');
  await setAriaInput('Ποσό μέρους 1','10');await setAriaInput('Ποσό μέρους 2','5');
  const groupBefore=await groupCounters();
  const groupSubmit=()=>c.call("function(){const b=document.querySelector('.quick-modal footer button.save-button');b?.click();b?.click();return Boolean(b)}");
  await groupMode('conflict');assert(await groupSubmit(),'grouped split conflict submit');
  await waitFor("function(){return !!document.querySelector('.quick-modal .form-error')&&!document.querySelector('.quick-modal footer button.save-button')?.disabled}",'definite grouped conflict preserves retry');
  let counters=await groupCounters();assert(counters.attempts===groupBefore.attempts+1&&counters.writes===groupBefore.writes,'grouped conflict causes no posting');
  await groupMode('pending');assert(await groupSubmit(),'grouped split pending submit');
  await waitFor("function(){return typeof globalThis.__myfinhubQaReleaseGroup==='function'&&document.querySelector('.quick-modal footer button.save-button')?.disabled===true}",'single grouped pending receipt');
  counters=await groupCounters();assert(counters.attempts===groupBefore.attempts+2&&counters.writes===groupBefore.writes,'pending grouped operation cannot double-submit');
  await c.call("function(){globalThis.__myfinhubQaReleaseGroup();delete globalThis.__myfinhubQaReleaseGroup;return true}");
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'grouped split durable receipt');
  counters=await groupCounters();assert(counters.writes===groupBefore.writes+1&&(await inspectGroup()).id===splitGroup.id,'grouped split commits once with stable root identity');
  await groupMode('');await selectGroup();
  await clickText('.transactions-detail-actions button.delete','Διαγραφή');
  await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'grouped split delete confirmation');
  await clickText('.app-confirm-dialog[role=alertdialog] button','Διαγραφή');
  await waitFor("function(selector){return !document.querySelector(selector)}",'grouped split deletion',[groupSelector]);
  await clickAria('Αναίρεση τελευταίας αλλαγής');
  await waitFor("function(selector){return Boolean(document.querySelector(selector))}",'grouped split deletion undo',[groupSelector]);
  await selectGroup();
  await waitFor("function(){return document.querySelector('.transactions-detail-panel [data-shared-purchase-details]')?.querySelectorAll('.transaction-split-part').length===6}",'undo restores both categorized parts and entire group');
  await clickAria('Επαναφορά τελευταίας αναιρεμένης αλλαγής');
  await waitFor("function(selector){return !document.querySelector(selector)}",'grouped split deletion redo',[groupSelector]);
  await clickAria('Αναίρεση τελευταίας αλλαγής');
  await waitFor("function(selector){return Boolean(document.querySelector(selector))}",'grouped split final undo',[groupSelector]);
  await selectGroup();await clickText('.transactions-detail-actions button.edit','Επεξεργασία');
  await waitFor("function(){return !!document.querySelector('.quick-modal')}",'grouped split ambiguous editor');
  await setAriaInput('Ποσό μέρους 1','9');await setAriaInput('Ποσό μέρους 2','6');
  await groupMode('uncertain');const uncertainBefore=await groupCounters();assert(await groupSubmit(),'ambiguous grouped split submit');
  await waitFor("function(){return document.querySelector('.quick-modal .form-error')?.textContent.includes('Μην την καταχωρίσεις ξανά')&&document.querySelector('.quick-modal footer button.save-button')?.disabled===true}",'ambiguous grouped receipt prevents replay');
  counters=await groupCounters();assert(counters.attempts===uncertainBefore.attempts+1&&counters.writes===uncertainBefore.writes+1&&(await inspectGroup()).id===splitGroup.id,'ambiguous grouped response leaves one unchanged root identity');
  await shot('transactions-shared-split-receipt-unverified');

  await navigate(`${baseUrl}?page=transactions`,1280,900);
  await setInput('.transaction-searchbar input','Ακουστικά');
  await waitFor("function(){return document.querySelectorAll('.transactions-approved-table tr[data-transaction-id=evt-card]').length===1}",'canonical credit purchase searchable');
  assert(await c.call("function(){const row=document.querySelector('.transactions-approved-table tr[data-transaction-id=evt-card]');if(!row)return false;row.click();return true}"),'credit history detail opens');
  await waitFor("function(){return document.querySelector('.transactions-detail-hero b')?.textContent==='Ακουστικά'}",'exact card purchase selected');
  assert(await c.call("function(){const actions=document.querySelector('.transactions-detail-actions');return Boolean(actions&&[...actions.querySelectorAll('button')].some(button=>button.getClientRects().length&&button.textContent.includes('Στην πιστωτική'))&&!actions.querySelector('button.edit,button.delete'))}"),'card mutation remains in its credit workspace');
  await shot('transactions-credit-history-desktop');

  console.log('Transactions QA: selected-account running balances through edits, history, mobile and privacy');
  await navigate(`${baseUrl}?page=transactions&state=running-balance`,1280,900);
  const balanceState=()=>c.call(`function(){const read=id=>{const row=[...document.querySelectorAll('[data-transaction-id="'+id+'"]')].find(node=>node.getClientRects().length&&node.querySelector('[data-running-balance]'));const cell=row?.querySelector('[data-running-balance]');return cell?{account:cell.getAttribute('data-balance-account'),text:(cell.textContent||'').replace(/\\s/g,'')}:null};return {transfer:read('qa-balance-a'),purchase:read('qa-balance-b'),fee:read('qa-balance-c')}}`);
  let balances=await balanceState();
  assert(balances.transfer?.account==='piraeus-payroll'&&balances.transfer.text==='180,00€'&&balances.purchase?.text==='117,99€'&&balances.fee?.text==='177,00€','default deterministic account and exact after-event cents: '+JSON.stringify(balances));
  await chooseOwned('Φίλτρο λογαριασμού','Μετρητά');
  balances=await balanceState();
  assert(balances.transfer?.account==='cash'&&balances.transfer.text==='120,00€'&&balances.purchase?.text==='117,99€'&&!balances.fee,'selected cash account chooses the other transfer leg');
  assert(await c.call(`function(){const row=document.querySelector('.transactions-approved-table tr[data-transaction-id="qa-balance-b"]');row?.click();return Boolean(row)}`),'running balance detail reachable');
  await waitFor(`function(){const cell=document.querySelector('.transactions-detail-panel [data-running-balance]');return cell?.getAttribute('data-balance-account')==='cash'&&(cell.textContent||'').includes('117,99')}`,'running balance detail matches selected account');
  await clickText('.transactions-detail-actions button.edit','Επεξεργασία');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'running balance purchase editor');
  await setInput('.quick-modal input[data-autofocus="true"]','4.01');
  await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'running balance edit receipt');
  assert((await balanceState()).purchase?.text==='115,99€','edit recomputes balance without changing transfer amount');
  await clickAria('Αναίρεση τελευταίας αλλαγής');
  await waitFor(`function(){return (document.querySelector('.transactions-approved-table tr[data-transaction-id="qa-balance-b"] [data-running-balance]')?.textContent||'').includes('117,99')}`,'running balance undo');
  await clickAria('Επαναφορά τελευταίας αναιρεμένης αλλαγής');
  await waitFor(`function(){return (document.querySelector('.transactions-approved-table tr[data-transaction-id="qa-balance-b"] [data-running-balance]')?.textContent||'').includes('115,99')}`,'running balance redo');
  await clickAria('Αναίρεση τελευταίας αλλαγής');
  await waitFor(`function(){return (document.querySelector('.transactions-approved-table tr[data-transaction-id="qa-balance-b"] [data-running-balance]')?.textContent||'').includes('117,99')}`,'running balance final undo');
  assert(await c.call(`function(){const row=document.querySelector('.transactions-approved-table tr[data-transaction-id="qa-balance-b"]');row?.click();return Boolean(row)}`),'running balance deletion target reachable');
  await clickText('.transactions-detail-actions button.delete','Διαγραφή');
  await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'running balance deletion confirmation');
  await clickText('.app-confirm-dialog[role=alertdialog] button','Διαγραφή');
  await waitFor(`function(){return !document.querySelector('.transactions-approved-table tr[data-transaction-id="qa-balance-b"]')}`,'running balance purchase deleted');
  balances=await balanceState();assert(balances.transfer?.text==='120,00€'&&!balances.purchase,'deletion preserves earlier transfer balance');
  await clickAria('Αναίρεση τελευταίας αλλαγής');
  await waitFor(`function(){return (document.querySelector('.transactions-approved-table tr[data-transaction-id="qa-balance-b"] [data-running-balance]')?.textContent||'').includes('117,99')}`,'running balance deletion undo');
  const captureRunningBalance=async(name,selector)=>{
    await scrollTo(selector);
    await waitFor("function(selector){const row=document.querySelector(selector);if(!row||!row.getClientRects().length||!row.querySelector('[data-running-balance]'))return false;let opacity=1;for(let n=row;n;n=n.parentElement)opacity*=Number(getComputedStyle(n).opacity);return opacity>=.98}",'painted running balance row',[selector]);
    const before=await balanceState();
    await c.call(settleTransactionCapture.toString());
    try{
      assert(JSON.stringify(await balanceState())===JSON.stringify(before),'running balance screenshot preserves exact live account values');
      await shotElement(name,selector);
    }finally{await c.call(releaseTransactionCapture.toString())}
  };
  await captureRunningBalance('transactions-running-balance-desktop','.transactions-approved-table tr[data-transaction-id="qa-balance-a"]');
  for(const [width,height,label] of [[834,1112,'tablet'],[375,812,'mobile']]){
    await viewport(width,height);await sleep(180);balances=await balanceState();
    assert(balances.transfer?.account==='cash'&&balances.transfer.text.includes('120,00€')&&balances.purchase?.text.includes('117,99€'),'selected account running balance survives responsive '+label);
    const selector=width<=680?'[data-mobile-transaction-kind=transfer][data-transaction-id="qa-balance-a"]':'.transactions-approved-table tr[data-transaction-id="qa-balance-a"]';
    await captureRunningBalance('transactions-running-balance-'+label,selector);
  }
  assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');button?.click();return Boolean(button)}"),'mask running balances on mobile');
  await waitFor(`function(){const cells=[...document.querySelectorAll('.mobile-transaction-list [data-running-balance]')];return cells.length===2&&cells.every(cell=>cell.textContent.includes('••••••'))}`,'masked mobile running balances');
  await captureRunningBalance('transactions-running-balance-masked','[data-mobile-transaction-kind=transfer][data-transaction-id="qa-balance-a"]');
  assert(stressFailures.length===0,'long-account geometry failures:\n'+stressFailures.join('\n'));
  console.log('Transactions scanability rendered QA passed.');
}finally{c?.close();child.kill('SIGTERM')}
