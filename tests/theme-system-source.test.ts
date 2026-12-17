import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const main=readFileSync('src/main.tsx','utf8');
const theme=readFileSync('src/lib/theme.ts','utf8');
const settings=readFileSync('src/components/ReadabilitySettings.tsx','utf8');
const types=readFileSync('src/types.ts','utf8');
const runner=readFileSync('scripts/run-rendered-qa.mjs','utf8');
const rendered=readFileSync('scripts/theme-system-qa.mjs','utf8');
const darkSurfaces=readFileSync('src/styles/dark-theme-surfaces.css','utf8');
const rootCompat=readFileSync('src/styles/root-compat.css','utf8');
const workspaceCompat=readFileSync('src/styles/workspace-compat.css','utf8');
const qaHtml=readFileSync('qa.html','utf8');
const reportsStyles=readFileSync('src/pages/ReportsPage.css','utf8');

describe('theme architecture source contract',()=>{
  it('initializes theme before React mounts',()=>{
    expect(main.indexOf('initializeTheme();')).toBeGreaterThan(-1);
    expect(main.indexOf('initializeTheme();')).toBeLessThan(main.indexOf('createRoot('));
    const qa=readFileSync('src/qa.tsx','utf8');
    expect(qa).toContain("import { initializeTheme } from './lib/theme';");
    expect(qa.indexOf('initializeTheme();')).toBeGreaterThan(-1);
    expect(qa.indexOf('initializeTheme();')).toBeLessThan(qa.indexOf('createRoot('));
  });

  it('keeps theme preference outside FinanceData settings',()=>{
    const settingsBlock=types.slice(types.indexOf('export interface FinanceSettings'),types.indexOf('export interface RecurringItem'));
    expect(settingsBlock).not.toMatch(/theme\??\s*:/);
    expect(theme).toContain("THEME_STORAGE_KEY='myfinhub.theme'");
  });

  it('exposes localized System, light and dark choices while preserving stable preference values',()=>{
    expect(settings).toContain("value: 'system'");
    expect(settings).toContain("value: 'light'");
    expect(settings).toContain("value: 'dark'");
    expect(settings).toContain("label: 'Φωτεινό'");
    expect(settings).toContain("label: 'Σκούρο'");
    expect(settings).not.toContain("label: 'Light'");
    expect(settings).not.toContain("label: 'Dark'");
    expect(settings).toContain('aria-label="Θέμα εμφάνισης"');
    expect(rendered).toContain("Σύστημα|Φωτεινό|Σκούρο");
    expect(rendered).toContain("includes('Σκούρο')");
    expect(rendered).toContain("innerText.trim()==='Φωτεινό'");
    expect(rendered).not.toContain("includes('Dark')");
    expect(rendered).not.toContain("innerText.trim()==='Light'");
  });

  it('uses the shared roving keyboard contract for both appearance radio groups',()=>{
    expect(settings).toContain("rovingTabDestination(key,index,buttons.length)");
    expect(settings).toContain("tabIndex={value === option.value ? 0 : -1}");
    expect(settings).toContain("tabIndex={theme === option.value ? 0 : -1}");
    expect(settings).toContain("event.key==='ArrowDown'?'ArrowRight':event.key==='ArrowUp'?'ArrowLeft'");
    expect(rendered).toContain("key:'Tab',code:'Tab',windowsVirtualKeyCode:9");
    expect(rendered).toContain("selected text-size radio is the preceding keyboard stop");
    expect(rendered).toContain("selected?.matches(':focus-visible')");
    expect(rendered).toContain("settings.focused&&settings.focusVisible&&parseFloat(settings.outlineWidth)>=2");
    expect(rendered).toContain('theme ArrowRight wraps Dark to System and persists');
    expect(rendered).toContain('text-size End selects large');
    expect(rendered).toContain('text-size radio ArrowLeft focus');
    expect(rendered).toContain('large-text responsive geometry');
    expect(rendered).toContain('[320,375,390,768,1440,2560]');
    expect(rendered).toContain('mobile navigation labels remain readable and contained');
  });

  it('reflows both appearance groups based on the panel width and checks actual label content bounds',()=>{
    const css=readFileSync('src/pages/SettingsPage.css','utf8');
    const shared=readFileSync('src/styles/ui-hardening-foundations.css','utf8');
    const geometry=readFileSync('scripts/icon-presentation-check.mjs','utf8');
    const desktop=readFileSync('scripts/desktop-host-visual-qa.mjs','utf8');
    expect(css).toContain('container:settings-appearance/inline-size');
    expect(css).toContain('@container settings-appearance (max-width:480px){.settings-choice-group{grid-template-columns:minmax(0,1fr)');
    expect(css).toContain('@container settings-appearance (max-width:310px)');
    expect(shared).toContain('min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere');
    expect(geometry).toContain('label-outside-button-content');
    expect(geometry).toContain('range.getClientRects()');
    expect(geometry).toContain('localized-choice-set');
    expect(rendered).toContain("[1100,'large','dark']");
    expect(rendered).toContain("[320,'large','dark']");
    expect(rendered).toContain('inspectAppearanceChoiceFit.toString()');
    expect(desktop).toContain('compact desktop update General appearance radio label fit');
  });

  it('binds interactive borders and formerly light-biased chrome to semantic theme roles',()=>{
    expect(theme).toContain("'--control-border':'#5a7092'");
    expect(theme).toContain('.eyebrow,.quick-modal>header small{color:var(--info)!important}');
    expect(theme).toContain('.mobile-more-menu{background:var(--surface-translucent)!important');
    expect(theme).toContain('.keyboard-shortcut-row kbd{background:var(--control-bg)!important');
    expect(rendered).toContain('dark control border contrast');
    expect(rendered).toContain('dark mobile More menu');
    expect(rendered).toContain("await sleep(220);const darkMoreMenu=");
    const dashboard=readFileSync('src/styles/dashboard-approved-target.css','utf8');
    expect(dashboard).toContain('background:var(--surface-elevated)!important;border:1px solid var(--border-strong)!important;box-shadow:var(--shadow-soft)!important');
    expect(darkSurfaces).not.toContain('html[data-theme="dark"] .approved-account-card,');
    expect(darkSurfaces).toContain('html[data-theme="dark"] .transactions-approved-table td');
    expect(darkSurfaces).toContain('html[data-theme="dark"] .quick-modal:has(.generic-kind-grid)>footer');
    expect(rendered).toContain('dark high-fidelity surface parity');
    expect(rootCompat).not.toContain("dark-theme-surfaces.css");
    expect(workspaceCompat).toContain("@import './dark-theme-surfaces.css';");
    expect(qaHtml).toContain("import '/src/styles/workspace-compat.css';");
    expect(qaHtml.indexOf("import '/src/styles.css';")).toBeLessThan(qaHtml.indexOf("import '/src/styles/workspace-compat.css';"));
    expect(qaHtml).not.toContain("await import('/src/styles/dark-theme-surfaces.css');");
    expect(reportsStyles).toContain('.report-financial-picture{grid-template-columns:');
    expect(reportsStyles).toContain('background:var(--surface)!important');
    expect(reportsStyles).toContain('background:var(--success-bg)');
    expect(reportsStyles).toContain('background:var(--warning-bg)');
    expect(reportsStyles).toContain('background:var(--error-bg)');
    expect(rendered).toContain('dark Reports executive picture is a dark semantic surface');
  });

  it('keeps desktop structure shared and migrates legacy transaction chrome to semantic theme tokens',()=>{
    const ledger=readFileSync('src/styles/transactions-approved.css','utf8');
    expect(ledger).toContain('color:var(--ink);letter-spacing:-.045em');
    expect(ledger).toContain('background:var(--surface-translucent);border:1px solid var(--border-strong);box-shadow:var(--shadow-flat)');
    expect(ledger).toContain('.transactions-detail-head strong{font-size:14px;color:var(--ink)}');
    expect(darkSurfaces).not.toContain('html[data-theme="dark"] .transactions-approved .transactions-approved-heading h1');
    expect(darkSurfaces).not.toContain('html[data-theme="dark"] .transactions-approved-filters{');
    expect(darkSurfaces).not.toContain('html[data-theme="dark"] .transactions-detail-head');
    expect(rendered).toContain('Light/Dark shared desktop geometry');
    expect(rendered).toContain("if(item.mode==='desktop')await assertSharedDesktopGeometry(theme,page)");
  });

  it('covers exactly both owner-selected desktop viewports and all routes without multiplying the theme matrix',()=>{
    const targetMatrix=rendered.split("console.log('Theme system QA: owner-selected desktop composition');")[1]?.split('if(focusedDesktopOnly){')[0]??'';
    expect(targetMatrix).toContain('for(const [width,height] of [[2560,1080],[3840,2160]])');
    expect(targetMatrix).toContain('for(const page of Object.keys(pages))');
    expect(targetMatrix).toContain("await shot(`desktop-target-${width}x${height}-${page}`,'light',page)");
    expect(targetMatrix).not.toMatch(/3440|5120/);
    expect(rendered).toContain("process.argv.includes('--desktop-targets-only')");
    expect(rendered).toContain('if(focusedDesktopOnly)await captureTargetDetails(width,height,page)');
    expect(rendered).toContain("for(const state of ['empty','extreme'])");
    expect(rendered).toContain('await captureScrolled(prefix,page)');
    expect(rendered).toContain('all seven Settings tabs available for target audit');
    const workflow=readFileSync('.github/workflows/desktop-design-focused-qa.yml','utf8');
    expect(workflow).toContain('github.event.pull_request.draft == true');
    expect(workflow).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    expect(workflow).toContain('<!-- run-desktop-design-focused-qa -->');
    expect(workflow).toContain('node scripts/qa-script-runner.mjs scripts/theme-system-qa.mjs --desktop-targets-only');
    expect(workflow).toContain('node scripts/qa-script-runner.mjs scripts/ui-ux-hardening-qa.mjs --desktop-targets-only');
    expect(rendered).toContain('painted Dashboard charts at exact target');
    expect(rendered).toContain('focused desktop heading and content share one reading axis');
    const css=readFileSync('src/styles/workspace-heading-metrics.css','utf8');
    expect(css).toContain('@media(min-width:2100px){:is(.page-stack--focused,.planning-approved-accounts),:is([data-skeleton-page=recurring],[data-skeleton-page=savings],[data-skeleton-page=lending],[data-skeleton-page=loans],[data-skeleton-page=attention],[data-skeleton-page=credit])>.skeleton-page-stack{width:min(100%,1500px);margin-inline:auto}html{scrollbar-gutter:stable}}');
    expect(rendered).toContain('stable document scrollbar gutter preserves rendered workspace axis');
    expect(rendered).toContain('workspace:rect(workspace)');
    expect(rendered).toContain('same(settled.workspace,loading.workspace)');
    expect(rendered).not.toContain('settled.documentWidth===loading.documentWidth');
    expect(rendered).toContain('loadingAxisFailures.length===0');
    expect(rendered).toContain('Math.abs(a.left-b.left)<=2&&Math.abs(a.right-b.right)<=2&&Math.abs(a.width-b.width)<=2');
    expect(rendered).toContain('loading and settled workspaces share one horizontal axis');
    expect(rendered).toContain('loading and settled Dashboard account grids share one horizontal axis');
    for(const page of ['Recurring','Lending','Loans','Attention','CreditCard'])expect(readFileSync('src/pages/'+page+'Page.tsx','utf8')).toContain('page-stack--focused');
    for(const page of ['Transactions','Planning'])expect(readFileSync('src/pages/'+page+'Page.tsx','utf8')).not.toContain('page-stack--focused');
    expect(readFileSync('src/pages/CardsPage.tsx','utf8')).toContain("visibleWorkspaceBanks.length<=1?' page-stack--focused':''");
    expect(readFileSync('src/styles/cards-approved-surrounding.css','utf8')).toContain('.cards-prototype-page:has(>[data-single-bank]){grid-template-columns:400px minmax(0,1fr);align-items:start}');
    expect(rendered).toContain('single-bank Cards and account activity share a bounded two-column composition');
    expect(rendered).toContain('wide Dashboard pairs account and position summaries without losing actions');
    expect(rendered).toContain('g.actionBottomSpread<=2');
    expect(rendered).toContain('ultrawide Dashboard exposes the start of chart analysis without scrolling');
    expect(rendered).toContain('4K ledger shortens scanning distance with a bounded detail rail');
    expect(rendered).toContain('4K Recurring compares obligations with actual payment history in separate reading lanes');
    expect(rendered).toContain('wide Recurring preserves chronological actual payment dates');
    expect(rendered).toContain('loading and settled 4K Recurring split share one horizontal axis');
    expect(rendered).toContain('wide Settings uses a single header/tab axis and paired account management');
    expect(rendered).toContain('wide Savings retains three readable action choices before analysis');
    expect(css).toContain('.dashboard-balance-overview:has(>:nth-child(2)){grid-template-columns:minmax(0,1fr) minmax(0,2fr)}');
    expect(css).toContain('.transactions-approved,[data-skeleton-page=transactions]>.skeleton-page-stack{width:min(100%,2560px);margin-inline:auto}');
    expect(rendered).toContain('Planning bounds account comparisons while preserving wide forecast and schedule');
    expect(rendered).toContain('Planning 4K aligns forecast and schedule beside account comparison');
    expect(rendered).toContain('loading and settled 4K Planning split share one horizontal axis');
    expect(readFileSync('src/styles/route-skeleton-system.css','utf8')).toContain('@media(min-width:2100px){.page-skeleton:is([data-skeleton-page=planning],[data-skeleton-page=reports]){padding-inline:0}}');
    expect(rendered).toContain('Reports pairs complementary summaries while preserving full-width analysis');
    expect(rendered).toContain('wide Planning expanded forecast and table stay in their reading lanes');
    expect(rendered).toContain('wide Reports expanded classification controls remain contained');
    expect(rendered).toContain("prefix+'-analysis-masked'");
    expect(rendered).toContain("prefix+'-expanded-table'");
    expect(readFileSync('src/styles/workspace-heading-metrics.css','utf8')).toContain('grid-template-columns:minmax(0,1fr) min(42%,1500px)');
    expect(readFileSync('src/components/AppSkeleton.tsx','utf8')).toContain('className="planning-wide-split"');
    expect(rendered).toContain('multi-bank Cards retains the full-width bounded-column gallery');
    expect(rendered).toContain("await navigate(page,pages[page],'cards-rich')");
    const hardening=readFileSync('scripts/ui-ux-hardening-qa.mjs','utf8');
    expect(hardening).toContain('for(const [width,height] of [[2560,1080],[3840,2160]])');
    expect(hardening).toContain("[['minimal','compact'],['extreme','large']]");
    expect(hardening).toContain('await auditPage({page,width,height,state,text})');
    expect(hardening).toContain('await targetDialogBounds(selector,');
    expect(hardening).toContain('target date popover');
    expect(hardening).toContain('masked recurring currency stays together within the cell');
    expect(hardening).toContain('UI/UX QA: masked recurring currency at owner-selected targets');
    expect(hardening).toContain('await assertRecurringMaskedCurrency');
    expect(hardening).toContain("['loading','saving','error','conflict']");
    expect(hardening).toContain("'login-error','auth-unavailable','mfa','mfa-error'");
    expect(runner).not.toContain('--desktop-targets-only');
  });

  it('keeps solid destructive confirmation contrast distinct from status foreground colors',()=>{
    const primitives=readFileSync('scripts/primitives-adoption-qa.mjs','utf8');
    expect(theme).toContain("'--danger-solid':'#b32942'");
    expect(theme).toContain('background:var(--danger-solid)!important;color:var(--white)!important');
    expect(primitives).toContain('actual destructive confirmation label contrast');
    expect(primitives).toContain("for(const theme of ['light','dark'])");
  });

  it('preserves actual outlines when forced colors suppress box shadows',()=>{
    const controls=readFileSync('src/styles/app-controls.css','utf8');
    expect(controls).toContain('@media (forced-colors:active)');
    expect(controls).toContain('outline:2px solid Highlight!important');
    expect(controls).toContain('.app-input-shell>.app-control:focus-visible{outline:0!important;box-shadow:none!important}');
    const forcedColors=controls.slice(controls.indexOf('@media (forced-colors:active)'),controls.indexOf('/* Disabled primary/destructive actions'));
    expect(forcedColors).toContain('.app-input-shell>.app-control:focus{outline:0!important;box-shadow:none!important}');
    expect(forcedColors).toContain('.app-input-shell:focus-within{outline:2px solid Highlight!important;outline-offset:2px;box-shadow:none!important}');
    expect(forcedColors).toContain('.app-input-shell:focus-within{border-color:Highlight!important}');
    expect(rendered).toContain("forced.innerStyle==='none'&&forced.innerShadow==='none'");
    expect(rendered).toContain('forced-colors-login-password-focused');
    expect(rendered).toContain("name:'forced-colors',value:'active'");
    expect(rendered).toContain('forced colors retains a single visible composite field outline');
    expect(rendered).toContain('OS reduced motion disables Login entrance and smooth scrolling');
    expect(rendered).toContain("forcedPseudoClasses:['autofill','focus','focus-visible']");
    expect(rendered).toContain('focused autofill preserves semantic surface, readable text and outer ring');
    expect(controls).toContain('.app-input-shell>.app-control:-webkit-autofill{border-radius:0;-webkit-text-fill-color:var(--ink)!important;caret-color:var(--ink);box-shadow:0 0 0 1000px');
  });

  it('registers a dedicated rendered Light Dark matrix',()=>{
    expect(runner).toContain("scripts/theme-system-qa.mjs");
    expect(rendered).toContain("for(const theme of ['light','dark'])");
    expect(rendered).toContain("mode:'desktop'");
    expect(rendered).toContain("mode:'mobile'");
    expect(rendered).toContain('representative tablet parity');
    expect(rendered).toContain('grayscale');
  });
});
