export const partyTypes = ["customer", "vendor", "both"] as const;

export type PartyType = (typeof partyTypes)[number];

export const partyTypeLabel: Record<PartyType, string> = {
  customer: "Customer",
  vendor: "Vendor",
  both: "Both",
};
