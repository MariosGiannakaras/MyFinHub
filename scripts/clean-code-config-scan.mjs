import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import { inventory } from './clean-code-inventory.mjs';

const rootManifest=new URL('../package.json',import.meta.url);
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const sourceExtensions=new Set(['.css','.json','.webmanifest','.sql']);
const maxBytes=16*1024*1024;

export function loadCssParser(){
  // Reuse the existing Vite/PostCSS lock record; fail if it moves or is absent.
  // This is source-only tooling, not a new browser dependency.
  const require=createRequire(rootManifest);
  const lock=JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url),'utf8'));
  const expected=lock.packages?.['node_modules/postcss']?.version;
  const actual=require('postcss/package.json').version;
  if(!expected||actual!==expected)throw new Error('PostCSS does not match the root lockfile');
  return require('postcss');
}

export function inspectCss(postcss,path,source){
  const root=postcss.parse(source,{from:path});
  const signals=[];
  let rules=0,declarations=0,important=0,imports=0;
  root.walkRules(()=>{rules++;});
  root.walkAtRules('import',()=>{imports++;});
  root.walkDecls(decl=>{
    declarations++;
    if(decl.important)important++;
    // Only repeated identical declarations in the same direct rule context.
    // Cascade, fallback and override intent require a separate semantic review.
    const index=decl.parent.index(decl);
    const earlier=decl.parent.nodes.slice(0,index).find(node=>node.type==='decl'&&node.prop===decl.prop&&node.value===decl.value&&node.important===decl.important);
    if(earlier)signals.push({kind:'identical-declaration',line:decl.source.start.line,earlierLine:earlier.source.start.line});
  });
  return {rules,declarations,important,imports,signals};
}

function migrationVersion(path){
  const match=/^supabase\/migrations\/(\d{14})_[A-Za-z0-9_]+\.sql$/.exec(path);
  if(!match)throw new Error('Invalid migration filename');
  const v=match[1];
  const date=new Date(v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8)+'T'+v.slice(8,10)+':'+v.slice(10,12)+':'+v.slice(12,14)+'Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,19).replace(/[-T:]/g,'')!==v)throw new Error('Invalid migration timestamp');
  return v;
}

export function scanConfigTree(cwd,ref,postcss){
  const tracked=inventory(cwd,ref);
  const files=[],otherExtensions={},versions=new Set(),findings=[];
  for(const entry of tracked.entries){
    const ext=extname(entry.path).toLowerCase();
    if(entry.type!=='blob'||entry.mode==='120000'||!sourceExtensions.has(ext)){
      const key=entry.type!=='blob'||entry.mode==='120000'?'special-git-entry':ext||'(no extension)';
      otherExtensions[key]=(otherExtensions[key]??0)+1;
      continue;
    }
    const row={path:entry.path,oid:entry.oid,surface:entry.surface,language:ext.slice(1)};
    try{
      const source=decoder.decode(execFileSync('git',['-C',cwd,'cat-file','blob',entry.oid],{maxBuffer:maxBytes,stdio:['ignore','pipe','pipe']}));
      if(ext==='.css')Object.assign(row,inspectCss(postcss,entry.path,source));
      else if(ext==='.json'||ext==='.webmanifest')JSON.parse(source);
      else{
        // Naming/ordering/UTF-8 check only; SQL parsing, RLS semantics and
        // actual execution remain with isolated PostgreSQL/Supabase validation.
        if(!source.trim())throw new Error('Empty SQL source');
        if(entry.path.startsWith('supabase/migrations/')){
          const version=migrationVersion(entry.path);
          if(versions.has(version))throw new Error('Duplicate migration timestamp');
          versions.add(version);
          row.migrationVersion=version;
        }
      }
      row.status='checked';
    }catch(error){
      row.status='failed';
      // Do not emit parser excerpts or values from source files.
      findings.push({path:entry.path,language:row.language,line:Number.isInteger(error?.line)?error.line:null,kind:'syntax-or-inventory-check-failed'});
    }
    files.push(row);
  }
  return {schemaVersion:1,commit:tracked.commit,tree:tracked.tree,totals:{tracked:tracked.total,checkedFiles:files.length,other:tracked.total-files.length,failures:findings.length,migrations:versions.size},otherExtensions,findings,files};
}

function main(args){
  if(args.length!==0&&(args.length!==2||args[0]!=='--ref'||!args[1]))throw new Error('Usage: node scripts/clean-code-config-scan.mjs [--ref <commit-or-ref>]');
  const report=scanConfigTree(process.cwd(),args[1]??'HEAD',loadCssParser());
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
  if(report.findings.length)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch{console.error('Clean-code config scan failed to verify input or tooling.');process.exitCode=1;}
}
