import { createHash, createPublicKey, verify, X509Certificate } from 'node:crypto';

// Android Key Attestation OID 1.3.6.1.4.1.11129.2.1.17.
// Accept only definite, minimally encoded DER; no attacker-controlled ASN.1
// recursion or general-purpose certificate trust store.
const ATTESTATION = '2b06010401d679020111';
// This dedicated staging branch is never a production deployment.
const APP = 'app.myfinhub.android.staging';
const STAGING_SUPABASE_URL = 'https://ikbhuofrkdhbojeecxmf.supabase.co';
const PRODUCTION_SIGNER = '4fbb940a1b51ab62b73d3b7a5b47f45c140f35c56c4a524734145999871ccb53';
const MAX_CERT = 8192;
const MAX_CHAIN = 8;
const HEX64 = /^[0-9a-f]{64}$/;
export const NONCE = /^[A-Za-z0-9_-]{43}$/;
type Der = { cls:number; tag:number; constructed:boolean; data:Buffer };
function fail(): never { throw new Error('BIOMETRIC_PROOF_REJECTED'); }
function readDer(buf:Buffer, offset:number): [Der,number] {
  let i=offset;
  if(i>=buf.length)fail();
  const head=buf[i++],cls=head>>>6,constructed=(head&32)!==0;
  let tag=head&31;
  if(tag===31){
    tag=0;let count=0,part:number;
    do{
      if(i>=buf.length||++count>4)fail();
      part=buf[i++];
      if(count===1&&(part&127)===0)fail();
      tag=tag*128+(part&127);
    }while(part&128);
    if(tag<31)fail();
  }
  if(i>=buf.length)fail();
  let length=buf[i++];
  if(length&128){
    const count=length&127;
    if(count===0||count>3||i+count>buf.length||buf[i]===0)fail();
    length=0;
    for(let n=0;n<count;n++)length=length*256+buf[i++];
    if(length<128)fail();
  }
  if(length>buf.length-i)fail();
  return [{cls,tag,constructed,data:buf.subarray(i,i+length)},i+length];
}
function one(raw:Buffer):Der { const [node,end]=readDer(raw,0);if(end!==raw.length)fail();return node; }
function children(node:Der):Der[]{
  if(!node.constructed)fail();
  const out:Der[]=[];let i=0;
  while(i<node.data.length){if(out.length>=128)fail();const [child,end]=readDer(node.data,i);out.push(child);i=end;}
  return out;
}
function kind(node:Der|undefined,tag:number,constructed=false):Der{
  if(!node||node.cls!==0||node.tag!==tag||node.constructed!==constructed)fail();
  return node;
}
function seq(node:Der|undefined):Der[]{return children(kind(node,16,true));}
function bytes(node:Der|undefined):Buffer{return kind(node,4).data;}
function uint(node:Der|undefined,tag=2):number{
  const b=kind(node,tag).data;
  if(!b.length||b.length>5||(b[0]&128)!==0||(b.length>1&&b[0]===0&&!(b[1]&128)))fail();
  let n=0;for(const byte of b)n=n*256+byte;return n;
}
function flag(node:Der|undefined):boolean{
  const b=kind(node,1).data;if(b.length!==1||(b[0]!==0&&b[0]!==255))fail();return b[0]===255;
}
function authList(node:Der):Map<number,Der>{
  const map=new Map<number,Der>();
  for(const entry of seq(node)){
    if(entry.cls!==2||!entry.constructed||map.has(entry.tag))fail();
    map.set(entry.tag,one(entry.data));
  }
  return map;
}
function setInts(node:Der|undefined){return children(kind(node,17,true)).map(n=>uint(n));}

