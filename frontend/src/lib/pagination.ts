/**
 * The page to show instead of `page`, when the server's answer says it no longer exists
 * (its rows were deleted), or null when `page` stands.
 */
export function lastExistingPage(
  page: number,
  { items, total, page_size }: { items: unknown[]; total: number; page_size: number },
): number | null {
  if (items.length || total === 0) return null;
  const last = Math.ceil(total / page_size);
  return page > last ? last : null;
}
