import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { inspectIconPresentation } from './icon-presentation-check.mjs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';
mkdirSync(evidenceDir,{recursive:true});
const chrome=execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for Recurring remediation QA.');
const port=9251;
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--user-data-dir=/tmp/myfinhub-recurring-remediation-qa-chrome','--no-sandbox','--disable-gpu','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<80;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
function inspectRecurringHistoryLayout(){
  const panel=document.querySelector('.recurring-cycle-overview:has(.recurring-paid-history)');
  if(!panel)return [{ok:false,reason:'missing history container'}];
  const style=getComputedStyle(panel);
  const contentWidth=panel.getBoundingClientRect().width-['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth'].reduce((sum,key)=>sum+(parseFloat(style[key])||0),0);
  const singleRow=contentWidth>=700;
  const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
  const sameBand=(a,b)=>Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
  const leftBefore=(a,b)=>a.right<=b.left+1;
  const round=b=>Object.fromEntries(['left','right','top','bottom','width','height'].map(key=>[key,Math.round(b[key]*10)/10]));
  return [...panel.querySelectorAll('.recurring-paid-history>article')].map(row=>{
    const title=row.querySelector('.semantic-list-title'),mark=title?.firstElementChild,copy=title?.lastElementChild,amount=row.querySelector(':scope>strong'),status=row.querySelector(':scope>span:not(.row-actions)'),actions=row.querySelector(':scope>.row-actions');
    if(!title||!mark||!copy||!amount||!status)return {ok:false,reason:'missing semantic lane',state:row.dataset.paymentState};
    const r=row.getBoundingClientRect(),t=title.getBoundingClientRect(),m=mark.getBoundingClientRect(),c=copy.getBoundingClientRect(),a=amount.getBoundingClientRect(),s=status.getBoundingClientRect(),x=actions?.getBoundingClientRect();
    const lanes=[t,a,s,...(x?[x]:[])];
    const contained=[t,m,c,a,s,...(x?[x]:[])].every(b=>b.width>0&&b.height>0&&b.left>=r.left-1&&b.right<=r.right+1&&b.top>=r.top-1&&b.bottom<=r.bottom+1);
    const separated=lanes.every((lane,i)=>lanes.slice(i+1).every(other=>!overlaps(lane,other)));
    // Match the explicit content-width grid contract, not an unconditional
    // second row. The compact lane must remain genuinely side by side.
    const arrangement=singleRow?lanes.every((lane,i)=>i===0||leftBefore(lanes[i-1],lane)&&sameBand(lanes[0],lane)):
      leftBefore(t,a)&&sameBand(t,a)&&s.top>=Math.max(t.bottom,a.bottom)-1&&(!x||leftBefore(s,x)||s.bottom<=x.top+1);
    const textFits=[copy,amount,status,...(actions?[actions]:[])].every(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1);
    const controlsFit=!actions||[...actions.querySelectorAll('button')].every(button=>{const b=button.getBoundingClientRect();return b.width>0&&b.height>0&&b.left>=x.left-1&&b.right<=x.right+1&&b.top>=x.top-1&&b.bottom<=x.bottom+1});
    const logoFits=leftBefore(m,c)&&sameBand(m,c)&&!overlaps(m,c);
    return {ok:contained&&separated&&arrangement&&textFits&&controlsFit&&logoFits,state:row.dataset.paymentState,singleRow,contentWidth:Math.round(contentWidth*10)/10,checks:{contained,separated,arrangement,textFits,controlsFit,logoFits},rects:{row:round(r),title:round(t),mark:round(m),copy:round(c),amount:round(a),status:round(s),actions:x?round(x):null}};
  });
}
const assert=(value,message)=>{if(!value)throw new Error(`Recurring remediation QA assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  const viewport=async(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const navigate=async()=>{const url=new URL(baseUrl);url.searchParams.set('page','recurring');url.searchParams.set('state','recurring-rich');await c.send('Page.navigate',{url:url.href});await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πάγια')&&document.querySelectorAll('[data-recurring-status=\"active\"]').length>=9}",'Recurring rich fixture');assert(await c.call("function(){const button=document.querySelector('.recurring-approved-page .privacy-toggle');const amount=document.querySelector('.recurring-summary-card div>b');return button?.getAttribute('aria-pressed')==='false'&&amount?.textContent?.includes('••••••')}"),'Recurring starts with masked amounts');assert(await c.call("function(){const button=document.querySelector('.recurring-approved-page .privacy-toggle');button?.click();return Boolean(button)}"),'Reveal through the real shared privacy toggle');await waitFor("function(){return document.querySelector('.recurring-approved-page .privacy-toggle')?.getAttribute('aria-pressed')==='true'&&!!document.querySelector('.recurring-summary-card .animated-amount')}",'revealed recurring summary');assert(await c.call("function(){const rows=[...document.querySelectorAll('[data-payment-order]')].filter(row=>row.getClientRects().length>0);const dates=rows.map(row=>row.dataset.paymentOrder);return dates.length>0&&dates.every((date,i)=>!i||date>=dates[i-1])}"),'visible obligations sorted by earliest payment date');await sleep(100)};
  const shot=async name=>{const result=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(result.data,'base64'))};
  const state=()=>c.call(`function(){const summaries=[...document.querySelectorAll('.recurring-summary-card')],summaryGrid=document.querySelector('.recurring-summary-grid'),workspace=document.querySelector('.recurring-active-workspace'),loanGroup=document.querySelector('.long-term-recurring'),inactive=document.querySelector('.inactive-recurring'),table=document.querySelector('.recurring-workspace-table'),pay=document.querySelector('.recurring-actions .pay-action'),manage=document.querySelector('.recurring-actions .icon-button'),helper=document.querySelector('.recurring-workspace-table td small');const rect=node=>{const r=node?.getBoundingClientRect();return r?{width:r.width,height:r.height,left:r.left,right:r.right}:null};const style=node=>node?getComputedStyle(node):null;const values=summaries.map(card=>card.querySelector('div>b'));return {summaryGrid:rect(summaryGrid),workspace:rect(workspace),loanGroup:rect(loanGroup),inactive:rect(inactive),table:rect(table),valueSizes:values.map(node=>parseFloat(style(node)?.fontSize||'0')),animatedSize:parseFloat(style(summaries[0]?.querySelector('.animated-amount'))?.fontSize||'0'),payImage:style(pay)?.backgroundImage||'',payBg:style(pay)?.backgroundColor||'',payColor:style(pay)?.color||'',payShadow:style(pay)?.boxShadow||'',payBorder:style(pay)?.borderTopColor||'',manageImage:style(manage)?.backgroundImage||'',manageBg:style(manage)?.backgroundColor||'',manageColor:style(manage)?.color||'',manageShadow:style(manage)?.boxShadow||'',manageBorder:style(manage)?.borderTopColor||'',helperSize:parseFloat(style(helper)?.fontSize||'0'),inactiveEmpty:inactive?.classList.contains('is-empty')||false,activeRows:document.querySelectorAll('[data-recurring-status=\"active\"]').length,cadenceOccurrences:[...document.querySelectorAll('.recurring-workspace-table tbody>tr[data-recurring-status=\"active\"]')].slice(0,3).map(row=>(row.textContent?.match(/Κάθε|μήνα|χρόνο/gi)||[]).length),overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}}`);

  // Assert actual text fragments and controls, not just whole-page overflow.
  const rowGeometry=()=>c.call(`function(){
    const rows=[...document.querySelectorAll('.recurring-workspace-table tr[data-recurring-status=active]')].filter(row=>row.getClientRects().length);
    const failures=[];
    const wrap=document.querySelector('.recurring-approved-table-wrap')?.getBoundingClientRect();
    const desktop=innerWidth>=1100;
    for(const row of rows){
      const amount=row.querySelector('td.amount'),actions=row.querySelector('td.actions'),a=amount.getBoundingClientRect(),b=actions.getBoundingClientRect();
      const range=document.createRange(),textRects=[];
      for(const node of amount.querySelectorAll('b,small')){range.selectNodeContents(node);textRects.push(...range.getClientRects())}
      const buttons=[...actions.querySelectorAll('button')].filter(node=>node.getClientRects().length).map(node=>node.getBoundingClientRect());
      const management=buttons.slice(1);
      if(desktop&&management.length>1&&management.some(rect=>Math.abs(rect.top-management[0].top)>1))failures.push(row.dataset.commandRecurringId+': fragmented management actions');
      const fits=(rect,cell)=>rect.left>=cell.left-1&&rect.right<=cell.right+1&&rect.top>=cell.top-1&&rect.bottom<=cell.bottom+1;
      const overlaps=(x,y)=>x.left<y.right-1&&x.right>y.left+1&&x.top<y.bottom-1&&x.bottom>y.top+1;
      if(!textRects.length||!buttons.length||textRects.some(rect=>!fits(rect,a)||buttons.some(button=>overlaps(rect,button)))||buttons.some(rect=>!fits(rect,b))||(desktop&&(!wrap||a.left<wrap.left-1||b.right>wrap.right+1)))failures.push(row.dataset.commandRecurringId);
    }
    return {rows:rows.length,failures};
  }`);
  const assertRowGeometry=async label=>{const result=await rowGeometry();assert(result.rows>0&&result.failures.length===0,'recurring amount text and action buttons remain in separate cells '+label+': '+JSON.stringify(result))};
  console.log('Recurring remediation QA: rich wide desktop');
  for(const width of [1100,1440,1920,2560]){await viewport(width,1100);await navigate();const current=await state();assert(current.activeRows>=9,'rich recurring fixture renders active obligations');assert(current.summaryGrid.width<=1501&&current.workspace.width<=1501&&(!current.loanGroup||current.loanGroup.width<=1501)&&current.overflow<=1,`${width}px recurring composition remains bounded and overflow-safe`);assert(current.valueSizes.length===2&&Math.abs(current.valueSizes[0]-current.valueSizes[1])<.6&&Math.abs(current.animatedSize-current.valueSizes[0])<.6,'monthly AnimatedAmount and next-date summary use equivalent metric typography');const transparent=value=>['rgba(0, 0, 0, 0)','transparent'].includes(value);const payEmphasized=(current.payImage&&current.payImage!=='none')||current.payShadow!=='none'||current.payBg!==current.manageBg||current.payBorder!==current.manageBorder;const manageQuiet=transparent(current.manageBg)&&(!current.manageImage||current.manageImage==='none')&&current.manageShadow==='none';assert(payEmphasized&&manageQuiet,'Payment remains visually stronger than lifecycle management actions');assert(current.helperSize>=10,'dense recurring helper metadata stays readable');assert(current.inactiveEmpty&&current.inactive.height<=55,'zero inactive history remains discoverable but lightweight');await assertRowGeometry(width+'px');await shot(`recurring-remediation-${width}`)}

  console.log('Recurring remediation QA: dark hierarchy');
  await c.call("async function(){localStorage.setItem('myfinhub.theme','dark');const mod=await import('/src/lib/theme.ts');mod.applyThemePreference('dark');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}");
  await viewport(1440,1100);await navigate();const dark=await state();
  const darkTransparent=value=>['rgba(0, 0, 0, 0)','transparent'].includes(value);const darkPayEmphasized=(dark.payImage&&dark.payImage!=='none')||dark.payShadow!=='none'||dark.payBg!==dark.manageBg||dark.payBorder!==dark.manageBorder;const darkManageQuiet=darkTransparent(dark.manageBg)&&(!dark.manageImage||dark.manageImage==='none')&&dark.manageShadow==='none';
  assert(dark.helperSize>=10&&darkPayEmphasized&&darkManageQuiet&&dark.overflow<=1,'dark recurring hierarchy/readability remains intact');
  await assertRowGeometry('dark 1440px');
  await shot('recurring-remediation-dark-1440');


  console.log('Recurring remediation QA: explicit December/January cycles, actual November carry and receipt states');
  const cycleUrl=new URL(baseUrl);cycleUrl.searchParams.set('page','recurring');cycleUrl.searchParams.set('state','recurring-cycles');
  const loadCycles=async(width,height,theme)=>{
    await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<681});
    await c.send('Page.navigate',{url:cycleUrl.href});
    await waitFor(`function(){return !!document.querySelector('[data-command-recurring-id="qa-cycle-paid"]')&&document.querySelector('.privacy-toggle')?.getAttribute('aria-pressed')==='false'}`,'masked December cycle fixture');
    await c.call(`async function(theme){localStorage.setItem('myfinhub.theme',theme);const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(theme);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return true}`,[theme]);
  };
  const cycles=()=>c.call(`function(){const visible=[...document.querySelectorAll('[data-payment-order]')].filter(row=>row.getClientRects().length);const get=id=>visible.find(row=>row.dataset.commandRecurringId===id);const read=(id,selector)=>[...(get(id)?.querySelectorAll(selector)||[])].map(node=>node.textContent||'').join(' | ');const history=[...document.querySelectorAll('[data-recurring-payment-date]')];return {order:visible.map(row=>row.dataset.paymentOrder),groups:[...document.querySelectorAll('[data-payment-group]')].filter(row=>row.getClientRects().length).map(row=>row.dataset.paymentGroup),states:Object.fromEntries(visible.map(row=>[row.dataset.commandRecurringId,row.dataset.paymentState])),unknownPrice:get('qa-cycle-unknown-price')?.textContent.includes('Άγνωστο ποσό'),undatedPending:!!get('qa-cycle-undated')?.querySelector('.recurring-pending'),paid:read('qa-cycle-paid','.recurring-paid'),next:read('qa-cycle-paid','.recurring-pending'),missed:read('qa-cycle-missed','.recurring-overdue'),partial:read('qa-cycle-partial','.recurring-overdue'),history:history.map(row=>({date:row.dataset.recurringPaymentDate,text:row.textContent||'',paid:!!row.querySelector('.recurring-paid'),state:row.dataset.paymentState})),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2,summary:document.querySelector('.recurring-cycle-metrics')?.textContent||'',unverified:!!document.querySelector('[aria-label="Πληρωμές και εκκρεμότητες μήνα"] [role=status]')}}`);
  const toggle=async()=>assert(await c.call("function(){const button=document.querySelector('.recurring-approved-page .privacy-toggle');button?.click();return Boolean(button)}"),'cycle privacy control');
  for(const [width,height,label] of [[1440,1000,'desktop'],[834,1112,'tablet'],[720,1000,'narrow-desktop'],[375,812,'mobile'],[3840,2160,'4k']]){
    for(const theme of ['light','dark']){
      await loadCycles(width,height,theme);
      const masked=await cycles();
      assert(masked.history.length===2&&masked.history.every(row=>row.text.includes('••••••'))&&masked.missed.includes('••••••')&&masked.next.includes('••••••'),'masked actual and upcoming cycle amounts '+label+' '+theme);
      await toggle();await waitFor("function(){return document.querySelector('.recurring-approved-page .privacy-toggle')?.getAttribute('aria-pressed')==='true'}",'cycle reveal');
      const detail=await cycles();
      assert(detail.order.every((date,i)=>!i||date>=detail.order[i-1])&&detail.order[0]==='2026-11-28','oldest recognized overdue precedes later cycles');
      assert(detail.paid.includes('06/12/2026')&&detail.next.includes('05/01/2027')&&detail.missed.includes('28/11/2026')&&detail.partial.includes('03/12/2026'),'actual paid date, next cycle and missed/partial obligations stay independent: '+JSON.stringify(detail));
      assert(detail.groups.join('|')==='overdue|upcoming|undated'&&detail.states['qa-cycle-missed']==='overdue'&&detail.states['qa-cycle-partial']==='overdue'&&detail.states['qa-cycle-paid']==='upcoming'&&detail.states['qa-cycle-undated']==='undated'&&!detail.undatedPending&&detail.unknownPrice,'canonical obligation groups separate overdue, next and unknown dates/prices');
      assert(detail.history.map(row=>row.state).join('|')==='partial|paid','partial actual payments are never styled as settled');
      assert(detail.history.map(row=>row.date).join('|')==='2026-12-04|2026-12-06'&&!detail.history[0].paid&&detail.history[1].paid&&!detail.overflow,'history uses actual chronological dates and distinct partial/paid text');
      const historyCaption='[aria-label="Ιστορικό πληρωμών παγίων"] .filter-label>span:first-child';
      const captionText=await c.call("function(selector){return document.querySelector(selector)?.textContent?.trim()}",[historyCaption]);
      assert(captionText==='Μήνας πληρωμής','history contrast measures the actual month caption, not the owned select shell');
      const historyLabel=await c.call(inspectIconPresentation.toString(),[historyCaption,'text']);
      assert(historyLabel.count===1&&historyLabel.failures.length===0,'history month label retains 4.5:1 text contrast '+label+' '+theme+' '+JSON.stringify(historyLabel));
      await c.call("function(){document.querySelector('.recurring-paid-history')?.scrollIntoView({block:'center',behavior:'instant'});return true}");await sleep(150);
      const historyLayout=await c.call(inspectRecurringHistoryLayout.toString());
      await shot('recurring-paid-history-'+theme+'-'+label);
      console.log('Recurring history lanes '+label+' '+theme+': '+JSON.stringify(historyLayout));
      assert(historyLayout.length===2&&historyLayout.every(row=>row.ok),'paid history logo, amount, cycle status and actions have non-overlapping lanes '+label+' '+theme+' '+JSON.stringify(historyLayout));
      if(label==='narrow-desktop'){
        const narrow=await c.call("function(){const list=document.querySelector('.mobile-recurring-list'),table=document.querySelector('.recurring-approved-table-wrap');const rows=[...list.querySelectorAll('[data-recurring-status=active]')];return {list:!!list.getClientRects().length,table:!!table.getClientRects().length,rows:rows.length,pay:rows.every(row=>row.querySelector('.mobile-pay-action')?.getClientRects().length),menu:rows.every(row=>row.querySelector('.mobile-action-menu summary')?.getClientRects().length),overflow:document.documentElement.scrollWidth>innerWidth+1}}");
        assert(narrow.list&&!narrow.table&&narrow.rows===5&&narrow.pay&&narrow.menu&&!narrow.overflow,'narrow desktop uses the complete accessible payment/lifecycle list '+theme);
      }else if(width>680)await assertRowGeometry(label+' '+theme);
      await c.call(`function(){const row=[...document.querySelectorAll('[data-command-recurring-id="qa-cycle-missed"]')].find(node=>node.getClientRects().length);row?.scrollIntoView({block:'center',behavior:'instant'});return true}`);await sleep(150);
      await shot('recurring-cycle-'+theme+'-'+label);
      if(label==='tablet'){
        assert(await c.call("function(){const wrap=document.querySelector('.recurring-approved-table-wrap');const table=wrap?.querySelector('table');if(!wrap||!table)return false;wrap.scrollLeft=wrap.scrollWidth;const cell=table.querySelector('tr[data-recurring-status=active] td.actions'),box=wrap.getBoundingClientRect(),r=cell?.getBoundingClientRect();return !!r&&r.right<=box.right+2&&r.left>=box.left-2}"),'tablet scroll reaches full action cell');
        await shot('recurring-cycle-'+theme+'-tablet-actions');
      }
    }
  }
  await loadCycles(1440,1000,'light');await toggle();
  const select=async(label,option)=>{
    assert(await c.call(`function(label){const input=document.querySelector('input[aria-label="'+label+'"]');input?.click();return Boolean(input)}`,[label]),'cycle selector '+label);
    await waitFor(`function(label){return !![...document.querySelectorAll('.owned-select-popover')].find(node=>node.getAttribute('aria-label')===label)}`,'cycle selector options',[label]);
    assert(await c.call(`function(label,option){const root=[...document.querySelectorAll('.owned-select-popover')].find(node=>node.getAttribute('aria-label')===label);const item=[...(root?.querySelectorAll('[role=option]')||[])].find(node=>(node.textContent||'').trim()===option);item?.click();return Boolean(item)}`,[label,option]),'cycle selector option '+option);
  };
  await select('Μήνας πληρωμής','2026-11');
  await waitFor(`function(){const rows=[...document.querySelectorAll('[data-recurring-payment-date]')];return rows.length===1&&rows[0].dataset.recurringPaymentDate==='2026-11-02'&&rows[0].textContent.includes('QA Ανενεργό')}`,'inactive service remains in November actual history');
  await select('Μήνας πληρωμής','2026-12');
  const setMode=async mode=>c.call(`function(mode){const url=new URL(location.href);for(const key of ['quick-event-save-rejected','quick-event-save-pending','quick-event-save-ambiguous'])url.searchParams.delete(key);if(mode)url.searchParams.set(mode,'1');history.replaceState(history.state,'',url.href);return true}`,[mode]);
  const openPayment=async()=>{
    assert(await c.call(`function(){const row=[...document.querySelectorAll('[data-command-recurring-id="qa-cycle-missed"]')].find(node=>node.getClientRects().length);const button=row?.querySelector('.pay-action');button?.click();return Boolean(button)}`),'oldest overdue payment reachable');
    await waitFor("function(){return !!document.querySelector('#context-quick-title')}",'recurring payment editor');
    assert(await c.call(`function(){const m=document.querySelector('.contextual-quick-modal');return m?.querySelector('input[aria-label="Κύκλος υποχρέωσης"]')?.value===new Intl.DateTimeFormat('el-GR',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date('2026-11-28T12:00:00Z'))&&m?.querySelector('input[data-autofocus="true"]')?.value.includes('12')}`),'explicit overdue target prefilled separately from actual date');
  };
  const submit=()=>c.call(`function(){const b=document.querySelector('.contextual-quick-modal .editor-actions button.save-button');b?.click();b?.click();return Boolean(b)}`);
  const attempts=()=>c.call("function(){return Number(document.documentElement.dataset.qaQuickEventAttempts||0)}");
  await openPayment();
  const before=await attempts();await setMode('quick-event-save-rejected');assert(await submit(),'recurring conflict submit');
  await waitFor("function(){return !!document.querySelector('#context-quick-error')&&!document.querySelector('.contextual-quick-modal .editor-actions button.save-button')?.disabled}",'definite rejection allows correction');
  assert(await attempts()===before+1&&(await cycles()).history.length===2,'rejected recurring receipt never adds a payment');
  await setMode('quick-event-save-pending');assert(await submit(),'recurring pending submit');
  await waitFor("function(){return typeof globalThis.__myfinhubQaCompleteQuickEventReceipt==='function'&&document.querySelector('.contextual-quick-modal .editor-actions button.save-button')?.disabled===true}",'one in-flight recurring receipt');
  assert(await attempts()===before+2&&(await cycles()).history.length===2&&(await cycles()).unverified,'pending recurring write stays unconfirmed');
  await shot('recurring-cycle-receipt-pending');
  await c.call("function(){globalThis.__myfinhubQaCompleteQuickEventReceipt();delete globalThis.__myfinhubQaCompleteQuickEventReceipt;return true}");
  await waitFor("function(){return !document.querySelector('#context-quick-title')&&document.querySelectorAll('[data-recurring-payment-date]').length===3}",'confirmed late payment');
  const paid=await cycles();assert(paid.states['qa-cycle-missed']==='upcoming','confirmed late receipt moves only the settled obligation out of overdue group');assert(!paid.missed.includes('28/11/2026')&&paid.history.some(row=>row.date==='2026-12-08'&&row.text.includes('28/11/2026')),'late payment settles only its November target with December actual date');
  const history=async label=>{assert(await c.call(`function(label){const b=[...document.querySelectorAll('button')].find(node=>node.getAttribute('aria-label')===label&&!node.disabled&&node.getClientRects().length);b?.click();return Boolean(b)}`,[label]),'recurring history '+label)};
  await history('Αναίρεση τελευταίας αλλαγής');
  await waitFor("function(){return document.querySelectorAll('[data-recurring-payment-date]').length===2}",'recurring undo restores unpaid cycle');
  assert((await cycles()).missed.includes('28/11/2026')&&(await cycles()).states['qa-cycle-missed']==='overdue','undo restores original November obligation and its group');
  await history('Επαναφορά τελευταίας αναιρεμένης αλλαγής');
  await waitFor("function(){return document.querySelectorAll('[data-recurring-payment-date]').length===3}",'recurring redo restores actual payment');
  await history('Αναίρεση τελευταίας αλλαγής');
  await waitFor("function(){return document.querySelectorAll('[data-recurring-payment-date]').length===2}",'recurring final undo');
  await openPayment();await setMode('quick-event-save-ambiguous');
  const ambiguousBefore=await attempts();assert(await submit(),'ambiguous recurring submit');
  await waitFor("function(){return document.querySelector('#context-quick-error')?.textContent.includes('Μην την καταχωρίσεις ξανά')&&document.querySelector('.contextual-quick-modal .editor-actions button.save-button')?.disabled===true}",'ambiguous recurring receipt prevents replay');
  assert(await attempts()===ambiguousBefore+1&&(await cycles()).history.length===3&&(await cycles()).unverified&&!(await cycles()).history.some(row=>row.paid||row.state!=='unverified'),'unverified payment is never presented as confirmed green');
  await shot('recurring-cycle-receipt-unverified');
  c.close();console.log(`Recurring remediation QA passed. Evidence: ${evidenceDir}`);
}finally{child.kill('SIGTERM')}
