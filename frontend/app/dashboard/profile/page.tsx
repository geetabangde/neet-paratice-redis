import type { Metadata } from "next";
import Link from "next/link";
import DashboardShell from "@/components/dashboard/DashboardShell";
import ProfileView from "@/components/dashboard/ProfileView";

export const metadata: Metadata = {
  title: "Profile | HN QBank",
  robots: { index: false },
};

export default function ProfilePage() {
  return (
    <DashboardShell title="My profile">
      <nav aria-label="Breadcrumb" className="text-xs">
        <ol className="flex items-center gap-2">
          <li>
            <Link href="/dashboard" className="text-accent-dark hover:underline">
              QBank
            </Link>
          </li>
          <li aria-hidden="true">&gt;</li>
          <li aria-current="page">Profile</li>
        </ol>
      </nav>

      <ProfileView />
    </DashboardShell>
  );
}
