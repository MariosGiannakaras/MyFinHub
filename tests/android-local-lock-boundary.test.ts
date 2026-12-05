import { readFileSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { describe,expect,it } from 'vitest';
import { nativeLockBridgeMac, nativeLockMessage, parseAndroidLocalLockAction } from '../server/androidLocalLockHandler.js';
import { biometricMessage } from '../server/androidBiometricAttestation.js';
import { syntheticNonce } from './fixtures/androidBiometricFixture.js';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('independent Android local lock',()=>{
  it('accepts only proof operations, not a caller-declared platform, PIN, authority or verified flag',()=>{
    expect(parseAndroidLocalLockAction({action:'begin'})).toEqual({action:'begin'});
    expect(parseAndroidLocalLockAction({action:'revoke',unlockToken:syntheticNonce})).toEqual({action:'revoke',unlockToken:syntheticNonce});
    for(const bad of [{action:'begin',platform:'android'},{action:'begin',verified:true},
      {action:'begin',pin:'1234'},{action:'verify',pin:'1234'},{action:'complete',nonce:syntheticNonce,signature:'a'.repeat(22),mac:'a'.repeat(64)},
      {action:'touch',unlockToken:syntheticNonce+'='}])expect(()=>parseAndroidLocalLockAction(bad)).toThrow();
  });
  it('domain separates native proof from biometric and binds exact owner, session, mode, nonce and material',()=>{
    const key=Buffer.alloc(32,3);
    const c={ownerId:'00000000-0000-0000-0000-000000000001',sessionId:'00000000-0000-0000-0000-000000000002',mode:'unlock' as const,nonce:syntheticNonce,material:'m'};
    const expected=createHmac('sha256',key).update('myfinhub-android-native-lock/v1\nunlock\n'+c.ownerId+'\n'+c.sessionId+'\n'+c.nonce+'\n'+createHash('sha256').update('m').digest('hex')).digest('hex');
    expect(nativeLockBridgeMac(c,'m',key)).toBe(expected);
    expect(nativeLockMessage('unlock',c.nonce)).not.toEqual(biometricMessage('unlock',c.nonce));
    for(const changed of [{...c,ownerId:c.sessionId},{...c,sessionId:c.ownerId},{...c,mode:'enroll' as const},{...c,nonce:Buffer.alloc(32,8).toString('base64url')}])
      expect(nativeLockBridgeMac(changed,'m',key)).not.toBe(expected);
    expect(nativeLockBridgeMac(c,'different',key)).not.toBe(expected);
  });
  it('keeps canonical owner/MFA/active-device checks and the Web PIN path separate',()=>{
    const sql=read('supabase/migrations/20261205210000_android_independent_local_lock.sql');
    expect(sql).toContain('public.rheomiq_is_owner() and public.rheomiq_has_aal2()');
    expect(sql).toContain('and private.myfinhub_session_is_active()');
    expect(sql).toContain('revoke all on private.myfinhub_android_local_sessions from public, anon, authenticated');
    expect(sql).toContain('and n.material is not null');
    expect(sql).toContain('v_row.challenge_expires_at<=clock_timestamp()');
    expect(sql).toContain('token_hash=p_token_hash and expires_at>clock_timestamp()');
    expect(sql).toContain('extensions.hmac');
    expect(sql).not.toContain('create or replace function public.rheomiq_is_owner_aal2');
    expect(read('server/appUnlockAccess.ts')).toContain("if(native&&(source!=='bearer'||shared))");
    expect(read('server/auth.ts')).toContain('await assertAppUnlock(req, accessToken, source)');
    expect(read('api/auth/session.ts')).toContain("marker === 'app-lock-native'");
    expect(read('server/index.ts')).toContain("app.all('/api/auth/app-lock-native'");
  });
});
