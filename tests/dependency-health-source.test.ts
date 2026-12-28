import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('dependency health evidence and notification ownership',()=>{
  it('executes report validation and ownership regressions',()=>{
    const result=spawnSync(process.execPath,['--test','scripts/dependency-health-selftest.mjs'],{encoding:'utf8',timeout:30_000});
    if(result.error)throw result.error;
    expect(result.status,result.stdout+'\n'+result.stderr).toBe(0);
  });
  it('uses the strict parsers and never reports missing evidence as zero vulnerabilities',()=>{
    const script=readFileSync(new URL('../scripts/dependency-health.mjs',import.meta.url),'utf8');
    expect(script).toContain('parseOutdatedReport(outdatedRun)');
    expect(script).toContain('parseAuditReport(auditRun)');
    expect(script).toContain('Security audit: NOT VERIFIED.');
    expect(script).toContain('Direct dependency updates: NOT VERIFIED.');
    expect(script).toContain('timeout: 120_000');
    expect(script).not.toContain('auditRun.stderr');
  });
  it('checks complete report and owned issue selection before any notification mutation',()=>{
    const workflow=readFileSync(new URL('../.github/workflows/dependency-health.yml',import.meta.url),'utf8');
    expect(workflow).toContain('gh api --paginate --slurp');
    expect(workflow).toContain('test -s .dependency-health/report.json');
    expect(workflow).toContain('test -s .dependency-health/report.md');
    expect(workflow).toContain('--notification-target');
    expect(workflow.indexOf('--notification-target')).toBeLessThan(workflow.indexOf('gh issue close'));
    expect(workflow).toContain('<!-- myfinhub:dependency-health-notification -->');
    expect(workflow).not.toContain('gh issue list --state all --limit 100');
  });
});
