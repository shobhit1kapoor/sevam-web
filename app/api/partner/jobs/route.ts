import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requirePartnerUserFromRequest } from "@/lib/server/auth/partner-api-auth";
import { getRequestId, internalError, notFound, ok } from "@/lib/server/api/http";

function areaFromAddress(address: string) {
  return address.split(",").slice(0, 2).join(",").trim() || "Customer area";
}

function toPartnerJob(job: {
  id: string;
  type: string;
  status: string;
  description: string;
  address: string;
  estimatedPrice: unknown;
  finalPrice: unknown;
  createdAt: Date;
  acceptedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  customer?: { name: string | null; phone: string } | null;
}, revealAddress: boolean) {
  const price = Number(job.finalPrice ?? job.estimatedPrice);
  const area = areaFromAddress(job.address);

  return {
    id: job.id,
    serviceType: job.type,
    status: job.status,
    description: job.description,
    customerName: revealAddress ? job.customer?.name ?? "Customer" : null,
    customerPhone: revealAddress ? job.customer?.phone ?? null : null,
    customerArea: area,
    fullAddress: revealAddress ? job.address : null,
    distanceKm: null,
    scheduledAt: job.createdAt.toISOString(),
    estimatedEarning: Math.round(price * 0.8),
    customerPaid: price,
    sevamFee: Math.round(price * 0.2),
    acceptedAt: job.acceptedAt?.toISOString() ?? null,
    startedAt: job.startedAt?.toISOString() ?? null,
    completedAt: job.completedAt?.toISOString() ?? null,
  };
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

    const [availableJobs, assignedJobs] = await prisma.$transaction([
      prisma.job.findMany({
        where: {
          status: "PENDING",
          workerId: null,
          type: profile.skills.length ? { in: profile.skills as never[] } : undefined,
        },
        include: {
          customer: { select: { name: true, phone: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 20,
      }),
      prisma.job.findMany({
        where: { workerId: profile.id },
        include: {
          customer: { select: { name: true, phone: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);

    const activeStatuses = ["ACCEPTED", "IN_PROGRESS"];
    return ok({
      requests: availableJobs.map((job) => toPartnerJob(job, false)),
      active: assignedJobs
        .filter((job) => activeStatuses.includes(job.status))
        .map((job) => toPartnerJob(job, true)),
      upcoming: assignedJobs
        .filter((job) => job.status === "PENDING")
        .map((job) => toPartnerJob(job, true)),
      completed: assignedJobs
        .filter((job) => job.status === "COMPLETED")
        .map((job) => toPartnerJob(job, true)),
    }, requestId);
  } catch {
    return internalError("Failed to load partner jobs", requestId);
  }
}
