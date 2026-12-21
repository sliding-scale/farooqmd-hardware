/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adjustments from "../adjustments.js";
import type * as bankKeys from "../bankKeys.js";
import type * as brands from "../brands.js";
import type * as categories from "../categories.js";
import type * as dashboard from "../dashboard.js";
import type * as expenseCategories from "../expenseCategories.js";
import type * as expenses from "../expenses.js";
import type * as finance from "../finance.js";
import type * as health from "../health.js";
import type * as invoices from "../invoices.js";
import type * as login from "../login.js";
import type * as parties from "../parties.js";
import type * as partyBalance from "../partyBalance.js";
import type * as partyLedger from "../partyLedger.js";
import type * as products from "../products.js";
import type * as purchaseReturns from "../purchaseReturns.js";
import type * as purchases from "../purchases.js";
import type * as salesReturns from "../salesReturns.js";
import type * as search from "../search.js";
import type * as sync from "../sync.js";
import type * as units from "../units.js";
import type * as users from "../users.js";
import type * as vendorPayments from "../vendorPayments.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  adjustments: typeof adjustments;
  bankKeys: typeof bankKeys;
  brands: typeof brands;
  categories: typeof categories;
  dashboard: typeof dashboard;
  expenseCategories: typeof expenseCategories;
  expenses: typeof expenses;
  finance: typeof finance;
  health: typeof health;
  invoices: typeof invoices;
  login: typeof login;
  parties: typeof parties;
  partyBalance: typeof partyBalance;
  partyLedger: typeof partyLedger;
  products: typeof products;
  purchaseReturns: typeof purchaseReturns;
  purchases: typeof purchases;
  salesReturns: typeof salesReturns;
  search: typeof search;
  sync: typeof sync;
  units: typeof units;
  users: typeof users;
  vendorPayments: typeof vendorPayments;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
