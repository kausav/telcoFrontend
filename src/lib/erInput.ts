import type { ErInputType, ErSource } from '../api/types';
import { formatBytes } from './csvImport';

/** The server refuses more than these (ER_MAX_* in the backend's config/constants.py); checking here saves the round trip. */
export const ER_LIMITS = {
  maxSources: 10, maxSourceBytes: 2 * 1024 * 1024, maxTotalBytes: 6 * 1024 * 1024,
  maxScenarios: 12, maxRelationshipsChars: 4000, maxRulesChars: 3000,
};

export interface ErInputKind {
  value: ErInputType;
  label: string;
  /** What one source is, in the person's words. */
  unit: string;
  accept: string;
  extension: RegExp;
  hint: string;
  placeholder: string;
}

export const ER_INPUT_KINDS: ErInputKind[] = [
  {
    value: 'csv', label: 'CSV', unit: 'file', accept: '.csv,.tsv,.txt,text/csv', extension: /\.(csv|tsv|txt)$/i,
    hint: 'One CSV per table, with a header row. Add several files to relate them, and say how under "Relationships" (or upload a relationships.txt).',
    placeholder: 'Paste CSV here: a header row, then the rows.',
  },
  {
    value: 'json', label: 'JSON', unit: 'file', accept: '.json,.jsonl,.ndjson,.txt,application/json', extension: /\.(json|jsonl|ndjson|txt)$/i,
    hint: 'One or several JSON files: a list of objects, one object, JSON Lines, or a JSON Schema. Nested objects and arrays become related entities.',
    placeholder: 'Paste JSON here.',
  },
  {
    value: 'sql', label: 'SQL', unit: 'script', accept: '.sql,.ddl,.txt,text/plain', extension: /\.(sql|ddl|txt)$/i,
    hint: 'CREATE TABLE statements; keys added with ALTER TABLE are read too. Other statements are ignored.',
    placeholder: 'Paste CREATE TABLE statements here.',
  },
];

/** The file that lists how the other files join. It is not a table: its lines go in the Relationships box, never in the sources. */
export const isRelationshipsFile = (name: string): boolean => /^relationships\.txt$/i.test(name.trim());

export const inputKind = (type: ErInputType): ErInputKind => ER_INPUT_KINDS.find(k => k.value === type) ?? ER_INPUT_KINDS[0];

/** A message when this file cannot be used as a source of the given type, or null when it can. */
export function fileProblem(type: ErInputType, file: File): string | null {
  const kind = inputKind(type);
  if (!kind.extension.test(file.name)) return `"${file.name}" is not a ${kind.label} ${kind.unit}.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > ER_LIMITS.maxSourceBytes) return `"${file.name}" is larger than ${formatBytes(ER_LIMITS.maxSourceBytes)}.`;
  return null;
}

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** What stops the sources from being sent, or null when they can go. Without sources the model comes from the chosen scenarios alone. */
export function sourcesProblem(sources: ErSource[], hasScenarios = false): string | null {
  const filled = sources.filter(s => s.content.trim());
  if (filled.length === 0) return hasScenarios ? null : 'Choose at least one scenario, or add your own files: upload, paste, or load an example.';
  if (filled.length > ER_LIMITS.maxSources) return `At most ${ER_LIMITS.maxSources} sources can be sent at once.`;
  let total = 0;
  for (const s of filled) {
    const size = byteLength(s.content);
    if (size > ER_LIMITS.maxSourceBytes) return `"${s.name || 'A source'}" is larger than ${formatBytes(ER_LIMITS.maxSourceBytes)}.`;
    total += size;
  }
  return total > ER_LIMITS.maxTotalBytes ? `The sources together are larger than ${formatBytes(ER_LIMITS.maxTotalBytes)}.` : null;
}

/** What stops a model from being drafted (the sources and the two text boxes), or null when it can go. */
export function generateProblem(input: { sources: ErSource[]; scenarioCount: number; relationships: string; rules: string }): string | null {
  if (input.scenarioCount > ER_LIMITS.maxScenarios) return `Choose at most ${ER_LIMITS.maxScenarios} scenarios at once.`;
  if (input.relationships.length > ER_LIMITS.maxRelationshipsChars) return `The relationships text is longer than ${ER_LIMITS.maxRelationshipsChars} characters.`;
  if (input.rules.length > ER_LIMITS.maxRulesChars) return `The business rules text is longer than ${ER_LIMITS.maxRulesChars} characters.`;
  return sourcesProblem(input.sources, input.scenarioCount > 0);
}

/** What the model will be drafted from, in words: used on the button and under it. */
export function draftingFrom(scenarioCount: number, fileCount: number): 'none' | 'scenarios' | 'files' | 'both' {
  if (scenarioCount > 0 && fileCount > 0) return 'both';
  if (scenarioCount > 0) return 'scenarios';
  return fileCount > 0 ? 'files' : 'none';
}

export const sizeOf = (text: string): string => formatBytes(byteLength(text));

/** The server refuses more than these (ER_DATA_* in the backend's config/constants.py); checking here saves the round trip. */
export const ER_DATA_LIMITS = { defaultRows: 50, maxRowsPerEntity: 20_000, maxTotalRows: 100_000 };

const MIME: Record<string, string> = { csv: 'text/csv;charset=utf-8', json: 'application/json', sql: 'text/plain;charset=utf-8' };
/** The MIME type to download a source with, from its file name. */
export const mimeFor = (fileName: string): string => MIME[fileName.split('.').pop()?.toLowerCase() ?? ''] ?? 'text/plain;charset=utf-8';

/** A file name that cannot break out of a download (no folders, no odd characters), keeping the extension. */
export const safeFileName = (name: string, fallback: string): string => name.trim().replace(/[\\/]+/g, '_').replace(/[^\p{L}\p{N}._ -]+/gu, '_').replace(/^[._]+/, '') || fallback;
