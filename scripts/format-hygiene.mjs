import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const roots=['src','server','api','scripts','tests','desktop'];
const extensions=new Set(['.ts','.tsx','.js','.jsx','.mjs','.cjs','.css']);
const ignoredDirectories=new Set(['node_modules','.git','dist','coverage','release','.build']);

function trailingWhitespace(source){
  const findings=[];
  const lines=source.split('\n');
  for(let i=0;i<lines.length;i++){
    if(/[ \t]+\r?$/.test(lines[i]))findings.push(i+1);
  }
  return findings;
}

export function assertFormatHygiene(root){
  const fixture='ok\nnot ok  \n\tbad\t\n';
  if(JSON.stringify(trailingWhitespace(fixture))!==JSON.stringify([2,3])){
    throw new Error('Formatting hygiene sanity check failed.');
  }
  const files=[];
  function walk(dir){
    if(!fs.existsSync(dir))return;
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(ignoredDirectories.has(entry.name))continue;
      const full=path.join(dir,entry.name);
      if(entry.isDirectory())walk(full);
      else if(extensions.has(path.extname(entry.name)))files.push(full);
    }
  }
  for(const sourceRoot of roots)walk(path.join(root,sourceRoot));
  const findings=[];
  for(const file of files.sort()){
    for(const line of trailingWhitespace(fs.readFileSync(file,'utf8'))){
      findings.push(path.relative(root,file).replaceAll(path.sep,'/')+':'+line);
    }
  }
  if(findings.length){
    throw new Error('Formatting hygiene failed: trailing whitespace in '+findings.length+' line(s).\n'+findings.map(finding=>' - '+finding).join('\n'));
  }
  return files.length;
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    if(process.argv.length!==2)throw new Error('Unexpected formatting hygiene arguments.');
    const files=assertFormatHygiene(process.cwd());
    console.log('Formatting hygiene passed: '+files+' source file(s), no trailing whitespace.');
  }catch(error){console.error(error instanceof Error?error.message:'Formatting hygiene failed.');process.exitCode=1;}
}
