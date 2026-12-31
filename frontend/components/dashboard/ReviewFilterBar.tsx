// The buttons of an answer review: show every question, or only the right ones, the wrong ones or the ones that were not answered.
// Used by the QBank review (PracticeView) and the Test Series review (TestAttempt).
export type ReviewFilter = "all" | "right" | "wrong" | "unanswered";
export type ReviewVerdict = Exclude<ReviewFilter, "all">;

const FILTERS: { key: ReviewFilter; label: string; dot: string }[] = [
  { key: "all", label: "All", dot: "" },
  { key: "right", label: "Right", dot: "bg-green-500" },
  { key: "wrong", label: "Wrong", dot: "bg-red-400" },
  { key: "unanswered", label: "Unanswered", dot: "bg-slate-300" },
];

type ReviewFilterBarProps = {
  active: ReviewFilter;
  // How many questions each button would show
  counts: Record<ReviewFilter, number>;
  onChange: (next: ReviewFilter) => void;
  className?: string;
  // The colours of the pressed button (the exam screen has its own blue)
  activeClass?: string;
};

export default function ReviewFilterBar({
  active,
  counts,
  onChange,
  className = "",
  activeClass = "border-accent bg-accent text-white",
}: ReviewFilterBarProps) {
  return (
    <div role="group" aria-label="Show in the review" className={`flex flex-wrap items-center gap-2 ${className}`}>
      {FILTERS.map(({ key, label, dot }) => (
        <button
          suppressHydrationWarning
          key={key}
          type="button"
          aria-pressed={active === key}
          disabled={key !== "all" && counts[key] === 0}
          onClick={() => onChange(key)}
          className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${
            active === key ? activeClass : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          {dot ? <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} /> : null}
          {label} ({counts[key]})
        </button>
      ))}
    </div>
  );
}
