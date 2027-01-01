import { describe, expect, it } from 'vitest';
import { categoryPath, categoryTree, genericCategoryTree, parseCategoryTree, subcategoriesFor } from '../src/lib/categories.js';
import type { FinanceSettings } from '../src/types.js';

const settings:FinanceSettings={excludedFromAvailable:[],accountNames:{},expenseCategories:['Όχημα','Συνδρομές','Φαγητό'],incomeCategories:['Μισθός'],customPresets:[],pinnedPresets:[],defaultExpenseAccount:'cash',defaultIncomeAccount:'cash',defaultLoanAccount:'cash'};

describe('category taxonomy',()=>{
  it('seeds a restrained vehicle taxonomy without exploding flat categories',()=>{
    const vehicle=categoryTree(settings,'expense').find(item=>item.name==='Όχημα');
    expect(vehicle?.subcategories).toEqual(['Καύσιμα','Συντήρηση & Service','Ασφάλεια','Parking & Διόδια']);
  });

  it('treats arbitrary legacy category labels as data and always returns real child arrays',()=>{
    const legacy={...settings,expenseCategories:['constructor','__proto__','Όχημα','Καφές'],incomeCategories:['constructor','__proto__']};
    expect(categoryTree(legacy,'expense')).toEqual([
      {name:'constructor',subcategories:[]},{name:'__proto__',subcategories:[]},
      {name:'Όχημα',subcategories:['Καύσιμα','Συντήρηση & Service','Ασφάλεια','Parking & Διόδια']},
      {name:'Καφές',subcategories:[]},
    ]);
    expect(categoryTree(legacy,'income')).toEqual([{name:'constructor',subcategories:[]},{name:'__proto__',subcategories:[]}]);
    expect(subcategoriesFor(legacy,'expense','constructor')).toEqual([]);
  });

  it('keeps every legacy vehicle child array independent across trees and reads',()=>{
    const legacy={...settings,expenseCategories:['Όχημα','Αυτοκίνητο','Μηχανή']};
    const expected=['Καύσιμα','Συντήρηση & Service','Ασφάλεια','Parking & Διόδια'];
    const first=categoryTree(legacy,'expense');
    first[0].subcategories.push('Δοκιμή');
    expect(first[1].subcategories).toEqual(expected);
    expect(first[2].subcategories).toEqual(expected);
    expect(categoryTree(legacy,'expense').map(item=>item.subcategories)).toEqual([expected,expected,expected]);
    subcategoriesFor(legacy,'expense','Μηχανή').pop();
    expect(subcategoriesFor(legacy,'expense','Μηχανή')).toEqual(expected);
    expect(settings.expenseCategories).toEqual(['Όχημα','Συνδρομές','Φαγητό']);
  });

  it('keeps domain-specific subscription categories out of generic expense entry',()=>{
    expect(genericCategoryTree(settings,'expense').map(item=>item.name)).toEqual(['Όχημα','Φαγητό']);
  });

  it('parses editable parent and child categories',()=>{
    expect(parseCategoryTree('Όχημα > Βενζίνη, Service\nΦαγητό')).toEqual([{name:'Όχημα',subcategories:['Βενζίνη','Service']},{name:'Φαγητό',subcategories:[]}]);
    expect(categoryPath('Όχημα','Βενζίνη')).toBe('Όχημα › Βενζίνη');
  });
});
