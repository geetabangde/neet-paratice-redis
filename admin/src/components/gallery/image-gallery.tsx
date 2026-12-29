"use client";

import { Check, Copy, Images, Loader2, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SearchInput } from "@/components/ui/search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useDialog } from "@/hooks/use-dialog";
import { formatDate, plural } from "@/lib/format";
import { checkImageFile, deleteGalleryImage, fetchGalleryImages, imageUrl, uploadGalleryImage, type GalleryImage } from "@/lib/images-api";

const MAX_FILES_AT_ONCE = 30;

const formatSize = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

// A button that opens the Image gallery in a side panel. It sits in the header of the pages where a file of questions is prepared.
export function GalleryButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" leftIcon={<Images className="h-4 w-4" />} onClick={() => setOpen(true)}>
        Image gallery
      </Button>
      <ImageGallery open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// The Image gallery: a side panel where an admin uploads pictures (for the question, the options, the explanation, anything) and
// copies the link of each one. The link is then pasted into the file that is imported: in a question, option or explanation cell it
// becomes a picture, and in the "image" column it is the picture under the question.
function ImageGallery({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useDialog(open);
  return (
    <dialog
      ref={dialogRef}
      // The "Delete this picture?" box is a dialog inside this one: its close event also reaches this handler (React passes
      // events up the tree), so only a close of this panel itself counts
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      // A click on the dark backdrop lands on the <dialog> element itself
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-label="Image gallery"
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-md overflow-hidden bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/40 sm:rounded-l-2xl"
    >
      {/* Only mounted while open, so it starts fresh every time and loads the newest pictures */}
      {open ? <GalleryPanel onClose={onClose} dialogRef={dialogRef} /> : null}
    </dialog>
  );
}

type Upload = { id: number; name: string; state: "uploading" | "done" | "failed"; message?: string };

function GalleryPanel({ onClose, dialogRef }: { onClose: () => void; dialogRef: React.RefObject<HTMLDialogElement | null> }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query, 300);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [deleting, setDeleting] = useState<GalleryImage | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const nextUploadId = useRef(1);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the list is loaded from the server whenever the search, the page or the reload key changes
    setLoading(true);
    void fetchGalleryImages(search, page).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (!result.ok) return setLoadError(result.message);
      setLoadError("");
      setImages((current) => (page === 1 ? result.data.images : [...current, ...result.data.images]));
      setTotal(result.data.total);
    });
    return () => {
      cancelled = true;
    };
  }, [search, page, reloadKey]);

  function changeQuery(value: string) {
    setQuery(value);
    setPage(1);
  }

  const setUpload = useCallback((id: number, change: Partial<Upload>) => {
    setUploads((current) => current.map((upload) => (upload.id === id ? { ...upload, ...change } : upload)));
  }, []);

  // Uploads the chosen pictures one after the other (each one is its own request)
  async function uploadFiles(chosen: File[]) {
    if (chosen.length === 0) return;
    const files = chosen.slice(0, MAX_FILES_AT_ONCE);
    const entries: Upload[] = files.map((file) => ({ id: nextUploadId.current++, name: file.name, state: "uploading" }));
    if (chosen.length > MAX_FILES_AT_ONCE) {
      entries.push({ id: nextUploadId.current++, name: `${chosen.length - MAX_FILES_AT_ONCE} more files`, state: "failed", message: `Upload at most ${MAX_FILES_AT_ONCE} pictures at a time.` });
    }
    setUploads(entries);
    let saved = 0;
    for (const [index, file] of files.entries()) {
      const id = entries[index].id;
      const problem = checkImageFile(file);
      if (problem) {
        setUpload(id, { state: "failed", message: problem });
        continue;
      }
      const result = await uploadGalleryImage(file);
      if (result.ok) {
        saved += 1;
        setUpload(id, { state: "done" });
      } else {
        setUpload(id, { state: "failed", message: result.message });
      }
    }
    if (saved > 0) {
      // The new pictures are at the top of the list
      setQuery("");
      setPage(1);
      setReloadKey((key) => key + 1);
    }
  }

  function onChoose(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void uploadFiles(files);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void uploadFiles(Array.from(event.dataTransfer.files));
  }

  // Copies the link of a picture. Inside a pop-up window only that window can be selected, so the helper field goes into it.
  async function copyLink(image: GalleryImage) {
    const link = imageUrl(image.token);
    let ok = false;
    try {
      await navigator.clipboard.writeText(link);
      ok = true;
    } catch {
      const field = document.createElement("textarea");
      field.value = link;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      (dialogRef.current ?? document.body).appendChild(field);
      field.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      field.remove();
    }
    setCopyFailed(!ok);
    setCopied(ok ? image.token : null);
    if (ok) setTimeout(() => setCopied((current) => (current === image.token ? null : current)), 2000);
  }

  async function confirmDelete() {
    const image = deleting;
    if (!image) return;
    setDeleting(null);
    setDeleteError("");
    const result = await deleteGalleryImage(image.token);
    if (!result.ok) return setDeleteError(result.message);
    setImages((current) => current.filter((item) => item.token !== image.token));
    setTotal((count) => Math.max(0, count - 1));
  }

  const busy = uploads.some((upload) => upload.state === "uploading");
  const failedUploads = uploads.filter((upload) => upload.state === "failed");
  const savedUploads = uploads.filter((upload) => upload.state === "done").length;
  const hasMore = images.length < total;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Image gallery</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Upload the pictures of your questions, options and explanations, then copy the link of each one and paste it into your import file.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the gallery"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`rounded-xl border-2 border-dashed px-4 py-5 text-center ${dragging ? "border-indigo-400 bg-indigo-50" : "border-slate-300 bg-slate-50"}`}
        >
          <input ref={fileInput} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={onChoose} aria-label="Choose pictures to upload" className="sr-only" />
          <Button variant="primary" leftIcon={<Upload className="h-4 w-4" />} loading={busy} onClick={() => fileInput.current?.click()}>
            Upload pictures
          </Button>
          <p className="mt-2 text-xs text-slate-500">or drop them here. PNG, JPG, WebP or GIF, up to 2 MB each.</p>
        </div>

        <div role="status" aria-live="polite" className="mt-3 space-y-1 text-sm">
          {busy ? <p className="text-slate-600">Uploading…</p> : null}
          {!busy && savedUploads > 0 ? <p className="text-emerald-700">{plural(savedUploads, "picture")} uploaded.</p> : null}
          {failedUploads.map((upload) => (
            <p key={upload.id} className="text-red-600">
              <strong className="font-medium">{upload.name}:</strong> {upload.message}
            </p>
          ))}
          {copyFailed ? <p className="text-red-600">The link could not be copied. Select it and copy it by hand: open the picture and copy the address.</p> : null}
          {deleteError ? <p className="text-red-600">{deleteError}</p> : null}
        </div>

        <SearchInput value={query} onChange={changeQuery} placeholder="Search by file name" className="mt-3" />

        {loadError ? (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {loadError}
          </p>
        ) : null}

        {images.length === 0 && !loading && !loadError ? (
          <p className="mt-6 text-center text-sm text-slate-500">{search ? "No picture has that name." : "No pictures yet. Upload the first one above."}</p>
        ) : null}

        <ul className="mt-3 space-y-2">
          {images.map((image) => (
            <li key={image.token} className="flex items-center gap-3 rounded-xl border border-slate-200 p-2">
              <a href={imageUrl(image.token)} target="_blank" rel="noopener noreferrer" title="Open the picture" className="shrink-0">
                {/* The picture is on the API server, not on this site: a plain <img> */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl(image.token)} alt="" loading="lazy" className="h-14 w-14 rounded-lg border border-slate-100 bg-slate-50 object-cover" />
              </a>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-800" title={image.fileName}>
                  {image.fileName || "Picture"}
                </p>
                <p className="text-xs text-slate-500">
                  {formatSize(image.size)} · {formatDate(image.createdAt)}
                </p>
              </div>
              <Button
                size="sm"
                variant={copied === image.token ? "secondary" : "outline"}
                onClick={() => void copyLink(image)}
                leftIcon={copied === image.token ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                aria-label={`Copy the link of ${image.fileName || "the picture"}`}
              >
                {copied === image.token ? "Copied" : "Copy link"}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setDeleteError("");
                  setDeleting(image);
                }}
                aria-label={`Delete ${image.fileName || "the picture"}`}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>

        {loading ? (
          <p role="status" className="mt-4 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading…
          </p>
        ) : null}

        {hasMore && !loading ? (
          <div className="mt-4 text-center">
            <Button variant="outline" size="sm" onClick={() => setPage((current) => current + 1)}>
              Show more ({total - images.length} left)
            </Button>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        title="Delete this picture?"
        description={`${deleting?.fileName || "This picture"} is removed from the gallery and its link stops working. A picture that a question still uses cannot be deleted.`}
        confirmLabel="Delete"
      />
    </div>
  );
}
