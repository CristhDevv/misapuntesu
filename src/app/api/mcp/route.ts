import { NextRequest, NextResponse } from "next/server";
import { authenticateMcpRequest } from "@/lib/mcp-auth";
import { handleMcpJsonRpc } from "@/lib/mcp-server";

export async function GET() {
  return NextResponse.json({
    name: "misapuntesu-mcp",
    version: "1.0.0",
    protocolVersion: "2024-11-05",
    transport: "streamable-http",
    status: "ok",
  });
}

export async function POST(req: NextRequest) {
  const auth = await authenticateMcpRequest(req.headers.get("authorization"));
  if (!auth) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "No autorizado. Envía Authorization: Bearer <MCP_API_KEY>." },
      },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "JSON inválido." },
      },
      { status: 400 }
    );
  }

  if (Array.isArray(body)) {
    const responses = (
      await Promise.all(
        body.map((item) => handleMcpJsonRpc(item as Record<string, unknown>, auth))
      )
    ).filter(Boolean);
    return NextResponse.json(responses);
  }

  const result = await handleMcpJsonRpc(body as Record<string, unknown>, auth);
  if (!result) {
    return new NextResponse(null, { status: 202 });
  }
  return NextResponse.json(result);
}
