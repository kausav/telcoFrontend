import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { SchemaVariable } from '../api/types';
import { DTYPES, dtypesFor, nameProblem, nameTypeProblem } from '../lib/variableRules';

/**
 * Add or edit one variable of the schema being reviewed (step 2, before POST /scenario/confirm).
 *
 * What a reviewer may change follows the backend:
 *  - `full`    a variable the reviewer added: everything.
 *  - `limited` a proposed variable the application owns: its name, its type (among those its generator can produce), description,
 *              nullable, its generation parameters (the keys it already has) and, optionally, its sequence. Columns that refer to a
 *              renamed variable follow the new name when the schema is approved.
 *  - `locked`  a variable owned by the database: only its sequence (change the definition in the database instead).
 *
 * Where a column sits in the delivered data is set by the system (customer before account, a start date before its end date, ...).
 * The reviewer is never asked for it: the field is optional and only there to override the automatic place.
 */
export type VariableAccess = 'full' | 'limited' | 'locked';

export type VariableSave =
  | { kind: 'definition'; definition: Record<string, unknown> }
  | { kind: 'changes'; changes: Record<string, unknown> };

interface Props {
  mode: 'add' | 'edit';
  access: VariableAccess;
  /** The definition being edited (edit) */
  variable?: SchemaVariable;
  /** Names of every column in the schema, to pick dependencies from and to refuse duplicates */
  columnNames: string[];
  transactional: boolean;
  onSave: (result: VariableSave) => void;
  onClose: () => void;
}

type ParamField = { key: string; label: string; kind: 'number' | 'text' | 'list'; hint?: string; required?: boolean };
interface Generator {
  value: string;
  label: string;
  dtype: string;
  params: ParamField[];
  help: string;
}

/** The generators a reviewer can set up with a few plain fields. The rest are offered under "Advanced" with a JSON box. */
const GENERATORS: Generator[] = [
  { value: 'weighted_choice', label: 'Pick from a list of values', dtype: 'string', help: 'Each row gets one of the values; weights make some more common.',
    params: [{ key: 'choices', label: 'Values', kind: 'list', hint: 'comma separated, e.g. web, app, branch', required: true },
             { key: 'weights', label: 'Weights', kind: 'list', hint: 'optional, one per value, e.g. 0.6, 0.3, 0.1' }] },
  { value: 'uniform_int', label: 'Whole number in a range', dtype: 'integer', help: 'Evenly spread between a minimum and a maximum.',
    params: [{ key: 'min', label: 'Minimum', kind: 'number', required: true }, { key: 'max', label: 'Maximum', kind: 'number', required: true }] },
  { value: 'uniform', label: 'Decimal number in a range', dtype: 'float', help: 'Evenly spread between a minimum and a maximum.',
    params: [{ key: 'min', label: 'Minimum', kind: 'number', required: true }, { key: 'max', label: 'Maximum', kind: 'number', required: true }] },
  { value: 'prefixed_int', label: 'Identifier: prefix + number', dtype: 'string', help: 'Like C000123: a fixed prefix and a number of a set length.',
    params: [{ key: 'prefix', label: 'Prefix', kind: 'text', required: true }, { key: 'digits', label: 'Digits', kind: 'number', required: true }] },
  { value: 'pattern_string', label: 'Text from a pattern', dtype: 'string', help: 'Letters and digits laid out as the pattern says.',
    params: [{ key: 'pattern', label: 'Pattern', kind: 'text', hint: 'e.g. AA-9999', required: true }] },
  { value: 'recent_datetime', label: 'Recent date and time', dtype: 'datetime', help: 'A timestamp within the last number of days.',
    params: [{ key: 'days_back', label: 'Days back', kind: 'number', required: true }] },
  { value: 'recent_date', label: 'Recent date', dtype: 'date', help: 'A date within the last number of days.',
    params: [{ key: 'days_back', label: 'Days back', kind: 'number', required: true }] },
  { value: 'constant', label: 'Same value on every row', dtype: 'string', help: 'One fixed value.',
    params: [{ key: 'value', label: 'Value', kind: 'text', required: true }] },
  { value: 'formula', label: 'Calculated from other columns', dtype: 'float', help: 'An expression over other columns, e.g. transaction_amount * 0.02.', params: [] },
  { value: 'semantic_string', label: 'Realistic text', dtype: 'string', help: 'Free text that fits the column name and description.', params: [] },
  { value: 'uuid_string', label: 'Unique id (UUID)', dtype: 'string', help: 'A random unique identifier.', params: [] },
];
const SIMPLE = new Set(GENERATORS.map(g => g.value));
const ADVANCED = ['beta', 'dependent_choice', 'e164_phone', 'generic', 'id_mirror', 'ipv4_string', 'ipv6_string', 'lognormal', 'lognormal_int',
  'prefixed_uuid', 'segment_range', 'semantic_event', 'ts_add_field', 'ts_offset', 'date_offset', 'date_offset_range', 'tx_id', 'uniform_bounded',
  'uri_string', 'weighted_bucket', 'email_string'];

