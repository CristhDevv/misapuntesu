import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveSubjectAccess } from "@/server/study-plan-queries";
import {
  AUDIO_CAPSULES_BUCKET,
  createSignedDownloadUrl,
} from "@/lib/supabase-storage";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    const capsule = await prisma.sessionAudioCapsule.findUnique({
      where: { id },
      select: {
        id: true,
        sessionId: true,
        subtopicId: true,
        subjectId: true,
        title: true,
        summary: true,
        storageBucket: true,
        storagePath: true,
        mimeType: true,
        durationSeconds: true,
        fileSizeBytes: true,
        sha256Hash: true,
      },
    });

    if (!capsule) {
      return NextResponse.json(
        { error: "Audio-cápsula no encontrada" },
        { status: 404 }
      );
    }

    const access = await resolveSubjectAccess(capsule.subjectId, user.id);
    if (!access || !access.canView) {
      return NextResponse.json(
        { error: "Audio-cápsula no encontrada" },
        { status: 404 }
      );
    }

    const bucket = capsule.storageBucket || AUDIO_CAPSULES_BUCKET;
    const { signedUrl } = await createSignedDownloadUrl(
      bucket,
      capsule.storagePath,
      1800
    );

    const downloadMode = req.nextUrl.searchParams.get("download") === "1";
    const redirectMode = req.nextUrl.searchParams.get("redirect") === "1";
    const rangeHeader = req.headers.get("range");

    if (redirectMode) {
      return NextResponse.redirect(signedUrl, 302);
    }

    if (downloadMode || rangeHeader) {
      const upstreamHeaders: HeadersInit = {};
      if (rangeHeader) {
        upstreamHeaders["Range"] = rangeHeader;
      }

      const upstream = await fetch(signedUrl, { headers: upstreamHeaders });
      if (!upstream.ok && upstream.status !== 206) {
        return NextResponse.json(
          { error: "No se pudo descargar el archivo de audio." },
          { status: upstream.status }
        );
      }

      const responseHeaders = new Headers();
      responseHeaders.set(
        "Content-Type",
        capsule.mimeType || upstream.headers.get("content-type") || "audio/ogg"
      );
      responseHeaders.set("Accept-Ranges", "bytes");
      responseHeaders.set("Cache-Control", "private, max-age=1800");

      const contentLength = upstream.headers.get("content-length");
      if (contentLength) {
        responseHeaders.set("Content-Length", contentLength);
      }
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) {
        responseHeaders.set("Content-Range", contentRange);
      }

      return new NextResponse(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      });
    }

    return NextResponse.json({
      id: capsule.id,
      sessionId: capsule.sessionId,
      subtopicId: capsule.subtopicId,
      title: capsule.title,
      summary: capsule.summary,
      signedUrl,
      mimeType: capsule.mimeType,
      durationSeconds: capsule.durationSeconds,
      fileSizeBytes: capsule.fileSizeBytes,
      sha256Hash: capsule.sha256Hash,
      streamUrl: `/api/audio-capsules/${encodeURIComponent(capsule.id)}/stream`,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "No se pudo abrir la audio-cápsula." },
      { status: 500 }
    );
  }
}
