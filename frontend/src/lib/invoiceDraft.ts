import { ApiError } from "@/api/client";
import type { InvoiceStatus } from "@/types/invoice";

/** Whether a refused save or delete means the invoice on screen is no longer a draft, issued by
 * someone else in the meantime. A 409 has other causes (a project that cannot be invoiced),
 * where the typed values are still worth keeping, so the invoice is read again to tell them
 * apart. False when it cannot be read: nothing on screen is thrown away on a guess. */
export async function hasLeftDraft(
  err: unknown,
  readInvoice: () => Promise<{ status: InvoiceStatus }>,
): Promise<boolean> {
  if (!(err instanceof ApiError) || err.status !== 409) return false;
  try {
    return (await readInvoice()).status !== "draft";
  } catch {
    return false;
  }
}
