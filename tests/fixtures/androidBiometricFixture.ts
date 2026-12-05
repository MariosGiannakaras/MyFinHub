// Synthetic PKI generated per test; no real signer, key or personal data.
import { createHash, generateKeyPairSync, sign, type KeyObject, X509Certificate } from 'node:crypto';
const b=(hex:string)=>Buffer.from(hex,'hex');
function der(tag:Buffer|number,content:Buffer){
  const n=content.length;
  const length=n<128?Buffer.from([n]):n<256?Buffer.from([0x81,n]):Buffer.from([0x82,n>>8,n&255]);
  return Buffer.concat([typeof tag==='number'?Buffer.from([tag]):tag,length,content]);
}
const seq=(...values:Buffer[])=>der(0x30,Buffer.concat(values));
const set=(...values:Buffer[])=>der(0x31,Buffer.concat(values.sort(Buffer.compare)));
const octet=(value:Buffer)=>der(4,value);
const oid=(hex:string)=>der(6,b(hex));
const bool=(value:boolean)=>der(1,Buffer.from([value?255:0]));
function integer(value:number,tag=2){
  let hex=value.toString(16);if(hex.length%2)hex='0'+hex;
  let raw=b(hex);if(raw[0]&128)raw=Buffer.concat([Buffer.from([0]),raw]);return der(tag,raw);
}
function explicit(tag:number,value:Buffer){
  if(tag<31)return der(0xa0+tag,value);
  const bytes=[tag&127];for(let n=tag>>7;n>0;n>>=7)bytes.unshift((n&127)|128);
  return der(Buffer.from([0xbf,...bytes]),value);
}
const name=(value:string)=>seq(set(seq(oid('550403'),der(12,Buffer.from(value)))));
const alg=seq(oid('2a8648ce3d040302')); // ecdsaWithSHA256
function extension(id:string,value:Buffer,critical=false){return seq(oid(id),...(critical?[bool(true)]:[]),octet(value));}
function cert(subject:string,issuer:string,publicKey:KeyObject,issuerKey:KeyObject,serial:number,ext:Buffer[]){
  const tbs=seq(explicit(0,integer(2)),integer(serial),alg,name(issuer),
    seq(der(24,Buffer.from('20200101000000Z')),der(24,Buffer.from('20400101000000Z'))),
    name(subject),publicKey.export({type:'spki',format:'der'}),explicit(3,seq(...ext)));
  const signature=sign('sha256',tbs,issuerKey);
  return seq(tbs,alg,der(3,Buffer.concat([Buffer.from([0]),signature])));
}
export const syntheticSignerDigest='aa'.repeat(32);
export const syntheticNonce=Buffer.alloc(32,7).toString('base64url');
export const syntheticNow=Date.UTC(2026,0,1);
type Options={softwareAuth?:boolean;noAuth?:boolean;authTimeout?:number;bootLocked?:boolean;wrongSigner?:boolean;wrongPackage?:boolean;softwareKey?:boolean;nativeApp?:boolean};
export function syntheticAttestation(options:Options={}){
  const root=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const leaf=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const rootDer=cert('Synthetic attestation root','Synthetic attestation root',root.publicKey,root.privateKey,1,[
    extension('551d13',seq(bool(true)),true),extension('551d0f',der(3,b('0204')),true),
  ]);
  const applicationId=seq(set(seq(octet(Buffer.from(options.wrongPackage?'app.myfinhub.android':'app.myfinhub.android.staging')),integer(1))),
    set(octet(b(options.wrongSigner?'bb'.repeat(32):syntheticSignerDigest))));
  const authType=explicit(504,integer(2));
  const software=seq(explicit(709,octet(applicationId)),...(options.softwareAuth?[authType]:[]));
  const hardware=seq(
    explicit(1,set(integer(2))),explicit(2,integer(3)),explicit(3,integer(256)),
    explicit(5,set(integer(4))),explicit(10,integer(1)),
    ...(!options.softwareAuth&&!options.nativeApp?[authType]:[]),
    ...((options.noAuth||options.nativeApp)?[explicit(503,der(5,Buffer.alloc(0)))]:[]),
    ...(options.authTimeout!==undefined?[explicit(505,integer(options.authTimeout))]:[]),
    explicit(702,integer(0)),
    explicit(704,seq(octet(Buffer.alloc(32,1)),bool(options.bootLocked!==false),integer(0,10),octet(Buffer.alloc(32,2)))),
  );
  const record=seq(integer(300),integer(options.softwareKey?0:1,10),integer(300),integer(1,10),
    octet(Buffer.from(syntheticNonce,'base64url')),octet(Buffer.alloc(0)),software,hardware);
  const leafDer=cert('Synthetic Android key','Synthetic attestation root',leaf.publicKey,root.privateKey,2,[
    extension('551d13',seq(),true),extension('2b06010401d679020111',record),
  ]);
  return {chain:[leafDer,rootDer].map(x=>x.toString('base64url')),privateKey:leaf.privateKey,
    trust:{roots:[new X509Certificate(rootDer)],signerDigest:syntheticSignerDigest,bridgeKey:Buffer.alloc(32,3)},
    leafFingerprint:createHash('sha256').update(leafDer).digest('hex')};
}
