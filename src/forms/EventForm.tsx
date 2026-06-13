import { useState } from "react";
import { useUpsert } from "../api/hooks";
import { EdtfInput } from "../components/EdtfInput";
import { TextField, TagsInput } from "./fields";
import { commands } from "../api/client";
import type { NodeDetail, Draft, DraftEvent } from "../api/client";

// Build a Draft for an event. EventDate = { Point: string } | { Range: { start: string; end: string | null } }
function buildEventDraft(opts: {
  id: string | null;
  title: string;
  dateRaw: string;
  tags: string[];
  body: string;
}): Draft {
  const draftEvent: DraftEvent = {
    id: opts.id,
    title: opts.title,
    date: { Point: opts.dateRaw },
    tags: opts.tags,
    entities: [],
    concepts: [],
    links: [],
    body: opts.body,
  };
  return { kind: "event", ...draftEvent };
}

export function EventForm({
  editingDetail,
  onDone,
}: {
  editingDetail: NodeDetail | null;
  onDone: () => void;
}) {
  const fm = (editingDetail?.frontmatter ?? {}) as Record<string, unknown>;
  const [title, setTitle] = useState(editingDetail?.title ?? "");
  const [dateRaw, setDateRaw] = useState<string>(() => {
    const d = fm.date as Record<string, unknown> | undefined;
    if (!d) return "";
    if (typeof d.Point === "string") return d.Point;
    return "";
  });
  const [tags, setTags] = useState<string[]>(
    Array.isArray(fm.tags) ? (fm.tags as string[]) : []
  );
  const [body, setBody] = useState(editingDetail?.body ?? "");
  const upsert = useUpsert();

  const previewFn = async (raw: string) => {
    if (!raw) return { display: "", problems: [] };
    try {
      const draft = buildEventDraft({
        id: editingDetail?.id ?? null,
        title,
        dateRaw: raw,
        tags,
        body,
      });
      const result = await commands.upsertNode(draft, true);
      if (result.status !== "ok") return { display: "", problems: [] };
      const detail = result.data;
      const problems = detail.problems.filter(
        (p) => p.code === "E_EDTF" || p.code === "E_DATE_INVARIANT"
      );
      const dateField = (detail.frontmatter as Record<string, unknown>)?.date;
      const display =
        typeof dateField === "object" && dateField !== null
          ? JSON.stringify(dateField)
          : String(dateField ?? raw);
      return { display, problems };
    } catch {
      return { display: "", problems: [] };
    }
  };

  const save = () => {
    const draft = buildEventDraft({
      id: editingDetail?.id ?? null,
      title,
      dateRaw,
      tags,
      body,
    });
    upsert.mutate({ draft, dryRun: false }, { onSuccess: onDone });
  };

  return (
    <div className="form">
      <h2>{editingDetail ? "Edit Event" : "New Event"}</h2>
      <TextField label="Title" value={title} onChange={setTitle} />
      <label className="field">
        Date
        <EdtfInput value={dateRaw} onChange={setDateRaw} previewFn={previewFn} />
      </label>
      <TagsInput value={tags} onChange={setTags} />
      <label className="field">
        Body
        <textarea value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <div className="actions">
        <button onClick={save} disabled={upsert.isPending}>
          {upsert.isPending ? "Saving…" : "Save"}
        </button>
        <button onClick={onDone}>Cancel</button>
      </div>
      {upsert.isError && (
        <p className="error">{String(upsert.error)}</p>
      )}
    </div>
  );
}
