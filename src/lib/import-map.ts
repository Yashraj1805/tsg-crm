/**
 * Excel / CSV import: which spreadsheet column feeds which lead field.
 *
 * Exports from Bitrix, the OEM portals, CarDekho and the service-due lists
 * all name their columns differently, so headers are matched against known
 * aliases and the person importing confirms or corrects the guess.
 */
export const IMPORT_FIELDS = {
  phone: { label: "Phone", aliases: ["phone", "mobile", "mobileno", "mobilenumber", "contact", "contactno", "phonenumber", "customermobile", "dealcontactno"] },
  name: { label: "Customer name", aliases: ["name", "customername", "fullname", "contactname", "customer"] },
  email: { label: "Email", aliases: ["email", "emailid", "mail"] },
  city: { label: "City", aliases: ["city", "location", "district"] },
  alt_phone: { label: "Alternate phone", aliases: ["alternatephone", "alternatemobile", "altphone", "alternatemobilenumber", "whatsappnumber"] },
  model_name: { label: "Model", aliases: ["model", "carmodel", "newcarmodel", "interestedmodel", "vehiclemodel", "servicecarmodel"] },
  variant: { label: "Variant", aliases: ["variant"] },
  source_name: { label: "Source", aliases: ["source", "leadsource", "sourcename"] },
  campaign: { label: "Campaign", aliases: ["campaign", "campaignname"] },
  branch_name: { label: "Branch", aliases: ["branch", "showroom", "showroomlocation", "workshop", "bookingworkshop", "servicecentre"] },
  registration_no: { label: "Registration no.", aliases: ["registrationno", "regno", "vehicleregno", "registrationnumber", "vehicleregistrationnumber", "carregistrationnumber"] },
  vehicle_make: { label: "Vehicle make", aliases: ["make", "vehiclemake", "brand"] },
  vehicle_model: { label: "Vehicle model (service)", aliases: ["vehiclemodelservice"] },
  budget: { label: "Budget", aliases: ["budget"] },
  remarks: { label: "Remarks", aliases: ["remarks", "comments", "notes", "creremarks", "customerremarks"] },
  external_ref: { label: "External ID", aliases: ["id", "leadid", "enquiryid", "externalid"] },
} as const;

export type ImportField = keyof typeof IMPORT_FIELDS;
export type ColumnMapping = Record<string, ImportField | "">;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Best guess per header; each field is used at most once, first header wins. */
export function autoMap(headers: string[]): ColumnMapping {
  const used = new Set<ImportField>();
  const out: ColumnMapping = {};
  for (const h of headers) {
    const n = norm(h);
    const hit = (Object.keys(IMPORT_FIELDS) as ImportField[]).find(
      (f) => !used.has(f) && (IMPORT_FIELDS[f].aliases as readonly string[]).includes(n)
    );
    out[h] = hit ?? "";
    if (hit) used.add(hit);
  }
  return out;
}

/**
 * One spreadsheet row -> a create_or_merge_lead payload. `_row` is the
 * sheet's row number (header is row 1), so errors point at the right line.
 */
export function rowToPayload(
  row: Record<string, unknown>,
  mapping: ColumnMapping,
  base: Record<string, unknown>,
  sheetRow: number
): Record<string, unknown> {
  const p: Record<string, unknown> = { ...base, _row: sheetRow };
  for (const [header, field] of Object.entries(mapping)) {
    if (!field) continue;
    const v = row[header];
    if (v === undefined || v === null || String(v).trim() === "") continue;
    // Excel stores long phone numbers as numbers; String() keeps every digit.
    p[field] = field === "budget" ? Number(String(v).replace(/[^0-9.]/g, "")) || undefined : String(v).trim();
  }
  return p;
}
