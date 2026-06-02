import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requirePartnerUserFromRequest } from "@/lib/server/auth/partner-api-auth";
import { getRequestId, internalError, notFound, ok } from "@/lib/server/api/http";

function startOfDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export async function GET(req: NextRequest) {
  const requestId = getRequestId(req);
  try {
    const auth = await requirePartnerUserFromRequest(req, requestId);
    if (!auth.ok) return auth.response;

    const profile = await prisma.workerProfile.findUnique({
      where: { userId: auth.user.id },
    });
    if (!profile) return notFound("Worker profile not found", requestId);

    const now = new Date();
    const todayStart = startOfDay(now);
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const completedJobs = await prisma.job.findMany({
      where: {
        workerId: profile.id,
        status: "COMPLETED",
        completedAt: { gte: monthStart },
      },
      orderBy: { completedAt: "desc" },
      take: 50,
      select: {
        id: true,
        type: true,
        completedAt: true,
        estimatedPrice: true,
        finalPrice: true,
      },
    });

    const earningFor = (amount: unknown) => Math.round(Number(amount) * 0.8);
    const breakdown = completedJobs.map((job) => {
      const customerPaid = Number(job.finalPrice ?? job.estimatedPrice);
      const sevamFee = Math.round(customerPaid * 0.2);
      return {
        jobId: job.id,
        serviceType: job.type,
        completedAt: job.completedAt?.toISOString() ?? null,
        customerPaid,
        sevamFee,
        workerEarned: customerPaid - sevamFee,
      };
    });

    const todayEarnings = completedJobs
      .filter((job) => job.completedAt && job.completedAt >= todayStart)
      .reduce((sum, job) => sum + earningFor(job.finalPrice ?? job.estimatedPrice), 0);
    const weeklyEarnings = completedJobs
      .filter((job) => job.completedAt && job.completedAt >= weekStart)
      .reduce((sum, job) => sum + earningFor(job.finalPrice ?? job.estimatedPrice), 0);
    const monthlyEarnings = breakdown.reduce((sum, job) => sum + job.workerEarned, 0);

    return ok({
      summary: {
        todayEarnings,
        weeklyEarnings,
        monthlyEarnings,
        pendingPayout: monthlyEarnings,
        completedJobs: profile.totalJobs,
        rating: profile.rating,
      },
      payouts: breakdown,
    }, requestId);
  } catch {
    return internalError("Failed to load partner earnings", requestId);
  }
}
