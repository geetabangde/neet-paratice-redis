import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DashboardShell from "@/components/dashboard/DashboardShell";
import HeaderCrumbs from "@/components/dashboard/HeaderCrumbs";
import ModuleList from "@/components/dashboard/ModuleList";
import { dashboardSubjects, subjectModules } from "@/data/dashboard";

type ModulesPageProps = {
  params: Promise<{ subject: string }>;
};

function findSubject(slug: string) {
  return dashboardSubjects.find((s) => s.slug === slug);
}

export function generateStaticParams() {
  return dashboardSubjects.map((s) => ({ subject: s.slug }));
}

export async function generateMetadata({ params }: ModulesPageProps): Promise<Metadata> {
  const { subject: slug } = await params;
  const subject = findSubject(slug);
  return {
    title: subject ? `${subject.name} modules | HN QBank` : "Modules | HN QBank",
    robots: { index: false },
  };
}

export default async function ModulesPage({ params }: ModulesPageProps) {
  const { subject: slug } = await params;
  const subject = findSubject(slug);
  if (!subject) notFound();

  const modules = subjectModules[slug] ?? [];

  return (
    <DashboardShell title="QBank">
      <HeaderCrumbs trail={[{ label: subject.name, href: `/dashboard/${slug}` }, { label: "Modules" }]} />

      <h1 className="sr-only">{subject.name} modules</h1>
      <div className="relative mt-3">
        {modules.length > 0 ? (
          <div>
            <ModuleList subject={slug} modules={modules} />
          </div>
        ) : (
          <p className="mt-5 rounded-xl bg-white p-6 text-sm text-slate-600">
            Modules for {subject.name} will be added soon.
          </p>
        )}
      </div>
    </DashboardShell>
  );
}
