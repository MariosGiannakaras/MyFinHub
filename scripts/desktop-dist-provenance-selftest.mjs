import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertDesktopDistProvenance, createVerifiedDesktopDist, desktopDistInventory, invalidateDesktopDistReceipt } from './desktop-dist-provenance.mjs';

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-dist-provenance-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe']});
  git('init','-q');git('config','user.name','Build fixture');git('config','user.email','fixture@example.invalid');git('config','commit.gpgsign','false');
  writeFileSync(join(root,'.gitignore'),readFileSync(new URL('../.gitignore',import.meta.url),'utf8'));
  writeFileSync(join(root,'source.txt'),'original\n');
  git('add','--all');git('commit','-qm','fixture');
  const dist=join(root,'dist');
  const receipt=join(root,'.qa-artifacts','desktop-dist-provenance.json');
  function build(){
    mkdirSync(dist,{recursive:true});
    writeFileSync(join(dist,'index.html'),'<html>fixture</html>');
    writeFileSync(join(dist,'asset.bin'),Buffer.from([1,2,3]));
  }
  return {root,dist,receipt,git,build};
}

test('records only after successful build, verifies exact source and all output bytes',t=>{
  const {root,receipt,build}=fixture(t);
  const recorded=createVerifiedDesktopDist(root,build);
  assert.deepEqual(assertDesktopDistProvenance(root),recorded);
  assert.deepEqual(JSON.parse(readFileSync(receipt,'utf8')),recorded);
  assert.equal(recorded.files.length,2);
  assert.match(recorded.tree,/^[a-f0-9]{40,64}$/);
});

test('rejects same-size modification, missing and additional dist artifacts',t=>{
  const {root,dist,build}=fixture(t);
  createVerifiedDesktopDist(root,build);
  const asset=join(dist,'asset.bin');
  writeFileSync(asset,Buffer.from([1,2,4]));
  assert.throws(()=>assertDesktopDistProvenance(root),/provenance mismatch/);
  rmSync(asset);
  assert.throws(()=>assertDesktopDistProvenance(root),/provenance mismatch/);
  build();
  writeFileSync(join(dist,'extra.js'),'fixture');
  assert.throws(()=>assertDesktopDistProvenance(root),/provenance mismatch/);
});

test('rejects dirty, untracked or different committed source',t=>{
  const {root,git,build}=fixture(t);
  createVerifiedDesktopDist(root,build);
  writeFileSync(join(root,'untracked.txt'),'fixture');
  assert.throws(()=>assertDesktopDistProvenance(root),/clean committed/);
  rmSync(join(root,'untracked.txt'));
  writeFileSync(join(root,'source.txt'),'changed\n');
  assert.throws(()=>assertDesktopDistProvenance(root),/clean committed/);
  git('add','source.txt');git('commit','-qm','changed source');
  assert.throws(()=>assertDesktopDistProvenance(root),/provenance mismatch/);
});

test('failed build or source change during build invalidates prior receipt',t=>{
  const {root,receipt,build}=fixture(t);
  createVerifiedDesktopDist(root,build);
  assert.throws(()=>createVerifiedDesktopDist(root,()=>{throw new Error('synthetic build failure');}),/synthetic build failure/);
  assert.equal(existsSync(receipt),false);
  assert.throws(()=>assertDesktopDistProvenance(root),/Missing or invalid/);
  assert.throws(()=>createVerifiedDesktopDist(root,()=>{
    build();writeFileSync(join(root,'source.txt'),'changed during build\n');
  }),/clean committed/);
  assert.equal(existsSync(receipt),false);
});

test('rejects malformed receipt, linked artifacts and missing entry',t=>{
  const {root,dist,receipt,build}=fixture(t);
  createVerifiedDesktopDist(root,build);
  writeFileSync(receipt,'{}');
  assert.throws(()=>assertDesktopDistProvenance(root),/provenance mismatch/);
  writeFileSync(receipt,'{bad');
  assert.throws(()=>assertDesktopDistProvenance(root),/Missing or invalid/);
  const outside=join(root,'.qa-artifacts','outside');
  mkdirSync(outside);
  symlinkSync(outside,join(dist,'linked'),'junction');
  assert.throws(()=>desktopDistInventory(root),/Nonregular/);
  rmSync(join(dist,'linked'));
  rmSync(join(dist,'index.html'));
  assert.throws(()=>desktopDistInventory(root),/Missing nonempty/);
});

test('permits only repository-declared build caches and invalidates receipt for ordinary rebuild',t=>{
  const {root,receipt,build}=fixture(t);
  createVerifiedDesktopDist(root,()=>{
    build();
    writeFileSync(join(root,'tsconfig.app.tsbuildinfo'),'generated compiler cache');
    mkdirSync(join(root,'dist-node'));
    writeFileSync(join(root,'dist-node','tsconfig.node.tsbuildinfo'),'generated compiler cache');
  });
  assert.doesNotThrow(()=>assertDesktopDistProvenance(root));
  writeFileSync(join(root,'unexpected.tsbuildinfo'),'not an approved cache location');
  assert.throws(()=>assertDesktopDistProvenance(root),/0 tracked changes, 1 untracked files/);
  rmSync(join(root,'unexpected.tsbuildinfo'));
  invalidateDesktopDistReceipt(root);
  assert.equal(existsSync(receipt),false);
  assert.throws(()=>assertDesktopDistProvenance(root),/Missing or invalid/);
});
