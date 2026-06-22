import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Markdown } from "./Markdown";

describe("Markdown", () => {
  it("renders basic markdown to HTML", () => {
    const { container } = render(<Markdown text="**bold** and `code`" />);
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.querySelector("code")?.textContent).toBe("code");
  });

  it("strips a script tag (sanitized — vault content isn't trusted)", () => {
    const { container } = render(<Markdown text={'<script>alert(1)</script>text'} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("text");
  });
});
