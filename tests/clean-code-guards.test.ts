import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Keep the fast executable fixture suites in the normal test gate, not only
// in the temporary audit workflow. The API-pinned parser is installed in CI.
describe('clean-code and security regression guards',()=>{
  const suites=[
    'scripts/clean-code-inventory-selftest.mjs',
    'scripts/clean-code-source-scan-selftest.mjs',
    'scripts/security-guard-selftest.mjs',
    'scripts/desktop-update-selftest.mjs',
  ];
  for(const suite of suites){
    it(suite,()=>{
      const result=spawnSync(process.execPath,['--test',suite],{encoding:'utf8',timeout:30_000});
      if(result.error)throw result.error;
      expect(result.status,result.stdout+'\n'+result.stderr).toBe(0);
    },40_000);
  }
});
