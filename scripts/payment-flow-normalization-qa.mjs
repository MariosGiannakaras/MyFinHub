import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();if(!chrome)throw new Error('Chrome/Chromium is required for payment-flow QA.');
const port=9244;const profile='/tmp/myfinhub-payment-flow-qa-chrome';const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitHttp(url){for(let i=0;i<100;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map();this.listeners=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result);return}for(const fn of this.listeners.get(message.method)||[])fn(message.params||{})}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}on(method,fn){const list=this.listeners.get(method)||[];list.push(fn);this.listeners.set(method,list)}async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}close(){this.ws?.close()}}
const assert=(value,message)=>{if(!value)throw new Error(`Payment Flow QA assertion failed: ${message}`)};
try{
  await waitHttp(`http://127.0.0.1:${port}/json/version`);
  const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());
  const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');
  const runtimeErrors=[];const failedRequests=[];const recoverableAssets=[];const requests=new Map();
  c.on('Runtime.exceptionThrown',params=>runtimeErrors.push(params.exceptionDetails?.text||'runtime exception'));
  c.on('Network.requestWillBeSent',params=>{if(params.requestId&&params.request?.url)requests.set(params.requestId,{url:params.request.url,type:params.type||''})});
  c.on('Network.loadingFailed',params=>{if(params.canceled||params.errorText==='net::ERR_ABORTED')return;const request=requests.get(params.requestId)||{url:'unknown',type:params.type||''};const type=params.type||request.type;const external=(()=>{try{return new URL(request.url).origin!==new URL(baseUrl).origin}catch{return false}})();if(type==='Image'&&external&&params.errorText==='net::ERR_BLOCKED_BY_ORB'){recoverableAssets.push(`${params.errorText}: ${request.url}`);return}failedRequests.push(`${params.errorText||'network failure'} [${type||'unknown'}] ${request.url}`)});
  const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});
  const urlFor=(page,extra={})=>{const url=new URL(baseUrl);url.searchParams.set('page',page);for(const [key,value] of Object.entries(extra)){if(value!==undefined&&value!==null)url.searchParams.set(key,String(value))}return url.href};
  const staleHarnessUrl=targetName=>{const url=new URL('/payment-flow-qa.html',baseUrl);url.searchParams.set('target',targetName);return url.href};
  const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}throw new Error(`Timed out waiting for ${label}`)};
  const resetDiagnostics=()=>{runtimeErrors.length=0;failedRequests.length=0;recoverableAssets.length=0;requests.clear()};
  const navigate=async(page,width=1440,height=1000,extra={})=>{resetDiagnostics();await viewport(width,height);await c.send('Page.navigate',{url:urlFor(page,extra)});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",`${page} heading`);await sleep(180)};
  const screenshot=async name=>{const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};
  const modalText=()=>c.call("function(){return document.querySelector('.contextual-quick-modal')?.textContent||''}");
  const waitModal=async title=>{await waitFor("function(title){const modal=document.querySelector('.contextual-quick-modal');return Boolean(modal&&(modal.querySelector('h2')?.textContent||'').includes(title))}",`${title} shared payment modal`,[title]);assert(await c.call("function(){return document.querySelector('.contextual-quick-modal input[data-autofocus=true]')===document.activeElement}"),`${title} autofocus`)};
  const sendEscape=async()=>{for(const type of ['keyDown','keyUp'])await c.send('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27})};
  const pressEscape=async()=>{await sendEscape();await waitFor("function(){return !document.querySelector('.contextual-quick-modal')}",'clean shared modal Escape close')};
  const discardDirtyLoan=async()=>{
    // Edited finance drafts must not close on Escape without an explicit confirmation.
    const inputValue=await c.call("function(){return document.querySelector('.contextual-quick-modal input[data-autofocus=true]')?.value||''}");
    assert(inputValue.trim().length>0,'loan draft remains populated after installment choice');
    await sendEscape();
    await waitFor("function(){const d=document.querySelector('.app-confirm-dialog[role=alertdialog]');return Boolean(d&&d.contains(document.activeElement)&&document.querySelector('.contextual-quick-modal'))}",'dirty loan discard confirmation focused above editor');
    assert(await c.call("function(){return document.querySelectorAll('[aria-modal=true]').length===2&&document.body.style.position==='fixed'}"),'dirty loan keeps both dialog lifetimes and page scroll lock');
    await screenshot('payment-flow-loan-discard-confirm');
    await sendEscape();
    await waitFor("function(){return !document.querySelector('.app-confirm-dialog')&&Boolean(document.querySelector('.contextual-quick-modal'))}",'Escape cancels dirty loan discard without closing editor');
    assert(await c.call("function(expected){return document.querySelector('.contextual-quick-modal input[data-autofocus=true]')?.value===expected}",[inputValue]),'cancelling discard retains unsaved loan amount');
    await sendEscape();
    await waitFor("function(){return Boolean(document.querySelector('.app-confirm-dialog[role=alertdialog]'))}",'reopened dirty loan discard confirmation');
    const discarded=await c.call("function(){const d=document.querySelector('.app-confirm-dialog[role=alertdialog]');const button=[...d?.querySelectorAll('button')||[]].find(x=>(x.textContent||'').trim()==='Απόρριψη');button?.click();return Boolean(button)}");
    assert(discarded,'explicit dirty loan discard action exists');
    await waitFor("function(){return !document.querySelector('.contextual-quick-modal,.app-confirm-dialog')}",'confirmed dirty loan discard closes both dialogs');
    assert(await c.call("function(){return document.body.style.position!=='fixed'&&document.documentElement.style.overscrollBehavior!=='none'}"),'confirmed loan discard restores document scroll lock');
    await screenshot('payment-flow-loan-discard-closed');
  };
  const clickByText=async(selector,text)=>{const ok=await c.call("function(selector,text){const node=[...document.querySelectorAll(selector)].find(item=>(item.textContent||'').includes(text));node?.click();return Boolean(node)}",[selector,text]);assert(ok,`missing ${text} in ${selector}`);await sleep(80)};
  const clickNav=async label=>{const ok=await c.call("function(label){const node=[...document.querySelectorAll('.sidebar nav button')].find(item=>(item.textContent||'').trim()===label);node?.click();return Boolean(node)}",[label]);assert(ok,`missing sidebar navigation ${label}`)};
  const clickRowAction=async(rowSelector,rowText,buttonSelector)=>{const ok=await c.call("function(rowSelector,rowText,buttonSelector){const row=[...document.querySelectorAll(rowSelector)].find(item=>(item.textContent||'').includes(rowText));const button=row?.querySelector(buttonSelector);button?.click();return Boolean(button)}",[rowSelector,rowText,buttonSelector]);assert(ok,`missing action ${buttonSelector} for ${rowText}`)};
  const setAmount=async value=>{const ok=await c.call("function(value){const input=document.querySelector('.contextual-quick-modal input[data-autofocus=true]');if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!setter)return false;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));return true}",[value]);assert(ok,'shared amount input missing');await sleep(80)};
  const checkShared=async targetText=>{const text=await modalText();assert(text.includes(targetText),`exact target ${targetText}`);assert(text.includes('Πληρωμή από'),'shared source label');assert(text.includes('Αποτέλεσμα'),'human-readable result summary');assert(text.includes('Επιβεβαίωση πληρωμής'),'shared confirmation action');assert(await c.call("function(){return Boolean(document.querySelector('.contextual-quick-modal .payment-effect-summary[role=note]'))}"),'payment effect note')};
  const noOverflow=async label=>{const value=await c.call("function(){return Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}");assert(value<=1,`${label} horizontal overflow ${value}px`)};
  const touchTargets=async label=>{const offenders=await c.call("function(){return [...document.querySelectorAll('.contextual-quick-modal button,.contextual-quick-modal input[role=combobox]')].filter(el=>{const r=el.getBoundingClientRect();if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden'||el.disabled)return false;return r.width<40||r.height<40}).map(el=>({name:el.getAttribute('aria-label')||(el.textContent||'').trim().slice(0,45),w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)}))}");assert(offenders.length===0,`${label} touch targets below 40px: ${JSON.stringify(offenders)}`)};
  const assertNetwork=async label=>{assert(runtimeErrors.length===0,`${label} runtime exceptions: ${runtimeErrors.join(' | ')}`);assert(failedRequests.length===0,`${label} network failures: ${failedRequests.join(' | ')}`);if(recoverableAssets.length){const fallback=await c.call("function(){return document.querySelectorAll('.bank-logo-fallback').length}");assert(fallback>0,`${label} external logo failed without local fallback: ${recoverableAssets.join(' | ')}`)}};

  console.log('Payment Flow QA: credit page uses shared statement-aware source-target-result model');
  await navigate('credit');await clickByText('.page-heading .heading-actions button','Αποπληρωμή');await waitModal('Πληρωμή δήλωσης πιστωτικής');await checkShared('QA Visa');assert(await c.call("function(){return Boolean(document.querySelector('[data-credit-statement-payment-preview]'))}"),'credit payment exposes statement preview');const creditText=await modalText();assert(!creditText.includes('4242')&&!creditText.includes('QA OWNER'),'credit payment does not expose sensitive card metadata');assert(!(await c.call("function(){return Boolean(document.querySelector('#credit-repay-title'))}")),'legacy credit repay modal absent');await screenshot('payment-flow-credit');await pressEscape();await assertNetwork('credit payment');

  console.log('Payment Flow QA: loan page uses computed multi-installment coverage');
  await navigate('loans');await clickRowAction('.loan-list-row','Laptop','.pay');await waitModal('Πληρωμή δόσης');await checkShared('Laptop');assert(!(await c.call("function(){return Boolean(document.querySelector('.loan-pay-dialog'))}")),'legacy loan payment modal absent');
  const loanState=await c.call("function(){const modal=document.querySelector('.contextual-quick-modal');const amount=modal?.querySelector('input[data-autofocus=true]');const label=[...modal?.querySelectorAll('label')||[]].find(item=>(item.querySelector('span')?.textContent||'').includes('Πόσες δόσεις'));const combobox=label?.querySelector('input[role=combobox]');return {readOnly:Boolean(amount?.readOnly),ariaReadOnly:amount?.getAttribute('aria-readonly'),effect:modal?.querySelector('.payment-effect-summary')?.textContent||'',hasCombobox:Boolean(combobox)}}");
  assert(!loanState.readOnly&&loanState.ariaReadOnly!=='true','normal loan amount is editable with exact cents');assert(loanState.effect.includes('Καλύπτονται οι δόσεις'),'loan result explains covered installment range');assert(loanState.hasCombobox,'loan exposes installment-count selection');await setAmount('31.47');await waitFor("function(){const modal=document.querySelector('.contextual-quick-modal');return (modal?.querySelector('.payment-effect-summary')?.textContent||'').includes('31,47')}",'edited actual EUR-cent payment preview');
  const opened=await c.call("function(){const modal=document.querySelector('.contextual-quick-modal');const label=[...modal.querySelectorAll('label')].find(item=>(item.querySelector('span')?.textContent||'').includes('Πόσες δόσεις'));const combobox=label?.querySelector('input[role=combobox]');combobox?.click();return Boolean(combobox)}");assert(opened,'could not open installment-count selector');await waitFor("function(){return Boolean(document.querySelector('.owned-select-popover [role=listbox]'))}",'installment option list');
  const optionCount=await c.call("function(){return document.querySelectorAll('.owned-select-popover [role=option]').length}");assert(optionCount>=1,'loan exposes at least one installment-count option');
  if(optionCount>1){const changed=await c.call("function(){const option=[...document.querySelectorAll('.owned-select-popover [role=option]')].find(item=>(item.textContent||'').trim()==='2');option?.click();return Boolean(option)}");assert(changed,'could not select two installments');await waitFor("function(){return (document.querySelector('.contextual-quick-modal h2')?.textContent||'').includes('Πληρωμή δόσεων')&&(document.querySelector('.payment-effect-summary')?.textContent||'').includes('–')}",'multi-installment range preview');await waitFor("function(){return !document.querySelector('.owned-select-popover')}",'selected installment popover dismissed')}else{await sendEscape();await waitFor("function(){return !document.querySelector('.owned-select-popover')&&Boolean(document.querySelector('.contextual-quick-modal'))}",'Escape closes only installment selector');await waitModal('Πληρωμή δόσης')}
  await noOverflow('multi-installment loan payment');await screenshot('payment-flow-loan-installments');await discardDirtyLoan();await assertNetwork('loan payment');

  console.log('Payment Flow QA: linked loan payment from Recurring uses canonical loan state');
  await navigate('recurring');
  const linkedBefore=await c.call("function(){return document.querySelector('[data-linked-loan=\"loan-long\"]')?.textContent||''}");assert(linkedBefore.includes('11 δόσεις απομένουν'),'linked long-term loan starts with canonical remaining installments');
  await clickRowAction('.long-term-loan-obligation','QA Long Loan','.linked-loan-pay');await waitModal('Πληρωμή δόσης');await checkShared('QA Long Loan');assert((await modalText()).includes('Πόσες δόσεις'),'linked Recurring loan uses multi-installment flow');await screenshot('payment-flow-recurring-linked-loan');await clickByText('.contextual-quick-modal .save-button','Επιβεβαίωση πληρωμής');await waitFor("function(){return !document.querySelector('.contextual-quick-modal')}",'linked loan payment commit close');
  await waitFor("function(){return (document.querySelector('[data-linked-loan=\"loan-long\"]')?.textContent||'').includes('10 δόσεις απομένουν')}",'linked Recurring loan progress update');
  const openedLoans=await c.call("function(){const button=document.querySelector('.long-term-recurring [data-open-loans=\"true\"]');button?.click();return Boolean(button)}");assert(openedLoans,'linked loan navigation action missing');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Δόσεις & Δάνεια')}",'Loans route after linked payment');const linkedLoanRow=await c.call("function(){return [...document.querySelectorAll('.loan-list-row')].find(row=>(row.textContent||'').includes('QA Long Loan'))?.textContent||''}");assert(linkedLoanRow.includes('10')&&linkedLoanRow.includes('απομένουν'),'Loans reflects the same linked payment state without duplicate record');await assertNetwork('linked loan payment from Recurring');

  console.log('Payment Flow QA: payment-domain empty state has no invalid action');
  await navigate('recurring',1440,1000,{state:'empty'});assert(await c.call("function(){return (document.querySelector('.empty-state')?.textContent||'').includes('Δεν υπάρχουν ενεργά πάγια')}") ,'empty recurring state');assert(!(await c.call("function(){return Boolean(document.querySelector('.pay-action,.mobile-pay-action'))}")),'empty recurring state exposes no payment action');await assertNetwork('empty payment state');

  console.log('Payment Flow QA: stale obligation ids surface direct actionable errors');
  resetDiagnostics();await viewport(1440,900);await c.send('Page.navigate',{url:staleHarnessUrl('missing-loan')});await waitModal('Πληρωμή δόσης');assert((await modalText()).includes('Μη διαθέσιμη υποχρέωση'),'stale target identity is explicit');await setAmount('10');await clickByText('.contextual-quick-modal .save-button','Επιβεβαίωση πληρωμής');await waitFor("function(){return (document.querySelector('.contextual-quick-modal .form-error')?.textContent||'').includes('δεν είναι πλέον διαθέσιμο')}",'stale loan direct Greek error');await screenshot('payment-flow-stale-id');await assertNetwork('stale payment target');

  console.log('Payment Flow QA: recurring commit creates one logical event and undo restores it');
  await navigate('transactions');const beforeInternet=await c.call("function(){return [...document.querySelectorAll('.transaction-semantic-table tbody tr')].filter(row=>(row.textContent||'').includes('Πληρωμή: Internet')).length}");await clickNav('Πάγια');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πάγια & Συνδρομές')}",'recurring route without reload');await clickRowAction('.recurring-workspace-table tbody tr','Internet','.pay-action');await waitModal('Πληρωμή παγίου');await checkShared('Internet');assert(!(await c.call("function(){return Boolean(document.querySelector('.recurring-pay-dialog'))}")),'legacy recurring payment modal absent');await screenshot('payment-flow-recurring');await clickByText('.contextual-quick-modal .save-button','Επιβεβαίωση πληρωμής');await waitFor("function(){return !document.querySelector('.contextual-quick-modal')}",'recurring payment commit close');await clickNav('Συναλλαγές');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').trim()==='Συναλλαγές'}",'transactions route after recurring commit');const afterInternet=await c.call("function(){return [...document.querySelectorAll('.transaction-semantic-table tbody tr')].filter(row=>(row.textContent||'').includes('Πληρωμή: Internet')).length}");assert(afterInternet===beforeInternet+1,`one recurring event expected, before ${beforeInternet}, after ${afterInternet}`);const undo=await c.call("function(){const button=document.querySelector('.top-actions button[aria-label=\"Αναίρεση τελευταίας αλλαγής\"]');if(!button||button.disabled)return false;button.click();return true}");assert(undo,'recurring payment exposes undo');await waitFor("function(count){return [...document.querySelectorAll('.transaction-semantic-table tbody tr')].filter(row=>(row.textContent||'').includes('Πληρωμή: Internet')).length===count}",'recurring payment undo',[beforeInternet]);await assertNetwork('recurring payment');

  console.log('Payment Flow QA: mobile shared modal accessibility and containment');
  await navigate('recurring',375,812);await clickRowAction('.mobile-recurring-row','Internet','.mobile-pay-action');await waitModal('Πληρωμή παγίου');await checkShared('Internet');await noOverflow('mobile recurring payment');await touchTargets('mobile recurring payment');await screenshot('payment-flow-mobile');await pressEscape();await clickRowAction('.long-term-loan-obligation','QA Long Loan','.linked-loan-pay');await waitModal('Πληρωμή δόσης');await checkShared('QA Long Loan');await noOverflow('mobile linked loan payment');await touchTargets('mobile linked loan payment');await screenshot('payment-flow-mobile-linked-loan');await pressEscape();await navigate('loans',320,700);await clickRowAction('.loan-list-row','Laptop','.pay');await waitModal('Πληρωμή δόσης');await noOverflow('narrow loan payment');await touchTargets('narrow loan payment');await assertNetwork('mobile/narrow payment');
  console.log('Payment Flow QA: explicit external loan allocations at supported widths');
  const fillLiabilityField=async(label,value)=>{
    const filled=await c.call("function(label,value){const input=[...document.querySelectorAll('.contextual-quick-modal input')].find(item=>item.getAttribute('aria-label')===label);const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!input||!setter)return false;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));return true}",[label,value]);
    assert(filled,'missing explicit loan field '+label);await sleep(80);
  };
  for(const [width,height] of [[1440,1000],[768,1024],[375,812],[320,700]]){
    await navigate('loans',width,height,{state:'loans-liability'});
    await clickRowAction('.loan-list-row','QA External Loan','.pay');await waitModal('Πληρωμή δανείου');
    await setAmount('25.37');
    await fillLiabilityField('Κεφάλαιο πληρωμής','20.10');
    await fillLiabilityField('Τόκοι πληρωμής','4.27');
    await fillLiabilityField('Έξοδα πληρωμής','1');
    await waitFor("function(){const text=document.querySelector('.payment-effect-summary')?.textContent||'';return text.includes('25,37')&&text.includes('20,10')&&text.includes('5,27')}",'explicit principal and spending preview');
    assert(await c.call("function(){return document.querySelector('.contextual-quick-modal input[aria-label=\"Δόσεις που ολοκληρώθηκαν\"]')?.value==='0'}"),'partial payment defaults to zero completed installments');
    await noOverflow('explicit external loan '+width);if(width<=375)await touchTargets('explicit external loan '+width);
    await screenshot('payment-flow-noncard-loan-'+width);
    await c.call("function(){document.querySelector('.payment-effect-summary')?.scrollIntoView({block:'center',behavior:'instant'})}");await sleep(100);
    await screenshot('payment-flow-noncard-loan-effect-'+width);
    if(width===1440){
      await clickByText('.contextual-quick-modal .save-button','Επιβεβαίωση πληρωμής');
      await waitFor("function(){return !document.querySelector('.contextual-quick-modal')}",'explicit loan durable receipt');
      await waitFor("function(){const row=document.querySelector('[data-command-loan-id=qa-external-liability]');return (row?.querySelector('[data-loan-principal]')?.textContent||'').includes('79,90')&&row?.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='0'}",'partial payment updates principal without completing installment');
      await clickNav('Συναλλαγές');
      await waitFor("function(){return Boolean(document.querySelector('.transactions-approved-table [data-transaction-kind=loan_payment]'))}",'external loan ledger row');
      const selectedLoanPayment=await c.call("function(){const row=[...document.querySelectorAll('.transactions-approved-table [data-transaction-kind=loan_payment]')].find(item=>item.textContent.includes('QA External Loan'));if(!row)return false;row.click();return true}");
      assert(selectedLoanPayment,'select the actual external loan payment, not the default transaction');
      await waitFor("function(){const panel=document.querySelector('.transactions-detail-panel');const selected=document.querySelector('.transactions-approved-table [data-transaction-kind=loan_payment][aria-selected=true]');const rows=[...panel?.querySelectorAll('.transactions-detail-row')||[]];return Boolean(selected&&[['Κεφάλαιο','20,10'],['Τόκοι','4,27'],['Έξοδα','1,00']].every(([label,value])=>rows.some(row=>row.querySelector('span')?.textContent===label&&row.querySelector('b')?.textContent.includes(value))))}",'selected loan payment shows all three exact allocation components');
      await c.call("function(){const panel=document.querySelector('.transactions-detail-panel');const rows=panel.querySelectorAll('.transactions-detail-row');rows[rows.length-1]?.scrollIntoView({block:'end',behavior:'instant'})}");await sleep(180);
      await screenshot('payment-flow-noncard-loan-ledger');
    }
    await assertNetwork('explicit external loan '+width);
  }
  console.log('Payment Flow QA: confirmed principal re-verification');
  for(const [width,height] of [[1440,1000],[375,812]]){
    await navigate('loans',width,height,{state:'loans-liability'});
    const opened=await c.call("function(){const row=document.querySelector('[data-command-loan-id=qa-external-liability]');const button=[...row.querySelectorAll('button')].find(item=>item.textContent.includes('Επεξεργασία'));button?.click();return Boolean(button)}");
    assert(opened,'external loan editor action');
    await waitFor("function(){return Boolean(document.querySelector('.loan-editor-dialog'))}",'external loan editor');
    await clickByText('.loan-editor-dialog button','Επανεπιβεβαίωση κεφαλαίου');
    const fillEditor=async(label,value)=>{
      const filled=await c.call("function(label,value){const input=[...document.querySelectorAll('.loan-editor-dialog input')].find(item=>item.getAttribute('aria-label')===label);const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!input||!setter)return false;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));return true}",[label,value]);
      assert(filled,'missing principal evidence field '+label);await sleep(80);
    };
    await fillEditor('Επιβεβαιωμένο κεφάλαιο','98');
    await fillEditor('Λόγος επανεπιβεβαίωσης','Synthetic corrected lender statement');
    await c.call("function(){document.querySelector('.loan-editor-dialog input[aria-label=\"Λόγος επανεπιβεβαίωσης\"]')?.scrollIntoView({block:'center',behavior:'instant'})}");await sleep(100);
    await noOverflow('principal evidence editor '+width);await screenshot('payment-flow-principal-reverification-'+width);
    await clickByText('.loan-editor-dialog .save-button','Εφαρμογή');
    await waitFor("function(){return Boolean(document.querySelector('#loan-editor-error'))}",'unconfirmed evidence remains editable');
    const confirmed=await c.call("function(){const label=[...document.querySelectorAll('.loan-editor-dialog label')].find(node=>node.textContent.includes('Επιβεβαιώνω ότι το ποσό'));const input=label?.querySelector('input[type=checkbox]');input?.click();return input?.checked===true}");
    assert(confirmed,'explicit principal confirmation');
    await clickByText('.loan-editor-dialog .save-button','Εφαρμογή');
    await waitFor("function(){return !document.querySelector('.loan-editor-dialog')}",'verified metadata receipt');
    await waitFor("function(){return (document.querySelector('[data-command-loan-id=qa-external-liability] [data-loan-principal]')?.textContent||'').includes('98,00')}",'updated principal visible');
    await c.call("function(){const row=document.querySelector('[data-command-loan-id=qa-external-liability]');[...row.querySelectorAll('button')].find(item=>item.textContent.includes('Επεξεργασία'))?.click()}");
    await waitFor("function(){return Boolean(document.querySelector('.loan-editor-dialog details'))}",'prior evidence retained');
    await c.call("function(){const details=document.querySelector('.loan-editor-dialog details');details.open=true;details.scrollIntoView({block:'center',behavior:'instant'})}");await sleep(100);
    assert(await c.call("function(){return document.querySelector('.loan-editor-dialog details')?.textContent.includes('Synthetic corrected lender statement')}"),'re-verification reason retained');
    const evidenceLayout=await c.call("function(){const dialog=document.querySelector('.loan-editor-dialog');const history=dialog.querySelector('details');const button=[...dialog.querySelectorAll('button')].find(node=>node.textContent.includes('Επανεπιβεβαίωση κεφαλαίου'));if(!history||!button)return false;const range=document.createRange();range.selectNodeContents(button);const bounds=button.getBoundingClientRect();return [...range.getClientRects()].every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1)&&history.getBoundingClientRect().bottom<=bounds.top+1}");
    assert(evidenceLayout,'principal evidence history and action remain stacked with complete button label at '+width);
    await screenshot('payment-flow-principal-prior-evidence-'+width);
    await assertNetwork('principal re-verification '+width);
  }
  c.close();console.log('Normalized payment flows rendered QA passed.');
}finally{child.kill('SIGTERM')}