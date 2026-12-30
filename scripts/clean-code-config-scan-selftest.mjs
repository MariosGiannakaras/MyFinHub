import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectCss, inspectTrackedCssImports, loadCssParser, scanConfigTree } from './clean-code-config-scan.mjs';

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
  assert.deepEqual(report.importReferences,[{line:1,kind:'relative',specifier:'./base.css'}]);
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

test('resolves literal stylesheet imports against committed Git objects without treating package or remote imports as local',t=>{
  const root=fixture(t,{
    'src/root.css':"@import './base.css';\n@IMPORT url(\"./nested/child.css\") layer(theme) screen;\n@import url(./base.css);\n@import 'some-package/theme.css';\n@import url(https://example.invalid/style.css);\n@import './base.css?loader';",
    'src/base.css':'a{color:red}',
    'src/nested/child.css':"@import '../base.css' supports(display:grid);",
  });
  const result=scanConfigTree(root,'HEAD',postcss);
  assert.equal(result.totals.failures,0);
  assert.equal(result.cssImports.stylesheets,3);
  assert.equal(result.cssImports.resolvedReferences,4);
  assert.equal(result.cssImports.unclassified.length,3);
  assert.deepEqual(result.cssImports.cycles,[]);
  assert.deepEqual(result.cssImports.edges.map(({path,target})=>[path,target]),[
    ['src/nested/child.css','src/base.css'],
    ['src/root.css','src/base.css'],
    ['src/root.css','src/nested/child.css'],
    ['src/root.css','src/base.css'],
  ]);
  writeFileSync(join(root,'src/root.css'),"@import './missing.css';");
  assert.deepEqual(scanConfigTree(root,'HEAD',postcss),result);
});

test('rejects missing, escaping, non-stylesheet and cyclic CSS imports in the CLI',t=>{
  const root=fixture(t,{
    'src/a.css':"@import './b.css';\n@import './missing.css';\n@import '../../outside.css';\n@import './data.json';",
    'src/b.css':"@import './a.css';",
    'src/data.json':'{}',
    'self.css':"@import './self.css';",
  });
  const result=scanConfigTree(root,'HEAD',postcss);
  assert.equal(result.totals.failures,5);
  assert.equal(result.findings.filter(row=>row.kind==='css-import-target-unavailable').length,3);
  assert.deepEqual(result.cssImports.cycles,[['self.css','self.css'],['src/a.css','src/b.css','src/a.css']]);
  const cli=fileURLToPath(new URL('./clean-code-config-scan.mjs',import.meta.url));
  const command=spawnSync(process.execPath,[cli],{cwd:root,encoding:'utf8'});
  assert.equal(command.status,1,command.stderr);
  assert.deepEqual(JSON.parse(command.stdout),result);
});

test('does not resolve a local CSS import merely because a tracked symbolic link has that name',t=>{
  const files=[{path:'src/root.css',oid:'root',language:'css',status:'checked',...inspectCss(postcss,'src/root.css',"@import './linked.css';")}];
  const entries=[{path:'src/root.css',oid:'root',type:'blob',mode:'100644'},{path:'src/linked.css',oid:'link',type:'blob',mode:'120000'}];
  const report=inspectTrackedCssImports(files,entries);
  assert.equal(report.resolvedReferences,0);
  assert.equal(report.findings[0].kind,'css-import-target-unavailable');
});
