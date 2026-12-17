import { partnerCatalog } from "./partner_catalog";
import type { JobType } from "@/lib/generated/prisma/client";

export const partnerJobTypes = {
  Plumber: "PLUMBING", Electrician: "ELECTRICAL", "House Help": "CLEANING",
  Carpentry: "CARPENTRY", "Appliance Repair": "APPLIANCE_REPAIR", Miscellaneous: "OTHER",
  "House Cooking": "COOKING", Labour: "LABOUR", "Haircut/Grooming": "GROOMING", "Pest Control": "PEST_CONTROL",
} as const satisfies Record<string, JobType>;

export function partnerBookingMetadata(type: JobType, serviceName: string, city: string, area: string) {
  const category = Object.keys(partnerJobTypes).find(key => partnerJobTypes[key as keyof typeof partnerJobTypes] === type);
  if (!category || !partnerCatalog[category].includes(serviceName) ||
    !city.trim() || !area.trim() || city.trim().length > 120 || area.trim().length > 200) return null;
  return { serviceName, city: city.trim(), area: area.trim() };
}
