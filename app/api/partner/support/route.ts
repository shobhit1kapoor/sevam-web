import type { NextRequest } from "next/server";
import { z } from "zod";
import { TicketCategory, TicketPriority } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { requirePartnerUserFromRequest } from "@/lib/server/auth/partner-api-auth";
import { badRequest, getRequestId, internalError, ok } from "@/lib/server/api/http";

const SupportBodySchema = z.object({
  category: z.enum(["PAYMENT", "CUSTOMER", "JOB", "SAFETY", "VERIFICATION", "OTHER"]),
  subject: z.string().trim().min(3).max(120),
  description: z.string().trim().min(3).max(1000),
  jobId: z.string().trim().min(1).optional(),
});

function mapCategory(category: z.infer<typeof SupportBodySchema>["category"]) {
  if (category === "PAYMENT") return TicketCategory.PAYMENT;
  if (category === "JOB" || category === "CUSTOMER" || category === "SAFETY") return TicketCategory.BOOKING;
  if (category === "VERIFICATION" || category === "OTHER") return TicketCategory.ACCOUNT;
  return TicketCategory.OTHER;
}

export async function POST(req: NextRequest) {
  const requestId = getRequestId(req);
  try {
    const auth = await requirePartnerUserFromRequest(req, requestId);
    if (!auth.ok) return auth.response;

    const payload = await req.json().catch(() => ({}));
    const parsed = SupportBodySchema.safeParse(payload);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const body = parsed.data;
    const ticket = await prisma.supportTicket.create({
      data: {
        customerId: auth.user.id,
        jobId: body.jobId,
        category: mapCategory(body.category),
        priority: body.category === "SAFETY" ? TicketPriority.HIGH : TicketPriority.MEDIUM,
        subject: `[Partner] ${body.subject}`,
        description: body.description,
        messages: {
          create: {
            senderType: "CUSTOMER",
            senderUserId: auth.user.id,
            message: body.description,
          },
        },
      },
      select: {
        id: true,
        status: true,
        category: true,
        priority: true,
        createdAt: true,
      },
    });

    return ok({
      ticket: {
        id: ticket.id,
        status: ticket.status,
        category: ticket.category,
        priority: ticket.priority,
        createdAt: ticket.createdAt.toISOString(),
      },
    }, requestId, 201);
  } catch {
    return internalError("Failed to create support ticket", requestId);
  }
}
