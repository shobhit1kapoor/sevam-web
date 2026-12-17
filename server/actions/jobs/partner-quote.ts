"use server";

import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { partnerBookingMetadata, partnerJobTypes } from "@/lib/server/jobs/partner-booking";
import type { JobType } from "@/lib/generated/prisma/client";

export async function getPartnerQuote(type: JobType, service: string): Promise<number | null> {
  const session = await getSession();
  if (!session || session.userType !== "CUSTOMER" || !Object.values(partnerJobTypes).includes(type as never) ||
    !partnerBookingMetadata(type, service, "validation", "validation")) return null;
  try {
    const rows = await prisma.$queryRaw<Array<{ amount: number | null }>>`
      select public.partner_service_quote(${type}, ${service}) as amount`;
    const amount = rows[0]?.amount;
    return Number.isSafeInteger(amount) && Number(amount) > 0 ? Number(amount) : null;
  } catch {
    return null;
  }
}
