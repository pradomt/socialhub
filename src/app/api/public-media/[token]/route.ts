import { NextRequest, NextResponse } from "next/server";
import { keyFromPublicToken } from "@/lib/public-media";
import { readUpload } from "@/lib/storage";

// Serve um arquivo para o Instagram baixar (link assinado que expira em 6 h).
export async function GET(_: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  let key: string;
  try {
    key = await keyFromPublicToken((await params).token);
  } catch {
    return new NextResponse(null, { status: 404 });
  }
  try {
    const { data, type } = await readUpload(key);
    return new NextResponse(new Uint8Array(data), {
      headers: { "Content-Type": type, "Content-Length": String(data.length), "Cache-Control": "public, max-age=3600" },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
