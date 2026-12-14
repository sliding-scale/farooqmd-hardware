import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { nextCode } from "./shared.mjs";

export function walkInParty() {
  const existing = all("parties").find((party) => party.isWalkIn);
  if (existing) return existing;
  const id = insert("parties", {
    code: nextCode(all("parties"), "code", /^P-(\d+)$/, "P-"),
    name: "Walk-in customer",
    type: "customer",
    openingBalance: 0,
    isWalkIn: true,
    isActive: true,
  });
  return get("parties", id);
}

export const queries = {
  "parties:list"() {
    return all("parties");
  },
};

export const mutations = {
  "parties:create"(args) {
    const partyName = args.name?.trim();
    if (!partyName) throw new Error("Enter a name.");
    const id = insert("parties", {
      code: nextCode(all("parties"), "code", /^P-(\d+)$/, "P-"),
      name: partyName,
      type: args.type,
      phone: args.phone?.trim() || undefined,
      address: args.address?.trim() || undefined,
      openingBalance: 0,
      isWalkIn: false,
      isActive: args.isActive,
    });
    enqueue("parties:create", args, id);
    return id;
  },
  "parties:update"(args) {
    const party = get("parties", args.id);
    if (!party) throw new Error("That party is no longer on the list.");
    const partyName = args.name?.trim();
    if (!partyName) throw new Error("Enter a name.");
    patch("parties", args.id, {
      name: partyName,
      type: args.type,
      phone: args.phone?.trim() || undefined,
      address: args.address?.trim() || undefined,
      isActive: args.isActive,
    });
    enqueue("parties:update", args, args.id);
    return null;
  },
  "parties:remove"(args) {
    const party = get("parties", args.id);
    if (!party) return null;
    if (party.isWalkIn) throw new Error("The walk-in customer stays on the list.");
    remove("parties", args.id);
    enqueue("parties:remove", args, null);
    return null;
  },
};
