import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inspectCss, loadCssParser, scanConfigTree } from './clean-code-config-scan.mjs';

const postcss=loadCssParser();

function fixture(t,files){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-config-scan-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe']});
  git('init','-q');git('config','user.name','Audit fixture');git('config','user.email','fixture@example.invalid');git('config','commit.gpgsign','false');
  for(const [path,source] of Object.entries(files)){
    const file=join(root,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,source);
  }
  git('add','--all');git('commit','-qm','fixture');
  return root;
}

test('uses CSS parser and treats repeated declarations as advisory signals only',()=>{
  const css='@import "./base.css";\na { color:red; color:red; color:blue!important; }\nb {color:red;}';
  const report=inspectCss(postcss,'fixture.css',css);
  assert.equal(report.rules,2);
  assert.equal(report.declarations,4);
  assert.equal(report.important,1);
  assert.equal(report.imports,1);
  assert.equal(report.signals.length,1);
  assert.throws(()=>inspectCss(postcss,'bad.css','a { color: red;'));
});

test('accounts for exact committed CSS, JSON, manifest, SQL and other entries',t=>{
  const root=fixture(t,{'src/main.css':'a{color:red}','settings.json':'{}','public/manifest.webmanifest':'{}','supabase/migrations/20261201000000_fixture.sql':'select 1;','tests/example.ts':'export const x=1;'});
  const report=scanConfigTree(root,'HEAD',postcss);
  assert.deepEqual(report.totals,{tracked:5,checkedFiles:4,other:1,failures:0,migrations:1});
  writeFileSync(join(root,'settings.json'),'{bad');
  assert.deepEqual(scanConfigTree(root,'HEAD',postcss),report);
});

test('rejects invalid CSS/JSON, migration names and duplicate timestamps',t=>{
  const root=fixture(t,{'bad.css':'a{','bad.json':'{bad','supabase/migrations/20261201000000_a.sql':'select 1;','supabase/migrations/20261201000000_b.sql':'select 2;','supabase/migrations/20261301000000_invalid.sql':'select 3;','supabase/migrations/wrong.sql':'select 4;'});
  const report=scanConfigTree(root,'HEAD',postcss);
  assert.equal(report.totals.failures,5);
  assert.equal(report.totals.migrations,1);
  assert.equal(report.findings.length,5);
  assert.ok(report.findings.every(item=>item.kind==='syntax-or-inventory-check-failed'));
});
