"use client";

import { ArrowLeft, CheckCircle2, FileText, ImageIcon, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { PageHeader } from "@/components/common/page-header";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { useToast } from "@/components/providers/toast-provider";
import { GalleryButton } from "@/components/gallery/image-gallery";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox, SelectField, TextField } from "@/components/ui/form-controls";
import { plural } from "@/lib/format";
import { IMAGE_MAX_BYTES } from "@/lib/images-api";
import { importQuestionRows, type ImportResult } from "@/lib/import-questions";
import { readWordFile, suggestTopicName, wordRows, type WordPlacement, type WordProblem, type WordQuestion, type WordRead } from "@/lib/import-word";
import { sendWordPictures, type PictureProgress } from "@/lib/import-word-pictures";

type WordFile = Extract<WordRead, { ok: true }>;

// How many problem rows are listed on screen. The rest are counted.
const SHOWN_PROBLEMS = 200;

const EXAMPLE = `Question 1  [Source | Image-Based | Medium]
(a picture, and under it one line with its caption)
a. Question: Which nerve supplies the deltoid muscle?
b. Options:
A. Axillary nerve
B. Radial nerve
C. Ulnar nerve
D. Median nerve
c. Answers: A. Axillary nerve
d. Explanation:
• The deltoid is supplied by the axillary nerve (C5, C6).`;

