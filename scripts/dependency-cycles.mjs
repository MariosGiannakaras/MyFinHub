import fs from 'node:fs';
import path from 'node:path';
import { moduleSpecifiers } from './runtime-module-specifiers.mjs';
import { findDirectedCycles } from './runtime-module-graph.mjs';

const root=process.cwd();
const sourceRoots=['src','server','api'];
const extensions=['.ts','.tsx'];
const files=[];

function walk(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    if(entry.name==='node_modules'||entry.name.startsWith('.'))continue;
    const full=path.join(dir,entry.name);
    if(entry.isDirectory())walk(full);
    else if(extensions.includes(path.extname(entry.name)))files.push(path.normalize(full));
  }
}
for(const sourceRoot of sourceRoots){
  const full=path.join(root,sourceRoot);
  if(fs.existsSync(full))walk(full);
}
const fileSet=new Set(files);

function resolveRelative(fromFile,specifier){
  if(!specifier.startsWith('.'))return null;
  const base=path.resolve(path.dirname(fromFile),specifier);
  const ext=path.extname(base);
  const candidates=[];
  if(['.js','.jsx','.mjs','.cjs'].includes(ext)){
    const stem=base.slice(0,-ext.length);
    candidates.push(stem+'.ts',stem+'.tsx');
  }else if(ext){
    candidates.push(base);
  }else{
    candidates.push(base+'.ts',base+'.tsx',path.join(base,'index.ts'),path.join(base,'index.tsx'));
  }
  return candidates.map(path.normalize).find(candidate=>fileSet.has(candidate))??null;
}

const parserFixture=[
  "import type { A } from './type-a';",
  "import { type B, type C } from './type-b';",
  "export type { D } from './type-c';",
  "export { type E } from './type-d';",
  "import { type F, G } from './mixed';",
  "import './side-effect';",
  "export { H } from './runtime-export';",
  "const lazy=import('./dynamic');",
].join('\n');
const fixtureSpecs=moduleSpecifiers(parserFixture).sort();
const expectedFixture=['./dynamic','./mixed','./runtime-export','./side-effect'].sort();
if(JSON.stringify(fixtureSpecs)!==JSON.stringify(expectedFixture)){
  throw new Error('Dependency-cycle parser sanity check failed: '+JSON.stringify(fixtureSpecs));
}

const graph=new Map();
for(const file of files){
  const deps=new Set();
  for(const specifier of moduleSpecifiers(fs.readFileSync(file,'utf8'),{fileName:file})){
    const resolved=resolveRelative(file,specifier);
    if(resolved)deps.add(resolved);
  }
  graph.set(file,[...deps].sort());
}

const display=file=>path.relative(root,file).replaceAll(path.sep,'/');
const relativeGraph=new Map([...graph].map(([file,deps])=>[display(file),deps.map(display)]));
const cycles=findDirectedCycles(relativeGraph);

if(cycles.length){
  console.error('Runtime dependency cycles detected ('+cycles.length+'):');
  for(const cycle of cycles)console.error(' - '+cycle.join(' -> '));
  process.exit(1);
}
console.log('Runtime dependency-cycle check passed: '+files.length+' TypeScript modules across '+sourceRoots.join(', ')+'. Type-only edges excluded.');
