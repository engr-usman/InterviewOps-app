import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

import { getServerAuthSession } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requireOrgPermission } from "@/server/services/access";
import { resolveStoredResume } from "@/server/services/resume-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const contentTypes: Record<string, string> = {
  "application/pdf": "application/pdf",
  "application/msword": "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function downloadName(name: string | null): string {
  const cleaned = (name ?? "").replace(/[^A-Za-z0-9._ -]+/g, "_").trim().slice(0, 100);
  return cleaned || "resume";
}

/** Returns a candidate's resume to signed-in members of the candidate's organisation only. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerAuthSession();
  if (!session?.user?.id) return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });

  let ctx: Awaited<ReturnType<typeof requireOrgPermission>>;
  try {
    ctx = await requireOrgPermission(session.user.id, "candidate:view");
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Forbidden." }, { status: 403 });
  }

  const { id } = await params;
  const candidate = await prisma.candidate.findFirst({
    where: { id, organizationId: ctx.organization.id },
    select: { resumeFileUrl: true, resumeFileName: true, resumeMimeType: true },
  });
  if (!candidate?.resumeFileUrl) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });

  const absolutePath = await resolveStoredResume(candidate.resumeFileUrl);
  if (!absolutePath) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });

  const body = await readFile(absolutePath);
  const contentType = contentTypes[candidate.resumeMimeType ?? ""] ?? "application/octet-stream";
  const disposition = contentType === "application/pdf" ? "inline" : "attachment";

  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `${disposition}; filename="${downloadName(candidate.resumeFileName)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
