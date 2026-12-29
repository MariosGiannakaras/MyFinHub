import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadPlatformParsers, scanPlatformTree } from './clean-code-platform-scan.mjs';

const suite=process.platform==='linux'?'linux':process.platform==='win32'?'windows':null;
if(!suite)throw new Error('Run platform parser fixtures on their owning runner.');
const valid=suite==='linux'?{
  'scripts/fixture.sh':'#!/bin/bash\nif true; then exit 91; fi\n',
  'supabase/config.toml':'[local]\nport=5432\n',
  'public/icon.svg':'<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>',
}:{
  '.github/workflows/fixture.yml':'name: Fixture\non: push\njobs: {}\n',
  'desktop/fixture.ps1':'if ($true) { throw "Must never execute" }\n',
};
const invalid=suite==='linux'?{
  'scripts/fixture.sh':'if true; then\n',
  'supabase/config.toml':'[local\n',
  'public/icon.svg':'<svg xmlns="http://www.w3.org/2000/svg"><path></svg>',
}:{
  '.github/workflows/fixture.yml':'name: Fixture\nname: Duplicate\n',
  'desktop/fixture.ps1':'if ($true) {\n',
};
function fixture(t,files){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-platform-syntax-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe']});
  git('init','-q');git('config','user.name','Syntax fixture');git('config','user.email','fixture@example.invalid');git('config','commit.gpgsign','false');
  for(const [path,source] of Object.entries(files)){
    const full=join(root,path);mkdirSync(dirname(full),{recursive:true});writeFileSync(full,source);
  }
  git('add','--all');git('commit','-qm','synthetic fixture');
  return root;
}
test('checks exact committed platform syntax without executing scripts',t=>{
  const root=fixture(t,{...valid,'src/example.ts':'export const x=1;'});
  const report=scanPlatformTree(root,'HEAD',suite);
  assert.deepEqual(report.totals,{tracked:Object.keys(valid).length+1,checkedFiles:Object.keys(valid).length,other:1,failures:0});
  assert.ok(report.files.every(file=>file.status==='checked'&&/^[a-f0-9]{40,64}$/.test(file.oid)));
  writeFileSync(join(root,Object.keys(valid)[0]),'invalid changed worktree');
  assert.deepEqual(scanPlatformTree(root,'HEAD',suite),report);
});
test('rejects invalid platform syntax and does not emit source excerpts',t=>{
  const root=fixture(t,invalid);
  const report=scanPlatformTree(root,'HEAD',suite);
  assert.equal(report.totals.failures,Object.keys(invalid).length);
  assert.ok(report.files.every(file=>file.status==='failed'));
  assert.ok(report.findings.every(finding=>finding.kind==='syntax-or-parser-failure'));
});
test('fails closed on missing language or missing parser',t=>{
  const root=fixture(t,{'README.md':'fixture'});
  const report=scanPlatformTree(root,'HEAD',suite);
  assert.equal(report.totals.failures,Object.keys(valid).length);
  assert.throws(()=>scanPlatformTree(root,'HEAD',suite,new Map()),/Incomplete platform parser suite/);
  assert.throws(()=>loadPlatformParsers('unsupported'),/Unknown platform/);
});
