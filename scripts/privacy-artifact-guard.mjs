import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { TextDecoder } from 'node:util';
import { extname, resolve } from 'node:path';

const root=resolve('dist');
const maxBytes=64*1024*1024;
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const textExtensions=new Set(['.html','.htm','.js','.mjs','.cjs','.css','.json','.webmanifest','.svg','.txt','.xml','.map','.md','.csv','.yaml','.yml','.toml','.ts']);
const binaryExtensions=new Set(['.png','.jpg','.jpeg','.ico','.webp','.avif','.gif','.woff','.woff2','.ttf','.otf','.wasm','.gz']);
const violations=[];
const relative=file=>file.slice(root.length+1).replaceAll('\\','/');
let scanned=0,binary=0;

// Never follow a symlink or silently ignore an unknown artifact. Known binary
// types are counted separately; this is a text privacy scan, not binary
// secret extraction or cryptographic supply-chain verification.
function* walk(dir){
  for(const name of readdirSync(dir).sort()){
    const file=resolve(dir,name);
    const stat=lstatSync(file);
    if(stat.isDirectory())yield* walk(file);
    else if(!stat.isFile())violations.push(relative(file)+': unsupported nonregular artifact');
    else if(textExtensions.has(extname(file).toLowerCase())){
      if(stat.size>maxBytes)violations.push(relative(file)+': text artifact exceeds verification limit');
      else yield file;
    }else if(binaryExtensions.has(extname(file).toLowerCase()))binary++;
    else violations.push(relative(file)+': unclassified artifact type');
  }
}

const forbiddenLiterals=[
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CARD_VAULT_KEY',
  'CARD_VAULT_KEY_VERSION',
  '__Host-rheomiq_refresh',
  'rheomiq_refresh',
  'BEGIN PRIVATE KEY',
  'BEGIN RSA PRIVATE KEY',
];

const secretPatterns=[
  {name:'Supabase secret key',re:/sb_secret_[A-Za-z0-9_-]{20,}/g},
  {name:'JWT-like credential',re:/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g},
  {name:'credentialed PostgreSQL URL',re:/postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]{8,}@/gi},
];

function digitsOnly(value){return value.replace(/\D/g,'')}
function luhn(value){
  const digits=digitsOnly(value);
  if(digits.length<13||digits.length>19||/^0+$/.test(digits))return false;
  let sum=0,alternate=false;
  for(let i=digits.length-1;i>=0;i-=1){
    let n=Number(digits[i]);
    if(alternate){n*=2;if(n>9)n-=9}
    sum+=n;alternate=!alternate;
  }
  return sum%10===0;
}

try{
  if(!lstatSync(root).isDirectory()||!lstatSync(resolve(root,'index.html')).isFile()||lstatSync(resolve(root,'index.html')).size===0)throw new Error('Missing build entry');
  for(const file of walk(root)){
    const label=relative(file);
    let text;
    try{
      const bytes=readFileSync(file);
      if(bytes.length>maxBytes)throw new Error('Artifact exceeds verification limit');
      text=decoder.decode(bytes);
    }catch{
      violations.push(label+': cannot verify text artifact');
      continue;
    }
    scanned++;
    for(const literal of forbiddenLiterals){
      if(text.includes(literal))violations.push(label+': forbidden runtime secret marker '+literal);
    }
    for(const {name,re} of secretPatterns){
      re.lastIndex=0;
      if(re.test(text))violations.push(label+': possible '+name);
    }
    // Report only the failure class, never even a partial card number.
    for(const candidate of text.matchAll(/(?:\d[ -]?){13,19}/g)){
      if(luhn(candidate[0])){
        violations.push(label+': possible payment-card PAN');
        break;
      }
    }
  }
  if(scanned===0)violations.push('No text artifacts verified');
}catch{
  // Filesystem exceptions may contain private paths. Do not echo raw errors.
  violations.push('Cannot verify complete release artifact tree');
}

if(violations.length){
  console.error('Release privacy artifact guard failed:\n'+violations.map(item=>`- ${item}`).join('\n'));
  process.exit(1);
}
console.log('Release privacy artifact guard passed ('+scanned+' text files verified; '+binary+' known binary files accounted for).');
