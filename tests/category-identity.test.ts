import { describe, expect, it } from 'vitest';
import {
  ensureCategoryIdentities,
  moveSubcategoryIdentity,
  renameCategoryIdentity,
  renameSubcategoryIdentity,
  resolveCategoryIdentity,
  resolveSubcategoryIdentity,
  retireCategoryIdentity, retireSubcategoryIdentity, restoreCategoryIdentity, restoreSubcategoryIdentity, retiredSubcategoryIdentities,
} from '../src/lib/categoryIdentity.js';
import { categoryIconPreferenceKey, subcategoryIconPreferenceKey } from '../src/lib/categoryIconPreferences.js';
import { migrateProductData } from '../src/lib/productMigration.js';
import type { FinanceData, FinanceSettings } from '../src/types.js';

const settings=():FinanceSettings=>({
  excludedFromAvailable:[],
  accountNames:{},
  expenseCategories:['Φαγητό','Μετακινήσεις'],
  incomeCategories:['Μισθός'],
  expenseCategoryTree:[
    {name:'Φαγητό',subcategories:['Supermarket','Εστιατόριο']},
    {name:'Μετακινήσεις',subcategories:['Καύσιμα']},
  ],
  incomeCategoryTree:[{name:'Μισθός',subcategories:[]}],
  categoryIcons:{[categoryIconPreferenceKey('expense','Φαγητό')]:'utensils'},
  subcategoryIcons:{[subcategoryIconPreferenceKey('expense','Φαγητό','Supermarket')]:'shopping-cart'},
  customPresets:[],
  pinnedPresets:[],
  defaultExpenseAccount:'cash',
  defaultIncomeAccount:'cash',
  defaultLoanAccount:'cash',
});

function financeData():FinanceData{
  return {
    app:'RheomIQ',schemaVersion:3,updatedAt:'2026-08-23T00:00:00.000Z',
    seed:{
      accounts:[],months:[],
      transactions:[{id:'legacy-1',date:'2026-01-01',type:'expense',accountId:'cash',amount:12,note:'παλιά εγγραφή',category:'Φαγητό',subcategory:'Supermarket'}],
      snapshots:[],recurring:[],subscriptions:[],loans:[],lending:[],stats:{},
    },
    state:{
      customTransactions:[],overrides:{},deleted:[],recurringCustom:[],recurringOverrides:{},loanExtra:{},loanOverrides:{},customLoans:[],lendingCustom:[],settings:settings(),events:[],
    },
  };
}

