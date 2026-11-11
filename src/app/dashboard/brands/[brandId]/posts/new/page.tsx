import { db } from "@/lib/db";
import { requireBrand } from "@/lib/access";
import { savePost } from "../../actions";
import { Composer } from "../../composer";

export default async function NewPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { brandId } = await params;
  const { date } = await searchParams;
  await requireBrand(brandId);
  const accounts = await db.socialAccount.findMany({
    where: { brandId },
    select: { id: true, name: true, network: true, avatarUrl: true },
    orderBy: [{ network: "desc" }, { name: "asc" }],
  });
  const initialDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T10:00` : "";
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900">Novo post</h2>
      <Composer
        action={savePost.bind(null, brandId, null)}
        accounts={accounts}
        initial={{ caption: "", accountIds: [], scheduledAt: initialDate, media: [] }}
      />
    </div>
  );
}
