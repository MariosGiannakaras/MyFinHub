import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

const repositoryRoot=process.cwd();
const packageVersion=JSON.parse(readFileSync(resolve(repositoryRoot,'package.json'),'utf8')).version;
const gitValue=(...args)=>{try{return execFileSync('git',args,{encoding:'utf8'}).trim()}catch{return ''}};
const sanitize=value=>value.replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'')||'capture';

/**
 * Final 216-image screenshot artifacts are strictly synthetic UI/QA evidence.
 * Never follow RHEOMIQ_QA_URL to a hosted app, an authenticated local API,
 * a credentialed URL, or a URL that may contain private finance query data.
 */
export function assertSyntheticVisualQaUrl(value){
  let parsed;
  try{parsed=new URL(value)}catch{throw new Error('Final screenshots require a local synthetic QA URL.')}
  if(parsed.protocol!=='http:'||parsed.hostname!=='127.0.0.1'||!parsed.port||
    parsed.pathname!=='/qa.html'||parsed.search||parsed.hash||
    parsed.username||parsed.password){
    throw new Error('Final screenshots require the loopback synthetic /qa.html page.');
  }
  return parsed.href;
}

export function visualEvidenceContext(date=new Date()){
  const appVersion=(process.env.MYFINHUB_QA_APP_VERSION||`v${packageVersion}`).trim();
  if(!/^v\d+\.\d+(?:\.\d+)?(?:[-+][A-Za-z0-9.-]+)?$/.test(appVersion))throw new Error(`Invalid visual QA app version: ${appVersion}`);
  const timeZone=process.env.MYFINHUB_QA_TIME_ZONE||'Europe/Athens';
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
  const timestamp=`${parts.year}-${parts.month}-${parts.day}_${parts.hour}${parts.minute}${parts.second}`;
  const sourceSha=(gitValue('rev-parse','HEAD')||process.env.GITHUB_SHA||'local').trim();
  const shortSha=sourceSha==='local'?'local':sourceSha.slice(0,8);
  const sourceBranch=(process.env.GITHUB_HEAD_REF||process.env.GITHUB_REF_NAME||gitValue('rev-parse','--abbrev-ref','HEAD')||'local').trim();
  const evidenceRoot=resolve(repositoryRoot,process.env.MYFINHUB_UX_EVIDENCE_ROOT||'.qa-artifacts/visual');
  const source={sha:sourceSha,shortSha,branch:sourceBranch};
  if(process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_EVENT_PATH){
    const pr=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')).pull_request;
    if(!/^[a-f0-9]{40}$/.test(pr?.head?.sha||'')||!/^[a-f0-9]{40}$/.test(pr?.base?.sha||''))throw new Error('Missing immutable PR visual evidence provenance.');
    source.pullRequestHead=pr.head.sha;source.pullRequestBase=pr.base.sha;
  }
  return {repositoryRoot,appVersion,timeZone,timestamp,generatedAt:date.toISOString(),sourceSha,shortSha,sourceBranch,source,evidenceRoot};
}

export function prepareSuiteEvidence(key){
  const dir=resolve('/tmp/myfinhub-visual-evidence',sanitize(key));
  rmSync(dir,{recursive:true,force:true});
  mkdirSync(dir,{recursive:true});
  return dir;
}

function pngFiles(root){
  if(!existsSync(root))return [];
  const files=[];
  const visit=dir=>{for(const name of readdirSync(dir)){const path=resolve(dir,name);const stat=statSync(path);if(stat.isDirectory())visit(path);else if(stat.isFile()&&name.toLowerCase().endsWith('.png'))files.push(path)}};
  visit(root);return files.sort();
}

export function persistSuiteEvidence({key,surface,evidenceDirs,traceEvidence,context=visualEvidenceContext()}){
  const sources=evidenceDirs.filter(Boolean).filter(existsSync);
  const captures=sources.flatMap((dir,index)=>pngFiles(dir).map(file=>({dir,file,index})));
  if(!captures.length)return 0;
  const targetDir=resolve(context.evidenceRoot,sanitize(surface));mkdirSync(targetDir,{recursive:true});
  const marker=`__qa-${sanitize(key)}__`;
  for(const name of readdirSync(targetDir))if(name.includes(marker)&&(name.endsWith('.png')||name===`qa-${sanitize(key)}.json`))rmSync(resolve(targetDir,name),{force:true});
  const outputs=[],checksums={},dimensions={};
  for(const capture of captures){
    const sourceName=sanitize(relative(capture.dir,capture.file).replace(/\.png$/i,''));
    const fileName=`${context.appVersion}__${context.timestamp}${marker}${capture.index?`source-${capture.index}__`:''}${sourceName}.png`;
    const target=resolve(targetDir,fileName);
    const output=relative(context.repositoryRoot,target).replaceAll('\\','/');
    if(outputs.includes(output))throw new Error('Duplicate normalized QA capture path: '+key);
    copyFileSync(capture.file,target);
    outputs.push(output);checksums[output]=createHash('sha256').update(readFileSync(target)).digest('hex');
    dimensions[output]=pngDimensions(readFileSync(target));
  }
  const traceFile=traceEvidence==='natural-overlay-motion'&&sources.map(dir=>resolve(dir,'natural-overlay-motion.json')).find(existsSync);
  const motionTrace=traceFile?validateMotionTrace(readManifest(traceFile)):undefined;
  writeFileSync(resolve(targetDir,`qa-${sanitize(key)}.json`),`${JSON.stringify({schemaVersion:2,layout:'surface-first-latest-only',appVersion:context.appVersion,suite:key,surface,generatedAt:context.generatedAt,timeZone:context.timeZone,source:context.source??{sha:context.sourceSha,shortSha:context.shortSha,branch:context.sourceBranch},screenshots:outputs,checksums,dimensions,motionTrace},null,2)}\n`);
  return outputs.length;
}

