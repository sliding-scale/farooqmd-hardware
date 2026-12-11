export const partyTypes = ["customer", "vendor", "both"] as const;

export type PartyType = (typeof partyTypes)[number];

export const partyTypeLabel: Record<PartyType, string> = {
  customer: "Customer",
  vendor: "Vendor",
  both: "Both",
};

export const partyTypeClass: Record<PartyType, string> = {
  customer: "bg-green-100 text-green-700",
  vendor: "bg-purple-100 text-purple-700",
  both: "bg-blue-100 text-blue-700",
};
