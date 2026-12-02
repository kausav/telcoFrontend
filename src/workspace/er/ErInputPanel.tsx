import { useId, useState } from 'react';
import { Download, FileText, Plus, RefreshCw, Upload, X } from 'lucide-react';
import { BtnLabel } from '../../components/BtnLabel';
import { ER_INPUT_KINDS, ER_LIMITS, draftingFrom as draftingFromCounts, mimeFor, safeFileName, sizeOf } from '../../lib/erInput';
import { notify } from '../../lib/notify';
import { downloadBytes, downloadText } from '../../lib/exportData';
import { zipText } from '../../lib/zip';
import { ErExamplePicker } from './ErExamplePicker';
import { ErScenarioChooser, type ScenarioChoice } from './ErScenarioChooser';
import { FIELD } from './ErFields';
import type { useErModel } from './useErModel';

type ErState = ReturnType<typeof useErModel>;

const GENERATE_LABEL = {
  none: 'Generate ER model',
  scenarios: 'Generate from scenarios',
  files: 'Generate from your files',
  both: 'Generate from scenarios and files',
} as const;

const DRAFTING_NOTE = {
  none: 'Choose a scenario, or add your own files, to enable this.',
  scenarios: 'The model is designed from the scenarios alone.',
  files: 'The model follows your files. Joins you list under Relationships are used as written.',
  both: 'The model follows your files; where a scenario needs more, extra entities are added and marked "from scenario".',
} as const;

