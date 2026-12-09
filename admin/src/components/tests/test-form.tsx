"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/common/page-header";
import { TestStatusBadge } from "@/components/common/status-badges";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-controls";
import { createTest, updateTest } from "@/lib/tests-api";
import type { MockTest, NegativeRatio, TestKind } from "@/types";

// Numbers are kept as text, because that is what a text box holds; they become numbers when saving
interface Values {
  title: string;
  description: string;
  kind: TestKind;
  durationMinutes: string;
  marksPerQuestion: string;
  negativeRatio: NegativeRatio;
  // YYYY-MM-DDTHH:mm, as given by <input type="datetime-local">
  startAt: string;
  endAt: string;
  timeZone: string;
}

const DEFAULT_TIME_ZONE = "Asia/Kolkata";

const TIME_ZONES: { value: string; label: string }[] = [
  { value: "Asia/Kolkata", label: "India Standard Time (IST, UTC+05:30)" },
  { value: "UTC", label: "Coordinated Universal Time (UTC+00:00)" },
  { value: "Asia/Dubai", label: "Gulf Standard Time (GST, UTC+04:00)" },
  { value: "Asia/Singapore", label: "Singapore Time (SGT, UTC+08:00)" },
  { value: "Europe/London", label: "UK Time (London, GMT/BST)" },
  { value: "America/New_York", label: "US Eastern Time (ET)" },
];

type Errors = Partial<Record<keyof Values, string>>;

const emptyValues: Values = {
  title: "",
  description: "",
  kind: "grand",
  durationMinutes: "180",
  marksPerQuestion: "4",
  negativeRatio: "1/3",
  startAt: "",
  endAt: "",
  timeZone: DEFAULT_TIME_ZONE,
};

// Marks taken off for one wrong answer, to 2 decimals: 4 marks at 1/3 is 1.33, at 1/4 is 1
const negativeText = (marks: number, ratio: NegativeRatio) => String(Math.round((marks / (ratio === "1/3" ? 3 : 4)) * 100) / 100);

const isPositive = (text: string) => Number.isFinite(Number(text)) && Number(text) > 0;

function validate(values: Values): Errors {
  const errors: Errors = {};
  if (!values.title.trim()) errors.title = "Give the test a title.";
  if (!isPositive(values.durationMinutes) || !Number.isInteger(Number(values.durationMinutes))) {
    errors.durationMinutes = "Enter the duration in whole minutes.";
  }
  if (!isPositive(values.marksPerQuestion)) errors.marksPerQuestion = "Enter the marks for each question.";
  if (!values.startAt) errors.startAt = "Choose when the test starts.";
  if (!values.endAt) errors.endAt = "Choose when the test ends.";
  else if (values.startAt && values.endAt <= values.startAt) errors.endAt = "The end must be after the start.";
  return errors;
}

