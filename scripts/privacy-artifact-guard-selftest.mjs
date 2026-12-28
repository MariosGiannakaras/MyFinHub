import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli=fileURLToPath(new URL('./privacy-artifact-guard.mjs',import.meta.url));
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-artifact-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dist=join(root,'dist');
  mkdirSync(dist);
  writeFileSync(join(dist,'index.html'),'<html>fixture</html>');
  const run=()=>spawnSync(process.execPath,[cli],{cwd:root,encoding:'utf8',timeout:30_000});
  return {root,dist,run};
}

test('scans all supported text extensions and accounts for known binary assets',t=>{
  const {dist,run}=fixture(t);
  writeFileSync(join(dist,'bundle.js'),'export const safe=1');
  writeFileSync(join(dist,'image.png'),Buffer.from([0,1,2]));
  const result=run();
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/2 text files verified; 1 known binary/);
});

test('rejects a synthetic secret beyond the previous eight MiB skip limit without echoing it',t=>{
  const {dist,run}=fixture(t);
  const marker='sb_'+'secret_'+'x'.repeat(30);
  writeFileSync(join(dist,'large.js'),' '.repeat(8*1024*1024+1)+marker);
  const result=run();
  assert.equal(result.status,1);
  assert.match(result.stderr,/possible Supabase secret key/);
  assert.ok(!result.stderr.includes(marker));
});

test('rejects missing entry, oversized text and invalid UTF-8 rather than skipping',t=>{
  const {dist,run}=fixture(t);
  const big=join(dist,'oversized.js');
  writeFileSync(big,'');
  truncateSync(big,64*1024*1024+1);
  let result=run();
  assert.equal(result.status,1);
  assert.match(result.stderr,/exceeds verification limit/);
  rmSync(big);
  writeFileSync(join(dist,'bad.js'),Buffer.from([0xff,0xff]));
  result=run();
  assert.equal(result.status,1);
  assert.match(result.stderr,/cannot verify text artifact/);
  rmSync(join(dist,'index.html'));
  result=run();
  assert.equal(result.status,1);
  assert.match(result.stderr,/Cannot verify complete release artifact tree/);
});

test('rejects unknown artifacts and never follows a linked directory',t=>{
  const {root,dist,run}=fixture(t);
  writeFileSync(join(dist,'unclassified.payload'),'fixture');
  const outside=join(root,'outside');
  mkdirSync(outside);
  writeFileSync(join(outside,'file.js'),'fixture');
  symlinkSync(outside,join(dist,'linked'),'junction');
  const result=run();
  assert.equal(result.status,1);
  assert.match(result.stderr,/unclassified artifact type/);
  assert.match(result.stderr,/unsupported nonregular artifact/);
});

test('reports a synthetic Luhn-valid test value without disclosing any digits',t=>{
  const {dist,run}=fixture(t);
  const testValue='4111'.repeat(1)+'1111'.repeat(3);
  writeFileSync(join(dist,'payment-fixture.js'),testValue);
  const result=run();
  assert.equal(result.status,1);
  assert.match(result.stderr,/possible payment-card PAN/);
  assert.ok(!result.stderr.includes(testValue));
  assert.ok(!result.stderr.includes('PAN ending'));
});
