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

  it("shows kind selector buttons for all 5 kinds", () => {
    resetStore();
    render(
      <Wrapper>
        <EditModal />
      </Wrapper>,
    );
    for (const label of ["Event", "Document", "Entity", "Concept", "Claim"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("clicking Document kind switches the form", () => {
    resetStore();
    render(
      <Wrapper>
        <EditModal />
      </Wrapper>,
    );
    fireEvent.click(screen.getByText("Document"));
    // Document form shows URL field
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
