import { sign } from 'node:crypto';
import { describe,expect,it,vi } from 'vitest';
import { assertAttestationNotRevoked, biometricMessage, parseBiometricMaterial, verifyBiometricSignature, verifyHardwareAttestation, verifyNativeAppAttestation } from '../server/androidBiometricAttestation.js';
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
