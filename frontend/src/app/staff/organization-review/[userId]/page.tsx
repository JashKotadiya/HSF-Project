import { redirect } from "next/navigation";

export default async function LegacyRequest({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  redirect("/admin/organizations/" + encodeURIComponent(userId));
}
