import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const baseUrl=process.env.RHEOMIQ_QA_URL||'http://127.0.0.1:5173/qa.html';
const evidenceDir=process.env.MYFINHUB_UX_EVIDENCE_DIR||'/tmp/myfinhub-ui-ux-qa';mkdirSync(evidenceDir,{recursive:true});
const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
const chrome=configured||execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();if(!chrome)throw new Error('Chrome/Chromium is required for Command Palette QA.');
const port=9243;const profile='/tmp/myfinhub-command-palette-qa-chrome';const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));async function waitHttp(url){for(let i=0;i<100;i++){try{const response=await fetch(url);if(response.ok)return}catch{}await sleep(150)}throw new Error(`Timed out waiting for ${url}`)}
class Cdp{constructor(url){this.url=url;this.id=0;this.pending=new Map();this.listeners=new Map()}async open(){await new Promise((resolve,reject)=>{this.ws=new WebSocket(this.url);this.ws.onopen=resolve;this.ws.onerror=reject;this.ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id){const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);message.error?pending.reject(new Error(message.error.message)):pending.resolve(message.result);return}for(const fn of this.listeners.get(message.method)||[])fn(message.params)}})}send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params}))})}on(method,fn){const list=this.listeners.get(method)||[];list.push(fn);this.listeners.set(method,list)}async call(functionDeclaration,args=[]){const root=await this.send('Runtime.evaluate',{expression:'globalThis'});const result=await this.send('Runtime.callFunctionOn',{objectId:root.result.objectId,functionDeclaration,arguments:args.map(value=>({value})),returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'Runtime function call failed');return result.result.value}close(){this.ws?.close()}}
const assert=(value,message)=>{if(!value)throw new Error(`Command Palette QA assertion failed: ${message}`)};
try{
 await waitHttp(`http://127.0.0.1:${port}/json/version`);const target=await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(baseUrl)}`,{method:'PUT'}).then(response=>response.json());const c=new Cdp(target.webSocketDebuggerUrl);await c.open();await c.send('Page.enable');await c.send('Runtime.enable');await c.send('Network.enable');const runtimeErrors=[];const failedRequests=[];c.on('Runtime.exceptionThrown',params=>runtimeErrors.push(params.exceptionDetails?.text||'runtime exception'));c.on('Network.loadingFailed',params=>{if(!params.canceled&&params.errorText!=='net::ERR_ABORTED')failedRequests.push(`${params.errorText||'network failure'} [${params.type||'unknown'}]`)});
 const viewport=(width,height)=>c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<=680});const urlFor=page=>{const url=new URL(baseUrl);url.searchParams.set('page',page);return url.href};const waitFor=async(fn,label,args=[])=>{for(let i=0;i<120;i++){if(await c.call(fn,args))return;await sleep(100)}const snapshot=await c.call("function(){return JSON.stringify({page:document.querySelector('#main-workspace h1')?.textContent?.trim().slice(0,80),creditTop:document.querySelector('.stack-card.top')?.getAttribute('data-card-id'),palette:!!document.querySelector('.command-palette'),activeResult:document.querySelector('#command-results [role=option][aria-selected=true] .command-result-copy b')?.textContent,firstResult:document.querySelector('#command-results [role=option] .command-result-copy b')?.textContent,recentIds:sessionStorage.getItem('myfinhub-command-recents-v1'),modal:!!document.querySelector('.contextual-quick-modal'),url:location.search,detail:document.querySelector('.transactions-detail-panel')?.textContent?.trim().slice(0,80),selected:document.querySelector('.transactions-approved-table tbody tr[aria-selected=true]')?.textContent?.trim().slice(0,80),ledgerNotice:document.querySelector('.transactions-page [role=status]')?.textContent?.trim().slice(0,80),focus:document.activeElement?.outerHTML?.slice(0,200),lendingSelection:document.querySelector('.lending-person-row[aria-pressed=true]')?.outerHTML?.slice(0,200),lendingRouteOpacity:getComputedStyle(document.querySelector('#main-workspace > div')||document.body).opacity,focusTrace:globalThis.__qaFocusTrace||[]})}");throw new Error(`Timed out waiting for ${label}; visible-state ${snapshot}`)};const navigate=async(page,width=1440,height=1000)=>{await viewport(width,height);await c.send('Page.navigate',{url:urlFor(page)});await waitFor("function(){return Boolean(document.querySelector('#main-workspace h1'))}",`${page} heading`);await sleep(150)};const screenshot=async name=>{const shot=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(`${evidenceDir}/${name}.png`,Buffer.from(shot.data,'base64'))};const ctrlK=async()=>{await c.call("function(){dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true}))}");await waitFor("function(){const input=document.querySelector('[data-command-input=\"true\"]');return Boolean(document.querySelector('.command-palette')&&input&&document.activeElement===input)}",'command palette focus');await sleep(220)};const ctrlShiftSpace=async()=>{await c.call("function(){document.querySelector('#main-workspace')?.focus();dispatchEvent(new KeyboardEvent('keydown',{key:' ',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))}");await waitFor("function(){return Boolean(document.querySelector('.quick-modal:not(.contextual-quick-modal)'))}",'Quick Entry from global shortcut');await sleep(120)};const resetPalette=async()=>{await navigate('reports');await ctrlK()};const clickAria=async label=>{const ok=await c.call("function(label){const node=[...document.querySelectorAll('button[aria-label]')].find(item=>item.getAttribute('aria-label')===label&&item.getClientRects().length>0);node?.click();return Boolean(node)}",[label]);assert(ok,`missing visible aria control ${label}`)};const setSearch=async value=>{for(let attempt=0;attempt<3;attempt++){const ok=await c.call("function(){const input=document.querySelector('[data-command-input=\"true\"]');if(!input)return false;input.focus();input.select();return document.activeElement===input}");assert(ok,'command search input missing');await c.send('Input.insertText',{text:value});for(let check=0;check<20;check++){if(await c.call("function(value){return document.querySelector('[data-command-input=\"true\"]')?.value===value}",[value])){await sleep(80);return}await sleep(50)}await sleep(120)}throw new Error(`Command Palette QA assertion failed: command search did not accept ${value}`)};const press=async key=>{await c.call("function(key){const input=document.querySelector('[data-command-input=\"true\"]');if(!input)return false;input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));return true}",[key]);await sleep(100)};const activateOption=async needle=>{await waitFor("function(needle){return [...document.querySelectorAll('#command-results [role=option]')].some(option=>(option.textContent||'').includes(needle))}",`result ${needle}`,[needle]);const index=await c.call("function(needle){return [...document.querySelectorAll('#command-results [role=option]')].findIndex(option=>(option.textContent||'').includes(needle))}",[needle]);assert(index>=0,`missing command result ${needle}`);await press('Home');for(let i=0;i<index;i++)await press('ArrowDown');await waitFor("function(needle){const input=document.querySelector('[data-command-input=\"true\"]');const id=input?.getAttribute('aria-activedescendant');const active=id?document.getElementById(id):null;return Boolean(active&&(active.textContent||'').includes(needle))}",`active result ${needle}`,[needle])};const escape=async()=>{await c.call("function(){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))}");await sleep(120)};const paletteText=()=>c.call("function(){return document.querySelector('.command-palette')?.textContent||''}");const noOverflow=async label=>{const value=await c.call("function(){return Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth}");assert(value<=1,`${label} horizontal overflow ${value}px`)};const touchTargets=async label=>{const offenders=await c.call("function(){return [...document.querySelectorAll('.command-palette button,.command-palette input,.topbar button')].filter(el=>{const r=el.getBoundingClientRect();if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden'||el.disabled)return false;return r.width<40||r.height<40}).map(el=>({name:el.getAttribute('aria-label')||(el.textContent||'').trim().slice(0,50),w:Math.round(el.getBoundingClientRect().width),h:Math.round(el.getBoundingClientRect().height)}))}");assert(offenders.length===0,`${label} touch targets below 40px: ${JSON.stringify(offenders.slice(0,8))}`)};

 // Exact named results must not be confused with a payment/completion command
 // that merely includes the same entity title in its text.
 const activateExactTitle=async title=>{
   await waitFor("function(title){return [...document.querySelectorAll('#command-results [role=option]')].some(row=>(row.querySelector('.command-result-copy b')?.textContent||'').trim()===title)}",`exact result ${title}`,[title]);
   const index=await c.call("function(title){return [...document.querySelectorAll('#command-results [role=option]')].findIndex(row=>(row.querySelector('.command-result-copy b')?.textContent||'').trim()===title)}",[title]);
   assert(index>=0,`exact result present: ${title}`);
   await press('Home');
   for(let i=0;i<index;i++)await press('ArrowDown');
   await waitFor("function(title){const id=document.querySelector('[data-command-input=true]')?.getAttribute('aria-activedescendant');return Boolean(id&&(document.getElementById(id)?.querySelector('.command-result-copy b')?.textContent||'').trim()===title)}",`exact active result ${title}`,[title]);
 };
 // WIN-06: a sparse result set must not expand the search grid or clip the shortcut.
 for(const theme of ['light','dark']){
   for(const width of [1442,1343]){
     await navigate('reports',width,931);
     assert(await c.call("async function(theme){const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(theme);return document.documentElement.dataset.theme}",[theme])===theme,'Command Palette theme '+theme);
     await ctrlK();await setSearch('WIN06-no-matching-command-9f3c');
     await waitFor("function(){return !document.querySelector('#command-results [role=option]')}",'WIN-06 no matching results');
     const paint=await c.call("function(){const p=document.querySelector('.command-palette'),s=p.querySelector('.command-searchbox'),i=s.querySelector('input'),k=s.querySelector('kbd'),a=p.getBoundingClientRect(),b=s.getBoundingClientRect(),ir=i.getBoundingClientRect(),kr=k.getBoundingClientRect();return {contained:b.left>=a.left+4&&b.right<=a.right-4&&ir.left>=b.left&&ir.right<=kr.left&&kr.right<=b.right-4&&kr.width>0,focused:document.activeElement===i,ring:getComputedStyle(s).boxShadow}}");
     assert(paint.contained&&paint.focused&&paint.ring!=='none','WIN-06 search/focus/shortcut '+theme+'/'+width+': '+JSON.stringify(paint));
     await screenshot('win-06-command-'+theme+'-'+width);await escape();
   }
 }
 await c.call("async function(){const mod=await import('/src/lib/theme.ts');mod.applyThemePreference('light');return true}");
 console.log('Command Palette QA: global shortcut, ARIA and privacy');await navigate('reports');await ctrlK();assert(await c.call("function(){const input=document.querySelector('[data-command-input=\"true\"]');return document.activeElement===input&&input?.getAttribute('role')==='combobox'&&document.querySelector('#command-results')?.getAttribute('role')==='listbox'}"),'combobox/listbox semantics and autofocus');await setSearch('QA Visa');const cardText=await paletteText();assert(cardText.includes('QA Visa'),'active card searchable');assert(!cardText.includes('4242')&&!cardText.includes('QA OWNER'),'sensitive card metadata hidden');await screenshot('command-palette-desktop');
 const before=await c.call("function(){return document.querySelector('[data-command-input=\"true\"]')?.getAttribute('aria-activedescendant')||''}");await press('ArrowDown');const after=await c.call("function(){return document.querySelector('[data-command-input=\"true\"]')?.getAttribute('aria-activedescendant')||''}");assert(before!==after,'ArrowDown updates active descendant');await setSearch('QA Visa');await activateOption('Πληρωμή QA Visa');await press('Enter');await waitFor("function(){return Boolean(document.querySelector('.contextual-quick-modal'))}",'exact card payment modal');assert((await c.call("function(){return document.querySelector('.contextual-quick-modal')?.textContent||''}")).includes('QA Visa'),'exact card identity in payment modal');await escape();

 console.log('Command Palette QA: exact loan, Lending, recurring and scheduled actions');await resetPalette();await setSearch('Laptop');await activateOption('Πληρωμή Laptop');await press('Enter');await waitFor("function(){return Boolean(document.querySelector('.contextual-quick-modal'))}",'loan modal');assert((await c.call("function(){return document.querySelector('.contextual-quick-modal')?.textContent||''}")).includes('Laptop'),'exact loan action');await escape();await resetPalette();await setSearch('Νίκος');await activateOption('Καταγραφή επιστροφής · Νίκος');await press('Enter');await waitFor("function(){return Boolean(document.querySelector('.contextual-quick-modal'))}",'lending modal');assert((await c.call("function(){return document.querySelector('.contextual-quick-modal')?.textContent||''}")).includes('Νίκος'),'exact lending person action');await escape();await resetPalette();await setSearch('Internet');await activateOption('Στα Πάγια · Internet');await press('Enter');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Πάγια')}",'recurring page');await waitFor("function(){return document.activeElement?.hasAttribute('data-command-recurring-id')&&document.activeElement?.textContent?.includes('Internet')}",'Internet recurring row focus');assert(await c.call("function(){return !document.querySelector('.contextual-quick-modal')}"),'search opens recurring page not direct payment');await screenshot('command-recurring-owning-page');const clicked=await c.call("function(){const pay=document.activeElement?.querySelector('.pay-action');pay?.click();return Boolean(pay)}");assert(clicked,'focused recurring page row contains payment action');await waitFor("function(){return Boolean(document.querySelector('.contextual-quick-modal'))}",'Recurring page payment dialog');assert((await c.call("function(){return document.querySelector('.contextual-quick-modal')?.textContent||''}")).includes('Internet'),'original recurring payment identity retained');await screenshot('command-recurring-owning-page-payment');await escape();await resetPalette();await setSearch('Ετήσια ασφάλεια');await activateOption('Ολοκλήρωση · Ετήσια ασφάλεια');await press('Enter');await waitFor("function(){return Boolean(document.querySelector('.contextual-quick-modal'))}",'explicit scheduled completion modal');assert((await c.call("function(){return document.querySelector('.contextual-quick-modal')?.textContent||''}")).includes('Ετήσια ασφάλεια'),'exact scheduled action');await escape();

 console.log('Command Palette QA: dated budget search opens and focuses actual Reports editor');
 const budgetUrl=new URL(baseUrl);budgetUrl.searchParams.set('page','reports');budgetUrl.searchParams.set('state','budget-rules');
 await c.send('Page.navigate',{url:budgetUrl.href});
 await waitFor("function(){return Boolean(document.querySelector('#report-budgets'))}",'budget Reports fixture');
 await ctrlK();await setSearch('Σταθερά έξοδα');await activateOption('Budget · Σταθερά έξοδα');await press('Enter');
 await waitFor("function(){return Boolean(document.querySelector('#report-budgets')?.open)}",'budget management on current Reports page');
 await sleep(240);
 assert(await c.call("function(){const section=document.querySelector('#report-budgets');return Boolean(section?.open&&section.querySelector('summary')===document.activeElement)}"),'budget command retains keyboard focus after palette dismissal');
 assert(await c.call("function(){return !document.querySelector('#report-budgets')?.closest('[inert]')}"),'command destination is no longer inert after palette execution');
 await screenshot('command-budget-editor-current-page');
 budgetUrl.searchParams.set('page','dashboard');await c.send('Page.navigate',{url:budgetUrl.href});
 await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').includes('Οι λογαριασμοί')}",'budget Dashboard fixture');
 await ctrlK();await setSearch('Σταθερά έξοδα');await activateOption('Budget · Σταθερά έξοδα');await press('Enter');
 await waitFor("function(){return Boolean(document.querySelector('.reports-dashboard')&&document.querySelector('#report-budgets')?.open)}",'budget command navigates and opens Reports editor');
 await sleep(240);
 assert(await c.call("function(){const section=document.querySelector('#report-budgets');return Boolean(section?.open&&section.querySelector('summary')===document.activeElement)}"),'budget command navigates with focus on editor summary');
 await screenshot('command-budget-editor-from-dashboard');

 console.log('Command Palette QA: exact existing rule editor focus, same-route selection, and Reports rules link');
 const rulesUrl=new URL(baseUrl);rulesUrl.searchParams.set('page','reports');rulesUrl.searchParams.set('state','rules-priority-boundary');
 await c.send('Page.navigate',{url:rulesUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'rule command source route');
 await ctrlK();await setSearch('QA Priority First');await activateExactTitle('Επεξεργασία κανόνα · QA Priority First');await press('Enter');
 await waitFor("function(){return document.querySelector('#settings-tab-rules')?.getAttribute('aria-selected')==='true'&&Boolean(document.querySelector('.rules-editor'))}",'rule editor opens in owning Settings tab');
 await waitFor("function(){const modal=document.querySelector('.rules-editor');return Boolean(modal&&[...modal.querySelectorAll('input')].some(input=>input.value==='QA Priority First')&&modal.contains(document.activeElement))}",'exact rule draft and keyboard focus in Settings editor');
 assert(await c.call("function(){return !document.querySelector('.contextual-quick-modal')&&Number(document.documentElement.dataset.qaSettingsDurableWrites||0)===0}"),'rule navigation never creates a finance write');
 await waitFor("function(){return !document.querySelector('.command-palette')}",'rule command palette exit before visual QA');
 await screenshot('command-rule-editor-from-reports');
 await escape();await waitFor("function(){return !document.querySelector('.rules-editor')}",'rule editor Escape close');
 await ctrlK();await setSearch('QA Priority Max');await activateExactTitle('Επεξεργασία κανόνα · QA Priority Max');await press('Enter');
 await waitFor("function(){const modal=document.querySelector('.rules-editor');return Boolean(modal&&[...modal.querySelectorAll('input')].some(input=>input.value==='QA Priority Max')&&modal.contains(document.activeElement))}",'same-route command focuses different exact rule');
 await waitFor("function(){return !document.querySelector('.command-palette')}",'same-route rule command exit before visual QA');
 await screenshot('command-rule-editor-same-route');
 await escape();await waitFor("function(){return !document.querySelector('.rules-editor')}",'second rule editor Escape close');
 await viewport(375,812);
 await c.send('Page.navigate',{url:rulesUrl.href});
 await waitFor("function(){return Boolean(document.querySelector('.report-rules-link'))}",'Reports rules owning link');
 assert(await c.call("function(){const link=document.querySelector('.report-rules-link');link?.click();return Boolean(link)}"),'Reports links to existing Settings rule editor');
 await waitFor("function(){return document.querySelector('#settings-tab-rules')?.getAttribute('aria-selected')==='true'&&Boolean(document.querySelector('.rules-new-button'))}",'Reports link opens Settings Rules tab');
 await noOverflow('Reports to Rules 375px mobile');
 assert(await c.call("function(){return !document.querySelector('.rules-editor')&&Number(document.documentElement.dataset.qaSettingsDurableWrites||0)===0}"),'Reports link does not create a new editor or finance write');
 await screenshot('reports-to-settings-rules-mobile-375');
 // Restore desktop for the preexisting exact-recurring/loan/Lending cases.
 // The Lending sidebar is display:none below 1100px; focusing it on 375px
 // silently fails even though its hidden aria-pressed row updates correctly.
 await viewport(1440,1000);

 console.log('Command Palette QA: exact named recurring item focus');
 const recurringUrl=new URL(baseUrl);recurringUrl.searchParams.set('page','reports');recurringUrl.searchParams.set('state','recurring-rich');
 await c.send('Page.navigate',{url:recurringUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'recurring source route');
 await ctrlK();await setSearch('QA Πάγιο 7');await activateOption('QA Πάγιο 7Ενεργό πάγιο');await press('Enter');
 await waitFor("function(){return Boolean(document.querySelector('[data-command-recurring-id=qa-recurring-rich-7]'))}",'exact recurring row');
 await waitFor("function(){return document.activeElement?.dataset.commandRecurringId==='qa-recurring-rich-7'}",'exact recurring keyboard focus');
 assert(await c.call("function(){return !document.querySelector('.contextual-quick-modal')&&!document.querySelector('.recurring-editor-dialog')}"),'named recurring selection is navigation, not payment or edit');
 await screenshot('command-exact-recurring-focus');

 console.log('Command Palette QA: exact Loan entity focus and paginated list targeting');
 const loanUrl=new URL(baseUrl);loanUrl.searchParams.set('page','reports');loanUrl.searchParams.set('state','loans-long');
 await c.send('Page.navigate',{url:loanUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'loan entity command source');
 await ctrlK();await setSearch('QA 120 δόσεις');await activateOption('QA 120 δόσειςΔόση / δάνειο');await press('Enter');
 await waitFor("function(){return Boolean(document.querySelector('.loan-list-row[data-command-loan-id=qa-loan-120]'))}",'named Loan exact row');
 await waitFor("function(){return document.activeElement===document.querySelector('.loan-list-row[data-command-loan-id=qa-loan-120]')}",'named Loan keyboard focus');
 await screenshot('command-exact-loan-row');

 console.log('Command Palette QA: named Lending result focuses the exact person, including a repeated same-route selection');

 const lendingUrl=new URL(baseUrl);lendingUrl.searchParams.set('page','reports');lendingUrl.searchParams.set('state','lending-rich');
 await c.send('Page.navigate',{url:lendingUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'Lending command source');
 await c.call("function(){window.__qaFocusTrace=[];document.addEventListener('focusin',event=>{const target=event.target;window.__qaFocusTrace.push({tag:target?.tagName,klass:typeof target?.className==='string'?target.className.slice(0,65):'',pressed:target?.getAttribute?.('aria-pressed')||null});window.__qaFocusTrace=window.__qaFocusTrace.slice(-20)},true);return true}");
 assert(await c.call("function(){return innerWidth===1440}"),'Lending command scenario is explicitly desktop after mobile Reports scenario');
 await ctrlK();await setSearch('Άννα Παπαδοπούλου');await activateOption('Άννα ΠαπαδοπούλουΔανεικά / επιστροφές');await press('Enter');
 await waitFor("function(){return (document.querySelector('.lending-person-row[aria-pressed=true]')?.textContent||'').includes('Άννα Παπαδοπούλου')}",'exact Lending person selected');
 assert(await c.call("function(){const row=document.querySelector('.lending-person-row[aria-pressed=true]');return Boolean(row&&row.getClientRects().length>0&&getComputedStyle(document.querySelector('.lending-approved-desktop')).display!=='none')}"),'visible desktop Lending person target');
 await waitFor("function(){return document.activeElement===document.querySelector('.lending-person-row[aria-pressed=true]')}",'Lending command keyboard focus');
 await screenshot('command-exact-lending-person');
 await ctrlK();await setSearch('Γιώργος Νικολάου');await activateOption('Γιώργος ΝικολάουΔανεικά / επιστροφές');await press('Enter');
 await waitFor("function(){return (document.querySelector('.lending-person-row[aria-pressed=true]')?.textContent||'').includes('Γιώργος Νικολάου')}",'same-route second Lending person selected');
 await waitFor("function(){return document.activeElement===document.querySelector('.lending-person-row[aria-pressed=true]')}",'same-route Lending keyboard focus');
 await screenshot('command-exact-lending-person-same-route');

 // Run a separate real mobile route to assert focus goes to the visible
 // person card, never the desktop-only hidden Lending sidebar.
 await viewport(375,812);
 await c.send('Page.navigate',{url:lendingUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'mobile Lending source');
 await ctrlK();await setSearch('Άννα Παπαδοπούλου');await activateExactTitle('Άννα Παπαδοπούλου');await press('Enter');
 await waitFor("function(){const card=[...document.querySelectorAll('.receivable-person-grid>article')].find(node=>node.querySelector('h3')?.textContent?.trim()==='Άννα Παπαδοπούλου');return Boolean(card&&card.getClientRects().length>0&&document.activeElement===card&&!document.querySelector('.command-palette'))}",'mobile Lending visible exact-person focus');
 await noOverflow('exact Lending mobile command');
 assert(await c.call("function(){return document.activeElement?.matches('.receivable-person-grid>article[tabindex=\"-1\"]')&&!document.querySelector('.contextual-quick-modal')&&Number(document.documentElement.dataset.qaSettingsDurableWrites||0)===0}"),'mobile exact-person navigation does not write finance or open payment');
 await screenshot('command-exact-lending-person-mobile-375');
 await ctrlK();await setSearch('Γιώργος Νικολάου');await activateExactTitle('Γιώργος Νικολάου');await press('Enter');
 await waitFor("function(){const card=[...document.querySelectorAll('.receivable-person-grid>article')].find(node=>node.querySelector('h3')?.textContent?.trim()==='Γιώργος Νικολάου');return Boolean(card&&card.getClientRects().length>0&&document.activeElement===card&&!document.querySelector('.command-palette'))}",'same-route second mobile Lending person focus');
 await screenshot('command-exact-lending-person-mobile-same-route-375');
 await viewport(1440,1000);


 console.log('Command Palette QA: precise debit/prepaid card selection without vault reveal');
 const debitUrl=new URL(baseUrl);debitUrl.searchParams.set('page','reports');debitUrl.searchParams.set('state','cards-rich');
 await c.send('Page.navigate',{url:debitUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'cards search source');
 await ctrlK();await setSearch('QA Payzy');await activateExactTitle('QA Payzy');await press('Enter');
 await waitFor("function(){return document.activeElement?.dataset.commandCardId==='qa-card-payzy'}",'exact prepaid card focused');
 assert(await c.call("function(){return !document.querySelector('.contextual-quick-modal')&&!document.querySelector('.card-details-dialog')}"),'prepaid search does not open vault or payment');
 await screenshot('command-exact-prepaid-card');
 await ctrlK();await setSearch('QA Revolut');await activateExactTitle('QA Revolut');await press('Enter');
 await waitFor("function(){return document.activeElement?.dataset.commandCardId==='qa-card-revolut'}",'second exact debit card focused');
 await screenshot('command-exact-debit-card-same-route');

 console.log('Command Palette QA: named credit card selects its exact card in a multi-card stack');
 const creditUrl=new URL(baseUrl);creditUrl.searchParams.set('page','reports');creditUrl.searchParams.set('state','credit-stack');
 await c.send('Page.navigate',{url:creditUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'credit search source');
 await ctrlK();await setSearch('QA Credit 3');await activateExactTitle('QA Credit 3');await press('Enter');
 await waitFor("function(){return !!document.querySelector('.stack-card.top[data-card-id=qa-credit-stack-3]')}",'exact selected credit card');
 // AnimatePresence retains the exit DOM for its 160ms transition. Wait for
 // *both* a correctly focused card and palette dismissal before asserting.
 await waitFor("function(){return !document.querySelector('.command-palette')}",'credit command palette exit completes');
 assert(await c.call("function(){return !!document.querySelector('.stack-card.top[data-card-id=qa-credit-stack-3]')&&!document.querySelector('.command-palette')&&!document.querySelector('.card-details-dialog')&&!document.querySelector('.contextual-quick-modal')}"),'credit result opens its precise selected card without exposing vault');
 await screenshot('command-exact-credit-card-selection');
 await ctrlK();await setSearch('QA Visa');await activateExactTitle('QA Visa');await press('Enter');
 await waitFor("function(){return !!document.querySelector('.stack-card.top[data-card-id=qa-card]')}",'switch selected card in same credit route');

 console.log('Command Palette QA: exact pending scheduled item is selected without starting completion');
 const scheduledUrl=new URL(baseUrl);scheduledUrl.searchParams.set('page','reports');scheduledUrl.searchParams.set('state','extreme');
 await c.send('Page.navigate',{url:scheduledUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'scheduled command source');
 await ctrlK();await setSearch('Προγραμματισμένη κίνηση 18');await activateExactTitle('Προγραμματισμένη κίνηση 18');await press('Enter');
 await waitFor("function(){return document.activeElement?.dataset.planningRow==='scheduled-extreme-17'}",'visible desktop scheduled entry focused beyond initial pagination');
 assert(await c.call("function(){return !!document.querySelector('.planning-approved-table [data-planning-row=scheduled-extreme-17]')&&!document.querySelector('.contextual-quick-modal')&&!document.querySelector('.quick-modal')}",[]),'named scheduled item is visible in desktop table and does not execute financial activity');
 await screenshot('command-exact-scheduled-item');
 await ctrlK();await setSearch('Προγραμματισμένη κίνηση 15');await activateExactTitle('Προγραμματισμένη κίνηση 15');await press('Enter');
 await waitFor("function(){return document.activeElement?.dataset.planningRow==='scheduled-extreme-14'}",'same-route desktop scheduled item focused');
 await screenshot('command-exact-scheduled-item-same-route');
 await viewport(390,844);
 await c.send('Page.navigate',{url:scheduledUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'mobile scheduled command source');
 await ctrlK();await setSearch('Προγραμματισμένη κίνηση 18');await activateExactTitle('Προγραμματισμένη κίνηση 18');await press('Enter');
 await waitFor("function(){return document.activeElement?.dataset.scheduledId==='scheduled-extreme-17'}",'visible mobile scheduled entry focused beyond pagination');
 assert(await c.call("function(){const row=document.querySelector('.scheduled-row[data-scheduled-id=scheduled-extreme-17]');return Boolean(row&&row.getClientRects().length>0&&!document.querySelector('.contextual-quick-modal'))}"),'named mobile scheduled entry visible without opening completion');
 await noOverflow('focused scheduled mobile route');
 await screenshot('command-exact-scheduled-item-mobile');

 console.log('Command Palette QA: exact transaction result from another reporting month');await viewport(1440,1000);
 const historyUrl=new URL(baseUrl);historyUrl.searchParams.set('page','reports');historyUrl.searchParams.set('state','command-transaction');
 await c.send('Page.navigate',{url:historyUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'historical search source');
 await ctrlK();await setSearch('Crossmonth Lookup Entry');await activateExactTitle('Crossmonth Lookup Entry');await press('Enter');
 await waitFor("function(){return document.querySelector('.transactions-detail-panel')?.textContent?.includes('Crossmonth Lookup Entry')}",'exact historical detail');
 assert(await c.call("function(){return !!document.querySelector('.transactions-approved-table tbody tr[aria-selected=true]')?.textContent?.includes('Crossmonth Lookup Entry')&&!new URL(location.href).searchParams.has('commandTx')}"),'exact historic transaction selected and one-time hint consumed');
 await waitFor("function(){const row=document.activeElement;return row?.dataset.transactionId==='qa-crossmonth-command-event'&&row.dataset.transactionSource==='event'&&row.getClientRects().length>0}",'exact historic transaction receives keyboard focus');
 await screenshot('command-exact-historical-transaction');
 await ctrlK();await setSearch('Crossmonth Lookup Entry');await activateExactTitle('Crossmonth Lookup Entry');await press('Enter');
 await waitFor("function(){return !!document.querySelector('.transactions-approved-table tbody tr[aria-selected=true]')?.textContent?.includes('Crossmonth Lookup Entry')}",'repeat selection on same route');
 await screenshot('command-exact-transaction-same-route');
 console.log('Command Palette QA: exact historical transaction keyboard focus on mobile');
 await viewport(375,812);await c.send('Page.navigate',{url:historyUrl.href});
 await waitFor("function(){return document.querySelector('#main-workspace h1')?.textContent?.includes('Αναφορές')}",'mobile historical search origin');
 await ctrlK();await setSearch('Crossmonth Lookup Entry');await activateExactTitle('Crossmonth Lookup Entry');await press('Enter');
 await waitFor("function(){const row=document.activeElement;return row?.classList.contains('mobile-transaction-row')&&row.dataset.transactionId==='qa-crossmonth-command-event'&&row.dataset.transactionSource==='event'&&row.getClientRects().length>0}",'exact historic mobile transaction receives keyboard focus');
 await waitFor("function(){const row=document.activeElement;const nav=document.querySelector('.mobile-nav');if(!row||!nav)return false;const rect=row.getBoundingClientRect(),bottomNav=nav.getBoundingClientRect();return rect.top>=64&&rect.bottom<=bottomNav.top-6}",'focused mobile transaction clears persistent bottom navigation');
 await noOverflow('exact historic mobile transaction focus');
 await screenshot('command-exact-transaction-focus-mobile');
 await viewport(1440,1000);
 console.log('Command Palette QA: exact account management without changing named Quick Entry');
 await resetPalette();await setSearch('piraeus-payroll');await activateOption('Διαχείριση ·');await press('Enter');
 await waitFor("function(){return document.activeElement?.dataset.accountId==='piraeus-payroll'&&document.querySelector('#settings-tab-accounts')?.getAttribute('aria-selected')==='true'}",'payroll account focused in Settings');
 assert(!(await c.call("function(){return Boolean(document.querySelector('.quick-modal,.contextual-quick-modal'))}")),'account lookup does not start a finance write or Quick Entry');
 assert(await c.call("function(){return getComputedStyle(document.activeElement).outlineStyle==='solid'}"),'focused account shows a visible focus outline');
 await screenshot('command-exact-account-management');
 await ctrlK();await setSearch('piraeus-savings');await activateOption('Διαχείριση ·');await press('Enter');
 await waitFor("function(){return document.activeElement?.dataset.accountId==='piraeus-savings'}",'different same-route account focused');
 assert(!(await c.call("function(){return Boolean(document.querySelector('.quick-modal,.contextual-quick-modal'))}")),'repeated account selection does not launch an editor');
 await screenshot('command-exact-account-same-route');

 console.log('Command Palette QA: navigation, no-results and recents');await resetPalette();await setSearch('Ρυθμίσεις');await activateExactTitle('Ρυθμίσεις');await press('Enter');await waitFor("function(){return (document.querySelector('#main-workspace h1')?.textContent||'').trim()==='Ρυθμίσεις'}",'settings navigation');await clickAria('Αναζήτηση και εντολές');await waitFor("function(){const input=document.querySelector('[data-command-input=\"true\"]');return Boolean(document.querySelector('.command-palette')&&input&&document.activeElement===input)}",'command palette after settings navigation');await sleep(220);
 await waitFor("function(){const first=document.querySelector('#command-results [role=option] .command-result-copy b')?.textContent?.trim();const raw=sessionStorage.getItem('myfinhub-command-recents-v1');const recents=raw?JSON.parse(raw):[];return first==='Ρυθμίσεις'&&recents[0]==='navigate:settings'}",'exact recent Settings navigation promoted on empty palette');await setSearch('zzzz-no-result-qa');await waitFor("function(){return Boolean(document.querySelector('.command-empty'))}",'no-results state');await escape();

 console.log('Command Palette QA: global Quick Entry shortcut and one-step action remain direct');await navigate('dashboard');await ctrlShiftSpace();assert(!(await c.call("function(){return Boolean(document.querySelector('.command-palette'))}")),'Ctrl+Shift+Space opens Quick Entry without command palette');assert(await c.call(`function(){return Boolean(document.querySelector('.quick-modal input[data-autofocus="true"],.quick-modal input:not([type="hidden"])'))}`),'shortcut-opened Quick Entry exposes an editable control');await escape();await waitFor("function(){return !document.querySelector('.quick-modal')}",'Quick Entry closes with Escape');await clickAria('Γρήγορη προσθήκη');await waitFor("function(){return Boolean(document.querySelector('.quick-modal,.contextual-quick-modal'))}",'direct desktop Quick Add modal');assert(!(await c.call("function(){return Boolean(document.querySelector('.command-palette'))}")),'direct Quick Add does not open palette');await escape();

 console.log('Command Palette QA: mobile trigger, layout and targets');await navigate('loans',375,812);await clickAria('Αναζήτηση και εντολές');await waitFor("function(){return Boolean(document.querySelector('.command-palette'))}",'mobile command palette');await noOverflow('mobile command palette');await touchTargets('mobile command palette');await setSearch('Νίκος');assert((await paletteText()).includes('Νίκος'),'mobile search works without hardware keyboard');await screenshot('command-palette-mobile');await escape();await navigate('reports',320,700);await clickAria('Αναζήτηση και εντολές');await waitFor("function(){return Boolean(document.querySelector('.command-palette'))}",'narrow command palette');await noOverflow('narrow command palette');await touchTargets('narrow command palette');
 assert(runtimeErrors.length===0,`runtime exceptions: ${runtimeErrors.join(' | ')}`);assert(failedRequests.length===0,`network loading failures: ${failedRequests.join(' | ')}`);c.close();console.log('Unified search and command palette rendered QA passed.');
}finally{child.kill('SIGTERM')}
