import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import DashboardShell from "@/components/dashboard/DashboardShell";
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
      <nav aria-label="Breadcrumb" className="text-xs">
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link href="/dashboard" className="text-accent-dark hover:underline">
              QBank
            </Link>
          </li>
          <li aria-hidden="true">&gt;</li>
          <li>
            <Link href={`/dashboard/${slug}`} className="hover:underline">
              {subject.name}
            </Link>
          </li>
          <li aria-hidden="true">&gt;</li>
          <li aria-current="page">
            <h1 className="text-base font-bold">Modules</h1>
          </li>
        </ol>
      </nav>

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
