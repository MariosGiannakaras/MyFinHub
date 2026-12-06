import { spawnSync } from 'node:child_process';
import { sign } from 'node:crypto';
import { describe,expect,it,vi } from 'vitest';
import { assertAttestationNotRevoked, biometricMessage, configuredBiometricTrust, parseBiometricMaterial, verifyBiometricSignature, verifyHardwareAttestation, verifyNativeAppAttestation } from '../server/androidBiometricAttestation.js';
import { syntheticAttestation, syntheticNonce, syntheticNow } from './fixtures/androidBiometricFixture.js';

describe('Android hardware attestation and possession',()=>{
  it('accepts a pinned, hardware biometric-only P-256 key and the exact freshly signed challenge',()=>{
    const fixture=syntheticAttestation();
    const material=verifyHardwareAttestation(fixture.chain,syntheticNonce,fixture.trust,syntheticNow);
    expect(material.serials).toEqual(['2','1']);
    expect(parseBiometricMaterial(JSON.stringify(material),fixture.trust,syntheticNow)).toEqual(material);
    const signature=sign('sha256',biometricMessage('unlock',syntheticNonce),fixture.privateKey).toString('base64url');
    expect(()=>verifyBiometricSignature(material,'unlock',syntheticNonce,signature)).not.toThrow();
    expect(()=>verifyBiometricSignature(material,'enroll',syntheticNonce,signature)).toThrow();
    expect(()=>verifyBiometricSignature(material,'unlock',Buffer.alloc(32,8).toString('base64url'),signature)).toThrow();
  });
  it('rejects software auth, nonhardware key, no auth, timeout, unlocked boot and mismatched application signer',()=>{
    for(const options of [{softwareAuth:true},{softwareKey:true},{noAuth:true},{authTimeout:60},{bootLocked:false},{wrongSigner:true}]){
      const f=syntheticAttestation(options);
      expect(()=>verifyHardwareAttestation(f.chain,syntheticNonce,f.trust,syntheticNow)).toThrow();
    }
  });
  it('strictly separates native app signing identity from the legacy biometric-only policy',()=>{
    const native=syntheticAttestation({nativeApp:true});
    expect(()=>verifyNativeAppAttestation(native.chain,syntheticNonce,native.trust,syntheticNow)).not.toThrow();
    expect(()=>verifyHardwareAttestation(native.chain,syntheticNonce,native.trust,syntheticNow)).toThrow();
    for(const options of [{},{noAuth:true},{nativeApp:true,softwareAuth:true},{nativeApp:true,softwareKey:true},
      {nativeApp:true,wrongSigner:true},{nativeApp:true,wrongPackage:true},{nativeApp:true,bootLocked:false},{nativeApp:true,authTimeout:5}]){
      const f=syntheticAttestation(options);
      expect(()=>verifyNativeAppAttestation(f.chain,syntheticNonce,f.trust,syntheticNow)).toThrow();
    }
  });
  it('rejects an untrusted root, incorrect challenge, expired material and malformed encoding',()=>{
    const f=syntheticAttestation(),other=syntheticAttestation();
    expect(()=>verifyHardwareAttestation(f.chain,syntheticNonce,other.trust,syntheticNow)).toThrow();
    expect(()=>verifyHardwareAttestation(f.chain,Buffer.alloc(32,8).toString('base64url'),f.trust,syntheticNow)).toThrow();
    expect(()=>verifyHardwareAttestation([f.chain[0]+'=',f.chain[1]],syntheticNonce,f.trust,syntheticNow)).toThrow();
    expect(()=>verifyHardwareAttestation(f.chain,syntheticNonce,f.trust,Date.UTC(2041,0,1))).toThrow();
  });
  it('fails closed if a certificate is revoked or the fresh status cannot be retrieved',async()=>{
    const f=syntheticAttestation();
    const material=verifyHardwareAttestation(f.chain,syntheticNonce,f.trust,syntheticNow);
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({entries:{'0002':{status:'REVOKED'}}}))));
    try{
      await expect(assertAttestationNotRevoked(material,syntheticNow)).rejects.toThrow();
      vi.stubGlobal('fetch',vi.fn(async()=>{throw new Error('offline');}));
      await expect(assertAttestationNotRevoked(material,syntheticNow+6*60_000)).rejects.toThrow();
    }finally{vi.unstubAllGlobals();}
  });
});


describe('isolated staging trust provisioning',()=>{
  it('uses the same canonical DER roots in the build guard and runtime, rejecting PEM, leaf, padding and production targets',()=>{
    const f=syntheticAttestation({nativeApp:true});
    const env:Record<string,string>={
      SUPABASE_URL:'https://ikbhuofrkdhbojeecxmf.supabase.co',
      SUPABASE_PUBLISHABLE_KEY:'sb_publishable_isolated_synthetic_fixture',
      CARD_VAULT_KEY:'ab'.repeat(32), CARD_VAULT_KEY_VERSION:'1',
      MYFINHUB_ANDROID_BIOMETRIC_BRIDGE_KEY_HEX:f.trust.bridgeKey.toString('hex'),
      MYFINHUB_ANDROID_APK_SIGNER_SHA256:f.trust.signerDigest,
      MYFINHUB_ANDROID_ATTESTATION_ROOTS_JSON:JSON.stringify([f.chain[1]]),
    };
    const verify=(overrides:Record<string,string>,expected:boolean)=>{
      const config={...env,...overrides};
      for(const [key,value] of Object.entries(config))vi.stubEnv(key,value);
      try{
        const result=spawnSync(process.execPath,['scripts/assert-android-staging-environment.mjs'],{
          env:{...config,...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})},encoding:'utf8',
        });
        expect(result.error).toBeUndefined();
        expect(result.status===0).toBe(expected);
        expect(configuredBiometricTrust()!==null).toBe(expected);
      }finally{vi.unstubAllEnvs();}
    };
    verify({},true);
    const usb={MYFINHUB_ANDROID_USB_TEST:'1',SUPABASE_URL:'http://127.0.0.1:54321',RHEOMIQ_HOST:'127.0.0.1',RHEOMIQ_PORT:'4317'};
    verify(usb,true);
    verify({...usb,RHEOMIQ_HOST:'0.0.0.0'},false);
    verify({...usb,RHEOMIQ_PORT:'4318'},false);
    verify({...usb,VERCEL:'1'},false);
    verify({...usb,SUPABASE_URL:'https://ahsukppxwaiagampsuzb.supabase.co'},false);
    verify({SUPABASE_URL:'http://127.0.0.1:54321'},false);
    verify({MYFINHUB_ANDROID_ATTESTATION_ROOTS_JSON:JSON.stringify([f.trust.roots[0].toString()])},false);
    verify({MYFINHUB_ANDROID_ATTESTATION_ROOTS_JSON:JSON.stringify([f.chain[0]])},false);
    verify({MYFINHUB_ANDROID_ATTESTATION_ROOTS_JSON:JSON.stringify([f.chain[1]+'='])},false);
    verify({SUPABASE_URL:'https://ahsukppxwaiagampsuzb.supabase.co'},false);
    verify({MYFINHUB_ANDROID_APK_SIGNER_SHA256:'4fbb940a1b51ab62b73d3b7a5b47f45c140f35c56c4a524734145999871ccb53'},false);
  });
});
