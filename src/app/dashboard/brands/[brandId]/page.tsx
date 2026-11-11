import { redirect } from "next/navigation";
import { db } from "@/lib/db";

export default async function BrandHome({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const accounts = await db.socialAccount.count({ where: { brandId } });
  redirect(`/dashboard/brands/${brandId}/${accounts ? "overview" : "accounts"}`);
}
