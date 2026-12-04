import { requireBrand } from "@/lib/access";
import { PostEditor } from "../../post-editor";

export default async function NewPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<{ at?: string; date?: string }>;
}) {
  const { brandId } = await params;
  const { at, date } = await searchParams;
  const { brand } = await requireBrand(brandId);
  return (
    <div className="overflow-hidden rounded-xl border bg-white">
      <PostEditor brand={brand} postId={null} at={at ?? (date ? `${date}T10:00` : undefined)} returnTo={`/dashboard/brands/${brandId}/calendar`} />
    </div>
  );
}
