import type { NextFunction, Request, Response } from "express";
import { lookupBeforeChange, plainLabel, recordActivity, type ActivityAction, type ActivityEntity } from "../services/admin-activity.service";

// Writes the activity log: after every change an admin makes in the panel that worked, one line says who did what to what.
// It sits behind requireAdmin, so the admin is known. It only watches: a failure here never changes the answer of the request.
// Passwords and the other things that were typed are never read into the log, only the names of the fields that were changed.

interface Target {
  entity: ActivityEntity;
  id: number | null;
  // For a question or part of a test: the test it belongs to
  testId?: number;
  action?: ActivityAction;
  // Set for what the admin does to their own account
  own?: string;
}

const toId = (value: string | undefined) => (value === undefined ? null : Number(value));

// Which change a request is: from the way and the address. Anything not listed (reads, picture uploads) is not logged.
export function targetOf(method: string, path: string): Target | null {
  const at = (re: RegExp) => re.exec(path);
  let m: RegExpExecArray | null;
  if ((m = at(/^\/subjects(?:\/(\d+))?$/))) return { entity: "subject", id: toId(m[1]) };
  if ((m = at(/^\/modules(?:\/(\d+))?$/))) return { entity: "module", id: toId(m[1]) };
  if ((m = at(/^\/topics(?:\/(\d+))?$/))) return { entity: "topic", id: toId(m[1]) };
  if (at(/^\/questions\/import$/)) return { entity: "question", id: null, action: "imported" };
  if ((m = at(/^\/questions(?:\/(\d+))?$/))) return { entity: "question", id: toId(m[1]) };
  if ((m = at(/^\/tests\/(\d+)\/questions-order$/))) return { entity: "test", id: toId(m[1]), action: "reordered" };
  if ((m = at(/^\/tests\/(\d+)\/sections-order$/))) return { entity: "test", id: toId(m[1]), action: "reordered" };
  if ((m = at(/^\/tests\/(\d+)\/questions(?:\/(\d+))?$/))) return { entity: "test question", id: toId(m[2]), testId: Number(m[1]) };
  if ((m = at(/^\/tests\/(\d+)\/sections(?:\/(\d+))?$/))) return { entity: "test part", id: toId(m[2]), testId: Number(m[1]) };
  if ((m = at(/^\/tests(?:\/(\d+))?$/))) return { entity: "test", id: toId(m[1]) };
  if ((m = at(/^\/plans(?:\/(\d+))?$/))) return { entity: "plan", id: toId(m[1]) };
  if ((m = at(/^\/students\/(\d+)$/))) return { entity: "student", id: toId(m[1]) };
  if (method === "POST" && at(/^\/admins$/)) return { entity: "admin", id: null };
  if (method === "PATCH" && at(/^\/profile$/)) return { entity: "admin", id: null, action: "updated", own: "own profile" };
  if (method === "POST" && at(/^\/change-password$/)) return { entity: "admin", id: null, action: "updated", own: "changed own password" };
  if (method === "POST" && at(/^\/logout-all$/)) return { entity: "admin", id: null, action: "updated", own: "signed out of all devices" };
  return null;
}

const DEFAULT_ACTION: Record<string, ActivityAction> = { POST: "created", PUT: "updated", PATCH: "updated", DELETE: "deleted" };

// Names of the fields in a request, without anything that could be a secret
const SECRET_FIELD = /pass|secret|token|otp|hash|key/i;
function fieldNames(body: Record<string, unknown>): string[] {
  return Object.keys(body).filter((key) => key !== "status" && !SECRET_FIELD.test(key));
}

// The thing the answer is about (the first object in its data: the subject, the test ...), when the answer has one
function subjectOfReply(reply: unknown): { label: string; id: number | null; status: string | null; added: number | null } {
  const data = (reply as { data?: unknown } | undefined)?.data;
  const none = { label: "", id: null, status: null, added: null };
  if (typeof data !== "object" || data === null) return none;
  const record = data as Record<string, unknown>;
  const added = typeof record.added === "number" ? record.added : null;
  for (const value of Object.values(record)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const thing = value as Record<string, unknown>;
    const text = [thing.title, thing.name, thing.text].find((candidate) => typeof candidate === "string" && candidate.trim() !== "");
    const rawId = thing.id;
    const id = typeof rawId === "number" ? rawId : typeof rawId === "string" && /^\d+$/.test(rawId) ? Number(rawId) : null;
    return { label: typeof text === "string" ? plainLabel(text) : "", id, status: typeof thing.status === "string" ? thing.status : null, added };
  }
  return { ...none, added };
}

export async function logAdminActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
  const method = req.method;
  const target = method in DEFAULT_ACTION ? targetOf(method, req.path) : null;
  if (!target) {
    next();
    return;
  }

  // Read before the change, so a deleted or renamed thing still has its old name and its old status
  let before = { label: "", status: null as string | null };
  let testTitle = "";
  try {
    if (target.id !== null && !target.own) before = await lookupBeforeChange(target.entity, target.id);
    if (target.testId !== undefined) testTitle = (await lookupBeforeChange("test", target.testId)).label;
  } catch {
    // The log is not worth stopping a change for
  }

  let reply: unknown;
  const sendJson = res.json.bind(res);
  res.json = ((body?: unknown) => {
    reply = body;
    return sendJson(body);
  }) as Response["json"];
  const body = typeof req.body === "object" && req.body !== null && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {};

  res.on("finish", () => {
    if (res.statusCode >= 400) return;
    const admin = res.locals.admin as { id: number; name: string; email: string } | undefined;
    if (!admin) return;

    const after = subjectOfReply(reply);
    let action = target.action ?? DEFAULT_ACTION[method];
    const details: string[] = [];

    // A test that goes from draft to published (or back) is "published" or "unpublished". Only a real change counts: a form that
    // sends the status it already had is just a change.
    if (before.status !== null && after.status !== null && before.status !== after.status) {
      if (target.entity === "test" && after.status === "published") action = "published";
      else if (target.entity === "test" && after.status === "draft") action = "unpublished";
      else details.push(`status: ${before.status} to ${after.status}`);
    }
    if (target.own) details.push(target.own);
    else if (action === "updated") {
      const fields = fieldNames(body);
      if (fields.length > 0) details.push(`fields: ${fields.slice(0, 8).join(", ")}${fields.length > 8 ? ", ..." : ""}`);
    }
    if (action === "imported" && typeof (reply as { message?: unknown } | undefined)?.message === "string") details.push(String((reply as { message: string }).message));
    if (target.entity === "test question" && target.id === null && after.added !== null) details.push(`added ${after.added} ${after.added === 1 ? "question" : "questions"}`);
    if (target.entity === "test part" && target.id === null) details.push("added a part");

    // The name: the one in the answer (a new name after a rename), else the one it had before. A question or part of a test is
    // named after its test when it is new.
    const label = target.own ? admin.name : target.testId !== undefined && target.id === null ? testTitle : after.label || before.label;
    const entityId = target.id ?? after.id ?? target.testId ?? null;

    void recordActivity({
      adminId: admin.id,
      adminName: admin.name,
      adminEmail: admin.email,
      action,
      entity: target.entity,
      entityId: target.own ? admin.id : entityId,
      label,
      details: details.join("; "),
    }).catch((error: unknown) => {
      // Only the kind of failure: the log of a server is not the place for names
      console.error("Activity log could not be written:", (error as { code?: string }).code ?? "error");
    });
  });
  next();
}
