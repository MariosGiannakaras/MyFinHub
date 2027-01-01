import type { CategoryDefinition, FinanceSettings } from '../types.js';

const vehicleSubcategories: readonly string[] = ['Καύσιμα','Συντήρηση & Service','Ασφάλεια','Parking & Διόδια'];
const seedSubcategories: ReadonlyMap<string,readonly string[]> = new Map([
  ['οχημα',vehicleSubcategories],
  ['αυτοκινητο',vehicleSubcategories],
  ['μηχανη',vehicleSubcategories],
]);
const DOMAIN_CATEGORY_PATTERNS=[/συνδρομ/i,/πάγι/i,/δόσ/i,/δάνει/i,/πιστωτικ/i];
const clean=(value:string)=>value.trim().replace(/\s+/g,' ');
export const categoryKey=(value:string)=>clean(value).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('el-GR');
const unique=(values:string[])=>{const seen=new Set<string>();const result:string[]=[];for(const value of values){const label=clean(value);if(!label)continue;const key=categoryKey(label);if(seen.has(key))continue;seen.add(key);result.push(label)}return result};

function normalizeCategoryTree(tree:CategoryDefinition[]):CategoryDefinition[]{
  const result:CategoryDefinition[]=[];
  for(const item of tree){
    const name=clean(item.name);
    if(!name)continue;
    const key=categoryKey(name);
    const subcategories=unique(item.subcategories??[]);
    const existing=result.find(candidate=>categoryKey(candidate.name)===key);
    if(existing)existing.subcategories=unique([...existing.subcategories,...subcategories]);
    else result.push({name,subcategories});
  }
  return result;
}

export function categoryTree(settings:FinanceSettings,kind:'expense'|'income'):CategoryDefinition[]{
  const configured=kind==='expense'?settings.expenseCategoryTree:settings.incomeCategoryTree;
  if(configured?.length)return normalizeCategoryTree(configured);
  const flat=kind==='expense'?settings.expenseCategories:settings.incomeCategories;
  return unique(flat).map(name=>({name,subcategories:[...(seedSubcategories.get(categoryKey(name))??[])]}));
}

export function genericCategoryTree(settings:FinanceSettings,kind:'expense'|'income'){
  const tree=categoryTree(settings,kind);
  if(kind==='income')return tree;
  const generic=tree.filter(item=>!DOMAIN_CATEGORY_PATTERNS.some(pattern=>pattern.test(item.name)));
  return generic.length?generic:tree;
}

/** Display order is a user preference, never an implicit transaction purpose. */
export function defaultCategory(settings:FinanceSettings,kind:'expense'|'income'){
  const tree=categoryTree(settings,kind);
  const fallback=kind==='expense'?'Άλλο':'Άλλο πραγματικό έσοδο';
  return tree.find(item=>categoryKey(item.name)===categoryKey(fallback))?.name??tree[0]?.name??fallback;
}

export function subcategoriesFor(settings:FinanceSettings,kind:'expense'|'income',category:string){
  const key=categoryKey(category);
  return categoryTree(settings,kind).find(item=>categoryKey(item.name)===key)?.subcategories??[];
}

export function categoryPath(category?:string,subcategory?:string){
  if(!category)return 'Άλλο';
  return subcategory?`${category} › ${subcategory}`:category;
}

export function parseCategoryTree(raw:string):CategoryDefinition[]{
  const rows=raw.split('\n').map(row=>row.trim()).filter(Boolean);
  const parsed:CategoryDefinition[]=[];
  for(const row of rows){
    const [category,...rest]=row.split('>');
    const name=clean(category??'');
    if(!name)continue;
    parsed.push({name,subcategories:unique(rest.join('>').split(',').map(value=>value.trim()))});
  }
  return normalizeCategoryTree(parsed);
}

