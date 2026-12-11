import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';

const receiptQaUrl=new URL(process.env.RHEOMIQ_QA_URL || 'http://127.0.0.1:5173/qa.html?page=dashboard');
receiptQaUrl.searchParams.set('receipt-persist-posted-qa','1');
const baseUrl=receiptQaUrl.href;
const evidenceDir = process.env.MYFINHUB_UX_EVIDENCE_DIR || '/tmp/myfinhub-ui-ux-qa';
mkdirSync(evidenceDir, { recursive: true });
const configured = process.env.MYFINHUB_QA_USE_FALLBACK === '1'
  ? process.env.MYFINHUB_QA_FALLBACK_BROWSER
  : process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome = configured || execFileSync('bash', ['-lc', 'command -v google-chrome || command -v chromium || command -v chromium-browser'], { encoding: 'utf8' }).trim();
if (!chrome) throw new Error('Chrome/Chromium is required for receipt OCR QA.');

const port = 9253;
const profile = '/tmp/myfinhub-receipt-local-ocr-qa-chrome';
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const child = spawn(chrome, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  '--remote-debugging-address=127.0.0.1',
  `--user-data-dir=${profile}`,
  '--no-sandbox',
  '--disable-gpu',
  '--disable-dev-shm-usage',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitHttp(url) {
  for (let i = 0; i < 120; i += 1) {
    try { const response = await fetch(url); if (response.ok) return; } catch {}
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class Cdp {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.listeners = new Map(); }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
      this.ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id) {
          const pending = this.pending.get(message.id);
          if (!pending) return;
          this.pending.delete(message.id);
          message.error ? pending.reject(new Error(message.error.message)) : pending.resolve(message.result);
          return;
        }
        for (const fn of this.listeners.get(message.method) || []) fn(message.params);
      };
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    const list = this.listeners.get(method) || [];
    list.push(fn);
    this.listeners.set(method, list);
  }
  async call(functionDeclaration, args = []) {
    const root = await this.send('Runtime.evaluate', { expression: 'globalThis' });
    const result = await this.send('Runtime.callFunctionOn', {
      objectId: root.result.objectId,
      functionDeclaration,
      arguments: args.map((value) => ({ value })),
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Runtime function call failed');
    return result.result.value;
  }
  close() { this.ws?.close(); }
}

const assert = (value, message) => { if (!value) throw new Error(`Receipt OCR QA assertion failed: ${message}`); };
let c;
try {
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`, { method: 'PUT' }).then((response) => response.json());
  c = new Cdp(target.webSocketDebuggerUrl);
  await c.open();
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});

  const externalRequests = [];
  const baseOrigin = new URL(baseUrl).origin;
  let monitorOcrNetwork = false;
  c.on('Network.requestWillBeSent', (params) => {
    if (!monitorOcrNetwork) return;
    const url = params.request?.url || '';
    if (!/^https?:/i.test(url)) return;
    try { if (new URL(url).origin !== baseOrigin) externalRequests.push(url); } catch {}
  });

  const waitFor = async (fn, label, args = [], limit = 160) => {
    for (let i = 0; i < limit; i += 1) {
      if (await c.call(fn, args)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  const screenshot = async (name) => {
    const shot = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(`${evidenceDir}/${name}.png`, Buffer.from(shot.data, 'base64'));
  };
  const openReceiptInbox = async () => {
    const opened = await c.call("function(){const visible=node=>Boolean(node&&node.getClientRects().length);const button=[...document.querySelectorAll('[data-global-quick-entry]')].find(visible);button?.click();return Boolean(button)}");
    assert(opened, 'generic Quick Entry launch exists');
    await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))}", 'generic Quick Entry');
    const receipt = await c.call("function(){const button=document.querySelector('.receipt-quick-launch');button?.click();return Boolean(button)}");
    assert(receipt, 'receipt launch exists beside generic Quick Entry');
    await waitFor("function(){return Boolean(document.querySelector('.receipt-inbox'))}", 'receipt inbox');
  };
  const receiptCount = () => c.call(`async function(){
    return await new Promise((resolve,reject)=>{
      const request=indexedDB.open('myfinhub-local-receipts-v1',1);
      request.onsuccess=()=>{
        const db=request.result;
        if(!db.objectStoreNames.contains('receipts')){db.close();resolve(0);return;}
        const tx=db.transaction('receipts','readonly');
        const count=tx.objectStore('receipts').count();
        count.onsuccess=()=>{const value=count.result;db.close();resolve(value)};
        count.onerror=()=>{db.close();reject(count.error)};
      };
      request.onerror=()=>reject(request.error);
    });
  }`);

  console.log('Receipt OCR QA: packaged local OCR assets are reachable');
  const manifestUrl=new URL('/ocr/asset-manifest.json',baseUrl).href;
  const manifestResponse=await fetch(manifestUrl);
  assert(manifestResponse.ok,`OCR asset manifest unavailable: ${manifestResponse.status}`);
  const manifest=await manifestResponse.json();
  assert(manifest.tesseractJs==='7.0.0','OCR manifest pins Tesseract 7');
  assert(Array.isArray(manifest.languages)&&manifest.languages.includes('ell')&&manifest.languages.includes('eng'),'OCR manifest includes Greek and English');
  assert(Array.isArray(manifest.coreFiles)&&manifest.coreFiles.length>0,'OCR manifest includes local WASM core files');

  console.log('Receipt OCR QA: fast capture persists before OCR');
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}", 'QA workspace');
  await openReceiptInbox();
  const generated = await c.call(`async function(){
    const canvas=document.createElement('canvas');
    canvas.width=1200;canvas.height=900;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#000';ctx.textBaseline='top';ctx.font='700 78px Arial, sans-serif';
    ctx.fillText('MY MARKET',90,90);
    ctx.font='600 60px Arial, sans-serif';
    ctx.fillText('RECEIPT',90,220);
    ctx.fillText('DATE 22/08/2026',90,360);
    ctx.font='700 72px Arial, sans-serif';
    ctx.fillText('TOTAL 24.50 EUR',90,520);
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('canvas blob failed')),'image/png'));
    const file=new File([blob],'qa-receipt.png',{type:'image/png',lastModified:Date.now()});
    const inputs=document.querySelectorAll('.receipt-file-input');
    const input=inputs[1];
    if(!input)return false;
    const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    return file.size>0;
  }`);
  assert(generated, 'synthetic PNG injected through normal file input');
  await waitFor("function(){return (document.querySelector('.receipt-success')?.textContent||'').includes('Αποθηκεύτηκε για αργότερα')}", 'capture persistence confirmation');
  assert((await receiptCount()) === 1, 'one durable local receipt exists immediately after capture');
  assert((await c.call("function(){return document.querySelectorAll('.receipt-draft-row').length}")) === 1, 'pending inbox shows captured draft');
  await screenshot('receipt-local-captured');
  const deleteReceiptRequested=await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').trim()==='Διαγραφή');button?.click();return Boolean(button)}");
  assert(deleteReceiptRequested,'receipt exposes local delete action');
  await waitFor("function(){const dialog=document.querySelector('[role=alertdialog]');return Boolean(dialog&&(dialog.textContent||'').includes('Διαγραφή τοπικής απόδειξης;'))}",'receipt delete confirmation');
  const receiptConfirmTopmost=await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');if(!dialog)return false;const r=dialog.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const top=document.elementFromPoint(x,y);return Boolean(r.width>0&&r.height>0&&top&&(top===dialog||dialog.contains(top)))}");
  assert(receiptConfirmTopmost,'receipt delete confirmation renders above Receipt Inbox');
  await sleep(180);
  await screenshot('confirm-receipt-delete');
  const deleteCancel=await c.call("function(){const dialog=document.querySelector('[role=alertdialog]');const button=[...dialog?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').trim()==='Ακύρωση');button?.click();return Boolean(button)}");
  assert(deleteCancel,'receipt delete confirmation exposes safe cancel');
  await waitFor("function(){return !document.querySelector('[role=alertdialog]')}",'receipt delete cancel');
  assert((await receiptCount())===1,'cancelled receipt delete preserves local draft');

  console.log('Receipt OCR QA: receipt survives close and reload');
  await c.call("function(){document.querySelector('.receipt-inbox-header .icon-button')?.click();return true}");
  await waitFor("function(){return !document.querySelector('.receipt-inbox')}", 'receipt inbox close');
  await c.call("function(){document.querySelector('.quick-modal:not(.contextual-quick-modal) button[aria-label=\"Κλείσιμο καταχώρισης\"]')?.click();return true}");
  await waitFor("function(){return !document.querySelector('.quick-modal')}", 'Quick Entry close');
  await c.send('Page.reload');
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}", 'workspace after reload');
  assert((await receiptCount()) === 1, 'receipt remains in IndexedDB after reload');
  await openReceiptInbox();
  await waitFor("function(){return document.querySelectorAll('.receipt-draft-row').length===1}", 'reopened inbox hydration');
  assert((await c.call("function(){return document.querySelectorAll('.receipt-draft-row').length}")) === 1, 'reopened inbox restores receipt');

  console.log('Receipt OCR QA: missing packaged asset fails recoverably without losing the local receipt');
  await c.send('Network.setBlockedURLs',{urls:['*://*/ocr/asset-manifest.json']});
  const failedScanClicked = await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Σάρωση τώρα'));button?.click();return Boolean(button)}");
  assert(failedScanClicked,'scan now action exists for missing-asset recovery');
  await waitFor("function(){const text=document.querySelector('.form-error')?.textContent||'';return text.includes('Λείπουν ή δεν φορτώνουν τα τοπικά αρχεία OCR')}",'missing OCR asset recovery message');
  assert((await receiptCount())===1,'missing OCR assets do not delete the locally persisted receipt');
  await screenshot('receipt-local-ocr-assets-unavailable');
  await c.send('Network.setBlockedURLs',{urls:[]});

  console.log('Receipt OCR QA: self-hosted OCR retries locally and creates proposal');
  externalRequests.length = 0;
  monitorOcrNetwork = true;
  const scanClicked = await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Σάρωση τώρα'));button?.click();return Boolean(button)}");
  assert(scanClicked, 'scan retry action exists after missing local asset failure');
  await waitFor("function(){return !document.querySelector('.form-error')}", 'prior OCR asset error clears before retry');
  await waitFor("function(){return Boolean(document.querySelector('.receipt-proposal h3'))||Boolean(document.querySelector('.form-error'))}", 'OCR completion', [], 650);
  monitorOcrNetwork = false;
  const scanError = await c.call("function(){return document.querySelector('.form-error')?.textContent||''}");
  assert(!scanError, `local OCR failed: ${scanError}`);
  const reviewValues = await c.call("function(){return {merchant:document.querySelector('input[aria-label=\"Διόρθωση καταστήματος απόδειξης\"]')?.value||'',date:document.querySelector('input[aria-label=\"Διόρθωση ημερομηνίας απόδειξης\"]')?.value||'',total:document.querySelector('input[aria-label=\"Διόρθωση ποσού απόδειξης\"]')?.value||'',currencyPicker:document.querySelector('[aria-label=\"Διόρθωση νομίσματος απόδειξης\"]')!==null}}");
  assert(/MY\s*MARKET/i.test(reviewValues.merchant), `merchant proposal missing: ${JSON.stringify(reviewValues)}`);
  assert(/22.*Αυγ.*2026/i.test(reviewValues.date), `date proposal missing: ${JSON.stringify(reviewValues)}`);
  assert(Number(reviewValues.total)===24.5, `total proposal missing: ${JSON.stringify(reviewValues)}`);
  const persistedOcrProposal=await c.call(`async function(){return await new Promise((resolve,reject)=>{const request=indexedDB.open('myfinhub-local-receipts-v1',1);request.onsuccess=()=>{const db=request.result;const tx=db.transaction('receipts','readonly');const all=tx.objectStore('receipts').getAll();all.onsuccess=()=>{const row=all.result[0];db.close();resolve(row?.proposal||null)};all.onerror=()=>{db.close();reject(all.error)}};request.onerror=()=>reject(request.error)})}`);
  assert(persistedOcrProposal?.currency==='EUR', `stored OCR currency proposal missing: ${JSON.stringify(persistedOcrProposal)}`);
  assert(!reviewValues.currencyPicker, `EUR-only receipt review must not expose a currency dropdown: ${JSON.stringify(reviewValues)}`);
  assert(externalRequests.length === 0, `OCR scan made external HTTP requests: ${externalRequests.join(', ')}`);

  await screenshot('receipt-local-ocr-proposal');

  console.log('Receipt OCR QA: owner-reviewed item cents, invalid guard and persistent local correction');
  const addReviewItem=async expected=>{
    const clicked=await c.call("function(){const button=[...document.querySelectorAll('.receipt-proposal button')].find(node=>(node.textContent||'').trim()==='Προσθήκη γραμμής');button?.click();return Boolean(button&&!button.disabled)}");
    assert(clicked,'owner can add a local OCR line without posting a transaction');
    await waitFor("function(count){return document.querySelectorAll('.receipt-item-row').length===count}",'receipt item count',[expected]);
  };
  const editReviewField=async(label,value)=>{
    const updated=await c.call("function(label,value){const input=[...document.querySelectorAll('input[aria-label]')].find(node=>node.getAttribute('aria-label')===label);if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[label,value]);
    assert(updated,`receipt item editor input exists: ${label}`);
    await waitFor("function(label,value){return [...document.querySelectorAll('input[aria-label]')].some(node=>node.getAttribute('aria-label')===label&&node.value===value)}",'edited receipt item field',[label,value]);
  };
  await addReviewItem(1);
  await editReviewField('Διόρθωση περιγραφής γραμμής 1','QA τοπικό προϊόν 1');
  await editReviewField('Διόρθωση ποσού γραμμής 1','20.25');
  await addReviewItem(2);
  await editReviewField('Διόρθωση περιγραφής γραμμής 2','QA τοπικό προϊόν 2');
  await editReviewField('Διόρθωση ποσού γραμμής 2','4.251');
  await waitFor("function(){const save=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Αποθήκευση διορθώσεων'));return Boolean(save?.disabled&&document.querySelector('#receipt-review-items-error'))}",'sub-cent receipt item save guard');
  assert((await receiptCount())===1,'invalid OCR item edit never deletes its local receipt');
  await editReviewField('Διόρθωση ποσού γραμμής 2','4.25');
  const captureLocked=await c.call("function(){const buttons=[...document.querySelectorAll('.receipt-capture-actions button')];const expected=typeof navigator.mediaDevices?.getUserMedia==='function'?3:2;const files=[...document.querySelectorAll('.receipt-capture-actions input[type=file]')];return buttons.length===expected&&buttons.every(button=>button.disabled)&&files.length===2&&files.every(input=>input.disabled)}");
  assert(captureLocked,'dirty review cannot silently replace selected receipt via new capture');
  const closeRequested=await c.call("function(){const button=document.querySelector('.receipt-inbox-header button');button?.click();return Boolean(button)}");
  assert(closeRequested,'receipt review close exists');
  await waitFor("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');return Boolean(dialog&&(dialog.textContent||'').includes('μη αποθηκευμένων διορθώσεων'))}",'receipt unsaved review discard prompt');
  const canceled=await c.call("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const button=[...dialog?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Ακύρωση'));button?.click();return Boolean(button)}");
  assert(canceled,'receipt discard prompt supports cancellation');
  await waitFor("function(){return !document.querySelector('.app-confirm-dialog[role=alertdialog]')}",'receipt discard cancelled');
  assert(await c.call("function(){return Boolean(document.querySelector('.receipt-inbox'))&&[...document.querySelectorAll('input[aria-label]')].some(input=>input.getAttribute('aria-label')==='Διόρθωση ποσού γραμμής 2'&&input.value==='4.25')}"),'receipt editor retains unsaved corrections after cancelled discard');
  assert((await receiptCount())===1,'receipt discard cancellation never posts or deletes a local draft');
  await waitFor("function(){return (document.querySelector('.receipt-item-balance')?.textContent||'').includes('Συμφωνεί')}",'precisely balanced 20.25+4.25 EUR receipt items');
  const itemInputs=await c.call("function(){return {items:document.querySelectorAll('.receipt-item-row').length,categorySelectors:document.querySelectorAll('.receipt-item-category [aria-label^=\"Κατηγορία γραμμής\"]').length,balanced:(document.querySelector('.receipt-item-balance')?.textContent||'').includes('Συμφωνεί')}}");
  assert(itemInputs.items===2&&itemInputs.categorySelectors===2&&itemInputs.balanced,`OCR item review must expose live taxonomy and exactly reconciled EUR cents: ${JSON.stringify(itemInputs)}`);
  await c.call("function(){document.querySelector('.receipt-items-review')?.scrollIntoView({block:'center',behavior:'instant'});return true}");
  await sleep(120);
  await screenshot('receipt-local-reviewed-items-desktop');
  await c.send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await sleep(160);
  await c.call("function(){document.querySelector('.receipt-items-review')?.scrollIntoView({block:'center',behavior:'instant'});return true}");
  await sleep(120);
  const itemMobile=await c.call("function(){const parent=document.querySelector('.receipt-inbox'),rows=[...document.querySelectorAll('.receipt-item-row')],rect=parent?.getBoundingClientRect();return {rows:rows.length,cssWidth:innerWidth,visualWidth:visualViewport?.width??null,overlap:rows.some(row=>{const r=row.getBoundingClientRect();return r.width>0&&(r.left<0||r.right>376)}),overflow:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth,modal:rect?{left:rect.left,right:rect.right}:null}}");
  assert(itemMobile.rows===2&&!itemMobile.overlap&&itemMobile.overflow<=1&&itemMobile.modal?.left>=-1&&itemMobile.modal?.right<=376,`375px item editor remains contained: ${JSON.stringify(itemMobile)}`);
  const captureGeometry=async width=>{
    await c.send('Emulation.setDeviceMetricsOverride',{width,height:812,deviceScaleFactor:1,mobile:true});
    await waitFor("function(width){return innerWidth===width}",'receipt mobile viewport',[width]);
    const bounds=await c.call("function(){const root=document.querySelector('.receipt-capture-actions'),outer=root.getBoundingClientRect();return [...root.querySelectorAll('button')].map(button=>{const b=button.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(button);return {label:button.textContent.trim(),ok:b.width>0&&b.height>=44&&b.left>=outer.left-1&&b.right<=outer.right+1&&button.scrollWidth<=button.clientWidth+1&&[...range.getClientRects()].every(r=>r.left>=b.left-1&&r.right<=b.right+1&&r.top>=b.top-1&&r.bottom<=b.bottom+1)}})}");
    assert(bounds.length===(await c.call("function(){return typeof navigator.mediaDevices?.getUserMedia==='function'?3:2}"))&&bounds.every(row=>row.ok),'receipt capture labels fully contained '+width+': '+JSON.stringify(bounds));
    if(width<=360)assert(await c.call("function(){const root=document.querySelector('.receipt-capture-actions'),style=getComputedStyle(root),contentWidth=root.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);return [...root.querySelectorAll('button')].every(button=>Math.abs(button.getBoundingClientRect().width-contentWidth)<=1)}"),'narrow receipt capture uses complete action rows');
  };
  await captureGeometry(320);
  await screenshot('receipt-capture-labels-320');
  await captureGeometry(375);
  await screenshot('receipt-local-reviewed-items-mobile');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  // Deterministic browser negative-path: hold only the next local receipt DB open
  // while an owner save is in-flight. No finance function, transaction schema or
  // production code is patched by the synthetic browser fixture.
  const armedLocalWrite=await c.call(`function(){
    if(window.__qaReceiptWriteGate)return false;
    const proto=IDBFactory.prototype,original=proto.open;
    const gate={proto,original,armed:false,ready:false,release:null};
    window.__qaReceiptWriteGate=gate;
    proto.open=function(...args){
      const request=original.apply(this,args);
      if(args[0]==='myfinhub-local-receipts-v1'&&!gate.armed){
        gate.armed=true;
        proto.open=original;
        Object.defineProperty(request,'onsuccess',{configurable:true,set(handler){
          request.addEventListener('success',event=>{
            gate.ready=true;
            gate.release=()=>handler?.call(request,event);
          },{once:true});
        }});
      }
      return request;
    };
    return true;
  }`);
  assert(armedLocalWrite,'isolated deterministic local-review-write gate armed');
  let persistItemsClicked=false;
  try{
    persistItemsClicked=await c.call("function(){document.activeElement instanceof HTMLElement&&document.activeElement.blur();const b=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Αποθήκευση διορθώσεων'));if(!b||b.disabled)return false;b.click();return true}");
    assert(persistItemsClicked,'valid reviewed OCR lines can be saved independently of finance');
    await waitFor("function(){return Boolean(window.__qaReceiptWriteGate?.ready)&&document.querySelector('.receipt-inbox-layout')?.inert===true}",'local OCR review save held by IndexedDB open gate');
    const pendingReview=await c.call(`function(){
      const layout=document.querySelector('.receipt-inbox-layout');
      const close=document.querySelector('.receipt-inbox-header button');
      const capture=[...document.querySelectorAll('.receipt-capture-actions button')];
      const files=[...document.querySelectorAll('.receipt-capture-actions input[type=file]')];
      const editor=document.querySelector('input[aria-label=\"Διόρθωση περιγραφής γραμμής 1\"]');
      const before=editor?.value;
      editor?.focus();
      return {busy:layout?.getAttribute('aria-busy'),inert:layout?.inert,
        headerCloseDisabled:close?.disabled,captureDisabled:capture.every(x=>x.disabled)&&capture.length===(typeof navigator.mediaDevices?.getUserMedia==='function'?3:2),
        nativeFileInputsDisabled:files.length===2&&files.every(x=>x.disabled),
        focusBlocked:document.activeElement!==editor,unchanged:editor?.value===before,
        progress:[...document.querySelectorAll('.receipt-live-state[role=status]')].some(x=>(x.textContent||'').includes('Αποθήκευση διορθώσεων απόδειξης'))};
    }`);
    assert(pendingReview.busy==='true'&&pendingReview.inert&&pendingReview.headerCloseDisabled&&pendingReview.captureDisabled&&pendingReview.nativeFileInputsDisabled&&pendingReview.focusBlocked&&pendingReview.unchanged&&pendingReview.progress,`real Chromium pending receipt save must lock all review and capture affordances: ${JSON.stringify(pendingReview)}`);
    await screenshot('receipt-local-review-save-inflight-locked');
    assert((await receiptCount())===1,'pending review save cannot delete receipt or create finance');
  }finally{
    const released=await c.call(`function(){
      const gate=window.__qaReceiptWriteGate;
      if(!gate)return false;
      gate.proto.open=gate.original;
      const release=gate.release;
      delete window.__qaReceiptWriteGate;
      release?.();
      return Boolean(release);
    }`);
    assert(released,'held IndexedDB open was released without modifying other requests');
  }
  await waitFor("function(){const layout=document.querySelector('.receipt-inbox-layout');const close=document.querySelector('.receipt-inbox-header button');return Boolean(layout&&layout.inert===false&&layout.getAttribute('aria-busy')==='false'&&!close?.disabled)}",'receipt editors and close re-enabled after local save');
  const afterPendingReview=await c.call("function(){const field=document.querySelector('input[aria-label=\"Διόρθωση περιγραφής γραμμής 1\"]');return {value:field?.value,saveFeedback:(document.querySelector('.receipt-success')?.textContent||'').includes('διορθώσεις')}}");
  assert(afterPendingReview.value==='QA τοπικό προϊόν 1'&&afterPendingReview.saveFeedback,`owner review survives successful local save: ${JSON.stringify(afterPendingReview)}`);
  assert(persistItemsClicked,'valid reviewed OCR lines can be saved independently of finance');
  await waitFor("function(){return (document.querySelector('.receipt-success')?.textContent||'').includes('διορθώσεις')}",'reviewed OCR line local save receipt');
  const localLines=await c.call(`async function(){return await new Promise((resolve,reject)=>{const request=indexedDB.open('myfinhub-local-receipts-v1',1);request.onsuccess=()=>{const db=request.result,tx=db.transaction('receipts','readonly'),req=tx.objectStore('receipts').getAll();req.onsuccess=()=>{const p=req.result[0]?.proposal;db.close();resolve({count:p?.items?.length??0,sum:p?.items?.reduce((n,x)=>n+Math.round(x.amount*100),0),balanced:p?.itemsBalanced})};req.onerror=()=>reject(req.error)};request.onerror=()=>reject(request.error)})}`);
  assert(localLines.count===2&&localLines.sum===2450&&localLines.balanced===true,`exact 2450 cents stored only as owner-reviewed local proposal: ${JSON.stringify(localLines)}`);
  console.log('Receipt OCR QA: confirmed local review write must not need a second IndexedDB list read');
  await editReviewField('Διόρθωση περιγραφής γραμμής 1','QA προϊόν χωρίς δεύτερη ανάγνωση');
  const noSecondReadArmed=await c.call(`function(){
    if(window.__qaReceiptPostSaveReadGuard)return false;
    const proto=IDBFactory.prototype,original=proto.open;
    const gate={proto,original,opens:0};
    window.__qaReceiptPostSaveReadGuard=gate;
    proto.open=function(...args){
      if(args[0]==='myfinhub-local-receipts-v1'){
        gate.opens++;
        if(gate.opens>1)throw new Error('QA_UNEXPECTED_READ_AFTER_LOCAL_WRITE_COMMIT');
      }
      return original.apply(this,args);
    };
    return true;
  }`);
  assert(noSecondReadArmed,'read-after-write regression guard armed only inside local Chromium QA');
  try{
    const clicked=await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Αποθήκευση διορθώσεων'));button?.click();return Boolean(button&&!button.disabled)}");
    assert(clicked,'corrected local review can be submitted while redundant list reads are denied');
    await waitFor("function(){const field=document.querySelector('input[aria-label=\"Διόρθωση περιγραφής γραμμής 1\"]');const success=(document.querySelector('.receipt-success')?.textContent||'').includes('διορθώσεις');return Boolean(field?.value==='QA προϊόν χωρίς δεύτερη ανάγνωση'&&success&&!document.querySelector('#receipt-inbox-error')&&!document.querySelector('.receipt-inbox-layout')?.inert)}",'confirmed local review remains visible and truthful without follow-up read');
    const observed=await c.call("function(){const gate=window.__qaReceiptPostSaveReadGuard;return {opens:gate?.opens,success:Boolean(document.querySelector('.receipt-success')),error:Boolean(document.querySelector('#receipt-inbox-error')),selectedText:document.querySelector('input[aria-label=\"Διόρθωση περιγραφής γραμμής 1\"]')?.value}}");
    assert(observed.opens===1&&observed.success&&!observed.error&&observed.selectedText==='QA προϊόν χωρίς δεύτερη ανάγνωση','successful local review must reconcile confirmed write with zero redundant read: '+JSON.stringify(observed));
    await screenshot('receipt-local-review-save-without-secondary-read-desktop');
  }finally{
    const restored=await c.call("function(){const gate=window.__qaReceiptPostSaveReadGuard;if(!gate)return false;gate.proto.open=gate.original;delete window.__qaReceiptPostSaveReadGuard;return true}");
    assert(restored,'QA-only IndexedDB factory hook restored');
  }
  console.log('Receipt OCR QA: reviewed categories open one canonical split, without posting money');
  for(let i=0;i<2;i++){
    const opened=await c.call("function(index){const input=document.querySelector('input[role=combobox][aria-label=\"Κατηγορία γραμμής '+(index+1)+'\"]');if(!input||input.disabled)return false;input.click();return true}",[i]);
    assert(opened,`shared category combobox exists on receipt item ${i+1}`);
    await waitFor("function(){return Boolean(document.querySelector('.owned-select-popover [role=option][data-option-level=category]:not(:disabled)'))}",'full live taxonomy popover');
    const chosen=await c.call("function(){const option=document.querySelector('.owned-select-popover [role=option][data-option-level=category]:not(:disabled)');if(!option)return null;const label=(option.textContent||'').trim();option.click();return label}");
    assert(chosen,`at least one actual expense taxonomy category is offered for item ${i+1}`);
    await waitFor("function(index,label){const input=document.querySelector('input[role=combobox][aria-label=\"Κατηγορία γραμμής '+(index+1)+'\"]');return Boolean(input?.value===label&&input.getAttribute('aria-expanded')==='false')}",'owner-selected category from real popover',[i,chosen]);
  }
  const possibleExisting=await c.call("function(){const c=document.querySelector('.receipt-existing-confirm input');if(!c)return false;c.click();return true}");
  if(possibleExisting)await waitFor("function(){return document.querySelector('.receipt-existing-confirm input')?.checked===true}",'explicit duplicate review confirmation');
  await waitFor("function(){const node=[...document.querySelectorAll('.receipt-review-actions button')].find(b=>(b.textContent||'').includes('Χρήση ως επιμερισμένη δαπάνη'));return Boolean(node&&!node.disabled)}",'owner-reviewed split becomes available');
  await screenshot('receipt-reviewed-split-ready-desktop');
  const handoff=await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(b=>(b.textContent||'').includes('Χρήση ως επιμερισμένη δαπάνη'));if(!button||button.disabled)return false;button.click();return true}");
  assert(handoff,'owner explicitly chose reviewed receipt split');
  await waitFor("function(){const dialog=document.querySelector('.quick-modal:not(.contextual-quick-modal)');return Boolean(dialog&&!document.querySelector('.receipt-inbox')&&dialog.querySelector('.generic-kind-grid [aria-pressed=\"true\"]')?.textContent?.includes('Σύνθετη αγορά'))}",'existing canonical split Quick Entry handoff');
  const prefill=await c.call("function(){const m=document.querySelector('.quick-modal:not(.contextual-quick-modal)');return {parts:m?.querySelectorAll('.split-line-taxonomy').length??0,amounts:[...(m?.querySelectorAll('input[aria-label^=\"Ποσό μέρους\"]')||[])].map(x=>x.value),notes:[...(m?.querySelectorAll('input[aria-label^=\"Περιγραφή μέρους\"]')||[])].map(x=>x.value)}}");
  assert(prefill.parts===2&&prefill.amounts.length===2&&prefill.amounts[0]==='20,25'&&prefill.amounts[1]==='4,25'&&prefill.notes[0]==='QA προϊόν χωρίς δεύτερη ανάγνωση',`verified receipt split prefill: ${JSON.stringify(prefill)}`);
  assert((await receiptCount())===1,'split handoff alone preserves local receipt until durable save');
  // A transitioning modal can be partially transparent in a screenshot even
  // after the DOM and form fields exist; await the real stable painted state.
  await waitFor("function(){const m=document.querySelector('.quick-modal:not(.contextual-quick-modal)');if(!m)return false;return Number.parseFloat(getComputedStyle(m).opacity)>=0.99}",'settled canonical split modal opacity');
  await sleep(350);
  await screenshot('receipt-reviewed-split-quick-entry');
  const cancelled=await c.call("function(){const b=[...document.querySelectorAll('.quick-modal:not(.contextual-quick-modal) footer button')].find(n=>(n.textContent||'').trim()==='Ακύρωση');b?.click();return Boolean(b)}");
  assert(cancelled,'split Quick Entry cancellation available');
  await waitFor("function(){return !document.querySelector('.quick-modal:not(.contextual-quick-modal)')}",'cancelled split Quick Entry closes');
  assert((await receiptCount())===1,'cancelled split never deletes the receipt');
  await openReceiptInbox();
  await waitFor("function(){return document.querySelectorAll('.receipt-item-row').length===2}",'receipt remains editable after split cancellation');


  console.log('Receipt OCR QA: foreign OCR cannot be applied without explicit corrected EUR amount');
  const changedCurrency=await c.call(`async function(){return await new Promise((resolve,reject)=>{const request=indexedDB.open('myfinhub-local-receipts-v1',1);request.onsuccess=()=>{const db=request.result;const tx=db.transaction('receipts','readwrite');const store=tx.objectStore('receipts');const all=store.getAll();all.onsuccess=()=>{const row=all.result[0];if(!row?.proposal){db.close();resolve(false);return}store.put({...row,proposal:{...row.proposal,currency:'USD',itemsCurrency:'USD'},updatedAt:new Date(Date.now()+1000).toISOString()})};tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>{db.close();reject(tx.error)}};request.onerror=()=>reject(request.error)})}`);
  assert(changedCurrency,'synthetic local foreign currency OCR fixture updated without finance write');
  await c.call("function(){document.querySelector('.receipt-inbox-header .icon-button')?.click();return true}");
  await waitFor("function(){return !document.querySelector('.receipt-inbox')}",'receipt closes before foreign rehydrate');
  await openReceiptInbox();
  await waitFor("function(){return Boolean(document.querySelector('.receipt-currency-warning'))}",'foreign OCR guard warning');
  const foreignBlocked=await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση'));return Boolean(button?.disabled)&&!document.querySelector('[aria-label=\"Διόρθωση νομίσματος απόδειξης\"]')}");
  assert(foreignBlocked,'foreign source requires explicit EUR correction and never offers currency selector');
  const foreignLines=await c.call("function(){const balance=document.querySelector('.receipt-item-balance');const split=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Χρήση ως επιμερισμένη δαπάνη'));return {message:balance?.textContent||'',splitBlocked:Boolean(split?.disabled)}}");
  assert(foreignLines.message.includes('δεν έχει επιβεβαιωθεί ως EUR')&&foreignLines.message.includes('Δεν υπολογίζονται ως ευρώ')&&!foreignLines.message.includes('Σύνολο γραμμών:')&&foreignLines.splitBlocked,'foreign OCR lines are never silently denominated in EUR: '+JSON.stringify(foreignLines));
  await screenshot('receipt-foreign-currency-safety');

  console.log('Receipt OCR QA: user corrections persist locally and reviewed proposal owns the Quick Entry prefill');
  const reviewEdited=await c.call("function(){const set=(input,value)=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;setter?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))};const merchant=document.querySelector('input[aria-label=\"Διόρθωση καταστήματος απόδειξης\"]');const amount=document.querySelector('input[aria-label=\"Διόρθωση ποσού απόδειξης\"]');if(!merchant||!amount)return false;set(merchant,'QA CORRECTED MARKET');set(amount,'31.75');return true}");
  assert(reviewEdited,'editable OCR merchant and amount controls exist');
  await waitFor("function(){const m=document.querySelector('input[aria-label=\"Διόρθωση καταστήματος απόδειξης\"]'),a=document.querySelector('input[aria-label=\"Διόρθωση ποσού απόδειξης\"]');return m?.value==='QA CORRECTED MARKET'&&a?.value==='31.75'}",'edited OCR review values');
  const saveCorrections=await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Αποθήκευση διορθώσεων'));button?.click();return Boolean(button&&!button.disabled)}");
  assert(saveCorrections,'save OCR corrections action exists');
  await waitFor("function(){return (document.querySelector('.receipt-success')?.textContent||'').includes('διορθώσεις')}",'local OCR correction persistence');
  const persistedReview=await c.call(`async function(){return await new Promise((resolve,reject)=>{const request=indexedDB.open('myfinhub-local-receipts-v1',1);request.onsuccess=()=>{const db=request.result;const tx=db.transaction('receipts','readonly');const all=tx.objectStore('receipts').getAll();all.onsuccess=()=>{const row=all.result[0];db.close();resolve(row?.proposal||null)};all.onerror=()=>{db.close();reject(all.error)}};request.onerror=()=>reject(request.error)})}`);
  assert(persistedReview?.currency==='EUR','explicit EUR amount correction normalizes previously foreign OCR proposal');
  assert(persistedReview?.itemsCurrency==='USD','EUR total correction preserves foreign line currency provenance');
  assert(persistedReview?.merchant==='QA CORRECTED MARKET'&&Number(persistedReview?.total)===31.75,`corrected OCR proposal not persisted locally: ${JSON.stringify(persistedReview)}`);
  await screenshot('receipt-local-ocr-reviewed');

  const applyClicked = await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(node=>(node.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση'));button?.click();return Boolean(button)}");
  assert(applyClicked, 'reviewed proposal handoff action exists');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))&&!document.querySelector('.receipt-inbox')}", 'Quick Entry after reviewed proposal');
  assert((await receiptCount()) === 1, 'receipt remains pending before normal Quick Entry submit');
  const quickValues = await c.call("function(){return [...document.querySelectorAll('.quick-modal:not(.contextual-quick-modal) input')].map(input=>input.value)}");
  assert(quickValues.some((value) => value==='QA CORRECTED MARKET'), `corrected merchant not prefilled: ${JSON.stringify(quickValues)}`);
  assert(quickValues.some((value) => value === '2026-08-22' || /22\s+Αυγ\s+2026/i.test(value)), `date not prefilled: ${JSON.stringify(quickValues)}`);
  assert(quickValues.some((value) => value === '31,75'), `corrected amount not prefilled: ${JSON.stringify(quickValues)}`);
  console.log('Receipt OCR QA: committed finance write survives failed local receipt cleanup and retries only local cleanup');
  const financeWritesBefore=await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}");
  const localCleanupBlocked=await c.call("function(){const proto=IDBObjectStore.prototype,original=proto.delete;proto.delete=function(key){if(this.name==='receipts')throw new Error('QA_RECEIPT_DELETE_BLOCKED');return original.call(this,key)};window.__qaRestoreReceiptDelete=()=>{proto.delete=original};return true}");
  assert(localCleanupBlocked,'local receipt deletion rejection fixture installed');
  try{
    const submitClicked = await c.call("function(){const button=[...document.querySelectorAll('.quick-modal:not(.contextual-quick-modal) footer button')].find(node=>(node.textContent||'').includes('Καταχώριση'));button?.click();return Boolean(button)}");
    assert(submitClicked, 'normal Quick Entry submit exists');
    await waitFor("function(){return !document.querySelector('.quick-modal')}", 'confirmed finance transaction submit');
    await waitFor("function(){return [...document.querySelectorAll('.operation-feedback[data-feedback-tone=\"warning\"]')].some(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'))}",'committed finance with local receipt cleanup failure banner');
    const partial=await c.call("function(){const warning=[...document.querySelectorAll('.operation-feedback[data-feedback-tone=\"warning\"]')].find(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'));return {warning:warning?.textContent||'',retry:[...warning?.querySelectorAll('button')||[]].some(button=>(button.textContent||'').includes('Επανάληψη καθαρισμού')),financeError:Boolean(document.querySelector('.quick-modal .form-error'))}}");
    assert(partial.retry&&partial.warning.includes('Μην καταχωρίσεις ξανά')&&!partial.financeError,'finance commit remains successful, local cleanup remains explicitly retryable');
    assert((await receiptCount())===1,'failed cleanup preserves local receipt evidence after finance commit');
    const financeWritesAfterCommit=await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}");
    assert(financeWritesAfterCommit===financeWritesBefore+1,'one and only one acknowledged synthetic finance write precedes cleanup retry');
    await screenshot('receipt-local-after-finance-cleanup-failed');
    const blockedRetry=await c.call("function(){const warning=[...document.querySelectorAll('.operation-feedback[data-feedback-tone=warning]')].find(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'));const button=[...warning?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Επανάληψη καθαρισμού'));if(!button||button.disabled)return false;button.click();return true}");
    assert(blockedRetry,'explicit local-only retry is available even while receipt database deletion remains blocked');
    await sleep(220);
    await waitFor("function(){const warning=[...document.querySelectorAll('.operation-feedback[data-feedback-tone=warning]')].find(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'));const button=[...warning?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Επανάληψη καθαρισμού'));return Boolean(warning&&button&&!button.disabled)}",'failed local-only retry keeps visible warning and editable retry');
    assert((await receiptCount())===1,'rejected local-only retry must preserve the draft for another attempt');
    assert((await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}"))===financeWritesAfterCommit,'failed local-only retry never re-posts the committed finance event');
    await screenshot('receipt-local-retry-still-blocked');
  }finally{
    await c.call("function(){window.__qaRestoreReceiptDelete?.();delete window.__qaRestoreReceiptDelete;return true}");
  }
  // The finance receipt remains final across page reloads even when the
  // independent IndexedDB DELETE never completed. Re-entering the receipt
  // must not expose another finance posting action.
  const durablePosted=await c.call(`async function(){return await new Promise((resolve,reject)=>{const open=indexedDB.open('myfinhub-local-receipts-v1',1);open.onsuccess=()=>{const db=open.result,tx=db.transaction('receipts','readonly'),request=tx.objectStore('receipts').getAll();request.onsuccess=()=>{const values=request.result;db.close();resolve(values.length===1&&values[0]?.status==='posted')};request.onerror=()=>{db.close();reject(request.error)}};open.onerror=()=>reject(open.error)})}`);
  assert(durablePosted,'failed local cleanup durably marks the confirmed receipt posted before delete');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'reload after committed finance/failed receipt deletion');
  await waitFor("function(){return [...document.querySelectorAll('.operation-feedback[data-feedback-tone=warning]')].some(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'))}",'posted receipt cleanup warning recovered after reload');
  const restoredSyntheticFinance=await c.call("function(){return Boolean(sessionStorage.getItem('myfinhub:qa-receipt-confirmed-event'))}");
  assert(restoredSyntheticFinance,'QA-only previously acknowledged purchase survives reload for later duplicate-purchase proof');
  const writesAfterReload=await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}");
  assert(writesAfterReload===0,'synthetic QA finance writer is not replayed on page reload');
  await screenshot('receipt-local-posted-after-reload');
  await openReceiptInbox();
  await waitFor("function(){return (document.querySelector('.receipt-draft-open')?.textContent||'').includes('Ήδη καταχωρισμένη')}",'posted receipt label in reloaded inbox');
  const postedInbox=await c.call("function(){const pane=document.querySelector('.receipt-review-pane'),actions=document.querySelector('.receipt-review-actions');return {posted:(pane?.textContent||'').includes('Η οικονομική κίνηση έχει ήδη καταχωριστεί.'),noEntry:![...actions?.querySelectorAll('button')||[]].some(node=>/Χρήση|καταχώριση|Σάρωση/.test(node.textContent||'')),deleteOnly:!![...actions?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Διαγραφή'))}}");
  assert(postedInbox.posted&&postedInbox.noEntry&&postedInbox.deleteOnly,'posted receipt cannot hand off, rescan or re-post after reload');
  await screenshot('receipt-local-posted-no-repost-after-reload');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return [...document.querySelectorAll('.operation-feedback[data-feedback-tone=warning]')].some(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'))}",'recovered receipt cleanup control');
  const retryLocalCleanup=await c.call("function(){const warning=[...document.querySelectorAll('.operation-feedback[data-feedback-tone=\"warning\"]')].find(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'));const button=[...warning?.querySelectorAll('button')||[]].find(node=>(node.textContent||'').includes('Επανάληψη καθαρισμού'));button?.click();return Boolean(button)}");
  assert(retryLocalCleanup,'explicit local-only receipt cleanup retry exists');
  await waitFor("function(){return ![...document.querySelectorAll('.operation-feedback')].some(node=>(node.textContent||'').includes('Η οικονομική κίνηση έχει αποθηκευτεί'))}",'successful local-only retry clears partial-success warning');
  await waitFor(`async function(){return await new Promise((resolve,reject)=>{const request=indexedDB.open('myfinhub-local-receipts-v1',1);request.onsuccess=()=>{const db=request.result;const tx=db.transaction('receipts','readonly');const count=tx.objectStore('receipts').count();count.onsuccess=()=>{resolve(count.result===0);db.close()};count.onerror=()=>reject(count.error)};request.onerror=()=>reject(request.error)})}`, 'receipt cleanup after local-only retry');
  assert((await receiptCount()) === 0, 'local-only retry removes draft without another finance submit');
  assert((await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}"))===writesAfterReload,'successful local-only cleanup retry does not post finance a second time: post-reload cleanup retry never posts finance');
  console.log('Receipt OCR QA: owner reviews existing-purchase association without another finance save');
  const seededDuplicate=await c.call(`async function(){return await new Promise((resolve,reject)=>{const open=indexedDB.open('myfinhub-local-receipts-v1',1);open.onsuccess=()=>{const db=open.result,tx=db.transaction('receipts','readwrite');const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLfnwAAAABJRU5ErkJggg=='),x=>x.charCodeAt(0));const image=new Blob([bytes],{type:'image/png'}),now=new Date().toISOString();tx.objectStore('receipts').put({id:'qa-reviewed-existing',capturedAt:now,updatedAt:now,status:'ready',image,mimeType:'image/png',bytes:image.size,width:1,height:1,proposal:{merchant:'QA CORRECTED MARKET',date:'2026-08-22',total:31.75,currency:'EUR'}});tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>{db.close();reject(tx.error)}};open.onerror=()=>reject(open.error)})}`);
  assert(seededDuplicate,'private synthetic already-posted receipt fixture saved to IndexedDB only');
  await openReceiptInbox();
  await waitFor("function(){return Boolean(document.querySelector('.receipt-existing-matches li button'))}",'posted purchase candidate appears for exact cents and date');
  const duplicateGuard=await c.call("function(){const actions=[...document.querySelectorAll('.receipt-review-actions button')],entry=actions.find(x=>(x.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση')),manual=actions.find(x=>(x.textContent||'').includes('Χειροκίνητη καταχώριση'));return Boolean(entry?.disabled&&manual?.disabled)}");
  assert(duplicateGuard,'potential duplicate cannot go directly to Quick Entry without owner review');
  const matchClicked=await c.call("function(){const button=document.querySelector('.receipt-existing-matches li button');if(!button||button.disabled)return false;button.click();return true}");
  assert(matchClicked,'explicit owner association action is enabled');
  await waitFor("function(){return Boolean([...document.querySelectorAll('.receipt-existing-matches button')].find(x=>(x.textContent||'').includes('Κατάργηση συσχέτισης')))}",'local purchase association visible');
  const linked=await c.call(`async function(){return await new Promise((resolve,reject)=>{const open=indexedDB.open('myfinhub-local-receipts-v1',1);open.onsuccess=()=>{const db=open.result,tx=db.transaction('receipts','readonly'),req=tx.objectStore('receipts').get('qa-reviewed-existing');req.onsuccess=()=>{db.close();resolve(req.result?.proposal?.matchedPurchase??null)};req.onerror=()=>reject(req.error)};open.onerror=()=>reject(open.error)})}`);
  assert(linked?.source==='event'&&typeof linked.sourceId==='string'&&linked.sourceId.length>0,`confirmed purchase link must persist source-scoped only: ${JSON.stringify(linked)}`);
  const linkedEntryBlocked=await c.call("function(){return [...document.querySelectorAll('.receipt-review-actions button')].some(b=>(b.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση')&&b.disabled)}");
  assert(linkedEntryBlocked,'already-associated receipt cannot post an accidental duplicate');
  await c.call("function(){document.querySelector('.receipt-existing-matches[role=status]')?.scrollIntoView({block:'center',behavior:'instant'});return true}");
  await sleep(220);
  await screenshot('receipt-existing-purchase-associated');
  const unlink=await c.call("function(){const b=[...document.querySelectorAll('.receipt-existing-matches button')].find(x=>(x.textContent||'').includes('Κατάργηση συσχέτισης'));if(!b||b.disabled)return false;b.click();return true}");
  assert(unlink,'owner may remove local-only linkage without changing ledger history');
  await waitFor("function(){return ![...document.querySelectorAll('.receipt-existing-matches button')].some(b=>(b.textContent||'').includes('Κατάργηση συσχέτισης'))}",'local purchase association removed');
  assert((await receiptCount())===1,'unlink preserves local receipt for owner review');
  await c.call("function(){document.querySelector('.receipt-existing-matches li')?.scrollIntoView({block:'center',behavior:'instant'});return true}");
  await sleep(220);
  await screenshot('receipt-existing-purchase-unlinked');
  const deleteSynthetic=await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(x=>(x.textContent||'').trim()==='Διαγραφή');if(!b||b.disabled)return false;b.click();return true}");
  assert(deleteSynthetic,'owner can explicitly remove the synthetic reviewed receipt');
  await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'synthetic receipt removal confirmation');
  await c.call("function(){const b=[...document.querySelectorAll('[role=alertdialog] button')].find(x=>(x.textContent||'').trim()==='Διαγραφή');b?.click();return Boolean(b)}");
  await waitFor("function(){return !document.querySelector('[role=alertdialog]')}",'reviewed receipt deletion completes');
  assert((await receiptCount())===0,'local receipt deleted only after explicit confirmation');

  console.log('Receipt OCR QA: stale receipt prefill from another tab must deny new finance write');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'clean QA remount before stale handoff');
  const seededStale=await c.call(`async function(){return await new Promise((resolve,reject)=>{
    const open=indexedDB.open('myfinhub-local-receipts-v1',1);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('receipts','readwrite'),now=new Date().toISOString();
      const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLfnwAAAABJRU5ErkJggg=='),x=>x.charCodeAt(0));
      const image=new Blob([bytes],{type:'image/png'});
      tx.objectStore('receipts').put({
        id:'qa-stale-handoff',capturedAt:now,updatedAt:now,status:'ready',
        image,mimeType:'image/png',bytes:image.size,width:1,height:1,
        proposal:{merchant:'QA STALE CROSS TAB',date:'2026-08-22',total:13.49,currency:'EUR'},
      });
      tx.oncomplete=()=>{db.close();resolve(true)};
      tx.onerror=()=>{db.close();reject(tx.error)};
    };
    open.onerror=()=>reject(open.error);
  })}`);
  assert(seededStale,'synthetic stale receipt fixture persisted in local-only IndexedDB');
  await openReceiptInbox();
  await waitFor("function(){return Boolean([...document.querySelectorAll('.receipt-review-actions button')].find(b=>(b.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση')&&!b.disabled))}",'stale receipt can initially hand off before another tab posts it');
  const staleHandoff=await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(b=>(b.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση')&&!b.disabled);b?.click();return Boolean(b)}");
  assert(staleHandoff,'actual Quick Entry accepts initial unposted receipt prefill');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))&&!document.querySelector('.receipt-inbox')}",'stale receipt handoff into actual Quick Entry');
  const writesBeforeStale=await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}");
  // The first tab's prefill stays mounted while a second tab posts the same
  // IndexedDB row. QA simulates only the durable cross-tab store update.
  const markedElsewhere=await c.call(`async function(){return await new Promise((resolve,reject)=>{
    const open=indexedDB.open('myfinhub-local-receipts-v1',1);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('receipts','readwrite'),store=tx.objectStore('receipts'),get=store.get('qa-stale-handoff');
      let updated=false;
      get.onsuccess=()=>{
        if(!get.result){db.close();reject(new Error('Stale QA row vanished'));return;}
        store.put({...get.result,status:'posted',updatedAt:new Date().toISOString()});updated=true;
      };
      get.onerror=()=>reject(get.error);
      tx.oncomplete=()=>{db.close();resolve(updated)};
      tx.onerror=()=>{db.close();reject(tx.error)};
    };
    open.onerror=()=>reject(open.error);
  })}`);
  assert(markedElsewhere,'another-tab synthetic receipt posted status committed before stale Quick Entry submit');
  const staleSubmit=await c.call("function(){const b=[...document.querySelectorAll('.quick-modal:not(.contextual-quick-modal) footer button')].find(b=>(b.textContent||'').includes('Καταχώριση'));if(!b||b.disabled)return false;b.click();return true}");
  assert(staleSubmit,'real Quick Entry submit reaches receipt preflight');
  await waitFor("function(){return (document.querySelector('#quick-add-error')?.textContent||'').includes('Μην καταχωρίσεις ξανά')}",'stale posted receipt rejected before finance write');
  assert((await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}"))===writesBeforeStale,
    'stale receipt handoff was blocked before any finance write, not after duplicate posting');
  assert((await receiptCount())===1,'stale posted receipt remains local evidence after rejected handoff');
  // Error alerts enter with rh-error-in (220ms). Capture an actually readable
  // full-opacity alert, not its pale first animation frame. Keep the same
  // strict error and zero-finance-write assertions above.
  await waitFor("function(){const alert=document.querySelector('#quick-add-error');if(!alert)return false;const opacity=Number(getComputedStyle(alert).opacity);const pending=alert.getAnimations().some(animation=>animation.playState==='running'&&Number.isFinite(animation.effect?.getComputedTiming()?.endTime));return opacity>=.995&&!pending}",'stale receipt error fully opaque before screenshot');
  const settledError=await c.call("function(){const node=document.querySelector('#quick-add-error'),modal=document.querySelector('.quick-modal:not(.contextual-quick-modal)');if(!node||!modal)return null;const r=node.getBoundingClientRect(),root=modal.getBoundingClientRect();return {text:node.textContent?.trim()||'',visible:r.width>0&&r.height>0&&r.top>=root.top&&r.bottom<=root.bottom,opacity:Number(getComputedStyle(node).opacity)}}");
  assert(settledError?.visible&&settledError.opacity>=.995&&settledError.text.includes('Μην καταχωρίσεις ξανά'),'stale receipt alert must remain readable and contained after entrance');
  await screenshot('receipt-stale-prefill-cross-tab-preflight-denied');
  const staleCleanup=await c.call(`async function(){return await new Promise((resolve,reject)=>{
    const open=indexedDB.open('myfinhub-local-receipts-v1',1);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('receipts','readwrite');
      tx.objectStore('receipts').delete('qa-stale-handoff');
      tx.oncomplete=()=>{db.close();resolve(true)};
      tx.onerror=()=>{db.close();reject(tx.error)};
    };
    open.onerror=()=>reject(open.error);
  })}`);
  assert(staleCleanup,'synthetic second-tab receipt is removed by local-only QA cleanup');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'stale handoff QA remount');
  assert((await receiptCount())===0,'stale QA fixture leaves no private receipt behind');

  console.log('Receipt OCR QA: deleted cross-tab receipt prefill must deny finance before dispatch');
  const seededDeleted=await c.call(`async function(){return await new Promise((resolve,reject)=>{
    const open=indexedDB.open('myfinhub-local-receipts-v1',1);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('receipts','readwrite'),now=new Date().toISOString();
      const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLfnwAAAABJRU5ErkJggg=='),x=>x.charCodeAt(0));
      const image=new Blob([bytes],{type:'image/png'});
      tx.objectStore('receipts').put({
        id:'qa-deleted-handoff',capturedAt:now,updatedAt:now,status:'ready',
        image,mimeType:'image/png',bytes:image.size,width:1,height:1,
        proposal:{merchant:'QA DELETED CROSS TAB',date:'2026-08-22',total:19.61,currency:'EUR'},
      });
      tx.oncomplete=()=>{db.close();resolve(true)};
      tx.onerror=()=>{db.close();reject(tx.error)};
    };
    open.onerror=()=>reject(open.error);
  })}`);
  assert(seededDeleted,'synthetic future-deleted receipt fixture persisted in local IndexedDB');
  await openReceiptInbox();
  await waitFor("function(){return Boolean([...document.querySelectorAll('.receipt-review-actions button')].find(b=>(b.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση')&&!b.disabled))}",'deleted receipt initially allows valid handoff');
  const deletedHandoff=await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(b=>(b.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση')&&!b.disabled);b?.click();return Boolean(b)}");
  assert(deletedHandoff,'actual Quick Entry receives the not-yet-deleted receipt');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))&&!document.querySelector('.receipt-inbox')}",'deleted receipt Quick Entry mounted');
  const writesBeforeDeleted=await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}");
  // Simulate a separate tab committing IndexedDB DELETE while the first tab's
  // prefilled Quick Entry stays mounted. This must fail before finance dispatch.
  const deletedElsewhere=await c.call(`async function(){return await new Promise((resolve,reject)=>{
    const open=indexedDB.open('myfinhub-local-receipts-v1',1);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('receipts','readwrite'),store=tx.objectStore('receipts');
      store.delete('qa-deleted-handoff');
      tx.oncomplete=()=>{db.close();resolve(true)};
      tx.onerror=()=>{db.close();reject(tx.error)};
    };
    open.onerror=()=>reject(open.error);
  })}`);
  assert(deletedElsewhere,'another-tab synthetic receipt deletion committed before stale Quick Entry submit');
  const deletedSubmit=await c.call("function(){const b=[...document.querySelectorAll('.quick-modal:not(.contextual-quick-modal) footer button')].find(b=>(b.textContent||'').includes('Καταχώριση'));if(!b||b.disabled)return false;b.click();return true}");
  assert(deletedSubmit,'Quick Entry submitted deleted receipt to read-only prefinance guard');
  await waitFor("function(){return (document.querySelector('#quick-add-error')?.textContent||'').includes('Η απόδειξη δεν υπάρχει πλέον')}",'deleted receipt rejected before finance dispatch');
  assert((await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}"))===writesBeforeDeleted,
    'another-tab deleted receipt cannot trigger any finance write');
  assert((await receiptCount())===0,'missing receipt remains absent after rejected Quick Entry submit');
  await waitFor("function(){const alert=document.querySelector('#quick-add-error');if(!alert)return false;const opacity=Number(getComputedStyle(alert).opacity);const pending=alert.getAnimations().some(animation=>animation.playState==='running'&&Number.isFinite(animation.effect?.getComputedTiming()?.endTime));return opacity>=.995&&!pending}",'deleted receipt error fully opaque before screenshot');
  const deletedError=await c.call("function(){const alert=document.querySelector('#quick-add-error'),modal=document.querySelector('.quick-modal:not(.contextual-quick-modal)');if(!alert||!modal)return null;const rect=alert.getBoundingClientRect(),root=modal.getBoundingClientRect();return {text:alert.textContent?.trim()||'',visible:rect.width>0&&rect.height>0&&rect.top>=root.top&&rect.bottom<=root.bottom,opacity:Number(getComputedStyle(alert).opacity)}}");
  assert(deletedError?.visible&&deletedError.opacity>=.995&&deletedError.text.includes('Η απόδειξη δεν υπάρχει πλέον'),'deleted receipt warning is fully readable and contained');
  await screenshot('receipt-deleted-prefill-cross-tab-preflight-denied');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'deleted receipt QA remount');
  assert((await receiptCount())===0,'deleted cross-tab receipt stays absent after reload');
  assert((await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}"))===0,
    'fresh QA remount has no synthetic finance write after deleted draft');

  console.log('Receipt OCR QA: unresolved posting claim survives reload and cannot re-post');
  assert(await c.call("async function(){\n  return await new Promise((resolve,reject)=>{\n    const open=indexedDB.open('myfinhub-local-receipts-v1',1);\n    open.onsuccess=()=>{\n      const db=open.result,tx=db.transaction('receipts','readwrite');\n      const now=new Date().toISOString();\n      const raw=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLfnwAAAABJRU5ErkJggg=='),char=>char.charCodeAt(0));\n      const image=new Blob([raw],{type:'image/png'});\n      tx.objectStore('receipts').put({id:'qa-posting-handoff',capturedAt:now,updatedAt:now,status:'posting',postingPreviousStatus:'ready',image,mimeType:'image/png',bytes:image.size,width:1,height:1,proposal:{merchant:'QA POSTING UNCERTAIN',date:'2026-08-22',total:12.34,currency:'EUR'}});\n      tx.oncomplete=()=>{db.close();resolve(true)};\n      tx.onerror=()=>{db.close();reject(tx.error)};\n    };\n    open.onerror=()=>reject(open.error);\n  });\n}"),'synthetic local receipt posting claim persisted');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'posting claim after reload');
  assert((await receiptCount())===1,'posting local receipt survived reload');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await openReceiptInbox();
  await waitFor("function(){return (document.querySelector('.receipt-draft-open')?.textContent||'').includes('Αβέβαιη καταχώριση')}",'posting claim displayed without false posted success');
  await waitFor("function(){const n=document.querySelector('.receipt-review-pane .receipt-proposal[role=alert]');return Boolean(n&&(n.textContent||'').includes('δεν έχει επιβεβαιωθεί'))}",'posting claim visible review warning');
  await c.call("function(){document.querySelector('.receipt-review-pane .receipt-proposal[role=alert]')?.scrollIntoView({block:'center',behavior:'instant'})}");
  await sleep(320);
  const desktopPosting=await c.call("function(){\n  const alert=document.querySelector('.receipt-review-pane .receipt-proposal[role=alert]');\n  const actions=[...document.querySelectorAll('.receipt-review-actions button')];\n  if(!(alert instanceof HTMLElement))return null;\n  const box=alert.getBoundingClientRect();\n  return {text:alert.textContent||'',opaque:Number(getComputedStyle(alert).opacity)>=.995,\n    contained:box.left>=-1&&box.right<=innerWidth+1&&box.top>=-1&&box.bottom<=innerHeight+1,\n    deleteOnly:actions.length===1&&(actions[0].textContent||'').includes('Διαγραφή')};\n}");
  assert(desktopPosting?.contained&&desktopPosting.opaque&&desktopPosting.deleteOnly&&desktopPosting.text.includes('επιβεβαιωθεί. Έλεγξε τις οικονομικές κινήσεις'),'desktop posting warning bounded and only local delete enabled');
  await screenshot('receipt-posting-unverified-desktop');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await c.call("function(){document.querySelector('.receipt-review-pane .receipt-proposal[role=alert]')?.scrollIntoView({block:'center',behavior:'instant'})}");
  await sleep(320);
  const mobilePosting=await c.call("function(){\n  const alert=document.querySelector('.receipt-review-pane .receipt-proposal[role=alert]');\n  const actions=[...document.querySelectorAll('.receipt-review-actions button')];\n  if(!(alert instanceof HTMLElement))return null;\n  const box=alert.getBoundingClientRect();\n  return {text:alert.textContent||'',opaque:Number(getComputedStyle(alert).opacity)>=.995,\n    contained:box.left>=-1&&box.right<=innerWidth+1&&box.top>=-1&&box.bottom<=innerHeight+1,\n    deleteOnly:actions.length===1&&(actions[0].textContent||'').includes('Διαγραφή')};\n}");
  assert(mobilePosting?.contained&&mobilePosting.opaque&&mobilePosting.deleteOnly&&mobilePosting.text.includes('επιβεβαιωθεί. Έλεγξε τις οικονομικές κινήσεις'),'mobile posting warning accessible without clipping or re-post controls');
  await screenshot('receipt-posting-unverified-mobile');
  assert((await c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}"))===0,'posting claim reload did not dispatch finance');
  assert(await c.call("async function(){\n  return await new Promise((resolve,reject)=>{\n    const open=indexedDB.open('myfinhub-local-receipts-v1',1);\n    open.onsuccess=()=>{\n      const db=open.result,tx=db.transaction('receipts','readwrite');\n      tx.objectStore('receipts').delete('qa-posting-handoff');\n      tx.oncomplete=()=>{db.close();resolve(true)};\n      tx.onerror=()=>{db.close();reject(tx.error)};\n    };\n    open.onerror=()=>reject(open.error);\n  });\n}"),'QA-only posting fixture locally removed');
  await c.send('Page.reload',{ignoreCache:true});
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'posting QA fixture cleanup reload');
  assert((await receiptCount())===0,'posting fixture cleaned without a finance mutation');
  console.log('Receipt OCR QA: mobile launcher stays inside Quick Entry footer and inbox remains usable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const mobileQuickOpened=await c.call("function(){const button=document.querySelector('[data-global-quick-entry=\"mobile\"]');button?.click();return Boolean(button)}");
  assert(mobileQuickOpened,'mobile Quick Entry launch exists');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))}",'mobile generic Quick Entry');
  const launcherGeometry=await c.call("function(){const footer=document.querySelector('.quick-modal:not(.contextual-quick-modal)>footer'),receipt=footer?.querySelector('.receipt-quick-launch'),actions=[...footer?.querySelectorAll('button')||[]].filter(node=>node!==receipt);if(!footer||!receipt||actions.length<2)return null;const rr=receipt.getBoundingClientRect(),fr=footer.getBoundingClientRect(),ars=actions.map(node=>node.getBoundingClientRect()),style=getComputedStyle(receipt);const overlap=ars.some(r=>Math.max(0,Math.min(rr.right,r.right)-Math.max(rr.left,r.left))*Math.max(0,Math.min(rr.bottom,r.bottom)-Math.max(rr.top,r.top))>0);return {position:style.position,receipt:{left:rr.left,right:rr.right,top:rr.top,bottom:rr.bottom,width:rr.width,height:rr.height},footer:{left:fr.left,right:fr.right,top:fr.top,bottom:fr.bottom},overlap}}");
  assert(launcherGeometry&&launcherGeometry.position==='static',`mobile receipt launcher must be a footer item: ${JSON.stringify(launcherGeometry)}`);
  assert(!launcherGeometry.overlap,`mobile receipt launcher overlaps primary footer actions: ${JSON.stringify(launcherGeometry)}`);
  assert(launcherGeometry.receipt.left>=launcherGeometry.footer.left-1&&launcherGeometry.receipt.right<=launcherGeometry.footer.right+1,'mobile receipt launcher stays within footer bounds');
  assert(launcherGeometry.receipt.height>=40,'mobile receipt launcher is touch-safe');
  await sleep(350);
  await screenshot('receipt-local-mobile-quick-entry');
  console.log('Receipt OCR QA: dirty Quick Entry receipt-switch confirmation preserves edited draft on cancel');
  const dirtyReceiptNote='QA μη αποθηκευμένη περιγραφή';
  const typedBeforeSwitch=await c.call("function(value){const input=document.querySelector('.quick-modal:not(.contextual-quick-modal) input[placeholder=\"Σύντομη περιγραφή μόνο αν χρειάζεται\"]');if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!setter)return false;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));return input.value===value}",[dirtyReceiptNote]);
  assert(typedBeforeSwitch,'synthetic owner note can be edited before receipt switch');
  const attemptedSwitch=await c.call("function(){const button=document.querySelector('.receipt-quick-launch');button?.click();return Boolean(button)}");
  assert(attemptedSwitch,'receipt launcher remains available with edited Quick Entry draft');
  await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'dirty Quick Entry receipt-switch confirmation');
  assert(await c.call("function(value){return !document.querySelector('.receipt-inbox')&&document.querySelector('.quick-modal:not(.contextual-quick-modal) input[placeholder=\"Σύντομη περιγραφή μόνο αν χρειάζεται\"]')?.value===value}",[dirtyReceiptNote]),'dirty Quick Entry remains mounted and retains unsaved note before owner decision');
  // Portal mount precedes the 180ms dialog entrance; screenshot must depict
  // the fully settled foreground, never a translucent intermediate animation.
  await waitFor("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const overlay=dialog?.closest('.modal-backdrop');return Boolean(dialog&&overlay&&Number(getComputedStyle(dialog).opacity)>=.995&&Number(getComputedStyle(overlay).opacity)>=.995)}",'receipt switch confirmation has settled at full opacity');
  await sleep(80);
  await screenshot('receipt-local-mobile-switch-unsaved-confirm');
  const canceledReceiptSwitch=await c.call("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const cancel=[...dialog?.querySelectorAll('button')||[]].find(button=>(button.textContent||'').trim()==='Ακύρωση');cancel?.click();return Boolean(cancel)}");
  assert(canceledReceiptSwitch,'dirty receipt-switch confirmation cancellation exists');
  await waitFor("function(){return !document.querySelector('.app-confirm-dialog[role=alertdialog]')}",'receipt switch cancellation');
  assert(await c.call("function(value){return !document.querySelector('.receipt-inbox')&&document.querySelector('.quick-modal:not(.contextual-quick-modal) input[placeholder=\"Σύντομη περιγραφή μόνο αν χρειάζεται\"]')?.value===value}",[dirtyReceiptNote]),'cancelled receipt-switch preserves user edits and prevents inbox navigation');
  const mobileReceiptOpened=await c.call("function(){const button=document.querySelector('.receipt-quick-launch');button?.click();return Boolean(button)}");
  assert(mobileReceiptOpened,'mobile receipt launcher still available after cancellation');
  await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'confirmed receipt editor navigation');
  const confirmedReceiptSwitch=await c.call("function(){const dialog=document.querySelector('.app-confirm-dialog[role=alertdialog]');const confirm=[...dialog?.querySelectorAll('button')||[]].find(button=>(button.textContent||'').trim()==='Απόρριψη αλλαγών');confirm?.click();return Boolean(confirm)}");
  assert(confirmedReceiptSwitch,'owner explicitly confirms dropping edited Quick Entry draft before opening receipt');
  await waitFor("function(){return Boolean(document.querySelector('.receipt-inbox'))}",'receipt inbox after explicit discard');
  assert((await receiptCount())===0,'receipt-switch confirmation must not post finance or create a local receipt');
  await waitFor("function(){return Boolean(document.querySelector('.receipt-inbox'))}",'mobile receipt inbox');
  const overflow = await c.call("function(){return Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}");
  assert(overflow <= 1, `mobile receipt inbox horizontal overflow ${overflow}px`);
  await screenshot('receipt-local-mobile-empty');


  console.log('C2 QA: owner-managed merchant identity and explicit Quick Entry adoption');
  await c.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  const settingsUrl=new URL(baseUrl);settingsUrl.searchParams.set('page','settings');
  await c.send('Page.navigate',{url:settingsUrl.href});
  await waitFor("function(){return Boolean(document.querySelector('.settings-tablist button'))}",'owner Settings tabs');
  const openedRules=await c.call("function(){const b=[...document.querySelectorAll('.settings-tablist button')].find(x=>(x.textContent||'').trim()==='Κανόνες');b?.click();return Boolean(b)}");
  assert(openedRules,'Settings Rules tab accepts explicit identity management');
  await waitFor("function(){return Boolean(document.querySelector('.counterparty-directory input[aria-label=\"Όνομα αντισυμβαλλομένου\"]'))}",'counterparty directory shared text editor');
  const editName=async text=>c.call("function(value){const input=document.querySelector('.counterparty-directory input[aria-label=\"Όνομα αντισυμβαλλομένου\"]');if(!input)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true}",[text]);
  assert(await editName('QA MERCHANT STORE'),'owner can enter a private merchant name');
  const createIdentity=await c.call("function(){const b=[...document.querySelectorAll('.counterparty-directory-actions button')].find(x=>(x.textContent||'').trim()==='Προσθήκη ταυτότητας');if(!b||b.disabled)return false;b.click();return true}");
  assert(createIdentity,'Settings uses revisioned identity create action');
  await waitFor("function(){return [...document.querySelectorAll('.counterparty-directory-list li')].some(x=>(x.textContent||'').includes('QA MERCHANT STORE'))}",'durably acknowledged local QA identity');
  const rename=await c.call("function(){const row=[...document.querySelectorAll('.counterparty-directory-list li')].find(x=>(x.textContent||'').includes('QA MERCHANT STORE'));const b=row?.querySelector('button');b?.click();return Boolean(b)}");
  assert(rename,'owner can edit a stable identity in place');
  assert(await editName('QA RENAMED MERCHANT'),'owner can supply a new display name without rewriting event notes');
  const renamed=await c.call("function(){const b=[...document.querySelectorAll('.counterparty-directory-actions button')].find(x=>(x.textContent||'').trim()==='Αποθήκευση ονόματος');if(!b||b.disabled)return false;b.click();return true}");
  assert(renamed,'existing identity rename action is explicit');
  await waitFor("function(){return [...document.querySelectorAll('.counterparty-directory-list li')].some(x=>(x.textContent||'').includes('QA RENAMED MERCHANT'))}",'owner-renamed identity visible');
  await c.call("function(){document.querySelector('.counterparty-directory')?.scrollIntoView({block:'start',behavior:'instant'});return true}");
  await sleep(250);
  await screenshot('counterparty-owner-directory-desktop');
  await c.send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await c.call("function(){document.querySelector('.counterparty-directory')?.scrollIntoView({block:'start',behavior:'instant'});return true}");
  await sleep(240);
  const c2Geometry=await c.call("function(){const element=document.querySelector('.counterparty-directory');const r=element?.getBoundingClientRect();return {left:r?.left,right:r?.right,width:r?.width,overflow:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)-innerWidth}}");
  assert(c2Geometry.left>=-1&&c2Geometry.right<=376&&c2Geometry.overflow<=1,'375px counterparty directory contained: '+JSON.stringify(c2Geometry));
  await screenshot('counterparty-owner-directory-mobile');
  const theme=await c.call("async function(){localStorage.setItem('myfinhub.theme','dark');const theme=await import('/src/lib/theme.ts');theme.applyThemePreference('dark');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.documentElement.dataset.theme}");
  assert(theme==='dark','owner directory supports real Dark theme');
  await screenshot('counterparty-owner-directory-dark-mobile');
  await c.call("async function(){localStorage.setItem('myfinhub.theme','light');const theme=await import('/src/lib/theme.ts');theme.applyThemePreference('light');return true}");
  await c.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  const addAuditIdentity=async name=>{
    assert(await editName(name),'enter synthetic identity '+name);
    assert(await c.call("function(){const b=[...document.querySelectorAll('.counterparty-directory-actions button')].find(x=>(x.textContent||'').trim()==='Προσθήκη ταυτότητας');if(!b||b.disabled)return false;b.click();return true}"),'create synthetic identity');
    await waitFor("function(name){return [...document.querySelectorAll('.counterparty-directory-list li strong')].some(x=>x.textContent===name)}",'identity appears after receipt',[name]);
  };
  await addAuditIdentity('QA MERGE SOURCE');
  assert(await c.call("function(){const d=document.querySelector('.counterparty-directory details');if(!d)return false;d.open=true;return true}"),'merge control reachable');
  const selectAuditIdentity=async(label,name)=>{
    assert(await c.call("function(label){const input=document.querySelector('input[aria-label='+JSON.stringify(label)+']');if(!input||input.disabled)return false;input.click();return true}",[label]),'open merge picker '+label);
    await waitFor("function(name){return [...document.querySelectorAll('.owned-select-popover [role=option]')].some(x=>x.textContent.trim()===name||x.textContent.trim().startsWith(name+' ('))}",'exact merge identity option',[name]);
    assert(await c.call("function(name){const option=[...document.querySelectorAll('.owned-select-popover [role=option]')].find(x=>x.textContent.trim()===name||x.textContent.trim().startsWith(name+' ('));option?.click();return Boolean(option)}",[name]),'select reviewed identity');
  };
  await selectAuditIdentity('Ταυτότητα προς κατάργηση','QA MERGE SOURCE');
  await selectAuditIdentity('Ταυτότητα προορισμού','QA RENAMED MERCHANT');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.counterparty-directory details button')].find(x=>x.textContent.trim()==='Συγχώνευση');if(!b||b.disabled)return false;b.click();return true}"),'review merge');
  await waitFor("function(){const d=document.querySelector('.app-confirm-dialog[role=alertdialog]');return d?.textContent.includes('QA MERGE SOURCE')&&d.textContent.includes('QA RENAMED MERCHANT')&&[...document.querySelectorAll('.counterparty-directory-list li strong')].filter(x=>['QA MERGE SOURCE','QA RENAMED MERCHANT'].includes(x.textContent)).length===2}",'merge confirmation names both identities before mutation');
  await screenshot('counterparty-merge-confirmation-desktop');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.app-confirm-dialog button')].find(x=>x.textContent.trim()==='Συγχώνευση');if(!b||b.disabled)return false;b.click();return true}"),'confirm merge');
  await waitFor("function(){const names=[...document.querySelectorAll('.counterparty-directory-list li strong')].map(x=>x.textContent);return !document.querySelector('.app-confirm-dialog')&&!names.includes('QA MERGE SOURCE')&&names.includes('QA RENAMED MERCHANT')}",'merged source removed and target retained');
  assert(await c.call("function(){const b=document.querySelector('button[aria-label=\"Επεξεργασία QA RENAMED MERCHANT\"]');b?.click();return Boolean(b)}"),'review merged target aliases');
  await waitFor("function(){return [...document.querySelectorAll('.counterparty-directory textarea')].some(x=>x.value.includes('QA MERGE SOURCE'))}",'merged source retained as alias');
  await screenshot('counterparty-merge-alias-preserved');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.counterparty-directory-actions button')].find(x=>x.textContent.trim()==='Ακύρωση επεξεργασίας');b?.click();return Boolean(b)}"),'close alias review without mutation');
  await addAuditIdentity('QA DELETE ONLY');
  assert(await c.call("function(){const b=document.querySelector('button[aria-label=\"Διαγραφή QA DELETE ONLY\"]');b?.click();return Boolean(b)}"),'unused identity delete review');
  await waitFor("function(){return document.querySelector('.app-confirm-dialog[role=alertdialog]')?.textContent.includes('QA DELETE ONLY')&&[...document.querySelectorAll('.counterparty-directory-list li strong')].some(x=>x.textContent==='QA DELETE ONLY')}",'unused identity remains until confirmation');
  await screenshot('counterparty-unused-delete-confirmation');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.app-confirm-dialog button')].find(x=>x.textContent.trim()==='Διαγραφή');if(!b||b.disabled)return false;b.click();return true}"),'confirm unused identity delete');
  await waitFor("function(){const names=[...document.querySelectorAll('.counterparty-directory-list li strong')].map(x=>x.textContent);return !document.querySelector('.app-confirm-dialog')&&!names.includes('QA DELETE ONLY')&&names.includes('QA RENAMED MERCHANT')}",'delete only reviewed unused identity');
  const quickOpened=await c.call("function(){const visible=x=>Boolean(x&&x.getClientRects().length);const b=[...document.querySelectorAll('[data-global-quick-entry]')].find(visible);b?.click();return Boolean(b)}");
  assert(quickOpened,'Quick Entry opens without implicit merchant selection');
  await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal) input[aria-label=\"Ρητή επιλογή αντισυμβαλλομένου\"]'))}",'lazy owner merchant selector on generic expense');
  const initialIdentity=await c.call("function(){return document.querySelector('input[aria-label=\"Ρητή επιλογή αντισυμβαλλομένου\"]')?.value}");
  assert(initialIdentity==='Χωρίς συσχέτιση','new expense does not auto-associate a merchant');
  const noteTyped=await c.call("function(){const input=document.querySelector('.quick-modal input[placeholder=\"Σύντομη περιγραφή μόνο αν χρειάζεται\"]');if(!input)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'QA RENAMED MERCHANT');input.dispatchEvent(new Event('input',{bubbles:true}));return true}");
  assert(noteTyped,'merchant-name note remains an ordinary owner-editable description');
  await waitFor("function(){return (document.querySelector('.quick-modal')?.textContent||'').includes('Δεν επιλέγεται αυτόματα')}",'exact owner name only yields non-binding advisory');
  assert((await c.call("function(){return document.querySelector('input[aria-label=\"Ρητή επιλογή αντισυμβαλλομένου\"]')?.value}"))==='Χωρίς συσχέτιση','advisory never changes identity selection');
  const pickerOpened=await c.call("function(){const input=document.querySelector('input[aria-label=\"Ρητή επιλογή αντισυμβαλλομένου\"]');input?.click();return Boolean(input)}");
  assert(pickerOpened,'owner can open shared identity selection listbox');
  await waitFor("function(){return [...document.querySelectorAll('.owned-select-popover [role=option]')].some(x=>(x.textContent||'').trim()==='QA RENAMED MERCHANT')}",'renamed stable merchant selectable');
  const chosen=await c.call("function(){const option=[...document.querySelectorAll('.owned-select-popover [role=option]')].find(x=>(x.textContent||'').trim()==='QA RENAMED MERCHANT');if(!option)return false;option.click();return true}");
  assert(chosen,'owner explicitly selects a pre-existing stable merchant ID');
  await waitFor("function(){return document.querySelector('input[aria-label=\"Ρητή επιλογή αντισυμβαλλομένου\"]')?.value==='QA RENAMED MERCHANT'}",'selected merchant label shown without finance auto-post');
  await screenshot('counterparty-owner-quick-entry-selected');
  assert((await receiptCount())===0,'owner identity selection did not create or delete receipt data');
  console.log('C2 QA: owner directory, renamed identity, mobile/dark geometry and opt-in Quick Entry passed.');

  console.log('Receipt QR QA: actual local decoder, conflict review and fallback');
  const qrFixtures=JSON.parse(readFileSync(new URL('../tests/fixtures/receipt-qr-images.json',import.meta.url),'utf8'));
  const qrWrites=()=>c.call("function(){return Number(document.documentElement.dataset.qaFinanceWrites||0)}");
  const qrCapture=async(name,withText=false)=>{
    const before=await receiptCount();
    const uploaded=await c.call(`async function(encoded,withText){const bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));let blob=new Blob([bytes],{type:'image/png'});if(withText){const bitmap=await createImageBitmap(blob);const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=1200;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1200,1200);ctx.fillStyle='black';ctx.textBaseline='top';ctx.font='700 76px Arial';ctx.fillText('MY MARKET',90,90);ctx.font='600 62px Arial';ctx.fillText('DATE 21/08/2026',90,235);ctx.fillText('TOTAL 24.50 EUR',90,360);ctx.imageSmoothingEnabled=false;ctx.drawImage(bitmap,90,510,bitmap.width*2,bitmap.height*2);bitmap.close();blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))}const input=document.querySelectorAll('.receipt-file-input')[1];if(!input||!blob)return false;const transfer=new DataTransfer();transfer.items.add(new File([blob],'synthetic-qr.png',{type:'image/png'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}`,[qrFixtures[name],withText]);
    assert(uploaded,'actual synthetic PNG captured via file input '+name);
    await waitFor("function(){return (document.querySelector('.receipt-success')?.textContent||'').includes('Αποθηκεύτηκε για αργότερα')}",'local QR image persistence '+name);
    assert(await receiptCount()===before+1,'QR capture persists only local image '+name);
    assert(await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(n=>(n.textContent||'').includes('Σάρωση τώρα'));b?.click();return Boolean(b&&!b.disabled)}"),'start actual QR-first scan '+name);
  };
  const qrStatus=kind=>waitFor("function(kind){return document.querySelector('[data-receipt-qr-kind]')?.getAttribute('data-receipt-qr-kind')===kind&&!document.querySelector('.receipt-scan-progress')}",'actual decoded '+kind,[kind],650);
  const qrProposal=()=>c.call(`async function(){return await new Promise((resolve,reject)=>{const open=indexedDB.open('myfinhub-local-receipts-v1',1);open.onsuccess=()=>{const db=open.result,tx=db.transaction('receipts','readonly'),all=tx.objectStore('receipts').getAll();all.onsuccess=()=>{const rows=all.result.sort((a,b)=>b.capturedAt.localeCompare(a.capturedAt));db.close();resolve(rows[0]?.proposal||null)};all.onerror=()=>{db.close();reject(all.error)}};open.onerror=()=>reject(open.error)})}`);
  const deleteCurrentQr=async(remaining=0)=>{assert(await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(n=>(n.textContent||'').trim()==='Διαγραφή');b?.click();return Boolean(b)}"),'delete local synthetic QR');await waitFor("function(){return Boolean(document.querySelector('[role=alertdialog]'))}",'QR deletion confirm');assert(await c.call("function(){const b=[...document.querySelectorAll('[role=alertdialog] button')].find(n=>(n.textContent||'').trim()==='Διαγραφή');b?.click();return Boolean(b)}"),'confirm local QR deletion');await waitFor("function(count){return !document.querySelector('[role=alertdialog]')&&document.querySelectorAll('.receipt-draft-row').length===count}",'local QR removed',[remaining]);assert(await receiptCount()===remaining,'only the chosen QR draft was removed')};
  await c.send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await c.send('Page.navigate',{url:baseUrl});
  await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",'QR QA workspace');
  await openReceiptInbox();
  const qrBefore=await qrWrites();
  externalRequests.length=0;monitorOcrNetwork=true;
  // Deterministic browser media-boundary fixtures: no physical camera or permission prompt needed.
  const openLiveCamera=async()=>{
    assert(await c.call("function(){const b=[...document.querySelectorAll('.receipt-inbox button')].find(n=>(n.textContent||'').trim()==='Ζωντανή σάρωση QR');if(!b||b.disabled)return false;b.click();return true}"),'open live receipt camera');
    await waitFor("function(){return Boolean(document.querySelector('.receipt-qr-camera'))}",'live camera section');
  };
  const closeLiveCamera=async()=>{
    assert(await c.call("function(){const b=document.querySelector('.receipt-qr-camera button');b?.click();return Boolean(b)}"),'close live camera');
    await waitFor("function(){return !document.querySelector('.receipt-qr-camera')&&(document.activeElement?.textContent||'').trim()==='Ζωντανή σάρωση QR'}",'camera closes and restores launch focus');
  };
  assert(await c.call("function(){const media=navigator.mediaDevices;if(!media)return false;const original=media.getUserMedia;window.__qaRestoreCamera=()=>{media.getUserMedia=original};media.getUserMedia=async options=>{if(options.audio!==false)throw Error('Unexpected microphone');throw new DOMException('Synthetic permission denial','NotAllowedError')};return true}"),'install deterministic permission-denied fixture');
  try{
    await openLiveCamera();
    await waitFor("function(){return (document.querySelector('.receipt-qr-camera [role=status]')?.textContent||'').includes('Δεν ήταν δυνατή η πρόσβαση')}",'permission denial has accessible fallback');
    await screenshot('receipt-qr-camera-denied');
    await closeLiveCamera();
    assert(await c.call("function(){return !document.querySelectorAll('.receipt-file-input')[1]?.disabled}"),'file fallback reenabled after camera denial');
    assert(await c.call("function(){window.__qaCameraResolvers=[];navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{window.__qaCameraResolvers.push(resolve)});return true}"),'install deferred camera permission fixture');
    await openLiveCamera();
    await waitFor("function(){return window.__qaCameraResolvers?.length>0}",'pending camera permission');
    await closeLiveCamera();
    assert(await c.call("function(){window.__qaLateCameraTracks=window.__qaCameraResolvers.map(resolve=>{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const stream=canvas.captureStream(1);resolve(stream);return stream.getVideoTracks()[0]});return window.__qaLateCameraTracks.length>0}"),'resolve permission after cancellation with real synthetic video track');
    await waitFor("function(){return window.__qaLateCameraTracks?.length>0&&window.__qaLateCameraTracks.every(track=>track.readyState==='ended')}",'late camera stream is stopped after cancellation');
    assert(await receiptCount()===0&&await qrWrites()===qrBefore,'camera denial and cancelled late stream persist nothing');
  }finally{
    await c.call("function(){window.__qaLateCameraTracks?.forEach(track=>track.stop());window.__qaRestoreCamera?.();delete window.__qaLateCameraTracks;delete window.__qaCameraResolvers;delete window.__qaRestoreCamera;return true}");
  }
  // A valid QR must survive absent OCR assets. Subsequent fallbacks must not
  // manufacture any date or amount from non-receipt or ambiguous codes.
  await c.send('Network.setBlockedURLs',{urls:['*://*/ocr/asset-manifest.json','*://provider.invalid/*','*://www1.aade.gr/*']});
  // Positive live scan uses a real synthetic video stream with the same
  // official-format QR fixture as the file path. All StrictMode streams
  // must end; no physical camera, permissions UI or network provider.
  assert(await c.call(`async function(encoded){const media=navigator.mediaDevices;if(!media)return false;const original=media.getUserMedia;const bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');if(!ctx){bitmap.close();return false}const tracks=[];const paint=()=>{ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0)};paint();const timer=setInterval(paint,100);window.__qaPositiveCamera={tracks,restore:()=>{clearInterval(timer);tracks.forEach(track=>track.stop());bitmap.close();media.getUserMedia=original}};media.getUserMedia=async options=>{if(options.audio!==false)throw Error('Unexpected microphone');const stream=canvas.captureStream(10);tracks.push(...stream.getVideoTracks());paint();return stream};return true}`,[qrFixtures.aade]),'install actual synthetic QR video stream');
  try{
    await openLiveCamera();
    await qrStatus('aade');
    const liveProposal=await qrProposal();
    assert(liveProposal?.total===18.35&&liveProposal?.date==='2026-08-22'&&liveProposal?.qr?.identifier==='TST00000001:00000042','actual live camera QR exact fields');
    await waitFor("function(){return !document.querySelector('.receipt-qr-camera')&&window.__qaPositiveCamera?.tracks.length>0&&window.__qaPositiveCamera.tracks.every(track=>track.readyState==='ended')}",'successful live scan stops every video track');
    assert(await receiptCount()===1&&await qrWrites()===qrBefore,'live QR scan only persists one local draft and never writes finance');
    assert(await c.call("function(){const button=[...document.querySelectorAll('.receipt-review-actions button')].find(n=>(n.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση'));return Boolean(button?.disabled)}"),'live QR still requires explicit review');
    await screenshot('receipt-qr-live-camera-reviewed-required');
    await deleteCurrentQr();
  }finally{
    await c.call("function(){window.__qaPositiveCamera?.restore();delete window.__qaPositiveCamera;return true}");
  }
  for(const [name,kind] of [['aade','aade'],['multi','multiple'],['provider','external-link'],['malformed','malformed'],['product','product']]){
    await qrCapture(name);await qrStatus(kind);
    const proposal=await qrProposal();assert(proposal?.qr?.kind===kind,'persisted normalized QR classification '+kind);
    if(kind==='aade')assert(proposal.total===18.35&&proposal.date==='2026-08-22'&&proposal.qr.identifier==='TST00000001:00000042','QR-only exact local fields with OCR unavailable');
    else assert(proposal.total===undefined&&proposal.date===undefined,'unsupported or conflicting QR never invents receipt fields '+kind);
    assert(await qrWrites()===qrBefore,'QR decode and fallback never post finance');
    await screenshot('receipt-qr-local-'+kind);
    if(kind==='aade'){
      await qrCapture('aade');await qrStatus('aade');
      await waitFor("function(){return (document.querySelector('.receipt-existing-matches:not([data-receipt-qr-kind])')?.textContent||'').includes('ίδιο αναγνωριστικό QR')}",'same fiscal QR identity flagged across two local drafts');
      assert(await c.call("function(){const checkbox=document.querySelector('[data-receipt-qr-kind] input[type=checkbox]');checkbox?.click();const apply=[...document.querySelectorAll('.receipt-review-actions button')].find(n=>(n.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση'));return Boolean(checkbox?.checked&&apply?.disabled)}"),'QR review alone cannot bypass independent duplicate confirmation');
      assert(await qrWrites()===qrBefore&&await receiptCount()===2,'duplicate QR guard is advisory and local only');
      await screenshot('receipt-qr-duplicate-guard');
      await deleteCurrentQr(1);
    }
    await deleteCurrentQr();
  }
  await c.send('Network.setBlockedURLs',{urls:[]});
  await qrCapture('aade',true);await qrStatus('aade');
  const conflict=await qrProposal();
  assert(conflict.qr.conflicts.includes('amount')&&conflict.qr.conflicts.includes('date')&&conflict.qr.ocrTotal===24.5&&conflict.qr.totalCents===1835,'actual OCR/QR disagreement survives independently');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(n=>(n.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση'));return Boolean(b?.disabled)}"),'unconfirmed QR review cannot hand off');
  await screenshot('receipt-qr-conflict-desktop');
  await c.send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await c.call("function(){document.querySelector('[data-receipt-qr-kind]')?.scrollIntoView({block:'center'});return true}");
  await screenshot('receipt-qr-conflict-mobile');
  assert(await c.call("function(){const b=[...document.querySelectorAll('[data-receipt-qr-kind] button')].find(n=>(n.textContent||'').includes('Χρήση ποσού'));b?.click();return Boolean(b)}"),'explicit owner choice of QR fields');
  await waitFor("function(){return Number(document.querySelector('input[aria-label=\"Διόρθωση ποσού απόδειξης\"]')?.value)===18.35}",'selected exact QR cents');
  assert(await c.call("function(){const checkbox=document.querySelector('[data-receipt-qr-kind] input[type=checkbox]');checkbox?.focus();checkbox?.click();return Boolean(checkbox?.checked)}"),'owner explicitly reviews QR/OCR conflict');
  // If matching purchases exist, retain the existing separate duplicate guard.
  await c.call("function(){const checkbox=document.querySelector('.receipt-existing-matches:not([data-receipt-qr-kind]) .receipt-existing-confirm input');if(checkbox&&!checkbox.checked)checkbox.click();return true}");
  assert(await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(n=>(n.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση'));if(!b||b.disabled)return false;b.click();return true}"),'reviewed QR handoff');
  await waitFor("function(){return !document.querySelector('.receipt-inbox')&&Boolean(document.querySelector('.quick-modal'))}",'reviewed QR only pre-fills existing Quick Entry');
  assert(await qrWrites()===qrBefore&&await receiptCount()===1,'QR handoff leaves draft and finance unchanged before explicit save');
  await waitFor("function(){const dialog=document.querySelector('.quick-modal:not(.contextual-quick-modal)');if(!dialog||!dialog.getClientRects().length)return false;const active=node=>node.getAnimations().some(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime));for(let node=dialog;node;node=node.parentElement){if(Number(getComputedStyle(node).opacity)<.995||active(node))return false}return !dialog.getAnimations({subtree:true}).some(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))}",'reviewed QR Quick Entry visually settled');
  await c.call("async function(){await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return true}");
  const qrDialogPaint=await c.call("function(){const node=document.querySelector(\".quick-modal:not(.contextual-quick-modal)\");if(!node)return null;const style=getComputedStyle(node),canvas=document.createElement('canvas');canvas.width=canvas.height=1;const context=canvas.getContext('2d');if(!context)return null;context.fillStyle=style.backgroundColor;context.fillRect(0,0,1,1);return {background:style.backgroundColor,image:style.backgroundImage,alpha:context.getImageData(0,0,1,1).data[3],opacity:Number(style.opacity),ancestors:[...function*(){for(let p=node;p;p=p.parentElement)yield {className:typeof p.className==='string'?p.className:'',opacity:getComputedStyle(p).opacity,filter:getComputedStyle(p).filter,backdropFilter:getComputedStyle(p).backdropFilter}}()]}}");
  console.log('QR Quick Entry settled paint:',JSON.stringify(qrDialogPaint));
  assert(qrDialogPaint?.alpha===255&&qrDialogPaint.opacity>=.995,'reviewed QR Quick Entry has an opaque dialog surface');
  await screenshot('receipt-qr-reviewed-quick-entry');
  assert(await c.call("function(){const b=document.querySelector('.quick-modal:not(.contextual-quick-modal) button[aria-label=\"Κλείσιμο καταχώρισης\"]');b?.click();return Boolean(b)}"),'cancel reviewed QR Quick Entry');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'cancelled QR Quick Entry closes');
  assert(await qrWrites()===qrBefore&&await receiptCount()===1,'cancelled QR handoff preserves draft without finance write');
  await openReceiptInbox();
  await qrStatus('aade');
  assert(await c.call("function(){const checkbox=document.querySelector('[data-receipt-qr-kind] input[type=checkbox]');if(checkbox&&!checkbox.checked)checkbox.click();const duplicate=document.querySelector('.receipt-existing-matches:not([data-receipt-qr-kind]) .receipt-existing-confirm input');if(duplicate&&!duplicate.checked)duplicate.click();return Boolean(checkbox?.checked)}"),'review persisted QR again after cancelling');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.receipt-review-actions button')].find(n=>(n.textContent||'').includes('Χρήση στη Γρήγορη Κίνηση'));if(!b||b.disabled)return false;b.click();return true}"),'reopen reviewed QR handoff');
  await waitFor("function(){return !document.querySelector('.receipt-inbox')&&Boolean(document.querySelector('.quick-modal'))}",'second reviewed QR handoff');
  assert(await qrWrites()===qrBefore&&await receiptCount()===1,'reopened QR handoff still does not write finance');
  assert(await c.call("function(){const b=[...document.querySelectorAll('.quick-modal:not(.contextual-quick-modal) footer button')].find(n=>(n.textContent||'').includes('Καταχώριση'));if(!b||b.disabled)return false;b.click();return true}"),'explicit QR finance save');
  await waitFor("function(){return !document.querySelector('.quick-modal')}",'explicit QR finance save acknowledged');
  assert(await qrWrites()===qrBefore+1,'explicit QR save dispatches exactly one synthetic finance write');
  assert(await receiptCount()===0,'confirmed QR finance save cleans up the local receipt');
  monitorOcrNetwork=false;
  assert(externalRequests.length===0,'QR/OCR scan never contacts a provider, AADE or external decoder');

  console.log('Receipt local OCR rendered QA passed.');
} finally {
  c?.close();
  child.kill('SIGTERM');
  await sleep(250);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}