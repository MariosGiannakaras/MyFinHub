import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import { inventory } from './clean-code-inventory.mjs';

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const maxBytes=8*1024*1024;
const suites={linux:['.sh','.toml','.svg'],windows:['.yaml','.yml','.ps1']};
const powershellParser=[
  '$ErrorActionPreference = "Stop"',
  '[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)',
  '$source = [Console]::In.ReadToEnd()',
  '$tokens = $null; $errors = $null',
  '$null = [System.Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)',
  'if ($errors.Count -ne 0) { exit 1 }',
  'exit 0',
].join('; ');

function syntaxOnly(command,args,source,env){
  const result=spawnSync(command,args,{
    input:source,encoding:'utf8',timeout:15_000,maxBuffer:1024*1024,
    env,windowsHide:true,stdio:['pipe','pipe','pipe'],
  });
  // Diagnostics may quote source text. Never include stdout/stderr in audit evidence.
  if(result.error||result.signal||result.status===null)throw new Error('Required syntax parser unavailable or interrupted');
  if(result.status!==0)throw new Error('Syntax parser rejected source');
}

export function loadPlatformParsers(suite){
  if(suite==='linux'){
    if(process.platform!=='linux')throw new Error('Linux parser suite requires Linux');
    const env={PATH:'/usr/bin:/bin',LANG:'C.UTF-8'};
    return new Map([
      ['.sh',source=>syntaxOnly('bash',['--noprofile','--norc','-n'],source,env)],
      ['.toml',source=>syntaxOnly('python3',['-I','-c','import sys,tomllib; tomllib.loads(sys.stdin.read())'],source,env)],
      ['.svg',source=>syntaxOnly('python3',['-I','-c','import sys,xml.etree.ElementTree as ET; source=sys.stdin.read(); assert "<!DOCTYPE" not in source.upper(); root=ET.fromstring(source); assert root.tag=="{http://www.w3.org/2000/svg}svg"'],source,env)],
    ]);
  }
  if(suite==='windows'){
    if(process.platform!=='win32')throw new Error('Windows parser suite requires Windows');
    // Reuse the explicitly declared, locked desktop parser; no new install
    // or Git-independent build requirement. YAML syntax, not Actions semantics.
    const require=createRequire(new URL('../desktop/package.json',import.meta.url));
    const lock=JSON.parse(readFileSync(new URL('../desktop/package-lock.json',import.meta.url),'utf8'));
    const expected=lock.packages?.['node_modules/js-yaml']?.version;
    if(!expected||require('js-yaml/package.json').version!==expected)throw new Error('YAML parser does not match desktop lockfile');
    const yaml=require('js-yaml');
    const parseYaml=source=>yaml.loadAll(source,{schema:yaml.CORE_SCHEMA});
    return new Map([
      ['.yaml',parseYaml],['.yml',parseYaml],
      ['.ps1',source=>syntaxOnly('pwsh',['-NoLogo','-NoProfile','-NonInteractive','-Command',powershellParser],source,process.env)],
    ]);
  }
  throw new Error('Unknown platform parser suite');
}

export function scanPlatformTree(cwd,ref,suite,parsers=loadPlatformParsers(suite)){
  const extensions=suites[suite];
  if(!extensions||extensions.some(ext=>typeof parsers.get(ext)!=='function'))throw new Error('Incomplete platform parser suite');
  const tracked=inventory(cwd,ref);
  const files=[],findings=[];
  for(const entry of tracked.entries){
    const extension=extname(entry.path).toLowerCase();
    if(!extensions.includes(extension))continue;
    const row={path:entry.path,oid:entry.oid,surface:entry.surface,language:extension.slice(1)};
    try{
      if(entry.type!=='blob'||!['100644','100755'].includes(entry.mode))throw new Error('Unsupported configuration entry');
      const source=decoder.decode(execFileSync('git',['-C',cwd,'cat-file','blob',entry.oid],{
        maxBuffer:maxBytes,stdio:['ignore','pipe','pipe'],
      }));
      if(!source.trim())throw new Error('Empty configuration');
      parsers.get(extension)(source);
      row.status='checked';
    }catch{
      row.status='failed';
      findings.push({path:entry.path,language:row.language,kind:'syntax-or-parser-failure'});
    }
    files.push(row);
  }
  // Existing suites are mandatory: an accidentally emptied selection is not a pass.
  const groups=suite==='linux'?[['.sh'],['.toml'],['.svg']]:[['.yaml','.yml'],['.ps1']];
  for(const group of groups){
    if(!files.some(row=>group.includes('.'+row.language)))findings.push({language:group.join('/'),kind:'missing-required-language'});
  }
  return {schemaVersion:1,commit:tracked.commit,tree:tracked.tree,suite,
    totals:{tracked:tracked.total,checkedFiles:files.length,other:tracked.total-files.length,failures:findings.length},files,findings};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    if(process.argv.length!==3||!Object.hasOwn(suites,process.argv[2]))throw new Error('Usage: node scripts/clean-code-platform-scan.mjs linux|windows');
    const report=scanPlatformTree(process.cwd(),'HEAD',process.argv[2]);
    process.stdout.write(JSON.stringify(report,null,2)+'\n');
    if(report.findings.length)process.exitCode=1;
  }catch{console.error('Platform source syntax scan failed to verify input or tooling.');process.exitCode=1;}
}
