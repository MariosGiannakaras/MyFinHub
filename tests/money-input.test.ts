import { describe, expect, it } from 'vitest';
import { moneyToCents } from '../src/lib/money.js';
import { normalizeMoneyInputText, parseMoneyInputAmount, parsePercentageInput, parseReviewedMoneyInput, sumValidMoneyInputAmounts } from '../src/lib/moneyInput.js';

describe('MoneyInput',()=>{
  it('normalizes comma decimal separators without changing the entered numeric intent',()=>{
    expect(normalizeMoneyInputText('12,34')).toBe('12.34');
    expect(normalizeMoneyInputText('12.34')).toBe('12.34');
    expect(normalizeMoneyInputText('')).toBe('');
  });

  it('does not apply finance-domain validation inside the shared presentation primitive',()=>{
    expect(normalizeMoneyInputText('-5,50')).toBe('-5.50');
    expect(normalizeMoneyInputText('0,00')).toBe('0.00');
  });
});

describe('strict Euro amount parsing (#649 I19.01)',()=>{
  it.each([
    ['0',0],['0,00',0],['0.01',0.01],['12,34',12.34],
    ['00012.30',12.3],[' 42.10 ',42.1],['999999.99',999999.99],
  ])('preserves explicit cent-exact amount %s',(input,expected)=>{
    expect(parseMoneyInputAmount(input)).toBe(expected);
  });
  it.each(['',' ','1e3','1E+3','0x10','0b10','+12','1,234','1.234','1.000,20',
    '1,000.20','Infinity','NaN','.50','2.','--2','2+3','1/2'])(
    'rejects ambiguous or nondecimal Euro notation %s',input=>{
      expect(parseMoneyInputAmount(input)).toBeNull();
    });
  it.each(['90071992547409.90','90071992547409.91','70368744177664.01','35184372088832.02','-70368744177664.01'])(
    'rejects decimal intent that cannot round-trip through canonical cents and serialization: %s',input=>{
      expect(parseMoneyInputAmount(input,true)).toBeNull();
    });
  it.each(['90071992547409.89','70368744177664.02','35184372088832.01','-70368744177664.02'])(
    'preserves representable large cent-exact values without imposing an arbitrary lower cap: %s',input=>{
      const amount=parseMoneyInputAmount(input,true);
      expect(amount).toBe(Number(input));
      expect(moneyToCents(amount!)).toBe(Number(input.replace('.','')));
      expect(parseMoneyInputAmount(String(amount),true)).toBe(amount);
    });
  it('permits signed reconciliation only when explicitly enabled',()=>{
    expect(parseMoneyInputAmount('-12,34',true)).toBe(-12.34);
    expect(parseMoneyInputAmount('-0',true)).toBe(-0);
    expect(parseMoneyInputAmount('-12,34')).toBeNull();
    expect(parseMoneyInputAmount('-1e3',true)).toBeNull();
    expect(parseMoneyInputAmount('-0.001',true)).toBeNull();
  });
});

describe('truthful multi-source input subtotal (#649 I19.01)',()=>{
  it('sums exact cents without floating-point drift',()=>{
    expect(sumValidMoneyInputAmounts(['0,10','0.20'])).toBe(0.3);
    expect(sumValidMoneyInputAmounts(['10.05','20.95'])).toBe(31);
    expect(sumValidMoneyInputAmounts(['00001','2'])).toBe(3);
  });
  it('rejects a safe integer subtotal that cannot be represented in the existing decimal Number model',()=>{
    expect(sumValidMoneyInputAmounts(['70368744177664','0.01'])).toBeNull();
    expect(sumValidMoneyInputAmounts(['90071992547409.89','0.01'])).toBeNull();
    expect(sumValidMoneyInputAmounts(['70368744177664','0.02'])).toBe(70368744177664.02);
  });
  it.each([
    ['exponent',['1e3','2']],['hex',['0x10','2']],
    ['overprecision',['1.234','2']],['empty source',['1','']],
    ['zero source',['1','0']],['negative source',['1','-2']],
    ['thousands separators',['1.000,25','2']],
    ['overflow',['90071992547409.91','90071992547409.91']],
  ])('does not display a bogus financial total for %s',(_label,sources)=>{
    expect(sumValidMoneyInputAmounts(sources)).toBeNull();
  });
});

it('preserves untouched imported precision but refuses malformed or newly sub-cent amounts',()=>{
  expect(parseReviewedMoneyInput('12.345',12.345)).toBe(12.345);
  for(const value of ['','1e2','0x20','12.345','1.000,25'])expect(parseReviewedMoneyInput(value,12)).toBeNull();
  expect(parseReviewedMoneyInput('12,34',12)).toBe(12.34);
  expect(parseReviewedMoneyInput('-12.345',-12.345,true)).toBe(-12.345);
  expect(parseReviewedMoneyInput('-12.345',-12.345)).toBeNull();
  // Untouched imported numbers keep their existing numeric identity; a new
  // lexical draft must not be silently accepted with changed cents.
  expect(parseReviewedMoneyInput('90071992547409.9',90071992547409.9)).toBe(90071992547409.9);
  expect(parseReviewedMoneyInput('90071992547409.90',90071992547409.9)).toBeNull();
});

it('rejects blank and nondecimal percentages without imposing a cent precision limit',()=>{
  expect(parsePercentageInput('0')).toBe(0);
  expect(parsePercentageInput('12,345')).toBe(12.345);
  expect(parsePercentageInput('100')).toBe(100);
  for(const input of ['',' ','1e2','0x10','-1','100.01','1,2.3'])expect(parsePercentageInput(input)).toBeNull();
});
