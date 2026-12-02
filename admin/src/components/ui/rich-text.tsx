import { cn } from "@/lib/cn";
import { toEditorHtml, looksLikeHtml } from "@/lib/rich-text";

// Shows a question text, an explanation or an option. HTML written in the editor is shown with its formatting (the server has
// cleaned it) and its pictures (named /api/images/<token> in the text, shown from the API); plain text is shown as text, with
// its line breaks.
export function RichText({ value, className }: { value: string; className?: string }) {
  if (!looksLikeHtml(value)) return <span className={cn("whitespace-pre-line", className)}>{value}</span>;
  return <div className={cn("rich-content", className)} dangerouslySetInnerHTML={{ __html: toEditorHtml(value) }} />;
}