function pngDimensions(bytes){
  if(bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||
    bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR')throw new Error('Invalid PNG capture header.');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  if(!width||!height)throw new Error('Empty PNG capture dimensions.');
  return {width,height};
}
const requireEvidence=(ok,message)=>{if(!ok)throw new Error('Routine evidence: '+message)};
const sameSource=(actual,expected)=>actual?.sha===expected.sha&&
  (!expected.pullRequestHead||actual.pullRequestHead===expected.pullRequestHead&&actual.pullRequestBase===expected.pullRequestBase);
const safePath=value=>typeof value==='string'&&value.length>0&&!isAbsolute(value)&&!value.includes('\\')&&value.split('/').every(part=>part&&part!=='.'&&part!=='..');
const readManifest=path=>JSON.parse(readFileSync(path,'utf8'));

function validateMotionTrace(rows){
  requireEvidence(Array.isArray(rows)&&rows.length===2,'missing natural overlay motion trace');
  const seen=new Set();
  return rows.map(row=>{
    requireEvidence(['no-preference','reduce'].includes(row?.preference)&&!seen.has(row.preference)&&
      Number.isFinite(row.at)&&row.at>=0&&typeof row.exitPresent==='boolean'&&row.settled===true&&
      (row.exitPresent?Number.isFinite(row.opacity)&&row.opacity>=0&&row.opacity<=1:row.opacity===null),'invalid natural overlay motion trace');
    seen.add(row.preference);
    return {preference:row.preference,at:row.at,exitPresent:row.exitPresent,opacity:row.opacity,settled:true};
  });
}
function inside(root,path){
  const rel=relative(root,path);
  return Boolean(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('../')&&!rel.startsWith('..\\'));
}
function evidenceSource(context){
  const source=context.source??{sha:context.sourceSha};
  requireEvidence(/^[a-f0-9]{40,64}$/.test(source.sha),'missing exact checkout identity');
  return source;
}
function addCapture(root,seen,path,checksum,dimensions){
  requireEvidence(inside(root,path)&&!seen.has(path),'outside or duplicate capture path');
  requireEvidence(existsSync(path)&&statSync(path).isFile(),'missing PNG');
  requireEvidence(realpathSync(path)===path&&inside(realpathSync(root),realpathSync(path)),'symlinked or outside capture');
  const bytes=readFileSync(path),actual=pngDimensions(bytes);
  requireEvidence(/^[a-f0-9]{64}$/.test(checksum)&&createHash('sha256').update(bytes).digest('hex')===checksum,'PNG checksum mismatch');
  requireEvidence(dimensions?.width===actual.width&&dimensions?.height===actual.height,'PNG dimensions mismatch');
  seen.add(path);
}
// Routine captures retain their independently verified live motion and geometry.
export const requiresRoutineTablePixelProof=(page,width)=>width>680&&(page==='transactions'||page==='recurring');

// Recharts uses JS-driven SVG geometry animation, not CSS collection
// animations. A nonempty path can still be a partially drawn donut.
// The revealed synthetic Dashboard fixture has two positive summary
// sectors and positive category rows. Sample the configured annulus
// mid-radii (21–31 and 45–67 CSS/SVG units) across the entire circle.
export function dashboardChartPaint(){
  const visibleShape=node=>{try{const box=node.getBBox();return box.width>2&&box.height>2}catch{return false}};
  const samples=144;
  const ring=(selector,radius,expected)=>{
    const svg=document.querySelector(selector);
    const paths=[...svg?.querySelectorAll('path.recharts-sector')??[]].filter(visibleShape);
    let covered=0;
    if(svg&&paths.length){
      const view=svg.viewBox.baseVal,transform=svg.getScreenCTM();
      const inverses=paths.map(path=>path.getScreenCTM()?.inverse());
      if(view.width>0&&view.height>0&&transform&&inverses.every(Boolean)){
        for(let i=0;i<samples;i++){
          const angle=(i+.5)*2*Math.PI/samples;
          const screen=new DOMPoint(view.x+view.width/2+radius*Math.cos(angle),view.y+view.height/2+radius*Math.sin(angle)).matrixTransform(transform);
          if(paths.some((path,j)=>path.isPointInFill(screen.matrixTransform(inverses[j]))))covered++;
        }
      }
    }
    return {expected,sectors:paths.length,samples,covered};
  };
  const summary=ring('.summary-donut .recharts-surface',26,2);
  const category=ring('.approved-category-donut .recharts-surface',56,document.querySelectorAll('.approved-category-table .category-table-row').length);
  const flow=[...document.querySelectorAll('.approved-bar-wrap .recharts-rectangle')].filter(visibleShape);
  const signature=[...document.querySelectorAll('.summary-donut path.recharts-sector,.approved-category-donut path.recharts-sector,.approved-bar-wrap .recharts-rectangle')].filter(visibleShape).map(node=>{const box=node.getBBox();return [node.getAttribute('d'),box.x,box.y,box.width,box.height]});
  return {summary,category,flowShapes:flow.length,signature};
}

export async function waitForStableDashboardCharts(c,label='painted desktop Dashboard charts'){
  let previous='',stable=0,last=null;
  for(let i=0;i<120;i++){
    last=await c.call(dashboardChartPaint.toString());
    if(validDashboardChartPaint(last)&&Array.isArray(last.signature)&&last.signature.length>0){
      const signature=JSON.stringify(last.signature);
      stable=signature===previous?stable+1:1;
      previous=signature;
      if(stable>=3)return {summary:last.summary,category:last.category,flowShapes:last.flowShapes,stableSamples:stable};
    }else{previous='';stable=0}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('Timed out waiting for '+label+': '+JSON.stringify(last&&{summary:last.summary,category:last.category,flowShapes:last.flowShapes,stable}));
}

// The standard revealed Dashboard fixture has two positive summary slices
// and multiple positive category slices. The live browser samples complete
// annuli, while the verifier rejects missing/partial receipt metadata.
export function validDashboardChartPaint(proof){
  const ring=value=>Number.isInteger(value?.expected)&&value.expected>=2&&value.sectors===value.expected&&value.samples===144&&value.covered===value.samples;
  return ring(proof?.summary)&&proof.summary.expected===2&&ring(proof?.category)&&Number.isInteger(proof.flowShapes)&&proof.flowShapes>0;
}

// Validate the raster itself against the actual filled SVG geometry. A
// settled DOM is insufficient: Chromium's full-document capture can lose
// animated SVG layers. Coordinates are explicit viewport or document pixels.
export async function assertDashboardChartsInPng(encoded,space,group='all'){
  if(!['document','viewport'].includes(space)||!['all','summary','category','flow'].includes(group))throw new Error('Unsupported Dashboard raster probe');
  const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),char=>char.charCodeAt(0))],{type:'image/png'}));
  const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
  const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(bitmap,0,0);bitmap.close();
  const bytes=context.getImageData(0,0,canvas.width,canvas.height).data;
  const colorCanvas=document.createElement('canvas');colorCanvas.width=colorCanvas.height=1;
  const colorContext=colorCanvas.getContext('2d',{willReadFrequently:true});
  const visibleShape=node=>{try{const box=node.getBBox();return box.width>2&&box.height>2}catch{return false}};
  const color=node=>{
    const fill=getComputedStyle(node).fill;
    if(!fill.startsWith('rgb(')&&!fill.startsWith('rgba('))return null;
    colorContext.clearRect(0,0,1,1);colorContext.fillStyle=fill;colorContext.fillRect(0,0,1,1);
    return colorContext.getImageData(0,0,1,1).data;
  };
  const hit=(point,fg)=>{
    if(!fg||fg[3]<250||!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return false;
    const x=Math.floor(point.x+(space==='document'?scrollX:0)),y=Math.floor(point.y+(space==='document'?scrollY:0));
    // A one-pixel tolerance accommodates antialiasing at sector boundaries;
    // never search the panel or legend for an unrelated matching color.
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=canvas.width||yy>=canvas.height)continue;
      const i=(yy*canvas.width+xx)*4;
      if(Math.hypot(bytes[i]-fg[0],bytes[i+1]-fg[1],bytes[i+2]-fg[2])<=48)return true;
    }
    return false;
  };
  const ring=(selector,radius)=>{
    const svg=document.querySelector(selector);
    const paths=[...svg?.querySelectorAll('path.recharts-sector')??[]].filter(visibleShape);
    const samples=144,painted=new Set();let matched=0;
    const matrix=svg?.getScreenCTM(),view=svg?.viewBox.baseVal;
    const inverse=paths.map(path=>path.getScreenCTM()?.inverse()),fills=paths.map(color);
    if(matrix&&view?.width>0&&view.height>0&&inverse.every(Boolean)){
      for(let i=0;i<samples;i++){
        const angle=(i+.5)*2*Math.PI/samples;
        const point=new DOMPoint(view.x+view.width/2+radius*Math.cos(angle),view.y+view.height/2+radius*Math.sin(angle)).matrixTransform(matrix);
        const j=paths.findIndex((path,k)=>path.isPointInFill(point.matrixTransform(inverse[k])));
        if(j>=0&&hit(point,fills[j])){matched++;painted.add(j)}
      }
    }
    return {samples,matched,expected:paths.length,painted:painted.size};
  };
  const flow=()=>{
    const paths=[...document.querySelectorAll('.approved-bar-wrap .recharts-rectangle')].filter(visibleShape);
    let matched=0;
    for(const path of paths){
      const box=path.getBBox(),matrix=path.getScreenCTM();
      const point=matrix?new DOMPoint(box.x+box.width/2,box.y+box.height/2).matrixTransform(matrix):null;
      if(hit(point,color(path)))matched++;
    }
    return {samples:paths.length,matched,expected:paths.length,painted:matched};
  };
  const result={};
  if(group==='all'||group==='summary')result.summary=ring('.summary-donut .recharts-surface',26);
  if(group==='all'||group==='category')result.category=ring('.approved-category-donut .recharts-surface',56);
  if(group==='all'||group==='flow')result.flow=flow();
  return result;
}

