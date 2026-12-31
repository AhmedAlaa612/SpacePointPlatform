import { getCountries } from "@/lib/countries";
import { SearchableSelect } from "@/components/ui/SearchableSelect";

const LEGACY_CODE_MAP: Record<string, string> = {
  uae: "AE",
  ae: "AE",
  ksa: "SA",
  sa: "SA",
  egypt: "EG",
  eg: "EG",
  oman: "OM",
  om: "OM",
  bahrain: "BH",
  bh: "BH",
  kuwait: "KW",
  kw: "KW",
  qatar: "QA",
  qa: "QA",
  jordan: "JO",
  jo: "JO",
};

export function resolveCountryCode(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (LEGACY_CODE_MAP[lower]) return LEGACY_CODE_MAP[lower];
  const countries = getCountries();
  const match = countries.find(
    (c) => c.code.toLowerCase() === lower || c.name.toLowerCase() === lower,
  );
  return match ? match.code : trimmed.toUpperCase();
}

/** Shared country select (2026-08-08, upgraded to SearchableSelect 2026-12) —
 * same options everywhere a country is picked, sourced from `lib/countries.ts`.
 * `valueType="name"` (default) returns the display name; `valueType="code"`
 * returns the ISO-3166 alpha-2 code.
 */
export function CountrySelect({
  value,
  onChange,
  className,
  placeholder = "Select country...",
  disabled,
  ariaLabel,
  valueType = "name",
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  valueType?: "name" | "code";
}) {
  const countries = getCountries();
  const code = resolveCountryCode(value);
  const resolvedValue =
    valueType === "code"
      ? code
      : countries.find((c) => c.code === code)?.name ?? value;

  return (
    <SearchableSelect
      value={resolvedValue}
      onChange={onChange}
      options={countries.map((c) => ({
        value: valueType === "code" ? c.code : c.name,
        label: c.name,
        keywords: c.code,
      }))}
      placeholder={placeholder}
      searchPlaceholder="Search country..."
      ariaLabel={ariaLabel}
      disabled={disabled}
      className={className}
    />
  );
}

