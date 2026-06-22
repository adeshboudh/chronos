import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConnectPopup } from "./ConnectPopup";

vi.mock("../api/client", () => ({
  commands: {
    // event(a) -> entity(b): forward = [involves, related_to]; reverse entity->event = [related_to]
    relationsForPair: (from: string) =>
      Promise.resolve(from === "event" ? ["involves", "related_to"] : ["related_to"]),
  },
}));

function Wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("ConnectPopup", () => {
  it("lists the union of valid relations and confirms with relation + confidence", async () => {
    const onConfirm = vi.fn();
    render(
      <Wrapper>
        <ConnectPopup aKind="event" bKind="entity" x={0} y={0} onConfirm={onConfirm} onCancel={() => {}} />
      </Wrapper>,
    );
    await waitFor(() => expect(screen.getByText("involves")).toBeTruthy());
    expect(screen.getByText("related_to")).toBeTruthy();

    fireEvent.click(screen.getByText("involves"));
    fireEvent.click(screen.getByText("likely"));      // a confidence chip
    fireEvent.click(screen.getByText("Connect"));      // confirm button

    expect(onConfirm).toHaveBeenCalledWith("involves", "likely");
  });

  it("fires onCancel and not onConfirm when cancelled", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <Wrapper>
        <ConnectPopup aKind="event" bKind="entity" x={0} y={0} onConfirm={onConfirm} onCancel={onCancel} />
      </Wrapper>,
    );
    await waitFor(() => expect(screen.getByText("involves")).toBeTruthy());
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
