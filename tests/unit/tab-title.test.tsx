/** TabTitle names the browser tab after the record, also after Next has put the page's own title back. */
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TabTitle } from "@/components/shell/tab-title";

/** What Next does whenever it has read the page again: a new title element, the old one gone. */
function pageTitle(text: string) {
  document.head.querySelector("title")?.remove();
  const title = document.createElement("title");
  title.textContent = text;
  document.head.append(title);
}

beforeEach(() => pageTitle("Job · BICII Admin"));

describe("TabTitle", () => {
  it("names the tab after the record", () => {
    render(<TabTitle>J-000123 Giant TCR</TabTitle>);
    expect(document.title).toBe("J-000123 Giant TCR · BICII Admin");
  });

  it("names it again after a save, when the page's own title comes back", async () => {
    render(<TabTitle>J-000123 Giant TCR</TabTitle>);
    pageTitle("Job · BICII Admin");
    await vi.waitFor(() => expect(document.title).toBe("J-000123 Giant TCR · BICII Admin"));
  });

  it("follows the record's name", () => {
    const { rerender } = render(<TabTitle>P-000001 Tube</TabTitle>);
    rerender(<TabTitle>P-000001 Inner tube</TabTitle>);
    expect(document.title).toBe("P-000001 Inner tube · BICII Admin");
  });

  it("leaves the next page its own title", async () => {
    const { unmount } = render(<TabTitle>J-000123 Giant TCR</TabTitle>);
    pageTitle("Today · BICII Admin");
    unmount();
    await new Promise((done) => setTimeout(done));
    expect(document.title).toBe("Today · BICII Admin");
  });

  it("settles on a name with odd spaces", async () => {
    render(<TabTitle>{"B-000007  Trek\u00a0 Domane "}</TabTitle>);
    pageTitle("Bike · BICII Admin");
    await vi.waitFor(() => expect(document.title).toBe("B-000007 Trek Domane · BICII Admin"));
  });
});