export function validDashboardChartPixels(proof,geometry){
  if(!validDashboardChartPaint(geometry))return false;
  const ring=(value,sectors)=>value?.samples===144&&Number.isInteger(value.matched)&&value.matched>=140&&value.matched<=144&&value.expected===sectors&&value.painted===sectors;
  const bars=proof?.flow,count=geometry.flowShapes;
  return ring(proof?.summary,geometry.summary.sectors)&&ring(proof?.category,geometry.category.sectors)&&bars?.samples===count&&bars.expected===count&&bars.painted===count&&bars.matched===count;
}

// Prove normal-motion pixels in the ordinary visible viewport before a
// separate static full-document capture. Center each chart independently
// so tablet stacking and sticky navigation cannot hide part of the proof.
async function captureDashboardViewportChartPixels(c,geometry,expectedPreference){
  const preference=await c.call("function(){return matchMedia('(prefers-reduced-motion: reduce)').matches?'reduce':'no-preference'}");
  if(preference!==expectedPreference)throw new Error('Dashboard viewport chart proof has incorrect motion preference: '+preference);
  const pixels={};
  for(const [group,selector] of [['summary','.summary-donut .recharts-surface'],['flow','.approved-bar-wrap .recharts-surface'],['category','.approved-category-donut .recharts-surface']]){
    await c.call("async function(selector){const node=document.querySelector(selector);if(!node)throw new Error('Missing chart for viewport raster proof');node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return true}",[selector]);
    const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    Object.assign(pixels,await c.call(assertDashboardChartsInPng.toString(),[image.data,'viewport',group]));
  }
  if(!validDashboardChartPixels(pixels,geometry))throw new Error('Dashboard viewport chart pixels missing ('+expectedPreference+'): '+JSON.stringify(pixels));
  return {motionPreference:preference,geometry,pixels};
}

