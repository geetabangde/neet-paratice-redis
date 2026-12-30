import type { Request, Response } from "express";
import { MAX_IMAGE_BYTES, deleteGalleryImage, detectImageType, getImage, isImageToken, listGalleryImages, saveImage, type GallerySort } from "../services/image.service";

// POST /api/admin/images   body: { "fileName": "heart.png", "data": "<the file as base64>", "gallery": true }
// Saves a question image and gives back its token. The question then keeps the token (imageToken).
// gallery: true puts the picture in the Image gallery (it is kept until it is deleted there, and listed by GET /api/admin/images).
export async function uploadImageHandler(req: Request, res: Response): Promise<void> {
  const body = (typeof req.body === "object" && req.body !== null ? req.body : {}) as { fileName?: unknown; data?: unknown; gallery?: unknown };
  if (typeof body.data !== "string" || body.data === "") {
    res.status(400).json({ success: false, message: "Send the image file." });
    return;
  }
  const bytes = Buffer.from(body.data, "base64");
  if (bytes.length === 0) {
    res.status(400).json({ success: false, message: "The image file is empty." });
    return;
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    res.status(400).json({ success: false, message: "The image must be smaller than 2 MB." });
    return;
  }
  const mime = detectImageType(bytes);
  if (!mime) {
    res.status(400).json({ success: false, message: "Choose a PNG, JPG, WebP or GIF image." });
    return;
  }
  try {
    const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
    res.status(201).json({ success: true, message: "Image saved", data: { token: await saveImage(fileName, mime, bytes, { gallery: body.gallery === true }) } });
  } catch (error) {
    console.error("Save image failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

export const GALLERY_PAGE_SIZE = 25;

// GET /api/admin/images?q=heart&page=1&sort=date|name|size&order=asc|desc&usage=all|used|unused
// The pictures of the Image gallery (newest first unless sort and order say otherwise). q is a part of the file name.
// Each picture says where it is used; counts says how many pictures each choice of usage would show.
export async function listGalleryHandler(req: Request, res: Response): Promise<void> {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const page = Math.max(1, Number.parseInt(typeof req.query.page === "string" ? req.query.page : "1", 10) || 1);
  try {
    const sort = (["date", "name", "size"] as const).find((value) => value === req.query.sort) as GallerySort | undefined;
    const order = req.query.order === "asc" ? "asc" : "desc";
    const usage = (["used", "unused"] as const).find((value) => value === req.query.usage) ?? "all";
    const { items, total, counts } = await listGalleryImages({ query: q, page, pageSize: GALLERY_PAGE_SIZE, sort, order, usage });
    res.json({ success: true, message: "Images", data: { images: items, total, counts, page, pageSize: GALLERY_PAGE_SIZE } });
  } catch (error) {
    console.error("List gallery failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// DELETE /api/admin/images/:token
export async function deleteGalleryImageHandler(req: Request, res: Response): Promise<void> {
  const token = req.params.token;
  if (!isImageToken(token)) {
    res.status(404).json({ success: false, message: "Image not found" });
    return;
  }
  try {
    const outcome = await deleteGalleryImage(token);
    if (outcome === "notFound") {
      res.status(404).json({ success: false, message: "Image not found" });
    } else if (outcome === "inUse") {
      res.status(409).json({ success: false, message: "This image is in use, so it cannot be deleted. Remove it from the question (or module or topic) that uses it first." });
    } else {
      res.json({ success: true, message: "Image deleted", data: null });
    }
  } catch (error) {
    console.error("Delete gallery image failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// GET /api/images/:token  (no login: the page of a student shows it with a plain <img>)
export async function showImageHandler(req: Request, res: Response): Promise<void> {
  const token = req.params.token;
  if (!isImageToken(token)) {
    res.status(404).json({ success: false, message: "Image not found" });
    return;
  }
  try {
    const image = await getImage(token);
    if (!image) {
      res.status(404).json({ success: false, message: "Image not found" });
      return;
    }
    res.set({
      "Content-Type": image.mime,
      // A picture never changes under its token, so the browser may keep it for a year
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // The student site is on another address than the API: let it show the picture
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    res.send(image.data);
  } catch (error) {
    console.error("Show image failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
