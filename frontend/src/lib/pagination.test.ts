import { describe, expect, it } from "vitest";

import { lastExistingPage } from "@/lib/pagination";

const empty = (total: number) => ({ items: [], total, page_size: 50 });

describe("lastExistingPage", () => {
  it("is the last page holding rows when the page is past it", () => {
    expect(lastExistingPage(2, empty(50))).toBe(1);
    expect(lastExistingPage(5, empty(101))).toBe(3);
  });

  it("leaves a page that has rows, or a list with none at all", () => {
    expect(lastExistingPage(2, { items: [{}], total: 51, page_size: 50 })).toBeNull();
    expect(lastExistingPage(2, empty(0))).toBeNull();
  });

  it("leaves an empty answer for a page the total still reaches", () => {
    expect(lastExistingPage(2, empty(51))).toBeNull();
  });
});
