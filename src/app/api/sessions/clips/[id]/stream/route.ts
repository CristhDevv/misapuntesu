import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveSubjectAccess } from "@/server/study-plan-queries";
import {
  SESSION_CLIPS_BUCKET,
  createSignedDownloadUrl,
} from "@/lib/supabase-storage";
import { isSafeExternalClipUrl } from "@/lib/session-clips";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    const clip = await prisma.sessionVideoClip.findUnique({
      where: { id },
      select: {
        id: true,
        sessionId: true,
        subjectId: true,
        title: true,
        summary: true,
        startSeconds: true,
        endSeconds: true,
        durationSeconds: true,
        storagePath: true,
        thumbnailPath: true,
        externalUrl: true,
        mimeType: true,
      },
    });

    if (!clip) {
      return NextResponse.json({ error: "Clip no encontrado" }, { status: 404 });
    }

    const access = await resolveSubjectAccess(clip.subjectId, user.id);
    if (!access) {
      return NextResponse.json({ error: "Clip no encontrado" }, { status: 404 });
    }

    let signedUrl: string | null = null;
    if (clip.storagePath) {
      const signed = await createSignedDownloadUrl(
        SESSION_CLIPS_BUCKET,
        clip.storagePath,
        3600
      );
      signedUrl = signed.signedUrl;
    } else if (isSafeExternalClipUrl(clip.externalUrl)) {
      signedUrl = clip.externalUrl!.trim();
    }

    if (!signedUrl) {
      return NextResponse.json(
        { error: "Este clip no tiene un archivo de video disponible." },
        { status: 404 }
      );
    }

    let thumbnailUrl: string | null = null;
    if (clip.thumbnailPath) {
      try {
        const thumbSigned = await createSignedDownloadUrl(
          SESSION_CLIPS_BUCKET,
          clip.thumbnailPath,
          3600
        );
        thumbnailUrl = thumbSigned.signedUrl;
      } catch {
        thumbnailUrl = null;
      }
    }

    return NextResponse.json({
      id: clip.id,
      sessionId: clip.sessionId,
      title: clip.title,
      summary: clip.summary,
      signedUrl,
      thumbnailUrl,
      mimeType: clip.mimeType,
      startSeconds: clip.startSeconds,
      endSeconds: clip.endSeconds,
      durationSeconds: clip.durationSeconds,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "No se pudo abrir el clip de video." },
      { status: 500 }
    );
  }
}
