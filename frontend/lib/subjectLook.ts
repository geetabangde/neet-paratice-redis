// How a subject or topic looks (picture and card colour). The database holds names and counts only,
// so the pictures and colours of the subjects that were designed come from data/dashboard.ts, found by
// the subject's slug. Any other subject gets a letter badge and a colour picked from the list below.

import { dashboardSubjects, subjectModules, subjectTopics } from "@/data/dashboard";

// Written out in full so Tailwind can find the class names
const FALLBACK_TONES = [
  "bg-[#ffe6e6]",
  "bg-[#ece8ff]",
  "bg-[#e6eeff]",
  "bg-[#dcfbea]",
  "bg-[#fff3df]",
  "bg-[#fdeaff]",
  "bg-[#d9f8fc]",
];

export function subjectLook(slug: string, id: number): { icon: string | null; toneClass: string } {
  const designed = dashboardSubjects.find((subject) => subject.slug === slug);
  return {
    icon: designed?.icon ?? null,
    toneClass: designed?.toneClass ?? FALLBACK_TONES[id % FALLBACK_TONES.length],
  };
}

// "Enzymes" and "Enzymes and Porphyrins" are the same topic to a reader: names are compared without case, spaces or punctuation,
// and one may contain the other. Very short names must match exactly, so "Lipids" does not match everything with "lip" in it.
const squash = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
function sameName(a: string, b: string): boolean {
  const x = squash(a);
  const y = squash(b);
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 5 && long.includes(short);
}

// The picture that stands for a whole subject (the one on its card), or null for a subject that was not designed
const subjectPicture = (slug: string): string | null => {
  const icon = dashboardSubjects.find((subject) => subject.slug === slug)?.icon;
  return icon ? `/subjects/${icon}.png` : null;
};

// The picture of a topic: the designed one when there is one (some Biochemistry topics), otherwise the picture of its subject,
// so no topic card is left with only a letter. imageSrc is a full path; image is a name in public/topics.
export function topicLook(subjectSlug: string, topicName: string): { image?: string; imageSrc?: string; fullBleed?: boolean } {
  const designed = subjectTopics[subjectSlug]?.find((topic) => sameName(topic.name, topicName));
  if (designed) return { image: designed.image, fullBleed: designed.fullBleed };
  const fallback = subjectPicture(subjectSlug);
  return fallback ? { imageSrc: fallback } : {};
}

// The picture of a module: the designed one when its name matches (public/modules), otherwise the picture of its subject.
// Null when there is nothing to show (a subject that was not designed).
export function moduleLook(subjectSlug: string, moduleName: string): { src: string | null } {
  const designed = subjectModules[subjectSlug]?.find((module) => sameName(module.title, moduleName));
  return { src: designed ? `/modules/${designed.image}.png` : subjectPicture(subjectSlug) };
}
