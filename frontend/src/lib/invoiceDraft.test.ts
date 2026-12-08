import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import { hasLeftDraft } from "@/lib/invoiceDraft";
import type { InvoiceStatus } from "@/types/invoice";

const reading = (status: InvoiceStatus) => vi.fn(() => Promise.resolve({ status }));
const refused = new ApiError(409, "Only a draft invoice can be changed or deleted");

describe("hasLeftDraft", () => {
  it.each(["issued", "void"] as const)("is true once the invoice is %s", async (status) => {
    expect(await hasLeftDraft(refused, reading(status))).toBe(true);
  });

  it("is false when the refusal was about something else and it is still a draft", async () => {
    expect(await hasLeftDraft(refused, reading("draft"))).toBe(false);
  });

  it.each([new ApiError(422, "x"), new ApiError(404, "x"), new Error("x")])(
    "does not read the invoice again after %o",
    async (err) => {
      const read = reading("issued");
      expect(await hasLeftDraft(err, read)).toBe(false);
      expect(read).not.toHaveBeenCalled();
    },
  );

  it("is false when the invoice cannot be read", async () => {
    const read = () => Promise.reject(new ApiError(500, "x"));
    expect(await hasLeftDraft(refused, read)).toBe(false);
  });
});
