import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const appShell=readFileSync(new URL('../src/components/AppShell.tsx',import.meta.url),'utf8');
const reports=readFileSync(new URL('../src/pages/ReportsPage.tsx',import.meta.url),'utf8');
const dashboardCharts=readFileSync(new URL('../src/components/DashboardRecharts.tsx',import.meta.url),'utf8');
const commandStyles=readFileSync(new URL('../src/styles/command-palette-contextual-entry.css',import.meta.url),'utf8');
const index=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url),'utf8')) as {name:string;short_name:string;start_url:string;display:string;icons:Array<{src:string;sizes:string;type:string;purpose:string}>};
const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')) as {scripts:Record<string,string>};
const desktopPkg=JSON.parse(readFileSync(new URL('../desktop/package.json',import.meta.url),'utf8')) as {scripts:Record<string,string>};
const desktopAuditPolicy=readFileSync(new URL('../desktop/audit-policy.mjs',import.meta.url),'utf8');
const budget=readFileSync(new URL('../scripts/bundle-budget.mjs',import.meta.url),'utf8');
const privacyArtifactGuard=readFileSync(new URL('../scripts/privacy-artifact-guard.mjs',import.meta.url),'utf8');
const webkitWorkflow=readFileSync(new URL('../.github/workflows/cross-engine-smoke.yml',import.meta.url),'utf8');
const webkitSmoke=readFileSync(new URL('../scripts/webkit-smoke.mjs',import.meta.url),'utf8');
const performanceWorkflow=readFileSync(new URL('../.github/workflows/performance-smoke.yml',import.meta.url),'utf8');
const performanceAudit=readFileSync(new URL('../scripts/performance-audit.mjs',import.meta.url),'utf8');
const loadingShiftAudit=readFileSync(new URL('../scripts/loading-shift-audit.mjs',import.meta.url),'utf8');
const performanceConfig=readFileSync(new URL('../vite.performance.config.ts',import.meta.url),'utf8');
const desktopWorkflow=readFileSync(new URL('../.github/workflows/desktop-windows.yml',import.meta.url),'utf8');
const unifiedCi=readFileSync(new URL('../.github/workflows/ci.yml',import.meta.url),'utf8');
const cleanLaunchWorkflow=readFileSync(new URL('../.github/workflows/desktop-clean-launch.yml',import.meta.url),'utf8');

