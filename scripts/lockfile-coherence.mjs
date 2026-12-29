import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const sections=['dependencies','devDependencies','optionalDependencies','peerDependencies','engines'];
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const validMap=value=>value===undefined||(record(value)&&Object.values(value).every(item=>typeof item==='string'));

export function verifyLockfileCoherence(root){
  const findings=[];
  function read(path){
    try{
      const data=JSON.parse(readFileSync(join(root,path),'utf8'));
      if(!record(data))throw new Error('Invalid document');
      return data;
    }catch{throw new Error('Cannot verify '+path);}
  }
  function sameEntry(manifest,entry,label){
    if(!record(entry)){findings.push(label+': missing package snapshot');return;}
    for(const key of ['name','version']){
      if(manifest[key]!==entry[key])findings.push(label+': '+key+' differs');
    }
    for(const key of sections){
      if(!validMap(manifest[key])||!validMap(entry[key])||!isDeepStrictEqual(manifest[key]??{},entry[key]??{}))findings.push(label+': '+key+' differs or is malformed');
    }
  }
  const snapshots={};
  for(const scope of ['','api','desktop']){
    const prefix=scope?scope+'/':'';
    const manifest=read(prefix+'package.json');
    const lock=read(prefix+'package-lock.json');
    const label=prefix+'package-lock.json';
    if(lock.lockfileVersion!==3||!record(lock.packages))throw new Error('Unsupported or malformed '+label);
    if(typeof manifest.name!=='string'||!manifest.name||lock.name!==manifest.name||lock.version!==manifest.version)findings.push(label+': root identity differs or is malformed');
    sameEntry(manifest,lock.packages[''],label+' packages root');
    snapshots[scope]={manifest,lock};
  }
  const web=snapshots[''].manifest;
  const {manifest:windows,lock:windowsLock}=snapshots.desktop;
  if(typeof web.version!=='string'||!/^\d+\.\d+\.\d+$/.test(web.version)||web.version!==windows.version)findings.push('Web/Windows release version differs or is invalid');
  sameEntry(web,windowsLock.packages['..'],'desktop/package-lock.json linked web snapshot');
  const link=windowsLock.packages['node_modules/'+web.name];
  if(windows.devDependencies?.[web.name]!=='file:..'||link?.link!==true||link.resolved!=='..')findings.push('Desktop linked web package is missing or invalid');
  for(const name of ['esbuild','postcss']){
    const version=web.devDependencies?.[name];
    if(typeof version!=='string'||!(/^\d+\.\d+\.\d+$/.test(version))||snapshots[''].lock.packages['node_modules/'+name]?.version!==version)findings.push('Web pinned '+name+' differs or is invalid');
  }
  for(const name of ['electron','electron-builder','esbuild','js-yaml']){
    const version=windows.devDependencies?.[name];
    if(typeof version!=='string'||!(/^\d+\.\d+\.\d+$/.test(version))||windowsLock.packages['node_modules/'+name]?.version!==version)findings.push('Desktop pinned '+name+' differs or is invalid');
  }
  return findings;
}

export function assertLockfileCoherence(root){
  const findings=verifyLockfileCoherence(root);
  if(findings.length)throw new Error('Lockfile coherence failed:\n- '+findings.join('\n- '));
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(process.argv.length!==2)throw new Error('Unexpected lockfile coherence arguments');
    assertLockfileCoherence(fileURLToPath(new URL('../',import.meta.url)));
    console.log('Lockfile coherence passed: root, API, desktop and linked web snapshot.');
  }catch(error){console.error(error instanceof Error?error.message:'Lockfile coherence failed');process.exitCode=1;}
}
