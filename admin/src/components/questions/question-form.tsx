"use client";

import { ArrowLeft, Save, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/common/page-header";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox, SelectField, TextField } from "@/components/ui/form-controls";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { OptionImagePicker } from "@/components/ui/option-image-picker";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/cn";
import { createQuestion, updateQuestion } from "@/lib/questions-api";
import { isBlank, plainText } from "@/lib/rich-text";
import type { Difficulty, OptionKey, Question, QuestionStatus, QuestionType } from "@/types";
import { imageUrl, uploadQuestionImage } from "@/lib/images-api";
import { ImageUpload, type ChosenImage } from "./image-upload";

const OPTION_KEYS: OptionKey[] = ["A", "B", "C", "D"];
const TEXT_LIMIT = 1000;

interface FormErrors {
  subjectId?: string;
  moduleId?: string;
  topicId?: string;
  text?: string;
  options: Partial<Record<OptionKey, string>>;
  correct?: string;
  explanation?: string;
}

interface FormValues {
  subjectId: string;
  // Only used to pick the topic: a question is saved with its topic, and the topic knows its module
  moduleId: string;
  topicId: string;
  text: string;
  difficulty: Difficulty;
  type: QuestionType;
  options: Record<OptionKey, string>;
  correct: OptionKey[];
  explanation: string;
  reference: string;
}

const emptyValues: FormValues = {
  subjectId: "",
  moduleId: "",
  topicId: "",
  text: "",
  difficulty: "medium",
  type: "single",
  options: { A: "", B: "", C: "", D: "" },
  correct: [],
  explanation: "",
  reference: "",
};

// A draft only needs the question text. A published question must be complete.
function validate(values: FormValues, mode: QuestionStatus): FormErrors {
  const errors: FormErrors = { options: {} };

  if (isBlank(values.text)) errors.text = "Write the question text.";
  else if (plainText(values.text).length > TEXT_LIMIT) errors.text = `The question text must be ${TEXT_LIMIT} characters or fewer.`;
  if (mode === "draft") return errors;

  if (!values.subjectId) errors.subjectId = "Choose a subject.";
  if (!values.moduleId) errors.moduleId = "Choose a module.";
  if (!values.topicId) errors.topicId = "Choose a topic.";
  for (const key of OPTION_KEYS) {
    if (isBlank(values.options[key])) errors.options[key] = `Write option ${key}.`;
  }
  if (values.correct.length === 0) errors.correct = "Mark the correct answer.";
  else if (values.type === "multiple" && values.correct.length < 2) errors.correct = "A multiple correct question needs at least two correct options.";
  if (isBlank(values.explanation)) errors.explanation = "Write the explanation students will see.";
  return errors;
}

const hasErrors = (errors: FormErrors) =>
  Object.entries(errors).some(([key, value]) => (key === "options" ? Object.keys(value).length > 0 : Boolean(value)));

interface QuestionFormProps {
  // The question being edited. Leave out to add a new one.
  question?: Question;
  initialSubjectId?: string;
  initialModuleId?: string;
  initialTopicId?: string;
  returnUrl?: string;
}

export function QuestionForm({
  question,
  initialSubjectId,
  initialModuleId,
  initialTopicId,
  returnUrl,
}: QuestionFormProps) {
  const router = useRouter();
  const toast = useToast();
  const { refreshQuestionCounts, subjects, modules, topics } = useAdminStore();

  const [values, setValues] = useState<FormValues>(() => {
    if (question) {
      return {
        subjectId: question.subjectId,
        moduleId: topics.items.find((topic) => topic.id === question.topicId)?.moduleId ?? "",
        topicId: question.topicId,
        text: question.text,
        difficulty: question.difficulty,
        type: question.type,
        options: { ...question.options },
        correct: [...question.correct],
        explanation: question.explanation,
        reference: question.reference,
      };
    }
    const topic = initialTopicId ? topics.items.find((t) => t.id === initialTopicId) : undefined;
    const resolvedModuleId = initialModuleId || topic?.moduleId || "";
    const initialModule = resolvedModuleId ? modules.items.find((m) => m.id === resolvedModuleId) : undefined;
    const resolvedSubjectId = initialSubjectId || topic?.subjectId || initialModule?.subjectId || "";
    return {
      ...emptyValues,
      subjectId: resolvedSubjectId,
      moduleId: resolvedModuleId,
      topicId: initialTopicId || "",
    };
  });

  // A new question opened from a subject, module or topic starts with that choice filled in. The lists may arrive after the
  // form opens, so the choice is worked out again whenever they (or the address) change. This is done while rendering, not in
  // an effect: React allows setting state this way when it is guarded, and it avoids an extra render pass.
  const [syncedWith, setSyncedWith] = useState({ topicItems: topics.items, moduleItems: modules.items, initialSubjectId, initialModuleId, initialTopicId });
  if (
    syncedWith.topicItems !== topics.items ||
    syncedWith.moduleItems !== modules.items ||
    syncedWith.initialSubjectId !== initialSubjectId ||
    syncedWith.initialModuleId !== initialModuleId ||
    syncedWith.initialTopicId !== initialTopicId
  ) {
    setSyncedWith({ topicItems: topics.items, moduleItems: modules.items, initialSubjectId, initialModuleId, initialTopicId });
    if (!question && (initialSubjectId || initialModuleId || initialTopicId)) {
      setValues((prev) => {
        if (prev.text || (prev.subjectId && prev.topicId)) return prev;
        const topic = initialTopicId ? topics.items.find((t) => t.id === initialTopicId) : undefined;
        const resolvedModuleId = initialModuleId || topic?.moduleId || prev.moduleId;
        const initialModule = resolvedModuleId ? modules.items.find((m) => m.id === resolvedModuleId) : undefined;
        const resolvedSubjectId = initialSubjectId || topic?.subjectId || initialModule?.subjectId || prev.subjectId;
        return {
          ...prev,
          subjectId: resolvedSubjectId || prev.subjectId,
          moduleId: resolvedModuleId || prev.moduleId,
          topicId: initialTopicId || prev.topicId,
        };
      });
    }
  }
  const [image, setImage] = useState<ChosenImage | null>(
    question?.imageToken ? { name: question.imageName || "Question image", previewUrl: imageUrl(question.imageToken), token: question.imageToken } : null,
  );
  const [imageError, setImageError] = useState<string>();
  const [errors, setErrors] = useState<FormErrors>({ options: {} });
  const [saving, setSaving] = useState<QuestionStatus | null>(null);

  const moduleOptions = modules.items.filter((module) => module.subjectId === values.subjectId);
  const topicOptions = topics.items.filter((topic) => topic.moduleId === values.moduleId);

  function set<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function changeType(type: QuestionType) {
    // Going back to "single" keeps only the first chosen answer
    setValues((prev) => ({ ...prev, type, correct: type === "single" ? prev.correct.slice(0, 1) : prev.correct }));
  }

  function toggleCorrect(key: OptionKey) {
    setValues((prev) => {
      if (prev.type === "single") return { ...prev, correct: [key] };
      const has = prev.correct.includes(key);
      return { ...prev, correct: (has ? prev.correct.filter((k) => k !== key) : [...prev.correct, key]).sort() };
    });
    setErrors((prev) => ({ ...prev, correct: undefined }));
  }

  async function save(mode: QuestionStatus) {
    const found = validate(values, mode);
    setErrors(found);
    if (hasErrors(found)) {
      toast({
        title: mode === "published" ? "Fix the highlighted fields" : "Write the question text first",
        description: "The question was not saved.",
        tone: "error",
      });
      return;
    }

    // A picture chosen just now is uploaded first: the question then keeps its token
    let imageToken = image?.token ?? null;
    if (image?.file) {
      setSaving(mode);
      const uploaded = await uploadQuestionImage(image.file);
      if (!uploaded.ok) {
        setSaving(null);
        setImageError(uploaded.message);
        toast({ title: "The image was not uploaded", description: uploaded.message, tone: "error" });
        return;
      }
      imageToken = uploaded.data.token;
    }

    const fields = {
      subjectId: values.subjectId,
      topicId: values.topicId,
      text: values.text.trim(),
      difficulty: values.difficulty,
      type: values.type,
      options: { A: values.options.A.trim(), B: values.options.B.trim(), C: values.options.C.trim(), D: values.options.D.trim() },
      correct: values.correct,
      explanation: values.explanation.trim(),
      reference: values.reference.trim(),
      imageName: image?.name ?? "",
      imageToken,
      status: mode,
    };

    setSaving(mode);
    const result = question ? await updateQuestion(question.id, fields) : await createQuestion(fields);
    setSaving(null);
    if (!result.ok) {
      toast({ title: "The question was not saved", description: result.message, tone: "error" });
      return;
    }

    // The Question Bank page asks the server for its list when it opens. The counts on the dashboard and the subject pages are read again here.
    refreshQuestionCounts();

    toast({
      title: mode === "published" ? "Question published" : "Draft saved",
      description: `${result.data.id} was saved.`,
    });
    const backHref = returnUrl || (initialSubjectId ? `/subjects/${initialSubjectId}` : "/questions");
    router.push(backHref);
  }

  const editing = question !== undefined;
  const backHref = returnUrl || (initialSubjectId ? `/subjects/${initialSubjectId}` : "/questions");
  const subjectName = initialSubjectId ? subjects.items.find((s) => s.id === initialSubjectId)?.name : undefined;

  return (
    <>
      <Link href={backHref} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {subjectName ? `Back to ${subjectName}` : "Back to question bank"}
      </Link>
      <PageHeader
        title={editing ? "Edit question" : "Add question"}
        description={editing ? `Editing ${question.id}` : "Write the question, its four options and the explanation."}
      />

      <form onSubmit={(event) => event.preventDefault()} noValidate>
        <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader title="Question" description="What students will read" />
              <CardContent className="space-y-5">
                <div>
                  <RichTextEditor
                    label="Question text"
                    required
                    minHeightClass="min-h-[8rem]"
                    value={values.text}
                    onChange={(html) => {
                      set("text", html);
                      setErrors((prev) => ({ ...prev, text: undefined }));
                    }}
                    error={errors.text}
                    placeholder="Write the question here…"
                    hint="Use the bar for bold, lists, tables, links and pictures. A picture can also be pasted or dropped in."
                  />
                  <p className="mt-1 text-right text-xs text-slate-400">
                    {plainText(values.text).length}/{TEXT_LIMIT}
                  </p>
                </div>
                <div>
                  <p className="mb-1.5 text-sm font-medium text-slate-700">Question image</p>
                  <ImageUpload value={image} onChange={setImage} error={imageError} onError={setImageError} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                title="Options and correct answer"
                description={
                  values.type === "single"
                    ? "Select one correct option. Use the image icon in any option (or paste/drop) to add a picture."
                    : "Select every correct option (at least two). Use the image icon in any option (or paste/drop) to add a picture."
                }
              />
              <CardContent className="space-y-4">
                {OPTION_KEYS.map((key) => {
                  const correct = values.correct.includes(key);
                  return (
                    <div
                      key={key}
                      className={cn(
                        "flex items-start gap-3 rounded-xl border p-3 transition-colors",
                        correct ? "border-emerald-300 bg-emerald-50/50" : "border-slate-200",
                      )}
                    >
                      <span className="mt-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-sm font-semibold text-slate-600">
                        {key}
                      </span>
                      <div className="min-w-0 flex-1">
                        <RichTextEditor
                          compact
                          label={`Option ${key}`}
                          required
                          value={values.options[key]}
                          onChange={(html) => {
                            setValues((prev) => ({ ...prev, options: { ...prev.options, [key]: html } }));
                            setErrors((prev) => ({ ...prev, options: { ...prev.options, [key]: undefined } }));
                          }}
                          error={errors.options[key]}
                          placeholder={`Text for option ${key}`}
                        />
                        <OptionImagePicker
                          optionKey={key}
                          value={values.options[key]}
                          onChange={(html) => {
                            setValues((prev) => ({ ...prev, options: { ...prev.options, [key]: html } }));
                            setErrors((prev) => ({ ...prev, options: { ...prev.options, [key]: undefined } }));
                          }}
                        />
                      </div>
                      <div className="mt-8 shrink-0">
                        <Checkbox
                          kind={values.type === "single" ? "radio" : "checkbox"}
                          name="correct-answer"
                          label="Correct"
                          checked={correct}
                          onChange={() => toggleCorrect(key)}
                        />
                      </div>
                    </div>
                  );
                })}
                {errors.correct ? (
                  <p role="alert" className="text-xs font-medium text-red-600">
                    {errors.correct}
                  </p>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader title="Explanation" description="Shown to students after they answer" />
              <CardContent className="space-y-5">
                <RichTextEditor
                  label="Detailed explanation"
                  required
                  value={values.explanation}
                  onChange={(html) => {
                    set("explanation", html);
                    setErrors((prev) => ({ ...prev, explanation: undefined }));
                  }}
                  error={errors.explanation}
                  placeholder="Explain why the correct option is right and the others are wrong…"
                  hint="Use the bar for bold, lists, tables, links and pictures."
                />
                <TextField
                  label="Reference / source"
                  value={values.reference}
                  onChange={(e) => set("reference", e.target.value)}
                  placeholder="e.g. Textbook name, chapter and page"
                />
              </CardContent>
            </Card>
          </div>

          {/* Right column */}
          <div className="space-y-6">
            <Card>
              <CardHeader title="Classification" />
              <CardContent className="space-y-5">
                <SelectField
                  label="Subject"
                  required
                  value={values.subjectId}
                  onChange={(e) => {
                    // A module belongs to one subject and a topic to one module, so changing the subject clears both
                    setValues((prev) => ({ ...prev, subjectId: e.target.value, moduleId: "", topicId: "" }));
                    setErrors((prev) => ({ ...prev, subjectId: undefined }));
                  }}
                  error={errors.subjectId}
                >
                  <option value="">Choose a subject</option>
                  {subjects.items.map((subject) => (
                    <option key={subject.id} value={subject.id}>
                      {subject.name}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="Module"
                  required
                  value={values.moduleId}
                  disabled={!values.subjectId}
                  onChange={(e) => {
                    // A topic belongs to one module, so changing the module clears the topic
                    setValues((prev) => ({ ...prev, moduleId: e.target.value, topicId: "" }));
                    setErrors((prev) => ({ ...prev, moduleId: undefined }));
                  }}
                  error={errors.moduleId}
                  hint={values.subjectId ? undefined : "Choose a subject first."}
                >
                  <option value="">Choose a module</option>
                  {moduleOptions.map((module) => (
                    <option key={module.id} value={module.id}>
                      {module.name}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="Topic"
                  required
                  value={values.topicId}
                  disabled={!values.moduleId}
                  onChange={(e) => {
                    set("topicId", e.target.value);
                    setErrors((prev) => ({ ...prev, topicId: undefined }));
                  }}
                  error={errors.topicId}
                  hint={values.moduleId ? undefined : "Choose a module first."}
                >
                  <option value="">Choose a topic</option>
                  {topicOptions.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.name}
                    </option>
                  ))}
                </SelectField>

                <div>
                  <p className="mb-1.5 text-sm font-medium text-slate-700" id="difficulty-label">
                    Difficulty
                  </p>
                  <Segmented
                    ariaLabel="Difficulty"
                    value={values.difficulty}
                    onChange={(value) => set("difficulty", value)}
                    options={[
                      { value: "easy", label: "Easy" },
                      { value: "medium", label: "Medium" },
                      { value: "hard", label: "Hard" },
                    ]}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-sm font-medium text-slate-700">Question type</p>
                  <Segmented
                    ariaLabel="Question type"
                    value={values.type}
                    onChange={changeType}
                    options={[
                      { value: "single", label: "Single correct" },
                      { value: "multiple", label: "Multiple correct" },
                    ]}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-3">
                <p className="text-sm text-slate-500">
                  {editing && question.status === "published"
                    ? "This question is published. Saving as a draft will hide it from students."
                    : "Save a draft to finish later, or publish when the question is complete."}
                </p>
                <Button
                  className="w-full"
                  leftIcon={<Send className="h-4 w-4" />}
                  loading={saving === "published"}
                  disabled={saving !== null}
                  onClick={() => void save("published")}
                >
                  Publish question
                </Button>
                <Button
                  className="w-full"
                  variant="outline"
                  leftIcon={<Save className="h-4 w-4" />}
                  loading={saving === "draft"}
                  disabled={saving !== null}
                  onClick={() => void save("draft")}
                >
                  Save draft
                </Button>
                <Link href="/questions" className={buttonStyles({ variant: "ghost", className: "w-full" })}>
                  Cancel
                </Link>
              </CardContent>
            </Card>
          </div>
        </div>
      </form>
    </>
  );
}
