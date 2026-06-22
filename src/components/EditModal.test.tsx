import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { EditModal } from "./EditModal";
import { useUi } from "../stores/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const upsertNode = vi.fn((draft) =>
  Promise.resolve({ status: "ok", data: { id: draft.id ?? "new-id", kind: draft.kind } }),
);

vi.mock("../api/client", () => ({
  commands: {
    listNodes: () =>
      Promise.resolve({
        status: "ok",
        data: {
          items: [
            { id: "other-event", title: "Other Event", kind: "event" },
            { id: "some-doc", title: "Some Document", kind: "document" },
          ],
        },
      }),
    getNode: () => Promise.resolve({ status: "ok", data: null }),
    upsertNode: (draft: unknown) => upsertNode(draft),
  },
}));

const resetStore = () =>
  useUi.setState({ editing: { kind: "event", editingId: null }, selectedId: null });

function Wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("EditModal", () => {
  it("renders heading 'New node' when editingId is null", () => {
    resetStore();
    render(
      <Wrapper>
        <EditModal />
      </Wrapper>,
    );
    expect(screen.getByText("New node")).toBeTruthy();
  });

  it("shows all 5 kind labels (badge + link filter tabs)", () => {
    resetStore();
    render(
      <Wrapper>
        <EditModal />
      </Wrapper>,
    );
    for (const label of ["Event", "Document", "Entity", "Concept", "Claim"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("opening as document kind shows URL field", () => {
    useUi.setState({ editing: { kind: "document", editingId: null }, selectedId: null });
    render(
      <Wrapper>
        <EditModal />
      </Wrapper>,
    );
    expect(screen.getByPlaceholderText(/https/i)).toBeTruthy();
  });

  it("saves confidence + note + a source on a non-involves link", async () => {
    useUi.setState({ editing: { kind: "document", editingId: null }, selectedId: null });
    upsertNode.mockClear();
    render(
      <Wrapper>
        <EditModal />
      </Wrapper>,
    );

    fireEvent.change(screen.getByPlaceholderText(/name this document/i), {
      target: { value: "My Document" },
    });

    // add a "supports" link to "Other Event" via the link picker search
    fireEvent.change(screen.getByPlaceholderText(/search by title or id/i), {
      target: { value: "Other Event" },
    });
    fireEvent.click(await screen.findByText("Other Event"));

    // open the metadata disclosure for that link, set confidence + note
    fireEvent.click(screen.getByText(/meta/i));
    fireEvent.click(screen.getByText("disputed"));
    fireEvent.change(screen.getByPlaceholderText(/margin note/i), {
      target: { value: "from a secondary source" },
    });

    // attach a source document
    fireEvent.change(screen.getByPlaceholderText(/search documents to cite/i), {
      target: { value: "Some Document" },
    });
    fireEvent.click(await screen.findByText("Some Document"));

    fireEvent.click(screen.getByText("Save node"));

    await waitFor(() => expect(upsertNode).toHaveBeenCalled());
    const draft = upsertNode.mock.calls[0][0];
    expect(draft.links).toEqual([
      {
        to: "other-event",
        relation: "supports",
        role: null,
        confidence: "disputed",
        note: "from a secondary source",
        sources: ["some-doc"],
      },
    ]);
  });

  it("clicking Cancel closes the modal (editing becomes null)", () => {
    resetStore();
    render(
      <Wrapper>
        <EditModal />
      </Wrapper>,
    );
    fireEvent.click(screen.getByText("Cancel"));
    expect(useUi.getState().editing).toBeNull();
  });
});
