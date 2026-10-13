/**
 * The same normalisation as normalize_phone() in the database, so a search
 * typed as "098100 00001" finds the customer stored as +919810000001.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  const raw = input ?? "";
  const d = raw.replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 10 && /^[6-9]/.test(d)) return `+91${d}`;
  if (d.length === 11 && /^0[6-9]/.test(d)) return `+91${d.slice(1)}`;
  if (d.length === 12 && /^91[6-9]/.test(d)) return `+${d}`;
  if (d.length >= 8 && d.length <= 15 && /^\s*(\+|00)/.test(raw)) return `+${d.replace(/^00/, "")}`;
  return null;
}
