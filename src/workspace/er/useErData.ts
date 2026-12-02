import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateErData } from '../../api/erApi';
import { getApiErrorMessage } from '../../api/client';
import type { ErDataResponse, ErModel } from '../../api/types';
import { parseSeed, rowCountsFor, rowCountsProblem } from '../../lib/erData';
import { notify } from '../../lib/notify';

type Status = 'idle' | 'generating' | 'error';

/** The model without where its entities are drawn: moving a box must not make generated data look out of date. */
const structure = (model: ErModel): string => JSON.stringify({ ...model, entities: model.entities.map(e => ({ ...e, position: null })) });

/** The settings and the result of generating data from the ER model on screen. Nothing here is stored: the data lives in the page. */
export function useErData(model: ErModel | null, hasErrors: boolean) {
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [seed, setSeed] = useState('');
  const [nullRate, setNullRate] = useState(0);
  // Whether the AI chooses the values. Until the person decides, it is on for a model drafted from scenarios (the scenarios are what the
  // AI reads to pick fitting values) and off otherwise, because it costs an extra call.
  const [llmChoice, setUseLlm] = useState<boolean | null>(null);
  const [profileChoice, setUseProfile] = useState(true);
  const hasScenarios = (model?.scenarios?.length ?? 0) > 0;
  const useLlm = llmChoice ?? hasScenarios;
  /** True when some attribute carries what the uploaded data showed (values, a range, an empty share), so following it is a real choice. */
  const hasProfile = !!model?.entities.some(e => e.attributes.some(a => a.profile && !a.profile.sensitive));
  const useProfile = hasProfile && profileChoice;
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ErDataResponse | null>(null);
  const [generatedFor, setGeneratedFor] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const counts = useMemo(() => (model ? rowCountsFor(model, chosen) : {}), [model, chosen]);
  const total = useMemo(() => Object.values(counts).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0), [counts]);
  const countsProblem = model ? rowCountsProblem(counts) : null;
  const key = useMemo(() => (model ? structure(model) : null), [model]);
  /** True when the model was edited after the rows on screen were made. */
  const stale = !!result && generatedFor !== key;

  const setRows = useCallback((entityId: string, rows: number) => setChosen(current => ({ ...current, [entityId]: rows })), []);
  const setAllRows = useCallback((rows: number) => setChosen(() => Object.fromEntries((model?.entities ?? []).map(e => [e.id, rows]))), [model]);

  const generate = useCallback(async () => {
    if (!model || key === null) return;
    const problem = countsProblem;
    if (problem) { setError(problem); setStatus('error'); return; }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('generating');
    setError(null);
    try {
      const response = await generateErData({
        model, rowCounts: counts, seed: parseSeed(seed), nullRate: nullRate || undefined, useLlm, useProfile,
      }, controller.signal);
      setResult(response);
      setGeneratedFor(key);
      setStatus('idle');
      notify(`${response.totalRows.toLocaleString()} rows generated across ${response.tables.length} tables.`, response.check.ok && (response.report?.ok ?? true) ? 'success' : 'warning');
    } catch (e) {
      if (controller.signal.aborted) return;
      setStatus('error');
      setError(getApiErrorMessage(e, 'The data could not be generated.'));
    }
  }, [counts, countsProblem, key, model, nullRate, seed, useLlm, useProfile]);

  const cancel = useCallback(() => { abortRef.current?.abort(); setStatus('idle'); }, []);
  const discard = useCallback(() => { setResult(null); setGeneratedFor(null); setError(null); setStatus('idle'); }, []);

  // A model that is gone (discarded, replaced by nothing) takes its data with it; a request still running for it is dropped.
  useEffect(() => { if (!model) { abortRef.current?.abort(); discard(); } }, [model, discard]);
  useEffect(() => () => abortRef.current?.abort(), []);

  return {
    counts, total, countsProblem, setRows, setAllRows, seed, setSeed, nullRate, setNullRate, useLlm, setUseLlm, hasScenarios, hasProfile, useProfile, setUseProfile,
    status, error, result, stale, generate, cancel, discard,
    canGenerate: !!model && model.entities.length > 0 && !hasErrors && !countsProblem && status !== 'generating',
  };
}

export type ErData = ReturnType<typeof useErData>;
