import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProblemsPanel } from "./ProblemsPanel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

function Wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("ProblemsPanel", () => {
  it("renders the panel heading", () => {
    render(<Wrapper><ProblemsPanel onClose={vi.fn()} /></Wrapper>);
    expect(screen.getByText("Problems")).toBeTruthy();
  });

  it("calls onClose when close button is clicked", async () => {
    const onClose = vi.fn();
    render(<Wrapper><ProblemsPanel onClose={onClose} /></Wrapper>);
    screen.getByRole("button", { name: /✕/ }).click();
    expect(onClose).toHaveBeenCalled();
  });
});
