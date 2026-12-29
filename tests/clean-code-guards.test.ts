import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Keep the fast executable fixture suites in the normal test gate, not only
// in the temporary audit workflow. The API-pinned parser is installed in CI.
describe('clean-code and security regression guards',()=>{
  const suites=[
    'scripts/clean-code-inventory-selftest.mjs',
    'scripts/ui-ux-inventory-selftest.mjs',
    'scripts/ui-ux-review-closure-selftest.mjs',
    'scripts/clean-code-source-scan-selftest.mjs',
    'scripts/unused-exports-selftest.mjs',
    'scripts/security-guard-selftest.mjs',
    'scripts/desktop-update-selftest.mjs',
    'scripts/privacy-artifact-guard-selftest.mjs',
    'scripts/clean-code-config-scan-selftest.mjs',
    'scripts/lockfile-coherence-selftest.mjs',
    'scripts/lighthouse-accessibility-contract-selftest.mjs',
    'scripts/desktop-dist-provenance-selftest.mjs',
    'scripts/clean-code-css-cascade-selftest.mjs',
    'scripts/local-postgres-smoke-selftest.mjs',
    'scripts/clean-code-release-closure-selftest.mjs',
  ];
  for(const suite of suites){
    it(suite,()=>{
      const result=spawnSync(process.execPath,['--test',suite],{encoding:'utf8',timeout:30_000});
      if(result.error)throw result.error;
      expect(result.status,result.stdout+'\n'+result.stderr).toBe(0);
    },40_000);
  }
});
