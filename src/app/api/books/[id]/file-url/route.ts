import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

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
    const book = await prisma.libraryBook.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        storageMode: true,
        storagePath: true,
      },
    });

    if (!book || book.userId !== user.id) {
      return NextResponse.json({ error: "Libro no encontrado" }, { status: 404 });
    }

    if (book.storageMode === "LOCAL_INDEXEDDB" || !book.storagePath) {
      return NextResponse.json({
        storageMode: "LOCAL_INDEXEDDB",
        signedUrl: null,
      });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json(
        { error: "Supabase Storage no está configurado en el servidor" },
        { status: 500 }
      );
    }

    const encodedPath = book.storagePath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");

    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/sign/books/${encodedPath}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ expiresIn: 3600 }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Error obteniendo URL de descarga: ${errText}` },
        { status: res.status }
      );
    }

    const data = (await res.json()) as { signedURL?: string; signedUrl?: string };
    const rawPath = data.signedURL || data.signedUrl;
    if (!rawPath) {
      return NextResponse.json(
        { error: "Respuesta inválida de Supabase Storage" },
        { status: 500 }
      );
    }

    const signedUrl = rawPath.startsWith("http")
      ? rawPath
      : `${supabaseUrl}/storage/v1${rawPath.startsWith("/") ? "" : "/"}${rawPath}`;

    return NextResponse.json({
      storageMode: "SUPABASE_CLOUD",
      signedUrl,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error interno" },
      { status: 500 }
    );
  }
}
