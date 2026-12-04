import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await req.json();
    const bookId = String(body.bookId || "").trim();
    const fileName = String(body.fileName || "").trim();

    if (!bookId || !fileName) {
      return NextResponse.json(
        { error: "bookId y fileName son obligatorios" },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json(
        { error: "Supabase Storage no está configurado en el servidor" },
        { status: 500 }
      );
    }

    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const storagePath = `${user.id}/${bookId}/${safeName}`;
    const encodedPath = storagePath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");

    const res = await fetch(
      `${supabaseUrl}/storage/v1/object/upload/sign/books/${encodedPath}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Error generando URL de subida: ${errText}` },
        { status: res.status }
      );
    }

    const data = (await res.json()) as { url?: string; token?: string };
    if (!data.url) {
      return NextResponse.json(
        { error: "Respuesta inválida de Supabase Storage" },
        { status: 500 }
      );
    }

    const signedUrl = data.url.startsWith("http")
      ? data.url
      : `${supabaseUrl}/storage/v1${data.url.startsWith("/") ? "" : "/"}${data.url}`;

    return NextResponse.json({
      signedUrl,
      token: data.token || null,
      storagePath,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || "Error interno" },
      { status: 500 }
    );
  }
}
