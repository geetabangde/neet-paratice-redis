import { IMAGE_MAX_BYTES, uploadQuestionImage } from "@/lib/images-api";
import type { WordPicture, WordQuestion } from "@/lib/import-word";

// The pictures of a Word file: each one is made small enough for the server (2 MB) when it is not, and then sent.
// Pictures taken from a microscope or a scan are often 2 to 5 MB as PNG. A JPEG of the same picture is a few hundred KB.

const SAFE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" };

const toBlobPart = (bytes: Uint8Array) => bytes.slice() as BlobPart;

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export type PreparedPicture = { ok: true; file: File; shrunk: boolean } | { ok: false; message: string };

// The picture as a file the server accepts: as it is when it already is a PNG, JPEG, GIF or WebP under 2 MB,
// otherwise re-drawn as a JPEG (smaller steps of size and quality until it fits under 2 MB).
export async function preparePicture(picture: WordPicture, baseName: string): Promise<PreparedPicture> {
  const type = SAFE_TYPES[picture.extension];
  if (type && type !== "image/bmp" && picture.bytes.length <= IMAGE_MAX_BYTES) {
    return { ok: true, file: new File([toBlobPart(picture.bytes)], `${baseName}.${picture.extension === "jpeg" ? "jpg" : picture.extension}`, { type }), shrunk: false };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([toBlobPart(picture.bytes)], { type: type ?? "application/octet-stream" }));
  } catch {
    return { ok: false, message: `The picture is in a format the browser cannot open (.${picture.extension}). Save it as PNG or JPG in Word and try again.` };
  }

  try {
    for (const scale of [1, 0.85, 0.7, 0.55, 0.4, 0.3]) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return { ok: false, message: "The picture could not be made smaller in this browser." };
      // A JPEG has no see-through parts: a transparent PNG would turn black
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.9, 0.8, 0.7]) {
        const blob = await canvasToBlob(canvas, "image/jpeg", quality);
        if (blob && blob.size <= IMAGE_MAX_BYTES) return { ok: true, file: new File([blob], `${baseName}.jpg`, { type: "image/jpeg" }), shrunk: true };
      }
    }
  } finally {
    bitmap.close();
  }
  return { ok: false, message: "The picture is still bigger than 2 MB after making it smaller. Use a smaller picture." };
}

// A file name for the Image gallery: "Renal Pathology - Q3"
const fileBaseName = (topic: string, number: number) => `${topic} - Q${number}`.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 100);

export interface PictureProgress {
  done: number;
  total: number;
}

export type PicturesSent = { ok: true; tokens: Map<string, string>; shrunk: number } | { ok: false; message: string };

// Sends every picture the given questions use, once each (two questions may share one). Gives back the server's token per picture.
export async function sendWordPictures(
  questions: WordQuestion[],
  pictures: Map<string, WordPicture>,
  topic: string,
  onProgress: (progress: PictureProgress) => void,
): Promise<PicturesSent> {
  const first = new Map<string, number>();
  for (const q of questions) if (q.picture && !first.has(q.picture)) first.set(q.picture, q.number);

  const tokens = new Map<string, string>();
  let shrunk = 0;
  let done = 0;
  for (const [path, number] of first) {
    onProgress({ done, total: first.size });
    const picture = pictures.get(path);
    if (!picture) return { ok: false, message: `The picture of question ${number} is missing from the file.` };
    const prepared = await preparePicture(picture, fileBaseName(topic, number));
    if (!prepared.ok) return { ok: false, message: `Question ${number}: ${prepared.message}` };
    if (prepared.shrunk) shrunk += 1;
    const result = await uploadQuestionImage(prepared.file);
    if (!result.ok) return { ok: false, message: `The picture of question ${number} was not uploaded: ${result.message}` };
    tokens.set(path, result.data.token);
    done += 1;
  }
  onProgress({ done, total: first.size });
  return { ok: true, tokens, shrunk };
}
