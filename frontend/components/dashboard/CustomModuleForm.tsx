"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { getToken } from "@/lib/studentAuth";
import { createCustomModule, fetchCustomCounts, fetchCustomOptions, type CustomCounts, type DifficultyCounts, type GradedCounts, type PickerSubject } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";
import { ArrowRightIcon } from "./icons";
import ModuleReadyDialog, { type ReadyRow } from "./ModuleReadyDialog";
import SectionCard from "./SectionCard";
import SubjectPicker from "./SubjectPicker";

type Source = "all" | "qbank" | "bookmarked" | "graded";
type QbankFilter = "attempted" | "incorrect" | "unattempted";
// The result the student had in the test (Graded Test MCQs): right, wrong, or no answer
type GradedFilter = "correct" | "incorrect" | "unanswered";

const DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;
const MAX_QUESTIONS = 200;

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  className: "h-4 w-4",
} as const;

const icons: Record<string, ReactNode> = {
  questions: (
    <svg {...iconProps}>
      <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  ),
  difficulty: (
    <svg {...iconProps}>
      <path d="M4 17a8 8 0 1 1 16 0M12 17l4-5" />
    </svg>
  ),
  source: (
    <svg {...iconProps}>
      <rect x="6" y="4" width="12" height="17" rx="2" />
      <path d="M9 9h6M9 13h6M9 17h3" />
    </svg>
  ),
  subjects: (
    <svg {...iconProps}>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </svg>
  ),
  mode: (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </svg>
  ),
};

const stepperButton =
  "flex h-8 w-8 items-center justify-center rounded-md border text-lg leading-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const messageClass = "mt-5 rounded-xl bg-white p-6 text-sm text-slate-600";

// The subjects and modules to choose from come from the server
export default function CustomModuleForm() {
  const { state, reload } = useStudentFetch(fetchCustomOptions);

  if (state.status === "loading") {
    return (
      <p role="status" className={messageClass}>
        Loading subjects...
      </p>
    );
  }

  if (state.status !== "ready") {
    return (
      <div role="alert" className={`${messageClass} flex flex-wrap items-center gap-3`}>
        {state.status === "error" ? state.message : "The subjects could not be loaded."}
        <button
          suppressHydrationWarning
          type="button"
          onClick={reload}
          className="rounded-full bg-accent px-5 py-2 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Try again
        </button>
      </div>
    );
  }

  return <FormBody subjects={state.data.subjects} />;
}