describe('stable category identities',()=>{
  it('restores approved category and child in their canonical relative order while preserving chosen icons and identities',()=>{
    const initial=ensureCategoryIdentities({...settings(),expenseCategories:['JobFood','Καφές','Όχημα','Άλλο'],expenseCategoryTree:[{name:'JobFood',subcategories:[]},{name:'Καφές',subcategories:[]},{name:'Όχημα',subcategories:['Βενζίνη','Service','ΚΤΕΟ']},{name:'Άλλο',subcategories:[]}],categoryIcons:{[categoryIconPreferenceKey('expense','Καφές')]:'coffee'},subcategoryIcons:{[subcategoryIconPreferenceKey('expense','Όχημα','Service')]:'wrench'}});
    const coffee=resolveCategoryIdentity(initial,'expense','Καφές')!;
    const service=resolveSubcategoryIdentity(initial,'expense','Όχημα','Service')!;
    let retired=retireCategoryIdentity(initial,'expense',coffee.id);
    retired=retireSubcategoryIdentity(retired,'expense',service.id);
    expect(retired.expenseCategories).not.toContain('Καφές');
    expect(retired.categoryIcons).toEqual(initial.categoryIcons);
    expect(retired.subcategoryIcons).toEqual(initial.subcategoryIcons);
    let restored=restoreCategoryIdentity(JSON.parse(JSON.stringify(retired)),'expense',coffee.id);
    restored=restoreSubcategoryIdentity(restored,'expense',service.id);
    expect(restored.expenseCategoryTree).toEqual(initial.expenseCategoryTree);
    expect(resolveCategoryIdentity(restored,'expense','Καφές')?.id).toBe(coffee.id);
    expect(resolveSubcategoryIdentity(restored,'expense','Όχημα','Service')?.id).toBe(service.id);
  });

  it('keeps retired children discoverable when distinct category paths contain separators',()=>{
    const initial=ensureCategoryIdentities({...settings(),expenseCategories:['A::B','A'],expenseCategoryTree:[
      {name:'A::B',subcategories:['C']},{name:'A',subcategories:['B::C']},
    ]});
    const child=resolveSubcategoryIdentity(initial,'expense','A::B','C')!;
    const sibling=resolveSubcategoryIdentity(initial,'expense','A','B::C')!;
    expect(child.id).not.toBe(sibling.id);
    const retired=retireSubcategoryIdentity(initial,'expense',child.id);
    const reloaded=JSON.parse(JSON.stringify(retired)) as FinanceSettings;
    expect(retiredSubcategoryIdentities(reloaded,'expense').map(item=>item.record.id)).toEqual([child.id]);
    const restored=restoreSubcategoryIdentity(reloaded,'expense',child.id);
    expect(restored.expenseCategoryTree).toEqual(initial.expenseCategoryTree);
    expect(resolveSubcategoryIdentity(restored,'expense','A::B','C')?.id).toBe(child.id);
    expect(resolveSubcategoryIdentity(restored,'expense','A','B::C')?.id).toBe(sibling.id);
    expect(retiredSubcategoryIdentities(restored,'expense')).toEqual([]);
  });

  it('preserves all saved icon preferences when an identity is renamed to its existing label',()=>{
    const initial=ensureCategoryIdentities({...settings(),
      categoryIconPackSelections:{'expense:Φαγητό':{lucide:'dining',tabler:'shopping'}},
      subcategoryIconPackSelections:{'expense:Φαγητό:Supermarket':{lucide:'shopping',tabler:'shopping'}},
      categoryIconColors:{'expense:Φαγητό':'#123456'},
      subcategoryIconColors:{'expense:Φαγητό:Supermarket':'#654321'},
    });
    const category=resolveCategoryIdentity(initial,'expense','Φαγητό')!;
    const child=resolveSubcategoryIdentity(initial,'expense','Φαγητό','Supermarket')!;
    const renamed=renameCategoryIdentity(initial,'expense',category.id,'  Φαγητό  ');
    const result=renameSubcategoryIdentity(renamed,'expense',child.id,' Supermarket ');
    expect(result).toEqual(initial);
    expect(resolveCategoryIdentity(result,'expense','Φαγητό')?.id).toBe(category.id);
    expect(resolveSubcategoryIdentity(result,'expense','Φαγητό','Supermarket')?.id).toBe(child.id);
  });

  it('assigns deterministic category and subcategory ids and remains idempotent',()=>{
    const first=ensureCategoryIdentities(settings());
    const food=resolveCategoryIdentity(first,'expense','Φαγητό');
    const market=resolveSubcategoryIdentity(first,'expense','Φαγητό','Supermarket');
    expect(food?.id).toMatch(/^cat-expense-/);
    expect(market?.id).toMatch(/^sub-expense-/);
    expect(market?.parentId).toBe(food?.id);

    const second=ensureCategoryIdentities(JSON.parse(JSON.stringify(first)) as FinanceSettings);
    expect(resolveCategoryIdentity(second,'expense','Φαγητό')?.id).toBe(food?.id);
    expect(resolveSubcategoryIdentity(second,'expense','Φαγητό','Supermarket')?.id).toBe(market?.id);
  });

  it('renames a category as a label change while preserving identity and reserving its historical alias',()=>{
    const initial=ensureCategoryIdentities(settings());
    const food=resolveCategoryIdentity(initial,'expense','Φαγητό');
    const transport=resolveCategoryIdentity(initial,'expense','Μετακινήσεις');
    if(!food||!transport)throw new Error('missing category identity');
    const renamed=renameCategoryIdentity(initial,'expense',food.id,'Τρόφιμα & φαγητό');

    expect(resolveCategoryIdentity(renamed,'expense','Τρόφιμα & φαγητό')?.id).toBe(food.id);
    expect(resolveCategoryIdentity(renamed,'expense','Φαγητό')?.id).toBe(food.id);
    expect(renamed.expenseCategoryTree?.[0].name).toBe('Τρόφιμα & φαγητό');
    expect(renamed.categoryIcons?.[categoryIconPreferenceKey('expense','Τρόφιμα & φαγητό')]).toBe('utensils');
    expect(renamed.categoryIcons?.[categoryIconPreferenceKey('expense','Φαγητό')]).toBeUndefined();
    expect(()=>renameCategoryIdentity(renamed,'expense',transport.id,'Φαγητό')).toThrow(/παλιό όνομα/);
  });

  it('renames and moves a subcategory without changing its identity or breaking historical paths',()=>{
    const initial=ensureCategoryIdentities(settings());
    const market=resolveSubcategoryIdentity(initial,'expense','Φαγητό','Supermarket');
    const restaurant=resolveSubcategoryIdentity(initial,'expense','Φαγητό','Εστιατόριο');
    const food=resolveCategoryIdentity(initial,'expense','Φαγητό');
    const transport=resolveCategoryIdentity(initial,'expense','Μετακινήσεις');
    if(!market||!restaurant||!food||!transport)throw new Error('missing taxonomy identity');

    const renamed=renameSubcategoryIdentity(initial,'expense',market.id,'Σούπερ μάρκετ');
    expect(resolveSubcategoryIdentity(renamed,'expense','Φαγητό','Supermarket')?.id).toBe(market.id);
    expect(resolveSubcategoryIdentity(renamed,'expense','Φαγητό','Σούπερ μάρκετ')?.id).toBe(market.id);
    expect(renamed.subcategoryIcons?.[subcategoryIconPreferenceKey('expense','Φαγητό','Σούπερ μάρκετ')]).toBe('shopping-cart');

    const moved=moveSubcategoryIdentity(renamed,'expense',market.id,transport.id);
    expect(resolveSubcategoryIdentity(moved,'expense','Μετακινήσεις','Σούπερ μάρκετ')?.id).toBe(market.id);
    expect(resolveSubcategoryIdentity(moved,'expense','Φαγητό','Supermarket')?.id).toBe(market.id);
    expect(moved.categoryIdentities?.[market.id].parentId).toBe(transport.id);
    expect(moved.categoryIdentities?.[market.id].parentAliases).toContain(food.id);
    expect(moved.subcategoryIcons?.[subcategoryIconPreferenceKey('expense','Μετακινήσεις','Σούπερ μάρκετ')]).toBe('shopping-cart');
    expect(()=>renameSubcategoryIdentity(moved,'expense',restaurant.id,'Supermarket')).toThrow(/παλιό όνομα/);
  });

  it('adds identity metadata during product migration without rewriting historical category strings',()=>{
    const input=financeData();
    const first=migrateProductData(input);
    const food=resolveCategoryIdentity(first.state.settings,'expense','Φαγητό');
    const market=resolveSubcategoryIdentity(first.state.settings,'expense','Φαγητό','Supermarket');
    expect(food).not.toBeNull();
    expect(market).not.toBeNull();
    expect(first.seed.transactions[0].category).toBe('Φαγητό');
    expect(first.seed.transactions[0].subcategory).toBe('Supermarket');

    const second=migrateProductData(JSON.parse(JSON.stringify(first)) as FinanceData);
    expect(resolveCategoryIdentity(second.state.settings,'expense','Φαγητό')?.id).toBe(food?.id);
    expect(resolveSubcategoryIdentity(second.state.settings,'expense','Φαγητό','Supermarket')?.id).toBe(market?.id);
  });
});
