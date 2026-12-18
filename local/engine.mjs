import { readFile, saveFile } from "./db.mjs";
import * as adjustments from "./engine/adjustments.mjs";
import * as catalog from "./engine/catalog.mjs";
import * as dashboard from "./engine/dashboard.mjs";
import * as expenses from "./engine/expenses.mjs";
import * as finance from "./engine/finance.mjs";
import * as invoices from "./engine/invoices.mjs";
import * as parties from "./engine/parties.mjs";
import * as partyLedger from "./engine/partyLedger.mjs";
import * as products from "./engine/products.mjs";
import * as purchaseReturns from "./engine/purchaseReturns.mjs";
import * as purchases from "./engine/purchases.mjs";
import * as salesReturns from "./engine/salesReturns.mjs";
import * as search from "./engine/search.mjs";
import * as users from "./engine/users.mjs";
import * as vendorPayments from "./engine/vendorPayments.mjs";

const features = [
  adjustments,
  catalog,
  dashboard,
  expenses,
  finance,
  invoices,
  parties,
  partyLedger,
  products,
  purchaseReturns,
  purchases,
  salesReturns,
  search,
  users,
  vendorPayments,
];

const queries = {};
const mutations = {};

for (const feature of features) {
  for (const [name, handler] of Object.entries(feature.queries ?? {})) {
    if (queries[name]) throw new Error(`Query ${name} is already registered.`);
    queries[name] = handler;
  }
  for (const [name, handler] of Object.entries(feature.mutations ?? {})) {
    if (mutations[name]) throw new Error(`Save ${name} is already registered.`);
    mutations[name] = handler;
  }
}

export function query(name, args = {}) {
  const handler = queries[name];
  if (!handler) throw new Error(`Unknown query ${name}`);
  return handler(args);
}

export function mutate(name, args) {
  const handler = mutations[name];
  if (!handler) throw new Error(`Unknown save ${name}`);
  return handler(args);
}

export function storedFile(id) {
  return readFile(id);
}

export function keepUpload(bytes, mime) {
  return saveFile(bytes, mime);
}
