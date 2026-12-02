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
    expect(shared).toContain('html[data-theme=dark] .finance-icon.tone-teal');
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
});
