import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EditModal } from "./EditModal";
import { useUi } from "../stores/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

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
