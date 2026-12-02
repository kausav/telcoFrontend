import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateErModel, getErStyles, validateErModel } from '../../api/erApi';
import { getApiErrorMessage } from '../../api/client';
import type { ErGenerateResponse, ErInputType, ErIssue, ErModel, ErSampleResponse, ErScenarioRef, ErStyle } from '../../api/types';
import { fileProblem, generateProblem, inputKind, isRelationshipsFile, ER_LIMITS } from '../../lib/erInput';
import { emptyModel, modelFromJson, newId, toJson, withLayout } from '../../lib/erModel';
import { notify } from '../../lib/notify';

/** One piece of input the person is working on: a file they chose, or text they pasted. */
export interface SourceDraft {
  id: string;
  name: string;
  content: string;
}

export type Selection = { kind: 'entity' | 'relationship'; id: string } | null;
type Status = 'idle' | 'generating' | 'error';

const STORAGE_KEY = 'modelos.source.er-model.v1';
const HISTORY_LIMIT = 60;
const VALIDATE_DELAY_MS = 600;

interface Doc { model: ErModel | null; past: ErModel[]; future: ErModel[] }
interface Saved {
  model: ErModel; inputType: ErInputType; modelName: string; notes: string;
  scenarios: ErScenarioRef[]; relationships: string; rules: string; style: string;
}

/** The last model, so a refresh does not lose the edits. Only the model, the chosen scenarios and the text boxes are kept: the sources can be megabytes. */
function loadSaved(): Saved | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<Saved>;
    const model = data.model ? modelFromJson(JSON.stringify(data.model)) : null;
    if (!model || !model.entities.length) return null;
    return {
      model, inputType: data.inputType ?? 'csv', modelName: data.modelName ?? '', notes: data.notes ?? '',
      scenarios: Array.isArray(data.scenarios) ? data.scenarios.filter(s => s && typeof s.id === 'string') : [],
      relationships: typeof data.relationships === 'string' ? data.relationships : '',
      rules: typeof data.rules === 'string' ? data.rules : '',
      style: typeof data.style === 'string' && data.style ? data.style : 'er',
    };
  } catch {
    return null;                                              // storage blocked or the saved text is damaged: start empty
  }
}

const emptyDrafts = (): Record<ErInputType, SourceDraft[]> => ({ csv: [], json: [], sql: [] });

