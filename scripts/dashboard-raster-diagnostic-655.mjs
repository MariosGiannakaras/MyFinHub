// Temporary #655 diagnosis only. No routine/release acceptance receipt.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertDashboardChartsInPng, dashboardChartPaint, validDashboardChartPixels, waitForStableDashboardCharts } from './visual-evidence-store.mjs';

const selectors=[['summary','.summary-donut .recharts-surface'],['flow','.approved-bar-wrap .recharts-surface'],['category','.approved-category-donut .recharts-surface']];
const settle=async c=>c.call("async function(){await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return true}");
const top=async c=>{await c.call("function(){window.scrollTo({top:0,left:0,behavior:'instant'});return true}");await settle(c)};
function browserLayout(selectors){
  const rect=node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
  const charts=selectors.map(([group,selector])=>{
    const node=document.querySelector(selector);
    if(!node)throw Error('Missing chart '+group);
    const parents=[];
    for(let el=node;el;el=el.parentElement){
      const s=getComputedStyle(el);
      parents.push({tag:el.tagName,classes:typeof el.className==='string'?el.className:el.className?.baseVal,rect:rect(el),opacity:s.opacity,visibility:s.visibility,display:s.display,transform:s.transform,contain:s.contain,contentVisibility:s.contentVisibility,overflowX:s.overflowX,overflowY:s.overflowY,scrollTop:el.scrollTop,scrollLeft:el.scrollLeft,animation:s.animationName});
    }
    return {group,rect:rect(node),documentRect:rect(node).map((v,i)=>v+(i===0?scrollX:i===1?scrollY:0)),parents};
  });
  return {viewport:{width:innerWidth,height:innerHeight},visualViewport:{width:visualViewport.width,height:visualViewport.height,offsetTop:visualViewport.offsetTop,pageTop:visualViewport.pageTop,scale:visualViewport.scale},scroll:{x:scrollX,y:scrollY},document:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight},theme:document.documentElement.dataset.theme,motion:matchMedia('(prefers-reduced-motion: reduce)').matches?'reduce':'no-preference',charts};
}
function pngSize(bytes){
  if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid diagnostic PNG');
  return {width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
}
export async function diagnoseDashboardRaster(c,{width,height,theme,phase,context}){
  if(!['natural','static'].includes(phase))throw Error('Invalid diagnostic phase');
  const dir=resolve(context.evidenceRoot,'dashboard-raster-diagnostic',width+'x'+height+'-'+theme,phase);
  mkdirSync(dir,{recursive:true});
  const geometry=await waitForStableDashboardCharts(c,'diagnostic settled charts');
  const rows=[];
  const persist=()=>writeFileSync(resolve(dir,'diagnostic.json'),JSON.stringify({kind:'diagnostic-only-no-acceptance',source:context.source,viewport:{width,height},theme,phase,geometry,rows},null,2)+'\n');
  const layout=()=>c.call(browserLayout.toString(),[selectors]);
  const sample=async(name,args,space='document',group='all')=>{
    const before=await layout();
    const metrics=await c.send('Page.getLayoutMetrics');
    const beforeGeometry=await c.call(dashboardChartPaint.toString());
    const shot=await c.send('Page.captureScreenshot',{format:'png',...args});
    const bytes=Buffer.from(shot.data,'base64');
    writeFileSync(resolve(dir,name+'.png'),bytes);
    const after=await layout();
    const pixels=await c.call(assertDashboardChartsInPng.toString(),[shot.data,space,group]);
    const afterGeometry=await c.call(dashboardChartPaint.toString());
    const row={name,group,space,options:args,before,after,metrics,dimensions:pngSize(bytes),sha256:createHash('sha256').update(bytes).digest('hex'),geometryUnchanged:JSON.stringify(beforeGeometry)===JSON.stringify(afterGeometry),chartDocumentRectsUnchanged:JSON.stringify(before.charts.map(x=>x.documentRect))===JSON.stringify(after.charts.map(x=>x.documentRect)),pixels,complete:group==='all'?validDashboardChartPixels(pixels,geometry):null};
    rows.push(row);persist();
    console.log('Dashboard raster diagnostic '+width+' '+theme+' '+phase+' '+name+': '+JSON.stringify({pixels,complete:row.complete,dimensions:row.dimensions,geometryUnchanged:row.geometryUnchanged,scroll:before.scroll,viewport:before.viewport}));
    return row;
  };
  const fullOptions=async()=>{
    const m=await c.send('Page.getLayoutMetrics'),s=m.cssContentSize||m.contentSize;
    if(s.width>width+2||s.height>16000)throw Error('Unexpected diagnostic document size');
    return {captureBeyondViewport:true,clip:{x:0,y:0,width:Math.ceil(s.width),height:Math.ceil(s.height),scale:1}};
  };
  await top(c);
  const original=await layout();
  if(original.viewport.width!==width||original.viewport.height!==height||original.theme!==theme||original.motion!==(phase==='natural'?'no-preference':'reduce'))throw Error('Unexpected diagnostic fixture context');
  await sample('01-top-full',await fullOptions());
  for(const [group,selector] of selectors){
    await c.call("async function(selector){const node=document.querySelector(selector);node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return true}",[selector]);
    await sample('02-visible-'+group,{captureBeyondViewport:false},'viewport',group);
  }
  await sample('03-scrolled-full',await fullOptions());
  await top(c);
  await sample('04-warmed-top-full',await fullOptions());
  if(phase==='static'){
    // Compare compositor preparation without changing visibility or chart data.
    // Diagnostic only; a candidate method requires separate review and gates.
    for(const [name,rule] of [['05-composite-hint','will-change:transform'],['06-composite-transform','transform:translateZ(0)']]){
      await c.call("async function(rule){const style=document.createElement('style');style.id='qa-dashboard-raster-diagnostic';style.textContent='.dashboard-approved :is(.summary-donut,.approved-bar-wrap,.approved-category-donut) .recharts-surface{'+rule+'}';document.head.append(style);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);return true}",[rule]);
      try{await sample(name,await fullOptions())}
      finally{await c.call("function(){document.getElementById('qa-dashboard-raster-diagnostic').remove();return true}");await settle(c)}
    }
    // A tall viewport is a diagnostic comparison only; never label it as
    // an exact original responsive viewport or use it as acceptance.
    const options=await fullOptions();
    await c.send('Emulation.setDeviceMetricsOverride',{width,height:options.clip.height,deviceScaleFactor:1,mobile:false});
    try{
      await top(c);
      await waitForStableDashboardCharts(c,'expanded diagnostic viewport');
      await sample('07-expanded-viewport',{captureBeyondViewport:false},'viewport');
    }finally{
      await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await top(c);
    }
    await sample('08-restored-top-full',await fullOptions());
  }
  await top(c);
  persist();
}
