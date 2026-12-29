import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';
mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for Cards remediation QA.');
const port=9250;
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--user-data-dir=/tmp/myfinhub-cards-remediation-qa-chrome','--no-sandbox','--disable-gpu','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<80;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
const assert=(value,message)=>{if(!value)throw new Error(`Cards remediation QA assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  const viewport=async(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const navigate=async(state='')=>{const url=new URL(baseUrl);url.searchParams.set('page','cards');if(state)url.searchParams.set('state',state);await c.send('Page.navigate',{url:url.href});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Κάρτες')&&Boolean(document.querySelector('.cards-prototype-workspace'))}",'Cards page');await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='false'}",'Cards masked reload');assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');button?.click();return Boolean(button)}"),'explicit Cards reveal');await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='true'}",'Cards revealed');await sleep(100)};
  const shot=async name=>{const result=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(result.data,'base64'))};
  const state=()=>c.call(`function(){const workspace=document.querySelector('.cards-workspace'),grid=document.querySelector('.cards-grid'),columns=[...document.querySelectorAll('.cards-bank-column')],hint=document.querySelector('.cards-workspace-scroll-hint'),recent=document.querySelector('.cards-surrounding-recent-list'),card=document.querySelector('.prototype-payment-card'),reveal=card?.querySelector('.card-icon-reveal'),management=card?.querySelector('.card-icon-management'),controls=[...(card?.querySelectorAll('.card-toolbar .card-icon-btn')||[])],label=card?.querySelector('.card-field-label'),bankMeta=document.querySelector('.bank-column-title small'),kpi=[...document.querySelectorAll('.cards-surrounding-kpi')].find(node=>(node.textContent||'').includes('Τράπεζες με κάρτα')),root=getComputedStyle(document.documentElement);const rect=node=>{const r=node?.getBoundingClientRect();return r?{left:r.left,right:r.right,width:r.width,height:r.height}:null};const style=node=>node?getComputedStyle(node):null;return {columns:columns.length,columnWidths:columns.map(node=>rect(node)?.width||0),workspaceClient:workspace?.clientWidth||0,workspaceScroll:workspace?.scrollWidth||0,singleBank:workspace?.dataset.singleBank==='true',scrollLeft:workspace?.scrollLeft||0,hintVisible:Boolean(hint&&rect(hint)?.height),gridWidth:rect(grid)?.width||0,recentWidth:rect(recent)?.width||0,labelSize:parseFloat(style(label)?.fontSize||'0'),revealBg:style(reveal)?.backgroundColor||'',managementBg:style(management)?.backgroundColor||'',managementOpacity:parseFloat(style(management)?.opacity||'1'),toolbarIcons:controls.map(node=>({label:node.getAttribute('aria-label')||'',bg:style(node)?.backgroundColor||'',shadow:style(node)?.boxShadow||'',opacity:parseFloat(style(node)?.opacity||'0'),stroke:parseFloat(style(node.querySelector('svg'))?.strokeWidth||'0'),pseudo:getComputedStyle(node,'::before').content,pseudoDisplay:getComputedStyle(node,'::before').display,cssWidth:parseFloat(style(node)?.width||'0'),width:rect(node)?.width||0})),bankMetaColor:style(bankMeta)?.color||'',bankAddColor:style(document.querySelector('.bank-column-head .bank-add-btn'))?.color||'',bankAddBg:style(document.querySelector('.bank-column-head .bank-add-btn'))?.backgroundColor||'',bankAddAccent:document.querySelector('.bank-column-head .bank-add-btn')?.classList.contains('icon-button-accent')||false,accentColor:style(document.querySelector('.top-actions .icon-button-accent'))?.color||'',textSecondary:root.getPropertyValue('--text-secondary').trim(),kpiText:kpi?.textContent||'',addCard:[...document.querySelectorAll('.page-heading button')].some(node=>(node.textContent||'').includes('Προσθήκη κάρτας')),addBank:[...document.querySelectorAll('.page-heading button')].some(node=>(node.textContent||'').includes('Προσθήκη τράπεζας')),overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}`);

  const luminance=color=>{const channels=(color.match(/[\d.]+/g)||[]).slice(0,3).map(n=>Number(n)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return channels.length===3?.2126*channels[0]+.7152*channels[1]+.0722*channels[2]:NaN};
  const bankAccentReadable=current=>{const a=luminance(current.bankAddColor),b=luminance(current.bankAddBg);return current.bankAddAccent&&current.bankAddColor===current.accentColor&&(Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=3};
  console.log('Cards remediation QA: standard one-card domain state');
  await viewport(1440,1000);await navigate('');
  let current=await state();
  assert(current.columns===1,'provider registry does not create empty card-bank columns for the one-card fixture');
  assert(current.singleBank&&current.workspaceClient<=400&&current.workspaceScroll<=current.workspaceClient+1,
    'single represented bank uses a compact panel, not a full-width scrolling gallery: '+JSON.stringify(current));
  assert(current.kpiText.includes('1'),'Cards-domain bank KPI counts the represented bank');
  assert(current.addCard&&current.addBank,'both add-card and custom-bank management remain reachable');
  assert(current.labelSize>=10,'card VALID THRU and CVV microcopy stays readable');
  assert(bankAccentReadable(current),`desktop bank-add glyph must match shared accent and contrast: ${current.bankAddColor}`);
  assert(current.toolbarIcons.length===3&&current.toolbarIcons.some(icon=>icon.label.includes('Εμφάνιση στοιχείων'))&&current.toolbarIcons.some(icon=>icon.label.includes('Επεξεργασία κάρτας'))&&current.toolbarIcons.some(icon=>icon.label.includes('Αρχειοθέτηση κάρτας'))&&current.toolbarIcons.every(icon=>icon.bg==='rgba(0, 0, 0, 0)'&&icon.shadow==='none'&&icon.opacity>=.9&&icon.stroke>=2.3&&icon.width>=30&&icon.width<=41),'card icon controls retain the owner-approved uniform unboxed visual hierarchy');
  assert(current.recentWidth<=1121&&current.overflow<=1,'recent activity stays within controlled measure without page overflow');
  await shot('cards-remediation-one-card-1440');

  // A real pointer path (not a source-only handler assertion) must rotate the
  // live debit/prepaid card, settle on leave, and respect OS reduced motion.
  const tiltCard=async()=>{
    const rect=await c.call("function(){const r=document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost)')?.getBoundingClientRect();return r?{x:r.left,y:r.top,w:r.width,h:r.height}:null}");
    assert(rect&&rect.w>100&&rect.h>100,'debit card pointer tilt has visible geometry');
    await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:5,y:5});
    await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:rect.x+rect.w*.26,y:rect.y+rect.h*.32});
    await sleep(240);
    return c.call("function(){return document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost)')?.style.transform||''}");
  };
  const tiltedDebit=await tiltCard();
  assert(/rotateY\(-?\d+(?:\.\d+)?deg\)/.test(tiltedDebit)&&!tiltedDebit.includes('rotateY(0deg)'),`debit pointer motion visibly rotates card: ${tiltedDebit}`);
  await shot('cards-remediation-debit-mouse-tilt');
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:5,y:5});
  await sleep(240);
  const debitRest=await c.call("function(){return document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost)')?.style.transform||''}");
  assert(debitRest==='perspective(1000px) rotateY(0deg) rotateX(0deg)',`debit pointer leave settles card: ${debitRest}`);
  await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await navigate('');
  const debitReduced=await tiltCard();
  assert(!debitReduced||debitReduced==='perspective(1000px) rotateY(0deg) rotateX(0deg)',`debit OS reduced motion suppresses tilt: ${debitReduced}`);
  await c.send('Emulation.setEmulatedMedia',{features:[]});
  await navigate('');

  // The shared canonical mobile host adds a decorative ::before box to some
  // controls. Debit/prepaid Eye/Pencil/Archive explicitly use plain glyphs.
  console.log('Cards remediation QA: unboxed toolbar at true mobile widths');
  for(const width of [320,375,412]){
    await viewport(width,812);await navigate('');current=await state();
    assert(current.singleBank&&current.workspaceScroll<=current.workspaceClient+1,
      `${width}px one-bank Cards needs no native horizontal gallery scrollbar: ${JSON.stringify(current)}`);
    assert(current.toolbarIcons.length===3&&current.toolbarIcons.every(icon=>icon.bg==='rgba(0, 0, 0, 0)'&&icon.shadow==='none'&&icon.pseudoDisplay==='none'&&icon.opacity>=.9&&icon.stroke>=2.3&&Math.abs(icon.cssWidth-40)<=.1&&icon.width>=40&&icon.width<=44),`${width}px toolbar has three plain bold icons, no mobile pseudo-box, with 40px touch targets: ${JSON.stringify(current.toolbarIcons)}`);
    const header=await c.call(`function(){
      const card=document.querySelector('.prototype-payment-card'),brand=card?.querySelector('.card-brand-block'),toolbar=card?.querySelector('.card-toolbar'),mark=brand?.querySelector('.bank-brand-mark'),image=mark?.querySelector('img'),actions=[...toolbar?.querySelectorAll('button')||[]];
      if(!card||!brand||!toolbar||!mark||actions.length!==3)return null;
      const cr=card.getBoundingClientRect(),br=brand.getBoundingClientRect(),mr=mark.getBoundingClientRect(),ir=image?.getBoundingClientRect(),rects=actions.map(node=>node.getBoundingClientRect());
      return {oneRow:rects.every(r=>Math.abs(r.top-rects[0].top)<=1),targets:rects.every((r,i)=>r.width>=40&&r.height>=40&&r.left>=cr.left-1&&r.right<=cr.right+1&&r.top>=cr.top-1&&r.bottom<=cr.bottom+1&&(i===0||r.left>=rects[i-1].right-1)),brandClear:br.right<=rects[0].left+1,wordmarkContained:!image||Boolean(image.complete&&image.naturalWidth>0&&ir.width>0&&ir.height>0&&ir.left>=mr.left-1&&ir.right<=mr.right+1&&ir.top>=mr.top-1&&ir.bottom<=mr.bottom+1),brandWidth:mr.width,imageWidth:ir?.width??null,brandRight:br.right,firstActionLeft:rects[0].left,actionMargins:actions.map(node=>getComputedStyle(node).margin)};
    }`);
    if(!(header?.oneRow&&header.targets&&header.brandClear&&header.wordmarkContained))await shot(`cards-toolbar-geometry-failure-${width}`);
    assert(header?.oneRow&&header.targets&&header.brandClear&&header.wordmarkContained,`${width}px three management targets share one row without clipping the provider artwork: ${JSON.stringify(header)}`);
    assert(bankAccentReadable(current),`${width}px light bank-add glyph must match shared accent and contrast on its actual background: ${current.bankAddColor}`);
    await shot(`cards-remediation-mobile-unboxed-${width}`);
  }

  console.log('Cards remediation QA: intentional multi-bank horizontal navigation');
  await viewport(1440,1000);
  await navigate('cards-rich');current=await state();
  assert(current.columns===5,'rich fixture renders five represented bank columns without registry-only empties');
  assert(current.workspaceScroll>current.workspaceClient&&current.hintVisible,'1440 multi-bank workspace exposes intentional horizontal navigation');
  assert(current.columnWidths.every(width=>width>=300&&width<=361),'bank columns retain bounded desktop widths');
  assert(current.overflow<=1,'horizontal bank navigation stays inside the workspace rather than widening the document');
  await c.call("function(){const workspace=document.querySelector('.cards-workspace');if(workspace)workspace.scrollLeft=workspace.scrollWidth;return workspace?.scrollLeft||0}");
  await sleep(60);current=await state();assert(current.scrollLeft>0,'workspace can scroll to later represented banks');
  await shot('cards-remediation-rich-1440-scrolled');

  console.log('Cards remediation QA: wide desktop scan distance');
  for(const width of [1920,2560]){await viewport(width,1100);await navigate('cards-rich');current=await state();assert(current.recentWidth<=1121&&current.columnWidths.every(value=>value<=391)&&current.overflow<=1,`${width}px Cards keeps recent data and columns bounded`);await shot(`cards-remediation-rich-${width}`)}

  console.log('Cards remediation QA: dark secondary contrast');
  await c.call("async function(){localStorage.setItem('myfinhub.theme','dark');const mod=await import('/src/lib/theme.ts');mod.applyThemePreference('dark');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}");
  await viewport(1440,1000);await navigate('cards-rich');current=await state();
  assert(current.bankMetaColor&&current.toolbarIcons.length===3&&current.toolbarIcons.every(icon=>icon.bg==='rgba(0, 0, 0, 0)'&&icon.shadow==='none'&&icon.opacity>=.9&&icon.stroke>=2.3)&&current.overflow<=1,'dark bank metadata and plain high-contrast card utilities remain visible and contained');
  assert(bankAccentReadable(current),`desktop dark bank-add glyph must match shared accent and contrast on its actual background: ${current.bankAddColor}`);
  await shot('cards-remediation-rich-dark-1440');
  for(const [width,height,theme] of [[1442,931,'dark'],[375,812,'dark'],[1442,931,'light']]){
    await viewport(width,height);
    await c.call(`async function(theme){
      const {applyThemePreference}=await import('/src/lib/theme.ts');
      applyThemePreference(theme);
      [...document.querySelectorAll('.page-heading button')].find(button=>button.textContent.includes('Προσθήκη κάρτας')).click();
    }`,[theme]);
    await waitFor("function(){return Boolean(document.querySelector('.card-create-modal[role=dialog]'))}",'Add card editor');
    const editor=await c.call(`async function(){
      await Promise.all(document.querySelector('.card-create-modal').getAnimations().map(animation=>animation.finished));
      const dialog=document.querySelector('.card-create-modal');
      const labels=[...dialog.querySelectorAll('.modal-field label,.design-field>label')];
      const choices=[...dialog.querySelectorAll('.design-option')];
      const style=getComputedStyle(dialog);
      const rgb=hex=>hex.trim().slice(1).match(/../g)?.map(pair=>parseInt(pair,16)).join(', ');
      const ink='rgb('+rgb(style.getPropertyValue('--ink-2'))+')';
      const header=getComputedStyle(dialog.querySelector('.picker-head')).backgroundColor;
      const footer=getComputedStyle(dialog.querySelector('.modal-actions')).backgroundImage;
      const expected=rgb(style.getPropertyValue('--surface-elevated-gradient'));
      const shadow=getComputedStyle(dialog.querySelector('.card-preview-neutral')).boxShadow;
      return {previewAnimation:getComputedStyle(dialog.querySelector('.card-preview-shell')).animationName,labelCount:labels.length,legible:labels.every(label=>getComputedStyle(label).color===ink),choices:choices.length,quiet:choices.filter(choice=>choice.getAttribute('aria-checked')!=='true').every(choice=>getComputedStyle(choice).boxShadow==='none'),halo:/-12px -12px/.test(shadow),mobileSurface:header==='rgb('+expected+')'&&footer.includes('rgb('+expected+')')};
    }`);
    assert(editor.previewAnimation==='none','card preview does not move continuously while editing');
    assert(editor.labelCount>=5&&editor.legible&&editor.choices>=2&&editor.quiet&&!editor.halo&&(width>680||editor.mobileSurface),`WIN-05 editor paints semantic labels and quiet art choices at ${width}/${theme}: ${JSON.stringify(editor)}`);
    await shot(`cards-create-${width}-${theme}`);
    // Exercise native sequential focus through the scrollable composite.
    // Tab entry alone must not silently choose a design or save a card.
    const beforeRadio=await c.call("function(){const radios=[...document.querySelectorAll('.card-create-modal .design-option')];return {count:radios.length,stops:radios.filter(b=>b.tabIndex===0).length,checked:radios.filter(b=>b.getAttribute('aria-checked')==='true').length}}");
    assert(beforeRadio.count>=2&&beforeRadio.stops===1&&beforeRadio.checked===0,'card design has one Tab stop without implicit selection '+JSON.stringify(beforeRadio));
    assert(await c.call("function(){const input=document.querySelector('.card-create-modal input[aria-label=\"Δίκτυο κάρτας\"]');input?.focus();return document.activeElement===input}"),'card network keyboard starting control');
    const key=async(name,shift=false)=>{const props={key:name,code:name,modifiers:shift?8:0};await c.send('Input.dispatchKeyEvent',{type:'keyDown',...props});await c.send('Input.dispatchKeyEvent',{type:'keyUp',...props})};
    const radioState=()=>c.call("function(){const buttons=[...document.querySelectorAll('.card-create-modal .design-option')],active=document.activeElement,r=active?.getBoundingClientRect();const hit=r&&document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);return {index:buttons.indexOf(active),count:buttons.length,selected:buttons.findIndex(b=>b.getAttribute('aria-checked')==='true'),stops:buttons.filter(b=>b.tabIndex===0).length,visible:!!(r&&r.top>=0&&r.bottom<=innerHeight+1&&active.contains(hit)),rect:r?{top:r.top,bottom:r.bottom}:null,hit:hit?.closest('button')?.className||hit?.className||null,cancel:active?.classList.contains('modal-secondary')}}");
    await key('Tab');
    let radio=await radioState();
    if(!radio.visible)await shot(`cards-create-radio-obscured-${width}-${theme}`);
    assert(radio.index===0&&radio.selected===-1&&radio.stops===1&&radio.visible,'card design Tab enters visible first unselected radio '+width+'/'+theme+' '+JSON.stringify(radio));
    await key('End');
    radio=await radioState();
    assert(radio.index===radio.count-1&&radio.selected===radio.index&&radio.stops===1&&radio.visible,'card design End selects and reveals final radio '+JSON.stringify(radio));
    await key('ArrowRight');
    radio=await radioState();
    assert(radio.index===0&&radio.selected===0&&radio.stops===1&&radio.visible,'card design ArrowRight wraps and reveals first radio '+JSON.stringify(radio));
    await key('ArrowUp');
    radio=await radioState();
    assert(radio.index===radio.count-1&&radio.selected===radio.index&&radio.visible,'card design ArrowUp wraps and reveals final radio '+JSON.stringify(radio));
    if(width<=680){
      const layout=await c.call("function(){const d=document.querySelector('.card-create-modal'),body=d.querySelector('.card-create-body'),header=d.querySelector('.picker-head'),footer=d.querySelector('.modal-actions'),b=body.getBoundingClientRect();return {scrollable:body.scrollHeight>body.clientHeight,headerClear:header.getBoundingClientRect().bottom<=b.top+1,footerClear:footer.getBoundingClientRect().top>=b.bottom-1,rootOverflow:getComputedStyle(d).overflowY}}");
      assert(layout.scrollable&&layout.headerClear&&layout.footerClear&&layout.rootOverflow==='hidden','card editor has a distinct scroll body without overlapping actions '+JSON.stringify(layout));
    }
    await shot(`cards-create-radio-focus-${width}-${theme}`);
    await key('Tab');
    assert((await radioState()).cancel,'card design Tab leaves entire group');
    await key('Tab',true);
    radio=await radioState();
    assert(radio.index===radio.count-1&&radio.selected===radio.index&&radio.visible,'card design Shift-Tab restores selected visible radio '+JSON.stringify(radio));
    await c.call("function(){document.querySelector('.card-create-modal button[aria-label=Κλείσιμο]').click()}");
    await waitFor("function(){return !document.querySelector('.card-create-modal')}",'Add card editor closed');
  }
  await c.call("async function(){const {applyThemePreference}=await import('/src/lib/theme.ts');applyThemePreference('dark')}");
  await viewport(375,812);await navigate('');current=await state();
  assert(bankAccentReadable(current),`375px dark bank-add glyph must match shared accent and contrast on its actual background: ${current.bankAddColor}`);
  await shot('cards-remediation-mobile-dark-bank-add-375');

  console.log('Cards remediation QA: debit/prepaid archive exits with nine visible slices before state transition');
  const archiveCard=async(reduce=false,evidenceName='')=>{
    const armed=await c.call("function(){const card=document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost)');const button=card?.querySelector('button[aria-label=\"Αρχειοθέτηση κάρτας\"]');button?.click();return Boolean(button)}");
    assert(armed,'debit card archive affordance remains accessible');
    await waitFor("function(){return Boolean(document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost) .r-card-archive-keyboard'))}",'archive slider exists');
    const state=await c.call("function(){const button=document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost) .r-card-archive-keyboard');button?.click();const layer=document.querySelector('.r-card-archive-shred');return {clicked:Boolean(button),slices:layer?.querySelectorAll('.r-card-archive-slice').length||0,active:Boolean(document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost)'))}}");
    assert(state.clicked,'archive thumb commits from keyboard');
    assert(reduce?state.slices===0:state.slices===9&&state.active,reduce?'reduced-motion archive does not start animated slices':'nine animated slices are visible while card is still active');
    if(!reduce)await shot('cards-archive-shred-'+evidenceName);
    await waitFor("function(){return !document.querySelector('.r-card-archive-shred')&&Boolean(document.querySelector('.cards-archive .card-archive-row'))}",'archive only commits after animation');
  };
  for(const [width,theme] of [[375,'light'],[1440,'dark']]){
    await viewport(width,width===375?812:1000);
    await navigate('');
    await c.call("async function(theme){localStorage.setItem('myfinhub.theme',theme);const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(theme)}",[theme]);
    await archiveCard(false,`${width}-${theme}`);
    await shot(`cards-archive-completed-${width}-${theme}`);
  }
  console.log('Cards remediation QA: fast pointer drag uses latest progress rather than stale React state');
  await viewport(375,812);await navigate('');
  const armedForPointer=await c.call("function(){const card=document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost)');const button=card?.querySelector('button[aria-label=\"Αρχειοθέτηση κάρτας\"]');button?.click();return Boolean(button)}");
  assert(armedForPointer,'pointer archive can be armed');
  await waitFor("function(){return Boolean(document.querySelector('.prototype-payment-card .r-card-archive-keyboard'))}",'pointer slider mounted');
  await c.call("function(){document.querySelector('.prototype-payment-card .r-card-archive-keyboard')?.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})}");
  const coords=await c.call("function(){const thumb=document.querySelector('.prototype-payment-card .r-card-archive-keyboard');const slider=thumb?.closest('.delete-slider');if(!thumb||!slider)return null;const a=thumb.getBoundingClientRect(),b=slider.getBoundingClientRect();const startX=a.left+a.width/2,y=a.top+a.height/2;return {startX,endX:b.right-12,y,viewportWidth:innerWidth,hit:document.elementFromPoint(startX,y)?.closest('.r-card-archive-keyboard')===thumb,sliderWidth:b.width}}");
  assert(coords&&coords.endX>coords.startX&&coords.startX>=0&&coords.endX<coords.viewportWidth&&coords.hit,`pointer slider has valid visible hit and travel: ${JSON.stringify(coords)}`);
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:coords.startX,y:coords.y,buttons:0});
  await c.send('Input.dispatchMouseEvent',{type:'mousePressed',x:coords.startX,y:coords.y,button:'left',clickCount:1,buttons:1});
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:coords.endX,y:coords.y,buttons:1});
  await sleep(35);
  const beforeRelease=await c.call("function(){const slider=document.querySelector('.prototype-payment-card .delete-slider');const thumb=slider?.querySelector('.r-card-archive-keyboard');return {progress:slider?getComputedStyle(slider).getPropertyValue('--p').trim():null,sliderCapture:Boolean(slider?.hasPointerCapture(1)),transform:thumb?.style.transform||'',armed:Boolean(slider)}}");
  assert(Number(beforeRelease.progress)>=.92,`fast pointer drag (tracked at window level) reached confirmation before release: ${JSON.stringify({coords,beforeRelease})}`);
  await c.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:coords.endX,y:coords.y,button:'left',clickCount:1,buttons:0});
  await waitFor("function(){const layer=document.querySelector('.r-card-archive-shred');return layer?.querySelectorAll('.r-card-archive-slice').length===9&&Boolean(document.querySelector('.prototype-payment-card:not(.r-card-archive-ghost)'))}",'fast pointerup begins nine-slice archive before removal');
  await shot('cards-archive-shred-fast-pointer-375');
  await waitFor("function(){return !document.querySelector('.r-card-archive-shred')&&Boolean(document.querySelector('.cards-archive .card-archive-row'))}",'pointer archive settles only after exit motion');

  await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await viewport(375,812);await navigate('');await archiveCard(true);
  await c.send('Emulation.setEmulatedMedia',{features:[]});


  console.log('Sensitive card clipboard single-flight: denied permission then one confirmed copy for two same-turn clicks');
  await viewport(1440,1000);await navigate('');
  const copyFixture=await c.call("function(){const original=globalThis.fetch,descriptor=Object.getOwnPropertyDescriptor(navigator,'clipboard'),legacy=document.execCommand;const probe=globalThis.__qaCardSensitiveCopy={requests:0,copies:0,mode:'deny',release:null};globalThis.fetch=(input,init)=>{const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url,uri=new URL(raw,location.href);if(uri.pathname==='/api/card-secrets'&&String(init?.method||'GET').toUpperCase()==='POST'){probe.requests++;return Promise.resolve(new Response(JSON.stringify({pan:'4444333322221111',expiry:'11/30',cvv:'123'}),{status:200,headers:{'content-type':'application/json'}}))}return original(input,init)};Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>{probe.copies++;if(probe.mode==='deny')return Promise.reject(new Error('synthetic permission denial'));return new Promise(resolve=>{probe.release=resolve})}}});document.execCommand=()=>false;globalThis.__qaCardSensitiveCopyRestore=()=>{globalThis.fetch=original;if(descriptor)Object.defineProperty(navigator,'clipboard',descriptor);else delete navigator.clipboard;document.execCommand=legacy;delete globalThis.__qaCardSensitiveCopy;delete globalThis.__qaCardSensitiveCopyRestore};return true}");
  assert(copyFixture,'synthetic Card Vault GET and clipboard denial are isolated to QA');
  assert(await c.call("function(){const button=document.querySelector('.prototype-payment-card button.copy-mini[aria-label=\"Αντιγραφή αριθμού\"]');button?.click();return Boolean(button)}"),'synthetic card number copy selected');
  await waitFor("function(){return document.querySelector('.r-card-status[role=alert]')?.textContent?.includes('Δεν ήταν δυνατή η αντιγραφή.')}",'denied clipboard leaves explicit error, never false success');
  assert(await c.call("function(){return globalThis.__qaCardSensitiveCopy?.copies===1&&globalThis.__qaCardSensitiveCopy?.requests===1}"),'first attempt reads synthetic vault once and denies clipboard once');
  await shot('cards-sensitive-copy-denied-desktop');
  assert(await c.call("function(){globalThis.__qaCardSensitiveCopy.mode='pending';return true}"),'arm held native clipboard for direct card');
  assert(await c.call("function(){const button=document.querySelector('.prototype-payment-card button.copy-mini[aria-label=\"Αντιγραφή αριθμού\"]');button?.click();button?.click();return Boolean(button)}"),'two same-turn copy clicks dispatched before React repaint');
  await waitFor("function(){return globalThis.__qaCardSensitiveCopy?.copies===2&&document.querySelectorAll('.prototype-payment-card button.copy-mini:disabled').length===3}",'exactly one additional pending clipboard call and all sensitive controls locked');
  assert(await c.call("function(){return !document.querySelector('.r-card-status[role=alert]')&&!document.querySelector('.r-card-status[data-feedback-tone=success]')}"),'stale denial cleared before next copy acknowledgement');
  assert(await c.call("function(){globalThis.__qaCardSensitiveCopy.release?.();return true}"),'acknowledge exactly one pending card clipboard result');
  await waitFor("function(){return document.querySelector('.r-card-status[role=status]')?.textContent?.includes('αντιγράφηκε')&&[...document.querySelectorAll('.prototype-payment-card button.copy-mini')].every(button=>!button.disabled)}",'card copy status confirmed after clipboard resolution');
  assert(await c.call("function(){return globalThis.__qaCardSensitiveCopy?.copies===2&&globalThis.__qaCardSensitiveCopy?.requests===1}"),'two user actions, not three; no extra vault request on retry');
  await viewport(375,812);
  const mobileCopy=await c.call("function(){const n=document.querySelector('.r-card-status'),r=n?.getBoundingClientRect();return Boolean(r&&r.left>=-1&&r.right<=innerWidth+1&&r.height>0&&document.documentElement.scrollWidth<=innerWidth+1)}");
  assert(mobileCopy,'375px confirmed copy status remains visible without overflow');
  await shot('cards-sensitive-copy-singleflight-mobile');
  assert(await c.call("function(){globalThis.__qaCardSensitiveCopyRestore?.();return true}"),'release isolated payment-card clipboard fixture');


  console.log('Sensitive debit/prepaid pending vault read canceled after route unmount');
  await viewport(1440,1000);await navigate('');
  assert(await c.call("function(){const original=globalThis.fetch,descriptor=Object.getOwnPropertyDescriptor(navigator,'clipboard');const staleVault=globalThis.__qaCardStaleVault={requests:0,writes:0,release:null};globalThis.fetch=(input,init)=>{const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url,uri=new URL(raw,location.href);if(uri.pathname==='/api/card-secrets'&&String(init?.method||'GET').toUpperCase()==='POST'){staleVault.requests++;return new Promise(resolve=>{staleVault.release=()=>resolve(new Response(JSON.stringify({pan:'4444333322221111',expiry:'11/30',cvv:'123'}),{status:200,headers:{'content-type':'application/json'}}))})}return original(input,init)};Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>{staleVault.writes++;return Promise.resolve()}}});globalThis.__qaCardStaleVaultRestore=()=>{globalThis.fetch=original;if(descriptor)Object.defineProperty(navigator,'clipboard',descriptor);else delete navigator.clipboard;delete globalThis.__qaCardStaleVault;delete globalThis.__qaCardStaleVaultRestore};return true}"),'isolated deferred synthetic Card Vault read and clipboard spy');
  assert(await c.call("function(){const button=document.querySelector('.prototype-payment-card button.copy-mini[aria-label=\"Αντιγραφή αριθμού\"]');button?.click();return Boolean(button)}"),'start synthetic card PAN copy with pending vault read');
  await waitFor("function(){return globalThis.__qaCardStaleVault?.requests===1&&typeof globalThis.__qaCardStaleVault?.release==='function'}",'held vault request starts before route change');
  assert(await c.call("function(){const button=document.querySelector('.sidebar button.brand-home-button');button?.click();return Boolean(button)}"),'navigate away while the vault response remains pending');
  await waitFor("function(){return document.querySelector('.app-shell')?.dataset.page==='dashboard'&&!document.querySelector('.prototype-payment-card')}",'old card unmounts before vault resolves');
  assert(await c.call("function(){const button=[...document.querySelectorAll('.sidebar nav button')].find(node=>node.textContent?.includes('Κάρτες'));button?.click();return Boolean(button)}"),'return to Cards with a new mounted instance before old vault resolves');
  await waitFor("function(){return document.querySelector('.app-shell')?.dataset.page==='cards'&&Boolean(document.querySelector('.prototype-payment-card'))}",'Cards route remounts');
  assert(await c.call("function(){globalThis.__qaCardStaleVault?.release?.();return true}"),'complete old vault result after unmount');
  await sleep(200);
  assert(await c.call("function(){const staleVault=globalThis.__qaCardStaleVault,card=document.querySelector('.prototype-payment-card');return staleVault.writes===0&&Boolean(card?.querySelector('.card-number.masked'))&&!document.querySelector('.r-card-status')}"),'staleVault.writes===0; stale PAN never copied, revealed or announced after returning to Cards');
  await shot('cards-sensitive-copy-unmounted-cancelled-desktop');
  assert(await c.call("function(){globalThis.__qaCardStaleVaultRestore?.();return true}"),'restore isolated pending vault and clipboard spies');

  console.log('Archive confirmation focus, Escape and reversible card identity');
  await viewport(375,812);await navigate('');
  const cardIdentity=await c.call("function(){const card=document.querySelector('.prototype-payment-card');const b=card.querySelector('button[aria-label=\\\"Αρχειοθέτηση κάρτας\\\"]');b.focus();b.click();return card.dataset.commandCardId}");
  await waitFor("function(){const card=document.querySelector('.prototype-payment-card');return document.activeElement?.classList.contains('r-card-archive-keyboard')&&card.querySelector('.card-header').inert&&card.querySelector('.card-body').inert}",'archive confirmation owns keyboard focus');
  await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
  await waitFor("function(){return !document.querySelector('.r-card-archive-confirm')&&document.activeElement?.getAttribute('aria-label')==='Αρχειοθέτηση κάρτας'}",'cancelled archive restores opener');
  await archiveCard(false,'focus-restore');
  await waitFor("function(){return document.activeElement?.matches('.cards-archive>summary')}",'completed archive focuses reachable archive summary');
  await c.call("function(){const details=document.querySelector('.cards-archive');details.open=true;const restore=details.querySelector('.card-archive-actions button');restore.focus();restore.click();return true}");
  await waitFor("function(id){return document.activeElement?.dataset.commandCardId===id&&!document.querySelector('.cards-archive .card-archive-row')}",'restore focuses same active card',[cardIdentity]);
  await shot('cards-archive-restored-focus-375');

  console.log('Rejected archive receipt preserves the original debit card');
  await navigate('');
  await c.call("function(){history.replaceState(null,'',location.pathname+'?page=cards&card-profile-save-failure=1');return true}");
  assert(await c.call("function(){const button=document.querySelector('.prototype-payment-card button[aria-label=\\\"Αρχειοθέτηση κάρτας\\\"]');button?.click();return Boolean(button)}"),'arm rejected archive');
  await waitFor("function(){return Boolean(document.querySelector('.r-card-archive-keyboard'))}",'rejected archive slider');
  await c.call("function(){document.querySelector('.r-card-archive-keyboard').click();return true}");
  await waitFor("function(){return Boolean(document.querySelector('.prototype-payment-card'))&&!document.querySelector('.r-card-archive-shred')&&document.querySelector('.r-card-status')?.textContent.includes('δεν επιβεβαιώθηκε')}",'rejected archive remains visible and announces failure');
  assert(await c.call("function(){return !document.querySelector('.cards-archive .card-archive-row')&&!document.querySelector('.r-card-status')?.textContent.includes('αρχειοθετήθηκε') }"),'rejected archive has no archived row or success state');
  await shot('cards-archive-rejected-receipt');

  console.log('Cards metadata QA: create, rename and confirm unused custom bank deletion');
  await viewport(1280,900);
  await navigate('minimal');
  const bankCountBefore=await c.call("function(){return document.querySelectorAll('.bank-column-head').length}");
  const clickBankAction=async label=>assert(await c.call("function(label){const b=[...document.querySelectorAll('button')].find(x=>x.getAttribute('aria-label')===label||x.textContent.trim()===label);if(!b||b.disabled)return false;b.scrollIntoView({block:'center',behavior:'instant'});b.click();return true}",[label]),'bank action '+label);
  const enterAuditBankName=async name=>{
    await waitFor("function(){return Boolean(document.querySelector('.picker input[aria-label=\"Όνομα τράπεζας\"]'))}",'bank name editor');
    assert(await c.call("function(name){const input=document.querySelector('.picker input[aria-label=\"Όνομα τράπεζας\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,name);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[name]),'enter bank name');
    assert(await c.call("function(){const b=document.querySelector('.picker .modal-primary');if(!b||b.disabled)return false;b.click();return true}"),'save reviewed bank');
  };
  await clickBankAction('Προσθήκη τράπεζας');
  await enterAuditBankName('QA AUDIT BANK');
  await waitFor("function(n){return !document.querySelector('.picker')&&document.querySelectorAll('.bank-column-head').length===n+1&&Boolean(document.querySelector('button[aria-label=\"Μετονομασία QA AUDIT BANK\"]'))}",'new custom bank acknowledged',[bankCountBefore]);
  await clickBankAction('Μετονομασία QA AUDIT BANK');
  await enterAuditBankName('QA AUDIT RENAMED');
  await waitFor("function(n){return !document.querySelector('.picker')&&document.querySelectorAll('.bank-column-head').length===n+1&&!document.querySelector('button[aria-label=\"Μετονομασία QA AUDIT BANK\"]')&&Boolean(document.querySelector('button[aria-label=\"Μετονομασία QA AUDIT RENAMED\"]'))}",'same bank column renamed',[bankCountBefore]);
  await c.call("function(){document.querySelector('button[aria-label=\"Μετονομασία QA AUDIT RENAMED\"]').scrollIntoView({block:'center',behavior:'instant'});return true}");
  await shot('cards-custom-bank-renamed');
  await clickBankAction('Διαγραφή QA AUDIT RENAMED');
  await waitFor("function(){return document.querySelector('.app-confirm-dialog[role=alertdialog]')?.textContent.includes('QA AUDIT RENAMED')&&Boolean(document.querySelector('button[aria-label=\"Μετονομασία QA AUDIT RENAMED\"]'))}",'unused custom bank remains until exact confirmation');
  await shot('cards-custom-bank-delete-confirmation');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.app-confirm-dialog button')].find(x=>x.textContent.trim()==='Διαγραφή τράπεζας');if(!b||b.disabled)return false;b.click();return true}"),'confirm exact unused bank');
  await waitFor("function(n){return !document.querySelector('.app-confirm-dialog')&&document.querySelectorAll('.bank-column-head').length===n&&!document.querySelector('button[aria-label=\"Μετονομασία QA AUDIT RENAMED\"]')}",'only unused bank removed',[bankCountBefore]);
  await shot('cards-custom-bank-deleted');

  c.close();console.log(`Cards remediation QA passed. Evidence: ${evidenceDir}`);
}finally{child.kill('SIGTERM')}