describe('release-readiness source contracts',()=>{
  it('keeps large feature pages route-lazy and chart code out of the eager app shell',()=>{
    // Named exports can use either direct React.lazy or the shared typed
    // lazy adapter. Both retain a literal, statically split dynamic import.
    const lazyPages=[...app.matchAll(/const\s+\w+Page\s*=\s*(?:lazy|namedLazy)\(\(\)\s*=>\s*import\('\.\/pages\//g)];
    expect(lazyPages.length).toBeGreaterThanOrEqual(12);
    expect(app).toContain('function namedLazy<Module extends object, Name extends keyof Module>');
    expect(app).toContain("const ReportsPage = namedLazy(() => import('./pages/ReportsPage')");
    expect(app).not.toContain("from 'recharts'");
    expect(reports).toContain("from 'recharts'");
    expect(dashboardCharts).toContain('ResponsiveContainer');
    expect(dashboardCharts.match(/<ResponsiveContainer/g)?.length).toBe(3);
    expect(dashboardCharts).not.toContain('<PieChart responsive');
    expect(dashboardCharts).not.toContain('<BarChart responsive');
  });

  it('enforces explicit main, chart and CSS bundle budgets after every production build',()=>{
    expect(pkg.scripts.build).toContain('node scripts/bundle-budget.mjs');
    expect(budget).toContain("label:'main application JS'");
    expect(budget).toContain("label:'chart JS'");
    expect(budget).toContain("label:'eager application CSS'");
    expect(budget).toContain("label:'total application CSS'");
    expect(budget).toContain("raw:256*1024,gzip:46*1024");
    expect(budget).toContain("warnRaw:520*1024,warnGzip:100*1024,raw:560*1024,gzip:110*1024");
    expect(budget).toContain("if(warning&&rawOk&&gzipOk)console.warn");
    expect(budget).toContain("if(!rawOk||!gzipOk)failed=true");
  });

  it('reruns Windows package validation when root production-build inputs change',()=>{
    expect(pkg.scripts.prebuild).toContain('scripts/desktop-dist-provenance.mjs --invalidate');
    expect(pkg.scripts.prebuild.indexOf('--invalidate')).toBeLessThan(pkg.scripts.prebuild.indexOf('source-quality-preflight.mjs'));
    expect(pkg.scripts.prebuild).toContain('scripts/source-quality-preflight.mjs');
    expect(pkg.scripts.prebuild).toContain('scripts/sync-ocr-assets.mjs');
    expect(pkg.scripts.prebuild.indexOf('source-quality-preflight.mjs')).toBeLessThan(pkg.scripts.prebuild.indexOf('sync-ocr-assets.mjs'));
    expect(pkg.scripts.build).toContain('tsc -b');
    expect(pkg.scripts.build).toContain('vite build');
    expect(pkg.scripts.build).toContain('scripts/bundle-budget.mjs');
    expect(pkg.scripts['build:desktop']).toBe('node scripts/desktop-dist-provenance.mjs');
    expect(pkg.scripts['desktop:pack']).toContain('npm run build:desktop &&');
    expect(pkg.scripts['desktop:dist']).toContain('npm run build:desktop &&');
    expect(desktopPkg.scripts['prepare:bundle']).toBe('node ../scripts/desktop-dist-provenance.mjs --verify && node prepare-build.mjs');
    expect(desktopWorkflow).toMatch(/^\s*run: npm run build:desktop\s*$/m);
    expect(desktopWorkflow).toContain('run: npm run desktop:pack:from-dist');
    expect(desktopWorkflow).toContain('run: npm run desktop:dist:from-dist');
    expect(cleanLaunchWorkflow).toContain('run: npm run desktop:dist');
    // The reusable Windows workflows are called by unified CI for every
    // ready review, so a changed root build input cannot bypass either gate.
    expect(unifiedCi).toContain('branches: [main, develop]');
    expect(unifiedCi).toContain('uses: ./.github/workflows/desktop-windows.yml');
    expect(unifiedCi).toContain('uses: ./.github/workflows/desktop-clean-launch.yml');
    expect(unifiedCi).toContain("if: github.event_name != 'pull_request' || github.event.pull_request.draft == false");
    expect(desktopWorkflow).toContain('workflow_call:');
    expect(cleanLaunchWorkflow).toContain('workflow_call:');
  });

  it('keeps browser/PWA identity consistently MyFinHub with resolvable install icons',()=>{
    expect(manifest.name).toBe('MyFinHub');
    expect(manifest.short_name).toBe('MyFinHub');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(index).toContain('<title>MyFinHub</title>');
    expect(index).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(index).toContain('href="/brand/favicon-light.svg"');
    expect(index).toContain('href="/brand/favicon-dark.svg"');
    for(const icon of manifest.icons){
      expect(icon.src.startsWith('/brand/')).toBe(true);
      expect(existsSync(new URL(`../public${icon.src}`,import.meta.url))).toBe(true);
    }
    expect(manifest.icons.some(icon=>icon.sizes==='192x192'&&icon.type==='image/png')).toBe(true);
    expect(manifest.icons.some(icon=>icon.sizes==='512x512'&&icon.type==='image/png'&&icon.purpose==='any')).toBe(true);
    expect(manifest.icons.some(icon=>icon.sizes==='any'&&icon.type==='image/svg+xml'&&icon.purpose==='any')).toBe(true);
    expect(manifest.icons.some(icon=>icon.sizes==='192x192'&&icon.purpose==='maskable')).toBe(true);
    expect(manifest.icons.some(icon=>icon.sizes==='512x512'&&icon.purpose==='maskable')).toBe(true);
    const svg=readFileSync(new URL('../public/brand/icon-512.svg',import.meta.url),'utf8');
    expect(svg).toContain('width="512"');
    expect(svg).toContain('height="512"');
    expect(svg).toContain('viewBox="0 0 512 512"');
  });

  it('keeps one visible global Quick Add route per form factor without a floating mobile overlay',()=>{
    const mobileShell=readFileSync(new URL('../src/styles/mobile-app-shell.css',import.meta.url),'utf8');
    const responsive=readFileSync(new URL('../src/styles/root-responsive-coordination.css',import.meta.url),'utf8');
    expect(appShell).not.toContain('className="command-pill"');
    expect(appShell).toContain('data-global-quick-entry="desktop"');
    expect(appShell).toContain('className="mobile-nav-quick"');
    expect(appShell).toContain('data-global-quick-entry="mobile"');
    expect(appShell).not.toContain('className="mobile-quick-action"');
    expect(appShell).not.toContain("page!=='settings'");
    expect(appShell).not.toContain('genericEntry');
    expect(commandStyles).not.toContain('.mobile-quick-action{');
    expect(responsive).toContain('grid-template-columns:repeat(6,minmax(0,1fr))');
    expect(mobileShell).toContain('.mobile-nav .mobile-nav-quick');
    expect(mobileShell).toContain('padding-bottom:calc(94px + env(safe-area-inset-bottom,0px))');
  });

  it('keeps WebKit compatibility coverage isolated, pinned and intentionally small',()=>{
    expect(webkitWorkflow).toContain('playwright@1.62.1');
    expect(webkitWorkflow).toContain('TOOL_ROOT=/tmp/myfinhub-playwright-tool');
    expect(webkitWorkflow).toContain('mcr.microsoft.com/playwright:v1.62.1-noble@sha256:');
    expect(webkitWorkflow).toContain('webkit.executablePath()');
    expect(webkitWorkflow).not.toContain('install --with-deps webkit');
    expect(webkitWorkflow).toContain('node scripts/webkit-smoke.mjs');
    expect(webkitWorkflow).not.toContain('npm run qa:frontend');
    expect(webkitWorkflow).not.toContain('playwright@latest');
    expect(webkitSmoke).toContain("import { webkit } from 'playwright'");
    expect(webkitSmoke).toContain("?screen=login");
    expect(webkitSmoke).toContain("?screen=mfa");
    expect(webkitSmoke).toContain("getByRole('combobox',{name:'Λογαριασμός'})");
    expect(webkitSmoke).toContain("getByLabel('Ημερομηνία')");
    expect(webkitSmoke).toContain('WebKit QA Expense');
    expect(webkitSmoke).toContain("name:'Αναίρεση τελευταίας αλλαγής'");
    expect(webkitSmoke).toContain("width:390,height:844");
  });

  it('keeps Lighthouse performance evidence pinned, production-mode and preserves the all-route loading-shift boundary',()=>{
    expect(performanceWorkflow).toContain('lighthouse@13.4.1');
    expect(performanceWorkflow).not.toContain('lighthouse@latest');
    expect(performanceWorkflow).toContain('vite build --config vite.performance.config.ts --mode production');
    expect(performanceWorkflow).toContain('MYFINHUB_LIGHTHOUSE_BIN: /tmp/myfinhub-lighthouse-tool/node_modules/.bin/lighthouse');
    expect(performanceWorkflow).toContain('node scripts/performance-audit.mjs');
    expect(performanceWorkflow).toContain('node scripts/loading-shift-audit.mjs');
    expect(performanceWorkflow).not.toContain('npm run qa:frontend');
    expect(performanceConfig).toContain("outDir: '.performance-dist'");
    expect(performanceConfig).toContain("input: resolve(process.cwd(), 'qa.html')");
    expect(performanceAudit).toContain("id:'desktop-dashboard'");
    expect(performanceAudit).toContain("id:'desktop-reports'");
    expect(performanceAudit).toContain("id:'mobile-dashboard'");
    expect(performanceAudit).toContain("id:'mobile-extreme'");
    expect(performanceAudit).toContain('largest-contentful-paint');
    expect(performanceAudit).toContain('cumulative-layout-shift');
    expect(performanceAudit).toContain('total-blocking-time');
    expect(performanceAudit).toContain("--only-categories=performance,accessibility,best-practices");
    expect(performanceAudit).toContain('state=extreme');
    expect(performanceAudit).toContain("MYFINHUB_LIGHTHOUSE_RUNS||'3'");
    expect(performanceAudit).toContain("MYFINHUB_LIGHTHOUSE_LAUNCH_RETRIES||'1'");
    expect(performanceAudit).toContain('waiting for dynamic debugging port in chrome-err\\.log');
    expect(performanceAudit).toContain('transient Lighthouse launcher failure; retrying');
    expect(performanceAudit).toContain('median(samples.map');
    expect(loadingShiftAudit).toContain("PerformanceObserver");
    expect(loadingShiftAudit).toContain("type:'layout-shift'");
    expect(loadingShiftAudit).toContain("'.qa-loading-route'");
    expect(loadingShiftAudit).toContain("const pages=['dashboard','transactions','savings','cards','credit','loans','lending','recurring','planning','attention','reports','settings']");
    expect(loadingShiftAudit).toContain("{name:'desktop',width:1280,height:900,mobile:false}");
    expect(loadingShiftAudit).toContain("{name:'mobile',width:375,height:812,mobile:true}");
    expect(loadingShiftAudit).toContain('assert(cls<=0.10');
  });

  it('keeps a release-artifact privacy scan in the production build',()=>{
    expect(pkg.scripts.build).toContain('node scripts/privacy-artifact-guard.mjs');
    expect(pkg.scripts.build.indexOf('privacy-artifact-guard.mjs')).toBeGreaterThan(pkg.scripts.build.indexOf('vite build'));
    expect(privacyArtifactGuard).toContain("'SUPABASE_SECRET_KEY'");
    expect(privacyArtifactGuard).toContain("'SUPABASE_SERVICE_ROLE_KEY'");
    expect(privacyArtifactGuard).toContain("'CARD_VAULT_KEY'");
    expect(privacyArtifactGuard).toContain('possible payment-card PAN');
    expect(privacyArtifactGuard).not.toContain('PAN ending');
    expect(privacyArtifactGuard).toContain('Release privacy artifact guard passed (');
  });


  it('keeps the desktop dependency audit strict without a stale advisory exemption',()=>{
    expect(desktopPkg.scripts.audit).toBe('node audit-policy.mjs');
    expect(desktopAuditPolicy).not.toContain('allowedAdvisory');
    expect(desktopAuditPolicy).not.toContain('allowedPackages');
    expect(desktopAuditPolicy).toContain("const blockedSeverities=new Set(['high','critical'])");
    expect(desktopAuditPolicy).toContain('process.env.npm_execpath');
    expect(desktopAuditPolicy).toContain("process.platform==='win32'?(process.env.ComSpec||'cmd.exe'):'npm'");
    expect(desktopAuditPolicy).toContain('result.status!==0');
    expect(desktopAuditPolicy).toContain('process.exit(1)');
    expect(desktopAuditPolicy).not.toContain('--force');
  });

  it('fails closed on high/critical, malformed or failed desktop npm audit results',()=>{
    const directory=mkdtempSync(join(tmpdir(),'mfh-audit-policy-'));
    const fakeCli=join(directory,'fake-npm.cjs');
    const policy=fileURLToPath(new URL('../desktop/audit-policy.mjs',import.meta.url));
    try{
      writeFileSync(fakeCli,'const input=JSON.parse(process.env.MFH_AUDIT_PROBE);process.stdout.write(input.stdout);process.exitCode=input.code;');
      const report=(vulnerabilities:Record<string,unknown>={},high=0,critical=0)=>JSON.stringify({vulnerabilities,metadata:{vulnerabilities:{high,critical}}});
      const cases:[string,string,number,number][]=[
        ['clean',report(),0,0],
        ['moderate only',report({example:{severity:'moderate',range:'<2.0.0',nodes:['node_modules/example'],via:[{title:'Synthetic advisory',url:'https://example.invalid/advisory',severity:'moderate',range:'<2.0.0'}],fixAvailable:{name:'example',version:'2.0.0',isSemVerMajor:true}}}),0,0],
        ['previously exempted high',report({'http-cache-semantics':{severity:'high',via:[{url:'https://github.com/advisories/GHSA-ch52-4w7c-c8xp',severity:'high'}]}},1),0,1],
        ['critical count',report({},0,1),0,1],
        ['npm failure',report(),1,1],
        ['error JSON',JSON.stringify({error:{code:'EAUDIT'}}),0,1],
        ['empty report','',0,1],
        ['invalid JSON','{',0,1],
        ['invalid severity',report({bad:{}}),0,1],
      ];
      for(const [name,stdout,code,expected] of cases){
        const result=spawnSync(process.execPath,[policy],{
          encoding:'utf8',
          env:{...process.env,npm_execpath:fakeCli,MFH_AUDIT_PROBE:JSON.stringify({stdout,code})},
        });
        expect(result.status,name).toBe(expected);
        if(name==='moderate only'){
          expect(result.stdout).toContain('nonblocking findings (npm JSON)');
          expect(result.stdout).toContain(stdout);
          expect(result.stdout).toContain('passed with no high/critical findings');
        }
        if(name==='clean'){
          expect(result.stdout).not.toContain('nonblocking findings');
          expect(result.stdout).toContain('passed with no high/critical findings');
        }
        if(expected!==0)expect(result.stdout).not.toContain('passed with no high/critical findings');
      }
    }finally{
      rmSync(directory,{recursive:true,force:true});
    }
  });
});