/** The state and actions of the ER model page: the input, the model being edited (with undo), and the server's checks of it. */
export function useErModel() {
  const saved = useMemo(loadSaved, []);
  const [inputType, setInputTypeState] = useState<ErInputType>(saved?.inputType ?? 'csv');
  const [drafts, setDrafts] = useState<Record<ErInputType, SourceDraft[]>>(emptyDrafts);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [notes, setNotes] = useState(saved?.notes ?? '');
  const [modelName, setModelName] = useState(saved?.modelName ?? '');
  const [sampleTitle, setSampleTitle] = useState('');
  const [scenarios, setScenarios] = useState<ErScenarioRef[]>(saved?.scenarios ?? []);
  const [relationships, setRelationships] = useState(saved?.relationships ?? '');
  const [rulesText, setRulesText] = useState(saved?.rules ?? '');
  const [styleId, setStyleId] = useState(saved?.style ?? 'er');
  const [styles, setStyles] = useState<ErStyle[]>([]);

  // The model and its undo history change together, so they live in one value and every change is a pure function of the last one.
  const [doc, setDoc] = useState<Doc>({ model: saved?.model ?? null, past: [], future: [] });
  const { model, past, future } = doc;
  const [issues, setIssues] = useState<ErIssue[]>([]);
  const [selection, setSelection] = useState<Selection>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Pick<ErGenerateResponse, 'generatedBy' | 'inputSummary'> | null>(null);
  const [dirty, setDirty] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const validatedKey = useRef<string | null>(null);
  const sources = drafts[inputType];

  // ---- the input ---------------------------------------------------------------------------------------------------------------
  const setSources = useCallback((update: (current: SourceDraft[]) => SourceDraft[]) => {
    setDrafts(current => ({ ...current, [inputType]: update(current[inputType]) }));
  }, [inputType]);

  // The modelling styles come from the server (only 'er' can be used today; the others are listed so the choice is visible).
  useEffect(() => {
    const controller = new AbortController();
    getErStyles(controller.signal)
      .then(r => { setStyles(r.styles); setStyleId(current => (r.styles.some(x => x.id === current && x.available) ? current : r.default)); })
      .catch(() => { /* the styles are a nicety: without them the default style is used */ });
    return () => controller.abort();
  }, []);

  /** Adds a scenario or journey to the ones the model is drafted for. Returns a message when it cannot be added, null otherwise. */
  const addScenario = useCallback((ref: ErScenarioRef): string | null => {
    if (scenarios.some(s => s.id === ref.id)) return `"${ref.label}" is already chosen.`;
    if (scenarios.length >= ER_LIMITS.maxScenarios) return `At most ${ER_LIMITS.maxScenarios} scenarios can be used at once.`;
    setScenarios([...scenarios, { id: ref.id, label: ref.label, kind: ref.kind }]);
    return null;
  }, [scenarios]);
  const removeScenario = useCallback((id: string) => setScenarios(current => current.filter(s => s.id !== id)), []);

  const setInputType = useCallback((type: ErInputType) => { setInputTypeState(type); setActiveSource(null); }, []);

  /** Put a sample made by the server into the input boxes, as if the person had added those files. */
  const loadSample = useCallback((sample: Pick<ErSampleResponse, 'inputType' | 'sources' | 'notes' | 'title' | 'relationshipsText'>) => {
    const next = sample.sources.filter(s => !isRelationshipsFile(s.name)).map(s => ({ id: newId('src'), name: s.name, content: s.content }));   // the joins go in their own box
    setInputTypeState(sample.inputType);
    setDrafts(current => ({ ...current, [sample.inputType]: next }));
    setActiveSource(next[0]?.id ?? null);
    setNotes(sample.notes ?? '');
    setRelationships(sample.relationshipsText ?? '');                  // empty when the files declare (or only imply) the joins themselves
    setSampleTitle(sample.title);
    setError(null);
  }, []);

  const addFiles = useCallback(async (files: File[]) => {
    const problems: string[] = [];
    const added: SourceDraft[] = [];
    for (const file of files) {
      if (isRelationshipsFile(file.name)) {                                                    // a list of joins, not a table
        try {
          const lines = (await file.text()).split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#')).join('\n');
          if (lines) setRelationships(current => (current.trim() ? `${current.trimEnd()}\n${lines}` : lines));
          else problems.push(`"${file.name}" has no relationships in it.`);
        } catch {
          problems.push(`"${file.name}" could not be read.`);
        }
        continue;
      }
      const problem = fileProblem(inputType, file);
      if (problem) { problems.push(problem); continue; }
      try {
        added.push({ id: newId('src'), name: file.name, content: await file.text() });
      } catch {
        problems.push(`"${file.name}" could not be read.`);
      }
    }
    if (added.length) {
      setSources(current => [...current, ...added]);
      setActiveSource(added[0].id);
    }
    if (problems.length) notify(problems.join(' '), 'warning');
  }, [inputType, setSources]);

  const addBlankSource = useCallback(() => {
    const extension = inputType === 'sql' ? 'sql' : inputType;
    const draft: SourceDraft = { id: newId('src'), name: `pasted_${sources.length + 1}.${extension}`, content: '' };
    setSources(current => [...current, draft]);
    setActiveSource(draft.id);
  }, [inputType, sources.length, setSources]);

  const updateSource = useCallback((id: string, patch: Partial<Omit<SourceDraft, 'id'>>) => {
    setSources(current => current.map(s => (s.id === id ? { ...s, ...patch } : s)));
  }, [setSources]);

  const removeSource = useCallback((id: string) => {
    setSources(current => current.filter(s => s.id !== id));
    setActiveSource(current => (current === id ? null : current));
  }, [setSources]);

  // ---- the model ---------------------------------------------------------------------------------------------------------------
  /** Replace the model. `record: false` is for a change that is still going on (a drag): call `markHistory` once when it starts. */
  const edit = useCallback((update: (current: ErModel) => ErModel, record = true) => {
    setDoc(d => {
      if (!d.model) return d;
      const next = update(d.model);
      if (next === d.model) return d;
      return record ? { model: next, past: [...d.past.slice(-(HISTORY_LIMIT - 1)), d.model], future: [] } : { ...d, model: next };
    });
    setDirty(true);
  }, []);

  const markHistory = useCallback(() => {
    setDoc(d => (d.model ? { ...d, past: [...d.past.slice(-(HISTORY_LIMIT - 1)), d.model], future: [] } : d));
  }, []);

  const undo = useCallback(() => {
    setDoc(d => {
      const previous = d.past[d.past.length - 1];
      return previous && d.model ? { model: previous, past: d.past.slice(0, -1), future: [d.model, ...d.future] } : d;
    });
    setDirty(true);
  }, []);

  const redo = useCallback(() => {
    setDoc(d => {
      const [next, ...rest] = d.future;
      return next && d.model ? { model: next, past: [...d.past, d.model], future: rest } : d;
    });
    setDirty(true);
  }, []);

  const adopt = useCallback((next: ErModel | null, nextIssues: ErIssue[]) => {
    setDoc({ model: next ? withLayout(next) : null, past: [], future: [] });
    setIssues(nextIssues);
    setSelection(null);
    setDirty(false);
    validatedKey.current = null;
  }, []);

  /** `extra`: a scenario that is picked but not yet added as a chip; it is used, and kept, so picking one is enough. */
  const generate = useCallback(async (extra: ErScenarioRef[] = []) => {
    const chosen = [...scenarios, ...extra.filter(x => !scenarios.some(s => s.id === x.id))].slice(0, ER_LIMITS.maxScenarios);
    const filled = sources.filter(s => s.content.trim());
    const problem = generateProblem({ sources: filled, scenarioCount: chosen.length, relationships, rules: rulesText });
    if (problem) { setError(problem); return; }
    if (dirty && !window.confirm('Generating a new model replaces the one you have edited. Continue?')) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('generating');
    setError(null);
    try {
      const response = await generateErModel({
        ...(filled.length ? { inputType, sources: filled.map(s => ({ name: s.name, content: s.content })) } : {}),
        scenarioIds: chosen.filter(s => s.kind === 'scenario').map(s => s.id),
        journeyIds: chosen.filter(s => s.kind === 'journey').map(s => s.id),
        relationships: filled.length ? relationships.trim() || undefined : undefined,        // joins are declared between uploaded tables
        rules: rulesText.trim() || undefined,
        modelStyle: styleId,
        modelName: modelName.trim() || undefined,
        notes: notes.trim() || undefined,
      }, controller.signal);
      if (extra.length) setScenarios(chosen);
      const laidOut = withLayout(response.model);
      adopt(laidOut, response.issues);
      validatedKey.current = structureKey(laidOut);                  // the server has just checked exactly this model
      setResult({ generatedBy: response.generatedBy, inputSummary: response.inputSummary });
      setStatus('idle');
      notify(`ER model ready: ${response.model.entities.length} entities, ${response.model.relationships.length} relationships.`, 'success');
    } catch (e) {
      if (controller.signal.aborted) return;
      setStatus('error');
      setError(getApiErrorMessage(e, 'The ER model could not be generated.'));
    }
  }, [adopt, dirty, inputType, modelName, notes, relationships, rulesText, scenarios, sources, styleId]);

  const cancel = useCallback(() => { abortRef.current?.abort(); setStatus('idle'); }, []);

  const openModelFile = useCallback(async (file: File) => {
    try {
      const opened = modelFromJson(await file.text());
      if (!opened || opened.entities.length === 0) { notify('That file is not an ER model (it has no entities).', 'warning'); return; }
      if (dirty && !window.confirm('Opening a model replaces the one you have edited. Continue?')) return;
      adopt(opened, []);
      setResult(null);
    } catch {
      notify(`"${file.name}" could not be read.`, 'error');
    }
  }, [adopt, dirty]);

  const startBlank = useCallback(() => {
    if (dirty && !window.confirm('Starting a blank model replaces the one you have edited. Continue?')) return;
    adopt(emptyModel(), []);
    setResult(null);
  }, [adopt, dirty]);

  const clearModel = useCallback(() => {
    if (dirty && !window.confirm('Discard the model and your edits?')) return;
    adopt(null, []);
    setResult(null);
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* storage blocked: nothing to remove */ }
  }, [adopt, dirty]);

  // ---- the server checks every change to the model (debounced; positions do not count) ------------------------------------------
  const key = useMemo(() => (model ? structureKey(model) : null), [model]);
  useEffect(() => {
    if (!model || key === null || validatedKey.current === key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      validateErModel(model, controller.signal)
        .then(response => { validatedKey.current = key; setIssues(response.issues); })
        .catch(() => { /* a failed check leaves the last result on screen; the next edit checks again */ });
    }, VALIDATE_DELAY_MS);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, model]);

  useEffect(() => {
    if (!model) return;
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ model, inputType, modelName, notes, scenarios, relationships, rules: rulesText, style: styleId } satisfies Saved)); } catch { /* storage full or blocked: the model stays in the page */ }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [model, inputType, modelName, notes, scenarios, relationships, rulesText, styleId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const errorCount = issues.filter(i => i.severity === 'error').length;
  return {
    // input
    filledCount: sources.filter(s => s.content.trim()).length,
    scenarios, addScenario, removeScenario, relationships, setRelationships, rulesText, setRulesText, styleId, setStyleId, styles,
    inputType, setInputType, sampleTitle, sources, activeSource, setActiveSource, notes, setNotes, modelName, setModelName,
    loadSample, addFiles, addBlankSource, updateSource, removeSource,
    kind: inputKind(inputType),
    // model
    model, issues, errorCount, warningCount: issues.length - errorCount, selection, setSelection, dirty, result,
    edit, markHistory, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0,
    generate, cancel, status, error, openModelFile, startBlank, clearModel,
    modelJson: model ? toJson(model) : '',
  };
}

/** The model without where its entities are drawn, so moving a box does not ask the server to check it again. */
function structureKey(model: ErModel): string {
  return JSON.stringify({ ...model, entities: model.entities.map(e => ({ ...e, position: null })) });
}
