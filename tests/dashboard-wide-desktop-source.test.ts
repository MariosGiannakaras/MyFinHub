import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

describe('Dashboard wide-desktop and provider-artwork contracts',()=>{
  it('bounds and centers the Dashboard while preserving deliberate account gutters',()=>{
    const target=read('src/styles/dashboard-approved-target.css');
    const geometry=read('src/styles/workspace-heading-metrics.css');
    expect(geometry).toContain('.dashboard-approved,[data-skeleton-page=dashboard]>.skeleton-page-stack{width:min(100%,clamp(1880px,88vw,2200px));margin-inline:auto;padding-inline:clamp(6px,.65vw,14px)}');
    expect(target).not.toContain('width:min(100%,1880px)');
    expect(read('src/styles/root-compat.css')).toContain("@import './workspace-heading-metrics.css';");
    expect(target).toContain('gap:clamp(12px,.85vw,20px)!important');
    expect(target).not.toContain('left:38%;right:0;top:-4px;bottom:0;width:auto');
    const completion=read('src/pages/DashboardCompletion.css');
    expect(completion).toContain('grid-template-rows:auto minmax(83px,1fr) auto auto;gap:4px');
    expect(completion).toContain('height:83px!important');
    expect(completion).toContain('inset:auto!important');
    expect(completion).toContain('padding:0!important');
    expect(read('src/styles/dashboard-desktop-alignment.css')).not.toContain('right:-40px;top:3px');
  });

  it('uses canonical provider artwork instead of Dashboard-local fake marks or decorative halos',()=>{
    const marks=read('src/styles/dashboard-bankmark-chart-attention.css');
    const alignment=read('src/styles/dashboard-desktop-alignment.css');
    expect(marks).toContain('.approved-account-icon:has(>.bank-brand-mark:is([data-bank-logo-source="local-image"],[data-bank-logo-source="provider-storage"]))');
    expect(marks).toContain('object-fit:contain;object-position:center');
    expect(alignment).not.toContain('bankmark-alpha::before');
    expect(alignment).not.toContain('bankmark-revolut::before');
    expect(alignment).not.toContain('bankmark-national::before');
    expect(alignment).not.toContain('bankmark-eurobank::before');
    expect(alignment).not.toContain('account-tone-0 .approved-account-icon::before');
    expect(alignment).not.toContain('account-tone-2 .approved-account-icon .bank-logo-text::before');
  });

  it('locks focused rendered geometry at standard, wide and large desktop widths',()=>{
    const qa=read('scripts/shell-dashboard-hierarchy-qa.mjs');
    expect(qa).toContain('await viewport(1440,1000,false)');
    expect(qa).toContain('await viewport(1920,1080,false)');
    expect(qa).toContain('await viewport(2560,1440,false)');
    expect(qa).toContain('2560px Dashboard centers a bounded workspace instead of stretching or remaining left-pinned');
    expect(qa).toContain('reporting-period row stays transparent instead of reading as a second header');
    expect(qa).toContain('real provider artwork removes the decorative primary-card wrapper/halo');
  });
});
