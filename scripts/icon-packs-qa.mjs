import { inspectIconPresentation } from './icon-presentation-check.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'visual-qa/icons';
mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for icon packs QA.');
const port=9262;
const profile='/tmp/myfinhub-icon-packs-qa-chrome';
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<100;i+=1){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map();this.listeners=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result);return}for(const fn of this.listeners.get(message.method)||[])fn(message.params)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  on(method,fn){const list=this.listeners.get(method)||[];list.push(fn);this.listeners.set(method,list)}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
const assert=(value,message)=>{if(!value)throw new Error(`Icon packs QA assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const url=new URL(baseUrl);url.searchParams.set('page','settings');
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url.href)}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');
  const runtimeErrors=[];const failedRequests=[];
  c.on('Runtime.exceptionThrown',params=>runtimeErrors.push(params.exceptionDetails?.text||'runtime exception'));
  c.on('Network.loadingFailed',params=>{if(!params.canceled&&params.errorText!=='net::ERR_ABORTED')failedRequests.push(`${params.errorText||'network failure'} [${params.type||'unknown'}]`)});
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i+=1){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const clickText=async(selector,text)=>{const ok=await c.call("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>(item.textContent||'').trim().includes(text));node?.click();return Boolean(node)}",[selector,text]);assert(ok,`missing clickable ${text}`);await sleep(120)};
  const screenshot=async name=>{const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};
  const noOverflow=async label=>{const value=await c.call("function(){return Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}");assert(value<=1,`${label} horizontal overflow ${value}px`)};

  await waitFor("function(){return Boolean(document.querySelector('.settings-tablist'))}",'settings tabs');
  await clickText('.settings-tablist button','Εικονίδια');
  await waitFor("function(){return Boolean(document.querySelector('.settings-icons-only .category-icon-assignment-workspace .category-icon-library'))}",'icons workspace');

  const packs=await c.call("function(){return [...document.querySelectorAll('.settings-icons-only .category-icon-pack-switcher-global button')].map(button=>({name:(button.querySelector('b')?.textContent||'').trim(),license:(button.querySelector('small')?.textContent||'').trim(),pressed:button.getAttribute('aria-pressed'),preview:[...button.querySelectorAll('[data-icon-pack]')].map(node=>node.getAttribute('data-icon-pack'))}))}");
  assert(packs.length===5,`expected five icon packs, got ${packs.length}`);
  assert(JSON.stringify(packs.map(item=>item.name))===JSON.stringify(['Lucide','Tabler Icons','Phosphor','Heroicons','Bootstrap Icons']),'pack order and labels');
  assert(packs[0].license.startsWith('ISC')&&packs.slice(1).every(item=>item.license.startsWith('MIT')),'pack licenses');
  const expectedCounts=['1.876','5.166','1.512','322','1.404'];
  assert(packs.every((item,index)=>item.license.includes(`${expectedCounts[index]} μοναδικά SVG`)),'five real and distinct full catalog counts are disclosed');
  const expectedPackIds=['lucide','tabler','phosphor','heroicons','bootstrap'];
  assert(packs.every((item,index)=>item.preview.length===3&&item.preview.every(pack=>pack===expectedPackIds[index])),'each library preview is rendered only by its own pack');
  assert(packs[0].pressed==='true'&&packs.slice(1).every(item=>item.pressed==='false'),'Lucide is the default global pack');
  await waitFor("function(){return document.querySelectorAll('.settings-icons-only .category-icon-unified-category').length>=4}",'dense category list below pack selector');
  await waitFor("function(){return document.querySelectorAll('.settings-icons-only .category-icon-unified-subrow').length>=4}",'dense subcategory rows');
  const targetLabel=await c.call("function(){const row=document.querySelector('.settings-icons-only .category-icon-unified-category .category-icon-unified-main');return (row?.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()}");
  assert(Boolean(targetLabel),'category target label exists');
  const rowState=label=>c.call("function(label){const rows=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category .category-icon-unified-main')];const row=rows.find(item=>(item.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()===label);const glyph=row?.querySelector('[data-icon-pack]');return row&&glyph?{pack:glyph.getAttribute('data-icon-pack'),key:glyph.getAttribute('data-category-icon'),text:row.textContent||'',color:getComputedStyle(glyph).color}:null}",[label]);
  const openRow=async label=>{const ok=await c.call("function(label){const rows=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category .category-icon-unified-main')];const row=rows.find(item=>(item.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()===label);row?.click();return Boolean(row)}",[label]);assert(ok,`category row ${label} opens`);await waitFor("function(){return Boolean(document.querySelector('.settings-icons-only [data-icon-selection-panel] .category-icon-picker'))}",'shared category icon picker')};
  const closeEditor=async()=>{const close=await c.call("function(){const button=document.querySelector('.settings-icons-only .category-icon-selection-close');button?.click();return Boolean(button)}");assert(close,'icon editor close');await waitFor("function(){return !document.querySelector('.settings-icons-only [data-icon-selection-panel]')}",'icon editor close')};

  const initial=await rowState(targetLabel);
  assert(initial?.pack==='lucide',`initial category preview should be Lucide: ${JSON.stringify(initial)}`);
  await noOverflow('icons desktop');
  await screenshot('icon-packs-desktop');

  await clickText('.settings-icons-only .category-icon-pack-switcher-global button','Phosphor');
  await waitFor("function(){const button=[...document.querySelectorAll('.settings-icons-only .category-icon-pack-switcher-global button')].find(item=>(item.querySelector('b')?.textContent||'').trim()==='Phosphor');return button?.getAttribute('aria-pressed')==='true'}",'Phosphor selected');
  await waitFor("function(){const glyphs=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-list [data-icon-pack]')];return glyphs.length>0&&glyphs.every(node=>node.getAttribute('data-icon-pack')==='phosphor')}",'taxonomy preview switches to Phosphor');
  const automaticPhosphor=await rowState(targetLabel);
  assert(automaticPhosphor?.pack==='phosphor'&&automaticPhosphor.text.includes('Phosphor · Αυτόματο'),`family switch must update row preview immediately: ${JSON.stringify(automaticPhosphor)}`);
  await screenshot('icon-family-phosphor-preview-desktop');

  // Prove that automatic semantic previews no longer collapse unrelated categories
  // onto the same fallback SVG, across every formerly-small icon family.
  const checkDistinctAuto=async pack=>{
    const labels=['Τρόφιμα','Υγεία','Καύσιμα','Αγορές'];
    await waitFor("function(pack){const all=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category > .category-icon-unified-main')];const wanted=['Τρόφιμα','Υγεία','Καύσιμα','Αγορές'];return wanted.every(label=>{const row=all.find(node=>(node.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()===label);const glyph=row?.querySelector('[data-category-icon]');return glyph?.getAttribute('data-category-icon')?.startsWith(pack+':icon/')&&glyph?.querySelector('use')?.getAttribute('href')?.startsWith('/icon-packs/'+pack+'.svg#i-');})}",`${pack} unique automatic defaults`,[pack]);
    const choices=await c.call("function(){const all=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category > .category-icon-unified-main')];return ['Τρόφιμα','Υγεία','Καύσιμα','Αγορές'].map(label=>{const row=all.find(node=>(node.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()===label);const glyph=row?.querySelector('[data-category-icon]');return {label,key:glyph?.getAttribute('data-category-icon'),href:glyph?.querySelector('use')?.getAttribute('href')};})}");
    assert(new Set(choices.map(item=>item.key)).size===choices.length,`${pack}: automatic categories reused same semantic icon: ${JSON.stringify(choices)}`);
    assert(new Set(choices.map(item=>item.href)).size===choices.length,`${pack}: automatic categories reused same SVG: ${JSON.stringify(choices)}`);
  };
  await checkDistinctAuto('phosphor');
  for(const [pack,label] of [['tabler','Tabler Icons'],['heroicons','Heroicons'],['bootstrap','Bootstrap Icons']]){
    await clickText('.settings-icons-only .category-icon-pack-switcher-global button',label);
    await checkDistinctAuto(pack);
    await screenshot(`icon-family-${pack}-distinct-desktop`);
  }
  await clickText('.settings-icons-only .category-icon-pack-switcher-global button','Phosphor');
  await checkDistinctAuto('phosphor');


  await openRow(targetLabel);
  assert(!(await c.call("function(){return Boolean(document.querySelector('.settings-icons-only [data-icon-selection-panel] .category-icon-pack-switcher'))}")),'shared picker does not repeat the pack selector');
  await waitFor("function(){return document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options [data-icon-pack]').length>0}",'finance-first Phosphor catalog loaded');
   const curated=await c.call("function(){return document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options [data-icon-pack]').length}");
   assert(curated>0&&curated<=48,`finance-first picker defaults to at most 48 curated options (found ${curated})`);
   await clickText('.settings-icons-only [data-icon-selection-panel] .category-icon-catalog-view button','Όλα τα εικονίδια');
   await waitFor("function(){return document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options [data-icon-pack]').length===96}",'full Phosphor catalog is opt-in');
  const optionPacks=await c.call("function(){return [...document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options [data-icon-pack]')].map(node=>node.getAttribute('data-icon-pack'))}");
  assert(optionPacks.length===96&&optionPacks.every(pack=>pack==='phosphor'),'only 96 genuine Phosphor choices are mounted in page one');
  const atlasIds=await c.call("function(){return [...document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options svg use')].map(node=>node.getAttribute('href'))}");
  assert(atlasIds.length===96&&new Set(atlasIds).size===96&&atlasIds.every(href=>href?.startsWith('/icon-packs/phosphor.svg#i-')),'every Phosphor option references a different local sprite symbol');
  const phosphorChoice=await c.call("function(){const buttons=[...document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options .category-icon-option')];const button=buttons[1]||buttons[0];const key=button?.querySelector('[data-category-icon]')?.getAttribute('data-category-icon')||'';button?.click();return key}");
  assert(Boolean(phosphorChoice),'a Phosphor picker option can be selected');
  await waitFor("function(label){const rows=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category .category-icon-unified-main')];const row=rows.find(item=>(item.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()===label);return Boolean(row&&(row.textContent||'').includes('Phosphor · Προσαρμοσμένο'))}",'Phosphor selection stored',[targetLabel]);

  const colorSet=await c.call("function(){const swatches=[...document.querySelectorAll('.settings-icons-only .category-icon-color-controls .color-swatch')];const button=swatches[4]||swatches[0];button?.click();return button?.getAttribute('aria-label')||''}");
  assert(Boolean(colorSet),'color preset is selectable');
  const colored=await rowState(targetLabel);
  assert(colored&&colored.color!=='rgb(0, 0, 0)'&&colored.text.includes('χρώμα'),`selected color must update list preview: ${JSON.stringify(colored)}`);
  await screenshot('icon-phosphor-custom-color-desktop');
  await closeEditor();

  await clickText('.settings-icons-only .category-icon-pack-switcher-global button','Lucide');
  await waitFor("function(){const glyphs=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-list [data-icon-pack]')];return glyphs.length>0&&glyphs.every(node=>node.getAttribute('data-icon-pack')==='lucide')}",'taxonomy preview switches back to Lucide');
  await openRow(targetLabel);
  // The category list can switch to Lucide before the asynchronous native
  // catalog has populated the picker. Never click a stale/empty first frame:
  // require all 96 real Lucide SVG options, not just the picker shell.
   await waitFor("function(){return document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options [data-icon-pack]').length>0}",'finance-first Lucide catalog loaded');
   await clickText('.settings-icons-only [data-icon-selection-panel] .category-icon-catalog-view button','Όλα τα εικονίδια');
  await waitFor("function(){const picker=document.querySelector('.settings-icons-only [data-icon-selection-panel] .category-icon-picker');const choices=[...picker?.querySelectorAll('.category-icon-options .category-icon-option')||[]];return choices.length===96&&choices.every(button=>{const glyph=button.querySelector('[data-category-icon]');return glyph?.getAttribute('data-icon-pack')==='lucide'&&glyph?.getAttribute('data-category-icon')?.startsWith('lucide:icon/')&&glyph?.querySelector('use')?.getAttribute('href')?.startsWith('/icon-packs/lucide.svg#i-')})}",'native Lucide catalog loaded after family switch');
  const lucideChoice=await c.call("function(){const buttons=[...document.querySelectorAll('.settings-icons-only [data-icon-selection-panel] .category-icon-options .category-icon-option')];const button=buttons[2]||buttons[0];const key=button?.querySelector('[data-category-icon]')?.getAttribute('data-category-icon')||'';button?.click();return key}");
  assert(Boolean(lucideChoice)&&lucideChoice!==phosphorChoice,`Lucide can keep a distinct selection from Phosphor: selected ${lucideChoice||'<none>'}, prior ${phosphorChoice}`);
  await waitFor("function(label,key){const rows=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category .category-icon-unified-main')];const row=rows.find(item=>(item.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()===label);return Boolean(row&&(row.textContent||'').includes('Lucide · Προσαρμοσμένο')&&row.querySelector('[data-category-icon]')?.getAttribute('data-category-icon')===key)}",'Lucide choice stored independently',[targetLabel,lucideChoice]);
  await closeEditor();

  await clickText('.settings-icons-only .category-icon-pack-switcher-global button','Phosphor');
  await waitFor("function(){const glyphs=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-list [data-icon-pack]')];return glyphs.length>0&&glyphs.every(node=>node.getAttribute('data-icon-pack')==='phosphor')}",'Phosphor restored');
  const restored=await rowState(targetLabel);
  assert(restored?.key===phosphorChoice,`switching back must restore the previous Phosphor choice: expected ${phosphorChoice}, got ${JSON.stringify(restored)}`);
  assert(restored?.text.includes('χρώμα'),'category color remains independent of family switch');
  await screenshot('icon-phosphor-choice-restored-desktop');

  await clickText('.sidebar nav button','Dashboard');
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Οι λογαριασμοί μου')}",'Dashboard after icon auto-save');
  await clickText('.sidebar nav button','Ρυθμίσεις');
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'Settings after navigation');
  await clickText('.settings-tablist button','Εικονίδια');
  await waitFor("function(){const button=[...document.querySelectorAll('.settings-icons-only .category-icon-pack-switcher-global button')].find(item=>(item.querySelector('b')?.textContent||'').trim()==='Phosphor');return button?.getAttribute('aria-pressed')==='true'}",'persisted Phosphor family after navigation');
  const persisted=await rowState(targetLabel);
  assert(persisted?.key===phosphorChoice,`auto-saved pack choice must survive navigation: ${JSON.stringify(persisted)}`);
  assert(persisted?.text.includes('χρώμα'),'auto-saved category color survives navigation');

  assert(targetLabel==='Τρόφιμα',`fixture category expected Τρόφιμα, got ${targetLabel}`);
  await clickText('.sidebar nav button','Συναλλαγές');
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')}",'Transactions after icon auto-save');
  const searchSet=await c.call("function(){const input=document.querySelector('input[aria-label=\"Αναζήτηση συναλλαγών\"]');if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(input,'Freddo espresso');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}");
  assert(searchSet,'transaction search is available for icon adoption proof');
  await waitFor("function(){return [...document.querySelectorAll('[data-transaction-kind]')].some(row=>row.getClientRects().length>0&&(row.textContent||'').includes('Freddo espresso'))}",'Freddo transaction visible');
  const transactionVisual=await c.call("function(){const row=[...document.querySelectorAll('[data-transaction-kind]')].find(node=>node.getClientRects().length>0&&(node.textContent||'').includes('Freddo espresso'));const icon=row?.querySelector('.finance-icon');const glyph=icon?.querySelector('[data-icon-pack]');return icon&&glyph?{source:icon.getAttribute('data-icon-source'),key:icon.getAttribute('data-icon-key'),pack:glyph.getAttribute('data-icon-pack'),color:getComputedStyle(glyph).color}:null}");
  assert(transactionVisual?.source==='category-preference',`transaction should use persisted explicit category icon: ${JSON.stringify(transactionVisual)}`);
  assert(transactionVisual?.key===phosphorChoice&&transactionVisual?.pack==='phosphor',`transaction should render persisted Phosphor icon: ${JSON.stringify(transactionVisual)}`);
  assert(transactionVisual?.color===persisted?.color,`transaction should render persisted category color: settings ${persisted?.color}, transaction ${transactionVisual?.color}`);

  await clickText('.sidebar nav button','Ρυθμίσεις');
  await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'Settings after transaction icon proof');
  await clickText('.settings-tablist button','Εικονίδια');
  await waitFor("function(){return Boolean(document.querySelector('.settings-icons-only .category-icon-assignment-workspace'))}",'icons workspace restored');

  await c.send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await noOverflow('icons mobile');
  await openRow(targetLabel);
  const mobileGeometry=await c.call("function(){const panel=document.querySelector('.settings-icons-only [data-icon-selection-panel]');const r=panel?.getBoundingClientRect();const swatches=[...document.querySelectorAll('.settings-icons-only .category-icon-color-controls button')].map(node=>node.getBoundingClientRect());return r?{left:r.left,right:r.right,viewport:innerWidth,targets:swatches.map(x=>({w:x.width,h:x.height}))}:null}");
  assert(mobileGeometry&&mobileGeometry.left>=0&&mobileGeometry.right<=mobileGeometry.viewport+1,`mobile icon editor escapes viewport: ${JSON.stringify(mobileGeometry)}`);
  assert(mobileGeometry.targets.every(target=>target.h>=40),`mobile icon color targets too small: ${JSON.stringify(mobileGeometry.targets)}`);
  await screenshot('icon-family-color-mobile');

  console.log('Approved owner taxonomy: actual Greek glyph previews on desktop/mobile');
  const approvedUrl=new URL(url.href);approvedUrl.searchParams.set('state','approved-icon-taxonomy');
  await c.send('Page.navigate',{url:approvedUrl.href});
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await waitFor("function(){return Boolean(document.querySelector('.settings-tablist'))}",'approved taxonomy Settings');
  await clickText('.settings-tablist button','Εικονίδια');
  await waitFor("function(){return [...document.querySelectorAll('.settings-icons-only .category-icon-unified-main b')].some(el=>(el.textContent||'').trim()==='Ταξίδι')}",'approved Ταξίδι icon');
  const expectedApproved={
    'Ταξίδι':'lucide:icon/luggage',
    'Ψηφιακή υπηρεσία':'lucide:icon/repeat',
    'Χρηματοοικονομικά έξοδα':'lucide:icon/percent',
    'Μετακίνηση':'lucide:icon/bus',
    'Τόκος & Απόδοση':'lucide:icon/chart-line',
  };
  for(const [label,key] of Object.entries(expectedApproved)){
    const row=await rowState(label);
    assert(row?.key===key,'approved '+label+' expected '+key+' observed '+JSON.stringify(row));
  }
  const assertTaxonomyPresentation=async label=>{
    const icons=await c.call(inspectIconPresentation.toString(),['.category-icon-pack-preview .category-icon-glyph,.category-icon-unified-list .category-icon-glyph']);
    const labels=await c.call(inspectIconPresentation.toString(),['.category-icon-unified-copy>b,.category-icon-unified-state','label']);
    assert(icons.count>=20&&icons.failures.length===0,label+' square, contained and readable category glyphs: '+JSON.stringify(icons));
    assert(labels.count>=20&&labels.failures.length===0,label+' full taxonomy labels and selection states: '+JSON.stringify(labels));
    await noOverflow(label);
  };
  const light=await c.call("async function(){localStorage.setItem('myfinhub.theme','light');const theme=await import('/src/lib/theme.ts');theme.applyThemePreference('light');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}");
  assert(light==='light','approved taxonomy desktop capture uses Light');
  await assertTaxonomyPresentation('approved taxonomy desktop Light');
  await screenshot('approved-taxonomy-icons-desktop');
  await c.send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await noOverflow('approved taxonomy icons mobile');
  const travelInView=await c.call("function(){const row=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-category .category-icon-unified-main')].find(el=>(el.querySelector('.category-icon-unified-copy b')?.textContent||'').trim()==='Ταξίδι');row?.scrollIntoView({block:'center',inline:'nearest'});return Boolean(row)}");
  assert(travelInView,'approved mobile Travel row reachable');
  await screenshot('approved-taxonomy-icons-mobile-375');

  console.log('Approved owner icon picker QA: 320px dark, Greek search, ARIA and focus');
  const dark=await c.call("async function(){localStorage.setItem('myfinhub.theme','dark');const theme=await import('/src/lib/theme.ts');theme.applyThemePreference('dark');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}");
  assert(dark==='dark','dark theme must be active in 320px icon picker QA');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await assertTaxonomyPresentation('approved taxonomy desktop Dark');
  await c.call("function(){document.scrollingElement?.scrollTo(0,0);document.querySelector('.workspace')?.scrollTo(0,0);return true}");
  await new Promise(resolve=>setTimeout(resolve,100));
  await screenshot('approved-taxonomy-icons-desktop-dark');
  await c.send('Emulation.setDeviceMetricsOverride',{width:320,height:700,deviceScaleFactor:1,mobile:true});
  await openRow('Ταξίδι');
  const stress=await c.call("function(){const panel=document.querySelector('.settings-icons-only [data-icon-selection-panel]'),search=panel?.querySelector('input[aria-label=\"Αναζήτηση εικονιδίου\"]'),r=panel?.getBoundingClientRect(),labels=[...document.querySelectorAll('.settings-icons-only .category-icon-unified-main b')];search?.scrollIntoView({block:'center'});return {theme:document.documentElement.dataset.theme,within:Boolean(r&&r.left>=-1&&r.right<=innerWidth+1),inputAccessible:Boolean(search&&search.getAttribute('aria-label')==='Αναζήτηση εικονιδίου'),totalLabels:labels.length,options:[...panel?.querySelectorAll('.category-icon-option')||[]].filter(button=>button.getClientRects().length>0).every(button=>button.tagName==='BUTTON'&&button.getAttribute('aria-pressed')!==null),overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}");
  assert(stress.theme==='dark'&&stress.within&&stress.inputAccessible&&stress.totalLabels>=20&&stress.options&&stress.overflow<=1,'320px dark icon picker retains labels, ARIA and bounded geometry: '+JSON.stringify(stress));
  const focusSearch=await c.call("function(){const search=document.querySelector('.settings-icons-only [data-icon-selection-panel] input[aria-label=\"Αναζήτηση εικονιδίου\"]');search?.focus();return Boolean(search&&document.activeElement===search)}");
  assert(focusSearch,'320px picker search receives keyboard focus');
  await c.send('Input.insertText',{text:'σπίτι'});
  await waitFor("function(){const search=document.querySelector('.settings-icons-only [data-icon-selection-panel] input[aria-label=\"Αναζήτηση εικονιδίου\"]');return search?.value==='σπίτι'&&Boolean(document.querySelector('.settings-icons-only [data-icon-selection-panel] .category-icon-options [aria-pressed]'))}",'Greek icon search resolves with native selectable buttons');
  await noOverflow('approved 320px dark Greek icon picker');
  await screenshot('approved-taxonomy-icon-picker-dark-mobile-320');



  assert(runtimeErrors.length===0,`runtime exceptions: ${runtimeErrors.join(' | ')}`);
  assert(failedRequests.length===0,`network loading failures: ${failedRequests.join(' | ')}`);
  c.close();
  console.log('Icon packs rendered QA passed.');
}finally{child.kill('SIGTERM')}