type BiometricTrust={roots:X509Certificate[];signerDigest:string;bridgeKey:Buffer};
type BiometricMaterial={spki:string;serials:string[];validUntil:number;root:string;signer:string};
export function decodeCanonical(value:unknown,min:number,max:number):Buffer{
  if(typeof value!=='string'||value.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(value))fail();
  const b=Buffer.from(value,'base64url');
  if(b.length<min||b.length>max||b.toString('base64url')!==value)fail();
  return b;
}
function sha256(raw:Buffer|string){return createHash('sha256').update(raw).digest('hex');}
function serial(cert:X509Certificate){return cert.serialNumber.toLowerCase().replace(/^0+(?=[0-9a-f])/,'');}
function fingerprint(cert:X509Certificate){return sha256(cert.raw);}

export function configuredBiometricTrust():BiometricTrust|null{
  const env=process.env;
  const usb=env.MYFINHUB_ANDROID_USB_TEST==='1'&&env.SUPABASE_URL==='http://127.0.0.1:54321'&&
    env.RHEOMIQ_HOST==='127.0.0.1'&&env.RHEOMIQ_PORT==='4317'&&!env.VERCEL&&!env.VERCEL_ENV&&!env.RHEOMIQ_DESKTOP;
  if(!usb&&(env.MYFINHUB_ANDROID_USB_TEST||env.SUPABASE_URL!==STAGING_SUPABASE_URL))return null;
  const secret=process.env.MYFINHUB_ANDROID_BIOMETRIC_BRIDGE_KEY_HEX;
  const signer=process.env.MYFINHUB_ANDROID_APK_SIGNER_SHA256;
  const roots=process.env.MYFINHUB_ANDROID_ATTESTATION_ROOTS_JSON;
  if(!secret||!signer||!roots||!HEX64.test(secret)||!HEX64.test(signer)||signer===PRODUCTION_SIGNER||roots.length>50000)return null;
  try{
    const values:unknown=JSON.parse(roots);
    if(!Array.isArray(values)||values.length<1||values.length>4)return null;
    const certs=values.map(value=>new X509Certificate(decodeCanonical(value,128,MAX_CERT)));
    if(certs.some(cert=>!cert.ca||!cert.checkIssued(cert)||!cert.verify(cert.publicKey)))return null;
    return {roots:certs,signerDigest:signer,bridgeKey:Buffer.from(secret,'hex')};
  }catch{return null;}
}

function certExtensions(cert:X509Certificate):Map<string,{critical:boolean;value:Buffer}>{
  const root=seq(one(cert.raw));
  if(root.length!==3)fail();
  const tbs=seq(root[0]);
  const ext=tbs.filter(x=>x.cls===2&&x.tag===3);
  if(ext.length>1)fail();
  const result=new Map<string,{critical:boolean;value:Buffer}>();
  if(!ext.length)return result;
  for(const node of seq(one(ext[0].data))){
    const items=seq(node);
    if(items.length!==2&&items.length!==3)fail();
    const oid=kind(items[0],6).data.toString('hex');
    if(result.has(oid))fail();
    const critical=items.length===3?flag(items[1]):false;
    // Do not ignore a critical constraint that this narrow verifier doesn't implement.
    if(critical&&!['551d13','551d0f'].includes(oid))fail();
    result.set(oid,{critical,value:bytes(items[items.length-1])});
  }
  return result;
}

function checkCaLimits(extensions:ReturnType<typeof certExtensions>,caBelow:number){
  const basic=extensions.get('551d13');
  if(!basic)fail();
  const fields=seq(one(basic.value));
  if(fields.length<1||fields.length>2||!flag(fields[0]))fail();
  if(fields.length===2&&caBelow>uint(fields[1]))fail();
  const usage=extensions.get('551d0f');
  if(usage){
    const b=kind(one(usage.value),3).data;
    if(b.length<2||b[0]>7||!(b[1]&4))fail(); // keyCertSign
  }
}

/** Certificate-chain trust and the specific hardware-enforced authorizations.
 * The signature proving possession is checked separately over the fresh nonce. */
export function verifyHardwareAttestation(rawChain:unknown,nonce:string,trust:BiometricTrust,now=Date.now()):BiometricMaterial{
  return verifyAttestation(rawChain,nonce,trust,now,'biometric');
}

