import AdminSite from "@/components/layout/AdminSite";

export const metadata = {
  title: "HSF Admin | Human Service Forum",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminSite>{children}</AdminSite>;
}
