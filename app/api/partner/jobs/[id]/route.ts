import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requirePartnerUserFromRequest } from "@/lib/server/auth/partner-api-auth";
import { badRequest, forbidden, getRequestId, internalError, notFound, ok } from "@/lib/server/api/http";

const JobActionSchema = z.object({
  action: z.enum(["ACCEPT", "REJECT", "START", "COMPLETE", "CANCEL"]),
  otp: z.string().trim().min(4).max(8).optional(),
  note: z.string().trim().max(240).optional(),
});

type Params = {
  params: Promise<{ id: string }>;
};

function needsOtp(action: string) {
  return action === "START" || action === "COMPLETE";
}

export async function POST(req: NextRequest, { params }: Params) {
  const requestId = getRequestId(req);
  try {
    const auth = await requirePartnerUserFromRequest(req, requestId);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const payload = await req.json().catch(() => ({}));
    const parsed = JobActionSchema.safeParse(payload);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const { action, otp, note } = parsed.data;
    if (needsOtp(action) && !otp) {
      return badRequest("Customer OTP is required", requestId);
    }

    const profile = await prisma.workerProfile.findUnique({
      where: { userId: auth.user.id },
      select: { id: true, isApproved: true },
    });
    if (!profile) return notFound("Worker profile not found", requestId);

    const job = await prisma.job.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        workerId: true,
        estimatedPrice: true,
        finalPrice: true,
      },
    });
    if (!job) return notFound("Job not found", requestId);

    if (action === "REJECT") {
      return ok({ ok: true, jobId: id, action }, requestId);
    }

    if (!profile.isApproved && action === "ACCEPT") {
      return forbidden(requestId);
    }

    if (action === "ACCEPT") {
      if (job.status !== "PENDING" || job.workerId) {
        return badRequest("Job is no longer available", requestId);
      }

      const updated = await prisma.$transaction(async (tx) => {
        const accepted = await tx.job.update({
          where: { id },
          data: {
            workerId: profile.id,
            status: "ACCEPTED",
            acceptedAt: new Date(),
          },
          select: { id: true, status: true },
        });

        await tx.bookingAssignment.upsert({
          where: { jobId: id },
          create: {
            jobId: id,
            workerId: profile.id,
            assignedAt: new Date(),
            acceptedAt: new Date(),
          },
          update: {
            workerId: profile.id,
            acceptedAt: new Date(),
            cancelReason: null,
            cancelledAt: null,
          },
        });

        return accepted;
      });

      return ok({ ok: true, job: updated }, requestId);
    }

    if (job.workerId !== profile.id) {
      return forbidden(requestId);
    }

    if (action === "START") {
      if (job.status !== "ACCEPTED") return badRequest("Job must be accepted before starting", requestId);
      const updated = await prisma.$transaction(async (tx) => {
        const started = await tx.job.update({
          where: { id },
          data: { status: "IN_PROGRESS", startedAt: new Date() },
          select: { id: true, status: true },
        });
        await tx.bookingAssignment.update({
          where: { jobId: id },
          data: { startedAt: new Date() },
        });
        return started;
      });
      return ok({ ok: true, job: updated }, requestId);
    }

    if (action === "COMPLETE") {
      if (job.status !== "IN_PROGRESS") return badRequest("Job must be in progress before completion", requestId);
      const amount = Number(job.finalPrice ?? job.estimatedPrice);
      const workerEarning = Math.round(amount * 0.8);

      const updated = await prisma.$transaction(async (tx) => {
        const completed = await tx.job.update({
          where: { id },
          data: {
            status: "COMPLETED",
            completedAt: new Date(),
            finalPrice: job.finalPrice ?? job.estimatedPrice,
          },
          select: { id: true, status: true },
        });
        await tx.bookingAssignment.update({
          where: { jobId: id },
          data: { completedAt: new Date() },
        });
        await tx.workerProfile.update({
          where: { id: profile.id },
          data: {
            totalJobs: { increment: 1 },
            totalEarnings: { increment: workerEarning },
            isOnline: false,
          },
        });
        return completed;
      });

      return ok({ ok: true, job: updated }, requestId);
    }

    if (action === "CANCEL") {
      const updated = await prisma.$transaction(async (tx) => {
        const cancelled = await tx.job.update({
          where: { id },
          data: {
            status: "CANCELLED",
            cancelledAt: new Date(),
            cancelledBy: "WORKER",
            cancellationReason: note ?? "Cancelled by worker",
          },
          select: { id: true, status: true },
        });
        await tx.bookingAssignment.update({
          where: { jobId: id },
          data: {
            cancelledAt: new Date(),
            cancelReason: note ?? "Cancelled by worker",
          },
        });
        return cancelled;
      });
      return ok({ ok: true, job: updated }, requestId);
    }

    return badRequest("Unsupported action", requestId);
  } catch {
    return internalError("Failed to update job", requestId);
  }
}
