import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const settings=readFileSync(new URL('../src/pages/SettingsPage.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/pages/SettingsPage.css',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const routing=readFileSync(new URL('../src/lib/routing.ts',import.meta.url),'utf8');
const dialog=readFileSync(new URL('../src/components/DialogShell.tsx',import.meta.url),'utf8');
const qa=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');
const rendered=readFileSync(new URL('../scripts/settings-tabs-qa.mjs',import.meta.url),'utf8');
const finance=readFileSync(new URL('../src/hooks/useFinance.ts',import.meta.url),'utf8');

describe('Settings post-v1.4 remediation contracts',()=>{
  it('keeps legacy motion data inert and makes OS reduced motion authoritative',()=>{
    expect(settings).toContain('const {motion:_legacyMotion,...persisted}=settings');
    expect(settings).not.toContain("motion: 'full'");
    expect(app).not.toContain("savingsTargetRate:rate,motion:'full'");
    expect(app).not.toContain("settings: { ...settings, motion: 'full' }");
    expect(app).toContain("document.documentElement.dataset.motion = 'full'");
    expect(dialog).toContain('const reduce=Boolean(systemReduced)');
    expect(dialog).not.toContain("motionMode==='reduced'");
    expect(qa).toContain("document.documentElement.dataset.motion='full'");
    expect(qa).toContain("if(params.get('motion')==='reduced')next.state.settings.motion='reduced'");
    expect(finance).toContain('const {motion:_legacyMotion,...settings}=migrated.state.settings');
    expect(finance).not.toContain("motion:'full'");
    const completion=readFileSync(new URL('../scripts/ui-ux-completion-qa.mjs',import.meta.url),'utf8');
    expect(completion).toContain("name:'prefers-reduced-motion',value:'reduce'");
    expect(completion).toContain("reducedMotionState.system&&reducedMotionState.app==='full'");
    expect(completion).toContain('OS reduced motion leaves workspace at rest');
    expect(completion).not.toContain("navigate({page:'dashboard',motion:'reduced'}");

  });

  it('makes all seven Settings tabs addressable through canonical hash routes',()=>{
    expect(routing).toContain("SETTINGS_TAB_IDS=['general','profile','accounts','categories','icons','rules','data']");
    expect(routing).toContain("return {page:'settings',notFound:false,settingsTab:sectionPart as SettingsTabId}");
    expect(routing).toContain("export function settingsHash(tab:SettingsTabId)");
    expect(app).toContain("const [settingsTab,setSettingsTab]=useState<SettingsTabId>(initialRoute.settingsTab??'general')");
    expect(app).toContain('const navigateSettingsTab=(tab:SettingsTabId)=>');
    expect(app).toContain("setSettingsTab(next.settingsTab??'general')");
    expect(app).toContain('activeTab={settingsTab} onActiveTabChange={navigateSettingsTab}');
    expect(settings).toContain('const activeTab=controlledTab??localTab');
  });

  it('keeps stable tab-panel references and an accurate resize-aware scroll cue',()=>{
    expect(settings).toContain('SETTINGS_TABS.filter(tab=>tab.id!==activeTab).map');
    expect(settings).toContain('role="tabpanel" aria-labelledby={`settings-tab-${tab.id}`} hidden');
    expect(settings).toContain('new ResizeObserver(()=>revealSelected())');
    expect(settings).toContain("rail.addEventListener('scroll',syncEdges,{passive:true})");
    expect(css).toContain('var(--rail-before,0px)');
    expect(css).toContain('var(--rail-after,0px)');
    expect(rendered).toContain('all seven tab panel ID references exist');
    expect(rendered).toContain("await pressTabKey('End')");
    expect(rendered).toContain('selected tab fully visible, accurate directional edge cue and focus');
  });

  it('uses a wider bounded Settings workspace without horizontal overflow',()=>{
    expect(css).toContain('.settings-tabs-page{gap:14px}');
    expect(readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8')).toContain('.settings-tabs-page,[data-skeleton-page=settings]>.skeleton-page-stack{width:min(100%,1800px);margin-inline:auto}');
    expect(css).toContain('.settings-accounts-stack{grid-template-columns:minmax(0,1fr) minmax(0,2fr);align-items:start}');
    expect(css).toContain('.settings-tab-panel{min-width:0;width:100%;box-sizing:border-box}');
    expect(css).toContain('.settings-general-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start;width:100%;margin-inline:auto}');
    expect(css).toContain('.settings-tab-panel>div{min-width:0;width:100%;max-width:100%;box-sizing:border-box}');
    expect(rendered).toContain('tab frame and visible content keep identical width');
  });

  it('separates platform identity from actual update status and Profile access',()=>{
    const update=readFileSync(new URL('../src/components/DesktopUpdatePanel.tsx',import.meta.url),'utf8');
    expect(update).toContain('{desktop?<div><span>Κατάσταση ενημερώσεων</span>');
    expect(update).not.toContain("return 'Windows Desktop';");
    expect(update).not.toContain("return 'Web';");
    expect(rendered).toContain('General keeps one platform identity and application version');
    expect(rendered).toContain('Profile does not duplicate application metadata');
  });

  it('keeps support diagnostics out of the product-default baseline',()=>{
    expect(settings).not.toContain('runtimeEnv?.DEV');
    expect(settings).toContain("VITE_MYFINHUB_SUPPORT_DIAGNOSTICS==='1'");
    expect(settings).toContain("get('support-diagnostics')==='1'");
    expect(rendered).toContain('product-default Settings baseline excludes support diagnostics');
    expect(rendered).toContain("support-diagnostics','1'");
  });

  it('distinguishes legitimate subcategory disclosure from the icon picker in Categories (#649 I20.01 sibling QA)',()=>{
    const taxonomy=readFileSync(new URL('../src/components/CategoryIconsWorkspace.tsx',import.meta.url),'utf8');
    expect(taxonomy).toContain('className="taxonomy-icon-disclosure taxonomy-subcategory-disclosure"');
    expect(taxonomy).toContain('{showIcons?<details className="taxonomy-icon-disclosure">');
    expect(rendered).toContain('.taxonomy-icon-disclosure:not(.taxonomy-subcategory-disclosure)');
    expect(rendered).toContain('subcategoryCount:disclosure.length');
    expect(rendered).toContain('!sections.pickerVisible&&sections.subcategoryCount>0');
  });

  it('directly covers every Settings tab in Light/Dark and bounded wide desktop evidence',()=>{
    expect(rendered).toContain("const tabs=[");
    expect(rendered).toContain("assert((await applyTheme('light'))==='light'");
    expect(rendered).toContain("assert((await applyTheme('dark'))==='dark'");
    expect(rendered).toContain("settings-${tab.id}-dark-desktop");
    expect(rendered).toContain("[1920,1080,'1920'],[2560,1440,'2560']");
    expect(rendered).toContain('geometry.page<=1801&&geometry.panel<=1801&&Math.abs(geometry.page-geometry.panel)<=2');
    expect(rendered).toContain('settings-diagnostics-explicit-desktop');
  });
});
