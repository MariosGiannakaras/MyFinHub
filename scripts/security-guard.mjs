import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TextDecoder } from 'node:util';

const MAX_FILE_BYTES=64*1024*1024;
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const git=(cwd,args)=>execFileSync('git',['-C',cwd,...args],{maxBuffer:MAX_FILE_BYTES,stdio:['ignore','pipe','pipe']});
const allowedData=new Set(['data/rheomiq-data.example.json']);
const secretPatterns=[
  { name: 'Supabase secret key', re: /sb_secret_[A-Za-z0-9_-]{20,}/g },
  { name: 'Supabase legacy service-role JWT', re: /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g },
  { name: 'PostgreSQL password URL', re: /postgres(?:ql)?:\/\/[^\s:@/]+:(?!\[YOUR-PASSWORD\]|REPLACE_ME)[^\s@/]{8,}@/gi },
];

function trackedIndex(root){
  const raw=decoder.decode(git(root,['ls-files','--stage','--full-name','-z']));
  if(!raw||!raw.endsWith('\0'))throw new Error('Empty or incomplete tracked index');
  const seen=new Set();
  return raw.slice(0,-1).split('\0').map(record=>{
    const tab=record.indexOf('\t');
    const header=tab<0?null:record.slice(0,tab).match(/^([0-9]{6}) ([0-9a-f]{40}|[0-9a-f]{64}) ([0-3])$/);
    const file=record.slice(tab+1);
    if(!header||!file||file.split('/').some(part=>!part||part==='.'||part==='..')||seen.has(file)||header[3]!=='0')throw new Error('Invalid or unmerged tracked index');
    seen.add(file);
    return {file,mode:header[1],oid:header[2]};
  });
}

function workingBytes(root,file){
  const absolute=path.resolve(root,file);
  const stat=fs.lstatSync(absolute);
  if(!stat.isFile()||stat.size>MAX_FILE_BYTES)throw new Error('Unsupported or oversized tracked file');
  const relative=path.relative(root,fs.realpathSync(absolute));
  if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw new Error('Tracked file outside repository');
  const bytes=fs.readFileSync(absolute);
  if(bytes.length>MAX_FILE_BYTES)throw new Error('Oversized tracked file');
  return bytes;
}

function blobHash(bytes,oid){
  return createHash(oid.length===40?'sha1':'sha256').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
}

function stagedBytes(root,oid){
  const size=Number(decoder.decode(git(root,['cat-file','-s',oid])).trim());
  if(!Number.isSafeInteger(size)||size<0||size>MAX_FILE_BYTES)throw new Error('Invalid or oversized staged object');
  const bytes=git(root,['cat-file','blob',oid]);
  if(bytes.length!==size||blobHash(bytes,oid)!==oid)throw new Error('Invalid staged object content');
  return bytes;
}

function check(root){
  const entries=trackedIndex(root);
  const violations=[];
  for(const {file,mode,oid} of entries){
    const label=JSON.stringify(file);
    const basename=file.split('/').at(-1).toLowerCase();
    if((basename==='.env'||basename.startsWith('.env.'))&&file!=='.env.example')violations.push(label+': environment file must not be tracked');
    if(file.toLowerCase().startsWith('data/')&&file.toLowerCase().endsWith('.json')&&!allowedData.has(file))violations.push(label+': personal finance JSON must not be tracked');
    if(!['100644','100755'].includes(mode)){
      violations.push(label+': unsupported tracked entry requires explicit privacy review');
      continue;
    }
    let worktree;
    try{worktree=workingBytes(root,file);}catch{
      violations.push(label+': cannot verify tracked working file (missing, unreadable, oversized or nonregular)');
      continue;
    }
    // Check staged bytes as well when the worktree differs (including a
    // partial stage). Never silently skip large or unreadable tracked files.
    let indexed=worktree;
    try{if(blobHash(worktree,oid)!==oid)indexed=stagedBytes(root,oid);}catch{
      violations.push(label+': cannot verify staged content');
      continue;
    }
    const versions=worktree===indexed?[['worktree/index',worktree]]:[['worktree',worktree],['index',indexed]];
    for(const [where,bytes] of versions){
      const content=bytes.toString('utf8');
      for(const {name,re} of secretPatterns){
        re.lastIndex=0;
        if(re.test(content))violations.push(label+': possible '+name+' ('+where+')');
      }
    }
  }
  if(violations.length){
    console.error('RheomIQ privacy guard failed:\n'+violations.map(v=>'- '+v).join('\n'));
    process.exitCode=1;
    return;
  }
  console.log('RheomIQ privacy guard passed ('+entries.length+' tracked files checked; worktree and index).');
}

try{
  const root=fs.realpathSync(decoder.decode(git(process.cwd(),['rev-parse','--show-toplevel'])).trim());
  check(root);
}catch{
  // Do not echo raw Git or filesystem error payloads that may contain data.
  console.error('RheomIQ privacy guard failed: could not verify the tracked repository index.');
  process.exitCode=1;
}
