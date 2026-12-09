/**
 * Keyset ("seek") pagination for lists ordered by (created_at desc, id desc).
 *
 * Offset paging reads and throws away every row before the page, which is
 * fine at a hundred leads and painful at lakhs. A cursor says "rows older
 * than this one", which the (company_id, created_at desc, id desc) index
 * answers directly however deep the page.
 */
export type Cursor = { t: string; id: string };

export function encodeCursor(c: Cursor): string {
  return Buffer.from(`${c.t}|${c.id}`, "utf8").toString("base64url");
}

export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const [t, id] = Buffer.from(raw, "base64url").toString("utf8").split("|");
    if (!t || !id || Number.isNaN(Date.parse(t))) return null;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    return { t, id };
  } catch {
    return null;
  }
}

/**
 * PostgREST filter for "after this cursor" in (created_at desc, id desc)
 * order: created_at < t, or the same instant and a smaller id.
 */
export function cursorFilter(c: Cursor): string {
  return `created_at.lt.${c.t},and(created_at.eq.${c.t},id.lt.${c.id})`;
}


/** Postgres sorts timestamps at microsecond precision and breaks ties by UUID. */
export function compareNewestFirst(a: { created_at: string; id: string }, b: { created_at: string; id: string }): number {
  const milliseconds = Date.parse(b.created_at) - Date.parse(a.created_at);
  if (milliseconds) return milliseconds;
  const fraction = (value: string) => Number((/\.(\d+)/.exec(value)?.[1] ?? "").padEnd(6, "0"));
  const microseconds = fraction(b.created_at) - fraction(a.created_at);
  if (microseconds) return microseconds;
  return a.id === b.id ? 0 : a.id > b.id ? -1 : 1;
}
