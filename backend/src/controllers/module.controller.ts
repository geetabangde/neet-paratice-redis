import type { Request, Response } from "express";
import {
  createModule,
  deleteModule,
  getModule,
  isDuplicateModule,
  isMissingSubjectForModule,
  listModules,
  updateModule,
  type ModuleStatus,
} from "../services/module.service";
import { imageExists, isImageToken } from "../services/image.service";

// "12" or 12 -> 12; anything else -> null
function toId(raw: unknown): number | null {
  const id = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

function readName(data: Record<string, unknown>): Checked<string> {
  if (typeof data.name !== "string" || data.name.trim() === "") return { ok: false, message: "Enter the module name" };
  if (data.name.trim().length > 150) return { ok: false, message: "Module name must be 150 characters or fewer" };
  return { ok: true, value: data.name.trim() };
}

function readStatus(data: Record<string, unknown>): Checked<ModuleStatus | undefined> {
  if (data.status === undefined) return { ok: true, value: undefined };
  if (data.status !== "active" && data.status !== "inactive") return { ok: false, message: "Status must be active or inactive" };
  return { ok: true, value: data.status };
}

// The picture of a module: imageToken (from POST /api/admin/images) and the file name. Not sent = no change. null or "" = remove the picture.
type ImageFields = { imageToken: string | null; imageName: string };
async function readImage(data: Record<string, unknown>): Promise<Checked<ImageFields | undefined>> {
  if (data.imageToken === undefined) return { ok: true, value: undefined };
  if (data.imageToken === null || data.imageToken === "") return { ok: true, value: { imageToken: null, imageName: "" } };
  if (!isImageToken(data.imageToken)) return { ok: false, message: "The image is not valid. Upload it again." };
  if (!(await imageExists(data.imageToken))) return { ok: false, message: "The image was not found. Upload it again." };
  const imageName = typeof data.imageName === "string" ? data.imageName.trim().slice(0, 255) : "";
  return { ok: true, value: { imageToken: data.imageToken, imageName } };
}

// isFree: true or false. Not sent = no change.
function readIsFree(data: Record<string, unknown>): Checked<boolean | undefined> {
  if (data.isFree === undefined) return { ok: true, value: undefined };
  if (typeof data.isFree !== "boolean") return { ok: false, message: "isFree must be true or false" };
  return { ok: true, value: data.isFree };
}

function bodyOf(req: Request): Record<string, unknown> | null {
  return typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : null;
}

const NOT_FOUND = { success: false, message: "Module not found" };
const DUPLICATE = { success: false, message: "This subject already has a module with this name" };
const FAILED = { success: false, message: "Something went wrong" };

// GET /api/admin/modules  or  /api/admin/modules?subjectId=3
export async function listModulesHandler(req: Request, res: Response): Promise<void> {
  const raw = req.query.subjectId;
  const subjectId = raw === undefined ? undefined : toId(raw);
  if (subjectId === null) {
    res.status(400).json({ success: false, message: "subjectId must be a number" });
    return;
  }
  try {
    res.json({ success: true, message: "Modules", data: { modules: await listModules(subjectId) } });
  } catch (error) {
    console.error("List modules failed:", error);
    res.status(500).json(FAILED);
  }
}

export async function getModuleHandler(req: Request, res: Response): Promise<void> {
  const id = toId(req.params.id);
  if (id === null) {
    res.status(404).json(NOT_FOUND);
    return;
  }
  try {
    const found = await getModule(id);
    if (!found) res.status(404).json(NOT_FOUND);
    else res.json({ success: true, message: "Module", data: { module: found } });
  } catch (error) {
    console.error("Get module failed:", error);
    res.status(500).json(FAILED);
  }
}

export async function createModuleHandler(req: Request, res: Response): Promise<void> {
  const data = bodyOf(req);
  if (!data) {
    res.status(400).json({ success: false, message: "Send the module details as JSON" });
    return;
  }
  const subjectId = toId(data.subjectId);
  const name = readName(data);
  const status = readStatus(data);
  const image = await readImage(data);
  const isFree = readIsFree(data);
  if (subjectId === null) {
    res.status(400).json({ success: false, message: "Choose the subject of this module" });
    return;
  }
  if (!name.ok || !status.ok || !image.ok || !isFree.ok) {
    const failed = [name, status, image, isFree].find((check) => !check.ok) as { message: string };
    res.status(400).json({ success: false, message: failed.message });
    return;
  }
  try {
    const created = await createModule({ subjectId, name: name.value, status: status.value ?? "active", isFree: isFree.value ?? false, ...(image.value ?? {}) });
    res.status(201).json({ success: true, message: "Module created", data: { module: created } });
  } catch (error) {
    if (isDuplicateModule(error)) res.status(409).json(DUPLICATE);
    else if (isMissingSubjectForModule(error)) res.status(400).json({ success: false, message: "The chosen subject does not exist" });
    else {
      console.error("Create module failed:", error);
      res.status(500).json(FAILED);
    }
  }
}

// PATCH: send the fields that change (name, status, imageToken and imageName). The subject of a module can not be changed.
export async function updateModuleHandler(req: Request, res: Response): Promise<void> {
  const id = toId(req.params.id);
  if (id === null) {
    res.status(404).json(NOT_FOUND);
    return;
  }
  const data = bodyOf(req);
  if (!data) {
    res.status(400).json({ success: false, message: "Send the module details as JSON" });
    return;
  }
  const patch: { name?: string; status?: ModuleStatus; imageName?: string; imageToken?: string | null; isFree?: boolean } = {};
  if (data.name !== undefined) {
    const name = readName(data);
    if (!name.ok) {
      res.status(400).json({ success: false, message: name.message });
      return;
    }
    patch.name = name.value;
  }
  const status = readStatus(data);
  if (!status.ok) {
    res.status(400).json({ success: false, message: status.message });
    return;
  }
  if (status.value) patch.status = status.value;
  const image = await readImage(data);
  if (!image.ok) {
    res.status(400).json({ success: false, message: image.message });
    return;
  }
  if (image.value) Object.assign(patch, image.value);
  const isFree = readIsFree(data);
  if (!isFree.ok) {
    res.status(400).json({ success: false, message: isFree.message });
    return;
  }
  if (isFree.value !== undefined) patch.isFree = isFree.value;

  try {
    const updated = await updateModule(id, patch);
    if (!updated) res.status(404).json(NOT_FOUND);
    else res.json({ success: true, message: "Module updated", data: { module: updated } });
  } catch (error) {
    if (isDuplicateModule(error)) res.status(409).json(DUPLICATE);
    else {
      console.error("Update module failed:", error);
      res.status(500).json(FAILED);
    }
  }
}

export async function deleteModuleHandler(req: Request, res: Response): Promise<void> {
  const id = toId(req.params.id);
  if (id === null) {
    res.status(404).json(NOT_FOUND);
    return;
  }
  try {
    const removed = await deleteModule(id);
    if (!removed) res.status(404).json(NOT_FOUND);
    else res.json({ success: true, message: "Module deleted" });
  } catch (error) {
    console.error("Delete module failed:", error);
    res.status(500).json(FAILED);
  }
}