export async function captureNaturalDashboardChartPixels(c,geometry){
  return captureDashboardViewportChartPixels(c,geometry,'no-preference');
}

function dashboardDocumentCaptureState(){
  const selectors=['.summary-donut .recharts-surface','.approved-bar-wrap .recharts-surface','.approved-category-donut .recharts-surface'];
  return {viewport:{width:innerWidth,height:innerHeight},document:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight},scroll:{x:scrollX,y:scrollY},theme:document.documentElement.dataset.theme,motion:matchMedia('(prefers-reduced-motion: reduce)').matches?'reduce':'no-preference',shellRects:[...document.querySelectorAll('.app-shell aside,.app-shell header,.app-shell nav')].filter(node=>node.getBoundingClientRect().width>0).map(node=>{const r=node.getBoundingClientRect();return [r.x+scrollX,r.y+scrollY,r.width,r.height]}),chartRects:selectors.map(selector=>{
    const rect=document.querySelector(selector)?.getBoundingClientRect();
    if(!rect)throw new Error('Missing Dashboard capture chart '+selector);
    return [rect.x+scrollX,rect.y+scrollY,rect.width,rect.height];
  })};
}

// Chromium can change scrollbar/client width and Recharts geometry on the
// first full-document capture. #788 diagnostic proves the top-full -> visible
// viewport chart paints -> scrolled-full -> top-full sequence at 768 and 1440
// in both themes. Preparation captures are not acceptance images. The final
// capture is taken once, at the original viewport and top scroll, and every
// raster/geometry assertion fails closed; no retry or composited image.
export async function captureSettledDashboardFullDocument(c,width,height,diagnosticStrategy=null){
  if(diagnosticStrategy!==null&&!['hint','cdp'].includes(diagnosticStrategy))throw new Error('Invalid diagnostic compositor strategy');
  const readState=()=>c.call(dashboardDocumentCaptureState.toString());
  const top=()=>c.call("async function(){window.scrollTo({top:0,left:0,behavior:'instant'});await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return true}");
  const options=async()=>{
    const metrics=await c.send('Page.getLayoutMetrics'),size=metrics.cssContentSize||metrics.contentSize;
    const capture={width:Math.ceil(size.width),height:Math.ceil(size.height)};
    if(capture.width<1||capture.width>width||capture.height<height||capture.height>16000)throw new Error('Invalid Dashboard full-document capture dimensions '+JSON.stringify(capture));
    return {capture,params:{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,...capture,scale:1}}};
  };
  const requireContext=state=>{
    if(state.viewport.width!==width||state.viewport.height!==height||state.motion!=='reduce')throw new Error('Dashboard static capture changed responsive viewport or OS motion preference');
  };
  await top();
  const original=await readState();requireContext(original);
  if(original.scroll.x!==0||original.scroll.y!==0)throw new Error('Dashboard preparation did not start at document top');
  await waitForStableDashboardCharts(c,'initial static Dashboard geometry');
  const initial=await options();
  // Deterministic compositor/layout preparation, never a failed acceptance
  // assertion retried. Discard these raw bytes before measuring settled layout.
  const preliminaryShot=await c.send('Page.captureScreenshot',initial.params);
  const viewportGeometry=await waitForStableDashboardCharts(c,'prepared static Dashboard geometry');
  const viewportProof=await captureDashboardViewportChartPixels(c,viewportGeometry,'reduce');
  const captureStable=async(requireTop)=>{
    const geometry=await waitForStableDashboardCharts(c,'settled full-document Dashboard geometry');
    const before=await readState();requireContext(before);
    if(requireTop&&(before.scroll.x!==0||before.scroll.y!==0))throw new Error('Dashboard full-document acceptance must start at top');
    const request=await options();
    if(request.capture.width!==width||before.document.width!==width)throw new Error('Dashboard capture preparation did not settle to original viewport width');
    const beforeGeometry=await c.call(dashboardChartPaint.toString());
    const shot=await c.send('Page.captureScreenshot',request.params);
    const stage=requireTop?'top':'scrolled';
    let dimensions,after,afterGeometry,pixels;
    try{
      dimensions=pngDimensions(Buffer.from(shot.data,'base64'));
      if(dimensions.width!==request.capture.width||dimensions.height!==request.capture.height)throw new Error('Dashboard full-document PNG dimensions changed');
      after=await readState();
      pixels=await c.call(assertDashboardChartsInPng.toString(),[shot.data,'document']);
      afterGeometry=await c.call(dashboardChartPaint.toString());
      if(JSON.stringify(before)!==JSON.stringify(after)||JSON.stringify(beforeGeometry)!==JSON.stringify(afterGeometry))throw new Error('Dashboard full-document capture changed settled layout or chart geometry');
      if(!validDashboardChartPixels(pixels,geometry))throw new Error('Dashboard full-document PNG has missing chart pixels: '+JSON.stringify(pixels));
      return {shot,geometry,pixels,capture:request.capture};
    }catch(error){
      // Preserve actual failed pixels for diagnosis, never an acceptance row.
      // This runner is restricted to the synthetic loopback fixture.
      const context=visualEvidenceContext(),dir=resolve(context.evidenceRoot,'dashboard-capture-failure',width+'x'+height+'-'+before.theme);
      mkdirSync(dir,{recursive:true});
      const preliminary=Buffer.from(preliminaryShot.data,'base64'),failed=Buffer.from(shot.data,'base64');
      writeFileSync(resolve(dir,'preparation.png'),preliminary);
      writeFileSync(resolve(dir,stage+'-failed.png'),failed);
      writeFileSync(resolve(dir,stage+'-failure.json'),JSON.stringify({kind:'failed-diagnostic-not-acceptance',source:context.source,stage,initial:initial.capture,original,before,after,beforeGeometry,afterGeometry,dimensions,geometry,pixels,staticViewportPixels:viewportProof.pixels,sha256:{preparation:createHash('sha256').update(preliminary).digest('hex'),failed:createHash('sha256').update(failed).digest('hex')},message:String(error.message||error)},null,2)+'\n');
      throw new Error('Dashboard '+stage+' capture rejected: '+String(error.message||error));
    }
  };
  // The earlier scrolled full-document capture is an experimental warm-up,
  // not a prerequisite for comparing CDP's top capture. Keep all existing
  // routine acceptance checks outside this diagnostic-only branch.
  const scrolled=diagnosticStrategy==='cdp'?null:await captureStable(false);
  await top();
  let accepted;
  if(diagnosticStrategy){
    // Diagnostic-only controlled intervention. No routine acceptance receipt
    // can be issued by the isolated diagnostic runner. A real top-of-document
    // PNG is still required; no stitching, redraw or failed assertion retry.
    const before=await readState(),beforeGeometry=await c.call(dashboardChartPaint.toString());
    const request=await options();
    try{
      if(diagnosticStrategy==='hint'){
        await c.call("async function(){const style=document.createElement('style');style.id='dashboard-capture-diagnostic';style.textContent='.dashboard-approved :is(.summary-donut,.approved-bar-wrap,.approved-category-donut) .recharts-surface{will-change:transform}';document.head.append(style);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return true}");
      }else{
        // CDP's capture viewport override does not change the page's
        // responsive viewport. Verify that contract against the actual app.
        await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false,viewport:{x:0,y:0,width:request.capture.width,height:request.capture.height,scale:1}});
        await c.call("async function(){await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return true}");
      }
      const prepared=await readState(),preparedGeometry=await c.call(dashboardChartPaint.toString());
      if(JSON.stringify(before)!==JSON.stringify(prepared)||JSON.stringify(beforeGeometry)!==JSON.stringify(preparedGeometry)){
        const context=visualEvidenceContext(),dir=resolve(context.evidenceRoot,'dashboard-compositor-geometry',width+'x'+height+'-'+before.theme);
        mkdirSync(dir,{recursive:true});
        writeFileSync(resolve(dir,'geometry.json'),JSON.stringify({kind:'diagnostic-only-no-acceptance',strategy:diagnosticStrategy,source:context.source,before,prepared,beforeGeometry,preparedGeometry},null,2)+'\n');
        throw new Error('Diagnostic compositor preparation changed responsive, shell or chart geometry');
      }
      accepted=await captureStable(true);
      console.log('Diagnostic compositor top raster PASS '+diagnosticStrategy+' '+width+' '+before.theme+' '+JSON.stringify(accepted.pixels));
    }finally{
      if(diagnosticStrategy==='hint')await c.call("function(){document.getElementById('dashboard-capture-diagnostic')?.remove();return true}");
      else await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await top();
    }
  }else{
    accepted=await captureStable(true);
  }
  return {...accepted,preparation:{strategy:'viewport-warm-full-document',diagnosticStrategy,viewport:{width,height},initialCapture:initial.capture,scrolledCapture:scrolled?.capture,capture:accepted.capture,staticViewportPixels:viewportProof.pixels,scrolledPixels:scrolled?.pixels,layoutStable:true,scrollRestored:true}};
}

