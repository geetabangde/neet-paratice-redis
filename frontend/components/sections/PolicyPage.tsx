import Link from "next/link";

export interface PolicySection {
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

interface PolicyPageProps {
  title: string;
  subtitle: string;
  updatedAt: string;
  sections: PolicySection[];
}

export default function PolicyPage({ title, subtitle, updatedAt, sections }: PolicyPageProps) {
  return (
    <section className="bg-tint px-4 py-12 text-brand-950 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-4xl rounded-3xl bg-white p-6 shadow-sm sm:p-10">
        <div className="border-b border-slate-200 pb-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent-dark">HN QBank Legal &amp; Policies</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-2 text-sm text-slate-600">{subtitle}</p>
          <p className="mt-2 text-xs text-slate-400">Last updated: {updatedAt}</p>
        </div>

        <div className="mt-8 space-y-8">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-lg font-semibold text-brand-950">{section.title}</h2>
              <div className="mt-2.5 space-y-3 text-sm leading-relaxed text-slate-700">
                {section.paragraphs.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
              {section.bullets && section.bullets.length > 0 ? (
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700">
                  {section.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-6 text-xs text-slate-600">
          <div className="flex flex-wrap gap-4">
            <Link href="/terms" className="font-semibold text-accent-dark hover:underline">
              Terms of Use
            </Link>
            <Link href="/privacy" className="font-semibold text-accent-dark hover:underline">
              Privacy Policy
            </Link>
            <Link href="/refund" className="font-semibold text-accent-dark hover:underline">
              Refund Policy
            </Link>
          </div>
          <a href="mailto:info@hn.askinnovations-dev.com" className="font-semibold text-accent-dark hover:underline">
            info@hn.askinnovations-dev.com
          </a>
        </div>
      </div>
    </section>
  );
}
