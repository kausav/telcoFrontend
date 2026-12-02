import type { ErCategoryScore, ErCellValue, ErDataResponse, ErFieldRule, ErModel, ErTable } from '../api/types';
import { drivenEntities } from './erModel';
import { ER_DATA_LIMITS } from './erInput';
import { zipText } from './zip';

/**
 * Rows asked for each entity: the person's number, or the default for an entity they have not set. Ids that left the model are dropped. An entity whose rows come
 * from its parents (a relationship says how many children each parent gets) is left out: the server works out its count, and asking for one would only be ignored.
 */
export function rowCountsFor(model: ErModel, chosen: Record<string, number>): Record<string, number> {
  const driven = drivenEntities(model);
  return Object.fromEntries(model.entities.filter(e => !driven.has(e.id)).map(e => [e.id, chosen[e.id] ?? ER_DATA_LIMITS.defaultRows]));
}

/** Why the counts cannot be generated, or null. The server checks the same limits; this saves the round trip. */
export function rowCountsProblem(counts: Record<string, number>): string | null {
  const values = Object.values(counts);
  if (values.some(n => !Number.isInteger(n) || n < 0)) return 'Row counts must be whole numbers, zero or more.';
  if (values.some(n => n > ER_DATA_LIMITS.maxRowsPerEntity)) return `One table can have at most ${ER_DATA_LIMITS.maxRowsPerEntity.toLocaleString()} rows.`;
  const total = values.reduce((sum, n) => sum + n, 0);
  if (total > ER_DATA_LIMITS.maxTotalRows) return `${total.toLocaleString()} rows is more than the ${ER_DATA_LIMITS.maxTotalRows.toLocaleString()} allowed at once.`;
  if (total === 0) return 'Ask for at least one row.';
  return null;
}

/** The seed typed into the box as a number the server accepts, or undefined (the server then picks one). */
export function parseSeed(text: string): number | undefined {
  const value = text.trim();
  if (!/^\d{1,10}$/.test(value)) return undefined;
  const n = Number(value);
  return n <= 2 ** 31 - 1 ? n : undefined;
}

const csvCell = (value: ErCellValue): string => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** One table as RFC 4180 CSV: a header row, then the rows, an empty value for null. */
export function tableToCsv(table: ErTable): string {
  const names = table.columns.map(c => c.name);
  return [names.map(csvCell).join(','), ...table.rows.map(row => names.map(name => csvCell(row[name] ?? null)).join(','))].join('\r\n') + '\r\n';
}

/** Every table as one JSON object: { "TableName": [rows] }. */
export function tablesToJson(tables: ErTable[]): string {
  return JSON.stringify(Object.fromEntries(tables.map(t => [t.entityName, t.rows])), null, 2);
}

/** A name safe to use as a file name. */
export const fileSafe = (name: string, fallback: string): string => name.trim().replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '') || fallback;

/** One CSV file per table, with names that stay distinct even when two entities differ only in punctuation. */
export function csvFiles(tables: ErTable[]): { name: string; text: string }[] {
  const used = new Set<string>();
  return tables.map(table => {
    const base = fileSafe(table.entityName, 'table');
    let name = `${base}.csv`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}_${n}.csv`;
    used.add(name.toLowerCase());
    return { name, text: tableToCsv(table) };
  });
}

export const zipOfCsv = (tables: ErTable[]): Uint8Array => zipText(csvFiles(tables));

/** A rule in a few words, for the list of how values were chosen. */
export function describeRule(rule: ErFieldRule): string {
  switch (rule.kind) {
    case 'sequence': return `running number${rule.prefix ? ` (${rule.prefix}000001, …)` : ''}`;
    case 'uuid': return 'unique id (UUID)';
    case 'choice': {
      const values = (rule.choices ?? []).map(c => String(c.value));
      return `one of ${values.slice(0, 5).join(', ')}${values.length > 5 ? `, … (${values.length})` : ''}`;
    }
    case 'integer': return `whole number ${rule.min} to ${rule.max}${rule.skewed ? ', mostly low' : ''}`;
    case 'decimal': return `number ${rule.min} to ${rule.max}${rule.skewed ? ', mostly low' : ''}`;
    case 'boolean': return `true or false (${Math.round((rule.trueRate ?? 0.5) * 100)}% true)`;
    case 'date': case 'datetime': return `${rule.kind} from ${rule.start ?? '1 year ago'} to ${rule.end ?? 'now'}`;
    case 'semantic': return (rule.semantic ?? 'text').replace(/_/g, ' ');
    case 'pattern': return `pattern ${rule.pattern}`;
    case 'constant': return `always ${String(rule.value)}`;
    default: return 'short text';
  }
}

/** Foreign-key and integrity facts in one sentence for the banner. */
export function integritySummary(check: ErDataResponse['check']): string {
  const links = check.links.length;
  const parts = [`${links} ${links === 1 ? 'relationship' : 'relationships'} linked, ${check.links.reduce((s, l) => s + l.orphans, 0)} orphan rows`];
  parts.push(check.duplicateKeys.length ? `repeated keys in ${check.duplicateKeys.join(', ')}` : 'keys and unique columns distinct');
  if (check.emptyRequired.length) parts.push(`empty required values in ${check.emptyRequired.join(', ')}`);
  const rules = (check.ruleChecks ?? []).filter(r => r.applied);
  if (rules.length) {
    const broken = rules.filter(r => !r.ok);
    parts.push(broken.length ? `business rules broken: ${broken.map(r => r.name || r.entity).join(', ')}` : `${rules.length} business ${rules.length === 1 ? 'rule' : 'rules'} held`);
  }
  return parts.join(' · ');
}

/** A category's pass rate for display. Rounded down, so a category with any failure never reads 100%; "not checked" when nothing was evaluated. */
export function rateText(score: Pick<ErCategoryScore, 'passRate' | 'violations'>): string {
  if (score.passRate === null || score.passRate === undefined) return 'not checked';
  if (score.violations === 0) return '100%';
  return `${Math.min(99.9, Math.floor(score.passRate * 1000) / 10).toFixed(1)}%`;
}
