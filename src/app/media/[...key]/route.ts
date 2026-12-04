import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getUserId } from "@/lib/session";
import { readUpload } from "@/lib/storage";

export async function GET(_: NextRequest, { params }: { params: Promise<{ key: string[] }> }) {
  const userId = await getUserId();
  if (!userId) return new NextResponse(null, { status: 401 });
  const key = (await params).key.join("/");
  const media = await db.media.findFirst({
    where: { url: key, post: { brand: { memberships: { some: { userId } } } } },
  });
  if (!media) return new NextResponse(null, { status: 404 });
  const { data, type } = await readUpload(key);
  return new NextResponse(new Uint8Array(data), {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400" },
  });
}