// Making a test is one form: its basics. The questions are added afterwards, from the "Questions" button
// of the test in the list.
export function TestForm({ test }: { test?: MockTest }) {
  const router = useRouter();
  const toast = useToast();
  const { tests } = useAdminStore();

  const [values, setValues] = useState<Values>(
    test
      ? {
          title: test.title,
          description: test.description,
          kind: test.kind,
          durationMinutes: String(test.durationMinutes),
          marksPerQuestion: String(test.marksPerQuestion),
          negativeRatio: test.negativeRatio,
          startAt: test.startAt,
          endAt: test.endAt,
          timeZone: test.timeZone ?? DEFAULT_TIME_ZONE,
        }
      : emptyValues,
  );
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  function set<K extends keyof Values>(key: K, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const fields = {
      title: values.title.trim(),
      description: values.description.trim(),
      kind: values.kind,
      durationMinutes: Number(values.durationMinutes),
      marksPerQuestion: Number(values.marksPerQuestion),
      negativeRatio: values.negativeRatio,
      startAt: values.startAt,
      endAt: values.endAt,
      timeZone: values.timeZone,
    };

    setSaving(true);
    const result = test ? await updateTest(test.id, fields) : await createTest(fields);
    setSaving(false);
    if (!result.ok) {
      toast({ title: "The test was not saved", description: result.message, tone: "error" });
      return;
    }

    if (test) tests.update(test.id, result.data);
    else tests.add(result.data);

    toast({
      title: test ? "Test saved" : "Test created",
      description: test ? `${result.data.title} was saved.` : `${result.data.title} is a draft. Use its Questions button to add the questions.`,
    });
    router.push("/tests");
  }

  const editing = test !== undefined;

  return (
    <>
      <Link href="/tests" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to tests
      </Link>
      <PageHeader
        title={editing ? "Edit test" : "Create test"}
        description={
          editing
            ? "Change the test's details. Its questions are changed from the Questions button in the list."
            : "Fill in the details. You add the questions afterwards, from the Questions button in the list."
        }
      />

      <form onSubmit={onSubmit} noValidate>
        <Card>
          <CardContent className="space-y-5 sm:p-6">
            {editing ? (
              <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                Status: <TestStatusBadge status={test.status} />
                <span className="text-slate-500">Publish or unpublish the test from the list.</span>
              </p>
            ) : null}

            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                label="Test title"
                required
                value={values.title}
                onChange={(e) => set("title", e.target.value)}
                error={errors.title}
                placeholder="e.g. Grand Test 6"
              />
              <SelectField label="Test type" value={values.kind} onChange={(e) => set("kind", e.target.value as TestKind)} hint="The tab of the student Test Series it shows in.">
                <option value="grand">Grand Test</option>
                <option value="mini">Mini Test</option>
                <option value="subject">Subject Test</option>
              </SelectField>
              <TextAreaField
                label="Description"
                rows={3}
                value={values.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="What the test covers, and any instructions for students"
                wrapperClassName="sm:col-span-2"
              />
              <TextField
                label="Duration (minutes)"
                required
                type="number"
                min={1}
                value={values.durationMinutes}
                onChange={(e) => set("durationMinutes", e.target.value)}
                error={errors.durationMinutes}
                disabled={test !== undefined && test.sectionCount > 0}
                hint={test !== undefined && test.sectionCount > 0 ? "This test has parts: its duration is the total of the parts. Change it in the Questions screen." : undefined}
              />
              <TextField
                label="Marks per question"
                required
                type="number"
                min={0}
                step="any"
                value={values.marksPerQuestion}
                onChange={(e) => set("marksPerQuestion", e.target.value)}
                error={errors.marksPerQuestion}
                hint="Total marks = marks per question × number of questions."
              />
              <SelectField
                label="Negative marking"
                value={values.negativeRatio}
                onChange={(e) => set("negativeRatio", e.target.value as NegativeRatio)}
                hint={
                  isPositive(values.marksPerQuestion)
                    ? `A wrong answer takes off ${negativeText(Number(values.marksPerQuestion), values.negativeRatio)} marks.`
                    : "A wrong answer takes off this share of the marks of a right answer."
                }
              >
                <option value="1/3">1/3 of the marks</option>
                <option value="1/4">1/4 of the marks</option>
              </SelectField>
              <SelectField
                label="Time zone"
                value={values.timeZone}
                onChange={(e) => set("timeZone", e.target.value)}
                hint="Start and end times are evaluated in this time zone."
              >
                {TIME_ZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
                {!TIME_ZONES.some((tz) => tz.value === values.timeZone) ? (
                  <option value={values.timeZone}>{values.timeZone}</option>
                ) : null}
              </SelectField>
              <TextField
                label="Start date and time"
                required
                type="datetime-local"
                value={values.startAt}
                onChange={(e) => set("startAt", e.target.value)}
                error={errors.startAt}
              />
              <TextField
                label="End date and time"
                required
                type="datetime-local"
                value={values.endAt}
                onChange={(e) => set("endAt", e.target.value)}
                error={errors.endAt}
              />
            </div>
          </CardContent>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-4 sm:px-6">
            <Link href="/tests" className={buttonStyles({ variant: "outline" })}>
              Cancel
            </Link>
            <Button type="submit" loading={saving}>
              {editing ? "Save changes" : "Create test"}
            </Button>
          </div>
        </Card>
      </form>
    </>
  );
}
