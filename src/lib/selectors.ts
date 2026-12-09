import { accountBalances, availableMoney, netWorth } from './domain.js';
import { financialPosition } from './financialPosition.js';
import { categoryTotals, dailyExpenseSeries, frequentDescriptions } from './financeProjections.js';
import { operationalMonthlyFlow } from './savings.js';
import type { FinanceData } from '../types.js';

type CacheBucket = {
  balances: Map<string, ReturnType<typeof accountBalances>>;
  available: Map<string, number>;
  netWorth: Map<string, number>;
  position: Map<string,ReturnType<typeof financialPosition>>;
  monthlyFlow: Map<string, ReturnType<typeof operationalMonthlyFlow>>;
  categories: Map<string, ReturnType<typeof categoryTotals>>;
  dailyExpense: Map<string, ReturnType<typeof dailyExpenseSeries>>;
  frequent: Map<string, ReturnType<typeof frequentDescriptions>>;
};

const cache = new WeakMap<FinanceData, CacheBucket>();

function bucket(data: FinanceData) {
  let value = cache.get(data);
  if (!value) {
    value = {
      balances: new Map(),
      available: new Map(),
      netWorth: new Map(),
      position: new Map(),
      monthlyFlow: new Map(),
      categories: new Map(),
      dailyExpense: new Map(),
      frequent: new Map(),
    };
    cache.set(data, value);
  }
  return value;
}

function memo<K, V>(map: Map<K, V>, key: K, calculate: () => V) {
  if (map.has(key)) return map.get(key)!;
  const value = calculate();
  map.set(key, value);
  return value;
}

export function selectAccountBalances(data: FinanceData, asOf: string) {
  return memo(bucket(data).balances, asOf, () => accountBalances(data, asOf));
}

export function selectAvailableMoney(data: FinanceData, asOf: string) {
  return memo(bucket(data).available, asOf, () => availableMoney(data, asOf));
}

/** Historical ledger-only subtotal retained for compatibility. */
export function selectNetWorth(data: FinanceData, asOf: string) {
  return memo(bucket(data).netWorth, asOf, () => netWorth(data, asOf));
}

export function selectFinancialPosition(data:FinanceData,asOf:string){
  return memo(bucket(data).position,asOf,()=>financialPosition(data,asOf,selectAccountBalances(data,asOf)));
}

export function selectMonthlyFlow(data: FinanceData, month: string, asOf?: string) {
  return memo(bucket(data).monthlyFlow, `${month}:${asOf??'full'}`, () => operationalMonthlyFlow(data, month, asOf));
}

export function selectCategoryTotals(data: FinanceData, month: string, asOf?: string) {
  return memo(bucket(data).categories, `${month}:${asOf??'full'}`, () => categoryTotals(data, month, asOf));
}

export function selectDailyExpenseSeries(data: FinanceData, month: string) {
  return memo(bucket(data).dailyExpense, month, () => dailyExpenseSeries(data, month));
}

