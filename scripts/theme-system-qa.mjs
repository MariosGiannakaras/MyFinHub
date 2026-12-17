import { inspectAppearanceChoiceFit, inspectIconPresentation, inspectSettledPresentation } from './icon-presentation-check.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const focusedDesktopOnly=process.argv.includes('--desktop-targets-only');
const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-theme-system-qa';
mkdirSync(evidenceDir,{recursive:true});
const chrome=execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for theme system QA.');
const port=9249;
const profile='/tmp/myfinhub-theme-system-qa-chrome';
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<100;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(120)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}async call(fn,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration:fn,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text||'Runtime call failed');return result.result.value}close(){this.ws?.close()}}
const assert=(value,message)=>{if(!value)throw new Error(`Theme system QA assertion failed: ${message}`)};
const pages={dashboard:'Οι λογαριασμοί μου',transactions:'Συναλλαγές',savings:'Αποταμίευση',cards:'Κάρτες',credit:'Πιστωτική Κάρτα',loans:'Δόσεις & Δάνεια',lending:'Δανεικά / Οφειλές',recurring:'Πάγια & Συνδρομές',planning:'Προγραμματισμός & πρόβλεψη ρευστότητας',attention:'Έλεγχος',reports:'Αναφορές',settings:'Ρυθμίσεις'};
const tabletPages=new Set(['dashboard','transactions','credit','reports','settings']);
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('about:blank')}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  const viewport=(width,height,mobile=false)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(80)}throw new Error(`Timed out waiting for ${label}`)};
  const shot=async(name,expectedTheme=null,page=null)=>{if(expectedTheme){let settled;for(let attempt=0;attempt<120;attempt++){settled=await c.call(inspectSettledPresentation.toString(),[expectedTheme,page==='planning']);if(settled.ready)break;await sleep(50)}assert(settled?.ready,'settled screenshot '+name+': '+JSON.stringify(settled))}const result=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});if(expectedTheme)assert(await c.call('function(theme){return document.documentElement.dataset.theme===theme}',[expectedTheme]),'captured theme matches '+name);writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(result.data,'base64'))};
  const navigate=async(page,heading,state='normal')=>{const url=new URL(baseUrl);url.searchParams.set('page',page);url.searchParams.set('visual','1');if(state!=='normal')url.searchParams.set('state',state);await c.send('Page.navigate',{url:url.href});await waitFor("function(text){return document.readyState==='complete'&&(document.querySelector('#main-workspace h1')?.textContent||'').includes(text)}",`${page} ready`,[heading]);await waitFor("function(){return !![...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length)}",'shared privacy control');assert(await c.call("function(){const b=[...document.querySelectorAll('#main-workspace .privacy-toggle')].find(node=>node.getClientRects().length);if(!b)return false;if(b.getAttribute('aria-pressed')==='false')b.click();return true}"),'explicit reveal for financial assertions');await waitFor("function(){return [...document.querySelectorAll('#main-workspace .privacy-toggle')].some(node=>node.getClientRects().length&&node.getAttribute('aria-pressed')==='true')}",'revealed financial assertions');await sleep(100)};
  const applyTheme=async preference=>c.call(`async function(pref){localStorage.setItem('myfinhub.theme',pref);const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(pref);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return {theme:document.documentElement.dataset.theme,pref:document.documentElement.dataset.themePreference,stored:localStorage.getItem('myfinhub.theme')}}`,[preference]);
  const pageState=async()=>c.call(`function(){const root=getComputedStyle(document.documentElement);const raised=document.querySelector('.surface-raised');const raisedStyle=raised?getComputedStyle(raised):null;return {theme:document.documentElement.dataset.theme,pref:document.documentElement.dataset.themePreference,canvas:root.getPropertyValue('--canvas').trim(),ink:root.getPropertyValue('--ink').trim(),muted:root.getPropertyValue('--muted').trim(),raisedBackground:raisedStyle?.backgroundImage||raisedStyle?.backgroundColor||'',overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth,qaControlVisible:(()=>{const node=document.querySelector('[data-qa-crash]');if(!node)return false;const style=getComputedStyle(node),rect=node.getBoundingClientRect();return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0})()}}`);
  const assertThemePage=async(expected,page)=>{const state=await pageState();assert(state.theme===expected,`${page} resolves ${expected} theme`);assert(state.canvas&&state.ink&&state.muted,`${page} exposes semantic root tokens`);assert(state.overflow<=1,`${page} ${expected} has no horizontal document overflow`);assert(!state.qaControlVisible,`${page} hides QA-only crash control in visual mode`);if(expected==='dark')assert(!/^#?(fff|ffffff)$/i.test(state.canvas),`${page} dark canvas is not white`)};
  const computedContrast=selector=>c.call(`function(selector){const node=document.querySelector(selector);if(!node)return null;const style=getComputedStyle(node);const rgb=value=>{const values=(value.match(/[\\d.]+/g)||[]).slice(0,3).map(Number);return values.length===3?values:null};const channel=value=>{const normalized=value/255;return normalized<=.04045?normalized/12.92:((normalized+.055)/1.055)**2.4};const luminance=value=>{const values=rgb(value);return values&&values.length===3 ? .2126*channel(values[0])+.7152*channel(values[1])+.0722*channel(values[2]) : null};const ratio=(a,b)=>{const first=luminance(a),second=luminance(b);if(first==null||second==null)return null;const bright=Math.max(first,second),dark=Math.min(first,second);return (bright+.05)/(dark+.05)};return {color:style.color,background:style.backgroundColor,border:style.borderTopColor,textContrast:ratio(style.color,style.backgroundColor),borderContrast:ratio(style.borderTopColor,style.backgroundColor),backgroundLuminance:luminance(style.backgroundColor)}}`,[selector]);

  const assertLedgerPresentation=async theme=>{
    const proof=await c.call(inspectIconPresentation.toString(),['.transactions-summary-copy strong,.transactions-summary-copy span','text']);
    assert(proof.count>=8&&proof.failures.length===0,'semantic ledger amount and trend contrast '+theme+': '+JSON.stringify(proof));
    const detailIcon=await c.call(inspectIconPresentation.toString(),['.transactions-detail-hero>.finance-icon']);
    assert(detailIcon.count===1&&detailIcon.failures.length===0,'single contained transaction detail icon '+theme+': '+JSON.stringify(detailIcon));
    const labels=await c.call(inspectIconPresentation.toString(),['.transactions-category-cell>span:not(.finance-icon),.transactions-description-main,.transactions-account-name,.transactions-detail-hero>div>b,.transactions-approved-table td.amount,.transactions-approved-table td.balance','label']);
    assert(labels.count>0&&labels.failures.length===0,'ledger identity and numeric labels remain contained '+theme+': '+JSON.stringify(labels));
    const search=await c.call(`function(){
      const shell=document.querySelector('.transactions-approved-filters .app-input-shell.searchbox'),input=shell?.querySelector('.app-control');
      if(!input)return null;
      const style=getComputedStyle(shell),before=style.boxShadow,border=style.borderTopColor,height=shell.getBoundingClientRect().height;
      const probe=document.createElement('span');probe.style.color='var(--control-border)';shell.append(probe);
      const expectedBorder=getComputedStyle(probe).color;probe.remove();
      input.focus();const focused=getComputedStyle(shell).boxShadow,inner=getComputedStyle(input).boxShadow;
      const background=getComputedStyle(input).backgroundColor;input.blur();
      return {height,border,expectedBorder,before,focused,inner,background};
    }`);
    assert(search&&Math.abs(search.height-42)<=1&&search.border===search.expectedBorder&&search.before==='none'&&search.focused!=='none'&&search.inner==='none'&&['rgba(0, 0, 0, 0)','transparent'].includes(search.background),'shared desktop search shell retains one focus owner '+theme+': '+JSON.stringify(search));
  };
  const assertAttentionPresentation=async theme=>{
    const icons=await c.call(inspectIconPresentation.toString(),['.attention-approved-summary-card>span,.attention-approved-group-icon']);
    const text=await c.call(inspectIconPresentation.toString(),['.attention-approved-summary-card b,.attention-approved-summary-card em,.attention-approved-group-title h2','text']);
    assert(icons.count>=4&&icons.failures.length===0&&text.count>=8&&text.failures.length===0,'Attention severity glyph and label contrast '+theme+': '+JSON.stringify({icons,text}));
    const surface=await computedContrast('.attention-approved-summary-card');
    if(theme==='dark')assert(surface&&surface.backgroundLuminance<.12,'Attention summary stays on a dark semantic surface');
  };
  // The target returned by /json/new is not proof that the application document
  // has loaded. Establish a real same-origin workspace before storage or import.
  await viewport(focusedDesktopOnly?2560:1440,focusedDesktopOnly?1080:900,false);
  await navigate('dashboard',pages.dashboard);
  // Reuse the settled route captures; theme selection must not fork shared geometry.
  const desktopGeometryByRoute=new Map();
  const desktopGeometry=()=>c.call(`function(){
    const selector='#main-workspace h1,.page-heading .heading-actions button,.top-actions button,.sidebar nav button';
    return [...document.querySelectorAll(selector)].filter(node=>node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden').map(node=>{
      const r=node.getBoundingClientRect(),s=getComputedStyle(node);
      return {key:node.tagName+':'+(node.getAttribute('aria-label')||node.textContent.trim()),width:r.width,height:r.height,fontSize:s.fontSize};
    });
  }`);
  const assertSharedDesktopGeometry=async(theme,page)=>{
    const current=await desktopGeometry();
    assert(current.length>0,'visible shared desktop geometry '+page);
    if(theme==='light'){desktopGeometryByRoute.set(page,current);return}
    const light=desktopGeometryByRoute.get(page);
    const differences=current.flatMap((item,i)=>{const expected=light?.[i];return expected&&item.key===expected.key&&item.fontSize===expected.fontSize&&Math.abs(item.width-expected.width)<=1&&Math.abs(item.height-expected.height)<=1?[]:[{key:item.key,light:expected,dark:item}]});
    assert(light?.length===current.length&&differences.length===0,'Light/Dark shared desktop geometry '+page+': '+JSON.stringify(differences));
  };
  const waitForTargetDashboardCharts=()=>waitFor("function(){const selectors=['.summary-donut .recharts-surface','.approved-bar-wrap .recharts-surface','.approved-category-donut .recharts-surface'];const visibleShape=selector=>[...document.querySelectorAll(selector)].some(node=>{try{const box=node.getBBox();return box.width>2&&box.height>2}catch{return false}});return selectors.every(selector=>Boolean(document.querySelector(selector)))&&visibleShape('.approved-bar-wrap .recharts-rectangle')&&visibleShape('.summary-donut .recharts-sector')&&visibleShape('.approved-category-donut .recharts-sector')}",'painted Dashboard charts at exact target');
  // Focused Draft evidence only. Keep the existing final matrix mandatory.
  const captureScrolled=async(prefix,page)=>{
    const step=await c.call("function(){return Math.max(1,Math.floor(innerHeight*.72))}");
    let previous=-1;
    for(let index=1;;index++){
      const position=await c.call("function(step){const root=document.scrollingElement;const before=root.scrollTop;window.scrollTo({top:before+step,behavior:'instant'});return {before,after:root.scrollTop,max:root.scrollHeight-root.clientHeight}}",[step]);
      if(position.after<=position.before+1){
        assert(position.after>=position.max-2,'scroll capture reaches document end '+prefix+': '+JSON.stringify(position));
        break;
      }
      assert(position.after>previous,'scroll capture progresses '+prefix);
      previous=position.after;
      await shot(prefix+'-scroll-'+index,'light',page);
    }
    await c.call("function(){window.scrollTo({top:0,behavior:'instant'})}");
  };
  const captureTargetDetails=async(width,height,page)=>{
    const prefix='desktop-target-'+width+'x'+height+'-'+page;
    const key=width+'x'+height+':'+page;
    await assertSharedDesktopGeometry('light',key);
    await captureScrolled(prefix,page);
    await applyTheme('dark');
    await assertThemePage('dark',page);
    if(page==='dashboard')await waitForTargetDashboardCharts();
    await shot(prefix+'-dark','dark',page);
    await assertSharedDesktopGeometry('dark',key);
    if(['dashboard','planning','reports','transactions','recurring','settings','savings'].includes(page))await assertWideSpecializedComposition(page,width);
    if(page==='transactions')await assertLedgerPresentation('dark');
    if(page==='attention')await assertAttentionPresentation('dark');
    await applyTheme('light');
    if(page==='planning'){
      await c.call("function(){document.querySelector('.planning-detail-toggle').click();document.querySelector('.planning-account-view button:last-child').click()}");
      await waitFor("function(){return !document.querySelector('#planning-approved-details').hidden&&!!document.querySelector('.planning-account-table-wrap')}",'Planning expanded assumptions and account table');
      const expanded=await c.call(`function(){
        const root=document.querySelector('.planning-approved-desktop'),forecast=root.querySelector('.planning-approved-forecast'),details=root.querySelector('#planning-approved-details'),schedule=root.querySelector('.planning-approved-scheduled'),panel=root.querySelector('.planning-approved-accounts'),table=panel.querySelector('.planning-account-table-wrap'),note=root.querySelector('.planning-approved-note'),button=root.querySelector('.planning-account-view button:last-child');
        const f=forecast.getBoundingClientRect(),d=details.getBoundingClientRect(),s=schedule.getBoundingClientRect(),p=panel.getBoundingClientRect(),t=table.getBoundingClientRect(),n=note.getBoundingClientRect();
        return {expanded:root.querySelector('.planning-detail-toggle').getAttribute('aria-expanded')==='true',selected:button.getAttribute('aria-pressed')==='true',detailsHeight:d.height,detailsBetween:d.top>=f.bottom-1&&s.top>=d.bottom-1,detailsAligned:Math.abs(d.left-f.left)<=2&&Math.abs(d.right-f.right)<=2,tableContained:t.left>=p.left-1&&t.right<=p.right+1&&table.scrollWidth<=table.clientWidth+1,noteBelow:n.top>=Math.max(s.bottom,p.bottom)-1,sideGap:p.left-f.right};
      }`);
      assert(expanded?.expanded&&expanded.selected&&expanded.detailsHeight>0&&expanded.detailsBetween&&expanded.detailsAligned&&expanded.tableContained&&expanded.noteBelow&&(width<3400||expanded.sideGap>=0),'wide Planning expanded forecast and table stay in their reading lanes '+key+': '+JSON.stringify(expanded));
      await assertThemePage('light',page);
      await shot(prefix+'-expanded-table','light',page);
      await c.call("function(){document.querySelector('.planning-detail-toggle').click();document.querySelector('.planning-account-view button:first-child').click();window.scrollTo({top:0,behavior:'instant'})}");
      await waitFor("function(){return document.querySelector('#planning-approved-details').hidden&&!!document.querySelector('.planning-account-cards')}",'Planning restored charts and collapsed assumptions');
      await assertWideSpecializedComposition(page,width);
    }
    if(page==='reports'){
      await c.call("function(){const details=document.querySelector('[data-expense-analysis] details');if(!details.open)details.querySelector('summary').click();details.scrollIntoView({block:'center',behavior:'instant'})}");
      await waitFor("function(){const panel=document.querySelector('[data-expense-analysis]');return panel.querySelector('details').open&&!!panel.querySelector('input[role=combobox]')}",'Reports expanded allocation controls');
      const contained=await c.call(`function(){const panel=document.querySelector('[data-expense-analysis]'),p=panel.getBoundingClientRect(),inputs=[...panel.querySelectorAll('input[role=combobox]')];return {count:inputs.length,contained:inputs.every(node=>{const r=node.getBoundingClientRect();return r.width>0&&r.left>=p.left-1&&r.right<=p.right+1}),overflow:panel.scrollWidth-panel.clientWidth}}`);
      assert(contained.count>0&&contained.contained&&contained.overflow<=1,'wide Reports expanded classification controls remain contained '+key+': '+JSON.stringify(contained));
      await assertWideSpecializedComposition(page,width);
      await assertThemePage('light',page);
      await shot(prefix+'-analysis-expanded','light',page);
      await c.call("function(){document.querySelector('#main-workspace .privacy-toggle').click()}");
      await waitFor("function(){const panel=document.querySelector('[data-expense-analysis]');return panel.querySelector('details').open&&!panel.querySelector('input[role=combobox]')&&[...panel.querySelectorAll('[data-expense-class]')].every(node=>node.textContent.replace(/\\s/g,'')==='••••••€')}",'Reports masked allocation controls');
      await assertWideSpecializedComposition(page,width);
      await shot(prefix+'-analysis-masked','light',page);
      await navigate(page,pages[page]);
      await applyTheme('light');
    }
    if(page==='settings'){
      const tabs=await c.call("function(){return [...document.querySelectorAll('.settings-tablist [role=tab]')].map(node=>({id:node.id,panel:node.getAttribute('aria-controls')}))}");
      assert(tabs.length===7,'all seven Settings tabs available for target audit');
      for(const tab of tabs){
        await c.call("function(id){document.getElementById(id).click();window.scrollTo({top:0,behavior:'instant'})}",[tab.id]);
        await waitFor("function(id,panel){return document.getElementById(id)?.getAttribute('aria-selected')==='true'&&!!document.getElementById(panel)?.getClientRects().length}",'selected Settings tab '+tab.id,[tab.id,tab.panel]);
        await assertWideSpecializedComposition(page,width);
        await shot(prefix+'-'+tab.id,'light',page);
        await captureScrolled(prefix+'-'+tab.id,page);
        if(tab.id==='settings-tab-accounts'){await applyTheme('dark');await assertWideSpecializedComposition(page,width);await shot(prefix+'-'+tab.id+'-dark','dark',page);await applyTheme('light')}
      }
    }
    if(page==='recurring'&&width>=3400){await navigate(page,pages[page],'recurring-cycles');await applyTheme('light');await assertWideSpecializedComposition(page,width);assert(await c.call("function(){return [...document.querySelectorAll('[data-recurring-payment-date]')].map(row=>row.dataset.recurringPaymentDate).join('|')==='2026-12-04|2026-12-06'}"),'wide Recurring preserves chronological actual payment dates');await shot(prefix+'-cycles','light',page);await applyTheme('dark');await assertWideSpecializedComposition(page,width);await shot(prefix+'-cycles-dark','dark',page);await navigate(page,pages[page]);await applyTheme('light')}
    for(const state of ['empty','extreme']){
      await navigate(page,pages[page],state);
      await applyTheme('light');
      await assertThemePage('light',page);
      // Empty Planning may deliberately have no chart; retain theme/settling
      // checks without requiring non-existent data-dependent chart artwork.
      await shot(prefix+'-'+state,'light',state==='empty'?null:page);
      if(state==='extreme'&&(page==='planning'||page==='reports'))await assertWideSpecializedComposition(page,width);
    }
    await navigate(page,pages[page]);
    await applyTheme('light');
  };
  const focusedSelectors={credit:['.page-heading','.credit-card-stage','[data-credit-purchases]','[data-credit-repayments]','[data-credit-statements]'],recurring:['.recurring-approved-heading','.recurring-summary-grid','.recurring-active-workspace'],lending:['.lending-approved-heading','.lending-approved-layout'],loans:['.page-heading','.loan-toolbar'],attention:['.attention-approved-heading','.attention-approved-group']};
  const assertFocusedDesktop=async(page,width)=>{
    const selectors=page==='recurring'&&width>=3400?['.recurring-approved-heading','.recurring-summary-grid','.recurring-cycle-overview','.recurring-wide-split']:focusedSelectors[page];
    const expected=page==='recurring'&&width>=3400?2240:1500;
    if(!selectors)return;
    const geometry=await c.call(`function(selectors){
      const root=document.querySelector('.page-stack--focused');
      if(!root)return null;
      const r=root.getBoundingClientRect(),p=root.parentElement.getBoundingClientRect();
      return {width:r.width,parentWidth:p.width,centerError:Math.abs((p.left+p.right-r.left-r.right)/2),regions:selectors.map(selector=>{
        const el=root.querySelector(selector);if(!el)return {selector,missing:true};
        const box=el.getBoundingClientRect();return {selector,edgeError:Math.max(Math.abs(box.left-r.left),Math.abs(box.right-r.right)),width:box.width};
      })};
    }`,[selectors]);
    assert(geometry&&geometry.parentWidth>=1900&&geometry.width>=expected-1&&geometry.width<=expected+1&&geometry.centerError<=3&&geometry.regions.every(region=>!region.missing&&region.edgeError<=3&&region.width>=expected-6),'focused desktop heading and content share one reading axis '+page+' '+width+': '+JSON.stringify(geometry));
  };
  const assertWideSpecializedComposition=async(page,width)=>{
    if(page==='recurring'&&width>=3400){
      const g=await c.call(`function(){
        const split=document.querySelector('.recurring-wide-split'),active=split?.querySelector('.recurring-active-workspace'),history=split?.querySelector('[aria-label="Ιστορικό πληρωμών παγίων"]'),inactive=split?.querySelector('.inactive-recurring'),loans=split?.querySelector('.long-term-recurring');
        if(!split||!active||!history||!inactive)return null;
        const r=split.getBoundingClientRect(),a=active.getBoundingClientRect(),h=history.getBoundingClientRect(),i=inactive.getBoundingClientRect(),l=loans?.getBoundingClientRect();
        const inside=el=>el.scrollWidth<=el.clientWidth+2;
        return {width:r.width,primary:a.width,history:h.width,topError:Math.abs(a.top-h.top),edgeError:Math.max(Math.abs(a.left-r.left),Math.abs(h.right-r.right),Math.abs(i.left-h.left),Math.abs(i.right-h.right)),gap:h.left-a.right,loansAligned:!l||(Math.abs(l.left-a.left)<=2&&Math.abs(l.right-a.right)<=2),contained:[active,history,inactive,...history.querySelectorAll('.recurring-paid-history>article')].every(inside)};
      }`);
      assert(g&&g.width>=2239&&g.width<=2241&&g.primary>=1499&&g.primary<=1501&&g.history>=724&&g.topError<=2&&g.edgeError<=2&&g.gap>=12&&g.gap<=16&&g.loansAligned&&g.contained,'4K Recurring compares obligations with actual payment history in separate reading lanes '+JSON.stringify(g));
    }
    if(page==='settings'){
      const g=await c.call(`function(){
        const root=document.querySelector('.settings-tabs-page'),heading=root?.querySelector('.settings-page-heading'),tabs=root?.querySelector('.settings-tablist'),panel=root?.querySelector('.settings-tab-panel'),providers=panel?.querySelector('.provider-management'),accounts=panel?.querySelector('.account-management-settings');
        if(!root||!heading||!tabs||!panel)return null;
        const r=root.getBoundingClientRect(),p=panel.getBoundingClientRect(),edge=el=>{const b=el.getBoundingClientRect();return Math.max(Math.abs(b.left-r.left),Math.abs(b.right-r.right))},a=providers?.getBoundingClientRect(),b=accounts?.getBoundingClientRect();
        return {width:r.width,axisError:Math.max(edge(heading),edge(tabs),edge(panel)),accounts:!!a&&!!b,paired:!!a&&!!b&&Math.abs(a.top-b.top)<=2&&a.right<=b.left+1&&Math.abs(a.left-p.left)<=2&&Math.abs(b.right-p.right)<=2,contained:!a||[providers,accounts,...providers.querySelectorAll('.provider-list-row'),...accounts.querySelectorAll('.account-management-row')].every(el=>el&&el.scrollWidth<=el.clientWidth+2)};
      }`);
      assert(g&&g.width>=1799&&g.width<=1801&&g.axisError<=2&&(!g.accounts||g.paired&&g.contained),'wide Settings uses a single header/tab axis and paired account management '+width+': '+JSON.stringify(g));
    }
    if(page==='savings'){
      const g=await c.call(`function(){
        const root=document.querySelector('.savings-page'),heading=root?.querySelector('.page-heading'),section=root?.querySelector('.savings-action-section'),body=root?.querySelector('.savings-desktop-target'),actions=[...root?.querySelectorAll('.savings-action')||[]];
        if(!root||!heading||!section||!body)return null;
        const r=root.getBoundingClientRect(),s=section.getBoundingClientRect(),b=body.getBoundingClientRect(),edge=el=>{const x=el.getBoundingClientRect();return Math.max(Math.abs(x.left-r.left),Math.abs(x.right-r.right))};
        return {width:r.width,axisError:Math.max(edge(heading),edge(section),edge(body)),ordered:s.bottom<=b.top+1,actions:actions.length,contained:actions.every(el=>{const x=el.getBoundingClientRect(),cta=el.querySelector('strong')?.getBoundingClientRect();return x.height>=44&&el.scrollWidth<=el.clientWidth+2&&cta&&cta.right<=x.right+1&&cta.bottom<=x.bottom+1})};
      }`);
      assert(g&&g.width>=1499&&g.width<=1501&&g.axisError<=2&&g.ordered&&g.actions===3&&g.contained,'wide Savings retains three readable action choices before analysis '+width+': '+JSON.stringify(g));
    }
    if(page==='dashboard'){
      const g=await c.call(`function(){
        const root=document.querySelector('.dashboard-approved'),pair=root?.querySelector('.dashboard-balance-overview'),secondary=pair?.querySelector('.approved-secondary-panel'),position=pair?.querySelector('[data-financial-position]'),charts=root?.querySelector('.approved-chart-grid');
        if(!root||!pair||!secondary||!position||!charts)return null;
        const r=root.getBoundingClientRect(),p=pair.getBoundingClientRect(),s=secondary.getBoundingClientRect(),f=position.getBoundingClientRect(),ch=charts.getBoundingClientRect();
        const actions=[...root.querySelectorAll('.approved-account-actions button')],movement=root.querySelector('.approved-movements'),bottoms=actions.map(b=>b.getBoundingClientRect().bottom);
        return {width:r.width,paired:Math.abs(s.top-f.top)<=2&&s.right<=f.left+1&&Math.abs(s.left-p.left)<=2&&Math.abs(f.right-p.right)<=2,topError:Math.abs(s.top-f.top),leftError:Math.abs(s.left-p.left),rightError:Math.abs(f.right-p.right),actionBottomSpread:Math.max(...bottoms)-Math.min(...bottoms),chartTop:ch.top,viewportHeight:innerHeight,targets:actions.length===6&&actions.every(b=>b.getBoundingClientRect().height>=44),movementNavigation:movement?.querySelectorAll('button:not(.movement-row)').length};
      }`);
      assert(g&&g.width>=2199&&g.width<=2201&&g.paired&&g.targets&&g.actionBottomSpread<=2&&g.movementNavigation===1,'wide Dashboard pairs account and position summaries without losing actions '+width+': '+JSON.stringify(g));
      if(width===2560)assert(g.chartTop<g.viewportHeight,'ultrawide Dashboard exposes the start of chart analysis without scrolling '+JSON.stringify(g));
    }
    if(page==='transactions'&&width>=3400){
      const g=await c.call(`function(){
        const root=document.querySelector('.transactions-approved'),shell=root?.querySelector('.transactions-approved-shell'),grid=root?.querySelector('.transactions-approved-grid'),detail=grid?.querySelector('.transactions-detail-panel'),ledger=grid?.querySelector('.transactions-ledger-panel');
        if(!root||!shell||!grid||!detail||!ledger)return null;
        const r=root.getBoundingClientRect(),s=shell.getBoundingClientRect(),d=detail.getBoundingClientRect(),l=ledger.getBoundingClientRect(),p=root.parentElement.getBoundingClientRect();
        return {width:r.width,centerError:Math.abs(p.left+p.right-r.left-r.right)/2,shellError:Math.abs(s.left-r.left)+Math.abs(s.right-r.right),detail:d.width,contained:l.right<=d.left+1&&Math.abs(d.right-r.right)<=2,overflow:document.documentElement.scrollWidth>innerWidth+2};
      }`);
      assert(g&&g.width>=2559&&g.width<=2561&&g.centerError<=3&&g.shellError<=2&&g.detail>=419&&g.detail<=421&&g.contained&&!g.overflow,'4K ledger shortens scanning distance with a bounded detail rail '+JSON.stringify(g));
    }
    if(page==='cards'){
      const g=await c.call(`function(){
        const root=document.querySelector('.cards-prototype-page'),gallery=root?.querySelector('.cards-workspace'),recent=root?.querySelector('.cards-surrounding-recent'),heading=root?.querySelector('.page-heading'),summary=root?.querySelector('.cards-surrounding-summary');
        if(!root||!gallery||!recent||!heading||!summary)return null;
        const p=root.getBoundingClientRect(),a=gallery.getBoundingClientRect(),b=recent.getBoundingClientRect(),h=heading.getBoundingClientRect(),s=summary.getBoundingClientRect();
        return {single:gallery.dataset.singleBank==='true',width:p.width,gallery:a.width,recent:b.width,topError:Math.abs(a.top-b.top),gap:b.left-a.right,edgeError:Math.max(Math.abs(h.left-p.left),Math.abs(h.right-p.right),Math.abs(s.left-p.left),Math.abs(s.right-p.right),Math.abs(a.left-p.left),Math.abs(b.right-p.right)),scroll:gallery.scrollWidth-gallery.clientWidth};
      }`);
      assert(g&&g.single&&g.width>=1499&&g.width<=1501&&g.gallery<=401&&g.recent>=1000&&g.topError<=2&&g.gap>=0&&g.gap<=24&&g.edgeError<=2&&g.scroll<=1,'single-bank Cards and account activity share a bounded two-column composition '+width+': '+JSON.stringify(g));
    }
    if(page==='planning'){
      const g=await c.call(`function(){
        const root=document.querySelector('.planning-approved-desktop'),forecast=root?.querySelector('.planning-approved-forecast'),scheduled=root?.querySelector('.planning-approved-scheduled'),panel=root?.querySelector('.planning-approved-accounts'),grid=panel?.querySelector('.planning-account-cards'),note=root?.querySelector('.planning-approved-note'),heading=document.querySelector('.planning-page>.page-heading'),copy=heading?.querySelector('h1')?.parentElement,actions=heading?.querySelector('.heading-actions');
        if(!root||!forecast||!scheduled||!panel||!grid||!note||!copy||!actions)return null;
        const r=root.getBoundingClientRect(),f=forecast.getBoundingClientRect(),s=scheduled.getBoundingClientRect(),p=panel.getBoundingClientRect(),g=grid.getBoundingClientRect(),n=note.getBoundingClientRect(),h=copy.getBoundingClientRect(),a=actions.getBoundingClientRect();
        return {root:r.width,forecast:f.width,scheduled:s.width,panel:p.width,grid:g.width,centerError:Math.abs(r.left+r.right-p.left-p.right)/2,gridCenterError:Math.abs(p.left+p.right-g.left-g.right)/2,columns:getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).length,sideGap:p.left-f.right,sideTop:Math.abs(p.top-f.top),leftError:Math.max(Math.abs(f.left-r.left),Math.abs(s.left-f.left)),rightError:Math.abs(p.right-r.right),noteWidth:n.width,noteBelow:n.top>=Math.max(s.bottom,p.bottom)-1,headingAligned:a.left>=h.right-1&&Math.abs(a.top-h.top)<=2};
      }`);
      assert(g&&g.root>=1900&&g.panel<=1501&&g.grid<=1321&&g.columns===4&&g.gridCenterError<=2&&g.headingAligned,'Planning account comparison and heading remain coherent '+width+': '+JSON.stringify(g));
      if(width<3400)assert(g.forecast>=g.root-2&&g.scheduled>=g.root-2&&g.panel>=1499&&g.centerError<=2,'Planning bounds account comparisons while preserving wide forecast and schedule '+width+': '+JSON.stringify(g));
      else assert(g.forecast>=1600&&Math.abs(g.forecast-g.scheduled)<=2&&g.panel>=1300&&g.sideGap>=0&&g.sideGap<=24&&g.sideTop<=2&&g.leftError<=2&&g.rightError<=2&&Math.abs(g.noteWidth-g.root)<=2&&g.noteBelow,'Planning 4K aligns forecast and schedule beside account comparison '+width+': '+JSON.stringify(g));
    }
    if(page==='reports'){
      const g=await c.call(`function(){
        const root=document.querySelector('.reports-dense'),position=root?.querySelector('[data-financial-position]'),analysis=root?.querySelector('[data-expense-analysis]'),charts=root?.querySelector('.report-analytics-grid'),budget=root?.querySelector('.report-budget-overview');
        if(!root||!position||!analysis||!charts||!budget)return null;
        const r=root.getBoundingClientRect(),p=position.getBoundingClientRect(),a=analysis.getBoundingClientRect(),c=charts.getBoundingClientRect(),b=budget.getBoundingClientRect();
        return {root:r.width,topError:Math.abs(p.top-a.top),gap:a.left-p.right,edgeError:Math.max(Math.abs(p.left-r.left),Math.abs(a.right-r.right)),pairError:Math.abs(p.width-a.width),charts:c.width,budget:b.width,budgetBelow:b.top>=Math.max(p.bottom,a.bottom)-1};
      }`);
      assert(g&&g.root>=2100&&g.root<=2241&&g.topError<=2&&g.gap>=0&&g.gap<=24&&g.edgeError<=2&&g.pairError<=2&&Math.abs(g.charts-g.root)<=2&&Math.abs(g.budget-g.root)<=2&&g.budgetBelow,'Reports pairs complementary summaries while preserving full-width analysis '+width+': '+JSON.stringify(g));
    }
  };
  // Width is known before any finance data is loaded for these routes.
  // Check the real shared route skeleton, not a manufactured placeholder.
  const assertTargetLoadingAxis=async(page,width,height)=>{
    const selector=page==='dashboard'?'.dashboard-approved':page==='reports'?'.reports-dense':page==='planning'?'.planning-page':page==='transactions'&&width>=3400?'.transactions-approved':page==='savings'?'.savings-page':page==='settings'?'.settings-tabs-page':['recurring','lending','loans','attention','credit'].includes(page)?'.page-stack--focused':null;
    if(!selector)return;
    const geometry=async(root,grid)=>c.call(`function(root,grid){
      const node=document.querySelector(root),inner=grid?node?.querySelector(grid):null,workspace=document.querySelector('#main-workspace');
      if(!node||!workspace||grid&&!inner)return null;
      const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}};
      return {root:rect(node),grid:inner?rect(inner):null,workspace:rect(workspace),documentWidth:document.documentElement.clientWidth,scrollbarGutter:getComputedStyle(document.documentElement).scrollbarGutter};
    }`,[root,grid]);
    const settled=await geometry(selector,page==='dashboard'?'.approved-primary-grid':page==='planning'&&width>=3400?'.planning-wide-split':page==='recurring'&&width>=3400?'.recurring-wide-split':null);
    const url=new URL(baseUrl);url.searchParams.set('page',page);url.searchParams.set('visual','1');url.searchParams.set('save','loading');
    await c.send('Page.navigate',{url:url.href});
    await waitFor("function(href,page){return location.href===href&&document.readyState==='complete'&&!!document.querySelector('[data-skeleton-page='+page+']>.skeleton-page-stack')}",'target route skeleton '+page,[url.href,page]);
    const loading=await geometry('[data-skeleton-page='+page+']>.skeleton-page-stack',page==='dashboard'?'.skeleton-primary-accounts':page==='planning'&&width>=3400?'.planning-wide-split':page==='recurring'&&width>=3400?'.recurring-wide-split':null);
    await assertThemePage('light',page);
    const same=(a,b)=>a&&b&&Math.abs(a.left-b.left)<=2&&Math.abs(a.right-b.right)<=2&&Math.abs(a.width-b.width)<=2;
    // CSSOM viewport clientWidth excludes an actual classic scrollbar, not
    // necessarily the reserved gutter. Compare rendered boxes instead; keep
    // clientWidth as diagnostics and the original two-pixel tolerance.
    await shot(`desktop-target-${width}x${height}-${page}-loading-axis`,'light',null);
    assert(settled?.scrollbarGutter==='stable'&&loading?.scrollbarGutter==='stable'&&same(settled.workspace,loading.workspace),'stable document scrollbar gutter preserves rendered workspace axis '+page+' '+width+': '+JSON.stringify({settled,loading}));
    assert(same(settled?.root,loading?.root),'loading and settled workspaces share one horizontal axis '+page+' '+width+': '+JSON.stringify({settled,loading}));
    if(page==='dashboard')assert(same(settled.grid,loading.grid),'loading and settled Dashboard account grids share one horizontal axis '+width+': '+JSON.stringify({settled,loading}));
    if(page==='planning'&&width>=3400)assert(same(settled.grid,loading.grid),'loading and settled 4K Planning split share one horizontal axis '+width+': '+JSON.stringify({settled,loading}));
    if(page==='recurring'&&width>=3400)assert(same(settled.grid,loading.grid),'loading and settled 4K Recurring split share one horizontal axis '+JSON.stringify({settled,loading}));
    console.log('Loading axis passed '+page+' '+width+'x'+height+': '+JSON.stringify({settled,loading}));
  };
  const auditSelectedDesktop=async()=>{
  console.log('Theme system QA: owner-selected desktop composition');
  // Audit exactly the owner-selected ultrawide and 4K CSS viewports,
  // covering every route once without duplicating the full theme matrix.
  // Existing responsive regressions below remain independent safety gates.
  const loadingAxisFailures=[];
  for(const [width,height] of [[2560,1080],[3840,2160]]){
    await viewport(width,height,false);
    for(const page of Object.keys(pages)){
      await applyTheme('light');await navigate(page,pages[page]);await applyTheme('light');
      await assertThemePage('light',page);
      if(page==='dashboard')await waitForTargetDashboardCharts();
      await shot(`desktop-target-${width}x${height}-${page}`,'light',page);
      await assertFocusedDesktop(page,width);
      await assertWideSpecializedComposition(page,width);
      if(page==='credit'){
        const stage=await c.call(`function(){
          const page=document.querySelector('.credit-card-redesign-page'),stage=page?.querySelector('.credit-card-stage:not([data-credit-new-draft])');
          const card=stage?.querySelector('.credit-card-stage-card'),stats=stage?.querySelector('.credit-card-stage-stats');
          if(!page||!stage||!card||!stats)return null;
          const p=page.getBoundingClientRect(),s=stage.getBoundingClientRect(),c=card.getBoundingClientRect(),t=stats.getBoundingClientRect();
          return {pageWidth:p.width,width:s.width,centerError:Math.abs((p.left+p.right-s.left-s.right)/2),sideBySide:c.right<=t.left+1,contained:c.left>=s.left-1&&t.right<=s.right+1};
        }`);
        assert(stage&&stage.pageWidth>=1499&&stage.pageWidth<=1501&&stage.width<=1501&&stage.width>=1499&&stage.centerError<=2&&stage.sideBySide&&stage.contained,'wide desktop Credit keeps card and finance summary in one bounded composition '+width+': '+JSON.stringify(stage));
      }
      if(focusedDesktopOnly)await captureTargetDetails(width,height,page);
      try{await assertTargetLoadingAxis(page,width,height)}catch(error){loadingAxisFailures.push(error instanceof Error?error.message:String(error));console.error('Loading axis failure:',loadingAxisFailures.at(-1))}
      // The sparse composition must not narrow a real multi-bank gallery.
      if(page==='cards'){
        await navigate(page,pages[page],'cards-rich');await applyTheme('light');
        await assertThemePage('light',page);
        await shot(`desktop-target-${width}x${height}-cards-rich`,'light',page);
        const rich=await c.call(`function(){
          const root=document.querySelector('.cards-prototype-page'),gallery=root?.querySelector('.cards-workspace'),recent=root?.querySelector('.cards-surrounding-recent'),cols=[...document.querySelectorAll('.cards-bank-column')];
          if(!root||!gallery||!recent)return null;
          const p=root.getBoundingClientRect(),g=gallery.getBoundingClientRect(),r=recent.getBoundingClientRect();
          return {focused:root.classList.contains('page-stack--focused'),single:gallery.dataset.singleBank==='true',width:p.width,gallery:g.width,recentTop:r.top,galleryBottom:g.bottom,columns:cols.map(node=>node.getBoundingClientRect().width)};
        }`);
        assert(rich&&!rich.focused&&!rich.single&&rich.width>=1900&&rich.gallery>=rich.width-2&&rich.recentTop>=rich.galleryBottom-1&&rich.columns.length===5&&rich.columns.every(w=>w>0&&w<=391),'multi-bank Cards retains the full-width bounded-column gallery '+width+': '+JSON.stringify(rich));
      }
    }
  }
  assert(loadingAxisFailures.length===0,'owner-selected loading axis failures:\n'+loadingAxisFailures.join('\n'));
  };

  if(focusedDesktopOnly){
    await auditSelectedDesktop();
    c.close();console.log('Owner-selected desktop focused rendered QA passed.');
  }else{
  console.log('Theme system QA: full Light/Dark desktop + mobile route matrix');
  for(const theme of ['light','dark']){
    for(const item of [{mode:'desktop',width:1440,height:900,mobile:false},{mode:'mobile',width:375,height:812,mobile:true}]){
      await viewport(item.width,item.height,item.mobile);
      for(const [page,heading] of Object.entries(pages)){
        await applyTheme(theme);await navigate(page,heading);const applied=await applyTheme(theme);assert(applied.theme===theme&&applied.pref===theme&&applied.stored===theme,`${theme} preference is explicit and persisted`);await assertThemePage(theme,page);if(item.mode==='desktop'&&page==='transactions')await assertLedgerPresentation(theme);if(item.mode==='desktop'&&page==='attention')await assertAttentionPresentation(theme);await shot(`${theme}-${page}-${item.mode}`,theme,page);if(item.mode==='desktop')await assertSharedDesktopGeometry(theme,page);
      }
    }
  }

  await auditSelectedDesktop();

  console.log('Theme system QA: representative tablet parity');
  await viewport(820,900,false);
  for(const theme of ['light','dark'])for(const [page,heading] of Object.entries(pages)){if(!tabletPages.has(page))continue;await applyTheme(theme);await navigate(page,heading);await applyTheme(theme);await assertThemePage(theme,page);await shot(`${theme}-${page}-tablet`,theme,page)}

  console.log('Theme system QA: large-text responsive geometry');
  for(const width of [320,375,390,768,1440,2560]){
    await viewport(width,900,width<=680);
    const url=new URL(baseUrl);url.searchParams.set('page','transactions');url.searchParams.set('visual','1');url.searchParams.set('text','large');
    await c.send('Page.navigate',{url:url.href});
    await waitFor("function(){return document.documentElement.dataset.textSize==='large'&&(document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')}",'large-text ledger');
    await applyTheme(width===390||width===2560?'dark':'light');
    const geometry=await c.call(`function(){
      const visible=node=>node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden';
      const buttons=[...document.querySelectorAll('.mobile-nav button')].filter(visible);
      const labels=buttons.map(button=>{
        const label=button.querySelector('span'),range=document.createRange();range.selectNodeContents(label);
        const b=button.getBoundingClientRect(),t=range.getBoundingClientRect();
        return {size:parseFloat(getComputedStyle(label).fontSize),within:t.left>=b.left-1&&t.right<=b.right+1&&t.top>=b.top-1&&t.bottom<=b.bottom+1};
      });
      return {overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth,labels,heading:parseFloat(getComputedStyle(document.querySelector('#main-workspace h1')).fontSize)};
    }`);
    assert(geometry.overflow<=1&&geometry.heading>=24,'large-text ledger fits viewport '+width+': '+JSON.stringify(geometry));
    if(width<=680)assert(geometry.labels.length===6&&geometry.labels.every(label=>label.size>=10&&label.within),'mobile navigation labels remain readable and contained '+width+': '+JSON.stringify(geometry));
    if(width>=1440){
      const labels=await c.call(inspectIconPresentation.toString(),['.transactions-category-cell>span:not(.finance-icon),.transactions-description-main,.transactions-account-name,.transactions-approved-table td.amount,.transactions-approved-table td.balance','label']);
      assert(labels.count>0&&labels.failures.length===0,'large-text desktop ledger retains complete identity and amount labels '+width+': '+JSON.stringify(labels));
      const filters=await c.call(`function(){const host=document.querySelector('.transactions-approved-filters'),inputs=[...host.querySelectorAll('.owned-select-shell .owned-input')];const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');return {columns:getComputedStyle(host).gridTemplateColumns.split(/\\s+/).length,labels:inputs.map(input=>{const s=getComputedStyle(input);ctx.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;return {width:input.clientWidth,available:input.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),text:ctx.measureText(input.value).width}})}}`);
      assert(filters.labels.length>=3&&filters.labels.every(label=>label.text<=label.available+1),'large-text filter selections retain complete visible labels '+width+': '+JSON.stringify(filters));
      if(width===1440)assert(filters.columns===3,'large-text desktop filters reflow before truncating selected labels');
    }
    await shot('large-text-transactions-'+width,width===390||width===2560?'dark':'light','transactions');
  }

  console.log('Theme system QA: appearance radio label fit at actual panel widths');
  for(const [width,textSize,theme] of [[1100,'compact','light'],[1100,'normal','light'],[1100,'large','dark'],[1000,'large','light'],[980,'large','dark'],[1440,'large','light'],[820,'normal','dark'],[375,'normal','dark'],[375,'large','light'],[320,'large','dark']]){
    await viewport(width,width===1100?760:900,width<=680);
    const url=new URL(baseUrl);url.searchParams.set('page','settings');url.searchParams.set('state','settings-tabs');url.searchParams.set('visual','1');url.searchParams.set('text',textSize);
    await c.send('Page.navigate',{url:url.href});
    await waitFor("function(size){return document.documentElement.dataset.textSize===size&&document.querySelectorAll('.settings-general-appearance button[role=radio]').length===6}",'appearance radios and text size ready',[textSize]);
    await applyTheme(theme);
    const fit=await c.call(inspectAppearanceChoiceFit.toString());
    assert(fit.failures.length===0,'appearance labels fit inside their actual button content boxes '+width+'/'+textSize+'/'+theme+': '+JSON.stringify(fit));
    await shot('settings-appearance-fit-'+width+'-'+textSize+'-'+theme,theme,'settings');
  }

  console.log('Theme system QA: Settings switching, selection and focus contract');
  await viewport(1440,900,false);await navigate('settings',pages.settings);await applyTheme('dark');
  // navigate() deliberately reveals the privacy control via click. Script focus
  // alone inherits the last input modality and does not guarantee :focus-visible.
  // Start at the preceding selected text-size radio, then exercise real Tab.
  const textStart=await c.call("function(){const selected=document.querySelector('[role=radiogroup][aria-label=\"Μέγεθος κειμένου\"] [aria-checked=true]');selected?.focus();return Boolean(selected&&document.activeElement===selected&&selected.tabIndex===0)}");
  assert(textStart,'selected text-size radio is the preceding keyboard stop');
  await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  const settings=await c.call(`function(){const groups=[...document.querySelectorAll('[role="radiogroup"]')];const group=groups.find(node=>node.getAttribute('aria-label')==='Θέμα εμφάνισης');const buttons=[...group?.querySelectorAll('button')||[]];const selected=buttons.find(button=>button.getAttribute('aria-checked')==='true');const style=selected?getComputedStyle(selected):null;return {focused:document.activeElement===selected,focusVisible:Boolean(selected?.matches(':focus-visible')),activeLabel:document.activeElement?.textContent?.trim()||'',buttons:buttons.map(button=>button.innerText.trim()),selected:selected?.innerText||'',outlineWidth:style?.outlineWidth||'',outlineStyle:style?.outlineStyle||'',heading:document.querySelector('#main-workspace h1')?.textContent||''}}`);
  assert(settings.buttons.length===3,'Settings exposes exactly Σύστημα, Φωτεινό and Σκούρο theme choices');assert(settings.buttons.join('|')==='Σύστημα|Φωτεινό|Σκούρο',`Settings theme choices remain localized: ${JSON.stringify(settings.buttons)}`);assert(settings.selected.includes('Σκούρο'),'Σκούρο choice is selected');assert(settings.heading.includes('Ρυθμίσεις'),'theme selection preserves current route');assert(settings.focused&&settings.focusVisible&&parseFloat(settings.outlineWidth)>=2&&settings.outlineStyle!=='none','keyboard-focused selected theme control has a visible focus indicator: '+JSON.stringify(settings));await shot('dark-settings-selected-focus-desktop');
  const arrow=async key=>{await c.send('Input.dispatchKeyEvent',{type:'keyDown',key,code:key});await c.send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key})};
  const radioState="function(label){const group=[...document.querySelectorAll('[role=radiogroup]')].find(node=>node.getAttribute('aria-label')===label),buttons=[...group?.querySelectorAll('button[role=radio]')||[]],selected=buttons.find(button=>button.getAttribute('aria-checked')==='true');return Boolean(selected&&document.activeElement===selected&&selected.tabIndex===0&&buttons.filter(button=>button.tabIndex===0).length===1)}";
  assert(await c.call(radioState,['Θέμα εμφάνισης']),'selected theme is the only Tab stop in its radio group');
  await arrow('ArrowRight');
  await waitFor("function(){return document.documentElement.dataset.themePreference==='system'&&localStorage.getItem('myfinhub.theme')==='system'}",'theme ArrowRight wraps Dark to System and persists');
  await waitFor(radioState,'theme radio focus follows selection',['Θέμα εμφάνισης']);
  await arrow('End');
  await waitFor("function(){return document.documentElement.dataset.themePreference==='dark'}",'theme End returns to Dark');
  await waitFor(radioState,'theme radio End focus',['Θέμα εμφάνισης']);
  const sizeFocused=await c.call("function(){const group=[...document.querySelectorAll('[role=radiogroup]')].find(node=>node.getAttribute('aria-label')==='Μέγεθος κειμένου'),selected=group?.querySelector('[aria-checked=true]');selected?.focus();return Boolean(selected)}");
  assert(sizeFocused&&await c.call(radioState,['Μέγεθος κειμένου']),'selected text size is the only Tab stop in its radio group');
  await arrow('End');
  await waitFor("function(){return document.documentElement.dataset.textSize==='large'}",'text-size End selects large');
  await waitFor(radioState,'text-size radio focus follows selection',['Μέγεθος κειμένου']);
  await arrow('ArrowLeft');
  await waitFor("function(){return document.documentElement.dataset.textSize==='normal'}",'text-size ArrowLeft restores normal');
  await waitFor(radioState,'text-size radio ArrowLeft focus',['Μέγεθος κειμένου']);
  await c.call("function(){document.querySelector('[role=radiogroup][aria-label=\"Θέμα εμφάνισης\"] [aria-checked=true]')?.focus();return true}");
  const switched=await c.call(`async function(){const before={theme:document.documentElement.dataset.theme,pref:document.documentElement.dataset.themePreference,stored:localStorage.getItem('myfinhub.theme')};const group=[...document.querySelectorAll('[role="radiogroup"]')].find(node=>node.getAttribute('aria-label')==='Θέμα εμφάνισης');const target=[...group.querySelectorAll('button')].find(button=>button.querySelector('b')?.innerText.trim()==='Φωτεινό');const disabled=target.disabled;target.click();await new Promise(resolve=>setTimeout(resolve,160));return {before,disabled,theme:document.documentElement.dataset.theme,pref:document.documentElement.dataset.themePreference,stored:localStorage.getItem('myfinhub.theme'),heading:document.querySelector('#main-workspace h1')?.textContent||'',selected:target.getAttribute('aria-checked')}}`);
  assert(switched.theme==='light'&&switched.pref==='light'&&switched.stored==='light',`Settings Φωτεινό choice applies and persists locally: ${JSON.stringify(switched)}`);assert(switched.heading.includes('Ρυθμίσεις'),'theme switch does not navigate away');assert(switched.selected==='true','theme radio semantics update after switching');await shot('light-settings-selected-desktop');

  console.log('Theme system QA: System preference follows OS emulation');
  await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]});let system=await applyTheme('system');assert(system.theme==='dark'&&system.pref==='system','System preference resolves OS dark');
  await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});system=await applyTheme('system');assert(system.theme==='light'&&system.pref==='system','System preference resolves OS light');
  await c.send('Emulation.setEmulatedMedia',{features:[]});

  console.log('Theme system QA: actual app startup applies persisted theme before authenticated workspace resolution');
  await c.call("function(){localStorage.setItem('myfinhub.theme','dark');return true}");const rootUrl=new URL('/',baseUrl).href;await c.send('Page.navigate',{url:rootUrl});await waitFor("function(){return document.readyState==='complete'&&document.documentElement.dataset.theme==='dark'}",'actual app dark startup');const startup=await c.call("function(){return {theme:document.documentElement.dataset.theme,style:!!document.getElementById('myfinhub-semantic-theme'),body:document.body?.innerText||''}}");assert(startup.theme==='dark'&&startup.style,'actual app boot initializes persisted Dark theme before normal rendering completes');await shot('dark-actual-app-startup');

  console.log('Theme system QA: dark modal/focus and grayscale semantic review evidence');
  await c.send('Page.navigate',{url:baseUrl});await waitFor("function(){return document.readyState==='complete'&&!!document.querySelector('#main-workspace')}",'QA workspace restored');await applyTheme('dark');await c.call("function(){document.querySelector('[data-global-quick-entry=\"desktop\"]')?.click();return true}");await waitFor("function(){return !!document.querySelector('.quick-modal')}",'Quick Entry modal');await c.call("function(){const input=document.querySelector('.quick-modal input:not([type=hidden])');input?.focus();return true}");const darkControl=await computedContrast('.quick-modal input:not([type=hidden])');assert(darkControl&&darkControl.textContrast>=4.5,`dark control text contrast is readable: ${JSON.stringify(darkControl)}`);assert(darkControl&&darkControl.borderContrast>=3,`dark control border contrast identifies the control: ${JSON.stringify(darkControl)}`);await shot('dark-quick-entry-focus-desktop');
  await c.call("function(){document.querySelector('.quick-modal header button')?.click();return true}");await navigate('reports',pages.reports);await applyTheme('dark');await c.call("function(){document.documentElement.style.filter='grayscale(1)';return true}");await shot('dark-reports-grayscale-desktop');await c.call("function(){document.documentElement.style.filter='';return true}");
  await navigate('attention',pages.attention);await applyTheme('light');await c.call("function(){document.documentElement.style.filter='grayscale(1)';return true}");await shot('light-attention-grayscale-desktop');await c.call("function(){document.documentElement.style.filter='';return true}");

  console.log('Theme system QA: dark mobile More menu semantic surface and control contrast');
  await viewport(375,812,true);await navigate('dashboard',pages.dashboard);await applyTheme('dark');const openedMore=await c.call("function(){const button=document.querySelector('button[aria-label=\"Περισσότερες ενότητες\"]');if(!button)return false;button.click();return true}");assert(openedMore,'dark mobile More menu trigger is available');await waitFor("function(){return !!document.querySelector('.mobile-more-menu')}",'dark mobile More menu');await sleep(220);const darkMoreMenu=await computedContrast('.mobile-more-menu');const darkMoreControl=await computedContrast('.mobile-more-menu nav button:not(.active),.mobile-more-menu>div>button:not(.active)');assert(darkMoreMenu&&darkMoreMenu.backgroundLuminance<.12,`dark mobile More menu uses a dark semantic surface: ${JSON.stringify(darkMoreMenu)}`);assert(darkMoreControl&&darkMoreControl.textContrast>=4.5,`dark mobile More menu text contrast is readable: ${JSON.stringify(darkMoreControl)}`);assert(darkMoreControl&&darkMoreControl.borderContrast>=3,`dark mobile More menu control border contrast is distinguishable: ${JSON.stringify(darkMoreControl)}`);await shot('dark-mobile-more-menu-contrast');

  console.log('Theme system QA: dark mobile Reports and Settings semantic surfaces');
  await viewport(375,812,true);await navigate('reports',pages.reports);await applyTheme('dark');
  const darkMobileReportCard=await computedContrast('.report-financial-picture');
  const darkMobileComparison=await computedContrast('.report-comparison-panel');
  const darkMobileOperations=await computedContrast('.report-upcoming-card');
  assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');if(!button||button.getAttribute('aria-pressed')!=='true')return false;button.click();return true}"),'deliberately mask Reports for privacy placeholder contrast');
  await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='false'&&Boolean(document.querySelector('.private-report-placeholder'))}",'dark mobile masked Reports placeholder');
  const darkMobilePrivate=await computedContrast('.private-report-placeholder');
  for(const [label,state] of [['report KPI',darkMobileReportCard],['comparison',darkMobileComparison],['operations',darkMobileOperations],['privacy placeholder',darkMobilePrivate]]){
    assert(state&&state.backgroundLuminance<.12,`dark mobile Reports ${label} uses a dark semantic surface: ${JSON.stringify(state)}`);
    assert(state&&state.textContrast>=4.5,`dark mobile Reports ${label} text contrast is readable: ${JSON.stringify(state)}`);
  }
  await shot('dark-mobile-reports-semantic-surfaces');
  await navigate('settings',pages.settings);await applyTheme('dark');
  const darkMobileSettingsPanel=await computedContrast('.settings-general-grid>.panel');
  const darkMobileSettingsAction=await computedContrast('.text-size-picker button');
  const darkMobileTechnical=await computedContrast('.keyboard-shortcuts-panel');
  assert(darkMobileSettingsPanel&&darkMobileSettingsPanel.backgroundLuminance<.12,`dark mobile Settings panel uses a dark semantic surface: ${JSON.stringify(darkMobileSettingsPanel)}`);
  assert(darkMobileSettingsAction&&darkMobileSettingsAction.backgroundLuminance<.12,`dark mobile Settings action uses a dark semantic surface: ${JSON.stringify(darkMobileSettingsAction)}`);
  assert(darkMobileSettingsAction&&darkMobileSettingsAction.textContrast>=4.5,`dark mobile Settings action text contrast is readable: ${JSON.stringify(darkMobileSettingsAction)}`);
  assert(darkMobileTechnical&&darkMobileTechnical.backgroundLuminance<.12,`dark mobile keyboard/settings support panel uses a dark semantic surface: ${JSON.stringify(darkMobileTechnical)}`);
  await shot('dark-mobile-settings-semantic-surfaces');

  console.log('Theme system QA: dark high-fidelity surface parity');
  await viewport(1440,900,false);await navigate('dashboard',pages.dashboard);await applyTheme('dark');const darkDashboardCard=await computedContrast('.approved-account-card');assert(darkDashboardCard&&darkDashboardCard.backgroundLuminance<.12,`dark Dashboard account card is a dark surface: ${JSON.stringify(darkDashboardCard)}`);assert(darkDashboardCard&&darkDashboardCard.textContrast>=4.5,`dark Dashboard account card text contrast is readable: ${JSON.stringify(darkDashboardCard)}`);await shot('dark-dashboard-surface-parity-desktop');
  await navigate('transactions',pages.transactions);await applyTheme('dark');const darkLedgerCell=await computedContrast('.transactions-approved-table tbody td');assert(darkLedgerCell&&darkLedgerCell.backgroundLuminance<.12,`dark Transactions ledger cell is a dark surface: ${JSON.stringify(darkLedgerCell)}`);assert(darkLedgerCell&&darkLedgerCell.textContrast>=4.5,`dark Transactions ledger cell text contrast is readable: ${JSON.stringify(darkLedgerCell)}`);await shot('dark-transactions-surface-parity-desktop');
  await navigate('reports',pages.reports);await applyTheme('dark');const darkReportExecutive=await computedContrast('.report-financial-picture');assert(darkReportExecutive&&darkReportExecutive.backgroundLuminance<.12,`dark Reports executive picture is a dark semantic surface: ${JSON.stringify(darkReportExecutive)}`);assert(darkReportExecutive&&darkReportExecutive.textContrast>=4.5,`dark Reports executive picture text contrast is readable: ${JSON.stringify(darkReportExecutive)}`);await shot('dark-reports-financial-picture-parity-desktop');
  await navigate('dashboard',pages.dashboard);await applyTheme('dark');await c.call("function(){document.querySelector('[data-global-quick-entry=\"desktop\"]')?.click();return true}");await waitFor("function(){return !!document.querySelector('.quick-modal')}",'dark Quick Entry parity');const darkQuickFooter=await computedContrast('.quick-modal>footer');assert(darkQuickFooter&&darkQuickFooter.backgroundLuminance<.12,`dark Quick Entry footer is a dark surface: ${JSON.stringify(darkQuickFooter)}`);assert(darkQuickFooter&&darkQuickFooter.textContrast>=4.5,`dark Quick Entry footer text contrast is readable: ${JSON.stringify(darkQuickFooter)}`);await shot('dark-quick-entry-surface-parity-desktop');

  console.log('Theme system QA: forced colors preserve a real composite focus outline');
  const authUrl=new URL(baseUrl);authUrl.searchParams.set('screen','login');
  await c.send('Page.navigate',{url:authUrl.href});
  await waitFor("function(){return document.readyState==='complete'&&!!document.querySelector('#login-email')&&!!document.querySelector('#login-password')}",'forced colors Login');
  await c.send('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
  await c.call("function(){document.querySelector('#login-email').focus();return true}");
  for(const selector of ['#login-email','#login-password']){
    if(selector==='#login-password'){
      await c.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
      await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
    }
    const forced=await c.call(`async function(selector){await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const field=document.querySelector(selector),shell=field?.closest('.app-input-shell');const s=shell?getComputedStyle(shell):null,inner=field?getComputedStyle(field):null;return {mode:matchMedia('(forced-colors:active)').matches,focused:document.activeElement===field,focusVisible:field?.matches(':focus-visible'),fieldClass:field?.className,outer:parseFloat(s?.outlineWidth||'0'),style:s?.outlineStyle,inner:parseFloat(inner?.outlineWidth||'0'),innerStyle:inner?.outlineStyle,innerShadow:inner?.boxShadow,shadow:s?.boxShadow}}`,[selector]);
    assert(forced.mode&&forced.focused&&forced.outer>=2&&forced.style==='solid'&&forced.innerStyle==='none'&&forced.innerShadow==='none'&&forced.shadow==='none','forced colors retains a single visible composite field outline '+selector+': '+JSON.stringify(forced));
    await shot(selector==='#login-email'?'forced-colors-login-focused':'forced-colors-login-password-focused');
  }
  await c.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const reduced=await c.call("function(){const card=document.querySelector('.login-card'),style=getComputedStyle(card);return {media:matchMedia('(prefers-reduced-motion: reduce)').matches,animation:style.animationName,seconds:parseFloat(style.animationDuration),scroll:getComputedStyle(document.documentElement).scrollBehavior}}");
  assert(reduced.media&&(reduced.animation==='none'||reduced.seconds<=.00001)&&reduced.scroll==='auto','OS reduced motion disables Login entrance and smooth scrolling');
  await c.send('DOM.enable');await c.send('CSS.enable');
  const {root}=await c.send('DOM.getDocument');
  const fields=[];
  for(const selector of ['#login-email','#login-password']){
    const {nodeId}=await c.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert(nodeId,'login autofill field exists: '+selector);fields.push({selector,nodeId});
  }
  try{
    for(const theme of ['light','dark']){
      await applyTheme(theme);
      for(const {selector,nodeId} of fields){
        // Chrome's forced pseudo state exercises the real authored autofill
        // cascade, not a password-manager credential retrieval or submission.
        await c.call("function(selector){document.querySelector(selector).focus()}",[selector]);
        await c.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['autofill','focus','focus-visible']});
        // The authored shadow transitions from zero to the autofill inset. Sample
        // the settled cascade, not the first interpolated animation frame.
        await waitFor("function(selector){const field=document.querySelector(selector),shell=field.closest('.app-input-shell');return field.matches(':-webkit-autofill')&&![...field.getAnimations(),...shell.getAnimations()].some(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))}",'settled focused autofill '+selector,[selector]);
        const state=await c.call(`function(selector){
          const field=document.querySelector(selector),style=getComputedStyle(field),shell=getComputedStyle(field.closest('.app-input-shell'));
          const rgb=value=>(value.match(/[\\d.]+/g)||[]).slice(0,3).map(Number);
          const lum=value=>rgb(value).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
          const ink=style.webkitTextFillColor,bg=shell.backgroundColor,a=lum(ink),b=lum(bg);
          return {ink,bg,shadow:style.boxShadow,outerShadow:shell.boxShadow,innerOutline:parseFloat(style.outlineWidth),ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
        }`,[selector]);
        assert(state.shadow.includes('inset')&&state.shadow.includes('1000px')&&state.innerOutline===0&&state.outerShadow!=='none'&&state.ratio>=4.5,'focused autofill preserves semantic surface, readable text and outer ring '+theme+' '+selector+': '+JSON.stringify(state));
        await shot(theme+'-login-autofill-'+selector.slice(7));
        await c.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
      }
    }
  }finally{for(const {nodeId} of fields)await c.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]})}
  await c.send('Emulation.setEmulatedMedia',{features:[]});
  c.close();console.log('Theme system rendered QA passed.');
  }
}finally{child.kill('SIGTERM')}
