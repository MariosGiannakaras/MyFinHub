import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bankBrandAsset, bankBrandCardMark, bankBrandFallbackMark, bankBrandKey } from '../src/lib/bankBrands.js';

const root=process.cwd();
const source=(relative:string)=>fs.readFileSync(path.join(root,relative),'utf8');

describe('bank brand identity',()=>{
  it('resolves supported banks from account ids and names',()=>{
    expect(bankBrandKey('piraeus-payroll','Μισθοδοσίας')).toBe('piraeus');
    expect(bankBrandKey('revolut','Revolut')).toBe('revolut');
    expect(bankBrandKey('alpha-main','Alpha Bank')).toBe('alpha');
    expect(bankBrandKey('national-main','Εθνική Τράπεζα')).toBe('national');
    expect(bankBrandKey('nbg-main','National Bank of Greece')).toBe('national');
    expect(bankBrandKey(undefined,'Εθνική Τράπεζα')).toBe('national');
    expect(bankBrandKey('eurobank-main','Eurobank')).toBe('eurobank');
    expect(bankBrandKey(undefined,'Eurobank')).toBe('eurobank');
    expect(bankBrandKey('payzy','payzy')).toBe('payzy');
    expect(bankBrandKey('viva','Viva.com')).toBe('viva');
  });

  it('keeps safe cash and unknown-account fallbacks',()=>{
    expect(bankBrandKey('cash','Μετρητά')).toBe('cash');
    expect(bankBrandKey('custom-bank','CUSTOM')).toBe('generic');
  });

  it('uses only owner-approved local brand assets and deliberately falls back where artwork is unavailable',()=>{
    for(const key of ['piraeus','alpha','revolut','payzy','viva'] as const){
      const asset=bankBrandAsset(key);
      expect(asset).not.toBeNull();
      expect(asset?.label.length).toBeGreaterThan(2);
      expect(JSON.stringify(asset)).not.toMatch(/https?:\/\//);
      if(asset){
        expect(bankBrandFallbackMark(asset).length).toBeGreaterThan(2);
        expect(bankBrandCardMark(asset).length).toBeGreaterThan(2);
        if(asset.source==='local-image'){
          expect(asset.src.length).toBeGreaterThan(3);
          expect(asset.src).not.toMatch(/^https?:\/\//);
        }
      }
    }
    for(const key of ['national','eurobank'] as const){
      expect(bankBrandAsset(key)).toBeNull();
    }
    const piraeus=bankBrandAsset('piraeus');
    const alpha=bankBrandAsset('alpha');
    expect(piraeus?.source).toBe('local-image');
    expect(alpha?.source).toBe('local-image');
    if(piraeus?.source==='local-image')expect(piraeus.wordmarkSrc).toBeTruthy();
    if(alpha?.source==='local-image')expect(alpha.wordmarkSrc).toBeTruthy();
    expect(bankBrandAsset('payzy')?.source).toBe('local-image');
    expect(bankBrandAsset('viva')?.source).toBe('local-image');
  });

  it('keeps Dashboard, card preview and both rendered card implementations on one registry contract',()=>{
    const dashboard=source('src/pages/DashboardPage.tsx');
    const createDialog=source('src/components/CardCreateDialog.tsx');
    const paymentCard=source('src/components/InteractivePaymentCard.tsx');
    const canonicalStack=source('src/components/CanonicalCreditCardStack.tsx');
    expect(dashboard).toContain('<BankBrandMark');
    const planning=source('src/components/PlanningApprovedDesktop.tsx');
    const planningMarks=planning.match(/<BankBrandMark[^>]+>/g)??[];
    expect(planningMarks.length).toBe(5);
    expect(planningMarks.every(mark=>mark.includes('surfaceTone="light"'))).toBe(true);
    expect(source('src/components/AccountManagementSettings.tsx')).toContain('<BankBrandMark id={provider.id} name={provider.displayName} surfaceTone="light"/>');
    expect(source('scripts/planning-forecast-qa.mjs')).toContain('Planning Revolut uses matching light plate artwork');
    expect(createDialog).toContain('<BankBrandMark');
    expect(paymentCard).toContain('role="wordmark"');
    expect(paymentCard).toContain('cardBrandSurfaceTone(card)');
    expect(paymentCard).not.toContain('piraeus-slashes');
    expect(paymentCard).not.toContain('revolut-wordmark');
    expect(paymentCard).not.toContain('>ALPHA BANK<');
    expect(paymentCard).toContain('aria-label={`${cardLabel(card)} · ${bank.name}`}');
    expect(canonicalStack).toContain("from '../lib/bankBrands'");
    expect(canonicalStack).toContain('bankBrandKey(card.bankId,label)');
    expect(canonicalStack).toContain('bankBrandCardMark(asset)');
    expect(canonicalStack).not.toContain("import vivaLogo from '../assets/canonical-credit-card/viva-logo.png'");
    expect(canonicalStack).not.toContain("import payzyLogo from '../assets/canonical-credit-card/payzy-logo.png'");
  });
});
