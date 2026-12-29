import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');

describe('owner screenshot reconciliation #630 shared UX source locks',()=>{
  it('uses genuine provider wordmarks and unframed network marks in both card renderers',()=>{
    const debit=read('src/components/InteractivePaymentCard.tsx');
    const credit=read('src/components/CanonicalCreditCardStack.tsx');
    const network=read('src/components/CardNetworkMark.css');
    const creditNetwork=read('src/styles/canonical-credit-card-stack-4.css');
    expect(debit).toContain('role="wordmark" surfaceTone={cardBrandSurfaceTone(card)}');
    expect(credit).toContain("providerBrandUrl(provider,'wordmark',cardBrandSurfaceTone(card.source))");
    expect(network).toContain('background:transparent;');
    expect(network).toContain('box-shadow:none;');
    expect(network).toContain('.payment-card[data-card-tone=dark] .card-network-assets .visa-logo');
    expect(network).toContain('#myfinhub-card-stack .card-network-assets');
    expect(network).toContain('--net-w:62px;--net-bw:54px;--net-bh:28px');
    expect(network).toContain('--net-w:74px;--net-bw:58px;--net-bh:30px');
    expect(network).toContain('--net-w:54px;--net-bw:48px;--net-bh:25px');
    expect(network).toContain('--net-w:62px;--net-bw:52px;--net-bh:27px');
    expect(network).toContain('--net-vw:46px;--net-vh:15px;--net-mw:39px;--net-mh:20px');
    expect(network).toContain('--net-vw:49px;--net-vh:16px;--net-mw:41px;--net-mh:21px');
    expect(network).toContain('--net-vw:40px;--net-vh:13px;--net-mw:34px;--net-mh:18px');
    expect(network).toContain('--net-vw:43px;--net-vh:14px;--net-mw:36px;--net-mh:19px');
    expect(creditNetwork).not.toContain('.card-network-assets .card-network-badge');
    expect(read('src/styles/root-compat.css')).toContain("@import '../components/CardNetworkMark.css';");
    expect(read('src/components/CardNetworkMark.tsx')).not.toContain("import './CardNetworkMark.css'");
    expect(read('src/components/CardCreateDialog.tsx')).toContain("data-card-tone={selected?cardBrandSurfaceTone(preview):'light'}");
    expect(read('src/components/CardDetailsDialog.tsx')).toContain('data-card-tone={cardBrandSurfaceTone(card)}');
  });
  it('inspects official full wordmarks on both card routes instead of the superseded square card-mark',()=>{
    const qa=read('scripts/brand-visual-qa.mjs');
    expect(qa).toContain('Cards bank identity loads a bound production Piraeus wordmark image');
    expect(qa).toContain('Credit bank identity uses the bound production wordmark image');
    expect(qa).toContain('piraeus-wordmark-light.png');
    expect(qa).toContain('piraeus-wordmark-dark.png');
    expect(qa).toContain('state.piraeusProductionWordmark>=1');
    expect(qa).toContain('state.piraeusProductionLogo>=1');
    expect(qa).not.toContain('state.piraeusProductionCardMark>=1');
    expect(qa).toContain('state.loadedProviderStorage===state.providerStorageImages');
  });
  it('keeps debit card geometry stable on reveal and credit long PAN wrapping',()=>{
    const debit=read('src/components/InteractivePaymentCard.css');
    const credit=read('src/styles/canonical-credit-card-stack-1.css');
    expect(debit).toContain('.prototype-payment-card:has(.card-number.revealed){aspect-ratio:1.586/1;min-height:207px}');
    const panRule=credit.match(/#myfinhub-card-stack\s+\.card-number\s*\{([^}]+)\}/)?.[1];
    expect(panRule).toBeDefined();
    expect(panRule).toMatch(/(?:^|;)\s*white-space:\s*normal\s*;/);
    expect(panRule).toMatch(/(?:^|;)\s*overflow-wrap:\s*anywhere\s*;/);
    expect(credit).toContain('.card-number.card-number-long{');
    expect(credit).not.toContain('.payment-card[data-revealed="true"] .card-number');
  });
  it('keeps debit/credit actions quiet without dropping real network artwork or mobile hit areas',()=>{
    const debit=read('src/components/InteractivePaymentCard.css');
    const credit=read('src/styles/canonical-credit-card-stack-1.css');
    expect(debit).not.toContain('.prototype-payment-card .mastercard-symbol');
    expect(debit).not.toContain('.prototype-payment-card.is-large .card-icon-btn{width:37px');
    expect(debit).toContain('.prototype-payment-card .card-icon-btn{width:40px;height:40px;min-width:40px');
    expect(debit).toContain('margin:-9.5px 0 -9.5px -9.5px;padding:0');
    expect(debit).toContain('.prototype-payment-card .card-toolbar{display:grid;grid-template-columns:repeat(3,40px);gap:2px}');
    expect(debit).toContain('min-width:40px;margin:0;border-radius:10px');
    const qa=read('scripts/frontend-qa.mjs');
    expect(qa).toContain('fit.networkBottom<=fit.cardBottom+2');
    expect(qa).toContain('fit.brandRight<=fit.toolbarLeft+2');
    expect(debit).toContain('position:relative;width:40px;height:40px;min-width:40px;min-height:40px');
    expect(credit).toContain('background:transparent;');
  });
  it('preserves owner 4x4 PAN boundaries and clips no secure form fields',()=>{
    const details=read('src/lib/cardDetails.ts');
    const editor=read('src/styles/card-details-dialog.css');
    expect(details).toContain(".replace(/\\D/g,'').slice(0,16)");
    expect(editor).toContain('.app-card-details-inline .card-inline-value{');
  });
  it('runs real WebKit from the version-matched immutable Playwright image without apt mirror stalls',()=>{
    const workflow=read('.github/workflows/cross-engine-smoke.yml');
    expect(workflow).toContain('mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e');
    expect(workflow).toContain('playwright@1.62.1');
    expect(workflow).toContain('webkit.executablePath()');
    expect(workflow).toContain('node scripts/webkit-smoke.mjs');
    expect(workflow).not.toContain('install --with-deps');
    expect(workflow).not.toContain('if-no-files-found: ignore');
  });
  it('shares CVV preservation semantics across debit and credit inline editors',()=>{
    const details=read('src/components/CardDetailsDialog.tsx');
    const style=read('src/styles/card-details-dialog.css');
    expect(details).toContain('aria-describedby={cvvHintId}');
    expect(details).toContain("requireCvv?'Απαιτείται CVV 3 ψηφίων.':'Κενό = διατήρηση υπάρχοντος CVV'");
    expect(details).toContain('normalizeCardDetailsInput({pan,expiry,cvv},{requireCvv})');
    expect(read('src/pages/CardsPage.tsx')).toContain('<CardDetailsDialog inline open');
    expect(read('src/pages/CreditCardPage.tsx')).toContain('<CardDetailsDialog key={detailsCard.id} inline open');
    expect(style).toContain('display:block;width:100%;min-width:0;max-width:100%');
    expect(style).not.toContain('.app-card-details-dialog-body');
    expect(details).not.toContain('DialogShell');
  });
  it('compacts taxonomy row composition without removing actions or reducing hit targets',()=>{
    const css=read('src/styles/category-taxonomy-editor.css');
    const page=read('src/components/CategoryIconsWorkspace.tsx');
    expect(css).toContain('.category-taxonomy-card{display:grid;gap:9px;padding:11px;');
    expect(css).toContain('.taxonomy-subcategory-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:7px;align-items:center;padding:7px;');
    expect(css).toContain('.taxonomy-row-actions button{width:40px;height:40px;');
    expect(page).toContain("type:'reorder-subcategory'");
  });
  it('applies app-wide containment across desktop and responsive workspace tracks',()=>{
    const shell=read('src/styles/shell-navigation-foundations.css');
    const responsive=read('src/styles/root-responsive-coordination.css');
    expect(shell).toContain('.app-shell>main,.workspace,.page-stack{min-width:0;max-width:100%;box-sizing:border-box}');
    expect(responsive).toContain('.app-shell>main,.workspace,.page-stack{min-width:0;width:100%;max-width:100%}');
    expect(shell).toContain('grid-template-columns:var(--shell-rail) minmax(0,1fr)');
    expect(read('src/styles/route-skeleton-system.css')).toContain('grid-template-columns:var(--shell-rail) minmax(0,1fr);gap:var(--shell-gap);padding:var(--shell-gutter)');
    expect(shell).toContain('.sidebar nav button>span,.nav-group-label{min-width:0;white-space:normal;overflow-wrap:anywhere}');
    expect(read('scripts/ui-ux-hardening-qa.mjs')).toContain('workspace width must not decrease as viewport grows');
  });
  it('keeps real hover tilt unobstructed and aligns the Dashboard privacy action',()=>{
    const motion=read('src/styles/interaction-motion-states.css');
    const dashboard=read('src/styles/dashboard-desktop-alignment.css');
    expect(motion).toContain('.payment-card:hover{box-shadow:');
    expect(motion).not.toContain('.payment-card:hover{transform:');
    expect(dashboard).toContain('.dashboard-approved-heading .privacy-toggle{min-width:136px;transform:none}');
  });
  it('keeps wider Settings tab-panel geometry and compact category rows',()=>{
    const settings=read('src/pages/SettingsPage.css');
    expect(settings).toContain('.settings-tab-panel{min-width:0;width:100%');
    expect(readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8')).toContain('.settings-tabs-page,[data-skeleton-page=settings]>.skeleton-page-stack{width:min(100%,1800px);margin-inline:auto}');
    expect(settings).toContain('.settings-categories-only .category-taxonomy-card{gap:7px;padding:9px;');
    expect(settings).toContain('@media(min-width:1850px)');
  });
  it('gives transaction detail-row controls real expanded state, keeping finance edit/delete actions',()=>{
    const page=read('src/pages/TransactionsPage.tsx');
    const css=read('src/styles/transactions-approved.css');
    expect(page).toContain('className="row-context-button"');
    expect(page).toContain('aria-expanded={isSelected}');
    expect(page).toContain('if(isSelected){setDetailOpen(false);return}');
    expect(page).toContain('const rowActions=');
    expect(css).toContain('width:100%;margin-inline:0');
  });
});
