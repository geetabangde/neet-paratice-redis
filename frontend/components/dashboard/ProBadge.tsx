import { LockIcon } from "./icons";

// Grey pill badge with a dark padlock and "PRO", shown on locked QBank content and PRO plans.
export default function ProBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded bg-slate-200/90 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600 ${className}`}
    >
      <LockIcon className="h-3 w-3 shrink-0 text-slate-700" />
      PRO
    </span>
  );
}
