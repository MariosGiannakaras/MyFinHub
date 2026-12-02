import { readFileSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { describe,expect,it } from 'vitest';
import { biometricBridgeMac, parseAndroidBiometricAction } from '../server/androidBiometricHandler.js';
import { syntheticNonce } from './fixtures/androidBiometricFixture.js';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('Android biometric DB proof boundary',()=>{
  it('refuses any caller-supplied identity, authority, HMAC or extra enrollment field',()=>{
    expect(parseAndroidBiometricAction({action:'begin-enroll',pin:'1234'})).toEqual({action:'begin-enroll',pin:'1234'});
    expect(parseAndroidBiometricAction({action:'begin-unlock'})).toEqual({action:'begin-unlock'});
    for(const bad of [
      {action:'begin-enroll',pin:'123'}, {action:'begin-unlock',verified:true},
      {action:'complete',nonce:syntheticNonce,signature:'a'.repeat(22),mac:'a'.repeat(64)},
      {action:'begin-enroll',pin:'1234',ownerId:'another-owner'},
    ])expect(()=>parseAndroidBiometricAction(bad)).toThrow();
  });
  it('binds trusted proof to exact owner, session, mode, nonce and credential bytes',()=>{
    const k=Buffer.alloc(32,3);
    const c={ownerId:'00000000-0000-0000-0000-000000000001',sessionId:'00000000-0000-0000-0000-000000000002',mode:'unlock' as const,nonce:syntheticNonce,material:'m'};
    const expected=createHmac('sha256',k).update('myfinhub-android-biometric/v1\nunlock\n'+c.ownerId+'\n'+c.sessionId+'\n'+c.nonce+'\n'+createHash('sha256').update('m').digest('hex')).digest('hex');
    expect(biometricBridgeMac(c,'m',k)).toBe(expected);
    for(const other of [{...c,ownerId:c.sessionId},{...c,sessionId:c.ownerId},{...c,mode:'enroll' as const},{...c,nonce:Buffer.alloc(32,8).toString('base64url')}])
      expect(biometricBridgeMac(other,'m',k)).not.toBe(expected);
    expect(biometricBridgeMac(c,'different',k)).not.toBe(expected);
  });
  it('keeps the existing finance gate intact and isolates all biometric tables and proof RPC',()=>{
    const sql=read('supabase/migrations/20261202100000_android_shared_biometric_proof.sql');
    expect(sql).toContain('public.rheomiq_is_owner() and public.rheomiq_has_aal2()');
    expect(sql).toContain('and private.myfinhub_session_is_active()');
    expect(sql).toContain('extensions.hmac');
    expect(sql).toContain('pin_generation=v_generation and expires_at>clock_timestamp() for update');
    expect(sql).toContain('delete from private.myfinhub_android_biometric_challenges');
    expect(sql).toContain('insert into public.myfinhub_app_lock_tickets');
    expect(sql).not.toContain('create or replace function public.rheomiq_is_owner_aal2');
    expect(sql).toContain('revoke all on private.myfinhub_android_biometric_verifier from public, anon, authenticated');
    expect(read('api/auth/session.ts')).toContain("marker === 'app-lock-biometric'");
    expect(read('server/index.ts')).toContain("app.all('/api/auth/app-lock-biometric'");
  });
});