const NUMERIC = new Set(['integer', 'int', 'float', 'decimal', 'number', 'numeric']);
const BOOLEAN = new Set(['boolean', 'bool']);

const scalar = (text: string, dtype: string): string | number | boolean => {
  const t = text.trim();
  if (NUMERIC.has(dtype)) return Number(t);
  if (BOOLEAN.has(dtype)) return t.toLowerCase() === 'true';
  return t;
};

const asText = (value: unknown): string => (Array.isArray(value) ? value.map(String).join(', ') : value === undefined || value === null ? '' : String(value));

const FIELD = 'w-full p-1.5 bg-white border border-[#D3D2CE] rounded-xs text-xs focus-techm disabled:bg-[#F1F0EC] disabled:text-[#6B6A66]';
const LABEL = 'block text-[10px] font-mono text-[#4A4A48] uppercase mb-0.5';

export default function VariableModal({ mode, access, variable, columnNames, transactional, onSave, onClose }: Props) {
  const full = access === 'full';
  const locked = access === 'locked';
  const initial = variable ?? ({ name: '' } as SchemaVariable);
  const initialName = String(initial.name ?? '');
  const initialDtype = String(initial.dtype ?? '').toLowerCase();
  const initialGen = String(initial.gen ?? (full ? 'weighted_choice' : ''));
  const generator = GENERATORS.find(g => g.value === initialGen);

  const [name, setName] = useState(String(initial.name ?? ''));
  const [dtype, setDtype] = useState(String(initial.dtype ?? generator?.dtype ?? 'string').toLowerCase());
  const [gen, setGen] = useState(initialGen);
  const [description, setDescription] = useState(String(initial.description ?? ''));
  const [nullable, setNullable] = useState(Boolean(initial.nullable));
  const [formula, setFormula] = useState(String(initial.formula ?? ''));
  const [scope, setScope] = useState(String(initial.scope ?? 'transaction'));
  const [sequence, setSequence] = useState(typeof initial.sequence === 'number' ? String(initial.sequence) : '');
  const [dependsOn, setDependsOn] = useState<string[]>(Array.isArray(initial.depends_on) ? initial.depends_on.map(String) : []);
  const initialParams = (initial.params ?? {}) as Record<string, unknown>;
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initialParams).map(([k, v]) => [k, asText(v)])));
  const [json, setJson] = useState(() => JSON.stringify(initialParams, null, 2));
  const [error, setError] = useState('');
  const firstField = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const current = GENERATORS.find(g => g.value === gen);
  const guided = SIMPLE.has(gen);
  const others = useMemo(() => columnNames.filter(c => c.toLowerCase() !== name.trim().toLowerCase()), [columnNames, name]);
  // The columns this name is compared with: every other column (not the variable itself, which keeps its place when only re-saved).
  const rivals = useMemo(() => columnNames.filter(c => !(mode === 'edit' && c === initialName)), [columnNames, mode, initialName]);
  const nameChanged = name.trim() !== initialName;
  const typeOptions = useMemo(() => (full ? [...new Set([dtype, ...DTYPES])] : dtypesFor(gen, dtype)), [full, gen, dtype]);
  // Shown while typing; empty when nothing was changed (a proposed name is not re-checked against itself).
  const liveNameProblem = !locked && nameChanged && name.trim() !== '' ? nameProblem(name, rivals) : null;

  useEffect(() => {
    firstField.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pickGenerator = (value: string) => {
    setGen(value);
    setValues({});
    setJson('{}');
    const g = GENERATORS.find(x => x.value === value);
    if (g) setDtype(g.dtype);
    if (value !== 'formula') setFormula('');
  };

  /** The generation parameters as the form states them (the backend accepts only keys the variable already has when editing). */
  const buildParams = (): Record<string, unknown> => {
    if (!guided) {
      let parsed: unknown;
      try { parsed = json.trim() ? JSON.parse(json) : {}; } catch { throw new Error('Parameters must be valid JSON, e.g. {"min": 1, "max": 9}'); }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Parameters must be a JSON object');
      return parsed as Record<string, unknown>;
    }
    const params: Record<string, unknown> = {};
    for (const field of current?.params ?? []) {
      const raw = (values[field.key] ?? '').trim();
      if (!raw) {
        if (field.required && full) throw new Error(`${field.label} is required`);
        continue;
      }
      if (field.kind === 'number') {
        if (!Number.isFinite(Number(raw))) throw new Error(`${field.label} must be a number`);
        params[field.key] = Number(raw);
      } else if (field.kind === 'list') {
        const items = raw.split(',').map(s => s.trim()).filter(Boolean);
        if (field.key === 'weights') {
          const nums = items.map(Number);
          if (nums.some(n => !Number.isFinite(n) || n < 0)) throw new Error('Weights must be numbers of zero or more');
          params.weights = nums;
        } else {
          const typed = items.map(item => scalar(item, dtype));
          if ((NUMERIC.has(dtype)) && typed.some(v => !Number.isFinite(v as number))) throw new Error('Values must be numbers for this type');
          params[field.key] = typed;
        }
      } else {
        params[field.key] = field.key === 'value' ? scalar(raw, dtype) : raw;
      }
    }
    if (full && gen === 'weighted_choice') {
      const choices = (params.choices as unknown[]) ?? [];
      if (choices.length < 1) throw new Error('Give at least one value');
      const weights = params.weights as number[] | undefined;
      if (weights && weights.length !== choices.length) throw new Error(`Give ${choices.length} weights, one per value (or none)`);
      if (!weights) params.weights = choices.map(() => Number((1 / choices.length).toFixed(6)));
    }
    if ((gen === 'uniform' || gen === 'uniform_int') && 'min' in params && 'max' in params && Number(params.min) > Number(params.max)) throw new Error('Minimum cannot be above the maximum');
    if ((gen === 'recent_datetime' || gen === 'recent_date') && 'days_back' in params) {
      if (!(Number(params.days_back) > 0)) throw new Error('Days back must be above zero');
    }
    return params;
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const seq = sequence.trim() === '' ? null : Number(sequence);
      if (seq !== null && !(Number.isInteger(seq) && seq >= 0)) throw new Error('Sequence must be a whole number of zero or more (or leave it empty)');
      if (locked) {
        if (seq === (typeof initial.sequence === 'number' ? initial.sequence : null)) { onClose(); return; }
        onSave({ kind: 'changes', changes: seq === null ? {} : { sequence: seq } });
        return;
      }
      if (full) {
        const clean = name.trim();
        const taken = nameProblem(clean, rivals);
        if (taken) throw new Error(taken);
        const problem = nameTypeProblem(clean, dtype);
        if (problem) throw new Error(problem);
        if (gen === 'formula' && !formula.trim()) throw new Error('A calculated column needs a formula');
        const params = gen === 'formula' ? {} : buildParams();
        const depends = dependsOn.filter(d => columnNames.some(c => c === d));
        const definition: Record<string, unknown> = { name: clean, dtype, gen, params, description: description.trim(), nullable, depends_on: depends };
        if (gen === 'formula') definition.formula = formula.trim();
        if (transactional) definition.scope = scope;
        if (seq !== null) definition.sequence = seq;
        onSave({ kind: 'definition', definition });
        return;
      }
      // limited: only what changed
      const changes: Record<string, unknown> = {};
      const clean = name.trim();
      if (clean !== initialName) {
        const taken = nameProblem(clean, rivals);
        if (taken) throw new Error(taken);
        changes.name = clean;
      }
      if (dtype.toLowerCase() !== initialDtype) {
        if (!typeOptions.includes(dtype)) throw new Error(`"${gen}" cannot produce ${dtype}; choose ${dtypesFor(gen).join(' or ')}`);
        changes.dtype = dtype;
      }
      if (changes.name !== undefined || changes.dtype !== undefined) {
        const problem = nameTypeProblem(clean, dtype);
        if (problem) throw new Error(problem);
      }
      if (description.trim() !== String(initial.description ?? '').trim()) changes.description = description.trim();
      if (nullable !== Boolean(initial.nullable)) changes.nullable = nullable;
      if (guided || gen) {
        const params = buildParams();
        const before = (initial.params ?? {}) as Record<string, unknown>;
        const merged = Object.fromEntries(Object.keys(before).map(k => [k, k in params ? params[k] : before[k]]));
        if (JSON.stringify(merged) !== JSON.stringify(before)) changes.params = merged;
      }
      if (seq !== null && seq !== initial.sequence) changes.sequence = seq;
      if (Object.keys(changes).length === 0) { onClose(); return; }
      onSave({ kind: 'changes', changes });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check the fields and try again');
    }
  };

  const title = mode === 'add' ? 'Add variable' : locked ? `Variable: ${initial.name}` : `Edit variable: ${initial.name}`;
  const paramFields = !guided || gen === 'formula' ? [] : (current?.params ?? []);
  // For a proposed variable only the parameters it already has can be changed.
  const editableKeys = full ? null : new Set(Object.keys(initialParams));

  return (
    <div className="wb-backdrop fixed inset-0 bg-[#0B0B0C]/55 z-50 flex items-center justify-center p-4" role="presentation">
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="variable-modal-title"
        className="wb-modal bg-white border border-[#D3D2CE] rounded-xs shadow-xl w-full max-w-xl max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between border-b border-[#D3D2CE] px-4 py-3">
          <h3 id="variable-modal-title" className="text-sm font-semibold text-[#0B0B0C]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-[#4A4A48] hover:text-[#0B0B0C]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 space-y-3 overflow-y-auto text-xs">
          {locked && (
            <p className="p-2 rounded-xs bg-[#F1F0EC] border border-[#D3D2CE] text-[#4A4A48]">
              This variable is defined in the database, so its definition cannot be changed here. Change it there, or delete it.
              You can only move it in the data.
            </p>
          )}
          {access === 'limited' && (
            <p className="p-2 rounded-xs bg-[#F1F0EC] border border-[#D3D2CE] text-[#4A4A48]">
              You can rename this variable, change its type, description, whether it may be empty and its values. How its values are produced
              stays as proposed, so the types offered are the ones that fit it. Two columns cannot share a name, even when only capitalisation,
              spaces or underscores differ. Columns that use this one follow a new name when you approve the schema.
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className={LABEL} htmlFor="var-name">Name</label>
              <input id="var-name" ref={el => { firstField.current = el; }} value={name} onChange={e => { setName(e.target.value); setError(''); }} disabled={locked}
                     placeholder="e.g. channel" className={`${FIELD} font-mono ${liveNameProblem ? 'border-[#9C1936]' : ''}`} autoComplete="off" spellCheck={false}
                     aria-invalid={liveNameProblem ? true : undefined} aria-describedby={liveNameProblem ? 'var-name-problem' : undefined} />
              {liveNameProblem && <p id="var-name-problem" role="status" className="mt-1 text-[11px] text-[#9C1936]">{liveNameProblem}</p>}
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className={LABEL} htmlFor="var-type">Data type</label>
              <select id="var-type" value={dtype} onChange={e => { setDtype(e.target.value); setError(''); }} disabled={locked} className={FIELD}>
                {typeOptions.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              {!full && !locked && typeOptions.length === 1 && <p className="mt-1 text-[11px] text-[#6B6A66]">Its values are always {typeOptions[0]}, so the type cannot change.</p>}
            </div>
          </div>

          <div>
            <label className={LABEL} htmlFor="var-gen">How values are produced</label>
            <select id="var-gen" value={gen} onChange={e => pickGenerator(e.target.value)} disabled={!full} className={FIELD}>
              <optgroup label="Common">
                {GENERATORS.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
              </optgroup>
              <optgroup label="Advanced (JSON parameters)">
                {[...new Set([...ADVANCED, ...(gen && !SIMPLE.has(gen) && !ADVANCED.includes(gen) ? [gen] : [])])].map(g => <option key={g} value={g}>{g}</option>)}
              </optgroup>
            </select>
            {current && <p className="mt-1 text-[11px] text-[#6B6A66]">{current.help}</p>}
          </div>

          {gen === 'formula' && (
            <div>
              <label className={LABEL} htmlFor="var-formula">Formula</label>
              <input id="var-formula" value={formula} onChange={e => setFormula(e.target.value)} disabled={!full}
                     placeholder="e.g. transaction_amount * 0.02" className={`${FIELD} font-mono`} spellCheck={false} />
              <p className="mt-1 text-[11px] text-[#6B6A66]">Use column names with + - * / and min, max, round. The columns it reads are picked up automatically.</p>
            </div>
          )}

          {guided && paramFields.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              {paramFields.map(field => {
                const readOnly = editableKeys !== null && !editableKeys.has(field.key);
                return (
                  <div key={field.key} className={field.kind === 'list' || field.kind === 'text' ? 'col-span-2' : ''}>
                    <label className={LABEL} htmlFor={`var-p-${field.key}`}>{field.label}{field.required && full ? ' *' : ''}</label>
                    <input
                      id={`var-p-${field.key}`}
                      type={field.kind === 'number' ? 'number' : 'text'}
                      value={values[field.key] ?? ''}
                      onChange={e => setValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                      disabled={locked || readOnly}
                      title={readOnly ? 'This variable has no such parameter, so it cannot be added here' : undefined}
                      placeholder={field.hint}
                      className={`${FIELD} ${field.kind === 'number' ? 'font-mono' : ''}`}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {!guided && gen !== '' && (
            <div>
              <label className={LABEL} htmlFor="var-json">Parameters (JSON)</label>
              <textarea id="var-json" value={json} onChange={e => setJson(e.target.value)} rows={4} disabled={locked}
                        className={`${FIELD} font-mono`} spellCheck={false} />
            </div>
          )}

          {full && gen !== 'formula' && others.length > 0 && (
            <div>
              <label className={LABEL}>Depends on (optional)</label>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 border border-[#D3D2CE] rounded-xs">
                {others.map(c => {
                  const on = dependsOn.includes(c);
                  return (
                    <button type="button" key={c} onClick={() => setDependsOn(prev => (on ? prev.filter(x => x !== c) : [...prev, c]))} aria-pressed={on}
                            className={`px-1.5 py-0.5 rounded-xs border text-[11px] font-mono cursor-pointer ${on ? 'bg-[#0B0B0C] text-white border-[#0B0B0C]' : 'bg-white text-[#4A4A48] border-[#D3D2CE] hover:border-[#0B0B0C]'}`}>
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className={LABEL} htmlFor="var-desc">Description</label>
            <textarea id="var-desc" ref={el => { if (!full) firstField.current = el; }} value={description} onChange={e => setDescription(e.target.value)} rows={2} disabled={locked}
                      placeholder="What this column means, in a sentence" className={FIELD} />
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <label className="flex items-center gap-2 text-xs text-[#0B0B0C] cursor-pointer">
              <input type="checkbox" checked={nullable} onChange={e => setNullable(e.target.checked)} disabled={locked} />
              <span>May be empty on some rows</span>
            </label>
            {full && transactional && (
              <div>
                <label className={LABEL} htmlFor="var-scope">Changes</label>
                <select id="var-scope" value={scope} onChange={e => setScope(e.target.value)} className={FIELD}>
                  <option value="transaction">on every row</option>
                  <option value="entity">once per customer / entity</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <label className={LABEL} htmlFor="var-seq">Sequence (optional)</label>
            <input id="var-seq" type="number" min={0} step={1} value={sequence} onChange={e => setSequence(e.target.value)}
                   placeholder="automatic" className={`${FIELD} w-32 font-mono`} />
            <p className="mt-1 text-[11px] text-[#6B6A66]">
              Leave empty and the model places the column in the story of the data (a customer before its account, a start before its end,
              then each event). A number overrides that: smaller comes first.
            </p>
          </div>

          {error && <p role="alert" className="p-2 rounded-xs bg-red-50 border border-red-200 text-[#9C1936]">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#D3D2CE] px-4 py-3">
          <button type="button" onClick={onClose} className="wb-ghost h-9 px-4 text-[13px] focus-techm">
            Cancel
          </button>
          <button type="submit" disabled={Boolean(liveNameProblem)} className="wb-btn h-9 px-4 text-[13px] focus-techm disabled:opacity-50 disabled:cursor-not-allowed">
            {mode === 'add' ? 'Add variable' : 'Save changes'}
          </button>
        </div>
      </form>
    </div>
  );
}