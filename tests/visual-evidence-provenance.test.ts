import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
const require = createRequire(import.meta.url);
const { assertSyntheticVisualQaUrl, verifyRoutineEvidence, verifyFullPageEvidence, waitForStableDashboardCharts } = require('../scripts/visual-evidence-store.mjs') as {assertSyntheticVisualQaUrl:(value:string)=>string;verifyRoutineEvidence:(input:unknown)=>{captures:number;baselineCells:number};verifyFullPageEvidence:(input:unknown)=>{captures:number};waitForStableDashboardCharts:(client:{call:(fn:string)=>Promise<unknown>})=>Promise<unknown>};

const store=readFileSync(new URL('../scripts/visual-evidence-store.mjs',import.meta.url),'utf8');
const workflow=readFileSync(new URL('../.github/workflows/final-visual-qa.yml',import.meta.url),'utf8');
const finalCapture=readFileSync(new URL('../scripts/final-screenshots-qa.mjs',import.meta.url),'utf8');
const routineCapture=readFileSync(new URL('../scripts/ui-ux-visual-evidence-qa.mjs',import.meta.url),'utf8');
const settledPaint={nodes:2,pending:0,faded:0,workspacePainted:true,pendingImages:0};
const settledDashboardCharts={summary:{expected:2,sectors:2,samples:144,covered:144},category:{expected:6,sectors:6,samples:144,covered:144},flowShapes:4,stableSamples:3};
const dashboardPixels={summary:{samples:144,matched:144,expected:2,painted:2},category:{samples:144,matched:143,expected:6,painted:6},flow:{samples:4,matched:4,expected:4,painted:4}};
const dashboardNaturalCharts={motionPreference:'no-preference',geometry:settledDashboardCharts,pixels:dashboardPixels};

describe('visual evidence provenance',()=>{
  it('captures final screenshot evidence only from the isolated loopback synthetic QA route (#649 I22.07)',()=>{
    expect(assertSyntheticVisualQaUrl('http://127.0.0.1:5173/qa.html')).toBe('http://127.0.0.1:5173/qa.html');
    expect(assertSyntheticVisualQaUrl('http://127.0.0.1:4173/qa.html')).toBe('http://127.0.0.1:4173/qa.html');
    for(const url of [
      'https://myfinhub.example/qa.html',
      'http://myfinhub.example/qa.html',
      'http://localhost:5173/qa.html',
      'http://127.0.0.1:5173/',
      'http://127.0.0.1:5173/api/data',
      'http://127.0.0.1:5173/qa.html?access_token=synthetic',
      'http://127.0.0.1:5173/qa.html#secret',
      'http://user:pass@127.0.0.1:5173/qa.html',
      'file:///tmp/qa.html',
      'invalid-url',
    ])expect(()=>assertSyntheticVisualQaUrl(url),url).toThrow(/synthetic|loopback/i);
    expect(finalCapture).toContain('const baseUrl=assertSyntheticVisualQaUrl(');
    expect(finalCapture.indexOf('const baseUrl=assertSyntheticVisualQaUrl(')).toBeLessThan(finalCapture.indexOf('rmSync(evidenceRoot'));
    expect(workflow).toContain('http://127.0.0.1:5173/qa.html');
  });


  it('records the actual checked-out commit before the pull-request merge event SHA',()=>{
    expect(store).toContain("const sourceSha=(gitValue('rev-parse','HEAD')||process.env.GITHUB_SHA||'local').trim()");
    expect(store).not.toContain("const sourceSha=(process.env.GITHUB_SHA||gitValue('rev-parse','HEAD')||'local').trim()");
  });

  it('keeps final screenshots bound to the actual workflow SHA without mutating Git history',()=>{
    expect(workflow).toContain('workflow_call:');
    expect(workflow).toContain('actions/checkout@');
    expect(workflow).toContain('myfinhub-final-screenshots-${{ github.sha }}');
    expect(workflow).toContain('if [ "$COUNT" -ne 216 ]');
    expect(workflow).toContain('actions/upload-artifact@');
    expect(workflow).not.toContain('git push');
    expect(workflow).not.toContain('git commit');
    expect(workflow).not.toContain('contents: write');
  });
});

