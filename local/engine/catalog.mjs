import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { uniqueName } from "./shared.mjs";

const kinds = {
  categories: {
    duplicate: "A category with this name already exists.",
    missing: "That category is no longer on the list.",
    field: "categoryId",
  },
  brands: {
    duplicate: "A brand with this name already exists.",
    missing: "That brand is no longer on the list.",
    field: "brandId",
  },
};

function createNamed(table, mutationName, args) {
  const kind = kinds[table];
  const id = insert(table, {
    name: uniqueName(table, args.name, undefined, kind.duplicate),
    description: args.description?.trim() || undefined,
  });
  enqueue(mutationName, args, id);
  return id;
}

function updateNamed(table, mutationName, args) {
  const kind = kinds[table];
  if (!get(table, args.id)) throw new Error(kind.missing);
  patch(table, args.id, {
    name: uniqueName(table, args.name, args.id, kind.duplicate),
    description: args.description?.trim() || undefined,
  });
  enqueue(mutationName, args, args.id);
  return null;
}

function removeNamed(table, mutationName, args) {
  const kind = kinds[table];
  if (!get(table, args.id)) return null;
  for (const product of all("products").filter((product) => product[kind.field] === args.id)) {
    patch("products", product._id, { [kind.field]: undefined });
  }
  remove(table, args.id);
  enqueue(mutationName, args, null);
  return null;
}

export const queries = {
  "categories:list"() {
    return all("categories");
  },
  "brands:list"() {
    return all("brands");
  },
  "units:list"() {
    return all("units");
  },
};

export const mutations = {
  // An existing unit with the same name is reused instead of added twice.
  "units:create"(args) {
    const name = String(args.name ?? "").trim();
    if (!name) throw new Error("Enter a name.");
    const existing = all("units").find((unit) => unit.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing._id;
    const id = insert("units", { name });
    enqueue("units:create", { name }, id);
    return id;
  },
  "categories:create"(args) {
    return createNamed("categories", "categories:create", args);
  },
  "brands:create"(args) {
    return createNamed("brands", "brands:create", args);
  },
  "categories:update"(args) {
    return updateNamed("categories", "categories:update", args);
  },
  "brands:update"(args) {
    return updateNamed("brands", "brands:update", args);
  },
  "categories:remove"(args) {
    return removeNamed("categories", "categories:remove", args);
  },
  "brands:remove"(args) {
    return removeNamed("brands", "brands:remove", args);
  },
};
