import { requireBrand } from "@/lib/access";
import { PostEditor } from "../../post-editor";

export default async function PostPage({ params }: { params: Promise<{ brandId: string; postId: string }> }) {
  const { brandId, postId } = await params;
  const { brand } = await requireBrand(brandId);
  return (
    <div className="overflow-hidden rounded-xl border bg-white">
      <PostEditor brand={brand} postId={postId} returnTo={`/dashboard/brands/${brandId}/calendar`} />
    </div>
  );
}
