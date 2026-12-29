import { spawn, execFileSync } from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';mkdirSync(evidenceDir,{recursive:true});
const chrome=execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for owned-controls QA.');
const port=9224;
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--user-data-dir=/tmp/rheomiq-owned-controls-qa','--no-sandbox','--disable-gpu','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<60;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(250)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{
  constructor(url){this.url=url;this.id=0;this.pending=new Map()}
  async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}
  send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}
  async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}
  close(){this.ws?.close()}
}
const assert=(value,message)=>{if(!value)throw new Error(`Owned controls QA assertion failed: ${message}`)};
let c=null;
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());
  c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<70;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const clickText=async(selector,text)=>assert(await c.call("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>(item.textContent||'').includes(text));if(!node)return false;node.click();return true}",[selector,text]),`missing ${text}`);
  const clickAria=async label=>assert(await c.call("function(label){const node=[...document.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')===label);if(!node)return false;node.click();return true}",[label]),`missing ${label}`);
  const clickVisibleText=async(selector,text)=>assert(await c.call("function(selector,text){const visible=item=>{const style=getComputedStyle(item),rect=item.getBoundingClientRect();return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0};const node=[...document.querySelectorAll(selector)].find(item=>visible(item)&&(item.textContent||'').includes(text));if(!node)return false;node.click();return true}",[selector,text]),`missing visible ${text}`);
  const assertOwned=async(dialogClass,label)=>assert(await c.call("function(dialogClass){const dialog=document.querySelector('.'+dialogClass);if(!dialog)return false;const shells=[...dialog.querySelectorAll('.owned-input-shell')];return dialog.querySelectorAll('select,input[type=\"date\"]').length===0&&shells.length>0&&shells.every(shell=>{const input=shell.querySelector('input');return input&&parseFloat(getComputedStyle(input).fontSize)>=15.9&&((shell.classList.contains('owned-select-shell')&&input.getAttribute('role')==='combobox'&&input.getAttribute('aria-haspopup')==='dialog')||(shell.classList.contains('owned-date-shell')&&input.getAttribute('aria-haspopup')==='dialog'))})}",[dialogClass]),`${label} uses rendered app-owned controls`);
  const assertNoNativeSelects=async(label)=>assert(await c.call("function(){return document.querySelectorAll('.workspace select').length===0}"),`${label} has no native select controls`);
  const pressCompositeKey=async(key,shift=false)=>{
    const code=key==='Tab'?'Tab':key;
    const windowsVirtualKeyCode={Tab:9,ArrowLeft:37,ArrowRight:39,ArrowUp:38,ArrowDown:40,Home:36,End:35,PageUp:33,PageDown:34,Escape:27,Enter:13}[key];
    const modifiers=shift?8:0;
    await c.send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode,modifiers,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});
    await c.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode,modifiers});
  };
  const exerciseNestedSelect=async(dialogClass,label)=>{
    const selector='.'+dialogClass+' .owned-select-shell input[role="combobox"]';
    const triggerId=await c.call("function(selector){const input=document.querySelector(selector);return input?.id||''}",[selector]);
    if(!triggerId){assert(!await c.call("function(selector){return Boolean(document.querySelector(selector))}",[selector]),label+' existing selector has a stable trigger ID');return}
    const axNode=async(selector)=>{
      const {root}=await c.send('DOM.getDocument');
      const {nodeId}=await c.send('DOM.querySelector',{nodeId:root.nodeId,selector});
      assert(nodeId,label+' AX selector exists: '+selector);
      const {nodes}=await c.send('Accessibility.getPartialAXTree',{nodeId,fetchRelatives:false});
      return nodes[0];
    };
    const closed=await axNode(selector);
    assert(closed.role?.value==='combobox'&&closed.properties?.some(p=>p.name==='hasPopup'&&p.value.value==='dialog')&&closed.properties?.some(p=>p.name==='expanded'&&p.value.value===false),label+' closed AX combobox advertises dialog');
    assert(await c.call("function(id){const trigger=document.getElementById(id);if(!trigger||trigger.hasAttribute('aria-controls')||trigger.disabled)return false;trigger.focus();trigger.click();return true}",[triggerId]),label+' opens exact trigger without stale popup reference');
    await waitFor("function(id){const trigger=document.getElementById(id);const pop=document.getElementById(trigger?.getAttribute('aria-controls')||'');return Boolean(trigger?.getAttribute('aria-expanded')==='true'&&pop?.matches('[role=dialog][aria-modal=true]')&&pop.querySelector('[role=listbox]')&&pop.contains(document.activeElement)&&!(document.activeElement instanceof HTMLButtonElement&&document.activeElement.disabled))}",label+' nested select dialog and focus',[triggerId]);
    const popupId=await c.call("function(id){return document.getElementById(id)?.getAttribute('aria-controls')||''}",[triggerId]);
    const popupSelector='.owned-select-popover[role=dialog]';
    const popup=await axNode(popupSelector);
    const list=await axNode(popupSelector+' [role=listbox]');
    assert(popup.role?.value==='dialog'&&popup.properties?.some(p=>p.name==='modal'&&p.value.value===true)&&list.role?.value==='listbox',label+' AX modal dialog contains listbox');
    const composite=await c.call("function(id){const list=document.getElementById(id).querySelector('[role=listbox]');const options=[...list.querySelectorAll('[role=option]')];const enabled=options.filter(option=>!option.disabled);const stops=options.filter(option=>option.tabIndex===0);return {count:enabled.length,one:stops.length===Math.min(enabled.length,1)&&(!enabled.length||stops[0]===document.activeElement),selected:options.filter(option=>option.getAttribute('aria-selected')==='true').map(option=>option.id)}}",[popupId]);
    assert(composite.one,label+' one listbox Tab stop, disabled options excluded');
    if(composite.count){
      await pressCompositeKey('End');
      await waitFor("function(id){const options=[...document.getElementById(id).querySelectorAll('[role=option]:not(:disabled)')];return options.at(-1)===document.activeElement&&options.filter(option=>option.tabIndex===0).length===1&&document.activeElement.tabIndex===0}",label+' End moves the one roving stop',[popupId]);
      assert(await c.call("function(id,selected){return JSON.stringify([...document.getElementById(id).querySelectorAll('[aria-selected=true]')].map(option=>option.id))===JSON.stringify(selected)}",[popupId,composite.selected]),label+' navigation does not commit a selection');
      await pressCompositeKey('Tab');
      const closeFocused="function(id){return document.getElementById(id)?.contains(document.activeElement)&&document.activeElement?.getAttribute('aria-label')==='Κλείσιμο επιλογών'}";
      await waitFor(closeFocused,label+' Tab leaves listbox for close control',[popupId]);
      await pressCompositeKey('Home');
      await pressCompositeKey('ArrowDown');
      assert(await c.call(closeFocused,[popupId]),label+' listbox keys do not hijack close control');
      await pressCompositeKey('Tab',true);
      await waitFor("function(id){const list=document.getElementById(id)?.querySelector('[role=listbox]');return list?.contains(document.activeElement)&&document.activeElement.tabIndex===0}",label+' reverse Tab returns to roving option',[popupId]);
    }
    assert(await c.call("function(id){const button=document.getElementById(id)?.querySelector('button[aria-label=\"Κλείσιμο επιλογών\"]');if(!button)return false;button.click();return true}",[popupId]),label+' nested select close button');
    await waitFor("function(id,popupId){const trigger=document.getElementById(id);return Boolean(trigger&&document.activeElement===trigger&&trigger.getAttribute('aria-expanded')==='false'&&!trigger.hasAttribute('aria-controls')&&!document.getElementById(popupId))}",label+' nested select focus restore and cleared popup reference',[triggerId,popupId]);
  };
  const exerciseLendingSuggestions=async()=>{
    assert(await c.call("function(){const dialog=document.querySelector('.lending-dialog');return Boolean(dialog&&!dialog.querySelector('datalist'))}"),'Lending has no native datalist at runtime');
    const firstPerson=await c.call("function(){return document.querySelector('.known-people-suggestions [role=\"option\"]')?.textContent?.trim()||''}");
    assert(firstPerson,'Lending renders known-person suggestions');
    const prefix=firstPerson.slice(0,1);
    assert(await c.call("function(value){const input=document.querySelector('.lending-person-field input');if(!(input instanceof HTMLInputElement))return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));return true}",[prefix]),'Lending person input accepts typed filter');
    await waitFor("function(){const input=document.querySelector('.lending-person-field input');const list=document.getElementById('known-people-options');return Boolean(input&&list&&input.getAttribute('aria-autocomplete')==='list'&&input.getAttribute('aria-controls')===list.id&&list.getAttribute('role')==='listbox'&&list.querySelector('[role=\"option\"]'))}",'Lending owned suggestion list after typing');
  };
  const openMore=async()=>{const opened=await c.call("function(){return document.querySelector('button[aria-label=\"Άλλα — Περισσότερες ενότητες\"]')?.getAttribute('aria-expanded')==='true'}");if(!opened)await c.call("function(){const button=document.querySelector('button[aria-label=\"Άλλα — Περισσότερες ενότητες\"]');if(!button)return false;button.click();return true}");await waitFor("function(){return Boolean(document.querySelector('.mobile-more-menu'))}",'More menu')};
  await viewport(375,812);await c.send('Page.navigate',{url:baseUrl});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'workspace');

  console.log('Owned controls QA: Quick Entry');
  await clickAria('Νέα — Άνοιγμα γρήγορης καταχώρισης');await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'Quick Entry');await assertOwned('quick-modal','Quick Entry');await exerciseNestedSelect('quick-modal','Quick Entry');
  await c.call("function(){const button=document.querySelector('button[aria-label=\"Κλείσιμο καταχώρισης\"]');if(!button)return false;button.click();return true}");await waitFor("function(){return !document.querySelector('.quick-modal')}",'Quick Entry close');

  const routeChecks=[['.mobile-nav button','Στόχοι — Αποταμίευση','Αποταμίευση','Νέα','savings-dialog'],['.mobile-more-menu button','Πιστωτική','Πιστωτική Κάρτα','Νέα αγορά','credit-dialog'],['.mobile-more-menu button','Δόσεις & Δάνεια','Δόσεις & Δάνεια','Νέο','loan-editor-dialog'],['.mobile-more-menu button','Δανεικά / Οφειλές','Δανεικά / Οφειλές','Νέα κίνηση','lending-dialog'],['.mobile-more-menu button','Πάγια','Πάγια & Συνδρομές','Νέο πάγιο','editor-dialog']];
  for(const [selector,label,heading,action,dialogClass] of routeChecks){
    console.log(`Owned controls QA: ${heading}`);
    if(selector.includes('mobile-more'))await openMore();
    if(selector==='.mobile-nav button')await clickAria(label);else await clickText(selector,label);await waitFor("function(heading){return (document.querySelector('#main-workspace h1')?.textContent||'').includes(heading)}",heading,[heading]);
    await assertNoNativeSelects(heading);
    if(heading==='Δανεικά / Οφειλές')await clickVisibleText('button',action);else await clickText('button',action);
    await waitFor("function(dialogClass){return Boolean(document.querySelector('.'+dialogClass))}",`${heading} editor`,[dialogClass]);await assertOwned(dialogClass,heading);await exerciseNestedSelect(dialogClass,heading);
    if(heading==='Δανεικά / Οφειλές')await exerciseLendingSuggestions();
    await c.call("function(dialogClass){const dialog=document.querySelector('.'+dialogClass);const close=dialog?.querySelector('.icon-button');if(!close)return false;close.click();return true}",[dialogClass]);await waitFor("function(dialogClass){return !document.querySelector('.'+dialogClass)}",`${heading} editor close`,[dialogClass]);
  }

  console.log('Owned controls QA: Cards creation');
  await clickAria('Κάρτες');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Κάρτες')}",'Cards heading');await assertNoNativeSelects('Cards');
  assert(await c.call("function(){const button=[...document.querySelectorAll('.bank-add-btn')].find(item=>!item.disabled);if(!button)return false;button.click();return true}"),'open card creation');
  await waitFor("function(){return Boolean(document.querySelector('.card-create-modal'))}",'card creation dialog');await assertOwned('card-create-modal','Card creation');await exerciseNestedSelect('card-create-modal','Card creation');
  assert(await c.call("function(){const button=document.querySelector('.card-create-modal .close-picker');if(!button)return false;button.click();return true}"),'close card creation');await waitFor("function(){return !document.querySelector('.card-create-modal')}",'card creation close');

  console.log('Owned controls QA: Transactions and Settings page filters');
  await clickAria('Κινήσεις — Συναλλαγές');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Συναλλαγές')}",'Transactions heading');await assertNoNativeSelects('Transactions');assert(await c.call("function(){return document.querySelectorAll('.mobile-transaction-filters .owned-select-shell').length>=2}"),'Transactions mobile filters use owned selects');
  await openMore();await clickText('.mobile-more-menu button','Ρυθμίσεις');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Ρυθμίσεις')}",'Settings heading');await clickText('.settings-tablist button','Λογαριασμοί');await assertNoNativeSelects('Settings accounts');assert(await c.call("function(){return document.querySelectorAll('.account-management-default-grid .owned-select-shell').length>=3}"),'Settings defaults use owned selects');

  console.log('Owned controls QA: live disabled transition closes portalled selectors and calendars');
  for(const width of [375,320]){
    await viewport(width,width===320?700:812);
    const probeUrl=new URL(baseUrl);probeUrl.searchParams.set('screen','owned-controls-disabled');
    await c.send('Page.navigate',{url:probeUrl.href});
    await waitFor("function(){return Boolean(document.querySelector('[data-owned-controls-disabled-probe]'))}",'QA disabled owner controls');
    for(const kind of ['select','date']){
      const selector=kind==='select'?'.owned-select-shell input':'.owned-date-shell input';
      const popup=kind==='select'?'.owned-select-popover':'.owned-date-popover';
      const valueSelector=kind==='select'?'[data-qa-controls-account]':'[data-qa-controls-date]';
      assert(await c.call("function(selector){const input=document.querySelector(selector);input?.click();return Boolean(input&&!input.disabled)}",[selector]),kind+' enabled trigger opens owned control');
      await waitFor("function(popup){return Boolean(document.querySelector(popup))}",kind+' portal opened',[popup]);
      const before=await c.call("function(selector){return document.querySelector(selector)?.textContent||''}",[valueSelector]);
      assert(await c.call("function(){const button=document.querySelector('[data-qa-toggle-controls]');button?.click();return Boolean(button)}"),'parent becomes disabled during open '+kind+' popover');
      await waitFor("function(selector,popup){const input=document.querySelector(selector);return Boolean(input?.disabled&&input.getAttribute('aria-expanded')==='false'&&!document.querySelector(popup)&&document.querySelector('[data-qa-controls-disabled]')?.textContent==='true')}",kind+' portal dismissed on disabled state',[selector,popup]);
      assert((await c.call("function(selector){return document.querySelector(selector)?.textContent||''}",[valueSelector]))===before,kind+' pending lock never changes the committed value');
      const locked=await c.call("function(){return {overflow:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)-innerWidth,select:document.querySelector('.owned-select-shell input')?.disabled,date:document.querySelector('.owned-date-shell input')?.disabled}}");
      assert(locked.select&&locked.date&&locked.overflow<=1,kind+' parent disabled state is consistent and mobile contained: '+JSON.stringify(locked));
      if(width===320&&kind==='date'){
        const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        writeFileSync(`${evidenceDir}/owned-controls-disabled-mobile-320.png`,Buffer.from(image.data,'base64'));
      }
      assert(await c.call("function(){const button=document.querySelector('[data-qa-toggle-controls]');button?.click();return Boolean(button)}"),'reactivate after '+kind+' pending state');
      await waitFor("function(selector){return Boolean(document.querySelector(selector)&&!document.querySelector(selector).disabled)}",kind+' trigger reenabled',[selector]);
      assert(await c.call("function(selector){const input=document.querySelector(selector);input?.click();return Boolean(input)}",[selector]),kind+' picker reopens after resuming');
      await waitFor("function(popup){return Boolean(document.querySelector(popup))}",kind+' reopened',[popup]);
      const pick=kind==='select'
        ?await c.call("function(){const node=[...document.querySelectorAll('.owned-select-popover [role=option]')].find(node=>node.textContent.includes('Νέος λογαριασμός'));node?.click();return Boolean(node)}")
        :await c.call("function(){const node=[...document.querySelectorAll('.owned-date-popover [data-date]')].find(item=>item.getAttribute('data-date')==='2026-08-18');node?.click();return Boolean(node&&!node.disabled)}");
      assert(pick,kind+' makes a valid selection only after reenabled');
      await waitFor("function(popup){return !document.querySelector(popup)}",kind+' closes after successful choice',[popup]);
      const after=await c.call("function(selector){return document.querySelector(selector)?.textContent||''}",[valueSelector]);
      assert(after!=='',kind+' retains a visible committed value');
      assert(after!==(before)&&after===(kind==='select'?'target':'2026-08-18'),kind+' confirmed change after reenable: '+after);
    }
  }
  console.log('Owned controls QA: supported calendar boundary dates');
  for(const [width,height,theme] of [[1440,900,'light'],[820,1180,'dark'],[375,812,'light']]){
    await viewport(width,height);
    for(const [edge,selected,adjacent,key,disabledLabel,moveLabel] of [
      ['min','0001-01-01','0001-01-02','ArrowLeft','Προηγούμενος μήνας','Επόμενος μήνας'],
      ['max','9999-12-31','9999-12-30','ArrowRight','Επόμενος μήνας','Προηγούμενος μήνας'],
    ]){
      const probeUrl=new URL(baseUrl);probeUrl.searchParams.set('screen','calendar-boundary');probeUrl.searchParams.set('edge',edge);
      await c.call("function(theme){localStorage.setItem('myfinhub.theme',theme)}",[theme]);
      await c.send('Page.navigate',{url:probeUrl.href});
      await waitFor("function(selected,theme){return document.querySelector('[data-qa-boundary-date]')?.textContent===selected&&document.documentElement.dataset.theme===theme&&document.documentElement.dataset.themePreference===theme}",'calendar fixture exact initial date and resolved theme',[selected,theme]);
      assert(await c.call("function(){const input=document.querySelector('[data-calendar-boundary-probe] input');input?.click();return Boolean(input)}"),'open calendar at supported boundary');
      await waitFor("function(selected){return document.querySelector('.owned-calendar-grid [aria-selected=true]')?.getAttribute('data-date')===selected}",'padded selected date',[selected]);
      await waitFor("function(selected){return document.activeElement?.getAttribute('data-date')===selected}",'initial boundary focus',[selected]);
      const state=await c.call("function(disabledLabel){const grid=document.querySelector('.owned-calendar-grid');const pop=grid?.closest('.owned-date-popover');const cells=[...grid.querySelectorAll('[role=gridcell]')];const r=pop.getBoundingClientRect();const button=[...pop.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')===disabledLabel);return {count:cells.length,valid:grid.querySelectorAll('[role=row]').length===6&&[...grid.querySelectorAll('[role=row]')].every(row=>row.querySelectorAll('[role=gridcell]').length===7)&&!!document.querySelector('input[role=combobox][aria-controls='+CSS.escape(pop.id)+'][aria-expanded=true]')&&cells.every(cell=>cell.hasAttribute('data-date')?/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(cell.dataset.date)&&!cell.dataset.date.startsWith('0000-'):cell.disabled),blocked:button?.disabled,contained:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1}}",[disabledLabel]);
      assert(state.count===42&&state.valid&&state.blocked&&state.contained,'calendar edge geometry and disabled boundary '+JSON.stringify(state));
      const paint=await c.call("function(disabledLabel,moveLabel){const pop=document.querySelector('.owned-date-popover');const button=label=>[...pop.querySelectorAll('header button')].find(item=>item.getAttribute('aria-label')===label);const disabled=button(disabledLabel),enabled=button(moveLabel);const regular=pop.querySelector('.owned-calendar-grid button:not(.outside):not(.selected):not(:disabled)'),outside=pop.querySelector('.owned-calendar-grid button.outside:not(.selected):not(:disabled)');return {disabled:parseFloat(getComputedStyle(disabled).opacity),enabled:parseFloat(getComputedStyle(enabled).opacity),cursor:getComputedStyle(disabled).cursor,regular:regular&&getComputedStyle(regular).fontWeight,outside:outside&&getComputedStyle(outside).fontWeight,regularColor:regular&&getComputedStyle(regular).color,outsideColor:outside&&getComputedStyle(outside).color}}",[disabledLabel,moveLabel]);
      assert(paint.disabled<paint.enabled&&paint.cursor==='not-allowed','disabled calendar navigation has distinct paint '+JSON.stringify(paint));
      assert(!paint.outside||(Number(paint.outside)<Number(paint.regular)&&paint.outsideColor!==paint.regularColor),'enabled adjacent month dates remain visually distinct '+JSON.stringify(paint));
      await pressCompositeKey(key);
      assert(await c.call("function(selected){return document.activeElement?.getAttribute('data-date')===selected}",[selected]),'keyboard movement cannot cross supported date range');
      assert(await c.call("function(){const cells=[...document.querySelectorAll('.owned-calendar-grid [role=gridcell]')];const stops=cells.filter(cell=>cell.tabIndex===0);return stops.length===1&&stops[0]===document.activeElement&&!stops[0].disabled}"),'calendar has one enabled Tab stop');
      await pressCompositeKey(edge==='min'?'ArrowRight':'ArrowLeft');
      await waitFor("function(adjacent,selected){return document.activeElement?.dataset.date===adjacent&&document.activeElement.tabIndex===0&&document.querySelector('.owned-calendar-grid [aria-selected=true]')?.dataset.date===selected&&document.querySelectorAll('.owned-calendar-grid [tabindex=\"0\"]').length===1}",'arrow moves focus without changing selected date',[adjacent,selected]);
      await pressCompositeKey('Tab');
      await waitFor("function(){return !!document.activeElement?.closest('.owned-date-popover header')}",'Tab leaves calendar grid');
      await pressCompositeKey('Tab',true);
      await waitFor("function(adjacent){return document.activeElement?.dataset.date===adjacent&&document.activeElement.tabIndex===0}",'reverse Tab returns to focused date',[adjacent]);
      const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      writeFileSync(evidenceDir+'/calendar-boundary-'+edge+'-'+width+'-'+theme+'.png',Buffer.from(image.data,'base64'));
      await clickAria(moveLabel);
      await waitFor("function(selected){const date=[...document.querySelectorAll('.owned-calendar-grid [data-date]')].find(cell=>!cell.classList.contains('outside'))?.dataset.date;return Boolean(date&&date.slice(0,7)!==selected.slice(0,7))}",'valid adjacent month navigation',[selected]);
      await clickAria(disabledLabel);
      await waitFor("function(selected){return document.querySelector('.owned-calendar-grid [aria-selected=true]')?.dataset.date===selected}",'return to boundary month',[selected]);
      assert(await c.call("function(adjacent){const node=[...document.querySelectorAll('.owned-calendar-grid [data-date]')].find(cell=>cell.dataset.date===adjacent);if(!node||node.disabled)return false;node.click();return true}",[adjacent]),'choose supported adjacent date');
      await waitFor("function(adjacent){return !document.querySelector('.owned-date-popover')&&document.querySelector('[data-qa-boundary-date]')?.textContent===adjacent}",'commit valid date and dismiss',[adjacent]);
    }
  }
  console.log('Owned controls QA: actual calendar week/month/year keys and bounded month navigation');
  for(const [width,height,theme] of [[1440,900,'light'],[375,812,'dark']]){
    await viewport(width,height);
    for(const [edge,selected,steps,commit] of [
      ['keyboard','2024-01-31',[
        ['PageDown',false,'2024-02-29'],['PageDown',true,'2025-02-28'],
        ['PageUp',true,'2024-02-28'],['PageUp',false,'2024-01-28'],
        ['Home',false,'2024-01-22'],['End',false,'2024-01-28']
      ],true],
      ['bounded','2024-02-29',[
        ['PageDown',false,'2024-03-10'],['PageDown',false,'2024-03-10'],
        ['PageDown',true,'2024-03-10'],['Home',false,'2024-03-04'],
        ['End',false,'2024-03-10'],['PageUp',false,'2024-02-15'],
        ['Home',false,'2024-02-15'],['ArrowLeft',false,'2024-02-15'],
        ['PageUp',false,'2024-02-15']
      ],false]
    ]){
      const url=new URL(baseUrl);url.searchParams.set('screen','calendar-boundary');url.searchParams.set('edge',edge);
      await c.call("function(theme){localStorage.setItem('myfinhub.theme',theme)}",[theme]);
      await c.send('Page.navigate',{url:url.href});
      await waitFor("function(selected,theme){return document.querySelector('[data-qa-boundary-date]')?.textContent===selected&&document.documentElement.dataset.theme===theme}",'calendar keyboard fixture',[selected,theme]);
      assert(await c.call("function(){const input=document.querySelector('[data-calendar-boundary-probe] input');input.focus();return document.activeElement===input}"),'calendar launcher focus');
      await pressCompositeKey('Enter');
      await waitFor("function(selected){return document.activeElement?.dataset.date===selected}",'calendar initial keyboard focus',[selected]);
      for(const [key,shift,target] of steps){
        await pressCompositeKey(key,shift);
        await waitFor("function(target,selected){const focused=document.activeElement,grid=document.querySelector('.owned-calendar-grid');return focused?.dataset.date===target&&focused.tabIndex===0&&!focused.disabled&&grid?.querySelectorAll('[tabindex=\"0\"]').length===1&&document.querySelector('[data-qa-boundary-date]')?.textContent===selected}",'calendar navigation changes focus but not committed value: '+key+' '+target,[target,selected]);
        if(edge==='bounded'&&(target==='2024-03-10'||target==='2024-02-15')){
          const label=target==='2024-03-10'?'Επόμενος μήνας':'Προηγούμενος μήνας';
          assert(await c.call("function(label){return !!document.querySelector('.owned-date-popover header button[aria-label='+CSS.escape(label)+']')?.disabled}",[label]),'calendar month navigation disabled when month has no selectable dates');
        }
      }
      const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      writeFileSync(evidenceDir+'/calendar-keyboard-'+edge+'-'+width+'-'+theme+'.png',Buffer.from(image.data,'base64'));
      await pressCompositeKey(commit?'Enter':'Escape');
      const finalDate=commit?steps.at(-1)[2]:selected;
      await waitFor("function(finalDate){return !document.querySelector('.owned-date-popover')&&document.querySelector('[data-qa-boundary-date]')?.textContent===finalDate&&document.activeElement===document.querySelector('[data-calendar-boundary-probe] input')}",'calendar keyboard commit or cancel restores launcher',[finalDate]);
      if(!commit){
        await pressCompositeKey('Enter');
        await waitFor("function(selected){return document.activeElement?.dataset.date===selected}",'reopen bounded calendar',[selected]);
        await clickAria('Επόμενος μήνας');
        await waitFor("function(){return !!document.querySelector('.owned-date-popover header button[aria-label=\"Επόμενος μήνας\"]')?.disabled&&document.activeElement?.closest('.owned-calendar-grid')&&document.activeElement.tabIndex===0&&!document.activeElement.disabled}",'month button becoming disabled transfers focus to enabled grid');
        await pressCompositeKey('Escape');
        await waitFor("function(){return !document.querySelector('.owned-date-popover')&&document.activeElement===document.querySelector('[data-calendar-boundary-probe] input')}",'bounded month button escape restores launcher');
      }
    }
  }
  console.log('Owned controls QA: earliest reporting month');
  for(const [width,height] of [[1440,900],[820,1180],[375,812]]){
    await viewport(width,height);
    for(const [page,selector,phrase] of [
      ['dashboard','.approved-summary','χωρίς βάση σύγκρισης'],
      ['transactions','.transactions-summary-card.count','χωρίς προηγούμενη περίοδο'],
      ['reports','#report-comparisons','Δεν υπάρχει προηγούμενη περίοδος'],
    ]){
      const url=new URL(baseUrl);url.searchParams.set('page',page);url.searchParams.set('state','calendar-reporting-boundary');
      await c.send('Page.navigate',{url:url.href});
      await waitFor("function(selector,phrase){return Boolean(document.querySelector(selector)?.textContent?.includes(phrase)&&document.querySelector('.period-control button[aria-label=\"Προηγούμενος μήνας\"]')?.disabled)}",'earliest reporting month '+page,[selector,phrase]);
      // Capture after finite entrance/layout animations settle, without
      // suppressing motion or changing any product style.
      await waitFor("function(){return !document.getAnimations().some(animation=>(animation.playState==='running'||animation.pending)&&Number.isFinite(animation.effect?.getComputedTiming().endTime))}",'earliest reporting month settled '+page);
      assert(await c.call("function(){return Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)<=innerWidth+1}"),'earliest reporting month contained '+page);
      const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      writeFileSync(evidenceDir+'/reporting-boundary-'+page+'-'+width+'.png',Buffer.from(image.data,'base64'));
    }
  }
  console.log('Owned controls QA: forecast and snooze at the last supported day');
  for(const [width,height,theme] of [[1440,900,'light'],[820,1180,'dark'],[375,812,'light']]){
    await viewport(width,height);
    for(const page of ['planning','attention']){
      const url=new URL(baseUrl);url.searchParams.set('page',page);url.searchParams.set('state','forecast-calendar-boundary');
      await c.call("function(theme){localStorage.setItem('myfinhub.theme',theme)}",[theme]);
      await c.send('Page.navigate',{url:url.href});
      await waitFor("function(theme){return document.documentElement.dataset.theme===theme&&document.documentElement.dataset.themePreference===theme&&Boolean(document.querySelector('#main-workspace h1'))}",'forecast boundary route and theme',[theme]);
      if(page==='planning'){
        await waitFor("function(){return [...document.querySelectorAll('small,[role=status]')].some(node=>node.getClientRects().length&&node.textContent.includes('Μερικός ορίζοντας'))&&[...document.querySelectorAll('.planning-forecast-kpi span,.planning-summary-grid article span')].some(node=>node.getClientRects().length&&node.textContent.includes('Έως 31/12/9999'))}",'explicit shortened forecast period');
      }else{
        await waitFor("function(){const buttons=[...document.querySelectorAll('button[aria-label^=\"Αναβολή \"]')].filter(node=>node.getClientRects().length);return buttons.length>0&&buttons.every(button=>button.disabled)}",'unavailable snooze actions disabled');
      }
      await waitFor("function(){return !document.getAnimations().some(animation=>(animation.playState==='running'||animation.pending)&&Number.isFinite(animation.effect?.getComputedTiming().endTime))}",'forecast calendar route settled '+page);
      assert(await c.call("function(){return Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)<=innerWidth+1}"),'forecast calendar route contained '+page);
      const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      writeFileSync(evidenceDir+'/forecast-calendar-'+page+'-'+width+'-'+theme+'.png',Buffer.from(image.data,'base64'));
      if(page==='planning'){
        await clickText('[data-forecast-scenario-panel] button','Δοκιμή σεναρίου');
        await waitFor("function(){const panel=document.querySelector('[data-forecast-scenario-panel]');const add=[...panel.querySelectorAll('button')].find(button=>button.textContent.includes('Προσθήκη υπόθεσης'));return add?.disabled&&panel.querySelector('[role=alert]')?.textContent.includes('Ο πλήρης ορίζοντας')&&!panel.querySelector('[data-scenario-results]')}",'full hypothetical horizon unavailable without result');
        await c.call("function(){document.querySelector('[data-forecast-scenario-panel]').scrollIntoView({block:'center',behavior:'instant'})}");
        await waitFor("function(){return !document.getAnimations().some(animation=>(animation.playState==='running'||animation.pending)&&Number.isFinite(animation.effect?.getComputedTiming().endTime))}",'unavailable scenario settled');
        const scenarioImage=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        writeFileSync(evidenceDir+'/forecast-calendar-scenario-'+width+'-'+theme+'.png',Buffer.from(scenarioImage.data,'base64'));
      }
    }
  }
  console.log('Owned controls QA passed.');
}finally{
  c?.close();
  child.kill('SIGTERM');
}