/** Independent native app identity only. The local PIN/biometric gate is
 * enforced by the signed Android app; this key does not attest a PIN entry. */
export function verifyNativeAppAttestation(rawChain:unknown,nonce:string,trust:BiometricTrust,now=Date.now()):BiometricMaterial{
  return verifyAttestation(rawChain,nonce,trust,now,'native');
}

function verifyAttestation(rawChain:unknown,nonce:string,trust:BiometricTrust,now:number,policy:'biometric'|'native'):BiometricMaterial{
  if(!Array.isArray(rawChain)||rawChain.length<2||rawChain.length>MAX_CHAIN||!NONCE.test(nonce))fail();
  const chain=rawChain.map(value=>new X509Certificate(decodeCanonical(value,128,MAX_CERT)));
  const last=chain[chain.length-1];
  let anchor=trust.roots.find(root=>root.raw.equals(last.raw));
  if(!anchor){
    anchor=trust.roots.find(root=>last.checkIssued(root)&&last.verify(root.publicKey));
    if(!anchor||chain.length===MAX_CHAIN)fail();
    chain.push(anchor);
  }
  if(!anchor.ca||!anchor.checkIssued(anchor)||!anchor.verify(anchor.publicKey))fail();
  if(new Set(chain.map(fingerprint)).size!==chain.length)fail();
  let validUntil=Number.MAX_SAFE_INTEGER;
  for(let i=0;i<chain.length;i++){
    const cert=chain[i];
    const start=Date.parse(cert.validFrom),end=Date.parse(cert.validTo);
    if(!Number.isFinite(start)||!Number.isFinite(end)||now<start||now>=end)fail();
    validUntil=Math.min(validUntil,end);
    const extensions=certExtensions(cert);
    if(i===0){if(cert.ca)fail();}
    else{
      if(!cert.ca||extensions.has(ATTESTATION))fail();
      checkCaLimits(extensions,i-1);
    }
    if(i+1<chain.length&&(!cert.checkIssued(chain[i+1])||!cert.verify(chain[i+1].publicKey)))fail();
  }
  const leaf=chain[0];
  const ext=certExtensions(leaf).get(ATTESTATION);
  if(!ext)fail();
  const fields=seq(one(ext.value));
  if(fields.length!==8||![1,2].includes(uint(fields[1],10))||![1,2].includes(uint(fields[3],10)))fail();
  if(!bytes(fields[4]).equals(decodeCanonical(nonce,32,32)))fail();
  // Independent policies: hardware P-256/SHA-256/generated-key and verified
  // boot/app identity are mandatory in both. The existing biometric route
  // still requires per-use biometric-only authentication; native app identity
  // allows only an explicitly hardware-enforced noAuthRequired signing key.
  const sw=authList(fields[6]),hw=authList(fields[7]);
  const purpose=setInts(hw.get(1)),digest=setInts(hw.get(5));
  if(!purpose.includes(2)||purpose.some(x=>x!==2&&x!==3)||digest.length!==1||digest[0]!==4||
    uint(hw.get(2))!==3||uint(hw.get(3))!==256||uint(hw.get(10))!==1||uint(hw.get(702))!==0||
    [1,2,3,5,10,702,704].some(tag=>sw.has(tag)))fail();
  if(policy==='biometric'){
    if(uint(hw.get(504))!==2||
      [503,600].some(tag=>hw.has(tag)||sw.has(tag))||
      sw.has(504)||sw.has(505)||(hw.has(505)&&uint(hw.get(505))!==0))fail();
  }else{
    if(kind(hw.get(503),5).data.length!==0||sw.has(503)||
      [502,504,505,507,508,509,600].some(tag=>hw.has(tag)||sw.has(tag)))fail();
  }
  const boot=seq(hw.get(704));
  if(boot.length<3||boot.length>4||!bytes(boot[0]).length||!flag(boot[1])||uint(boot[2],10)!==0)fail();
  if(sw.has(709)===hw.has(709))fail();
  const appId=seq(one(bytes(sw.get(709)??hw.get(709))));
  if(appId.length!==2)fail();
  const packages=children(kind(appId[0],17,true)),signers=children(kind(appId[1],17,true));
  if(packages.length!==1||signers.length!==1)fail();
  const pkg=seq(packages[0]);
  if(pkg.length!==2||!bytes(pkg[0]).equals(Buffer.from(APP))||bytes(signers[0]).toString('hex')!==trust.signerDigest)fail();
  if(leaf.publicKey.asymmetricKeyType!=='ec'||leaf.publicKey.asymmetricKeyDetails?.namedCurve!=='prime256v1')fail();
  return {spki:leaf.publicKey.export({type:'spki',format:'der'}).toString('base64url'),
    serials:chain.map(serial),validUntil,root:fingerprint(anchor),signer:trust.signerDigest};
}

