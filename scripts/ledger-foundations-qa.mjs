import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';
mkdirSync(evidenceDir,{recursive:true});
const chrome=execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
if(!chrome)throw new Error('Chrome/Chromium is required for ledger foundations QA.');
const port=9239;
const profile='/tmp/myfinhub-ledger-foundations-qa-chrome';
rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<100;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(!message.id)return;const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result)}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}async call(fn,args=[]){const expression=`(${fn})(...${JSON.stringify(args)})`;const result=await this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}close(){this.ws?.close()}}
const assert=(value,message)=>{if(!value)throw new Error(`Ledger foundations QA assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`${baseUrl}?page=reports`)}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<100;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  // Only a read-only document readiness probe may tolerate a disappearing CDP context.
  // Never replay a click, mutation, finance receipt check or product assertion.
  const waitForDocument=async(fn,label,args=[])=>{for(let i=0;i<100;i++){try{if(await c.call(fn,args))return}catch(error){if(!['Cannot find context with specified id','Execution context was destroyed.','Execution context was destroyed'].includes(error?.message))throw error}await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const clickText=async(selector,text)=>{const ok=await c.call("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>(item.textContent||'').includes(text));if(!node)return false;node.click();return true}",[selector,text]);assert(ok,`could not click ${text}`);await sleep(120)};
  const clickGlobalQuickEntry=async()=>{const ok=await c.call("function(){const visible=item=>{const rect=item.getBoundingClientRect(),style=getComputedStyle(item);return rect.width>0&&rect.height>0&&style.display!=='none'&&style.visibility!=='hidden'};const node=[...document.querySelectorAll('[data-global-quick-entry]')].find(visible);if(!node)return false;node.click();return true}");assert(ok,'could not click visible global Quick Add');await sleep(120)};
  const setLabelInput=async(label,value)=>{const ok=await c.call("function(label,value){const row=[...document.querySelectorAll('label')].find(item=>[...item.children].some(child=>child.tagName==='SPAN'&&(child.textContent||'').trim().startsWith(label)));const input=row?.querySelector('input');if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[label,value]);assert(ok,`could not set ${label}`);await sleep(80)};
  const setAriaInput=async(label,value)=>{const ok=await c.call("function(label,value){const input=document.querySelector(`input[aria-label=\"${label}\"]`);if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[label,value]);assert(ok,`could not set ${label}`);await sleep(80)};
  const navigate=async(label,heading)=>{await clickText('.sidebar nav button',label);await waitFor("function(heading){return (document.querySelector('#main-workspace h1')?.textContent||'').includes(heading)}",heading,[heading])};
  const splitState=selector=>c.call("function(selector){const rows=[...document.querySelectorAll(selector)];const row=rows[0];const toggle=row?.querySelector('.transaction-split-toggle');const details=document.getElementById(toggle?.getAttribute('aria-controls')||'');return {exists:!!row,id:row?.getAttribute('data-transaction-id')||'',count:rows.length,idCount:rows.filter(item=>item.getAttribute('data-transaction-id')===row?.getAttribute('data-transaction-id')).length,toggle:!!toggle,expanded:toggle?.getAttribute('aria-expanded')==='true',parts:details?.querySelectorAll('.transaction-split-part').length||0,text:(row?.textContent||'')+(details&&!row?.contains(details)?details.textContent||'':''),amount:row?.querySelector('.amount')?.textContent||row?.querySelector('.mobile-transaction-main>strong')?.textContent||''}}",[selector]);
  const expandSplit=async selector=>{assert(await c.call("function(selector){const toggle=document.querySelector(selector)?.querySelector('.transaction-split-toggle');if(!toggle)return false;if(toggle.getAttribute('aria-expanded')!=='true')toggle.click();return true}",[selector]),'split disclosure toggle exists');await waitFor("function(selector){const toggle=document.querySelector(selector)?.querySelector('.transaction-split-toggle');const details=document.getElementById(toggle?.getAttribute('aria-controls')||'');return toggle?.getAttribute('aria-expanded')==='true'&&details?.querySelectorAll('.transaction-split-part').length>=2}",'split disclosure expands',[selector])};

  await waitForDocument("function(){return document.readyState==='complete'&&new URL(location.href).searchParams.get('page')==='reports'&&!!document.querySelector('.report-kpi-strip')}",'Reports baseline');
  assert(await c.call("function(){const button=document.querySelector('#main-workspace .privacy-toggle');if(button?.getAttribute('aria-pressed')!=='false')return false;button.click();return true}"),'explicit shared privacy reveal for ledger and Reports assertions');
  await waitFor("function(){return document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='true'}",'Reports amounts revealed');
  await sleep(450);
  const reportsBefore=await c.call("function(){return document.querySelector('.report-kpi-strip')?.textContent||''}");

  console.log('Ledger QA: create first-class transfer');
  await navigate('Dashboard','Οι λογαριασμοί μου');
  await clickGlobalQuickEntry();
  await waitFor("function(){return !!document.querySelector('.quick-modal')}",'Quick Add');
  const chooseShortcut=async label=>{
    assert(await c.call("function(){const input=document.querySelector('.quick-modal input[aria-label=\"Ειδική περίπτωση συναλλαγής\"]');if(!input)return false;input.click();return true}"),'explicit shortcut selector exists');
    await waitFor("function(){return !!document.querySelector('.owned-select-popover[aria-label=\"Ειδική περίπτωση συναλλαγής\"] [role=option]')}",'shortcut options');
    await clickText('.owned-select-popover[aria-label="Ειδική περίπτωση συναλλαγής"] [role=option]',label);
  };
  const draftWrites=()=>c.call("function(){return Number(document.documentElement.dataset.qaQuickEventAttempts||0)}");
  const attempts=await draftWrites();
  const shortcutState=()=>c.call("function(){const m=document.querySelector('.quick-modal');return {kind:m?.querySelector('.generic-kind-grid [aria-pressed=true] b')?.textContent||'',effect:m?.querySelector('[data-entry-shortcut-effect]')?.textContent||'',accounts:[...m.querySelectorAll('label')].filter(row=>['Από','Προς'].includes(row.firstElementChild?.textContent||'')).map(row=>row.querySelector('[role=combobox]')?.value)}}");
  for(const [label,kind,word] of [['Έδωσα χρηματικό δώρο','Έξοδο','δαπάνη'],['Έλαβα χρηματικό δώρο','Έσοδο','υποχρέωση'],['Επιστροφή χρημάτων από αγορά','Επιστροφή','δαπάνη']]){
    await chooseShortcut(label);const state=await shortcutState();
    assert(state.kind===kind&&state.effect.includes(word),'explicit gift/refund intent stays on its canonical kind');
  }
  await chooseShortcut('Έστειλα από τράπεζα, πήρα μετρητά');
  const bankToCash=await shortcutState();
  assert(bankToCash.kind==='Μεταφορά'&&bankToCash.accounts.length===2&&bankToCash.accounts.every(Boolean)&&bankToCash.accounts[0]!==bankToCash.accounts[1]&&bankToCash.effect.includes('Δεν είναι έσοδο, έξοδο ή δανεικά'),'bank-to-cash shortcut selects a neutral transfer and a real pair');
  await chooseShortcut('Έδωσα μετρητά, πήρα στην τράπεζα');
  const cashToBank=await shortcutState();
  assert(cashToBank.kind==='Μεταφορά'&&cashToBank.accounts[0]===bankToCash.accounts[1]&&cashToBank.accounts[1]===bankToCash.accounts[0],'cash-to-bank shortcut reverses the exact real roles');
  await chooseShortcut('Δάνεισα χρήματα σε άλλον');
  await waitFor("function(){return !!document.querySelector('[role=alertdialog]')}",'dirty shortcut switch confirmation');
  await clickText('[role=alertdialog] footer button','Ακύρωση');
  assert((await shortcutState()).accounts[0]===cashToBank.accounts[0],'cancelled contextual switch keeps the draft');
  await chooseShortcut('Δάνεισα χρήματα σε άλλον');
  await clickText('[role=alertdialog] footer button','Απόρριψη');
  await waitFor("function(){return document.querySelector('#context-quick-title')?.textContent.includes('Νέα οφειλή προς εσένα')}",'existing lending contextual editor');
  assert(await c.call("function(){return document.querySelector('.payment-effect-summary')?.textContent.includes('όχι προσωπικό έξοδο')}"),'lending preview is not spending');
  await clickText('.contextual-quick-modal .editor-actions button','Ακύρωση');
  await waitFor("function(){return !document.querySelector('#context-quick-title')}",'lending draft closed');
  await clickGlobalQuickEntry();await waitFor("function(){return !!document.querySelector('.quick-modal')}",'fresh Quick Entry');
  await chooseShortcut('Μου επέστρεψαν δανεικά');
  await waitFor("function(){return document.querySelector('#context-quick-title')?.textContent.includes('Επιστροφή δανεικών')}",'existing repayment contextual editor');
  assert(await c.call("function(){return document.querySelector('.payment-effect-summary')?.textContent.includes('όχι έσοδο')}"),'repayment preview is not income');
  await clickText('.contextual-quick-modal .editor-actions button','Ακύρωση');
  await waitFor("function(){return !document.querySelector('#context-quick-title')}",'repayment draft closed');
  assert(await draftWrites()===attempts,'choosing or cancelling shortcuts never attempts a finance write');
  await clickGlobalQuickEntry();await waitFor("function(){return !!document.querySelector('.quick-modal')}",'actual exchange entry');
  await chooseShortcut('Έστειλα από τράπεζα, πήρα μετρητά');
  await setLabelInput('Ποσό','42.50');
  const transferSelects=(await shortcutState()).accounts;
  assert(transferSelects.length>=2,'transfer exposes source and destination selectors');
  assert(transferSelects[0]&&transferSelects[1]&&transferSelects[0]!==transferSelects[1],'transfer defaults resolve to two current different accounts');
  const shortcutShot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/ledger-cash-exchange-desktop.png`,Buffer.from(shortcutShot.data,'base64'));
  await clickText('.quick-modal footer button','Καταχώριση');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'transfer modal close');
  assert(await draftWrites()===attempts+1,'cash exchange sends exactly one canonical finance event');
  await navigate('Συναλλαγές','Συναλλαγές');
  const transferRow=await c.call("function(){const row=document.querySelector('[data-transaction-kind=transfer][data-transaction-source=event]');return row?{text:row.textContent||'',accounts:row.children[3]?.textContent||'',amount:row.querySelector('.amount')?.textContent||''}:null}");
  assert(transferRow,'transfer row is rendered');assert(transferRow.accounts.includes('→'),'transfer row shows account direction');assert(transferRow.amount.includes('↔'),'transfer amount is visually neutral');

  console.log('Ledger QA: edit, undo and redo transfer atomically');
  await c.call("function(){document.querySelector('[data-transaction-kind=transfer][data-transaction-source=event] button[aria-label^=\"Επεξεργασία\"]')?.click()}");
  await waitFor("function(){return [...document.querySelectorAll('.quick-modal footer button')].some(button=>(button.textContent||'').includes('Εφαρμογή αλλαγών'))}",'transfer edit mode');
  await setLabelInput('Ποσό','55.25');await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');await waitFor("function(){return !document.querySelector('.quick-modal')}",'transfer edit close');
  let transferText=await c.call("function(){return document.querySelector('[data-transaction-kind=transfer][data-transaction-source=event]')?.textContent||''}");assert(transferText.includes('55,25'),'edited transfer amount is visible');
  await c.call("function(){document.querySelector('button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]')?.click()}");await sleep(180);transferText=await c.call("function(){return document.querySelector('[data-transaction-kind=transfer][data-transaction-source=event]')?.textContent||''}");assert(transferText.includes('42,50'),'undo restores the whole previous transfer');
  await c.call("function(){document.querySelector('button[aria-label=\"Επαναφορά τελευταίας αναιρεμένης αλλαγής\"]')?.click()}");await sleep(180);transferText=await c.call("function(){return document.querySelector('[data-transaction-kind=transfer][data-transaction-source=event]')?.textContent||''}");assert(transferText.includes('55,25'),'redo restores the whole edited transfer');

  console.log('Ledger QA: manual statement reconciliation requires explicit review and is not spending');
  await clickGlobalQuickEntry();
  await waitFor("function(){return !!document.querySelector('.quick-modal')}",'reconciliation modal');
  await clickText('.generic-kind-grid button','Διόρθωση');
  await waitFor("function(){return !!document.querySelector('.quick-modal .reconcile-preview')}",'dated reconciliation preview');
  const dated=await c.call("function(){const modal=document.querySelector('.quick-modal');return {asOfText:modal?.querySelector('.reconcile-preview')?.textContent||'',hasApproval:!!modal?.querySelector('input[type=checkbox]'),candidatePanel:!!modal?.querySelector('[aria-label=\"Κινήσεις προς σύγκριση\"]')}}");
  assert(dated.asOfText.includes('Υπολογισμένο υπόλοιπο στις')&&dated.hasApproval&&dated.candidatePanel,'reconciliation uses selected as-of date, candidate review and explicit owner confirmation');
  await setLabelInput('Επαληθευμένο υπόλοιπο','943.21');
  await clickText('.quick-modal footer button','Καταχώριση');
  await waitFor("function(){return (document.querySelector('.quick-modal .form-error')?.textContent||'').includes('Επιβεβαίωσε')}",'unconfirmed reconciliation rejected');
  // A full-width candidate panel, persistent labels and a separate consent
  // row prevent the previous multi-column evidence/checkbox collisions.
  const reconciliationGeometry=()=>c.call(`function(){
    const form=document.querySelector('[data-reconciliation-form]');
    const candidates=form?.querySelector('[data-reconciliation-candidates]');
    const summary=form?.querySelector('[data-reconciliation-summary]');
    const consent=form?.querySelector('.reconciliation-confirmation');
    if(!form||!candidates||!summary||!consent)return null;
    const rect=node=>node.getBoundingClientRect();
    const f=rect(form),p=rect(candidates),s=rect(summary);
    const list=candidates.querySelector('ul');
    const box=consent.querySelector('input'),copy=consent.querySelector('span');
    const fields=[...form.querySelectorAll('.reconciliation-field')];
    const labelsClear=fields.length===4&&fields.every(field=>{
      const label=field.firstElementChild,control=field.lastElementChild;
      return label&&control&&rect(label).bottom<=rect(control).top+1&&label.scrollWidth<=label.clientWidth+1;
    });
    return {labelsClear,fullPanels:p.width>=f.width-2&&s.width>=f.width-2,
      listClear:!list||(rect(list).width>=p.width-36&&list.scrollWidth<=list.clientWidth+1),
      consentClear:rect(box).right<=rect(copy).left+1&&rect(copy).width>0,
      contained:form.scrollWidth<=form.clientWidth+1&&candidates.scrollWidth<=candidates.clientWidth+1,
      width:innerWidth};
  }`);
  for(const [width,height,name] of [[1440,1000,'desktop'],[768,1024,'tablet'],[375,812,'mobile'],[320,780,'narrow']]){
    await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<681});
    await waitFor("function(width){return innerWidth===width&&Boolean(document.querySelector('[data-reconciliation-candidates]'))}",'reconciliation layout viewport',[width]);
    await sleep(180);
    const layout=await reconciliationGeometry();
    assert(layout&&layout.labelsClear&&layout.fullPanels&&layout.listClear&&layout.consentClear&&layout.contained,`reconciliation ${name} readable evidence and separated controls: ${JSON.stringify(layout)}`);
    if(name!=='desktop')await c.call("function(){document.querySelector('[data-reconciliation-candidates]')?.scrollIntoView({block:'center',behavior:'instant'})}");
    const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    const file=name==='desktop'?'ledger-manual-reconciliation-review.png':`ledger-manual-reconciliation-${name}.png`;
    writeFileSync(`${evidenceDir}/${file}`,Buffer.from(shot.data,'base64'));
  }
  await c.send('Emulation.clearDeviceMetricsOverride');
  await sleep(180);
  const consent=await c.call("function(){const box=document.querySelector('.quick-modal input[type=checkbox]');box?.click();return Boolean(box?.checked)}");
  assert(consent,'owner deliberately confirms reconciliation');
  await clickText('.quick-modal footer button','Καταχώριση');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'reconciliation persisted');
  await navigate('Συναλλαγές','Συναλλαγές');
  assert(await c.call("function(){return Boolean(document.querySelector('[data-transaction-kind=reconciliation][data-transaction-source=event]'))}"),'one reconciled non-spending event visible');
  await clickGlobalQuickEntry();
  await clickText('.generic-kind-grid button','Διόρθωση');
  await setLabelInput('Επαληθευμένο υπόλοιπο','942.21');
  await waitFor("function(){return (document.querySelector('.quick-modal #quick-reconciliation-duplicate')?.textContent||'').includes('ήδη διόρθωση')}",'same date and account duplicate prompt');
  await c.call("function(){document.querySelector('.quick-modal header button[aria-label=\"Κλείσιμο καταχώρισης\"]')?.click();return true}");
  await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'discard unsaved balance check');
  await clickText('[role=alertdialog] button','Απόρριψη');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'discard duplicate draft');

  console.log('Ledger QA: Reports remain neutral after internal transfer');
  await navigate('Αναφορές','Αναφορές');
  const reportsAfter=await c.call("function(){return document.querySelector('.report-kpi-strip')?.textContent||''}");assert(reportsAfter===reportsBefore,'transfer does not alter income/expense KPI text');

  console.log('Ledger QA: transfer and linked fee share one durable history point');
  await navigate('Συναλλαγές','Συναλλαγές');
  await clickGlobalQuickEntry();
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal'))}",'fee entry modal');
  await clickText('.generic-kind-grid button','Μεταφορά');
  await setLabelInput('Ποσό','25.50');
  await setLabelInput('Προμήθεια μεταφοράς','1.25');
  const feeDraft=await c.call("function(){const m=document.querySelector('.quick-modal');return {text:m?.textContent||'',category:!![...m.querySelectorAll('label>span')].find(x=>(x.textContent||'').includes('Κατηγορία προμήθειας'))}}");
  assert(feeDraft.category&&feeDraft.text.includes('ξεχωριστή δαπάνη'),'fee editor requires distinct commission category and explains non-spending principal');
  await clickText('.quick-modal footer button','Καταχώριση');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'linked-fee durable creation');
  const feeGroup=()=>c.call("function(){const table=document.querySelector('.transactions-approved-table tbody');const transfers=[...(table?.querySelectorAll('tr[data-transaction-kind=transfer][data-transaction-source=event]')||[])];const fees=[...(table?.querySelectorAll('tr[data-transaction-kind=expense][data-transaction-source=event]')||[])].filter(row=>(row.textContent||'').includes('Προμήθεια μεταφοράς'));return {transfers:transfers.length,fees:fees.length,feeText:fees[0]?.textContent||''}}");
  await waitFor("function(){return [...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].some(row=>(row.textContent||'').includes('Προμήθεια μεταφοράς'))}",'one linked fee appears in the visible transactions table');
  let feeState=await feeGroup();
  console.log('Ledger QA: visible principal/fee counts',JSON.stringify(feeState));
  assert(feeState.transfers>=2&&feeState.fees===1&&feeState.feeText.includes('1,25'),'one linked fee is visible separately from the principal transfer');
  const feeEvidence=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  writeFileSync(`${evidenceDir}/ledger-linked-fee-desktop.png`,Buffer.from(feeEvidence.data,'base64'));
  await c.call("function(){document.querySelector('button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]')?.click()}");
  await waitFor("function(){return [...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense]')].every(row=>!(row.textContent||'').includes('Προμήθεια μεταφοράς'))}",'linked-fee undo');
  feeState=await feeGroup();assert(feeState.transfers===1&&feeState.fees===0,'one Undo removes fee and associated transfer atomically');
  await c.call("function(){document.querySelector('button[aria-label=\"Επαναφορά τελευταίας αναιρεμένης αλλαγής\"]')?.click()}");
  await waitFor("function(){return [...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense]')].some(row=>(row.textContent||'').includes('Προμήθεια μεταφοράς'))}",'linked-fee redo');
  feeState=await feeGroup();assert(feeState.transfers>=2&&feeState.fees===1,'one Redo restores transfer and commission');
  await navigate('Αναφορές','Αναφορές');
  const withFee=await c.call("function(){return document.querySelector('.report-kpi-strip')?.textContent||''}");
  assert(withFee!==reportsBefore,'real commission changes report expense totals once whereas the transfer alone does not');

  console.log('Ledger QA: one multi-funded purchase, only real credit share on statement');
  await navigate('Συναλλαγές','Συναλλαγές');
  await clickGlobalQuickEntry();
  await waitFor("function(){return !!document.querySelector('.quick-modal')}",'mixed funding editor');
  await setLabelInput('Ποσό','100');
  await setLabelInput('Σχόλιο','QA mixed purchase');
  const fundingToggle=await c.call("function(){const box=document.querySelector('[data-multi-funding] input[type=checkbox]');box?.click();return Boolean(box?.checked)}");
  assert(fundingToggle,'multi-funding is explicitly opted into');
  await setAriaInput('Ποσό πηγής 1','40');
  await setAriaInput('Ποσό πηγής 2','60');
  const openedCredit=await c.call("function(){const source=document.querySelector('input[aria-label=\"Λογαριασμός ή πιστωτική πηγής 2\"]');source?.click();return Boolean(source)}");
  assert(openedCredit,'second source uses the shared owned select');
  await waitFor("function(){return Boolean(document.querySelector('.owned-option-list [role=option]'))}",'credit funding choices');
  await clickText('.owned-option-list [role=option]','QA Visa');
  const share=await c.call("function(){const editor=document.querySelector('[data-multi-funding]');return {sum:editor?.querySelector('.split-head')?.textContent||'',credit:document.querySelector('input[aria-label=\"Λογαριασμός ή πιστωτική πηγής 2\"]')?.value||''}}");
  assert(share.sum.includes('100,00')&&share.credit.includes('QA Visa'),'funding allocations equal the full purchase and card selection is real');
  await clickText('.quick-modal footer button','Καταχώριση');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'mixed purchase saved as one event');
  await waitFor("function(){return [...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].some(row=>(row.textContent||'').includes('QA mixed purchase'))}",'mixed purchase visible in real transaction table');
  const purchase=await c.call("function(){const rows=[...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].filter(node=>(node.textContent||'').includes('QA mixed purchase'));return {count:rows.length,text:rows[0]?.textContent||''}}");
  console.log('Ledger QA: visible mixed purchase rows',JSON.stringify(purchase));
  assert(purchase.count===1&&purchase.text.includes('100,00'),'only one parent 100 EUR expense is listed');
  const mixedScreenshot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  writeFileSync(`${evidenceDir}/ledger-multi-funded-purchase-desktop.png`,Buffer.from(mixedScreenshot.data,'base64'));
  await navigate('Πιστωτική','Πιστωτική Κάρτα');
  await waitFor("function(){return Boolean(document.querySelector('.credit-purchases-table'))}",'mixed card purchase appears in card history');
  const creditShare=await c.call("function(){const row=[...document.querySelectorAll('.credit-purchases-table tbody tr')].find(node=>(node.textContent||'').includes('QA mixed purchase'));return row?.textContent||''}");
  assert(creditShare.includes('60,00')&&!creditShare.includes('100,00'),'card history reports only the actual 60 EUR financed share');
  const statements=await c.call("function(){return document.querySelector('[data-credit-statements]')?.textContent||''}");
  assert(statements.includes('QA mixed purchase')||statements.includes('60,00'),'card statement contains the mixed purchase funded share');
  const creditShot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  writeFileSync(`${evidenceDir}/ledger-multi-funded-credit-desktop.png`,Buffer.from(creditShot.data,'base64'));
  await navigate('Συναλλαγές','Συναλλαγές');

  console.log('Ledger QA: multi-funded edit and deletion remain one economic event');
  const fundedRowSelector='.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]';
  const hasFundedRow=()=>c.call("function(){return [...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].some(row=>(row.textContent||'').includes('QA mixed purchase'))}");
  assert(await hasFundedRow(),'one mixed purchase retained after credit statement navigation');
  const openedFundedEdit=await c.call("function(){const row=[...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].find(node=>(node.textContent||'').includes('QA mixed purchase'));const edit=row?.querySelector('button[aria-label^=\"Επεξεργασία\"]');edit?.click();return Boolean(edit)}");
  assert(openedFundedEdit,'mixed purchase opens its existing parent-event editor');
  await waitFor("function(){return !!document.querySelector('.quick-modal [data-multi-funding] input[aria-label=\"Ποσό πηγής 2\"]')}",'funding allocations recovered for edit');
  const editPrefill=await c.call("function(){const panel=document.querySelector('.quick-modal [data-multi-funding]');return {checked:panel?.querySelector('input[type=checkbox]')?.checked,rows:panel?.querySelectorAll('.multi-funding-row').length}}");
  assert(editPrefill.checked&&editPrefill.rows===2,'editing retains one parent and both original funding sources');
  await setAriaInput('Ποσό πηγής 1','30');
  await setAriaInput('Ποσό πηγής 2','70');
  await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'mixed purchase edited with stable identity');
  const afterEdit=await c.call("function(){const rows=[...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].filter(row=>(row.textContent||'').includes('QA mixed purchase'));return {count:rows.length,text:rows[0]?.textContent||''}}");
  assert(afterEdit.count===1&&afterEdit.text.includes('100,00'),'changing card share retains exactly one full-price expense');
  await navigate('Πιστωτική','Πιστωτική Κάρτα');
  await waitFor("function(){return !!document.querySelector('.credit-purchases-table tbody tr')}",'edited purchase in card ledger');
  const afterCardEdit=await c.call("function(){const row=[...document.querySelectorAll('.credit-purchases-table tbody tr')].find(node=>(node.textContent||'').includes('QA mixed purchase'));return row?.textContent||''}");
  assert(afterCardEdit.includes('70,00')&&!afterCardEdit.includes('60,00'),'changing funding reallocates just the card liability without a second purchase');
  await navigate('Συναλλαγές','Συναλλαγές');
  const deleteFunded=await c.call("function(){const row=[...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].find(node=>(node.textContent||'').includes('QA mixed purchase'));const button=row?.querySelector('button[aria-label^=\"Διαγραφή\"]');button?.click();return Boolean(button)}");
  assert(deleteFunded,'mixed purchase has one delete action on its parent');
  await waitFor("function(){return !!document.querySelector('[role=alertdialog]')}",'mixed purchase deletion confirmation');
  await clickText('[role=alertdialog] button','Διαγραφή');
  await waitFor("function(){return ![...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].some(row=>(row.textContent||'').includes('QA mixed purchase'))}",'parent purchase and its funding parts removed together');
  await c.call("function(){document.querySelector('button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]')?.click()}");
  await waitFor("function(){return [...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].some(row=>(row.textContent||'').includes('QA mixed purchase'))}",'one Undo restores the funded parent purchase');
  assert(await hasFundedRow(),'Undo restores exactly one economic purchase with its funding parts');
  await c.call("function(){document.querySelector('button[aria-label=\"Επαναφορά τελευταίας αναιρεμένης αλλαγής\"]')?.click()}");
  await waitFor("function(){return ![...document.querySelectorAll('.transactions-approved-table tbody tr[data-transaction-kind=expense][data-transaction-source=event]')].some(row=>(row.textContent||'').includes('QA mixed purchase'))}",'Redo removes the funded parent purchase again');

  console.log('Ledger QA: create split transaction from authoritative parts');
  await navigate('Συναλλαγές','Συναλλαγές');await clickGlobalQuickEntry();await waitFor("function(){return !!document.querySelector('.quick-modal')}",'Quick Add split');await clickText('.generic-kind-grid button','Σύνθετη αγορά');
  const splitParentFields=await c.call("function(){const modal=document.querySelector('.quick-modal');const labels=[...modal.querySelectorAll('.form-grid label>span')].map(node=>(node.textContent||'').trim());return {hasAmount:labels.some(label=>label==='Ποσό'),hasCategory:labels.some(label=>label==='Κατηγορία'),focused:document.activeElement?.getAttribute('aria-label')||''}}");assert(!splitParentFields.hasAmount&&!splitParentFields.hasCategory,'split exposes no independent parent amount or category');assert(splitParentFields.focused==='Ποσό μέρους 1','split focuses the first authoritative part amount');
  await setAriaInput('Περιγραφή μέρους 1','Σούπερ μάρκετ');await setAriaInput('Ποσό μέρους 1','70');await setAriaInput('Περιγραφή μέρους 2','Σπίτι');await setAriaInput('Ποσό μέρους 2','30');
  const allocationText=await c.call("function(){return document.querySelector('.split-head [aria-live=polite]')?.textContent||''}");assert(allocationText.includes('Σύνολο')&&allocationText.includes('100,00'),'split editor derives exact total from parts before save');
  await clickText('.quick-modal footer button','Καταχώριση');await waitFor("function(){return !document.querySelector('.quick-modal')}",'split modal close');
  let split=await splitState('.transactions-approved-table tbody tr[data-transaction-kind=split]');assert(split.exists&&split.toggle&&split.id&&split.idCount===1,'split parent row and disclosure exist with one visible identity');assert(!split.expanded&&split.parts===0,'split details are compact by default');assert(split.amount.includes('100,00')&&split.amount.includes('−'),'split row shows one derived expense amount');
  await expandSplit('.transactions-approved-table tbody tr[data-transaction-kind=split]');split=await splitState('.transactions-approved-table tbody tr[data-transaction-kind=split]');assert(split.parts===2&&split.text.includes('Σούπερ μάρκετ')&&split.text.includes('Σπίτι'),'expanded split shows both authoritative portions');

  console.log('Ledger QA: split edit derives a new total and rejects non-positive parts');
  await c.call("function(){document.querySelector('.transactions-approved-table tbody tr[data-transaction-kind=split] button[aria-label^=\"Επεξεργασία\"]')?.click()}");
  await waitFor("function(){return [...document.querySelectorAll('.quick-modal footer button')].some(button=>(button.textContent||'').includes('Εφαρμογή αλλαγών'))}",'split edit mode');
  const originalSplitId=split.id,originalSplitCount=split.count;
  const financeWrites=()=>c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}");
  const splitAttemptsBefore=await draftWrites(),splitWritesBefore=await financeWrites();
  await setAriaInput('Ποσό μέρους 2','0');await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');const splitError=await c.call("function(){return document.querySelector('.quick-modal .form-error')?.textContent||''}");assert(splitError.includes('θετικό'),'zero split part is rejected with direct feedback');
  assert(await draftWrites()===splitAttemptsBefore&&await financeWrites()===splitWritesBefore,'zero split part never attempts or commits a finance write');
  await setAriaInput('Ποσό μέρους 2','20');const editedTotal=await c.call("function(){return document.querySelector('.split-head [aria-live=polite]')?.textContent||''}");assert(editedTotal.includes('90,00'),'split edit derives the new parent total live');await clickText('.quick-modal footer button','Εφαρμογή αλλαγών');await waitFor("function(){return !document.querySelector('.quick-modal')}",'split corrected close');
  assert(await draftWrites()===splitAttemptsBefore+1&&await financeWrites()===splitWritesBefore+1,'corrected split attempts and commits exactly one finance write');
  // The disclosure resets in a React effect after parts change, separately from
  // closing Quick Entry. Cross two browser frames once before the settled assertion.
  // This barrier does not inspect or retry the expected amount or disclosure state.
  await c.call("async function(){await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('split render frames timed out')),10000);requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timeout);resolve()}))});return true}");
  split=await splitState('.transactions-approved-table tbody tr[data-transaction-kind=split]');
  const settledSplit=split.exists&&split.toggle&&split.id===originalSplitId&&split.idCount===1&&split.count===originalSplitCount&&split.amount.includes('90,00')&&split.amount.includes('−')&&!split.expanded&&split.parts===0;
  if(!settledSplit){
    console.error('Settled split edit diagnostic:',JSON.stringify({id:split.id,expectedId:originalSplitId,count:split.count,expectedCount:originalSplitCount,idCount:split.idCount,amount:split.amount,expanded:split.expanded,parts:split.parts,toggle:split.toggle}));
    try{const diagnostic=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/ledger-split-edit-failure.png`,Buffer.from(diagnostic.data,'base64'))}catch(error){console.error('Split edit diagnostic capture failed:',error.message)}
  }
  assert(settledSplit,'saved split amount follows edited parts and returns compact');await expandSplit('.transactions-approved-table tbody tr[data-transaction-kind=split]');split=await splitState('.transactions-approved-table tbody tr[data-transaction-kind=split]');assert(split.parts===2,'edited split keeps both authoritative portions');

  console.log('Ledger QA: delete and undo split atomically');
  await c.call("function(){document.querySelector('.transactions-approved-table tbody tr[data-transaction-kind=split] button[aria-label^=\"Διαγραφή\"]')?.click()}");
  await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'split delete confirmation');
  const confirmed=await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');const button=[...(dialog?.querySelectorAll('button')||[])].find(node=>(node.textContent||'').trim()==='Διαγραφή');button?.click();return Boolean(button)}");assert(confirmed,'split delete uses app-owned confirmation');
  await waitFor("function(){return !document.querySelector('.transactions-approved-table tbody tr[data-transaction-kind=split]')}",'split parent delete');let splitExists=await c.call("function(){return !!document.querySelector('.transactions-approved-table tbody tr[data-transaction-kind=split]')}");assert(!splitExists,'split parent is deleted in one confirmed action');await c.call("function(){document.querySelector('button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]')?.click()}");await sleep(180);splitExists=await c.call("function(){return !!document.querySelector('.transactions-approved-table tbody tr[data-transaction-kind=split]')}");assert(splitExists,'undo restores the entire split parent and portions');

  const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/ledger-foundations-transactions.png`,Buffer.from(shot.data,'base64'));
  await c.send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});await sleep(180);let mobile=await splitState('[data-mobile-transaction-kind=split]');const mobileBase=await c.call("function(){return {transfer:!!document.querySelector('[data-mobile-transaction-kind=transfer]'),split:!!document.querySelector('[data-mobile-transaction-kind=split]'),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2}}");assert(mobileBase.transfer&&mobileBase.split&&mobile.toggle&&!mobile.expanded,'mobile transaction list preserves transfer and compact split disclosure');assert(!mobileBase.overflow,'ledger transaction mobile view has no horizontal overflow');await expandSplit('[data-mobile-transaction-kind=split]');mobile=await splitState('[data-mobile-transaction-kind=split]');assert(mobile.parts===2,'mobile disclosure exposes both split portions on demand');const mobileShot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/ledger-foundations-mobile.png`,Buffer.from(mobileShot.data,'base64'));

  console.log('Ledger QA: reverse cash exchange and gift/refund postings with receipt guards');
  const shortcutUrl=new URL(baseUrl);shortcutUrl.searchParams.set('page','transactions');shortcutUrl.searchParams.set('state','running-balance');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await c.send('Page.navigate',{url:shortcutUrl.href});await waitForDocument("function(url){return location.href===url&&document.readyState==='complete'&&!!document.querySelector('.transactions-workspace')&&document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='false'}",'masked shortcut fixture',[shortcutUrl.href]);
  const count=()=>c.call("function(){return Number(document.documentElement.dataset.qaQuickEventAttempts||0)}");
  const writeMode=async key=>c.call(`function(key){const url=new URL(location.href);for(const mode of ['quick-event-save-rejected','quick-event-save-pending','quick-event-save-ambiguous'])url.searchParams.delete(mode);if(key)url.searchParams.set(key,'1');history.replaceState(history.state,'',url.href);return true}`,[key]);
  const startShortcut=async(label,amount,note)=>{await clickGlobalQuickEntry();await waitFor("function(){return !!document.querySelector('.quick-modal')}",'shortcut draft');await chooseShortcut(label);await setLabelInput('Ποσό',amount);await setLabelInput('Σχόλιο',note)};
  const saveShortcut=()=>c.call("function(){const button=document.querySelector('.quick-modal footer button.save-button');button?.click();button?.click();return Boolean(button)}");
  await startShortcut('Έδωσα μετρητά, πήρα στην τράπεζα','5','QA Reverse Exchange');
  for(const [width,height,label] of [[834,1112,'tablet'],[375,812,'mobile']]){
    await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<681});await sleep(150);
    assert(await c.call(`function(){const modal=document.querySelector('.quick-modal');const preview=modal?.querySelector('[data-entry-shortcut-effect]');const r=modal?.getBoundingClientRect();return !!preview&&r.left>=-1&&r.right<=innerWidth+1&&modal.scrollWidth<=modal.clientWidth+2&&document.querySelector('#main-workspace .privacy-toggle')?.getAttribute('aria-pressed')==='false'}`),'explicit editor remains usable while underlying amounts masked at '+label);
    await c.call("function(){document.querySelector('[data-entry-shortcut-effect]')?.scrollIntoView({block:'center',behavior:'instant'});return true}");
    const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/ledger-reverse-cash-exchange-${label}.png`,Buffer.from(image.data,'base64'));
  }
  await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const reverseBefore=await count();await writeMode('quick-event-save-rejected');assert(await saveShortcut(),'reverse exchange rejection');
  await waitFor("function(){return !!document.querySelector('.quick-modal .form-error')&&!document.querySelector('.quick-modal footer button.save-button')?.disabled}",'definite shortcut rejection allows corrected retry');
  assert(await count()===reverseBefore+1,'duplicate click does not dispatch a second rejected exchange');
  await writeMode('quick-event-save-pending');assert(await saveShortcut(),'reverse exchange pending');
  await waitFor("function(){return typeof globalThis.__myfinhubQaCompleteQuickEventReceipt==='function'&&document.querySelector('.quick-modal footer button.save-button')?.disabled===true}",'reverse exchange single pending receipt');
  assert(await count()===reverseBefore+2,'reverse exchange pending dispatched once');
  await c.call("function(){globalThis.__myfinhubQaCompleteQuickEventReceipt();delete globalThis.__myfinhubQaCompleteQuickEventReceipt;return true}");
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'reverse exchange acknowledged');
  await writeMode('');
  const findPosting=(note,kind)=>c.call(`function(note,kind){const row=[...document.querySelectorAll('.transactions-approved-table tr[data-transaction-kind="'+kind+'"]')].find(node=>node.textContent.includes(note));return row?{text:row.textContent||'',account:row.querySelector('.transactions-account-name')?.textContent||'',amount:row.querySelector('.amount')?.textContent||''}:null}`,[note,kind]);
  let reverse=await findPosting('QA Reverse Exchange','transfer');
  assert(reverse&&reverse.account.includes('Μετρητά')&&reverse.account.startsWith('Μετρητά')&&reverse.amount.includes('••••••'),'reverse transfer uses cash source and stays masked after save');
  assert(await c.call("function(){const b=document.querySelector('#main-workspace .privacy-toggle');b?.click();return Boolean(b)}"),'deliberate reveal after posting');
  reverse=await findPosting('QA Reverse Exchange','transfer');assert(reverse.amount.includes('5,00')&&reverse.amount.includes('↔'),'acknowledged reverse exchange is neutral');
  for(const [label,kind,note,amount] of [['Έδωσα χρηματικό δώρο','expense','QA Gift Out','7'],['Έλαβα χρηματικό δώρο','income','QA Gift In','8'],['Επιστροφή χρημάτων από αγορά','refund','QA Refund','2']]){
    await startShortcut(label,amount,note);const before=await count();assert(await saveShortcut(),'explicit gift/refund submit');
    await waitFor("function(){return !document.querySelector('.quick-modal')}",'gift/refund receipt');
    assert(await count()===before+1&&await findPosting(note,kind),'gift/refund posts exactly one selected canonical kind');
  }

  for(const [label,kind,note,amount] of [['Δάνεισα χρήματα σε άλλον','lending','QA Lent via Shortcut','10'],['Μου επέστρεψαν δανεικά','repayment','QA Repaid via Shortcut','4']]){
    await clickGlobalQuickEntry();await waitFor("function(){return !!document.querySelector('.quick-modal')}",'lending shortcut draft');
    await chooseShortcut(label);await waitFor("function(){return !!document.querySelector('#context-quick-title')}",'shared contextual lending editor');
    await setLabelInput('Πρόσωπο','QA Shortcut Person');await setLabelInput('Ποσό',amount);await setLabelInput('Σχόλιο',note);
    const before=await count();
    assert(await c.call("function(){const button=document.querySelector('.contextual-quick-modal .editor-actions button.save-button');button?.click();button?.click();return Boolean(button)}"),'contextual lending submit');
    await waitFor("function(){return !document.querySelector('#context-quick-title')}",'contextual lending receipt');
    const posted=await findPosting(note,kind);assert(await count()===before+1&&posted&&posted.amount.includes(kind==='lending'?'−':'+'),'explicit lending/repayment uses the canonical signed cash direction once');
  }
  await startShortcut('Έδωσα μετρητά, πήρα στην τράπεζα','3','QA Unverified Exchange');await writeMode('quick-event-save-ambiguous');
  const unverifiedBefore=await count();assert(await saveShortcut(),'ambiguous exchange submit');
  await waitFor("function(){return document.querySelector('.quick-modal .form-error')?.textContent.includes('Μην την καταχωρίσεις ξανά')&&document.querySelector('.quick-modal footer button.save-button')?.disabled===true}",'ambiguous exchange receipt blocks replay');
  assert(await count()===unverifiedBefore+1&&await findPosting('QA Unverified Exchange','transfer'),'lost response does not trigger a duplicate neutral event');
  const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/ledger-reverse-cash-exchange-unverified.png`,Buffer.from(image.data,'base64'));
  c.close();console.log('Ledger foundations rendered QA passed.');
}finally{
  child.kill('SIGTERM');
  if(child.exitCode===null)await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(2000)]);
  if(child.exitCode===null){child.kill('SIGKILL');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(1200)])}
  for(let attempt=0;attempt<8;attempt+=1){
    try{rmSync(profile,{recursive:true,force:true});break}
    catch(error){
      if(!['ENOTEMPTY','EBUSY','EPERM'].includes(error?.code)||attempt===7)throw error;
      await sleep(150*(attempt+1));
    }
  }
}
