import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inventory, parseTree } from './clean-code-inventory.mjs';

const script=fileURLToPath(new URL('./clean-code-inventory.mjs',import.meta.url));
const fixturePaths=['src/lib/money.ts','src/pages/View.tsx','server/index.ts','api/route.ts','supabase/migrations/001.sql','desktop/main.cjs','tests/domain.test.ts','scripts/check.mjs','.github/workflows/ci.yml','quality/defect-patterns.json','public/asset.bin','docs/audit.md','package.json','odd name\twith\tspace.txt','unknown-root-file'];
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-inventory-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-q');
  git('config','user.name','Inventory fixture');
  git('config','user.email','fixture@example.invalid');
  git('config','commit.gpgsign','false');
  // Windows cannot create a filename containing a tab; parser coverage below
  // separately proves NUL-delimited handling of unusual Git paths.
  const paths=fixturePaths.map(path=>process.platform==='win32'?path.replaceAll('\t',' '):path);
  for(const path of paths){
    const full=join(root,path);
    mkdirSync(dirname(full),{recursive:true});
    writeFileSync(full,'synthetic fixture\n');
  }
  git('add','--all');
  git('commit','-qm','initial fixture');
  return {root,git,paths};
}

test('pins the complete committed tree, counts every path and ignores untracked and modified bytes',t=>{
  const {root,git,paths}=fixture(t);
  const first=git('rev-parse','HEAD');
  const before=inventory(root);
  assert.equal(before.commit,first);
  assert.equal(before.tree,git('rev-parse','HEAD^{tree}'));
  assert.equal(before.total,paths.length);
  assert.deepEqual(before.entries.map(entry=>entry.path),[...paths].sort());
  assert.equal(Object.values(before.counts).reduce((a,b)=>a+b,0),before.total);
  assert.deepEqual(before.counts,{'tooling-and-ci':3,'server-and-api':2,desktop:1,documentation:1,'root-and-other':3,'assets-and-evidence':1,'domain-and-state':1,frontend:1,database:1,tests:1});
  writeFileSync(join(root,'untracked-private.txt'),'not part of inventory');
  writeFileSync(join(root,'package.json'),'changed working bytes');
  assert.deepEqual(inventory(root),before);
  git('add','package.json');
  git('commit','-qm','second fixture');
  assert.notEqual(inventory(root).tree,before.tree);
  assert.deepEqual(inventory(root,first),before);
  const cli=spawnSync(process.execPath,[script,'--ref',first],{cwd:root,encoding:'utf8'});
  assert.equal(cli.status,0,cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout),before);
});

test('handles NUL-separated paths and retains symlinks and submodules as review items',()=>{
  const id='a'.repeat(40);
  const entries=parseTree(Buffer.from(`100644 blob ${id}\tname\twith\nwhitespace\0`+`120000 blob ${id}\tsrc/link\0`+`160000 commit ${id}\tvendor/submodule\0`));
  assert.deepEqual(entries.map(entry=>[entry.path,entry.surface]),[['name\twith\nwhitespace','root-and-other'],['src/link','special-git-entries'],['vendor/submodule','special-git-entries']]);
});

test('rejects malformed, truncated, duplicate and invalid UTF-8 tree data',()=>{
  const id='b'.repeat(40);
  const record=`100644 blob ${id}\tfile\0`;
  for(const invalid of ['',record.slice(0,-1),record+record,`100644 commit ${id}\tfile\0`,`100644 blob invalid\tfile\0`,`100644 blob ${id}\t../file\0`]){
    assert.throws(()=>parseTree(Buffer.from(invalid)));
  }
  assert.throws(()=>parseTree(Buffer.from([0xff,0])));
});

test('fails closed for missing refs, invalid arguments and non-repository contexts',t=>{
  const {root}=fixture(t);
  const outside=mkdtempSync(join(tmpdir(),'myfinhub-not-repo-'));
  t.after(()=>rmSync(outside,{recursive:true,force:true}));
  for(const [cwd,args] of [[root,['--ref','not-a-real-ref']],[root,['--unexpected']],[outside,[]]]){
    const result=spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8'});
    assert.notEqual(result.status,0);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,/Clean-code inventory failed/);
  }
});