export function validDashboardCapturePreparation(proof,geometry,viewport,capture){
  const matches=size=>size?.width===capture?.width&&size?.height===capture?.height;
  return proof?.strategy==='viewport-warm-full-document'&&!proof.diagnosticStrategy&&proof.viewport?.width===viewport.width&&proof.viewport?.height===viewport.height&&
    Number.isInteger(proof.initialCapture?.width)&&proof.initialCapture.width>0&&proof.initialCapture.width<=viewport.width&&
    Number.isInteger(proof.initialCapture?.height)&&proof.initialCapture.height>=viewport.height&&proof.initialCapture.height<=16000&&
    capture?.width===viewport.width&&Number.isInteger(capture.height)&&capture.height>=viewport.height&&capture.height<=16000&&
    matches(proof.capture)&&matches(proof.scrolledCapture)&&proof.layoutStable===true&&proof.scrollRestored===true&&
    validDashboardChartPixels(proof.staticViewportPixels,geometry)&&validDashboardChartPixels(proof.scrolledPixels,geometry);
}

export function verifyFullPageEvidence({context,coverage,matrix='baseline',seen=new Set()}){
  const root=resolve(context.evidenceRoot),source=evidenceSource(context);
  const full=readManifest(resolve(root,'manifest.json'));
  requireEvidence(['baseline','route-theme'].includes(matrix)&&full.matrix===matrix&&full.schemaVersion===2&&sameSource(full.source,source)&&Array.isArray(full.screenshots),'wrong full-page matrix, source or schema');
  const views=matrix==='baseline'?coverage.routeMatrix.requiredViewports.filter(v=>['desktop','mobile'].includes(v.id)):coverage.routeMatrix.requiredViewports;
  const themes=matrix==='baseline'?['observed']:coverage.routeMatrix.themes;
  const expectedCells=new Set(coverage.routeIds.flatMap(page=>views.flatMap(v=>themes.map(theme=>page+'|'+v.id+'|'+v.width+'|'+v.height+'|'+theme))));
  requireEvidence(expectedCells.size>0&&expectedCells.size===coverage.routeIds.length*views.length*themes.length&&
    (matrix==='baseline'?views.length===2:views.length===4&&themes.length===2),'invalid full-page requirements');
  const cells=new Set();
  for(const row of full.screenshots){
    const {mode,width,height}=row.viewport??{};
    const cell=row.page+'|'+mode+'|'+width+'|'+height+'|'+(matrix==='baseline'?'observed':row.theme);
    requireEvidence(expectedCells.has(cell)&&!cells.has(cell),'unexpected or duplicate full-page cell');
    requireEvidence(safePath(row.file)&&row.file.startsWith('visual-qa/'+row.page+'/')&&row.file.endsWith('.png'),'unsafe full-page capture path');
    requireEvidence(['light','dark'].includes(row.theme)&&['reduce','no-preference'].includes(row.motionPreference)&&
      Array.isArray(row.privacyControls)&&row.privacyControls.every(value=>typeof value==='boolean')&&
      row.fixture?.path==='/qa.html'&&row.fixture.page===row.page&&row.fixture.visual===true&&
      row.observedViewport?.width===width&&row.observedViewport?.height===height&&row.truncated===false,'missing or incorrect observed capture context');
    const paint=row.collectionPaint;
    requireEvidence(Number.isInteger(paint?.nodes)&&paint.nodes>=0&&paint.pending===0&&paint.faded===0&&
      paint.workspacePainted===true&&paint.pendingImages===0,'missing or unsettled collection paint proof');
    if(row.page==='dashboard'&&width>680){
      requireEvidence(validDashboardChartPaint(row.dashboardChartPaint)&&row.dashboardChartPaint.stableSamples===3,'missing or incomplete Dashboard chart paint proof');
      requireEvidence(row.motionPreference==='reduce'&&validDashboardChartPixels(row.dashboardChartPixels,row.dashboardChartPaint),'missing or incomplete Dashboard full-document raster proof');
      requireEvidence(validDashboardCapturePreparation(row.dashboardCapturePreparation,row.dashboardChartPaint,row.viewport,row.capture),'missing or incomplete Dashboard capture preparation proof');
      const natural=row.dashboardNaturalCharts;
      requireEvidence(natural?.motionPreference==='no-preference'&&natural.geometry?.stableSamples===3&&validDashboardChartPixels(natural.pixels,natural.geometry),'missing or incomplete Dashboard natural-motion raster proof');
    }
    if(requiresRoutineTablePixelProof(row.page,width)){
      const proof=row.rowPixelProof;
      requireEvidence(Number.isInteger(proof?.count)&&proof.count>=2&&Array.isArray(proof.failures)&&
        proof.failures.length===0&&(proof.representation==='table'||row.page==='recurring'&&proof.representation==='cards'),
        'missing or failed routine table pixel proof');
    }
    addCapture(root,seen,resolve(root,row.file.slice('visual-qa/'.length)),row.sha256,row.capture);
    cells.add(cell);
  }
  requireEvidence(cells.size===expectedCells.size,'missing full-page '+matrix+' cell');
  return {schemaVersion:1,source,matrix,captures:cells.size,cells:[...cells].sort(),limitations:'Captured route/theme/viewport cells and file integrity only; not task, interaction or professional visual acceptance.'};
}

