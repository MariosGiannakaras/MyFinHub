import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadCssParser } from './clean-code-config-scan.mjs';
import { inspectCompatibilityEntry, scanCompatibilityCss } from './clean-code-css-cascade.mjs';
const postcss=loadCssParser();
const scan=(files,entry='src/styles.css')=>inspectCompatibilityEntry(postcss,entry,file=>{
  if(!Object.hasOwn(files,file))throw new Error('Missing CSS');
  return files[file];
});

test('follows canonical imports in order and matches exact declarations across distinct rules',()=>{
  const report=scan({'src/styles.css':'@import "./a.css"; @import "./b.css";',
    'src/a.css':'a{color:red; background:white}',
    'src/b.css':'b{color:red} a{color:red; color:blue!important} a{color:red}'});
  assert.deepEqual(report.files,['src/styles.css','src/a.css','src/b.css']);
  assert.equal(report.candidateCount,2);
  assert.equal(report.candidates[0].earlier.path,'src/a.css');
  assert.equal(report.candidates[0].later.path,'src/b.css');
  assert.equal(report.candidates[0].property,'color');
  assert.equal(report.candidates[0].important,false);
  assert.ok(report.estimatedEarlierBytes>0);
});

test('does not conflate distinct media/supports/container conditions, precedence or selectors',()=>{
  const report=scan({'src/styles.css':[
    'a{color:red} a{color:red!important} b{color:red}',
    '@media(max-width:680px){a{color:red}}',
    '@media(max-width:980px){a{color:red}}',
    '@supports(display:grid){a{color:red}}',
    '@container panel (max-width:680px){a{color:red}}',
    '@media(max-width:680px){a{color:red}}',
    '@layer{a{color:red}} @layer{a{color:red}}',
    '@keyframes fade{from{opacity:0}to{opacity:1}}',
    'a{ & b{color:red} }',
  ].join('\n')});
  assert.equal(report.candidateCount,1);
  assert.deepEqual(report.candidates[0].context,[{name:'media',params:'(max-width:680px)'}]);
  assert.deepEqual(report.skippedAtRules,{layer:2,keyframes:1,'nested-rule':1});
});

test('rejects missing imports, cycles, conditional imports and paths outside source',()=>{
  for(const files of [
    {'src/styles.css':'@import "./missing.css";'},
    {'src/styles.css':'@import "./styles.css";'},
    {'src/styles.css':'@import "./a.css" screen;','src/a.css':'a{}'},
    {'src/styles.css':'@import "../outside.css";'},
  ])assert.throws(()=>scan(files));
});

test('keeps eager and lazy entries separate and reads only committed Git bytes',t=>{
  const root=mkdtempSync(join(tmpdir(),'myfinhub-css-cascade-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe']});
  git('init','-q');git('config','user.name','Audit fixture');git('config','user.email','fixture@example.invalid');git('config','commit.gpgsign','false');
  for(const [file,source] of Object.entries({'src/styles.css':'a{color:red}',
    'src/styles/workspace-compat.css':'a{color:red}'})){
    mkdirSync(dirname(join(root,file)),{recursive:true});writeFileSync(join(root,file),source);
  }
  git('add','--all');git('commit','-qm','fixture');
  const first=scanCompatibilityCss(root,'HEAD',postcss);
  assert.deepEqual(first.entries.map(e=>e.candidateCount),[0,0]);
  writeFileSync(join(root,'src/styles.css'),'a{color:red} a{color:red}');
  assert.deepEqual(scanCompatibilityCss(root,'HEAD',postcss),first);
});
