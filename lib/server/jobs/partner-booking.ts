import { partnerCatalog } from "./partner_catalog";
import type { JobType } from "@/lib/generated/prisma/client";

export const partnerJobTypes = {
  Plumber: "PLUMBING", Electrician: "ELECTRICAL", "House Help": "CLEANING",
  Carpentry: "CARPENTRY", "Appliance Repair": "APPLIANCE_REPAIR", Miscellaneous: "OTHER",
  "House Cooking": "COOKING", Labour: "LABOUR", "Haircut/Grooming": "GROOMING", "Pest Control": "PEST_CONTROL",
} as const satisfies Record<string, JobType>;

// The customer catalog uses trade names and title case; persist only the
// canonical partner service spelling used by the matching guard.
export function matchPartnerService(categoryName: string, serviceName: string) {
  const key = serviceName.trim().toLowerCase();
  // The legacy catalog combines several trades under Repairing. Only map
  // unambiguous services; never infer a specific skill from a broad bundle.
  const repairs: Record<string, [keyof typeof partnerJobTypes, string]> = {
    "furniture repair": ["Carpentry", "Furniture repair"],
    "door / window repair": ["Carpentry", "Door repair"],
    "washing machine repair": ["Appliance Repair", "Washing machine repair"],
    "fridge repair": ["Appliance Repair", "Refrigerator repair"],
    "ac repair": ["Appliance Repair", "AC service"],
    "ro / water purifier": ["Appliance Repair", "RO repair"],
  };
  if (categoryName === "Repairing") {
    const match = repairs[key];
    return match ? { type: partnerJobTypes[match[0]], service: match[1] } : null;
  }
  const aliases: Record<string, keyof typeof partnerJobTypes> = {
    Plumbing: "Plumber", Electrical: "Electrician", Electrician: "Electrician", Cleaning: "House Help",
    "Chef / Cooking": "House Cooking", Grooming: "Haircut/Grooming",
  };
  const category = aliases[categoryName] ?? categoryName;
  if (!Object.hasOwn(partnerJobTypes, category)) return null;
  const aliasesByCategory: Record<string, Record<string, string>> = {
    Electrician: { "wiring / rewiring": "Wiring", "geyser / heater repair": "Geyser repair" },
    "House Cooking": { "home cook": "Daily cooking" },
  };
  const canonical = aliasesByCategory[category]?.[key];
  const service = partnerCatalog[category]?.find(value => value.toLowerCase() === (canonical ?? key).toLowerCase());
  return { type: partnerJobTypes[category as keyof typeof partnerJobTypes], service: service ?? "" };
}

export function partnerBookingMetadata(type: JobType, serviceName: string, city: string, area: string) {
  const category = Object.keys(partnerJobTypes).find(key => partnerJobTypes[key as keyof typeof partnerJobTypes] === type);
  if (!category || !partnerCatalog[category].includes(serviceName) ||
    !city.trim() || !area.trim() || city.trim().length > 120 || area.trim().length > 200) return null;
  return { serviceName, city: city.trim(), area: area.trim() };
}

export function confirmedPartnerPrice(quoted: number, current: number | null): boolean {
  return current !== null && Number.isSafeInteger(current) && current > 0 && quoted === current;
}
