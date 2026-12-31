"use client";

import { Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Images, Loader2, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type RefObject } from "react";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SearchInput } from "@/components/ui/search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useDialog } from "@/hooks/use-dialog";
import { formatDate, plural } from "@/lib/format";
import {
  checkImageFile,
  deleteGalleryImage,
  fetchGalleryImages,
  imageUrl,
  uploadGalleryImage,
  type GalleryImage,
  type GalleryPage,
  type GallerySort,
  type GalleryUsage,
  type GalleryUsageFilter,
} from "@/lib/images-api";

const MAX_FILES_AT_ONCE = 30;

const formatSize = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

// "3 questions", "2 test questions", or "Not used"
function usageText(usage: GalleryUsage): string {
  const parts: string[] = [];
  if (usage.questions > 0) parts.push(plural(usage.questions, "question"));
  if (usage.testQuestions > 0) parts.push(plural(usage.testQuestions, "test question"));
  if (usage.other > 0) parts.push(usage.other === 1 ? "1 module or topic" : `${usage.other} modules or topics`);
  return parts.length > 0 ? parts.join(", ") : "Not used";
}

const SORTS: { value: string; label: string; sort: GallerySort; order: "asc" | "desc" }[] = [
  { value: "newest", label: "Newest first", sort: "date", order: "desc" },
  { value: "oldest", label: "Oldest first", sort: "date", order: "asc" },
  { value: "name-asc", label: "Name A to Z", sort: "name", order: "asc" },
  { value: "name-desc", label: "Name Z to A", sort: "name", order: "desc" },
  { value: "largest", label: "Largest first", sort: "size", order: "desc" },
  { value: "smallest", label: "Smallest first", sort: "size", order: "asc" },
];

const USAGE_FILTERS: { value: GalleryUsageFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "used", label: "Used" },
  { value: "unused", label: "Not used" },
];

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

