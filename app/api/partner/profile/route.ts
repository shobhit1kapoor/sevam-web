import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { JobType } from "@/lib/generated/prisma/client";
import { requirePartnerUserFromRequest } from "@/lib/server/auth/partner-api-auth";
import { badRequest, getRequestId, internalError, ok } from "@/lib/server/api/http";

const ProfileBodySchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  photoUrl: z.string().trim().url().optional(),
  bio: z.string().trim().max(300).optional(),
  skills: z.array(z.nativeEnum(JobType)).optional(),
  idDocUrl: z.string().trim().url().optional(),
  isOnline: z.boolean().optional(),
});

function toPartnerProfile(user: { id: string; name: string | null; phone: string }, profile: {
  id: string;
  skills: string[];
  isOnline: boolean;
  isApproved: boolean;
  rating: number;
  totalJobs: number;
  totalEarnings: unknown;
  idDocUrl: string | null;
  photoUrl: string | null;
  bio: string | null;
  createdAt: Date;
} | null) {
  return {
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      userType: "WORKER",
    },
    partner: profile
      ? {
          id: profile.id,
          skills: profile.skills,
          isOnline: profile.isOnline,
          isApproved: profile.isApproved,
          approvalStatus: profile.isApproved ? "APPROVED" : "UNDER_REVIEW",
          kycStatus: profile.idDocUrl ? "SUBMITTED" : "NOT_STARTED",
          rating: profile.rating,
          totalJobs: profile.totalJobs,
          totalEarnings: Number(profile.totalEarnings),
          idDocUrl: profile.idDocUrl,
          photoUrl: profile.photoUrl,
          bio: profile.bio,
          createdAt: profile.createdAt.toISOString(),
        }
      : null,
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

    return ok(toPartnerProfile(auth.user, profile), requestId);
  } catch {
    return internalError("Failed to load partner profile", requestId);
  }
}

export async function PUT(req: NextRequest) {
  const requestId = getRequestId(req);
  try {
    const auth = await requirePartnerUserFromRequest(req, requestId);
    if (!auth.ok) return auth.response;

    const payload = await req.json().catch(() => ({}));
    const parsed = ProfileBodySchema.safeParse(payload);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const body = parsed.data;
    if (body.name) {
      await prisma.user.update({
        where: { id: auth.user.id },
        data: { name: body.name },
      });
      auth.user.name = body.name;
    }

    const profile = await prisma.workerProfile.upsert({
      where: { userId: auth.user.id },
      create: {
        userId: auth.user.id,
        skills: body.skills ?? [],
        photoUrl: body.photoUrl ?? null,
        bio: body.bio ?? null,
        idDocUrl: body.idDocUrl ?? null,
        isOnline: false,
      },
      update: {
        skills: body.skills,
        photoUrl: body.photoUrl,
        bio: body.bio,
        idDocUrl: body.idDocUrl,
        isOnline: body.isOnline === true ? undefined : body.isOnline,
      },
    });

    return ok(toPartnerProfile(auth.user, profile), requestId);
  } catch {
    return internalError("Failed to update partner profile", requestId);
  }
}
