import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const receiptPath=root=>join(root,'.qa-artifacts','desktop-dist-provenance.json');
const objectId=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function git(root,args){
  try{
    return execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe'],maxBuffer:8*1024*1024});
  }catch{throw new Error('Cannot verify desktop build Git source.');}
}

export function desktopSourceIdentity(root){
  if(git(root,['rev-parse','--show-prefix']).toString('utf8').trim()!=='')throw new Error('Desktop build requires the repository root.');
  const commit=git(root,['rev-parse','--verify','HEAD']).toString('utf8').trim();
  const tree=git(root,['rev-parse','--verify','HEAD^{tree}']).toString('utf8').trim();
  if(!objectId.test(commit)||!objectId.test(tree)||commit.length!==tree.length)throw new Error('Invalid desktop build source identity.');
  const changes=git(root,['status','--porcelain=v1','-z','--no-renames','--untracked-files=all','--ignore-submodules=none']);
  if(changes.length){
    // Report counts only, never unexpected local filenames or contents.
    const entries=changes.toString('utf8').split('\0').filter(Boolean);
    const untracked=entries.filter(entry=>entry.startsWith('?? ')).length;
    throw new Error('Desktop packaging requires a clean committed source checkout ('+(entries.length-untracked)+' tracked changes, '+untracked+' untracked files).');
  }
  return {commit,tree};
}

function hashFile(file){
  const before=lstatSync(file);
  if(!before.isFile())throw new Error('Nonregular desktop build artifact.');
  const fd=openSync(file,'r');
  try{
    const stat=fstatSync(fd);
    if(!stat.isFile()||stat.size!==before.size||stat.ino!==before.ino||stat.dev!==before.dev)throw new Error('Desktop build artifact changed during inspection.');
    const hash=createHash('sha256');
    const buffer=Buffer.allocUnsafe(1024*1024);
    let bytes=0;
    while(true){
      const count=readSync(fd,buffer,0,buffer.length,null);
      if(!count)break;
      bytes+=count;
      if(bytes>stat.size)throw new Error('Desktop build artifact grew during inspection.');
      hash.update(buffer.subarray(0,count));
    }
    const after=fstatSync(fd);
    if(bytes!==stat.size||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw new Error('Desktop build artifact changed during inspection.');
    return {size:bytes,sha256:hash.digest('hex')};
  }finally{closeSync(fd);}
}

export function desktopDistInventory(root){
  const dist=join(root,'dist');
  if(!lstatSync(dist).isDirectory())throw new Error('Missing regular desktop dist directory.');
  const files=[];
  function walk(dir,prefix=''){
    for(const name of readdirSync(dir).sort()){
      const file=join(dir,name);
      const relative=prefix+name;
      const stat=lstatSync(file);
      if(stat.isDirectory())walk(file,relative+'/');
      else if(stat.isFile())files.push({path:relative,...hashFile(file)});
      else throw new Error('Nonregular desktop build artifact.');
    }
  }
  walk(dist);
  if(!files.some(file=>file.path==='index.html'&&file.size>0))throw new Error('Missing nonempty desktop build entry.');
  return files;
}

// A local provenance receipt, not a publisher signature or protection from
// an attacker who controls the entire checkout, toolchain and receipt.
export function invalidateDesktopDistReceipt(root){
  rmSync(receiptPath(root),{force:true});
}

export function createVerifiedDesktopDist(root,runBuild){
  const file=receiptPath(root);
  // A failed rebuild must never leave a reusable previous success receipt.
  invalidateDesktopDistReceipt(root);
  const source=desktopSourceIdentity(root);
  runBuild();
  if(!isDeepStrictEqual(desktopSourceIdentity(root),source))throw new Error('Desktop source changed during build.');
  const receipt={schemaVersion:1,...source,files:desktopDistInventory(root)};
  mkdirSync(join(root,'.qa-artifacts'),{recursive:true});
  writeFileSync(file,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  return receipt;
}

export function assertDesktopDistProvenance(root){
  const file=receiptPath(root);
  let receipt;
  try{
    const stat=lstatSync(file);
    if(!stat.isFile()||stat.size===0||stat.size>4*1024*1024)throw new Error('Invalid receipt');
    receipt=JSON.parse(readFileSync(file,'utf8'));
  }catch{throw new Error('Missing or invalid desktop dist provenance. Run npm run build:desktop from a clean checkout.');}
  const actual={schemaVersion:1,...desktopSourceIdentity(root),files:desktopDistInventory(root)};
  if(!isDeepStrictEqual(receipt,actual))throw new Error('Desktop dist provenance mismatch. Rebuild with npm run build:desktop.');
  return actual;
}

function main(args){
  const root=fileURLToPath(new URL('../',import.meta.url));
  if(args.length===1&&args[0]==='--invalidate'){
    // Ordinary web builds do not need a Git checkout or create a receipt.
    invalidateDesktopDistReceipt(root);
    return;
  }
  if(args.length===1&&args[0]==='--verify'){
    const receipt=assertDesktopDistProvenance(root);
    console.log('Desktop dist provenance verified: '+receipt.commit+' ('+receipt.files.length+' files).');
    return;
  }
  if(args.length)throw new Error('Usage: npm run build:desktop, or desktop-dist-provenance.mjs --verify');
  const npmCli=process.env.npm_execpath;
  const receipt=createVerifiedDesktopDist(root,()=>{
    if(!npmCli)throw new Error('Run the desktop build through npm run build:desktop.');
    // Call npm's actual JS CLI, not a shell or .cmd shim on Windows.
    const build=spawnSync(process.execPath,[npmCli,'run','build'],{cwd:root,stdio:'inherit'});
    if(build.error||build.status!==0)throw new Error('Desktop frontend build or its required guards failed.');
  });
  console.log('Desktop dist provenance recorded: '+receipt.commit+' ('+receipt.files.length+' files).');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{main(process.argv.slice(2));}
  catch(error){console.error(error instanceof Error?error.message:'Desktop build provenance failed.');process.exitCode=1;}
}
