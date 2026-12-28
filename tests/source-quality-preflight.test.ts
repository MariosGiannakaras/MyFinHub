import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('portable source-quality pre-build boundary',()=>{
  it('executes positive and negative Git-independent preflight fixtures',()=>{
    const result=spawnSync(process.execPath,['--test','scripts/source-quality-preflight-selftest.mjs'],{encoding:'utf8',timeout:30_000});
    if(result.error)throw result.error;
    expect(result.status,result.stdout+'\n'+result.stderr).toBe(0);
  });
  it('shares one deterministic preflight between root, API and desktop packaging',()=>{
    const root=JSON.parse(read('package.json'));
    const api=JSON.parse(read('api/package.json'));
    const desktop=read('desktop/prepare-build.mjs');
    const guard=read('scripts/source-quality-preflight.mjs');
    expect(root.scripts.prebuild).toBe('node scripts/desktop-dist-provenance.mjs --invalidate && node scripts/source-quality-preflight.mjs && node scripts/sync-ocr-assets.mjs');
    expect(api.scripts.precheck).toBe('node ../scripts/source-quality-preflight.mjs');
    expect(desktop).toContain('assertSourceQualityPreflight(root);');
    expect(desktop.indexOf('assertSourceQualityPreflight(root);')).toBeLessThan(desktop.indexOf('fs.rmSync(buildDir'));
    for(const call of ['assertLockfileCoherence(root)','validateRegistry(registry,root)','assertFormatHygiene(root)'])expect(guard).toContain(call);
    expect(guard).not.toContain('node:child_process');
    expect(guard).not.toContain('loadAuditCompiler');
    expect(root.scripts.build).toContain('tsc -b && vite build');
    expect(api.scripts.check).toContain('--noEmit');
  });
});