// Validate the actual generated evidence, not a guessed mapping from a
// filename to a user task. Assertion-only suites are explicitly declared by
// the coordinator. A pass here proves integrity and the requested route matrix,
// NOT that every reachable UI state or professional UX criterion was reviewed.
export function verifyRoutineEvidence({context,suites,coverage,matrix='baseline'}){
  const root=resolve(context.evidenceRoot),seen=new Set(),manifests=[],suiteKeys=new Set();
  const expectedSource=evidenceSource(context);
  for(const item of suites){
    requireEvidence(!suiteKeys.has(item.key),'duplicate registered suite');suiteKeys.add(item.key);
    if(item.evidence==='assertions'){
      manifests.push({key:item.key,kind:'assertions',captures:0,reason:item.evidenceReason});continue;
    }
    if(item.key==='full-page')continue;
    requireEvidence(item.persist!==false,'unknown evidence exception');
    const m=readManifest(resolve(root,sanitize(item.surface),'qa-'+sanitize(item.key)+'.json'));
    requireEvidence(m.schemaVersion===2&&m.suite===item.key&&m.surface===item.surface&&sameSource(m.source,expectedSource),'wrong suite or source identity: '+item.key);
    requireEvidence(Array.isArray(m.screenshots)&&m.screenshots.length>0&&Object.keys(m.checksums??{}).length===m.screenshots.length&&Object.keys(m.dimensions??{}).length===m.screenshots.length,'empty or incomplete manifest: '+item.key);
    for(const file of m.screenshots){
      requireEvidence(safePath(file)&&file.endsWith('.png'),'unsafe focused capture path');
      addCapture(root,seen,resolve(context.repositoryRoot,file),m.checksums[file],m.dimensions[file]);
    }
    const motionTrace=item.traceEvidence==='natural-overlay-motion'?validateMotionTrace(m.motionTrace):undefined;
    manifests.push({key:item.key,kind:'screenshots',captures:m.screenshots.length,motionTrace});
  }
  requireEvidence(suiteKeys.has('full-page'),'missing full-page suite');
  const full=verifyFullPageEvidence({context,coverage,matrix,seen});
  manifests.push({key:'full-page',kind:matrix,captures:full.captures});
  const actual=pngFiles(root);
  requireEvidence(actual.length===seen.size&&actual.every(path=>seen.has(path)),'unlisted PNG or missing manifest capture');
  return {schemaVersion:1,source:expectedSource,suites:manifests,matrix,baselineCells:matrix==='baseline'?full.captures:undefined,routeCells:full.captures,captures:seen.size,limitations:'Integrity and captured route coverage only; focused screenshot names do not prove every UI state, task, or criterion was reviewed.'};
}

