import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { assertSourceQualityPreflight } from './source-quality-preflight.mjs';

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-portable-preflight-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  function write(path,content){mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),content);}
  const json=(path,data)=>write(path,JSON.stringify(data));
  for(const file of ['index.html','src/main.tsx','server/index.ts','api/tsconfig.json','desktop/prepare-build.mjs','tsconfig.json','tsconfig.app.json','tsconfig.node.json','scripts/fixture.mjs','tests/fixture.test.ts'])write(file,'{}\n');
  const web={name:'web',version:'1.2.3',engines:{node:'24.x'},dependencies:{fixture:'1.0.0'},devDependencies:{esbuild:'0.28.2',postcss:'8.5.35'}};
  const api={name:'api',devDependencies:{typescript:'5.9.3'}};
  const desktop={name:'desktop',version:web.version,devDependencies:{web:'file:..',electron:'43.9.2','electron-builder':'26.18.0',esbuild:'0.28.2','js-yaml':'4.3.2'}};
  for(const [prefix,manifest] of [['',web],['api/',api],['desktop/',desktop]]){
    json(prefix+'package.json',manifest);
    const lock={name:manifest.name,version:manifest.version,lockfileVersion:3,packages:{'':manifest}};
    if(prefix==='')for(const name of ['esbuild','postcss'])lock.packages['node_modules/'+name]={version:web.devDependencies[name]};
    if(prefix==='desktop/'){
      lock.packages['..']=web;
      lock.packages['node_modules/web']={link:true,resolved:'..'};
      for(const name of ['electron','electron-builder','esbuild','js-yaml'])lock.packages['node_modules/'+name]={version:desktop.devDependencies[name]};
    }
    json(prefix+'package-lock.json',lock);
  }
  json('quality/defect-patterns.json',{version:1,patterns:[{
    id:'FP-001',title:'Synthetic fixture',category:'ci-tooling',severity:'low',
    rootCause:'Synthetic fixture',prevention:'Synthetic fixture',
    paths:['src/main.tsx'],guards:['tests/fixture.test.ts'],
    evidence:['https://github.com/MariosGiannakaras/MyFinHub/issues/655'],
  }]});
  return {root,write,json};
}

test('portable guard accepts coherent complete source without Git or installed packages',t=>{
  const {root}=fixture(t);
  assert.equal(existsSync(join(root,'.git')),false);
  assert.equal(existsSync(join(root,'node_modules')),false);
  assert.deepEqual(assertSourceQualityPreflight(root),{sourceFiles:5,defectPatterns:1});
});
test('portable guard rejects missing or empty required source input',t=>{
  const {root,write}=fixture(t);
  rmSync(join(root,'server'),{recursive:true});
  assert.throws(()=>assertSourceQualityPreflight(root),/Missing required pre-build input: server/);
  write('server/index.ts','');
  assert.throws(()=>assertSourceQualityPreflight(root),/Invalid required pre-build input: server\/index.ts/);
});
test('portable guard rejects changed linked lock snapshot before build',t=>{
  const {root,json}=fixture(t);
  const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  const lock=JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
  pkg.dependencies.fixture='2.0.0';lock.packages[''].dependencies.fixture='2.0.0';
  json('package.json',pkg);json('package-lock.json',lock);
  assert.throws(()=>assertSourceQualityPreflight(root),/linked web snapshot: dependencies differs/);
});
test('portable guard rejects invalid registry or missing regression guard',t=>{
  const {root,write}=fixture(t);
  rmSync(join(root,'tests/fixture.test.ts'));
  assert.throws(()=>assertSourceQualityPreflight(root),/missing test guard/);
  write('quality/defect-patterns.json','{bad');
  assert.throws(()=>assertSourceQualityPreflight(root),/Cannot verify pre-build defect registry/);
});
test('portable guard reuses existing trailing-whitespace scope and ignores generated outputs',t=>{
  const {root,write}=fixture(t);
  write('desktop/.build/output.js','generated  \n');
  write('api/node_modules/example/index.js','third-party  \n');
  assert.doesNotThrow(()=>assertSourceQualityPreflight(root));
  write('src/main.tsx','bad  \n');
  assert.throws(()=>assertSourceQualityPreflight(root),/src\/main.tsx:1/);
});