// The text of a question without its formatting, for the list on screen
const plainPreview = (html: string) =>
  html
    .replace(/<\/p>\s*<p>/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

interface Checked {
  result: ImportResult;
  // Every problem, in the numbers of the Word file: the ones found in the file and the ones the server found
  problems: WordProblem[];
}

interface Done {
  imported: number;
  skipped: number;
  created: ImportResult["created"];
  pictures: number;
  shrunk: number;
}

// Bulk import from a Word file: choose the file, say where the questions go, check, then import
export function QuestionImportWord() {
  const { subjects, modules, topics, reloadContent } = useAdminStore();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const moduleListId = useId();
  const topicListId = useId();

  const [read, setRead] = useState<WordFile | null>(null);
  const [fileError, setFileError] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [moduleName, setModuleName] = useState("");
  const [topicName, setTopicName] = useState("");
  const [asDraft, setAsDraft] = useState(false);
  const [captionFirst, setCaptionFirst] = useState(true);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState<"reading" | "checking" | "importing" | null>(null);
  const [progress, setProgress] = useState<PictureProgress | null>(null);
  const [serverError, setServerError] = useState("");

  const subject = subjects.items.find((s) => s.id === subjectId);
  const moduleNameClean = moduleName.trim();
  const topicNameClean = topicName.trim();
  const subjectModules = modules.items.filter((m) => m.subjectId === subjectId);
  const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const knownModule = subjectModules.find((m) => sameName(m.name, moduleNameClean));
  const moduleTopics = knownModule ? topics.items.filter((t) => t.moduleId === knownModule.id) : [];
  const knownTopic = moduleTopics.find((t) => sameName(t.name, topicNameClean));

  const place: WordPlacement | null =
    subject && moduleNameClean !== "" && topicNameClean !== ""
      ? { subject: subject.name, module: moduleNameClean, topic: topicNameClean, status: asDraft ? "draft" : "published", captionInExplanation: captionFirst }
      : null;

  const bigPictures = read ? [...read.pictures.values()].filter((p) => p.bytes.length > IMAGE_MAX_BYTES).length : 0;

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setChecked(null);
    setDone(null);
    setServerError("");
    if (!file) return;

    setBusy("reading");
    const result = await readWordFile(file);
    setBusy(null);
    if (result.ok) {
      setRead(result);
      setFileError("");
      setTopicName(suggestTopicName(file.name));
    } else {
      setRead(null);
      setFileError(result.message);
    }
  }

  // A change to where the questions go, or how, makes the last check out of date
  const changed = (action: () => void) => {
    action();
    setChecked(null);
  };

  async function runCheck() {
    if (!read || !place) return;
    setServerError("");
    setBusy("checking");
    const result = await importQuestionRows(wordRows(read.questions, place), { createMissing: true, dryRun: true });
    setBusy(null);
    if (!result.ok) return setServerError(result.message);
    setChecked({ result: result.data, problems: mergeProblems(read.problems, result.data, read.questions) });
  }

  async function runImport() {
    if (!read || !place || !checked) return;
    setServerError("");
    setBusy("importing");

    // Only the questions the check found good: their pictures are sent first, and the server checks everything again
    const skipped = new Set(checked.problems.map((p) => p.number));
    const usable = read.questions.filter((q) => !skipped.has(q.number));
    const sent = await sendWordPictures(usable, read.pictures, place.topic, setProgress);
    setProgress(null);
    if (!sent.ok) {
      setBusy(null);
      return setServerError(sent.message);
    }

    const result = await importQuestionRows(wordRows(usable, place, sent.tokens), { createMissing: true, dryRun: false });
    setBusy(null);
    if (!result.ok) return setServerError(result.message);

    // The new questions (and any new module and topic) are in the database now: load them into the panel
    reloadContent();
    setDone({
      imported: result.data.imported,
      skipped: checked.problems.length + result.data.problems.length,
      created: result.data.created,
      pictures: sent.tokens.size,
      shrunk: sent.shrunk,
    });
    setChecked(null);
    toast({ title: "Questions imported", description: `${plural(result.data.imported, "question")} added to the question bank.` });
  }

  function startOver() {
    setRead(null);
    setChecked(null);
    setDone(null);
    setServerError("");
    setFileError("");
    if (fileInput.current) fileInput.current.value = "";
  }

  const problems = checked?.problems ?? [];
  const placementReady = place !== null;

  return (
    <>
      <Link href="/questions" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to question bank
      </Link>
      <PageHeader
        title="Import from Word"
        description="Add the questions of a Word (.docx) file, with their pictures. Check the file first: nothing is saved until you press Import."
        actions={<GalleryButton />}
      />

      <div className="max-w-4xl space-y-6">
        <Card>
          <CardHeader title="1. Choose your Word file" description="One file can hold up to 2000 questions and be up to 25 MB." />
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInput}
                type="file"
                accept=".docx"
                onChange={(event) => void onFile(event)}
                aria-label="Choose a Word file"
                className="block w-full max-w-md cursor-pointer text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-indigo-700 hover:file:bg-indigo-100"
              />
              {busy === "reading" ? <span role="status" className="text-sm text-slate-500">Reading the file…</span> : null}
            </div>

            {fileError ? (
              <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {fileError}
              </p>
            ) : null}

            {read ? (
              <div className="space-y-3">
                <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <FileText className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <strong>{read.fileName}</strong>: {plural(read.questions.length, "question")} found
                  {read.pictures.size > 0 ? (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <ImageIcon className="h-4 w-4" aria-hidden="true" /> {plural(read.pictures.size, "picture")}
                    </span>
                  ) : null}
                  .
                </p>
                {bigPictures > 0 ? (
                  <p className="text-sm text-slate-600">
                    {plural(bigPictures, "picture")} {bigPictures === 1 ? "is" : "are"} bigger than 2 MB. {bigPictures === 1 ? "It is" : "They are"} made smaller automatically when you import, so they fit the site.
                  </p>
                ) : null}
                {read.problems.length > 0 ? (
                  <div role="alert" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    <p className="flex items-center gap-2 font-medium">
                      <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                      {plural(read.problems.length, "question")} could not be read and will be skipped
                    </p>
                    <ul className="mt-2 list-disc space-y-1 pl-6">
                      {read.problems.slice(0, 20).map((p) => (
                        <li key={`${p.number}-${p.message}`}>
                          <strong>Question {p.number}:</strong> {p.message}
                        </li>
                      ))}
                    </ul>
                    {read.problems.length > 20 ? <p className="mt-2 text-xs">…and {plural(read.problems.length - 20, "more question")}.</p> : null}
                  </div>
                ) : null}
                {read.notes.length > 0 ? (
                  <ul className="list-disc space-y-1 pl-6 text-sm text-slate-600">
                    {read.notes.slice(0, 20).map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                ) : null}

                {read.questions.length > 0 ? (
                  <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">The questions found in the file</caption>
                      <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th scope="col" className="w-14 px-3 py-2 font-semibold">No.</th>
                          <th scope="col" className="px-3 py-2 font-semibold">Question</th>
                          <th scope="col" className="w-20 px-3 py-2 font-semibold">Answer</th>
                          <th scope="col" className="w-24 px-3 py-2 font-semibold">Difficulty</th>
                          <th scope="col" className="w-20 px-3 py-2 font-semibold">Picture</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {read.questions.map((q) => (
                          <QuestionLine key={q.number} question={q} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            ) : (
              <details className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
                <summary className="cursor-pointer font-medium text-slate-700">How the Word file must look</summary>
                <p className="mt-2">
                  Every question starts with a line <em>Question 1 [tags]</em> (the tags are optional; the last one may be the difficulty: Easy, Medium or High). Then come the lines{" "}
                  <em>a. Question:</em>, <em>b. Options:</em> (A to D, one per line), <em>c. Answers:</em> and <em>d. Explanation:</em>. A picture goes under the question line, with one line of caption under it.
                  Bold, italic and superscript are kept.
                </p>
                <pre className="mt-3 overflow-x-auto rounded-lg bg-white px-3 py-2 text-xs leading-relaxed text-slate-700">{EXAMPLE}</pre>
              </details>
            )}
          </CardContent>
        </Card>

        {read && read.questions.length > 0 ? (
          <Card>
            <CardHeader title="2. Where should the questions go?" description="The Word file does not say it, so choose it here. A new module or topic is created when the name is new." />
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <SelectField
                  label="Subject"
                  required
                  value={subjectId}
                  onChange={(event) => changed(() => {
                    setSubjectId(event.target.value);
                    setModuleName("");
                  })}
                  hint="The subject must already exist."
                >
                  <option value="">Choose a subject</option>
                  {subjects.items.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SelectField>
                <div>
                  <TextField
                    label="Module"
                    required
                    value={moduleName}
                    list={moduleListId}
                    disabled={!subjectId}
                    placeholder="Pick or type a name"
                    onChange={(event) => changed(() => setModuleName(event.target.value))}
                    hint={moduleNameClean === "" ? "Pick one from the list or type a new name." : knownModule ? "This module exists." : "A new module, it will be created."}
                  />
                  <datalist id={moduleListId}>
                    {subjectModules.map((m) => (
                      <option key={m.id} value={m.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <TextField
                    label="Topic"
                    required
                    value={topicName}
                    list={topicListId}
                    disabled={!subjectId}
                    onChange={(event) => changed(() => setTopicName(event.target.value))}
                    hint={topicNameClean === "" ? "The name students see." : knownTopic ? "This topic exists. The questions are added to it." : "A new topic, it will be created."}
                  />
                  <datalist id={topicListId}>
                    {moduleTopics.map((t) => (
                      <option key={t.id} value={t.name} />
                    ))}
                  </datalist>
                </div>
              </div>

              <Checkbox
                label="Save as drafts"
                description="Off: students can practise the questions at once. On: they stay hidden until you publish them."
                checked={asDraft}
                onChange={(event) => changed(() => setAsDraft(event.target.checked))}
              />
              {read.questions.some((q) => q.caption !== "") ? (
                <Checkbox
                  label="Put the picture captions at the top of the explanation"
                  description="A caption often names the answer. It is shown to the student after answering, not under the picture."
                  checked={captionFirst}
                  onChange={(event) => changed(() => setCaptionFirst(event.target.checked))}
                />
              ) : null}

              <Button onClick={() => void runCheck()} disabled={!placementReady || busy !== null} loading={busy === "checking"}>
                Check file
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {serverError ? (
          <p role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {serverError}
          </p>
        ) : null}

        {checked ? (
          <Card>
            <CardHeader title="3. Result of the check" description="Nothing has been saved yet." />
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-3 text-sm">
                <span className="inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {plural(checked.result.valid, "question")} ready to import
                </span>
                {problems.length > 0 ? (
                  <span className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-700">
                    <TriangleAlert className="h-4 w-4" aria-hidden="true" />
                    {plural(problems.length, "question")} will be skipped
                  </span>
                ) : null}
              </div>

              {checked.result.created.modules + checked.result.created.topics > 0 ? (
                <p className="text-sm text-slate-600">
                  This will also create {describeCreated(checked.result.created)}.
                </p>
              ) : null}

              {problems.length > 0 ? (
                <div>
                  <p className="mb-2 text-sm font-medium text-slate-700">Questions with a problem (the number is the one in your Word file)</p>
                  <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Questions that will be skipped</caption>
                      <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th scope="col" className="w-24 px-3 py-2 font-semibold">Question</th>
                          <th scope="col" className="px-3 py-2 font-semibold">Problem</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {problems.slice(0, SHOWN_PROBLEMS).map((problem) => (
                          <tr key={`${problem.number}-${problem.message}`}>
                            <td className="px-3 py-2 font-medium text-slate-800">{problem.number}</td>
                            <td className="px-3 py-2 text-slate-600">{problem.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {problems.length > SHOWN_PROBLEMS ? <p className="mt-2 text-xs text-slate-500">…and {plural(problems.length - SHOWN_PROBLEMS, "more question")}.</p> : null}
                </div>
              ) : null}

              {checked.result.valid > 0 ? (
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                  <Button onClick={() => void runImport()} disabled={busy !== null} loading={busy === "importing"}>
                    Import {plural(checked.result.valid, "question")}
                  </Button>
                  {busy === "importing" && progress && progress.total > 0 ? (
                    <span role="status" className="text-sm text-slate-500">
                      Sending picture {Math.min(progress.done + 1, progress.total)} of {progress.total}…
                    </span>
                  ) : null}
                  {problems.length > 0 && busy === null ? <span className="text-sm text-slate-500">The skipped questions are not imported. Fix them in the Word file and import it again: questions already added are skipped.</span> : null}
                </div>
              ) : (
                <p className="border-t border-slate-100 pt-4 text-sm text-slate-600">No question can be imported yet. Fix the problems above in your Word file, choose it again and check again.</p>
              )}
            </CardContent>
          </Card>
        ) : null}

        {done ? (
          <Card>
            <CardContent className="space-y-4">
              <p className="flex items-center gap-2 text-base font-semibold text-emerald-700">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                {plural(done.imported, "question")} imported
              </p>
              {done.pictures > 0 ? (
                <p className="text-sm text-slate-600">
                  {plural(done.pictures, "picture")} sent to the Image gallery
                  {done.shrunk > 0 ? `, ${done.shrunk} of them made smaller to fit under 2 MB` : ""}.
                </p>
              ) : null}
              {done.created.modules + done.created.topics > 0 ? (
                <p className="text-sm text-slate-600">
                  {describeCreated(done.created)} {done.created.modules + done.created.topics === 1 ? "was" : "were"} created. You can find them on the page of their subject (Subjects, then the eye button).
                  {done.created.modules > 0 ? " A new module is not free: students need a PRO plan for it until you make it free there." : ""}
                </p>
              ) : null}
              {done.skipped > 0 ? <p className="text-sm text-slate-600">{plural(done.skipped, "question")} were skipped.</p> : null}
              <div className="flex flex-wrap gap-2">
                <Link href="/questions" className={buttonStyles()}>
                  View question bank
                </Link>
                <Button variant="outline" onClick={startOver}>
                  Import another file
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <p className="text-sm text-slate-500">
          Have a spreadsheet instead? Use{" "}
          <Link href="/questions/import" className="font-medium text-indigo-600 hover:underline">
            Import from file
          </Link>{" "}
          (CSV or Excel).
        </p>
      </div>
    </>
  );
}

function QuestionLine({ question }: { question: WordQuestion }) {
  const text = plainPreview(question.question);
  return (
    <tr>
      <td className="px-3 py-2 font-medium text-slate-800">{question.number}</td>
      <td className="px-3 py-2 text-slate-600">{text.length > 110 ? `${text.slice(0, 110)}…` : text}</td>
      <td className="px-3 py-2 text-slate-600">{question.correct.join(", ")}</td>
      <td className="px-3 py-2 capitalize text-slate-600">{question.difficulty}</td>
      <td className="px-3 py-2 text-slate-600">{question.picture ? "Yes" : "–"}</td>
    </tr>
  );
}

// "1 new module and 2 new topics": only what is really created
function describeCreated(created: ImportResult["created"]): string {
  const parts: string[] = [];
  if (created.modules > 0) parts.push(plural(created.modules, "new module"));
  if (created.topics > 0) parts.push(plural(created.topics, "new topic"));
  return parts.join(" and ");
}

// The problems found in the Word file, and the ones the server reports for the rows it was sent (row 2 is the first question)
function mergeProblems(fromFile: WordProblem[], result: ImportResult, sent: WordQuestion[]): WordProblem[] {
  const fromServer = result.problems.map((p) => ({ number: sent[p.row - 2]?.number ?? 0, message: p.message }));
  return [...fromFile, ...fromServer].sort((a, b) => a.number - b.number);
}
