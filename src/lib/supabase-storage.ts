export const SESSION_CLIPS_BUCKET = "session-clips";
export const MAX_SESSION_CLIP_BYTES = 52_428_800; // 50 MB

export const AUDIO_CAPSULES_BUCKET = "audio-capsules";
export const MAX_AUDIO_CAPSULE_BYTES = 10_485_760; // 10 MB

function getSupabaseStorageConfig(): { supabaseUrl: string; serviceKey: string } {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Supabase Storage no está configurado en el servidor.");
  }
  return { supabaseUrl, serviceKey };
}

function encodeStoragePath(storagePath: string): string {
  return storagePath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

export function sanitizeStorageFileName(fileName: string): string {
  const clean = fileName.trim().replace(/[^a-zA-Z0-9._-]/g, "_");
  return (clean || "clip.mp4").slice(0, 120);
}

export async function createSignedUploadUrl(
  bucket: string,
  storagePath: string
): Promise<{ signedUrl: string; token: string | null; storagePath: string }> {
  const { supabaseUrl, serviceKey } = getSupabaseStorageConfig();
  const encodedPath = encodeStoragePath(storagePath);

  const res = await fetch(`${supabaseUrl}/storage/v1/object/upload/sign/${bucket}/${encodedPath}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ upsert: true }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Error generando URL de subida (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { url?: string; token?: string };
  if (!data.url) {
    throw new Error("Respuesta inválida de Supabase Storage al firmar subida.");
  }

  const signedUrl = data.url.startsWith("http")
    ? data.url
    : `${supabaseUrl}/storage/v1${data.url.startsWith("/") ? "" : "/"}${data.url}`;

  return {
    signedUrl,
    token: data.token || null,
    storagePath,
  };
}

export async function createSignedDownloadUrl(
  bucket: string,
  storagePath: string,
  expiresInSeconds = 3600
): Promise<{ signedUrl: string }> {
  const { supabaseUrl, serviceKey } = getSupabaseStorageConfig();
  const encodedPath = encodeStoragePath(storagePath);

  const res = await fetch(`${supabaseUrl}/storage/v1/object/sign/${bucket}/${encodedPath}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ expiresIn: expiresInSeconds }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Error generando URL de descarga (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { signedURL?: string; signedUrl?: string };
  const rawPath = data.signedURL || data.signedUrl;
  if (!rawPath) {
    throw new Error("Respuesta inválida de Supabase Storage al firmar descarga.");
  }

  const signedUrl = rawPath.startsWith("http")
    ? rawPath
    : `${supabaseUrl}/storage/v1${rawPath.startsWith("/") ? "" : "/"}${rawPath}`;

  return { signedUrl };
}

export async function deleteStorageObjects(
  bucket: string,
  storagePaths: Array<string | null | undefined>
): Promise<void> {
  const cleanPaths = Array.from(
    new Set(
      storagePaths
        .map((p) => (typeof p === "string" ? p.trim() : ""))
        .filter((p) => p.length > 0 && !p.includes(".."))
    )
  );
  if (cleanPaths.length === 0) return;

  try {
    const { supabaseUrl, serviceKey } = getSupabaseStorageConfig();
    await fetch(`${supabaseUrl}/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefixes: cleanPaths }),
    });
  } catch {
    // Fail-soft so metadata deletion or test cleanup never stalls on storage network hiccups
  }
}
