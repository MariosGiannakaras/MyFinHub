import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyLockfileCoherence, assertLockfileCoherence } from './lockfile-coherence.mjs';

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-lock-coherence-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'api'));mkdirSync(join(root,'desktop'));
  const web={name:'web',version:'1.2.3',dependencies:{chart:'^1.0.0',other:'2.0.0'},devDependencies:{tool:'3.0.0',esbuild:'0.28.2',postcss:'8.5.35'},engines:{node:'24.x'}};
  const api={name:'api',devDependencies:{typescript:'5.9.3'}};
  const desktop={name:'desktop',version:web.version,devDependencies:{web:'file:..',electron:'43.9.2','electron-builder':'26.18.0',esbuild:'0.28.2','js-yaml':'4.3.2'}};
  const write=(path,data)=>writeFileSync(join(root,path),JSON.stringify(data));
  for(const [prefix,manifest] of [['',web],['api/',api],['desktop/',desktop]]){
    write(prefix+'package.json',manifest);
    const lock={name:manifest.name,version:manifest.version,lockfileVersion:3,packages:{'':manifest}};
    if(prefix==='')for(const name of ['esbuild','postcss'])lock.packages['node_modules/'+name]={version:web.devDependencies[name]};
    if(prefix==='desktop/'){
      lock.packages['..']=web;
      lock.packages['node_modules/web']={link:true,resolved:'..'};
      for(const name of ['electron','electron-builder','esbuild','js-yaml'])lock.packages['node_modules/'+name]={version:desktop.devDependencies[name]};
    }
    write(prefix+'package-lock.json',lock);
  }
  const change=(path,mutate)=>{const data=JSON.parse(readFileSync(join(root,path),'utf8'));mutate(data);write(path,data);};
  return {root,change};
}

test('accepts coherent manifests, lock roots, linked snapshot and pinned desktop tools regardless of key order',t=>{
  const {root,change}=fixture(t);
  change('desktop/package-lock.json',lock=>{lock.packages['..'].dependencies={other:'2.0.0',chart:'^1.0.0'};});
  assert.deepEqual(verifyLockfileCoherence(root),[]);
  assert.doesNotThrow(()=>assertLockfileCoherence(root));
});

test('rejects root dependency upgrade without corresponding desktop linked metadata',t=>{
  const {root,change}=fixture(t);
  change('package.json',pkg=>{pkg.dependencies.chart='^1.1.0';});
  change('package-lock.json',lock=>{lock.packages[''].dependencies.chart='^1.1.0';});
  assert.match(verifyLockfileCoherence(root).join('\n'),/linked web snapshot: dependencies differs/);
  assert.throws(()=>assertLockfileCoherence(root),/Lockfile coherence failed/);
});

test('rejects mismatched API metadata, broken desktop link, version and pinned tool drift',t=>{
  const {root,change}=fixture(t);
  change('api/package-lock.json',lock=>{lock.packages[''].devDependencies.typescript='5.8.0';});
  change('desktop/package-lock.json',lock=>{lock.packages['node_modules/web'].resolved='../wrong';lock.packages['node_modules/electron'].version='43.9.1';});
  change('desktop/package.json',pkg=>{pkg.version='1.2.4';});
  const findings=verifyLockfileCoherence(root).join('\n');
  assert.match(findings,/api\/package-lock.json packages root: devDependencies differs/);
  assert.match(findings,/Desktop linked web package/);
  assert.match(findings,/Desktop pinned electron/);
  assert.match(findings,/Web\/Windows release version/);
});

test('fails closed on absent, malformed or unsupported lockfiles',t=>{
  const {root,change}=fixture(t);
  change('api/package-lock.json',lock=>{lock.lockfileVersion=1;});
  assert.throws(()=>assertLockfileCoherence(root),/Unsupported or malformed/);
  rmSync(join(root,'api/package-lock.json'));
  assert.throws(()=>assertLockfileCoherence(root),/Cannot verify api\/package-lock.json/);
  writeFileSync(join(root,'api/package-lock.json'),'{bad');
  assert.throws(()=>assertLockfileCoherence(root),/Cannot verify api\/package-lock.json/);
});

test('requires direct pinned parser and build tools rather than relying on hoisting',t=>{
  const {root,change}=fixture(t);
  change('package.json',pkg=>{delete pkg.devDependencies.postcss;});
  change('package-lock.json',lock=>{delete lock.packages[''].devDependencies.postcss;});
  change('desktop/package-lock.json',lock=>{delete lock.packages['..'].devDependencies.postcss;lock.packages['node_modules/js-yaml'].version='4.3.1';});
  const findings=verifyLockfileCoherence(root).join('\n');
  assert.match(findings,/Web pinned postcss/);
  assert.match(findings,/Desktop pinned js-yaml/);
});
