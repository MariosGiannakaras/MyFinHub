import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const objectId=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const git=(cwd,args)=>execFileSync('git',['-C',cwd,...args],{
  maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe'],
});

// Group by owning surface, not by an exclusion heuristic. Even assets,
// historical migrations, symlinks and unknown files require a disposition.
export function surfaceFor(path,mode){
  if(mode==='160000'||mode==='120000')return 'special-git-entries';
  if(path.startsWith('src/lib/')||path.startsWith('src/hooks/')||path==='src/types.ts')return 'domain-and-state';
  if(path.startsWith('src/')||path==='index.html'||path==='qa.html')return 'frontend';
  if(path.startsWith('server/')||path.startsWith('api/'))return 'server-and-api';
  if(path.startsWith('supabase/'))return 'database';
  if(path.startsWith('desktop/'))return 'desktop';
  if(path.startsWith('tests/'))return 'tests';
  if(path.startsWith('scripts/')||path.startsWith('.github/')||path.startsWith('quality/'))return 'tooling-and-ci';
  if(path.startsWith('public/')||path.startsWith('visual-qa/'))return 'assets-and-evidence';
  if(path.startsWith('docs/')||/\.md$/i.test(path))return 'documentation';
  return 'root-and-other';
}

export function parseTree(buffer){
  const raw=decoder.decode(buffer);
  if(raw===''||!raw.endsWith('\0'))throw new Error('Empty or incomplete Git tree inventory');
  const paths=new Set();
  const entries=raw.slice(0,-1).split('\0').map(record=>{
    const tab=record.indexOf('\t');
    if(tab<0)throw new Error('Malformed Git tree record');
    const fields=record.slice(0,tab).split(' ');
    const [mode,type,oid]=fields;
    const path=record.slice(tab+1);
    const validMode=(['100644','100755','120000'].includes(mode)&&type==='blob')||(mode==='160000'&&type==='commit');
    if(fields.length!==3||!validMode||!objectId.test(oid)||!path||path.split('/').some(part=>!part||part==='.'||part==='..')||paths.has(path)){
      throw new Error('Invalid or duplicate Git tree entry');
    }
    paths.add(path);
    return {path,mode,type,oid,surface:surfaceFor(path,mode)};
  });
  return entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}

export function inventory(cwd,ref='HEAD'){
  const commit=decoder.decode(git(cwd,['rev-parse','--verify','--end-of-options',`${ref}^{commit}`])).trim();
  if(!objectId.test(commit))throw new Error('Invalid Git commit identity');
  const tree=decoder.decode(git(cwd,['rev-parse','--verify',`${commit}^{tree}`])).trim();
  if(!objectId.test(tree))throw new Error('Invalid Git tree identity');
  const entries=parseTree(git(cwd,['ls-tree','-r','-z','--full-tree',commit]));
  if(entries.some(entry=>entry.oid.length!==commit.length))throw new Error('Inconsistent Git object ID format');
  const counts={};
  for(const entry of entries)counts[entry.surface]=(counts[entry.surface]??0)+1;
  return {schemaVersion:1,commit,tree,total:entries.length,counts,entries};
}

function main(args){
  if(args.length!==0&&(args.length!==2||args[0]!=='--ref'||!args[1]))throw new Error('Usage: node scripts/clean-code-inventory.mjs [--ref <commit-or-ref>]');
  // Read only the pinned committed tree, never untracked/private worktree files.
  // This inventory is not a review result and grants no exclusions or PASS.
  const report=inventory(process.cwd(),args[1]??'HEAD');
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(error){
    console.error('Clean-code inventory failed: '+(error instanceof Error?error.message:String(error)));
    process.exitCode=1;
  }
}
