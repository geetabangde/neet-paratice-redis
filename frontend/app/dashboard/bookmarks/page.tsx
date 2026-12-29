import type { Metadata } from "next";
import BookmarksView from "@/components/dashboard/BookmarksView";
import DashboardShell from "@/components/dashboard/DashboardShell";
import HeaderCrumbs from "@/components/dashboard/HeaderCrumbs";

export const metadata: Metadata = {
  title: "Bookmarks | HN QBank",
  robots: { index: false },
};

export default function BookmarksPage() {
  return (
    <DashboardShell title="QBank">
      <HeaderCrumbs trail={[{ label: "Bookmarks" }]} />

      <BookmarksView />
    </DashboardShell>
  );
}
