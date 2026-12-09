import type { Request, Response } from "express";
import { ACTIVITY_ACTIONS, ACTIVITY_ENTITIES, listActivity, type ActivityAction, type ActivityEntity, type ActivityFilters } from "../services/admin-activity.service";

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 25;

const one = (value: unknown): string | undefined => (typeof value === "string" ? value : Array.isArray(value) && typeof value[0] === "string" ? value[0] : undefined);

// GET /api/admin/activity?page=&pageSize=&search=&entity=&action=&adminId=
// The log of what the admins changed, newest first, searched and paged by the database.
export async function listActivityHandler(req: Request, res: Response): Promise<void> {
  const page = Number(one(req.query.page) ?? 1);
  const pageSize = Number(one(req.query.pageSize) ?? DEFAULT_PAGE_SIZE);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    res.status(400).json({ success: false, message: `page must be 1 or more, and pageSize from 1 to ${MAX_PAGE_SIZE}` });
    return;
  }

  const filters: ActivityFilters = {};
  const search = one(req.query.search)?.trim();
  if (search) {
    if (search.length > 100) {
      res.status(400).json({ success: false, message: "The search can have 100 characters at most" });
      return;
    }
    filters.search = search;
  }
  const entity = one(req.query.entity);
  if (entity !== undefined) {
    if (!(ACTIVITY_ENTITIES as readonly string[]).includes(entity)) {
      res.status(400).json({ success: false, message: "Unknown kind of item" });
      return;
    }
    filters.entity = entity as ActivityEntity;
  }
  const action = one(req.query.action);
  if (action !== undefined) {
    if (!(ACTIVITY_ACTIONS as readonly string[]).includes(action)) {
      res.status(400).json({ success: false, message: "Unknown action" });
      return;
    }
    filters.action = action as ActivityAction;
  }
  const adminId = one(req.query.adminId);
  if (adminId !== undefined) {
    if (adminId === "removed") filters.adminId = "removed";
    else if (/^\d+$/.test(adminId)) filters.adminId = Number(adminId);
    else {
      res.status(400).json({ success: false, message: "Unknown admin" });
      return;
    }
  }

  try {
    res.json({ success: true, message: "Activity", data: await listActivity(filters, page, pageSize) });
  } catch (error) {
    console.error("List activity failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
