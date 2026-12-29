import { execFileSync } from 'node:child_process';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import postcss from 'postcss';
import { inventory } from './clean-code-inventory.mjs';
import { loadAuditCompiler, parseModuleSource } from './runtime-module-specifiers.mjs';

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const sourceExt=new Set(['.ts','.tsx','.js','.jsx','.cjs','.mjs']);
const nativeControls=new Set(['a','button','input','select','textarea','summary','details','dialog','label','form','table','canvas','svg']);
const interaction=/^(?:on[A-Z]|aria-|tabIndex$|role$|disabled$|readOnly$|inert$|data-state$|data-motion$|initial$|animate$|exit$|transition$|while[A-Z])/;
const motionDeclaration=/^(?:-webkit-)?(?:animation(?:-|$)|transition(?:-|$)|scroll-behavior$|transform$|translate$|rotate$|scale$)/;
const stateSelector=/(?::(?:hover|active|focus(?:-visible|-within)?|disabled|checked|invalid|read-only|open)\b|\[(?:aria-|data-state|data-motion|disabled|readonly))/;
const list=values=>[...new Set(values)].sort();

export function inspectUiSource(ts,path,source){
  const tree=parseModuleSource(ts,path,source);
  if(tree.parseDiagnostics.length)throw new Error('Cannot inventory UI source: '+path);
  const elements=[],motionSignals=[],inputSignals=[];
  const line=node=>tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1;
  function visit(node){
    if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
      const tag=node.tagName.getText(tree);
      const attributes=node.attributes.properties.filter(ts.isJsxAttribute).map(prop=>prop.name.getText(tree));
      const spread=node.attributes.properties.some(ts.isJsxSpreadAttribute);
      const signals=attributes.filter(name=>interaction.test(name));
      if(nativeControls.has(tag)||/^[A-Z]|^motion\./.test(tag)||signals.length||spread)
        elements.push({line:line(node),tag,attributes:list(signals),spread});
      if(/^motion\.|^AnimatePresence$/.test(tag)||attributes.some(name=>/^(initial|animate|exit|transition|while[A-Z][A-Za-z]*)$/.test(name)))
        motionSignals.push({line:line(node),kind:'jsx-motion'});
    }
    if(ts.isCallExpression(node)){
      const name=node.expression.getText(tree);
      if(/(?:^|\.)(?:animate|requestAnimationFrame|cancelAnimationFrame|useReducedMotion|useMotionValue|useSpring|matchMedia)$/.test(name))motionSignals.push({line:line(node),kind:name.split('.').at(-1)});
      if(/(?:^|\.)(?:focus|blur|scrollIntoView|setPointerCapture|releasePointerCapture|addEventListener|removeEventListener)$/.test(name))inputSignals.push({line:line(node),kind:name.split('.').at(-1)});
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
  return {elements,motionSignals,inputSignals};
}

export function inspectUiStyles(path,source){
  const root=postcss.parse(source,{from:path});
  const states=[],motion=[],media=[];
  root.walkRules(rule=>{if(stateSelector.test(rule.selector))states.push({line:rule.source.start.line,selector:rule.selector})});
  root.walkDecls(declaration=>{if(motionDeclaration.test(declaration.prop))motion.push({line:declaration.source.start.line,property:declaration.prop,value:declaration.value})});
  root.walkAtRules(rule=>{if(['media','container','supports','keyframes','-webkit-keyframes'].includes(rule.name))media.push({line:rule.source.start.line,kind:rule.name,params:rule.params})});
  return {states,motion,media};
}

export function uiInventory(cwd,ref='HEAD'){
  const tracked=inventory(cwd,ref),ts=loadAuditCompiler();
  const files=[],qa=[];
  const counts={source:0,styles:0,html:0,qa:0,elementCandidates:0,motionSignals:0,stateSelectors:0};
  for(const entry of tracked.entries){
    if(entry.type!=='blob'||entry.mode==='120000')continue;
    const {path,oid}=entry,ext=extname(path).toLowerCase();
    if(/^scripts\/.*(?:qa|audit)\.(?:mjs|ts)$/.test(path)){qa.push({path,oid});counts.qa++;continue}
    const owned=path.startsWith('src/')||path.startsWith('desktop/')||['index.html','qa.html','payment-flow-qa.html','public/404.html'].includes(path);
    if(!owned)continue;
    if(ext==='.html'){files.push({path,oid,kind:'html-review-required'});counts.html++;continue}
    if(!sourceExt.has(ext)&&ext!=='.css')continue;
    const source=decoder.decode(execFileSync('git',['-C',cwd,'cat-file','blob',oid],{maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']}));
    if(ext==='.css'){
      const result=inspectUiStyles(path,source);files.push({path,oid,kind:'styles',...result});counts.styles++;counts.stateSelectors+=result.states.length;counts.motionSignals+=result.motion.length;
    }else{
      const result=inspectUiSource(ts,path,source);files.push({path,oid,kind:'source',...result});counts.source++;counts.elementCandidates+=result.elements.length;counts.motionSignals+=result.motionSignals.length;
    }
  }
  // Inventory is discovery evidence only, not a reachable-state proof or an
  // accessibility verdict. HTML, dynamic/injected CSS, computed components,
  // portal/runtime states and contextual usages still require inspection.
  return {schemaVersion:1,commit:tracked.commit,tree:tracked.tree,compiler:ts.version,counts,files,qa,limitations:['static source candidates only','HTML and injected/dynamic styling require separate review','runtime instances, task states, actual focus and motion require evidence']};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    if(args.length!==0&&(args.length!==2||args[0]!=='--ref'||!args[1]))throw new Error('Usage: node scripts/ui-ux-inventory.mjs [--ref <commit-or-ref>]');
    process.stdout.write(JSON.stringify(uiInventory(process.cwd(),args[1]??'HEAD'),null,2)+'\n');
  }catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1}
}
