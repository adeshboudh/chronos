import { useState } from "react";
import { useUpsert } from "../api/hooks";
import { TextField, TagsInput } from "./fields";
import type { NodeDetail, Draft, DraftDocument } from "../api/client";

function buildDocumentDraft(opts: {
  id: string | null;
  title: string;
  tags: string[];
  body: string;
}): Draft {
  const draftDocument: DraftDocument = {
    id: opts.id,
    title: opts.title,
    tags: opts.tags,
    links: [],
    body: opts.body,
  };
  return { kind: "document", ...draftDocument };
}

export function DocumentForm({
  editingDetail,
  onDone,
}: {
  editingDetail: NodeDetail | null;
  onDone: () => void;
}) {
  const fm = (editingDetail?.frontmatter ?? {}) as Record<string, unknown>;
  const [title, setTitle] = useState(editingDetail?.title ?? "");
  const [tags, setTags] = useState<string[]>(
    Array.isArray(fm.tags) ? (fm.tags as string[]) : []
  );
  const [body, setBody] = useState(editingDetail?.body ?? "");
  const upsert = useUpsert();

  const save = () => {
    const draft = buildDocumentDraft({
      id: editingDetail?.id ?? null,
      title,
      tags,
      body,
    });
    upsert.mutate({ draft, dryRun: false }, { onSuccess: onDone });
  };

  return (
    <div className="form">
      <h2>{editingDetail ? "Edit Document" : "New Document"}</h2>
      <TextField label="Title" value={title} onChange={setTitle} />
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
