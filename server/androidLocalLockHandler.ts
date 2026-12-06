import { createHash, createHmac, createPublicKey, verify } from 'node:crypto';
import { accessTokenAal, assertMutationSessionOrigin, requireSession } from './auth.js';
import { ApiError, handleApi, methodNotAllowed, readJsonBody, sendJson } from './http.js';
import { isOwner } from './storage.js';
import { fetchUpstream } from './upstream.js';
import {
  assertAttestationNotRevoked, configuredBiometricTrust, decodeCanonical, NONCE,
  parseBiometricMaterial, verifyNativeAppAttestation,
} from './androidBiometricAttestation.js';

type Mode='enroll'|'unlock';
type Challenge={ownerId:string;sessionId:string;mode:Mode;nonce:string;material:string|null};
type Action={action:'begin'}|{action:'complete';nonce:string;signature:string;chain?:string[]}|
  {action:'touch'|'revoke';unlockToken:string};
const DOMAIN='myfinhub-android-native-lock/v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const rejected=()=>new ApiError(403,'NATIVE_LOCK_PROOF_REJECTED','Η ασφαλής πρόσβαση της εφαρμογής δεν επιβεβαιώθηκε.');
const unavailable=()=>new ApiError(503,'NATIVE_LOCK_UNAVAILABLE','Η ασφαλής πρόσβαση του Android δεν είναι διαθέσιμη.',false);
const invalid=()=>new ApiError(400,'INVALID_NATIVE_LOCK_ACTION','Μη έγκυρη ενέργεια ξεκλειδώματος.');

export function parseAndroidLocalLockAction(raw:unknown):Action{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw invalid();
  const body=raw as Record<string,unknown>;
  const keys=(allowed:string[])=>{if(Object.keys(body).some(k=>!allowed.includes(k)))throw invalid();};
  if(body.action==='begin'){keys(['action']);return {action:'begin'};}
  if(body.action==='touch'||body.action==='revoke'){
    keys(['action','unlockToken']);
    if(typeof body.unlockToken!=='string')throw invalid();
    try{decodeCanonical(body.unlockToken,32,32);}catch{throw invalid();}
    return {action:body.action,unlockToken:body.unlockToken};
  }
  if(body.action==='complete'){
    keys(['action','nonce','signature','chain']);
    if(typeof body.nonce!=='string'||typeof body.signature!=='string')throw invalid();
    try{
      decodeCanonical(body.nonce,32,32);decodeCanonical(body.signature,8,80);
      if(body.chain!==undefined){
        if(!Array.isArray(body.chain)||body.chain.length<2||body.chain.length>8)throw invalid();
        for(const cert of body.chain)decodeCanonical(cert,128,8192);
      }
    }catch{throw invalid();}
    return {action:'complete',nonce:body.nonce,signature:body.signature,
      ...(body.chain!==undefined?{chain:body.chain as string[]}: {})};
  }
  throw invalid();
}

async function rpc(accessToken:string,action:string,fields:Record<string,unknown>={}){
  const url=process.env.SUPABASE_URL?.replace(/\/$/,'');
  const key=process.env.SUPABASE_PUBLISHABLE_KEY;
  if(!url||!key)throw unavailable();
  const response=await fetchUpstream(`${url}/rest/v1/rpc/myfinhub_android_local_lock`,{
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
export function nativeLockBridgeMac(challenge:Challenge,material:string,key:Buffer):string{
  return createHmac('sha256',key).update([
    DOMAIN,challenge.mode,challenge.ownerId,challenge.sessionId,challenge.nonce,
    createHash('sha256').update(material,'utf8').digest('hex'),
  ].join('\n'),'utf8').digest('hex');
}
export function nativeLockMessage(mode:Mode,nonce:string):Buffer{
  if(!NONCE.test(nonce))throw rejected();
  decodeCanonical(nonce,32,32);
  return Buffer.from(DOMAIN+'\n'+mode+'\n'+nonce,'ascii');
}

export async function handleAndroidLocalLockRequest(req:any,res:any){
  await handleApi(res,async()=>{
    if(String(req.method||'').toUpperCase()!=='POST')return methodNotAllowed(res,['POST']);
    const session=await requireSession(req,res,{allowBearer:true});
    if(session.source!=='bearer'||accessTokenAal(session.accessToken)!=='aal2'||!(await isOwner(session.accessToken)))throw rejected();
    assertMutationSessionOrigin(req,session);
    const action=parseAndroidLocalLockAction(await readJsonBody(req,96*1024));
    if(action.action==='touch'||action.action==='revoke'){
      const hash=createHash('sha256').update(action.unlockToken).digest('hex');
      const result=await rpc(session.accessToken,action.action,{p_token_hash:hash});
      if(result.ok!==true&&action.action==='touch')throw new ApiError(423,'APP_LOCK_REQUIRED','Απαιτείται νέο ξεκλείδωμα.');
      return sendJson(res,200,{ok:result.ok===true});
    }
    const trust=configuredBiometricTrust();
    if(!trust)throw unavailable();
    if(action.action==='begin'){
      const result=await rpc(session.accessToken,'begin');
      if(result.ok!==true||(result.mode!=='enroll'&&result.mode!=='unlock')||typeof result.nonce!=='string'||!NONCE.test(result.nonce))throw unavailable();
      return sendJson(res,200,{ok:true,mode:result.mode,nonce:result.nonce});
    }
    // Explicit narrowing for TypeScript and rejection of any unrecognized action.
    if(action.action!=='complete')throw invalid();
    const challenge=parseChallenge(await rpc(session.accessToken,'read',{p_nonce:action.nonce}),session.user.id,action.nonce);
    let material:string;
    try{
      const enrolled=challenge.mode==='enroll'
        ? verifyNativeAppAttestation(action.chain,challenge.nonce,trust)
        : parseBiometricMaterial(challenge.material,trust);
      if(challenge.mode==='unlock'&&action.chain!==undefined)throw rejected();
      const publicKey=createPublicKey({key:decodeCanonical(enrolled.spki,64,256),format:'der',type:'spki'});
      if(!verify('sha256',nativeLockMessage(challenge.mode,challenge.nonce),publicKey,decodeCanonical(action.signature,8,80)))throw rejected();
      await assertAttestationNotRevoked(enrolled);
      material=challenge.mode==='enroll'?JSON.stringify(enrolled):challenge.material!;
    }catch{throw rejected();}
    const proof=nativeLockBridgeMac(challenge,material,trust.bridgeKey);
    const result=await rpc(session.accessToken,'complete',{p_nonce:challenge.nonce,p_material:material,p_mac:proof});
    if(result.ok!==true||result.idleMinutes!==5||typeof result.unlockToken!=='string'||!NONCE.test(result.unlockToken))throw rejected();
    return sendJson(res,200,{ok:true,idleMinutes:5,unlockToken:result.unlockToken});
  });
}
