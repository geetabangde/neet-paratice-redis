import { API_URL } from "@/lib/api";

// The question text, the explanation and the options of a question are written in the admin panel's editor: bold, italic, lists,
// tables, pictures ... They arrive as HTML that the server has already cleaned. Older questions are plain text: that is shown as
// text, with its line breaks.
//
// A picture in the text is named /api/images/<token> (without the address of the server): it is shown from the API.

// True when the text holds HTML tags (a "<" followed by a tag name). "x < y" is not HTML.
const looksLikeHtml = (value: string): boolean => /<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(value);

type RichTextProps = {
  value: string;
  className?: string;
  // "inline" keeps the first paragraph on the line of what comes before it (the letter of an option, the number of a question)
  inline?: boolean;
  // "option" sizes any embedded images neatly inside an answer option button
  option?: boolean;
};

export default function RichText({ value, className = "", inline = false, option = false }: RichTextProps) {
  if (!looksLikeHtml(value)) return <span className={`whitespace-pre-line ${className}`}>{value}</span>;
  const html = value.replace(/(src=["'])\/api\/images\//gi, `$1${API_URL}/api/images/`);
  // A span, because an option sits inside a button, which can only hold inline content
  return (
    <span
      className={`rich-content ${inline ? "rich-inline" : "rich-block"} ${option ? "rich-option" : ""} ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
