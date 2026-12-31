import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

// Diagnostic only: a fresh synthetic QA navigation after the scored audits.
// This profile is not a Lighthouse sample or a replacement for any gate.
const baseUrl=process.env.MYFINHUB_PERF_URL||'http://127.0.0.1:4173/qa.html';
const fixture=process.env.MYFINHUB_CPU_FIXTURE||'normal';
const motion=process.env.MYFINHUB_CPU_MOTION||'reduced';
if(!['normal','extreme'].includes(fixture)||!['full','reduced'].includes(motion))throw new Error('Unsupported CPU diagnostic case.');
const url=new URL(baseUrl);
url.search=new URLSearchParams({page:'dashboard',...(fixture==='extreme'?{state:'extreme'}:{}),...(motion==='reduced'?{motion:'reduced'}:{})}).toString();
if(url.protocol!=='http:'||url.hostname!=='127.0.0.1')throw new Error('CPU profiling requires the isolated loopback QA fixture.');
const evidenceDir=process.env.MYFINHUB_PERF_EVIDENCE_DIR||'/tmp/myfinhub-performance';
const chrome=execFileSync('bash',['-lc','command -v google-chrome || command -v chromium || command -v chromium-browser'],{encoding:'utf8'}).trim();
const profileDir=mkdtempSync(join(tmpdir(),'myfinhub-dashboard-cpu-'));
const child=spawn(chrome,['--headless=new','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',`--user-data-dir=${profileDir}`,'--no-sandbox','--no-proxy-server','--disable-gpu','--disable-dev-shm-usage','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let socket;let id=0;const pending=new Map();
function send(method,params={}){
  const requestId=++id;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(requestId);reject(new Error(`CDP timeout: ${method}`))},10000);
    pending.set(requestId,{resolve,reject,timer});
    socket.send(JSON.stringify({id:requestId,method,params}));
  });
}
try{
  let port;
  for(let i=0;i<100;i++){try{port=Number(readFileSync(join(profileDir,'DevToolsActivePort'),'utf8').split('\n')[0]);if(port)break}catch{}await sleep(100)}
  if(!port)throw new Error('CPU profiler Chrome did not start.');
  const response=await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error(`CPU profiler target creation failed: ${response.status}`);
  const target=await response.json();socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('CPU profiler socket timeout')),10000);socket.onopen=()=>{clearTimeout(timer);resolve()};socket.onerror=()=>{clearTimeout(timer);reject(new Error('CPU profiler socket error'))}});
  socket.onmessage=event=>{const message=JSON.parse(event.data);const request=pending.get(message.id);if(!request)return;pending.delete(message.id);clearTimeout(request.timer);message.error?request.reject(new Error(message.error.message)):request.resolve(message.result)};
  await send('Page.enable');await send('Runtime.enable');await send('Profiler.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:motion==='reduced'?'reduce':'no-preference'}]});
  await send('Emulation.setCPUThrottlingRate',{rate:4});
  await send('Profiler.start');const navigation=await send('Page.navigate',{url:url.href});if(navigation.errorText)throw new Error(navigation.errorText);
  let ready=false;
  for(let i=0;i<100;i++){
    const result=await send('Runtime.evaluate',{expression:"Boolean(document.querySelector('[data-approved-dashboard]'))",returnByValue:true});
    if(result.result?.value===true){ready=true;break}await sleep(100);
  }
  await sleep(1000);
  const observed=(await send('Runtime.evaluate',{expression:"JSON.stringify({href:location.href,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,heading:document.querySelector('#main-workspace h1')?.textContent})",returnByValue:true})).result?.value;
  const proof=JSON.parse(observed||'null');
  if(!proof||proof.href!==url.href||proof.reduced!==(motion==='reduced'))throw new Error('CPU diagnostic case did not match requested fixture/motion.');
  const {profile}=await send('Profiler.stop');
  const maps=new Map();
  function original(frame){
    if(!frame.url.startsWith(url.origin+'/assets/'))return null;
    const asset=basename(new URL(frame.url).pathname);
    if(!maps.has(asset)){
      try{maps.set(asset,new SourceMap(JSON.parse(readFileSync(join('.performance-dist','assets',asset+'.map'),'utf8'))))}catch{maps.set(asset,null)}
    }
    const entry=maps.get(asset)?.findEntry(frame.lineNumber,frame.columnNumber);
    return entry?.originalSource?{source:entry.originalSource,line:entry.originalLine+1,column:entry.originalColumn+1,name:entry.name}:null;
  }
  const selfUs=new Map();
  for(let i=0;i<(profile.samples??[]).length;i++){const nodeId=profile.samples[i];selfUs.set(nodeId,(selfUs.get(nodeId)??0)+(profile.timeDeltas?.[i]??0))}
  const frames=profile.nodes.map(node=>({id:node.id,frame:node.callFrame,original:original(node.callFrame),selfMs:(selfUs.get(node.id)??0)/1000}));
  const hottest=frames.filter(frame=>frame.selfMs>0).sort((a,b)=>b.selfMs-a.selfMs).slice(0,40);
  mkdirSync(evidenceDir,{recursive:true});
  writeFileSync(join(evidenceDir,`mobile-dashboard-${fixture}-${motion}-cpu.json`),JSON.stringify({url:url.href,fixture,motion,observed:proof,ready,cpuThrottle:4,profile,frames,hottest}));
  console.log(`Dashboard CPU diagnostic: ready=${ready}; ${profile.samples?.length??0} samples; ${frames.filter(frame=>frame.original).length} mapped frames.`);
  if(!ready||!frames.some(frame=>frame.original))throw new Error('CPU diagnostic incomplete; raw evidence retained.');
}finally{
  for(const request of pending.values()){clearTimeout(request.timer);request.reject(new Error('CPU profiler closed'))}pending.clear();
  socket?.close();
  if(child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(2000)]);if(child.exitCode===null)child.kill('SIGKILL')}
  rmSync(profileDir,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
