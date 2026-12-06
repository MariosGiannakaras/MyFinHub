import { createHash, createHmac } from 'node:crypto';
import { accessTokenAal, assertMutationSessionOrigin, requireSession } from './auth.js';
import { ApiError, handleApi, methodNotAllowed, readJsonBody, sendJson } from './http.js';
import { isOwner } from './storage.js';
import { fetchUpstream } from './upstream.js';
import {
  assertAttestationNotRevoked, configuredBiometricTrust, decodeCanonical, NONCE,
  parseBiometricMaterial, verifyBiometricSignature, verifyHardwareAttestation,
} from './androidBiometricAttestation.js';

type BiometricAction = {action:'begin-enroll';pin:string}|{action:'begin-unlock'}|
  {action:'complete';nonce:string;signature:string;chain?:string[]};
type Challenge = {ownerId:string;sessionId:string;mode:'enroll'|'unlock';nonce:string;material:string|null};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const unavailable=()=>new ApiError(503,'BIOMETRIC_UNAVAILABLE','Η βιομετρική επαλήθευση δεν είναι διαθέσιμη. Χρησιμοποίησε το κοινό PIN.',false);
const rejected=()=>new ApiError(403,'BIOMETRIC_PROOF_REJECTED','Η βιομετρική επαλήθευση δεν επιβεβαιώθηκε.');
const invalid=()=>new ApiError(400,'INVALID_BIOMETRIC_ACTION','Μη έγκυρη βιομετρική ενέργεια.');
function object(raw:unknown):Record<string,unknown>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw invalid();
  return raw as Record<string,unknown>;
}
function permittedKeys(obj:Record<string,unknown>,keys:string[]){
  if(Object.keys(obj).some(key=>!keys.includes(key)))throw invalid();
}
export function parseAndroidBiometricAction(raw:unknown):BiometricAction{
  const obj=object(raw);
  if(obj.action==='begin-enroll'){
    permittedKeys(obj,['action','pin']);
    if(typeof obj.pin!=='string'||!/^[0-9]{4}$/.test(obj.pin))throw invalid();
    return {action:'begin-enroll',pin:obj.pin};
  }
  if(obj.action==='begin-unlock'){permittedKeys(obj,['action']);return {action:'begin-unlock'};}
  if(obj.action==='complete'){
    permittedKeys(obj,['action','nonce','signature','chain']);
    if(typeof obj.nonce!=='string'||!NONCE.test(obj.nonce)||typeof obj.signature!=='string')throw invalid();
    try{
      decodeCanonical(obj.nonce,32,32);decodeCanonical(obj.signature,8,80);
      if(obj.chain!==undefined){
        if(!Array.isArray(obj.chain)||obj.chain.length<2||obj.chain.length>8)throw invalid();
        for(const cert of obj.chain)decodeCanonical(cert,128,8192);
      }
    }catch{throw invalid();}
    return {action:'complete',nonce:obj.nonce,signature:obj.signature,...(obj.chain!==undefined?{chain:obj.chain as string[]}: {})};
  }
  throw invalid();
}
async function rpc(accessToken:string,action:string,fields:Record<string,unknown>={}){
  const url=process.env.SUPABASE_URL?.replace(/\/$/,'');
  const key=process.env.SUPABASE_PUBLISHABLE_KEY;
  if(!url||!key)throw unavailable();
  const response=await fetchUpstream(`${url}/rest/v1/rpc/myfinhub_android_biometric`,{
    method:'POST',headers:{apikey:key,authorization:`Bearer ${accessToken}`,'content-type':'application/json',accept:'application/json'},
    body:JSON.stringify({p_action:action,...fields}),
  },'DATA');
  if(!response.ok){
    if(response.status===401||response.status===403)throw rejected();
    throw unavailable();
  }
  const value=await response.json().catch(()=>null);
  if(!value||typeof value!=='object'||Array.isArray(value)||!('ok' in value)||typeof value.ok!=='boolean')throw unavailable();
  return value as Record<string,unknown>;
}
function parseChallenge(row:Record<string,unknown>,owner:string,nonce:string):Challenge{
  if(row.ok!==true||row.ownerId!==owner||!UUID.test(String(row.ownerId))||!UUID.test(String(row.sessionId))||
    row.nonce!==nonce||(row.mode!=='enroll'&&row.mode!=='unlock')||
    (row.mode==='enroll'?row.material!==null:typeof row.material!=='string'))throw rejected();
  return row as unknown as Challenge;
}

/** A trusted server-only proof is tied to DB-derived identity and one exact nonce/material. */
export function biometricBridgeMac(challenge:Challenge,material:string,key:Buffer):string{
  const hash=createHash('sha256').update(material,'utf8').digest('hex');
  return createHmac('sha256',key).update([
    'myfinhub-android-biometric/v1',challenge.mode,challenge.ownerId,challenge.sessionId,challenge.nonce,hash,
  ].join('\n'),'utf8').digest('hex');
}

export async function handleAndroidBiometricRequest(req:any,res:any){
  await handleApi(res,async()=>{
    const method=String(req.method||'').toUpperCase();
    if(method!=='GET'&&method!=='POST')return methodNotAllowed(res,['GET','POST']);
    const session=await requireSession(req,res,{allowBearer:true});
    // Unlike the existing shared PIN endpoint, this route has no cookie mode.
    if(session.source!=='bearer'||accessTokenAal(session.accessToken)!=='aal2'||!(await isOwner(session.accessToken)))throw rejected();
    const trust=configuredBiometricTrust();
    if(method==='GET'){
      if(!trust)return sendJson(res,200,{available:false,enrolled:false});
      const status=await rpc(session.accessToken,'status');
      if(typeof status.available!=='boolean'||typeof status.enrolled!=='boolean'||
        (status.enrolled&&(!status.available||status.ok!==true)))throw unavailable();
      return sendJson(res,200,{available:status.available,enrolled:status.enrolled});
    }
    assertMutationSessionOrigin(req,session);
    if(!trust)throw unavailable();
    const action=parseAndroidBiometricAction(await readJsonBody(req,96*1024));
    if(action.action==='begin-enroll'||action.action==='begin-unlock'){
      const result=await rpc(session.accessToken,action.action,action.action==='begin-enroll'?{p_pin:action.pin}:{});
      if(result.ok===true&&typeof result.nonce!=='string')throw unavailable();
      return sendJson(res,200,result);
    }
    const challenge=parseChallenge(await rpc(session.accessToken,'read',{p_nonce:action.nonce}),session.user.id,action.nonce);
    let material:string;
    try{
      const enrolled=challenge.mode==='enroll'
        ? verifyHardwareAttestation(action.chain,challenge.nonce,trust)
        : parseBiometricMaterial(challenge.material,trust);
      if(challenge.mode==='unlock'&&action.chain!==undefined)throw rejected();
      verifyBiometricSignature(enrolled,challenge.mode,challenge.nonce,action.signature);
      await assertAttestationNotRevoked(enrolled);
      material=challenge.mode==='enroll'?JSON.stringify(enrolled):challenge.material!;
    }catch{throw rejected();}
    const proof=biometricBridgeMac(challenge,material,trust.bridgeKey);
    // The RPC rechecks owner/session/PIN generation, challenge TTL and HMAC
    // under the row lock before consuming the challenge and issuing any lease.
    return sendJson(res,200,await rpc(session.accessToken,'complete',{
      p_nonce:challenge.nonce,p_material:material,p_mac:proof,
    }));
  });
}
