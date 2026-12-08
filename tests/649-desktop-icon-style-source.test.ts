import { readFileSync } from 'node:fs';
import { describe,expect,it } from 'vitest';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('desktop-first finance icon presentation contract',()=>{
  it('keeps badge geometry in one dimension token and never partially resizes the flex item',()=>{
    const shared=read('src/styles/finance-icons-account-marks.css');
    const dashboard=read('src/styles/dashboard-approved-target.css');
    expect(shared).toContain('width:var(--icon-size);height:var(--icon-size);flex:0 0 var(--icon-size)');
    expect(dashboard).toContain('.movement-title .finance-icon{--icon-size:22px');
    expect(dashboard).toContain('.upcoming-icon{--icon-size:26px');
    expect(read('src/styles/quick-entry-desktop-composition.css')).toContain('button>.finance-icon{--icon-size:30px');
    expect(read('src/styles/recurring-brand-mark.css')).toContain('.recurring-brand-mark>.finance-icon{--icon-size:100%;background:transparent;border:0}');
    expect(shared).toContain('.finance-icon>svg,.category-icon-glyph>svg{display:block}');
  });
  it('renders one icon surface in Dashboard while leaving bank artwork and user icon preferences intact',()=>{
    const page=read('src/pages/DashboardPage.tsx');
    for(const name of ['approved-account-icon','upcoming-icon','kpi-icon'])expect(page).toContain('<FinanceIcon className="'+name+'"');
    expect(page).not.toContain('<span className="upcoming-icon"><FinanceIcon');
    expect(page).not.toContain('<span className="kpi-icon green"><FinanceIcon');
    expect(page).toContain('<BankBrandMark');
    expect(read('src/components/FinanceIcon.tsx')).toContain('style={color?{color}:undefined}');
    expect(read('src/components/CategoryIconGlyph.tsx')).toContain('data-icon-pack={decoded.pack}');
  });
  it('uses resolved semantic colors, not light-only literals or a broad nested span override',()=>{
    const shared=read('src/styles/finance-icons-account-marks.css');
    expect(shared).toContain('.finance-icon.tone-red{--icon-tone:var(--finance-negative)}');
    expect(shared).toContain('.finance-icon.tone-green{--icon-tone:var(--finance-positive)}');
    expect(shared).toContain('.finance-icon.tone-teal{--icon-tone:var(--finance-saving)}');
    expect(shared).toContain('.finance-icon.tone-indigo{--icon-tone:var(--finance-installment)}');
    const dashboard=read('src/styles/dashboard-approved-target.css');
    expect(dashboard).not.toContain('.approved-account-delta.positive{color:#');
    expect(dashboard).toContain('.summary-income small,.summary-income b{color:var(--finance-positive)}');
    expect(dashboard).toContain('.summary-expense small,.summary-expense b{color:var(--finance-negative)}');
    const dark=read('src/styles/dark-theme-surfaces.css');
    expect(dark).not.toContain('.approved-kpi-strip span:not(.kpi-icon)');
    expect(dark).toContain('.approved-kpi-strip article>div>span:not(.positive,.negative)');
    const assignment=read('src/components/CategoryIconAssignmentWorkspace.css');
    expect(assignment).not.toContain('color:var(--blue-3)');
    expect(assignment).toContain('.category-icon-unified-copy>b{overflow-wrap:anywhere;');
    expect(assignment).toContain('.category-icon-unified-submain .category-icon-unified-state{grid-column:2;justify-self:start;');
    expect(read('src/styles/category-icon-workspace.css')).toContain('.category-icon-option>span:last-child:not(:has(b))');
    expect(read('src/pages/SettingsPage.css')).toContain('.category-icon-pack-preview{display:flex!important;align-items:center;gap:2px;color:var(--accent)}');
  });
  it('requires computed geometry and contrast in the existing cross-route browser QA owners',()=>{
    const helper=read('scripts/icon-presentation-check.mjs');
    expect(helper).toContain("reason:'non-square-or-clipped-glyph'");
    expect(helper).toContain("reason:'clipped-label'");
    expect(helper).toContain("ratio<(kind==='icon'?3:4.5)");
    expect(read('scripts/shell-dashboard-hierarchy-qa.mjs')).toContain("assertDashboardIconPresentation('desktop Dark')");
    expect(read('scripts/icon-packs-qa.mjs')).toContain("assertTaxonomyPresentation('approved taxonomy desktop Dark')");
    expect(read('scripts/category-icon-adoption-qa.mjs')).toContain('assertAdoptedIconPresentation');
  });

  it('keeps semantic dashboard grouping and finance values at their owning layer',()=>{
    const dashboard=read('src/styles/dashboard-approved-target.css');
    const alignment=read('src/styles/dashboard-desktop-alignment.css');
    const dark=read('src/styles/dark-theme-surfaces.css');
    expect(dashboard).toContain('.approved-secondary-panel{min-height:80px');
    expect(dashboard).toContain('.approved-secondary-account small{display:block;font-size:var(--dashboard-caption-size);color:var(--text-secondary);overflow-wrap:anywhere');
    expect(dashboard).toContain('.dashboard-approved .approved-kpi-strip{grid-template-columns:repeat(3,minmax(0,1fr))}');
    expect(dashboard).toContain('.dashboard-approved .approved-kpi-strip article:nth-child(4){border-left:0}');
    expect(dashboard).toContain('.approved-kpi-strip b{font-size:12px;color:var(--ink);overflow-wrap:anywhere}');
    expect(alignment).not.toContain('.dashboard-approved-heading p{color:#');
    expect(dark).not.toContain('html[data-theme="dark"] .approved-account-card,');
    expect(dark).not.toContain('html[data-theme="dark"] .dashboard-approved .approved-kpi-strip{');
    expect(dark).toContain('.transactions-summary-copy strong:not(.positive,.negative)');
  });

  it('lets the shared input shell own search geometry, focus and semantic foregrounds',()=>{
    const theme=read('src/lib/theme.ts');
    const tx=read('src/styles/transactions-approved.css');
    expect(theme).toContain('.searchbox:not(.app-input-shell)');
    expect(theme).not.toContain('.owned-input,.searchbox,input');
    expect(theme).toContain('input::placeholder,textarea::placeholder{color:var(--muted)!important}');
    expect(tx).toContain('.transactions-approved-filters .app-input-shell.searchbox{--control-height:42px;--control-radius:9px;');
    expect(tx).not.toContain('.transactions-approved-filters .searchbox{height:42px;');
    expect(tx).toContain('.transactions-approved-table tbody tr:hover td{background:var(--surface-hover)}');
    expect(tx).toContain('.transactions-approved-table tbody tr.is-selected td{background:var(--surface-selected)}');
    expect(tx).not.toContain('.transactions-category-cell .finance-icon{flex:0 0 auto}');
    expect(read('src/styles/recurring-approved-target.css')).toContain('.semantic-list-title>.recurring-brand-mark{width:34px!important;height:34px!important;flex-basis:34px!important}');
    expect(read('src/pages/RecurringPage.tsx')).toContain('<RecurringBrandMark item={item}');
    expect(read('src/styles/row-action-controls.css')).toContain('.row-actions .danger{color:var(--error);background:var(--error-bg)}');
  });

  it('requires settled theme-correct captures, readable labels and shared search focus',()=>{
    const helper=read('scripts/icon-presentation-check.mjs');
    expect(helper).toContain('export async function inspectSettledPresentation');
    expect(helper).toContain('Number.isFinite(anim.effect?.getComputedTiming()?.endTime)');
    expect(helper).toContain('chartReady');
    expect(helper).toContain('range.getClientRects()');
    const theme=read('scripts/theme-system-qa.mjs');
    expect(theme).toContain('captured theme matches ');
    expect(theme).toContain('shared desktop search shell retains one focus owner');
    expect(theme).toContain('semantic ledger amount and trend contrast');
    expect(read('scripts/planning-forecast-qa.mjs')).toContain('settled Planning capture');
    expect(read('scripts/shell-dashboard-hierarchy-qa.mjs')).toContain('account and KPI labels remain readable without clipping');
    const registry=JSON.parse(read('quality/defect-patterns.json'));
    expect(registry.patterns.find((p:{id:string})=>p.id==='FP-044').evidence).toContain('https://github.com/MariosGiannakaras/MyFinHub/pull/691');
  });

  it('keeps transaction detail and Attention severity presentation single-owned in both themes',()=>{
    const page=read('src/pages/TransactionsPage.tsx');
    const tx=read('src/styles/transactions-approved.css');
    const dark=read('src/styles/dark-theme-surfaces.css');
    const attention=read('src/styles/attention-approved-target.css');
    expect(page).toContain('<FinanceIcon className="transactions-detail-icon"');
    expect(page).not.toContain('<span className="transactions-detail-icon"><FinanceIcon');
    expect(tx).toContain('.transactions-detail-icon{--icon-size:54px');
    expect(dark).not.toContain('html[data-theme="dark"] .transactions-detail-icon{');
    expect(attention).not.toMatch(/background:color-mix\(in srgb,var\(--surface\) \d+%,white\)/);
    for(const [role,token] of [['danger','error'],['warning','warning'],['pending','accent'],['notice','info']]){
      expect(attention).toContain('.attention-approved-summary-card.'+role+'{color:var(--'+token+')}');
    }
    expect(read('scripts/theme-system-qa.mjs')).toContain('Attention severity glyph and label contrast');
  });

  it('preserves readable dense identity, amounts, and filter selections without hiding finance rows',()=>{
    const planning=read('src/styles/planning-approved-target.css');
    expect(planning).toContain('.planning-account-route>span>b{min-width:0;line-height:1.3;overflow-wrap:anywhere}');
    expect(planning).toContain('.planning-account-route:not(.single){display:grid;grid-template-columns:14px minmax(0,1fr)');
    expect(planning).toContain('.planning-account-card>header b{min-width:0;color:var(--ink);overflow-wrap:anywhere}');
    expect(planning).toContain('.planning-account-state{grid-column:2;justify-self:start;max-width:100%;overflow-wrap:anywhere');
    expect(planning).toContain('grid-template-columns:repeat(4,minmax(0,1fr))');
    expect(read('src/styles/transactions-approved.css')).toContain('html[data-text-size=large] .transactions-approved-filters{grid-template-columns:repeat(3,minmax(0,1fr))}');
    expect(read('scripts/planning-forecast-qa.mjs')).toContain('Planning account names and horizon labels remain fully readable');
    expect(read('scripts/theme-system-qa.mjs')).toContain('large-text filter selections retain complete visible labels');
  });

  it('initializes canonical theme tokens for every QA route and excludes composite search from both legacy cascade owners',()=>{
    const qa=read('src/qa.tsx');
    const legacy=read('src/styles/transaction-filter-table.css');
    const theme=read('src/lib/theme.ts');
    expect(qa.indexOf('initializeTheme();')).toBeGreaterThan(-1);
    expect(qa.indexOf('initializeTheme();')).toBeLessThan(qa.indexOf('createRoot('));
    expect(legacy).toContain('.searchbox{flex:1}');
    expect(legacy).toContain('.searchbox:not(.app-input-shell){');
    expect(legacy).toContain('.searchbox:not(.app-input-shell) input{');
    expect(theme).toContain('.searchbox:not(.app-input-shell)');
    expect(legacy).not.toContain('.searchbox{flex:1;display:flex');
    const proof=read('scripts/icon-presentation-check.mjs');
    expect(proof).toContain('Presentation QA requires the initialized semantic theme');
    expect(proof).toContain('Screenshot QA requires the initialized semantic theme');
    expect(proof).toContain("CSS.supports('color',color)");
  });


  it('keeps compact IBAN copy on the shared quiet variant without masking account names',()=>{
    expect(read('src/components/AccountIban.tsx')).toContain("variant={compact?'quiet':'default'}");
    expect(read('src/styles/account-iban-surfaces.css')).toContain('.account-iban .account-iban-copy[data-copy-error="true"]{color:var(--error)!important;border-color:var(--error)!important}');
    const qa=read('scripts/shell-dashboard-hierarchy-qa.mjs');
    expect(qa).toContain("copy.image==='none'&&copy.shadow==='none'");
    expect(qa).toContain("const minTarget=label==='tablet'?32:47.5");
    expect(qa).toContain('copy.width>=minTarget&&copy.height>=minTarget');
    expect(qa).toContain('!copy.glyphOverlapsName');
    expect(read('scripts/account-metadata-qa.mjs')).toContain('copyFailure.errorControl&&copyFailure.errorTone');
  });

  it('keeps physical card edit slots and quiet Attention controls outside conflicting generic theme chrome',()=>{
    const card=read('src/styles/card-details-dialog.css');
    expect(card).toContain('color:inherit!important;background:transparent!important;box-shadow:none;');
    expect(card).toContain('.card-inline-value::placeholder{color:var(--card-muted)!important');
    expect(card).toContain('@media(min-width:681px),(max-width:360px){.app-card-details-inline .card-inline-edit-host>.card-inline-pan{width:calc(100% + 24px);max-width:none}}');
    expect(read('src/pages/AttentionPage.tsx').match(/variant="quiet" className="attention-approved-icon-action"/g)?.length).toBe(2);
    expect(read('src/styles/attention-approved-target.css')).toContain('.attention-approved-icon-action{width:32px;height:32px;display:grid;place-items:center;border-radius:9px}');
    expect(read('scripts/frontend-qa.mjs')).toContain('inline card fields retain intrinsic face colors without generic form boxes');
    expect(read('scripts/frontend-qa.mjs')).toContain('liveEdit.scrollHeight<=liveEdit.clientHeight+2');
  });

  it('checks actual opaque navigation gradient stops in both themes rather than substituting a white background',()=>{
    const proof=read('scripts/icon-presentation-check.mjs');
    expect(proof).toContain("if(kind==='navigation')");
    expect(proof).toContain("reason:'unsupported-navigation-background'");
    expect(proof).toContain('ratio=Math.min(contrast(foreground,paint([stops[1]])),contrast(foreground,paint([stops[2]])))');
    expect(proof).toContain("ratio<(kind==='icon'?3:4.5)");
    const completion=read('scripts/ui-ux-completion-qa.mjs');
    expect(completion).toContain("for(const theme of ['light','dark'])");
    expect(completion).toContain("['.sidebar nav button.active','navigation']");
    expect(completion).toContain("['.sidebar nav button:not(.active)','navigation']");
    expect(completion).toContain('active.count===1&&inactive.count>0&&active.failures.length===0&&inactive.failures.length===0');
    expect(completion).not.toContain("nav:ratio('.sidebar nav button')");
  });

});
