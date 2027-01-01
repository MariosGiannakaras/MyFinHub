import { describe, expect, it } from 'vitest';
import { migrateProductData } from '../src/lib/productMigration.js';
import { qaFinanceData } from '../src/qaFixture.js';
import { categoryTree } from '../src/lib/categories.js';
import { resolveCategoryIdentity } from '../src/lib/categoryIdentity.js';

const expenseTree=[
  {name:'Καθημερινά',subcategories:['Καφές','Ψώνια']},
  {name:'Μετακίνηση',subcategories:['Καύσιμα']},
];
const incomeTree=[
  {name:'Εργασία',subcategories:['Μισθός','Bonus']},
];

describe('product migration category trees',()=>{
  it('preserves expense and income category trees across read-time migration',()=>{
    const data=qaFinanceData();
    data.state.settings.expenseCategoryTree=expenseTree;
    data.state.settings.incomeCategoryTree=incomeTree;

    const migrated=migrateProductData(data);

    expect(migrated.state.settings.expenseCategoryTree).toEqual(expenseTree);
    expect(migrated.state.settings.incomeCategoryTree).toEqual(incomeTree);
  });

  it('preserves savings goals and normalizes legacy credit cards to their previous effective next-cycle rule',()=>{
    const data=qaFinanceData();
    data.state.savingsGoals=[{id:'goal-1',name:'Emergency',targetAmount:5000,targetDate:null,createdAt:data.updatedAt,updatedAt:data.updatedAt}];
    data.state.cards=(data.state.cards??[]).map(card=>card.kind==='credit'?{...card,statementBoundaryRule:undefined}:card);
    const migrated=migrateProductData(data);
    expect(migrated.state.savingsGoals).toEqual(data.state.savingsGoals);
    expect((migrated.state.cards??[]).find(card=>card.kind==='credit')?.statementBoundaryRule).toBe('next-cycle');
  });

  it('migrates valid arbitrary flat category labels without inherited children or historical rewrites',()=>{
    const data=qaFinanceData();
    delete data.state.settings.expenseCategoryTree;
    delete data.state.settings.incomeCategoryTree;
    delete data.state.settings.categoryIdentities;
    data.state.settings.expenseCategories=['constructor','__proto__','Όχημα'];
    data.state.settings.incomeCategories=['constructor','__proto__'];
    const before=JSON.stringify(data);
    const migrated=migrateProductData(data);
    expect(migrated.state.settings.expenseCategories).toEqual(data.state.settings.expenseCategories);
    expect(migrated.state.settings.incomeCategories).toEqual(data.state.settings.incomeCategories);
    for(const kind of ['expense','income'] as const){
      for(const label of ['constructor','__proto__']){
        expect(categoryTree(migrated.state.settings,kind).find(item=>item.name===label)?.subcategories).toEqual([]);
        expect(resolveCategoryIdentity(migrated.state.settings,kind,label)?.label).toBe(label);
      }
    }
    const reread=migrateProductData(JSON.parse(JSON.stringify(migrated)));
    expect(resolveCategoryIdentity(reread.state.settings,'expense','constructor')?.id).toBe(resolveCategoryIdentity(migrated.state.settings,'expense','constructor')?.id);
    expect(migrated.seed.transactions).toEqual(data.seed.transactions);
    expect(migrated.state.events).toEqual(data.state.events);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('keeps older data without category trees backwards compatible',()=>{
    const data=qaFinanceData();
    delete data.state.settings.expenseCategoryTree;
    delete data.state.settings.incomeCategoryTree;

    const migrated=migrateProductData(data);

    expect(migrated.state.settings.expenseCategoryTree).toBeUndefined();
    expect(migrated.state.settings.incomeCategoryTree).toBeUndefined();
    expect(migrated.state.settings.expenseCategories).toEqual(data.state.settings.expenseCategories);
    expect(migrated.state.settings.incomeCategories).toEqual(data.state.settings.incomeCategories);
  });
});
