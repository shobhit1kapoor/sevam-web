"use server";

import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getSession } from "@/lib/auth/session";
import { checkRateLimit, customerJobLimiter } from "@/lib/utils/rate-limit";
import { sanitizeDescription, sanitizeAddress } from "@/lib/utils/sanitize";
import { captureError } from "@/lib/utils/monitoring";
import { JobTypeSchema, LatitudeSchema, LongitudeSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";
import { confirmedPartnerPrice, partnerBookingMetadata } from "@/lib/server/jobs/partner-booking";

// ─── Validation schema ────────────────────────────────────────────────────────

const JobSchema = z.object({
  type: JobTypeSchema,
  description: z.string().min(10, "Description must be at least 10 characters").max(500),
  address:     z.string().min(5, "Address is required"),
  lat:         LatitudeSchema,
  lng:         LongitudeSchema,
  serviceName: z.string().max(100),
  city: z.string().max(120),
  area: z.string().max(200),
  quotedPrice: z.number().int().positive(),
});

export type CreateJobInput = z.infer<typeof JobSchema>;

// ─── Action ───────────────────────────────────────────────────────────────────

export async function createJob(
  input: CreateJobInput
): Promise<ActionResult<{ jobId: string; estimatedPrice: number }>> {
  const session = await getSession();
  if (!session)
    return { ok: false, error: "Not authenticated.", code: "SERVER_ERROR" };
  if (session.userType !== "CUSTOMER")
    return { ok: false, error: "Only customers can create jobs.", code: "SERVER_ERROR" };

  // ── Zod validation — runs first, before any side effects ──────────
  const parsed = JobSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message, code: "SERVER_ERROR" };
  }

  const { type, lat, lng } = parsed.data;
  const metadata = partnerBookingMetadata(type, parsed.data.serviceName, parsed.data.city, parsed.data.area);
  if (!metadata) return { ok: false, error: "Select a valid service, city and area.", code: "SERVER_ERROR" };

  // ── P0-B1: Redis rate limit after validation (no DB side effects yet) ──
  const rl = await checkRateLimit(customerJobLimiter, session.userId);
  if (!rl.allowed) {
    return {
      ok: false,
      error: `You've reached the job request limit. Please try again in ${rl.retryAfter} seconds.`,
      code: "RATE_LIMITED",
    };
  }

  // ── P0-B2: Sanitize all free-text fields (XSS prevention) ─────────
  const description = sanitizeDescription(parsed.data.description);
  const address     = sanitizeAddress(parsed.data.address);

  // Re-parse the sanitized payload through JobSchema so all constraints
  // (min/max length and any future rules) are enforced after transformation.
  const sanitizedParse = JobSchema.safeParse({ ...parsed.data, description, address });
  if (!sanitizedParse.success) {
    return { ok: false, error: sanitizedParse.error.issues[0].message, code: "SERVER_ERROR" };
  }

  try {
    // Hold the rate row until the booking is committed so edits cannot race confirmation.
    const result = await prisma.$transaction(async tx => {
      const rates = await tx.$queryRaw<Array<{ amount_inr: number }>>`
        select amount_inr from public.partner_service_rates
        where job_type = ${type} and service_name = ${metadata.serviceName} for share`;
      const estimatedPrice = rates[0]?.amount_inr ?? null;
      if (estimatedPrice === null || !confirmedPartnerPrice(parsed.data.quotedPrice, estimatedPrice)) return null;
      const job = await tx.job.create({
      data: {
        customerId:     session.userId,
        type,
        ...metadata,
        description,
        address,
        lat,
        lng,
        estimatedPrice,
        status: "PENDING",
      },
      });
      return { jobId: job.id, estimatedPrice };
    });
    if (!result) return { ok: false, error: "The price changed or is unavailable. Refresh your quote before booking.", code: "SERVER_ERROR" };

    // The database outbox dispatches eligible partner notifications.

    return { ok: true, data: result };
  } catch (err) {
    captureError(err, { action: "createJob", userId: session.userId });
    return { ok: false, error: "Failed to create job. Please try again.", code: "SERVER_ERROR" };
  }
}