// The Image gallery: a wide panel on the right where an admin uploads pictures (for the question, the options, the explanation,
// anything) and copies the link of each one. The link is then pasted into the file that is imported: in a question, option or
// explanation cell it becomes a picture, and in the "image" column it is the picture under the question.
// Like a file manager: a table with the name, date, size and where each picture is used, search, a usage filter, sorting,
// pages, and a selection to delete many pictures at once.
function ImageGallery({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useDialog(open);
  return (
    <dialog
      ref={dialogRef}
      // The "Delete" box is a dialog inside this one: its close event also reaches this handler (React passes events up the
      // tree), so only a close of this panel itself counts
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      // A click on the dark backdrop lands on the <dialog> element itself
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-label="Image gallery"
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-4xl overflow-hidden bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/40 sm:rounded-l-2xl"
    >
      {/* Only mounted while open, so it starts fresh every time and loads the newest pictures */}
      {open ? <GalleryManager layout="panel" onClose={onClose} dialogRef={dialogRef} /> : null}
    </dialog>
  );
}

// The Image gallery as a page of its own (the "Image Gallery" item of the sidebar): the same gallery, with the room of a whole page
export function GalleryPage() {
  return (
    <>
      <PageHeader
        title="Image gallery"
        description="Upload the pictures of your questions, options and explanations, then copy the link of each one and paste it into your import file. The pictures that are already used in your questions are listed here too."
      />
      <Card>
        <CardContent>
          <GalleryManager layout="page" />
        </CardContent>
      </Card>
    </>
  );
}

type UploadEntry = { id: number; name: string; state: "uploading" | "done" | "failed"; message?: string };

// layout "panel": inside the side panel (a header with a close button, filling the height of the screen, the table scrolls inside).
// layout "page": on a page of its own (no header, no close button, the page scrolls).
function GalleryManager({ layout, onClose, dialogRef }: { layout: "panel" | "page"; onClose?: () => void; dialogRef?: RefObject<HTMLDialogElement | null> }) {
  const isPanel = layout === "panel";
  const fileInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query, 300);
  const [usage, setUsage] = useState<GalleryUsageFilter>("all");
  const [sortValue, setSortValue] = useState("newest");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<GalleryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [uploads, setUploads] = useState<UploadEntry[]>([]);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<GalleryImage[] | null>(null);
  const [deleteReport, setDeleteReport] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const nextUploadId = useRef(1);

  const sorting = SORTS.find((item) => item.value === sortValue) ?? SORTS[0];

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the list is loaded from the server whenever the search, the choices, the page or the reload key changes
    setLoading(true);
    void fetchGalleryImages({ query: search, page, sort: sorting.sort, order: sorting.order, usage }).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (!result.ok) return setLoadError(result.message);
      setLoadError("");
      setData(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [search, page, sorting.sort, sorting.order, usage, reloadKey]);

  // A new search, filter or order starts at the first page with nothing selected
  function restart() {
    setPage(1);
    setSelected(new Set());
  }

  function changeQuery(value: string) {
    setQuery(value);
    restart();
  }

  function goToPage(next: number) {
    setPage(next);
    setSelected(new Set());
  }

  const images = data?.images ?? [];
  const total = data?.total ?? 0;
  const pageSize = data?.pageSize ?? 25;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const allSelected = images.length > 0 && images.every((image) => selected.has(image.token));

  // Uploads the chosen pictures one after the other (each one is its own request)
  async function uploadFiles(chosen: File[]) {
    if (chosen.length === 0) return;
    const files = chosen.slice(0, MAX_FILES_AT_ONCE);
    const entries: UploadEntry[] = files.map((file) => ({ id: nextUploadId.current++, name: file.name, state: "uploading" }));
    if (chosen.length > MAX_FILES_AT_ONCE) {
      entries.push({ id: nextUploadId.current++, name: `${chosen.length - MAX_FILES_AT_ONCE} more files`, state: "failed", message: `Upload at most ${MAX_FILES_AT_ONCE} pictures at a time.` });
    }
    setUploads(entries);
    const change = (id: number, update: Partial<UploadEntry>) => setUploads((current) => current.map((entry) => (entry.id === id ? { ...entry, ...update } : entry)));
    let saved = 0;
    for (const [index, file] of files.entries()) {
      const id = entries[index].id;
      const problem = checkImageFile(file);
      if (problem) {
        change(id, { state: "failed", message: problem });
        continue;
      }
      const result = await uploadGalleryImage(file);
      if (result.ok) {
        saved += 1;
        change(id, { state: "done" });
      } else {
        change(id, { state: "failed", message: result.message });
      }
    }
    if (saved > 0) {
      // The new pictures are at the top of the newest-first list
      setQuery("");
      setUsage("all");
      setSortValue("newest");
      restart();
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
      (dialogRef?.current ?? document.body).appendChild(field);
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

  function toggle(token: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(token)) next.delete(token);
      else next.add(token);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(images.map((image) => image.token)));
  }

  // Deletes the pictures one by one. A picture that a question uses is refused by the server and stays; the rest are deleted.
  async function confirmDelete() {
    const targets = deleting;
    if (!targets || targets.length === 0) return;
    setDeleting(null);
    setDeleteReport("");
    setDeleteBusy(true);
    let deleted = 0;
    const kept: string[] = [];
    let otherProblem = "";
    for (const image of targets) {
      const result = await deleteGalleryImage(image.token);
      if (result.ok) deleted += 1;
      else if (result.status === 409) kept.push(image.fileName || "a picture");
      else otherProblem = result.message;
    }
    setDeleteBusy(false);
    const lines: string[] = [];
    if (deleted > 0) lines.push(`${plural(deleted, "picture")} deleted.`);
    if (kept.length > 0) lines.push(`${plural(kept.length, "picture")} not deleted because ${kept.length === 1 ? "it is" : "they are"} in use (see "Used in"): ${kept.slice(0, 5).join(", ")}${kept.length > 5 ? "…" : ""}. Remove ${kept.length === 1 ? "it" : "them"} from where ${kept.length === 1 ? "it is" : "they are"} used first.`);
    if (otherProblem) lines.push(otherProblem);
    setDeleteReport(lines.join(" "));
    setSelected(new Set());
    // Back one page when the last picture of the last page was deleted
    if (deleted > 0 && deleted >= images.length && page > 1) setPage(page - 1);
    setReloadKey((key) => key + 1);
  }

  const busy = uploads.some((entry) => entry.state === "uploading");
  const failedUploads = uploads.filter((entry) => entry.state === "failed");
  const savedUploads = uploads.filter((entry) => entry.state === "done").length;
  const counts = data?.counts ?? { all: 0, used: 0, unused: 0 };
  const selectedImages = images.filter((image) => selected.has(image.token));

  return (
    <div className={isPanel ? "flex h-full flex-col" : ""}>
      {isPanel ? (
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">Image gallery</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Upload the pictures of your questions, options and explanations, then copy the link of each one and paste it into your import file.
              The pictures that are already used in your questions are listed here too.
            </p>
            <Link href="/gallery" className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-800">
              Open the gallery as a full page
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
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
      ) : null}

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setDragging(false);
        }}
        onDrop={onDrop}
        className={`${isPanel ? "flex min-h-0 flex-1 flex-col px-6 py-4" : "rounded-xl"} ${dragging ? "bg-indigo-50" : ""}`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileInput} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={onChoose} aria-label="Choose pictures to upload" className="sr-only" />
          <Button variant="primary" leftIcon={<Upload className="h-4 w-4" />} loading={busy} onClick={() => fileInput.current?.click()}>
            Upload pictures
          </Button>
          <span className="text-xs text-slate-500">{isPanel ? "or drop them anywhere in this panel." : "or drop them anywhere in this box."} PNG, JPG, WebP or GIF, up to 2 MB each.</span>
        </div>

        <div role="status" aria-live="polite" className="mt-2 space-y-1 text-sm empty:hidden">
          {busy ? <p className="text-slate-600">Uploading…</p> : null}
          {!busy && savedUploads > 0 ? <p className="text-emerald-700">{plural(savedUploads, "picture")} uploaded.</p> : null}
          {failedUploads.map((entry) => (
            <p key={entry.id} className="text-red-600">
              <strong className="font-medium">{entry.name}:</strong> {entry.message}
            </p>
          ))}
          {copyFailed ? <p className="text-red-600">The link could not be copied. Open the picture and copy its address from the browser.</p> : null}
          {deleteBusy ? <p className="text-slate-600">Deleting…</p> : null}
          {deleteReport ? <p className="text-slate-700">{deleteReport}</p> : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Show pictures" className="flex items-center gap-1.5">
            {USAGE_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={usage === item.value}
                onClick={() => {
                  setUsage(item.value);
                  restart();
                }}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  usage === item.value ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {item.label} ({counts[item.value === "all" ? "all" : item.value]})
              </button>
            ))}
          </div>
          <SearchInput value={query} onChange={changeQuery} placeholder="Search by file name" className="min-w-48 flex-1" />
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <span className="sr-only sm:not-sr-only">Sort by</span>
            <select
              value={sortValue}
              onChange={(event) => {
                setSortValue(event.target.value);
                restart();
              }}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
            >
              {SORTS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {loadError ? (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {loadError}
          </p>
        ) : null}

        <div className={`mt-3 rounded-xl border border-slate-200 ${isPanel ? "min-h-0 flex-1 overflow-auto" : "overflow-x-auto"}`}>
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Pictures in the gallery</caption>
            <thead className={`bg-slate-50 text-xs text-slate-500 ${isPanel ? "sticky top-0 z-10" : ""}`}>
              <tr className="border-b border-slate-200">
                <th scope="col" className="w-10 py-2 pl-3">
                  <input
                    type="checkbox"
                    aria-label="Select all pictures on this page"
                    checked={allSelected}
                    disabled={images.length === 0}
                    ref={(box) => {
                      // Some of them selected: the box shows a dash
                      if (box) box.indeterminate = selectedImages.length > 0 && !allSelected;
                    }}
                    onChange={toggleAll}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </th>
                {selectedImages.length > 0 ? (
                  <th scope="col" colSpan={5} className="py-1.5 pr-3 font-medium">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-sm font-semibold text-slate-800">{selectedImages.length} selected</span>
                      <Button size="sm" variant="danger" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleting(selectedImages)}>
                        Delete {selectedImages.length === 1 ? "picture" : "pictures"}
                      </Button>
                      <button type="button" onClick={() => setSelected(new Set())} className="text-xs font-medium text-slate-500 hover:text-slate-800">
                        Clear selection
                      </button>
                    </div>
                  </th>
                ) : (
                  <>
                    <th scope="col" className="py-2 pr-3 font-medium">File name</th>
                    <th scope="col" className="whitespace-nowrap py-2 pr-3 font-medium">Date added</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Size</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Used in</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Link</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {images.map((image) => (
                <tr key={image.token} className={selected.has(image.token) ? "bg-indigo-50/60" : "hover:bg-slate-50"}>
                  <td className="py-2 pl-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${image.fileName || "the picture"}`}
                      checked={selected.has(image.token)}
                      onChange={() => toggle(image.token)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                  </td>
                  <td className="max-w-[16rem] py-2 pr-3">
                    <div className="flex items-center gap-3">
                      <a href={imageUrl(image.token)} target="_blank" rel="noopener noreferrer" title="Open the picture" className="shrink-0">
                        {/* The picture is on the API server, not on this site: a plain <img> */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={imageUrl(image.token)} alt="" loading="lazy" className="h-10 w-10 rounded-md border border-slate-100 bg-slate-50 object-cover" />
                      </a>
                      <span className="truncate font-medium text-slate-800" title={image.fileName}>
                        {image.fileName || "Picture"}
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{formatDate(image.createdAt)}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{formatSize(image.size)}</td>
                  <td className="py-2 pr-3">
                    <span className={usageText(image.usage) === "Not used" ? "text-slate-400" : "text-slate-700"}>{usageText(image.usage)}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <div className="flex items-center justify-end gap-1">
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
                          setDeleteReport("");
                          setDeleting([image]);
                        }}
                        aria-label={`Delete ${image.fileName || "the picture"}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {images.length === 0 && !loading && !loadError ? (
            <p className="px-4 py-10 text-center text-sm text-slate-500">
              {search ? "No picture has that name." : usage === "used" ? "No picture is used in a question yet." : usage === "unused" ? "Every picture is used." : "No pictures yet. Upload the first one above."}
            </p>
          ) : null}
          {loading ? (
            <p role="status" className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading…
            </p>
          ) : null}
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 text-sm text-slate-600">
          <span>{total === 0 ? "No pictures" : `${from}–${to} of ${total}`}</span>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => goToPage(page - 1)} leftIcon={<ChevronLeft className="h-4 w-4" />}>
              Previous
            </Button>
            <Button size="sm" variant="outline" aria-label="Next page" disabled={page >= lastPage || loading} onClick={() => goToPage(page + 1)} rightIcon={<ChevronRight className="h-4 w-4" />}>
              Next
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        title={deleting && deleting.length > 1 ? `Delete ${deleting.length} pictures?` : "Delete this picture?"}
        description={
          deleting && deleting.length > 1
            ? "They are removed from the gallery and their links stop working. A picture that is still in use is not deleted."
            : `${deleting?.[0]?.fileName || "This picture"} is removed from the gallery and its link stops working. A picture that is still in use cannot be deleted.`
        }
        confirmLabel="Delete"
      />
    </div>
  );
}
