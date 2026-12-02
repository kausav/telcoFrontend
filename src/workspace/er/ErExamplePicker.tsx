import { useEffect, useRef, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { generateErSample } from '../../api/erApi';
import { getApiErrorMessage } from '../../api/client';
import type { ErInputType, ErSampleLayout, ErSampleRelationships, ErSampleResponse } from '../../api/types';
import { mimeFor, safeFileName } from '../../lib/erInput';
import { downloadBytes, downloadText } from '../../lib/exportData';
import { notify } from '../../lib/notify';
import { zipText } from '../../lib/zip';
import { Check } from './ErFields';
import { ErScenarioChooser, type ScenarioChoice } from './ErScenarioChooser';

/** Save the files of an example: one file as it is, several as a ZIP. */
function downloadExample(sample: ErSampleResponse) {
  const files = sample.sources.map(s => ({ name: safeFileName(s.name, `example.${sample.inputType}`), text: s.content }));
  if (files.length === 1) { downloadText(files[0].name, files[0].text, mimeFor(files[0].name)); return; }
  const base = safeFileName(sample.title || 'er-example', 'er-example').replace(/[\s_]+/g, '_').replace(/\.+$/, '');
  downloadBytes(`${base}_${sample.inputType}.zip`, zipText(files), 'application/zip');
}

/**
 * "Example files": shows what can be uploaded. The server writes CSV, JSON or SQL for a catalog scenario, and the person can load it into
 * the form (to try the feature) or download it (to see the format and make their own). Whether the files say how they join, and whether
 * JSON comes as one file per table or as one nested document, are options, because real uploads come both ways.
 */
export function ErExamplePicker({ inputType, label, disabled, onLoad }: {
  inputType: ErInputType;
  label: string;
  disabled: boolean;
  onLoad: (sample: ErSampleResponse) => void;
}) {
  const [relationships, setRelationships] = useState<ErSampleRelationships>('declared');
  const [nested, setNested] = useState(false);
  const [busy, setBusy] = useState<'load' | 'download' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const layout: ErSampleLayout = inputType === 'json' && nested ? 'single' : 'files';
  const run = async (choice: ScenarioChoice, action: 'load' | 'download') => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(action);
    setError(null);
    try {
      const sample = await generateErSample({
        inputType, relationships, layout, ...(choice.kind === 'journey' ? { journeyId: choice.id } : { scenarioId: choice.id }),
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (action === 'load') onLoad(sample); else downloadExample(sample);
      const rows = Object.values(sample.tables).reduce((sum, n) => sum + n, 0);
      notify(`${sample.title}: ${Object.keys(sample.tables).length} tables, ${rows.toLocaleString()} rows${action === 'load' ? ', loaded below' : ', downloaded'}.`, 'success');
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(getApiErrorMessage(e, 'The example could not be created.'));
    } finally {
      if (!controller.signal.aborted) setBusy(null);
    }
  };

  return (
    <div className="border border-[#0B0B0C]/15 rounded-xs bg-[#FAFAF8] p-2.5 space-y-2">
      <p className="text-[12px] text-[#4A4A48]">Not sure what to upload? Get example {label} files made from a scenario, to see the format or to try the feature.</p>
      <ErScenarioChooser name="Example" disabled={disabled || busy !== null} label="Example for this scenario">
        {choice => (
          <>
            <div className="flex items-center gap-x-4 gap-y-1 flex-wrap pt-0.5">
              <Check
                text="Files say how they join"
                title="Recommended: the example comes with the relationships written out (keys in SQL, a relationships.txt for CSV and JSON)"
                checked={relationships === 'declared'}
                onChange={on => setRelationships(on ? 'declared' : 'implied')}
              />
              {inputType === 'json' && (
                <Check text="One nested file" title="One JSON document with the children inside their parents, instead of one file per table" checked={nested} onChange={setNested} />
              )}
            </div>
            <p className="text-[11px] text-[#0B0B0C]/55">
              {relationships === 'declared' ? 'Joins are written out, which gives the best model.' : 'Joins are only implied by column names: the model has to work them out.'}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" disabled={!choice || disabled || busy !== null} onClick={() => choice && void run(choice, 'load')} className="wb-ghost h-8 px-2 text-[12px] justify-center">
                {busy === 'load' ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Designing…</> : 'Load into the form'}
              </button>
              <button type="button" disabled={!choice || disabled || busy !== null} onClick={() => choice && void run(choice, 'download')} className="wb-ghost h-8 px-2 text-[12px] justify-center">
                {busy === 'download' ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Designing…</> : <><Download className="w-3.5 h-3.5" aria-hidden="true" /> Download</>}
              </button>
            </div>
          </>
        )}
      </ErScenarioChooser>
      {error && <p role="alert" className="text-[12px] text-[#9C1936]">{error}</p>}
    </div>
  );
}
