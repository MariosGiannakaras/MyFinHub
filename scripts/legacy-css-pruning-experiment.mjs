import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { inventory } from './clean-code-inventory.mjs';
import { loadCssParser } from './clean-code-config-scan.mjs';

// Explicit historically retired Reports/Dashboard names only. This experiment
// never declares arbitrary selectors dead from one fixture's coverage.
const candidates=['report-kpis','useful-report-kpis','report-comparison','account-report-list','savings-report-breakdown','private-report-placeholder','category-icon-list','report-pressure-card','dashboard-grid','lower-grid','chart-panel','pie-layout','quick-panel'];
const git=(args)=>execFileSync('git',args,{maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const readBlob=entry=>decoder.decode(git(['cat-file','blob',entry.oid]));
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const runtimeExtensions=/\.(?:[cm]?[jt]sx?|html|json|svg|webmanifest|vue|svelte|wasm\.js)$/i;
const runtimePath=path=>runtimeExtensions.test(path)&&!path.startsWith('tests/')&&!path.startsWith('scripts/')&&!path.startsWith('docs/')&&!path.startsWith('.github/')&&!path.startsWith('quality/')&&!path.startsWith('visual-qa/');
const tokenMatcher=name=>new RegExp('(^|[^a-zA-Z0-9_-])'+name+'(?=$|[^a-zA-Z0-9_-])');
const conditionals=new Set(['media','supports','container','layer']);

// Only an ordinary positive class selector outside any functional pseudo,
// attribute or quoted string is a sufficient necessary match condition.
// Unknown escapes, nesting and nonconditional ancestors are excluded.
function requiredClass(arm,eligible){
  if(arm.includes('\\')||arm.includes('&'))return null;
  let brackets=0,parens=0,quote='';
  for(let i=0;i<arm.length;i++){
    const ch=arm[i];
    if(quote){if(ch===quote)quote='';continue}
    if(ch==='"'||ch==="'"){quote=ch;continue}
    if(ch==='['){brackets++;continue}
    if(ch===']'){brackets--;if(brackets<0)return null;continue}
    if(brackets)continue;
    if(ch==='('){parens++;continue}
    if(ch===')'){parens--;if(parens<0)return null;continue}
    if(parens||ch!=='.')continue;
    const match=/^\.([a-zA-Z0-9_-]+)/.exec(arm.slice(i));
    if(match&&eligible.has(match[1]))return match[1];
  }
  return null;
}
function ordinaryRule(rule){
  for(let p=rule.parent;p&&p.type!=='root';p=p.parent){
    if(p.type!=='atrule'||!conditionals.has(p.name.toLowerCase()))return false;
  }
  return rule.nodes.every(node=>node.type==='decl'||node.type==='comment');
}
function prune(postcss,source,path,eligible){
  const root=postcss.parse(source,{from:path}),removed=[];
  root.walkRules(rule=>{
    if(!ordinaryRule(rule))return;
    const kept=[];
    for(const arm of rule.selectors){
      const name=requiredClass(arm,eligible);
      if(name)removed.push({className:name,selector:arm,line:rule.source.start.line});
      else kept.push(arm);
    }
    if(!kept.length)rule.remove();
    else if(kept.length!==rule.selectors.length)rule.selectors=kept;
  });
  const result=root.toString();
  postcss.parse(result,{from:path});
  return {result,removed};
}
function selftest(postcss){
  const eligible=new Set(['report-kpis']);
  assert.equal(requiredClass('.panel.report-kpis:hover',eligible),'report-kpis');
  assert.equal(requiredClass('[data-theme="dark"] .report-kpis>div',eligible),'report-kpis');
  assert.equal(requiredClass('.panel:not(.report-kpis)',eligible),null);
  assert.equal(requiredClass('.panel:has(.report-kpis)',eligible),null);
  assert.equal(requiredClass('[class="report-kpis"]',eligible),null);
  assert.equal(requiredClass('.report-kpis-new',eligible),null);
  const fixture='.live,.report-kpis{color:red}@media(max-width:500px){.report-kpis{display:none}.live:not(.report-kpis){color:blue}}@keyframes test{from{opacity:0}}';
  const p=prune(postcss,fixture,'fixture.css',eligible);
  assert.equal(p.removed.length,2);
  assert.ok(p.result.includes('.live{color:red}'));
  assert.ok(p.result.includes('.live:not(.report-kpis){color:blue}'));
  assert.ok(p.result.includes('@keyframes test'));
  assert.equal(prune(postcss,'.report-kpis{color:red}','fixture.css',new Set()).removed.length,0);
}
function measureAssets(){
  const assets=readdirSync('dist/assets').filter(path=>path.endsWith('.css')).sort().map(path=>{
    const bytes=readFileSync('dist/assets/'+path);
    return {path,raw:bytes.length,gzip:gzipSync(bytes).length,sha256:sha256(bytes)};
  });
  assert.ok(assets.length>0,'Missing emitted CSS assets');
  return {assets,totalRaw:assets.reduce((n,x)=>n+x.raw,0),totalGzip:assets.reduce((n,x)=>n+x.gzip,0),eagerRaw:assets.filter(x=>/^index-[^.]+\.css$/.test(x.path)).reduce((n,x)=>n+x.raw,0)};
}
function main(){
  const [mode,out]=process.argv.slice(2);
  assert.ok(out&&['measure','candidate'].includes(mode),'Usage: node scripts/legacy-css-pruning-experiment.mjs measure|candidate <report.json>');
  if(mode==='measure'){writeFileSync(out,JSON.stringify(measureAssets(),null,2)+'\n');return}
  const postcss=loadCssParser();
  selftest(postcss);
  assert.equal(git(['status','--porcelain','--untracked-files=no']).toString().trim(),'','Candidate experiment requires clean tracked checkout');
  const tracked=inventory(process.cwd());
  const runtime=tracked.entries.filter(entry=>runtimePath(entry.path)&&entry.type==='blob'&&entry.mode!=='120000');
  const special=tracked.entries.filter(entry=>runtimePath(entry.path)&&(entry.type!=='blob'||entry.mode==='120000'));
  assert.equal(special.length,0,'Unexpected runtime symlink/submodule; manual review required');
  const hits=Object.fromEntries(candidates.map(name=>[name,[]]));
  const matchers=candidates.map(name=>[name,tokenMatcher(name)]);
  for(const entry of runtime){
    const source=readBlob(entry);
    for(const [name,matcher] of matchers)if(matcher.test(source))hits[name].push(entry.path);
  }
  const eligible=new Set(candidates.filter(name=>hits[name].length===0));
  const cssFiles=tracked.entries.filter(entry=>entry.path.startsWith('src/')&&entry.path.endsWith('.css'));
  const changes=[];
  for(const entry of cssFiles){
    assert.equal(entry.type,'blob');assert.equal(entry.mode,'100644');
    const before=readBlob(entry),{result,removed}=prune(postcss,before,entry.path,eligible);
    if(!removed.length)continue;
    assert.equal(git(['hash-object',entry.path]).toString().trim(),entry.oid,'Unexpected working tree bytes: '+entry.path);
    writeFileSync(entry.path,result);
    changes.push({path:entry.path,before:entry.oid,after:git(['hash-object',entry.path]).toString().trim(),sourceBytesSaved:Buffer.byteLength(before)-Buffer.byteLength(result),removed});
  }
  const report={schema:1,commit:tracked.commit,tree:tracked.tree,runtimeFiles:runtime.map(({path,oid})=>({path,oid})),runtimeHits:hits,eligible:[...eligible],cssFiles:cssFiles.map(({path,oid})=>({path,oid})),changes,sourceBytesSaved:changes.reduce((n,x)=>n+x.sourceBytesSaved,0),limitations:['Literal absence is a candidate filter, not proof against dynamically assembled classes or external markup.','Functional pseudo/attribute-only matches and nonordinary rule contexts are not removed.','Candidate modifications are disposable and must be reviewed before integration.']};
  writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({commit:tracked.commit,runtimeFiles:runtime.length,cssFiles:cssFiles.length,eligible,changes:changes.map(x=>({path:x.path,removed:x.removed.length,bytes:x.sourceBytesSaved})),sourceBytesSaved:report.sourceBytesSaved},(key,value)=>value instanceof Set?[...value]:value,2));
}
main();