function Section({ step, title, hint, children }: { step: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 pt-3 border-t border-[#D3D2CE] first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-[14px] font-medium leading-tight"><span className="wb-cap text-[#E31837] mr-1.5">{step}</span>{title}</h3>
        {hint && <p className="mt-0.5 text-[12px] text-[#4A4A48]">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * The left-hand pane. A model can be drafted from catalog scenarios, from the person's own CSV / JSON / SQL files, or from both.
 * Declared relationships are encouraged (they win over what the model works out); business rules are optional.
 */
export function ErInputPanel({ state }: { state: ErState }) {
  const {
    inputType, setInputType, kind, sources, activeSource, setActiveSource, addFiles, addBlankSource, updateSource, removeSource,
    loadSample, sampleTitle, notes, setNotes, modelName, setModelName, generate, cancel, status, error,
    scenarios, addScenario, removeScenario, relationships, setRelationships, rulesText, setRulesText, styleId, setStyleId, styles, filledCount,
  } = state;
  // What is picked in the scenario boxes counts even before "Use this scenario" is pressed, so picking one is enough to generate.
  const [pending, setPending] = useState<ScenarioChoice | null>(null);
  const extra = pending && !scenarios.some(s => s.id === pending.id) ? [{ id: pending.id, label: pending.label, kind: pending.kind }] : [];
  const draftingFrom = draftingFromCounts(scenarios.length + extra.length, filledCount);
  const fileId = useId();
  const [dragging, setDragging] = useState(false);
  const generating = status === 'generating';
  const active = sources.find(s => s.id === activeSource) ?? sources[0];
  const downloadOne = (name: string, content: string) => downloadText(safeFileName(name, `input.${inputType}`), content, mimeFor(name));
  const downloadAll = () => {
    const files = sources.filter(s => s.content.trim()).map(s => ({ name: safeFileName(s.name, `input.${inputType}`), text: s.content }));
    if (files.length === 1) { downloadText(files[0].name, files[0].text, mimeFor(files[0].name)); return; }
    downloadBytes(`${safeFileName(sampleTitle || modelName || 'er-input', 'er-input').replace(/[\s_]+/g, '_').replace(/\.+$/, '')}_${inputType}.zip`, zipText(files), 'application/zip');
  };
  const downloadable = sources.filter(s => s.content.trim()).length;

  return (
    <div
      className={`h-full min-h-0 flex flex-col ${dragging ? 'bg-[#E31837]/5' : ''}`}
      onDragOver={e => { e.preventDefault(); if (!generating) setDragging(true); }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={e => { e.preventDefault(); setDragging(false); if (!generating) void addFiles(Array.from(e.dataTransfer.files)); }}
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        <div>
          <p className="wb-cap text-[#E31837]">Input</p>
          <h2 className="mt-1 text-[20px] font-medium tracking-[-0.012em] leading-[1.1]">What should the model be built from?</h2>
          <p className="mt-1 text-[12px] text-[#4A4A48]">Scenarios, your own files, or both. Everything below is optional except one of the first two.</p>
        </div>

        <Section step={1} title="Scenarios" hint="The business situations the data should cover. The model designs the tables for them.">
          {scenarios.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Chosen scenarios">
              {scenarios.map(sc => (
                <li key={sc.id} className="inline-flex items-center gap-1 max-w-full pl-2 pr-1 h-7 rounded-xs border border-[#0B0B0C]/20 bg-white text-[12px]">
                  {sc.kind === 'journey' && <span className="wb-cap text-[10px] text-[#0B0B0C]/50 shrink-0">Journey</span>}
                  <span className="truncate" title={sc.label}>{sc.label}</span>
                  <button type="button" onClick={() => removeScenario(sc.id)} disabled={generating} aria-label={`Remove ${sc.label}`} className="p-0.5 text-[#0B0B0C]/55 hover:text-[#E31837] cursor-pointer focus-techm rounded-xs">
                    <X className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ErScenarioChooser name="Use" onChoice={setPending} disabled={generating} label={scenarios.length ? 'Add another scenario' : 'Pick a journey, then a scenario'}>
            {choice => (
              <button
                type="button"
                disabled={!choice || generating || scenarios.length >= ER_LIMITS.maxScenarios}
                onClick={() => { if (!choice) return; const problem = addScenario(choice); if (problem) notify(problem, 'warning'); }}
                className="wb-ghost h-8 px-3 text-[12px] w-full justify-center"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Use {choice ? (choice.kind === 'journey' ? 'this journey' : 'this scenario') : 'it'}
              </button>
            )}
          </ErScenarioChooser>
          {extra.length > 0 && <p className="text-[11px] text-[#0B0B0C]/60">"{extra[0].label}" is picked and will be used. Press Use to add it to the list, for example to combine several.</p>}
        </Section>

        <Section step={2} title="Your own files" hint="CSV, JSON (one or several files) or SQL tables. The model reads them and works out the entities and how they relate.">
          <div role="radiogroup" aria-label="Input type" className="grid grid-cols-3 gap-1.5">
            {ER_INPUT_KINDS.map(k => (
              <button
                key={k.value}
                type="button"
                role="radio"
                aria-checked={inputType === k.value}
                disabled={generating}
                onClick={() => setInputType(k.value)}
                className="wb-choice h-9 flex items-center justify-center text-[13px] font-medium focus-techm"
              >
                {k.label}
              </button>
            ))}
          </div>
          <p className="text-[12px] text-[#4A4A48]">{kind.hint}</p>

          <ErExamplePicker inputType={inputType} label={kind.label} disabled={generating} onLoad={loadSample} />

          <div className="border border-dashed border-[#0B0B0C]/25 rounded-xs bg-white p-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <input
                id={fileId}
                type="file"
                multiple
                accept={kind.accept}
                className="sr-only"
                disabled={generating}
                onChange={e => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }}
              />
              <label htmlFor={fileId} className={`wb-ghost h-8 px-3 text-[12px] ${generating ? 'opacity-40 cursor-not-allowed' : ''}`}>
                <Upload className="w-3.5 h-3.5" aria-hidden="true" /> Choose {kind.label} {kind.unit}s
              </label>
              <button type="button" onClick={addBlankSource} disabled={generating} className="wb-ghost h-8 px-3 text-[12px]">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Paste text
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-[#0B0B0C]/55">Or drop {kind.unit}s here.</p>

            {sources.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label="Sources">
                {sources.map(s => {
                  const on = s.id === active?.id;
                  return (
                    <li key={s.id} className={`flex items-center gap-2 pl-2 pr-1 h-8 rounded-xs border ${on ? 'border-[#E31837] bg-[#E31837]/5' : 'border-[#0B0B0C]/15 bg-white'}`}>
                      <FileText className="w-3.5 h-3.5 shrink-0 text-[#E31837]" aria-hidden="true" />
                      <button type="button" onClick={() => setActiveSource(s.id)} aria-pressed={on} className="flex-1 min-w-0 text-left text-[12px] font-medium truncate cursor-pointer focus-techm" title={s.name}>
                        {s.name}
                      </button>
                      <span className="wb-cap text-[#0B0B0C]/45 shrink-0">{sizeOf(s.content)}</span>
                      <button type="button" onClick={() => downloadOne(s.name, s.content)} disabled={!s.content.trim()} aria-label={`Download ${s.name}`} title={`Download ${s.name}`} className="p-1 text-[#0B0B0C]/55 hover:text-[#0B0B0C] cursor-pointer focus-techm rounded-xs disabled:opacity-30 disabled:cursor-not-allowed">
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => removeSource(s.id)} disabled={generating} aria-label={`Remove ${s.name}`} className="p-1 text-[#0B0B0C]/55 hover:text-[#E31837] cursor-pointer focus-techm rounded-xs">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {downloadable > 0 && (
              <button type="button" onClick={downloadAll} className="wb-link mt-2 inline-flex items-center gap-1 text-[#0B0B0C]/70 hover:text-[#0B0B0C] focus-techm">
                <Download className="w-3 h-3" aria-hidden="true" /> {downloadable > 1 ? `Download all ${downloadable} as ZIP` : 'Download the file'}
              </button>
            )}
          </div>

          {active && (
            <div>
              <label htmlFor={`${fileId}-text`} className="wb-cap text-[#0B0B0C]/60 block mb-1">{active.name} (you can edit it)</label>
              <textarea
                id={`${fileId}-text`}
                value={active.content}
                onChange={e => updateSource(active.id, { content: e.target.value })}
                placeholder={kind.placeholder}
                spellCheck={false}
                disabled={generating}
                wrap="off"
                className={`${FIELD} h-48 py-2 resize-y font-mono text-[12px] leading-[1.45] whitespace-pre overflow-auto select-text`}
              />
            </div>
          )}
        </Section>

        {(downloadable > 0 || relationships.trim()) && (
          <Section step={3} title="Relationships" hint="Recommended. Say which column points at which, one per line. What you write is used as given.">
            <textarea
              aria-label="Relationships"
              value={relationships}
              maxLength={ER_LIMITS.maxRelationshipsChars}
              rows={4}
              spellCheck={false}
              disabled={generating}
              onChange={e => setRelationships(e.target.value)}
              placeholder={'orders.customer_id -> customers.customer_id\norder_items.order_id -> orders.id'}
              className={`${FIELD} h-auto py-1.5 resize-y font-mono text-[12px] leading-[1.45] select-text`}
            />
            <p className="text-[11px] text-[#0B0B0C]/55">Without it, the model works the joins out from column names and values, which can miss some. SQL keys are read automatically.</p>
          </Section>
        )}

        <Section step={downloadable > 0 || relationships.trim() ? 4 : 3} title="Business rules" hint="Optional. Rules the data must obey, in plain words, one per line.">
          <textarea
            aria-label="Business rules"
            value={rulesText}
            maxLength={ER_LIMITS.maxRulesChars}
            rows={3}
            disabled={generating}
            onChange={e => setRulesText(e.target.value)}
            placeholder={'Loan amount is at most 10 times annual income.\nShip date is not before order date.'}
            className={`${FIELD} h-auto py-1.5 resize-y select-text`}
          />
        </Section>

        <Section step={downloadable > 0 || relationships.trim() ? 5 : 4} title="Model">
          {styles.length > 0 && (
            <div role="radiogroup" aria-label="Model style" className="grid grid-cols-2 gap-1.5">
              {styles.map(st => (
                <button
                  key={st.id}
                  type="button"
                  role="radio"
                  aria-checked={styleId === st.id}
                  aria-describedby={`${fileId}-style`}
                  disabled={generating || !st.available}
                  onClick={() => setStyleId(st.id)}
                  title={st.available ? st.description : `${st.description} Not available yet.`}
                  className="wb-choice min-h-9 px-2 py-1 flex flex-col items-center justify-center text-[12px] font-medium leading-tight focus-techm"
                >
                  {st.label}
                  {!st.available && <span className="wb-cap text-[9px] text-[#0B0B0C]/55">Coming soon</span>}
                </button>
              ))}
            </div>
          )}
          {styles.length > 0 && <p id={`${fileId}-style`} className="text-[11px] text-[#0B0B0C]/55">{styles.find(st => st.id === styleId)?.description}</p>}
          <label className="block">
            <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Model name (optional)</span>
            <input type="text" value={modelName} maxLength={120} onChange={e => setModelName(e.target.value)} disabled={generating} className={`${FIELD} select-text`} />
          </label>
          <label className="block">
            <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Notes for the model (optional)</span>
            <textarea
              value={notes}
              maxLength={2000}
              rows={3}
              disabled={generating}
              onChange={e => setNotes(e.target.value)}
              placeholder="What the data is, which entities matter, naming you prefer."
              className={`${FIELD} h-auto py-1.5 resize-y select-text`}
            />
          </label>
        </Section>
      </div>

      <div className="p-3 border-t border-[#D3D2CE] space-y-2">
        {error && <p role="alert" className="text-[12px] text-[#9C1936]">{error}</p>}
        {generating ? (
          <div className="flex items-center gap-3">
            <RefreshCw className="w-4 h-4 text-[#E31837] animate-spin" aria-hidden="true" />
            <p role="status" className="text-[12px] text-[#4A4A48] flex-1">Reading your input and drafting the model. This can take a minute.</p>
            <button type="button" onClick={cancel} className="wb-link text-[#0B0B0C]/70 focus-techm">Cancel</button>
          </div>
        ) : (
          <>
            <button type="button" onClick={() => void generate(extra)} disabled={draftingFrom === 'none'} className="wb-btn h-10 w-full text-[14px]">
              <BtnLabel>{GENERATE_LABEL[draftingFrom]}</BtnLabel>
            </button>
            <p className="text-[11px] text-[#0B0B0C]/55">{DRAFTING_NOTE[draftingFrom]}</p>
          </>
        )}
      </div>
    </div>
  );
}
