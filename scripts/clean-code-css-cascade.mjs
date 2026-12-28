import { execFileSync } from 'node:child_process';
import { posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import { inventory } from './clean-code-inventory.mjs';
import { loadCssParser } from './clean-code-config-scan.mjs';

const entries=['src/styles.css','src/styles/workspace-compat.css'];
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const conditional=new Set(['media','supports','container']);

// Advisory exact-text matches only, in actual import order within one entry.
// Never infer that an override, inactive breakpoint or different loading
// boundary is dead CSS. Unknown contexts are accounted, not flattened.
export function inspectCompatibilityEntry(postcss,entry,readSource){
  const files=[],candidates=[],skippedAtRules={},seen=new Map(),stack=[];
  let rules=0,declarations=0,estimatedEarlierBytes=0,ruleId=0;
  function location(node,file){
    return {path:file,line:node.source.start.line,column:node.source.start.column};
  }
  function visitFile(file,context){
    if(stack.includes(file))throw new Error('CSS import cycle: '+file);
    if(stack.length>=64)throw new Error('CSS import depth exceeds review bound');
    stack.push(file);
    files.push(file);
    try{
      const root=postcss.parse(readSource(file),{from:file});
      visitNodes(root.nodes,file,context,true);
    }finally{stack.pop();}
  }
  function visitNodes(nodes,file,context,topLevel){
    for(const node of nodes){
      if(node.type==='comment')continue;
      if(node.type==='atrule'){
        const name=node.name.toLowerCase();
        if(name==='import'){
          // Current canonical entries use only bare quoted relative imports.
          // A new import condition/layer/URL needs a deliberate review.
          const match=/^(['"])(\.[^'"]+)\1$/.exec(node.params.trim());
          if(!topLevel||!match)throw new Error('Unsupported compatibility CSS import: '+file);
          const target=posix.normalize(posix.join(posix.dirname(file),match[2]));
          if(!target.startsWith('src/')||!target.endsWith('.css'))throw new Error('CSS import outside canonical source: '+file);
          visitFile(target,context);
        }else if(conditional.has(name)&&node.nodes){
          visitNodes(node.nodes,file,[...context,{name,params:node.params}],false);
        }else{
          // Layer/scope/keyframes/font-face and future syntax must not be
          // compared as though they shared ordinary selector precedence.
          skippedAtRules[name]=(skippedAtRules[name]??0)+1;
        }
        continue;
      }
      if(node.type!=='rule')continue;
      rules++;
      const id=++ruleId;
      // Do not infer the meaning of CSS nesting or unusual rule children.
      if(node.nodes.some(child=>child.type!=='decl'&&child.type!=='comment')){
        skippedAtRules['nested-rule']=(skippedAtRules['nested-rule']??0)+1;
        continue;
      }
      for(const decl of node.nodes){
        if(decl.type!=='decl')continue;
        declarations++;
        const key=JSON.stringify([context,node.selector,decl.prop,decl.value,Boolean(decl.important)]);
        const earlier=seen.get(key);
        const current={...location(decl,file),ruleId:id,bytes:Buffer.byteLength(decl.toString(),'utf8')+1};
        if(earlier&&earlier.ruleId!==id){
          const {ruleId:earlierId,bytes,...earlierLocation}=earlier;
          const {ruleId:laterId,bytes:laterBytes,...laterLocation}=current;
          candidates.push({selector:node.selector,property:decl.prop,important:Boolean(decl.important),
            context,earlier:earlierLocation,later:laterLocation,estimatedEarlierBytes:bytes});
          estimatedEarlierBytes+=bytes;
        }
        seen.set(key,current);
      }
    }
  }
  visitFile(entry,[]);
  return {entry,files,uniqueFiles:new Set(files).size,rules,declarations,
    skippedAtRules,candidateCount:candidates.length,estimatedEarlierBytes,candidates};
}

export function scanCompatibilityCss(cwd,ref,postcss){
  const tracked=inventory(cwd,ref);
  const css=new Map(tracked.entries.filter(e=>e.type==='blob'&&['100644','100755'].includes(e.mode)&&e.path.endsWith('.css')).map(e=>[e.path,e.oid]));
  function readSource(file){
    const oid=css.get(file);
    if(!oid)throw new Error('Missing tracked compatibility CSS input: '+file);
    return decoder.decode(execFileSync('git',['-C',cwd,'cat-file','blob',oid],{
      maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe'],
    }));
  }
  return {schemaVersion:1,commit:tracked.commit,tree:tracked.tree,
    evidence:'Advisory source matches only; no CSS deletion or built-byte savings inferred.',
    entries:entries.map(entry=>inspectCompatibilityEntry(postcss,entry,readSource))};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    if(args.length!==0&&(args.length!==2||args[0]!=='--ref'||!args[1]))throw new Error('Usage: node scripts/clean-code-css-cascade.mjs [--ref <commit>]');
    const report=scanCompatibilityCss(process.cwd(),args[1]??'HEAD',loadCssParser());
    process.stdout.write(JSON.stringify(report,null,2)+'\n');
  }catch{console.error('Compatibility CSS cascade scan could not verify inputs or parser.');process.exitCode=1;}
}
