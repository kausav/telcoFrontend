/**
 * Naming and typing rules for the variables of a schema under review. They mirror the backend (core/variable_contract.py), so a
 * mistake is shown while the reviewer types and not only when the schema is approved. The backend remains the authority.
 */

export const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export const DTYPES = ['string', 'integer', 'float', 'boolean', 'date', 'datetime'] as const;

const NUMERIC_GENERATORS = new Set(['uniform_int', 'uniform', 'lognormal', 'lognormal_int', 'beta', 'uniform_bounded', 'segment_range']);
const TEMPORAL_GENERATORS = new Set(['recent_datetime', 'recent_date', 'ts_offset', 'ts_add_field', 'date_offset', 'date_offset_range']);
const TEXT_GENERATORS = new Set([
  'semantic_string', 'generic', 'semantic_event', 'uuid_string', 'email_string', 'uri_string', 'ipv4_string', 'ipv6_string',
  'pattern_string', 'prefixed_int', 'prefixed_uuid', 'tx_id', 'e164_phone', 'id_mirror',
]);
const NUMERIC_TYPES = new Set(['integer', 'int', 'float', 'decimal', 'number', 'numeric']);
const TEMPORAL_TYPES = new Set(['date', 'datetime', 'timestamp']);

/** What two column names are compared by: lower case, letters and digits only (customer_id, Customer ID and customerId match). */
export const nameKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The first of `others` that `name` could be mistaken for, or undefined. */
export function similarName(name: string, others: readonly string[]): string | undefined {
  const key = nameKey(name);
  return key ? others.find(other => nameKey(other) === key) : undefined;
}

/** The types a variable made by `gen` may have: a generator that produces one kind of value only allows the types of that kind. */
export function dtypesFor(gen: string, current?: string): string[] {
  const g = gen.toLowerCase();
  let allowed: string[] = [...DTYPES];
  if (NUMERIC_GENERATORS.has(g)) allowed = allowed.filter(t => NUMERIC_TYPES.has(t));
  else if (TEMPORAL_GENERATORS.has(g)) allowed = allowed.filter(t => TEMPORAL_TYPES.has(t));
  else if (TEXT_GENERATORS.has(g)) allowed = ['string'];
  const now = (current ?? '').toLowerCase();
  return now && !allowed.includes(now) ? [now, ...allowed] : allowed;
}

/** The few name conventions the backend enforces (a *_flag is boolean, an *_amount a number, an *_at a date). */
export function nameTypeProblem(name: string, dtype: string): string | null {
  const n = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const t = dtype.toLowerCase();
  if ((n.endsWith('_flag') || /^(is|has|can|should)_/.test(n)) && !['boolean', 'bool'].includes(t)) return `"${name}" reads like a yes/no column, so its type must be boolean`;
  if (/(_count|_days|_hours|_minutes|_seconds|_duration|_amount|_price|_balance|_rate|_score|_percent|_percentage|_ratio|_quantity|_limit)$/.test(n) && !NUMERIC_TYPES.has(t))
    return `"${name}" reads like a number, so its type must be integer or float`;
  if (/(_timestamp|_datetime|_at|_date)$/.test(n) && !TEMPORAL_TYPES.has(t)) return `"${name}" reads like a date, so its type must be date or datetime`;
  return null;
}

/** Why `name` cannot be used for a column next to `others`, or null when it can. */
export function nameProblem(name: string, others: readonly string[]): string | null {
  const clean = name.trim();
  if (!clean) return 'Give the variable a name';
  if (!NAME_PATTERN.test(clean)) return 'Name must start with a letter or underscore and use only letters, digits and underscores (no spaces)';
  const exact = others.find(other => other.toLowerCase() === clean.toLowerCase());
  if (exact) return `"${exact}" already exists in the schema`;
  const alike = similarName(clean, others);
  if (alike) return `"${clean}" is too close to the existing column "${alike}". Two columns must not share a name, even when only capitalisation, spaces or underscores differ`;
  return null;
}
