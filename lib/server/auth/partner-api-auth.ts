import type { User as SupabaseUser } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { supabaseAdmin } from "@/lib/db/supabase-server";
import { normalizeAuthPhone } from "@/lib/auth/normalize-phone";
import { forbidden, unauthorized } from "@/lib/server/api/http";

type PartnerUser = {
  id: string;
  name: string | null;
  phone: string;
  userType: "CUSTOMER" | "WORKER" | "ADMIN";
};

type RequirePartnerResult =
  | {
      ok: true;
      user: PartnerUser;
      supabaseUser: SupabaseUser;
    }
  | {
      ok: false;
      response: NextResponse;
    };

function parseBearerToken(req: NextRequest) {
  const authHeader = req.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return "";
  return authHeader.slice(7).trim();
}

export async function requirePartnerUserFromRequest(
  req: NextRequest,
  requestId: string
): Promise<RequirePartnerResult> {
  const token = parseBearerToken(req);
  if (!token) return { ok: false, response: unauthorized(requestId) };

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) return { ok: false, response: unauthorized(requestId) };

  const supabaseUser = data.user;
  const phone = normalizeAuthPhone(supabaseUser.phone, supabaseUser.id);
  if (!phone) return { ok: false, response: unauthorized(requestId) };

  const name =
    (supabaseUser.user_metadata?.full_name as string | undefined)?.trim() ||
    (supabaseUser.user_metadata?.name as string | undefined)?.trim() ||
    "Sevam Partner";

  const user = await prisma.user.upsert({
    where: { phone },
    create: {
      phone,
      name,
      userType: "WORKER",
    },
    update: {
      name,
      userType: "WORKER",
    },
    select: {
      id: true,
      name: true,
      phone: true,
      userType: true,
      bannedAt: true,
    },
  });

  if (user.bannedAt) return { ok: false, response: forbidden(requestId) };

  return {
    ok: true,
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      userType: user.userType,
    },
    supabaseUser,
  };
}
