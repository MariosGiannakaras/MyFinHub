import { lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertLockfileCoherence } from './lockfile-coherence.mjs';
import { validateRegistry } from './defect-preflight.mjs';
import { assertFormatHygiene } from './format-hygiene.mjs';

// The portable tier must work in the normal Vercel source export (root npm
// install only, no Git metadata). The full committed-source parser, privacy,
// type/behavior, dependency audit and semantic closure gates remain in CI.
const requiredRoots=['src','server','api','scripts','tests','desktop','quality'];
const requiredFiles=['index.html','src/main.tsx','server/index.ts','api/tsconfig.json',
  'desktop/prepare-build.mjs','tsconfig.json','tsconfig.app.json','tsconfig.node.json',
  'quality/defect-patterns.json'];

function requireInput(root,path,kind){
  let stat;
  try{stat=lstatSync(join(root,path));}catch{throw new Error('Missing required pre-build input: '+path);}
  if(kind==='directory'?!stat.isDirectory():!stat.isFile()||stat.size===0){
    throw new Error('Invalid required pre-build input: '+path);
  }
}

export function assertSourceQualityPreflight(root){
  for(const path of requiredRoots)requireInput(root,path,'directory');
  for(const path of requiredFiles)requireInput(root,path,'file');
  assertLockfileCoherence(root);
  let registry;
  try{registry=JSON.parse(readFileSync(join(root,'quality/defect-patterns.json'),'utf8'));}
  catch{throw new Error('Cannot verify pre-build defect registry.');}
  const errors=validateRegistry(registry,root);
  if(errors.length)throw new Error('Pre-build defect registry failed: '+errors.join('; '));
  const sourceFiles=assertFormatHygiene(root);
  if(sourceFiles===0)throw new Error('Pre-build formatting scope is empty.');
  return {sourceFiles,defectPatterns:registry.patterns.length};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    if(process.argv.length!==2)throw new Error('Unexpected source-quality preflight arguments.');
    const result=assertSourceQualityPreflight(fileURLToPath(new URL('../',import.meta.url)));
    console.log('Portable source-quality preflight passed: coherent lockfiles, '+result.defectPatterns+' defect patterns, '+result.sourceFiles+' formatting inputs.');
  }catch(error){
    console.error(error instanceof Error?error.message:'Source-quality preflight failed.');
    process.exitCode=1;
  }
}
