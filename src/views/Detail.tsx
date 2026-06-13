import { useNode, useDelete } from "../api/hooks";
import { useUi, type EditingKind } from "../stores/ui";
import { EventForm } from "../forms/EventForm";
import { DocumentForm } from "../forms/DocumentForm";

export function Detail() {
  const selectedId = useUi((s) => s.selectedId);
  const editing = useUi((s) => s.editing);
  const openEdit = useUi((s) => s.openEdit);
  const openCreate = useUi((s) => s.openCreate);
  const closeEditing = useUi((s) => s.closeEditing);
  const editingId = editing?.editingId ?? null;
  const { data: node } = useNode(editingId ?? selectedId);
  const del = useDelete();

  if (editing && (editing.kind === "event" || editing.kind === "document")) {
    const Form = editing.kind === "event" ? EventForm : DocumentForm;
    return (
      <Form
        editingDetail={editingId && node ? node : null}
        onDone={closeEditing}
      />
    );
  }

  if (!node) {
    return (
      <div className="detail empty">
        <p>Select a node, or create:</p>
        <button onClick={() => openCreate("event")}>New Event</button>
        <button onClick={() => openCreate("document")}>New Document</button>
      </div>
    );
  }

  return (
    <div className="detail">
      <header>
        <span className={`kind-dot ${node.kind}`} />
        <h2>{node.title}</h2>
      </header>
      {node.problems.length > 0 && (
        <ul className="problems">
          {node.problems.map((p, i) => (
            <li key={i} className={p.severity}>
              {p.code}: {p.message}
            </li>
          ))}
        </ul>
      )}
      <pre className="body">{node.body}</pre>
      {(node.outbound.length > 0 || node.inbound.length > 0) && (
        <section className="links">
          <h3>Links</h3>
          {node.outbound.map((l, i) => (
            <div key={i}>
              {l.relation} → {l.other_title ?? l.other_id}
              {!l.other_title && " (dangling)"}
            </div>
          ))}
          {node.inbound.map((l, i) => (
            <div key={i}>
              {l.other_title ?? l.other_id} → {l.relation} (this)
            </div>
          ))}
        </section>
      )}
      <footer>
        <button
          onClick={() => openEdit(node.kind as EditingKind, node.id)}
        >
          Edit
        </button>
        <button onClick={() => del.mutate(node.id)}>Delete</button>
      </footer>
    </div>
  );
}