// Verify the PNG itself, not only the DOM/computed animation state. A
// full-document Chromium capture can otherwise contain blank table rows
// even though the same exact-head settled viewport evidence is readable.
export async function assertRowsInPng(surface,encoded){
  // Recurring uses a container query, not a viewport-only breakpoint.
  // Both representations are mounted; inspect the actually displayed owner.
  if(surface!=='transactions'&&surface!=='recurring')throw new Error('Unsupported raster proof surface '+surface);
  const visible=node=>Boolean(node?.getClientRects().length&&getComputedStyle(node).visibility==='visible');
  let representation='table';
  let selector='.transactions-approved-table tbody tr[data-transaction-id]';
  if(surface==='recurring'){
    const tableVisible=visible(document.querySelector('.recurring-workspace-table'));
    const cardsVisible=visible(document.querySelector('.mobile-recurring-list'));
    if(tableVisible===cardsVisible)throw new Error('Expected exactly one visible Recurring composition: '+JSON.stringify({tableVisible,cardsVisible}));
    representation=tableVisible?'table':'cards';
    selector=tableVisible?'.recurring-workspace-table tr[data-recurring-status=active]':'.mobile-recurring-list .mobile-recurring-row[data-recurring-status=active]';
  }
  const labelSelector=surface==='transactions'?'.transactions-description-main':'.semantic-list-title b';
  const rows=[...document.querySelectorAll(selector)].filter(row=>row.getClientRects().length);
  const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),char=>char.charCodeAt(0))],{type:'image/png'}));
  const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
  const pixels=canvas.getContext('2d',{willReadFrequently:true});pixels.drawImage(bitmap,0,0);bitmap.close();
  const colorCanvas=document.createElement('canvas');colorCanvas.width=colorCanvas.height=1;
  const colorContext=colorCanvas.getContext('2d',{willReadFrequently:true});
  const failures=[];
  for(const [index,row] of rows.entries()){
    const label=row.querySelector(labelSelector);
    if(!label||!label.textContent?.trim()){failures.push(index+1);continue}
    colorContext.clearRect(0,0,1,1);colorContext.fillStyle=getComputedStyle(label).color;colorContext.fillRect(0,0,1,1);
    const fg=colorContext.getImageData(0,0,1,1).data;
    const range=document.createRange();range.selectNodeContents(label);const bounds=label.getBoundingClientRect();let matched=0;
    for(const rect of range.getClientRects()){
      const left=Math.max(0,Math.floor(Math.max(rect.left,bounds.left)+scrollX));
      const top=Math.max(0,Math.floor(Math.max(rect.top,bounds.top)+scrollY));
      const right=Math.min(canvas.width,Math.ceil(Math.min(rect.right,bounds.right)+scrollX));
      const bottom=Math.min(canvas.height,Math.ceil(Math.min(rect.bottom,bounds.bottom)+scrollY));
      if(right<=left||bottom<=top)continue;
      const data=pixels.getImageData(left,top,right-left,bottom-top).data;
      for(let i=0;i<data.length;i+=4){
        if(Math.hypot(data[i]-fg[0],data[i+1]-fg[1],data[i+2]-fg[2])<=48)matched++;
      }
    }
    if(matched<3)failures.push(index+1);
  }
  return {count:rows.length,failures,representation};
}