export function parseBiometricMaterial(value:unknown,trust:BiometricTrust,now=Date.now()):BiometricMaterial{
  if(typeof value!=='string'||value.length>8192)fail();
  const obj=JSON.parse(value) as BiometricMaterial;
  if(!obj||Object.keys(obj).sort().join(',')!=='root,serials,signer,spki,validUntil'||
    !Number.isSafeInteger(obj.validUntil)||now>=obj.validUntil||
    obj.signer!==trust.signerDigest||!trust.roots.some(root=>fingerprint(root)===obj.root)||
    !Array.isArray(obj.serials)||obj.serials.length<2||obj.serials.length>MAX_CHAIN||
    obj.serials.some(s=>typeof s!=='string'||!/^[0-9a-f]{1,64}$/.test(s)))fail();
  const key=createPublicKey({key:decodeCanonical(obj.spki,64,256),format:'der',type:'spki'});
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')fail();
  return obj;
}
export function biometricMessage(mode:'enroll'|'unlock',nonce:string):Buffer{
  if(!NONCE.test(nonce))fail();
  decodeCanonical(nonce,32,32);
  return Buffer.from('myfinhub-android-biometric/v1\n'+mode+'\n'+nonce,'ascii');
}
export function verifyBiometricSignature(material:BiometricMaterial,mode:'enroll'|'unlock',nonce:string,signature:unknown):void{
  const key=createPublicKey({key:decodeCanonical(material.spki,64,256),format:'der',type:'spki'});
  if(!verify('sha256',biometricMessage(mode,nonce),key,decodeCanonical(signature,8,80)))fail();
}

let revokedCache:{until:number;serials:Set<string>}|null=null;
/** Only a recent successful, bounded Google status response is acceptable. */
export async function assertAttestationNotRevoked(material:BiometricMaterial,now=Date.now()):Promise<void>{
  if(!revokedCache||revokedCache.until<=now){
    const response=await fetch('https://android.googleapis.com/attestation/status',{
      redirect:'error',signal:AbortSignal.timeout(8000),headers:{accept:'application/json'},cache:'no-store',
    });
    if(!response.ok||!response.body)fail();
    const reader=response.body.getReader(),chunks:Buffer[]=[];let size=0;
    try{
      while(true){const {done,value}=await reader.read();if(done)break;
        size+=value.length;if(size>4*1024*1024)fail();chunks.push(Buffer.from(value));}
    }finally{await reader.cancel().catch(()=>{});}
    const status=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {entries?:unknown};
    if(!status||!status.entries||typeof status.entries!=='object'||Array.isArray(status.entries))fail();
    const serials=new Set<string>();
    for(const entry of Object.keys(status.entries)){
      if(!/^[a-fA-F0-9]{1,64}$/.test(entry))fail();
      serials.add(entry.toLowerCase().replace(/^0+(?=[0-9a-f])/,''));
    }
    revokedCache={until:now+5*60_000,serials};
  }
  if(material.serials.some(s=>revokedCache!.serials.has(s)))fail();
}
