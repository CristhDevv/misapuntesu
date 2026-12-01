import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

export type McpScope = "read" | "write" | "delete";

export interface McpAuthContext {
  userId: string;
  keyId: string;
  scopes: McpScope[];
}

export function hashMcpToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateMcpApiKey(): {
  rawToken: string;
  keyPrefix: string;
  keyHash: string;
} {
  const secret = randomBytes(24).toString("hex");
  const rawToken = `mapu_live_${secret}`;
  return {
    rawToken,
    keyPrefix: rawToken.slice(0, 14),
    keyHash: hashMcpToken(rawToken),
  };
}

export function parseScopes(scopesStr: string): McpScope[] {
  return scopesStr
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is McpScope => s === "read" || s === "write" || s === "delete");
}

export function hasScope(scopes: McpScope[], required: McpScope): boolean {
  return scopes.includes(required);
}

export async function authenticateMcpRequest(
  authHeader: string | null
): Promise<McpAuthContext | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;

  const keyHash = hashMcpToken(token);
  const record = await prisma.mcpApiKey.findUnique({
    where: { keyHash },
    select: {
      id: true,
      userId: true,
      scopes: true,
    },
  });

  if (!record) return null;

  await prisma.mcpApiKey
    .update({
      where: { id: record.id },
      data: { lastUsedAt: new Date() },
    })
    .catch(() => {});

  return {
    userId: record.userId,
    keyId: record.id,
    scopes: parseScopes(record.scopes),
  };
}