function FormBody({ subjects }: { subjects: PickerSubject[] }) {
  const [count, setCount] = useState(20);
  const [difficulty, setDifficulty] = useState(1);
  const [source, setSource] = useState<Source>("qbank");
  // Regular: the answer and the explanation come after each MCQ. Exam: the answers are checked when the module is submitted.
  const [mode, setMode] = useState<"regular" | "exam">("regular");
  const [qbankFilters, setQbankFilters] = useState<Record<QbankFilter, boolean>>({
    attempted: false,
    incorrect: true,
    unattempted: true,
  });
  // Graded Test MCQs: which results, in the tests the student handed in, to take the questions from
  const [gradedFilters, setGradedFilters] = useState<Record<GradedFilter, boolean>>({ correct: false, incorrect: true, unanswered: true });
  // Subject id -> ids of its ticked modules
  const [selected, setSelected] = useState<Record<number, number[]>>({});
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  // The module the server made, shown in the "ready" pop-up
  const [ready, setReady] = useState<{ id: number; questionCount: number; matching: number } | null>(null);

  // A module that needs an All Access plan (and the student has none) cannot be chosen
  const openModules = (s: PickerSubject) => s.modules.filter((m) => !m.locked);
  const withModules = subjects.filter((s) => openModules(s).length > 0);
  const selectedCount = Object.keys(selected).length;
  const allSelected = withModules.length > 0 && withModules.every((s) => s.id in selected);
  const moduleIds = Object.values(selected).flat();

  function toggleSubject(subject: PickerSubject) {
    setSelected((prev) => {
      if (subject.id in prev) return Object.fromEntries(Object.entries(prev).filter(([key]) => Number(key) !== subject.id));
      return { ...prev, [subject.id]: openModules(subject).map((m) => m.id) };
    });
  }

  function toggleModule(subject: PickerSubject, moduleId: number) {
    setSelected((prev) => {
      const current = prev[subject.id] ?? [];
      const next = current.includes(moduleId) ? current.filter((id) => id !== moduleId) : [...current, moduleId];
      // A subject with no module ticked is not chosen any more
      if (next.length === 0) return Object.fromEntries(Object.entries(prev).filter(([key]) => Number(key) !== subject.id));
      return { ...prev, [subject.id]: next };
    });
  }

  function toggleAll() {
    setSelected(allSelected ? {} : Object.fromEntries(withModules.map((s) => [s.id, openModules(s).map((m) => m.id)])));
  }

  const apiSource = source;
  // Graded Test MCQs come from the student's own tests: there is no subject, module or difficulty to choose
  const isGraded = source === "graded";

  // For every module: how many questions it has, by difficulty, for each kind of source (all, attempted, incorrect, unattempted,
  // bookmarked). Asked once, when the form opens. Everything below is worked out from it as the student chooses, so every number
  // changes the moment a box is ticked, without another request.
  const [counts, setCounts] = useState<Record<string, CustomCounts> | null>(null);
  const [graded, setGraded] = useState<GradedCounts | null>(null);
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    void fetchCustomCounts(token).then((result) => {
      if (cancelled || !result.ok) return;
      setCounts(result.data.modules);
      setGraded(result.data.graded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const zero: DifficultyCounts = { easy: 0, medium: 0, hard: 0 };
  const add = (a: DifficultyCounts, b: DifficultyCounts): DifficultyCounts => ({ easy: a.easy + b.easy, medium: a.medium + b.medium, hard: a.hard + b.hard });
  const totalOf = (c: DifficultyCounts) => c.easy + c.medium + c.hard;
  // What the source that is chosen (and its filters) gives for one module
  const matching = (module: CustomCounts | undefined): DifficultyCounts => {
    if (!module) return zero;
    if (source === "all") return module.all;
    if (source === "bookmarked") return module.bookmarked;
    return (["attempted", "incorrect", "unattempted"] as const).filter((key) => qbankFilters[key]).reduce((sum, key) => add(sum, module[key]), zero);
  };
  // While the numbers load, a module shows its usual count. A locked module (it needs an All Access plan) always shows what it has:
  // the choices only count the modules the student may practise, so it would say 0.
  const moduleCount = (module: PickerSubject["modules"][number]) =>
    counts && !module.locked ? totalOf(matching(counts[String(module.id)])) : module.questionCount;
  // The questions of the modules that are ticked, by difficulty. null until the numbers have loaded.
  const totals = counts && !isGraded ? moduleIds.reduce((sum, id) => add(sum, matching(counts[String(id)])), zero) : null;
  // Graded Test MCQs: the questions of the tests the student handed in, with the results that are ticked
  const gradedTotal = graded ? graded.correct + graded.incorrect + graded.unanswered : null;
  const gradedChosen = (["correct", "incorrect", "unanswered"] as const).filter((key) => gradedFilters[key]);
  const gradedMatching = graded ? gradedChosen.reduce((sum, key) => sum + graded[key], 0) : null;
  const available = isGraded ? gradedMatching : totals ? totalOf(totals) : null;

  // How many questions each kind of source has, for the ticked modules (or, while none is ticked, for every module the student may
  // practise). They are shown next to the options of "Question Form", and an option with nothing in it cannot be chosen.
  const openIds = subjects.flatMap((subject) => subject.modules.filter((module) => !module.locked).map((module) => module.id));
  const scope = moduleIds.length > 0 ? moduleIds : openIds;
  const countOf = (pick: (module: CustomCounts) => DifficultyCounts): number | null =>
    counts ? scope.reduce((sum, id) => sum + (counts[String(id)] ? totalOf(pick(counts[String(id)])) : 0), 0) : null;
  const sourceCounts = {
    all: countOf((m) => m.all),
    attempted: countOf((m) => m.attempted),
    incorrect: countOf((m) => m.incorrect),
    unattempted: countOf((m) => m.unattempted),
    bookmarked: countOf((m) => m.bookmarked),
  };
  const qbankTotal = sourceCounts.all;
  const countBadge = (n: number | null) => (n === null ? null : <span className="ml-1 text-slate-500">({n})</span>);
  // The number of questions can not be more than there are. (Worked out here, not saved in the state: the choices can change it.)
  const maxCount = available !== null && available > 0 ? Math.min(MAX_QUESTIONS, available) : MAX_QUESTIONS;
  const shownCount = Math.min(count, maxCount);

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = getToken();
    if (!token || generating) return;
    setError("");
    setGenerating(true);
    const result = await createCustomModule(token, {
      count: shownCount,
      difficulty: (["easy", "medium", "hard"] as const)[difficulty],
      source: apiSource,
      qbank: qbankFilters,
      graded: gradedFilters,
      moduleIds: isGraded ? [] : moduleIds,
    });
    setGenerating(false);
    if (!result.ok) return setError(result.message);
    setReady(result.data.module);
  }

  const sourceLabels: Record<Source, string> = { all: "All MCQs", qbank: "QBank MCQs", bookmarked: "Bookmarked MCQs", graded: "Graded Test MCQs" };
  const subjectNames = subjects.filter((s) => s.id in selected).map((s) => s.name);
  const chosenFilters = (["attempted", "incorrect", "unattempted"] as const)
    .filter((key) => qbankFilters[key])
    .map((key) => key.charAt(0).toUpperCase() + key.slice(1));
  const readyRows: ReadyRow[] = [
    {
      label: "Questions",
      value: String(ready?.questionCount ?? shownCount),
      // Fewer questions than asked for: say so
      detail: ready && ready.questionCount < shownCount ? `you asked for ${shownCount}, only ${ready.matching} match your choices` : undefined,
    },
    { label: "Difficulty Level", value: isGraded ? "Not used" : DIFFICULTIES[difficulty] },
    {
      label: "Subjects",
      value: isGraded ? "From your tests" : `${subjectNames.length} Subject${subjectNames.length === 1 ? "" : "s"}`,
      detail: isGraded ? undefined : subjectNames.join(", "),
    },
    {
      label: "Question Source",
      value: sourceLabels[apiSource],
      detail:
        source === "qbank" && chosenFilters.length > 0
          ? chosenFilters.join(", ")
          : isGraded
            ? gradedChosen.map((key) => key.charAt(0).toUpperCase() + key.slice(1)).join(", ")
            : undefined,
    },
    { label: "Mode", value: mode === "exam" ? "Exam Mode" : "Regular" },
  ];

  const radioClass = "h-3.5 w-3.5 accent-accent";
  const canGenerate =
    !generating && available !== 0 && (isGraded ? gradedChosen.length > 0 : moduleIds.length > 0 && (source !== "qbank" || chosenFilters.length > 0));

  return (
    <form onSubmit={(event) => void generate(event)} className="mt-5 space-y-4">
      <SectionCard
        icon={icons.questions}
        title="Number of Questions"
        subtitle={
          !isGraded && moduleIds.length === 0
            ? "Select how many questions you want"
            : available === null
              ? "Counting the questions..."
              : available === 0
                ? "No question matches your choices"
                : `${available} ${available === 1 ? "question matches" : "questions match"} your choices. Select how many you want.`
        }
        action={
          <div className="flex items-center gap-2">
            <button
              suppressHydrationWarning
              type="button"
              aria-label="Fewer questions"
              onClick={() => setCount(Math.max(1, shownCount - 1))}
              className={`${stepperButton} border-slate-200 bg-white`}
            >
              &minus;
            </button>
            <output aria-label="Number of questions" className="w-8 text-center text-sm font-medium">
              {shownCount}
            </output>
            <button
              suppressHydrationWarning
              type="button"
              aria-label="More questions"
              disabled={shownCount >= maxCount}
              onClick={() => setCount(Math.min(maxCount, shownCount + 1))}
              className={`${stepperButton} border-accent bg-accent text-white disabled:cursor-not-allowed disabled:opacity-50`}
            >
              +
            </button>
          </div>
        }
      />

      <SectionCard
        icon={icons.difficulty}
        title="Difficulty Level"
        subtitle={
          isGraded
            ? "Not used for Graded Test MCQs: the questions of a test have no difficulty level."
            : "Questions of this level come first. If there are not enough, the nearest level fills the rest."
        }
      >
        <div className={`mt-4 px-1 ${isGraded ? "opacity-50" : ""}`}>
          <input
            suppressHydrationWarning
            type="range"
            min={0}
            max={2}
            step={1}
            value={difficulty}
            disabled={isGraded}
            onChange={(e) => setDifficulty(Number(e.target.value))}
            aria-label="Difficulty level"
            aria-valuetext={DIFFICULTIES[difficulty]}
            className="h-1.5 w-full cursor-pointer accent-accent"
          />
          <div className="mt-1 flex justify-between text-[11px]" aria-hidden="true">
            {DIFFICULTIES.map((label, i) => (
              <span key={label} className={difficulty === i ? "font-medium text-accent-dark" : ""}>
                {label}
                {totals ? ` · ${[totals.easy, totals.medium, totals.hard][i]}` : ""}
              </span>
            ))}
          </div>
        </div>
      </SectionCard>

      <SectionCard icon={icons.source} title="Question Form" subtitle="Choose the question source">
        <fieldset className="mt-3 space-y-2 text-xs">
          <legend className="sr-only">Question source</legend>
          <label className="flex items-center gap-2">
            <input suppressHydrationWarning type="radio" name="source" checked={source === "all"} onChange={() => setSource("all")} className={radioClass} />
            All MCQs{countBadge(sourceCounts.all)}
          </label>
          <label className="flex items-center gap-2">
            <input suppressHydrationWarning type="radio" name="source" checked={source === "qbank"} onChange={() => setSource("qbank")} className={radioClass} />
            QBank MCQs{countBadge(qbankTotal)}
          </label>
          <div className="space-y-1.5 pl-6 text-[11px]">
            {(["attempted", "incorrect", "unattempted"] as const).map((key) => (
              <label key={key} className={`flex items-center gap-2 capitalize ${sourceCounts[key] === 0 ? "opacity-60" : ""}`}>
                <input
                  suppressHydrationWarning
                  type="checkbox"
                  checked={qbankFilters[key]}
                  disabled={source !== "qbank"}
                  onChange={() => setQbankFilters((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className="h-3 w-3 accent-accent"
                />
                {key}
                {countBadge(sourceCounts[key])}
              </label>
            ))}
          </div>
          <label className={`flex items-center gap-2 ${sourceCounts.bookmarked === 0 && source !== "bookmarked" ? "opacity-60" : ""}`}>
            <input
              suppressHydrationWarning
              type="radio"
              name="source"
              checked={source === "bookmarked"}
              disabled={sourceCounts.bookmarked === 0 && source !== "bookmarked"}
              onChange={() => setSource("bookmarked")}
              className={radioClass}
            />
            Bookmarked MCQs{countBadge(sourceCounts.bookmarked)}
            {sourceCounts.bookmarked === 0 ? <span className="text-[10px] text-slate-500">Bookmark a question while practising to use this</span> : null}
          </label>
          <label className={`flex items-center gap-2 ${(graded === null || gradedTotal === 0) && !isGraded ? "opacity-60" : ""}`}>
            <input
              suppressHydrationWarning
              type="radio"
              name="source"
              checked={isGraded}
              disabled={(graded === null || gradedTotal === 0) && !isGraded}
              onChange={() => setSource("graded")}
              className={radioClass}
            />
            Graded Test MCQs{countBadge(gradedTotal)}
            {graded !== null && graded.tests === 0 ? <span className="text-[10px] text-slate-500">Submit a test to practise its questions here</span> : null}
          </label>
          <div className="space-y-1.5 pl-6 text-[11px]">
            {(["correct", "incorrect", "unanswered"] as const).map((key) => (
              <label key={key} className={`flex items-center gap-2 capitalize ${graded !== null && graded[key] === 0 ? "opacity-60" : ""}`}>
                <input
                  suppressHydrationWarning
                  type="checkbox"
                  checked={gradedFilters[key]}
                  disabled={!isGraded}
                  onChange={() => setGradedFilters((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className="h-3 w-3 accent-accent"
                />
                {key}
                {countBadge(graded ? graded[key] : null)}
              </label>
            ))}
          </div>
        </fieldset>
      </SectionCard>

      <SectionCard
        icon={icons.subjects}
        title="Select Subjects"
        subtitle={
          isGraded
            ? "Not used for Graded Test MCQs: these questions come from the tests you handed in, and they have no subject."
            : "Choose one or more subjects and the modules you want to practise"
        }
        action={
          <div className="flex items-center gap-4 text-xs">
            <span className="font-medium">{selectedCount} Selected</span>
            <label className="flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2.5">
              <input suppressHydrationWarning type="checkbox" checked={allSelected} disabled={isGraded} onChange={toggleAll} className="h-3.5 w-3.5 accent-accent" />
              Select All
            </label>
          </div>
        }
      >
        <div className={isGraded ? "pointer-events-none opacity-50" : undefined} aria-disabled={isGraded}>
          <SubjectPicker subjects={subjects} selected={selected} onToggleSubject={toggleSubject} onToggleModule={toggleModule} countFor={moduleCount} />
        </div>
      </SectionCard>

      <SectionCard icon={icons.mode} title="Mode" subtitle="How the questions are shown while you solve">
        <fieldset className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
          <legend className="sr-only">Mode</legend>
          <label className="flex cursor-pointer items-start gap-2">
            <input suppressHydrationWarning type="radio" name="mode" checked={mode === "regular"} onChange={() => setMode("regular")} className={`${radioClass} mt-0.5`} />
            <span>
              <span className="block font-medium">Regular</span>
              <span className="block text-[11px] text-slate-600">See answer and explanation after solving each MCQ</span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2">
            <input suppressHydrationWarning type="radio" name="mode" checked={mode === "exam"} onChange={() => setMode("exam")} className={`${radioClass} mt-0.5`} />
            <span>
              <span className="block font-medium">Exam Mode</span>
              <span className="block text-[11px] text-slate-600">Review answers only after completing the module</span>
            </span>
          </label>
        </fieldset>
      </SectionCard>

      <div role="status" aria-live="polite">
        {error ? <p className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p> : null}
        {!error && !isGraded && moduleIds.length === 0 ? <p className="text-xs text-slate-600">Choose at least one subject to generate a module.</p> : null}
        {!error && isGraded && gradedChosen.length === 0 ? <p className="text-xs text-slate-600">Choose at least one of Correct, Incorrect or Unanswered.</p> : null}
        {!error && (isGraded || moduleIds.length > 0) && available === 0 && (!isGraded || gradedChosen.length > 0) ? (
          <p className="text-xs text-slate-600">
            {isGraded
              ? "None of the questions of your tests match these results. Tick other results."
              : "No question matches your choices. Try another source, other filters or more subjects and modules."}
          </p>
        ) : null}
      </div>

      <div className="flex justify-end pb-2">
        <button
          suppressHydrationWarning
          type="submit"
          disabled={!canGenerate}
          className="inline-flex items-center gap-2 rounded-lg bg-accent px-6 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {generating ? "Generating..." : "Generate Module"}
          <ArrowRightIcon className="h-4 w-4" />
        </button>
      </div>

      <ModuleReadyDialog
        open={ready !== null}
        onClose={() => setReady(null)}
        rows={readyRows}
        startHref={ready ? `/dashboard/custom-module/solve?id=${ready.id}&mode=${mode}` : "/dashboard/custom-module"}
      />
    </form>
  );
}
