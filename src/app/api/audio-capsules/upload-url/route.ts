import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveSubjectAccess } from "@/server/study-plan-queries";
import {
  AUDIO_CAPSULES_BUCKET,
  MAX_AUDIO_CAPSULE_BYTES,
  createSignedUploadUrl,
} from "@/lib/supabase-storage";
import {
  buildAudioCapsuleStoragePath,
  isSafeAudioStoragePath,
  normalizeAudioCapsuleMimeType,
  validateAudioCapsuleSize,
} from "@/lib/audio-capsules";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sessionId = String(body.sessionId || "").trim();
    const subtopicId = body.subtopicId ? String(body.subtopicId).trim() : null;
    const fileName = String(body.fileName || "").trim();
    const rawContentType = String(body.contentType || body.mimeType || "").trim();
    const fileSizeBytes = Number(body.fileSizeBytes ?? 0);
    const externalKey = body.externalKey ? String(body.externalKey).trim() : null;

    if (!sessionId || !fileName) {
      return NextResponse.json(
        { error: "sessionId y fileName son obligatorios." },
        { status: 400 }
      );
    }

    const session = await prisma.classSession.findUnique({
      where: { id: sessionId },
      select: { id: true, subjectId: true, cohortId: true },
    });

    if (!session) {
      return NextResponse.json({ error: "Sesión no encontrada." }, { status: 404 });
    }

    const access = await resolveSubjectAccess(session.subjectId, user.id);
    if (!access || !access.canManage) {
      return NextResponse.json(
        { error: "No tienes permisos para subir audio-cápsulas a esta sesión." },
        { status: 403 }
      );
    }

    const contentType = normalizeAudioCapsuleMimeType(rawContentType || "audio/ogg; codecs=opus");
    if (!contentType) {
      return NextResponse.json(
        { error: "Formato de audio no permitido. Usa Opus, OGG, WebM, MP3 o M4A." },
        { status: 400 }
      );
    }

    const sizeCheck = validateAudioCapsuleSize(fileSizeBytes);
    if (!sizeCheck.ok) {
      return NextResponse.json({ error: sizeCheck.error }, { status: 400 });
    }

    const storagePath = buildAudioCapsuleStoragePath({
      cohortId: session.cohortId ?? access.subject.cohortId,
      userId: user.id,
      sessionId: session.id,
      externalKey,
      fileName,
    });

    if (!isSafeAudioStoragePath(storagePath, session.id)) {
      return NextResponse.json({ error: "Ruta de almacenamiento inválida." }, { status: 400 });
    }

    const signed = await createSignedUploadUrl(AUDIO_CAPSULES_BUCKET, storagePath);

    return NextResponse.json({
      bucket: AUDIO_CAPSULES_BUCKET,
      method: "PUT",
      maxFileSizeBytes: MAX_AUDIO_CAPSULE_BYTES,
      subtopicId,
      storagePath: signed.storagePath,
      signedUrl: signed.signedUrl,
      uploadUrl: signed.signedUrl,
      token: signed.token,
      contentType,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "No se pudo generar la URL de subida." },
      { status: 500 }
    );
  }
}
