import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script=fileURLToPath(new URL('./security-guard.mjs',import.meta.url));
const synthetic=['sb','secret','A'.repeat(30)].join('_');
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-privacy-guard-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-q');
  const write=(file,content)=>{const absolute=join(root,file);mkdirSync(dirname(absolute),{recursive:true});writeFileSync(absolute,content);};
  write('safe.txt','synthetic fixture');git('add','safe.txt');
  const run=()=>spawnSync(process.execPath,[script],{cwd:root,encoding:'utf8'});
  return {root,git,write,run};
}
function blocked(result,pattern){
  assert.notEqual(result.status,0);
  assert.match(result.stderr,pattern);
  assert.doesNotMatch(result.stdout+result.stderr,new RegExp(synthetic));
  assert.doesNotMatch(result.stdout,/privacy guard passed/);
}

test('allows clean tracked files and explicit templates, ignores untracked data',t=>{
  const {git,write,run}=fixture(t);
  write('.env.example','PUBLIC_URL=example.invalid');
  write('data/rheomiq-data.example.json','{}');
  git('add','.env.example','data/rheomiq-data.example.json');
  write('untracked-private.txt',synthetic);
  const result=run();assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/3 tracked files checked/);
});

test('rejects a synthetic secret beyond the previous two MiB skip limit',t=>{
  const {git,write,run}=fixture(t);
  write('large.txt','x'.repeat(2*1024*1024)+'\n'+synthetic);git('add','large.txt');
  blocked(run(),/large\.txt.*possible Supabase secret key/);
});

test('rejects missing indexed files and unsupported entry modes',t=>{
  const {root,git,write,run}=fixture(t);
  rmSync(join(root,'safe.txt'));
  blocked(run(),/safe\.txt.*cannot verify tracked working file/);
  write('safe.txt','synthetic fixture');
  const oid=git('hash-object','-w','safe.txt');
  git('update-index','--add','--cacheinfo','120000,'+oid+',synthetic-link');
  blocked(run(),/synthetic-link.*unsupported tracked entry/);
});

test('rejects both staged-only and worktree-only secret changes',t=>{
  const {git,write,run}=fixture(t);
  write('safe.txt',synthetic);git('add','safe.txt');write('safe.txt','clean worktree');
  blocked(run(),/possible Supabase secret key \(index\)/);
  git('add','safe.txt');write('safe.txt',synthetic);
  blocked(run(),/possible Supabase secret key \(worktree\)/);
});

test('rejects nested environment files and private finance JSON paths',t=>{
  const {git,write,run}=fixture(t);
  write('api/.env.local','synthetic fixture');write('data/private.json','{}');git('add','api/.env.local','data/private.json');
  const result=run();blocked(result,/api\/\.env\.local.*environment file/);assert.match(result.stderr,/data\/private\.json.*personal finance JSON/);
});
