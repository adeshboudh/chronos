import { useMemo } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";

/**
 * Read-only markdown render for node bodies (remediation #6). Bodies are
 * hand-edited vault content — sanitize the parsed HTML before injecting it,
 * since this isn't a trusted source (other tools edit the same files).
 */
export function Markdown({ text, style }: { text: string; style?: React.CSSProperties }) {
  const html = useMemo(() => {
    const raw = marked.parse(text, { async: false, breaks: true }) as string;
    return DOMPurify.sanitize(raw);
  }, [text]);

  return <div style={style} dangerouslySetInnerHTML={{ __html: html }} />;
}