describe('routine visual evidence integrity',()=>{
  it('requires three consecutive identical complete geometry samples after incomplete and moving rings',async()=>{
    const {stableSamples,...receipt}=settledDashboardCharts;
    expect(stableSamples).toBe(3);
    const a={...receipt,signature:[['first-path',0,0,10,10]]};
    const b={...receipt,signature:[['final-path',0,0,10,10]]};
    const partial={...a,summary:{...a.summary,covered:36}};
    const samples=[a,a,partial,a,b,b,b];
    let reads=0;
    const proof=await waitForStableDashboardCharts({call:async fn=>{
      expect(fn).toContain('path.isPointInFill');
      if(reads>=samples.length)throw new Error('Unexpected extra chart sample');
      return samples[reads++];
    }});
    expect(reads).toBe(samples.length);
    expect(proof).toEqual(settledDashboardCharts);
  });
  it('runs the actual paused collection negative control before switching to static Dashboard capture',()=>{
    const loop=routineCapture.slice(routineCapture.indexOf('  for(const item of viewports)'));
    const control=loop.indexOf('await assertCollectionGuard(page)');
    const staticOverride=loop.indexOf("name:'prefers-reduced-motion',value:'reduce'");
    expect(control).toBeGreaterThan(loop.indexOf('await navigate(page,heading,theme)'));
    expect(staticOverride).toBeGreaterThan(control);
    expect(loop.indexOf('await fullPage(page,item.mode,item.width,item.height,theme,natural)')).toBeGreaterThan(staticOverride);
    expect(routineCapture).toContain('Paused collection negative control requires normal motion before any static capture override');
    expect(routineCapture).toContain('Collection negative control must pass before any full-page capture');
    expect(routineCapture).toContain('blocked.pending<=before.pending||blocked.collectionFaded<=before.collectionFaded');
    expect(routineCapture).toContain('if(restored.nodes!==before.nodes)');
  });
  it('shares the final raster probe and rejects missing or failed routine table pixel receipts',()=>{
    expect(store).toContain('export async function assertRowsInPng');
    expect(store).toContain('Expected exactly one visible Recurring composition');
    expect(store).toContain("representation=tableVisible?'table':'cards'");
    expect(store).toContain('.mobile-recurring-list .mobile-recurring-row[data-recurring-status=active]');
    expect(finalCapture).not.toContain('async function assertRowsInPng');
    expect(finalCapture).toContain('await c.call(assertRowsInPng.toString(),[surface,shot.data])');
    expect(routineCapture).toContain('await c.call(assertRowsInPng.toString(),[page,shot.data])');
    expect(routineCapture).toContain('needsPixelProof=requiresRoutineTablePixelProof(page,width)');
    expect(routineCapture).toContain('rowPixelProof.count<2||rowPixelProof.failures.length');
    const root=mkdtempSync(join(tmpdir(),'myfinhub-table-evidence-'));
    try{
      const evidenceRoot=join(root,'evidence'),source={sha:'a'.repeat(40)};
      const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2kAAAAASUVORK5CYII=','base64');
      const sha=createHash('sha256').update(bytes).digest('hex');
      const views=[{id:'desktop',width:1440,height:1000},{id:'mobile',width:375,height:812}];
      for(const page of ['transactions','recurring']){
        mkdirSync(join(evidenceRoot,page),{recursive:true});
        const screenshots=views.map(({id,width,height})=>({file:'visual-qa/'+page+'/'+id+'.png',page,viewport:{mode:id,width,height},observedViewport:{width,height},fixture:{path:'/qa.html',page,visual:true},truncated:false,capture:{width:1,height:1},theme:'light',motionPreference:'no-preference',privacyControls:[],collectionPaint:settledPaint,sha256:sha,rowPixelProof:id==='desktop'?{count:2,failures:[],representation:'table'}:undefined}));
        for(const row of screenshots)writeFileSync(join(evidenceRoot,row.file.slice('visual-qa/'.length)),bytes);
        const manifest={schemaVersion:2,matrix:'baseline',source,screenshots};
        const path=join(evidenceRoot,'manifest.json'),input={context:{repositoryRoot:root,evidenceRoot,source},coverage:{routeIds:[page],routeMatrix:{requiredViewports:views}}};
        const write=(desktop:object)=>writeFileSync(path,JSON.stringify({...manifest,screenshots:[{...screenshots[0],...desktop},screenshots[1]]}));
        write({});expect(verifyFullPageEvidence(input)).toMatchObject({captures:2});
        // Metadata fixture validates fail-closed receipt handling, not pixels.
        const cardsProof={count:2,failures:[],representation:'cards'};
        write({rowPixelProof:cardsProof});
        if(page==='recurring')expect(verifyFullPageEvidence(input)).toMatchObject({captures:2});
        else expect(()=>verifyFullPageEvidence(input)).toThrow(/routine table pixel proof/);
        for(const bad of [undefined,{count:1,failures:[],representation:'table'},{count:2,failures:[1],representation:'table'},{count:2,failures:null,representation:'table'},{count:2,failures:[]},{count:2,failures:[],representation:'mixed'}]){
          write({rowPixelProof:bad});expect(()=>verifyFullPageEvidence(input)).toThrow(/routine table pixel proof/);
        }
      }
    }finally{rmSync(root,{recursive:true,force:true})}
  });
  it('accepts exact source, image bytes, explicit assertion-only owners and complete baseline; rejects missing, stale, duplicate or unlisted evidence',()=>{
    const root=mkdtempSync(join(tmpdir(),'myfinhub-evidence-'));
    try{
      const evidenceRoot=join(root,'evidence'),source={sha:'a'.repeat(40),pullRequestHead:'b'.repeat(40),pullRequestBase:'c'.repeat(40)};
      mkdirSync(join(evidenceRoot,'dashboard'),{recursive:true});
      const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2kAAAAASUVORK5CYII=','base64');
      const sha=createHash('sha256').update(bytes).digest('hex'),dimensions={width:1,height:1};
      const file='evidence/dashboard/focused.png',focused={schemaVersion:2,suite:'probe',surface:'dashboard',source,screenshots:[file],checksums:{[file]:sha},dimensions:{[file]:dimensions}};
      const full={schemaVersion:2,matrix:'baseline',source,screenshots:['desktop','mobile'].map((mode,index)=>({file:'visual-qa/dashboard/'+mode+'.png',page:'dashboard',viewport:{mode,width:index?375:1440,height:index?812:1000},observedViewport:{width:index?375:1440,height:index?812:1000},fixture:{path:'/qa.html',page:'dashboard',visual:true},truncated:false,capture:dimensions,theme:'light',motionPreference:index?'no-preference':'reduce',privacyControls:[],collectionPaint:settledPaint,dashboardChartPaint:index?undefined:settledDashboardCharts,dashboardChartPixels:index?undefined:dashboardPixels,dashboardNaturalCharts:index?undefined:dashboardNaturalCharts,sha256:sha}))};
      const manifest=join(evidenceRoot,'dashboard','qa-probe.json'),fullPath=join(evidenceRoot,'manifest.json');
      const json=(path:string,data:unknown)=>writeFileSync(path,JSON.stringify(data));
      writeFileSync(join(root,file),bytes);
      for(const row of full.screenshots)writeFileSync(join(evidenceRoot,row.file.slice('visual-qa/'.length)),bytes);
      json(manifest,focused);json(fullPath,full);
      const input={context:{repositoryRoot:root,evidenceRoot,source},suites:[{key:'routing',evidence:'assertions',evidenceReason:'synthetic route assertions',persist:false},{key:'probe',surface:'dashboard'},{key:'full-page',persist:false}],coverage:{routeIds:['dashboard'],routeMatrix:{requiredViewports:[{id:'desktop',width:1440,height:1000},{id:'mobile',width:375,height:812}]}}};
      expect(verifyRoutineEvidence(input)).toMatchObject({captures:3,baselineCells:2});
      const trace=[{preference:'no-preference',at:10,exitPresent:true,opacity:.5,settled:true},{preference:'reduce',at:20,exitPresent:false,opacity:null,settled:true}];
      const traced={...input,suites:input.suites.map(s=>s.key==='probe'?{...s,traceEvidence:'natural-overlay-motion'}:s)};
      expect(()=>verifyRoutineEvidence(traced)).toThrow(/motion trace/);
      json(manifest,{...focused,motionTrace:trace});expect(verifyRoutineEvidence(traced)).toMatchObject({captures:3});
      json(manifest,{...focused,motionTrace:[trace[0],trace[0]]});expect(()=>verifyRoutineEvidence(traced)).toThrow(/motion trace/);
      json(manifest,focused);
      json(fullPath,{...full,screenshots:[{...full.screenshots[0],observedViewport:{width:1000,height:1000}},full.screenshots[1]]});
      expect(()=>verifyRoutineEvidence(input)).toThrow(/observed capture context/);
      for(const paint of [undefined,{...settledPaint,pending:1},{...settledPaint,faded:1},{...settledPaint,workspacePainted:false},{...settledPaint,pendingImages:1},{...settledPaint,nodes:-1}]){
        json(fullPath,{...full,screenshots:[{...full.screenshots[0],collectionPaint:paint},full.screenshots[1]]});
        expect(()=>verifyRoutineEvidence(input)).toThrow(/collection paint proof/);
      }
      for(const chartPaint of [undefined,{...settledDashboardCharts,stableSamples:1},{...settledDashboardCharts,flowShapes:0},{...settledDashboardCharts,summary:{...settledDashboardCharts.summary,covered:36}},{...settledDashboardCharts,category:{...settledDashboardCharts.category,sectors:5}},{...settledDashboardCharts,category:{...settledDashboardCharts.category,samples:0,covered:0}}]){
        json(fullPath,{...full,screenshots:[{...full.screenshots[0],dashboardChartPaint:chartPaint},full.screenshots[1]]});
        expect(()=>verifyRoutineEvidence(input)).toThrow(/Dashboard chart paint proof/);
      }
      for(const chartPixels of [undefined,{...dashboardPixels,summary:{...dashboardPixels.summary,matched:0}},{...dashboardPixels,category:{...dashboardPixels.category,painted:5}},{...dashboardPixels,flow:{...dashboardPixels.flow,matched:3}}]){
        json(fullPath,{...full,screenshots:[{...full.screenshots[0],dashboardChartPixels:chartPixels},full.screenshots[1]]});
        expect(()=>verifyRoutineEvidence(input)).toThrow(/Dashboard full-document raster proof/);
      }
      for(const natural of [undefined,{...dashboardNaturalCharts,motionPreference:'reduce'},{...dashboardNaturalCharts,pixels:{...dashboardPixels,summary:{...dashboardPixels.summary,matched:0}}}]){
        json(fullPath,{...full,screenshots:[{...full.screenshots[0],dashboardNaturalCharts:natural},full.screenshots[1]]});
        expect(()=>verifyRoutineEvidence(input)).toThrow(/Dashboard natural-motion raster proof/);
      }
      json(fullPath,{...full,screenshots:[{...full.screenshots[0],motionPreference:'no-preference'},full.screenshots[1]]});
      expect(()=>verifyRoutineEvidence(input)).toThrow(/Dashboard full-document raster proof/);
      json(fullPath,full);
      expect(routineCapture).toContain('Dashboard raster guard accepted blank PNG');
      expect(routineCapture).toContain('await captureNaturalDashboardChartPixels(c,geometry)');
      expect(finalCapture).toContain("await c.call(assertDashboardChartsInPng.toString(),[shot.data,'document'])");
      expect(store).toContain('path.isPointInFill');
      expect(routineCapture).toContain('Dashboard capture guard accepted an incomplete ring');
      expect(store).toContain('stable>=3');
      expect(finalCapture).toContain("await waitForStableDashboardCharts(c,'final Dashboard painted charts')");
      json(manifest,{...focused,source:{...source,sha:'d'.repeat(40)}});expect(()=>verifyRoutineEvidence(input)).toThrow(/source identity/);
      json(manifest,{...focused,screenshots:[file,file]});expect(()=>verifyRoutineEvidence(input)).toThrow(/incomplete|duplicate/);
      json(manifest,focused);json(fullPath,{...full,screenshots:full.screenshots.slice(0,1)});expect(()=>verifyRoutineEvidence(input)).toThrow(/missing full-page/);
      json(fullPath,full);writeFileSync(join(root,file),Buffer.concat([bytes,Buffer.from('tampered')]));expect(()=>verifyRoutineEvidence(input)).toThrow(/checksum/);
      writeFileSync(join(root,file),bytes);writeFileSync(join(evidenceRoot,'unlisted.png'),bytes);expect(()=>verifyRoutineEvidence(input)).toThrow(/unlisted/);
      rmSync(join(evidenceRoot,'unlisted.png'));rmSync(join(root,file));expect(()=>verifyRoutineEvidence(input)).toThrow(/missing PNG/);
      const views=[{id:'desktop',width:1440,height:1000},{id:'mobile',width:375,height:812},{id:'tablet',width:768,height:1024},{id:'small-mobile',width:320,height:740}],themes=['light','dark'];
      const expanded=views.flatMap(({id,width,height})=>themes.map(theme=>({...full.screenshots[0],file:'visual-qa/dashboard/'+id+'-'+theme+'.png',viewport:{mode:id,width,height},observedViewport:{width,height},theme,motionPreference:width>680?'reduce':'no-preference',dashboardChartPaint:width>680?settledDashboardCharts:undefined,dashboardChartPixels:width>680?dashboardPixels:undefined,dashboardNaturalCharts:width>680?dashboardNaturalCharts:undefined})));
      for(const row of expanded)writeFileSync(join(evidenceRoot,row.file.slice('visual-qa/'.length)),bytes);
      const matrixInput={context:input.context,coverage:{routeIds:['dashboard'],routeMatrix:{requiredViewports:views,themes}},matrix:'route-theme'};
      json(fullPath,{...full,matrix:'route-theme',screenshots:expanded});expect(verifyFullPageEvidence(matrixInput)).toMatchObject({captures:8});
      json(fullPath,{...full,matrix:'route-theme',screenshots:expanded.slice(1)});expect(()=>verifyFullPageEvidence(matrixInput)).toThrow(/missing full-page/);
      json(fullPath,{...full,matrix:'route-theme',screenshots:[...expanded.slice(0,-1),expanded[0]]});expect(()=>verifyFullPageEvidence(matrixInput)).toThrow(/duplicate/);
    }finally{rmSync(root,{recursive:true,force:true})}
  });
});
