import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, KeyRound, Link2, Loader2, Play, X } from 'lucide-react';
import type { ErCellValue, ErModel } from '../../api/types';
import { describeRule, fileSafe, integritySummary, tableToCsv, tablesToJson, zipOfCsv } from '../../lib/erData';
import { ER_DATA_LIMITS } from '../../lib/erInput';
import { drivenEntities } from '../../lib/erModel';
import { downloadBytes, downloadText } from '../../lib/exportData';
import { Check, FIELD } from './ErFields';
import { ErReportCard } from './ErReportCard';
import type { ErData } from './useErData';

const PREVIEW_ROWS = 100;

/** Settings for the data to make from the model, and the tables that come back. */
export function ErDataPanel({ model, data, hasErrors }: { model: ErModel | null; data: ErData; hasErrors: boolean }) {
  const { result } = data;
  const [tableId, setTableId] = useState<string | null>(null);
  useEffect(() => { if (result && !result.tables.some(t => t.entityId === tableId)) setTableId(result.tables[0]?.entityId ?? null); }, [result, tableId]);
  const table = result?.tables.find(t => t.entityId === tableId) ?? null;
  const entityName = useMemo(() => new Map((model?.entities ?? []).map(e => [e.id, e.name])), [model]);
  const attributeName = useMemo(() => new Map((model?.entities ?? []).flatMap(e => e.attributes.map(a => [a.id, a.name] as const))), [model]);
  const modelFile = fileSafe(model?.name ?? '', 'er-model');
  const driven = useMemo(() => (model ? drivenEntities(model) : new Map()), [model]);

  if (!model || model.entities.length === 0) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-[#4A4A48] bg-[#F7F6F3]">
        Data is generated from the model's entities and relationships. Create or open a model first.
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 overflow-y-auto bg-[#F7F6F3] select-text">
      <section aria-label="Data settings" className="bg-white border-b border-[#D3D2CE] p-3 space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[14px] font-medium">Rows for each table</h2>
          <div className="flex items-center gap-2 wb-cap text-[#0B0B0C]/60">
            <span>Set all to</span>
            {[10, 100, 1000].map(n => (
              <button key={n} type="button" onClick={() => data.setAllRows(n)} className="h-6 px-1.5 rounded-xs border border-[#0B0B0C]/18 bg-white cursor-pointer focus-techm hover:border-[#0B0B0C]">{n.toLocaleString()}</button>
            ))}
          </div>
        </div>

        <ul className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {model.entities.map(entity => (
            <li key={entity.id} className="flex items-center gap-2 border border-[#D3D2CE] rounded-xs px-2 py-1 bg-[#FBFBF9]">
              <label htmlFor={driven.has(entity.id) ? undefined : `rows-${entity.id}`} className="flex-1 min-w-0 truncate text-[13px]" title={entity.name}>{entity.name || 'Unnamed'}</label>
              <div className="w-20 shrink-0">
                {driven.has(entity.id) ? (
                  <span id={`rows-${entity.id}`} className="block text-right text-[11px] text-[#0B0B0C]/55" title="The number of rows comes from the children-per-parent setting of its relationship">from parents</span>
                ) : (
                <input
                  id={`rows-${entity.id}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={ER_DATA_LIMITS.maxRowsPerEntity}
                  step={1}
                  value={Number.isFinite(data.counts[entity.id]) ? data.counts[entity.id] : ''}
                  onChange={e => data.setRows(entity.id, e.target.value === '' ? NaN : Math.trunc(Number(e.target.value)))}
                  className={`${FIELD} text-right tabular-nums`}
                />
                )}
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <label className="text-[12px] space-y-1">
            <span className="block wb-cap text-[#0B0B0C]/60">Seed (optional)</span>
            <div className="w-28"><input value={data.seed} onChange={e => data.setSeed(e.target.value.replace(/[^\d]/g, '').slice(0, 10))} inputMode="numeric" placeholder="random" aria-label="Seed" className={`${FIELD} tabular-nums`} /></div>
          </label>
          <label className="text-[12px] space-y-1">
            <span className="block wb-cap text-[#0B0B0C]/60">Empty values</span>
            <select value={data.nullRate} onChange={e => data.setNullRate(Number(e.target.value))} aria-label="Share of empty values" className={`${FIELD} !w-24`}>
              {[0, 0.05, 0.1, 0.2].map(n => <option key={n} value={n}>{n === 0 ? 'None' : `${Math.round(n * 100)}%`}</option>)}
            </select>
          </label>
          <div className="pb-1.5"><Check checked={data.useLlm} onChange={data.setUseLlm} text={data.hasScenarios ? 'AI chooses values for the scenarios' : 'Let the AI choose realistic values'} title={data.hasScenarios ? 'One extra AI call picks value lists and ranges that fit the scenarios this model was drafted for. Off: values are inferred from attribute names and types.' : 'One extra AI call picks value lists and ranges that fit your model. Off: values are inferred from attribute names and types.'} /></div>
          {data.hasProfile && (
            <div className="pb-1.5"><Check checked={data.useProfile} onChange={data.setUseProfile} text="Follow my uploaded data" title="Use the values, ranges and empty share seen in your files. Personal data (names, emails, numbers like card or ID) is never copied: it is made up." /></div>
          )}
          <div className="ml-auto flex items-center gap-2">
            <span className="wb-cap text-[#0B0B0C]/60 tabular-nums">{Number.isFinite(data.total) ? data.total.toLocaleString() : 0} rows{driven.size > 0 ? ' + rows from parents' : ''}</span>
            {data.status === 'generating' ? (
              <button type="button" onClick={data.cancel} className="h-9 px-3 inline-flex items-center gap-2 rounded-xs border border-[#0B0B0C]/25 bg-white text-[13px] cursor-pointer focus-techm hover:border-[#0B0B0C]"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Cancel</button>
            ) : (
              <button type="button" onClick={() => void data.generate()} disabled={!data.canGenerate} className="h-9 px-3.5 inline-flex items-center gap-2 rounded-xs bg-[#E31837] text-white text-[13px] font-medium cursor-pointer focus-techm disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#c8142f]"><Play className="w-3.5 h-3.5" aria-hidden="true" /> Generate data</button>
            )}
          </div>
        </div>

        {hasErrors && <p role="status" className="text-[12px] text-[#B4122B]">Fix the model's errors first (see the Issues tab). Data can only be generated from a valid model.</p>}
        {!hasErrors && data.countsProblem && <p role="status" className="text-[12px] text-[#B4122B]">{data.countsProblem}</p>}
        {data.error && <p role="alert" className="text-[12px] text-[#B4122B]">{data.error}</p>}
      </section>

      {!result ? (
        <div className="p-6 text-center text-[13px] text-[#4A4A48]">
          {data.status === 'generating'
            ? 'Generating… parents first, then the tables that point at them.'
            : 'Parents are generated first and every foreign key is drawn from real parent rows, so the tables always agree with each other.'}
        </div>
      ) : (
        <div className="p-3 space-y-3">
          {data.stale && (
            <div role="status" className="flex items-center gap-2 px-3 py-2 bg-[#FFF8EC] border border-[#E8D9B5] rounded-xs text-[12px]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#B7791F]" aria-hidden="true" />
              The model changed after this data was generated. Generate again to match it.
            </div>
          )}

          <div role="status" className={`flex items-start gap-2 px-3 py-2 rounded-xs border text-[12px] ${result.check.ok ? 'bg-[#F0F8F2] border-[#BFDCC6]' : 'bg-[#FDF0F1] border-[#EBC2C7]'}`}>
            {result.check.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 text-[#1F7A3E]" aria-hidden="true" /> : <AlertTriangle className="w-4 h-4 shrink-0 text-[#B4122B]" aria-hidden="true" />}
            <div className="min-w-0">
              <p className="font-medium">{result.check.ok ? 'The tables agree with each other' : 'Some rows break the model'}</p>
              <p className="text-[#0B0B0C]/70">{integritySummary(result.check)}</p>
              <p className="text-[#0B0B0C]/55 mt-0.5">
                Seed {result.seed} · as of {result.asOf.slice(0, 10)} · {result.rulesFrom === 'inferred+ai' ? 'values chosen with the AI' : 'values inferred from names and types'}
                {(result.scenariosUsed?.length ?? 0) > 0 && ` · for ${result.scenariosUsed!.join(', ')}`}
                {(result.profileUsed ?? 0) > 0 && ` · ${result.profileUsed} ${result.profileUsed === 1 ? 'column follows' : 'columns follow'} your data`}
              </p>
            </div>
          </div>

          {result.report && <ErReportCard report={result.report} />}

          {result.check.links.some(l => !l.ok) && (
            <ul className="text-[12px] space-y-0.5">
              {result.check.links.filter(l => !l.ok).map(l => <li key={l.relationshipId}>{l.child}.{l.column} → {l.parent}.{l.parentColumn}: {l.orphans} orphan rows</li>)}
            </ul>
          )}

          {(result.check.ruleChecks ?? []).length > 0 && (
            <ul aria-label="Business rules" className="bg-white border border-[#D3D2CE] rounded-xs divide-y divide-[#ECEBE7]">
              {result.check.ruleChecks!.map(r => (
                <li key={r.ruleId} className="flex items-start gap-2 px-2.5 py-1.5 text-[12px]">
                  {r.ok ? <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#1F7A3E]" aria-label="held" /> : <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#B4122B]" aria-label="broken" />}
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{r.name || 'Rule'}</span>
                    <span className="text-[#0B0B0C]/60"> · {r.entity}</span>
                    <span className="block text-[#0B0B0C]/60">
                      {!r.applied ? 'Not applied (see the notes below).' : `${r.evaluated.toLocaleString()} rows checked, ${r.violations.toLocaleString()} break it${r.repaired ? `, ${r.repaired.toLocaleString()} corrected while generating` : ''}.`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {result.issues.length > 0 && (
            <ul aria-label="Notes on the data" className="space-y-1">
              {result.issues.map((issue, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[12px] text-[#0B0B0C]/75"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0 text-[#B7791F]" aria-hidden="true" />{issue.message}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="wb-cap text-[#0B0B0C]/60 mr-1">Download all</span>
            <DownloadButton label="ZIP of CSVs" title="One CSV file per table, in one ZIP" onClick={() => downloadBytes(`${modelFile}_data.zip`, zipOfCsv(result.tables), 'application/zip')} />
            <DownloadButton label="JSON" title="Every table in one JSON file" onClick={() => downloadText(`${modelFile}_data.json`, tablesToJson(result.tables), 'application/json')} />
          </div>

          <div role="tablist" aria-label="Generated tables" className="flex flex-wrap gap-1.5">
            {result.tables.map(t => (
              <button key={t.entityId} type="button" role="tab" aria-selected={t.entityId === tableId} onClick={() => setTableId(t.entityId)} className={`wb-choice h-8 px-2.5 inline-flex items-center gap-1.5 wb-cap focus-techm ${t.entityId === tableId ? 'is-on' : ''}`}>
                {t.entityName}<span className="opacity-60 tabular-nums">{t.rowCount.toLocaleString()}</span>
              </button>
            ))}
          </div>

          {table && (
            <div className="bg-white border border-[#D3D2CE] rounded-xs">
              <div className="flex items-center gap-2 px-2.5 py-1.5 border-b border-[#D3D2CE]">
                <p className="text-[13px] font-medium truncate mr-auto">{table.entityName}<span className="font-normal text-[#0B0B0C]/55"> · {table.rowCount.toLocaleString()} rows{table.rowCount > PREVIEW_ROWS ? `, first ${PREVIEW_ROWS} shown` : ''}</span></p>
                <DownloadButton label="CSV" title={`Download ${table.entityName} as CSV`} onClick={() => downloadText(`${fileSafe(table.entityName, 'table')}.csv`, tableToCsv(table), 'text/csv;charset=utf-8')} />
              </div>
              <div className="overflow-auto max-h-[46vh]">
                <table className="min-w-full text-[12px] border-collapse">
                  <thead className="sticky top-0 bg-[#F1F0EC] z-10">
                    <tr>
                      {table.columns.map(c => (
                        <th key={c.attributeId} scope="col" className="text-left font-medium px-2 py-1.5 border-b border-[#D3D2CE] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            {c.isPrimaryKey && <KeyRound className="w-3 h-3 text-[#B7791F]" aria-label="primary key" />}
                            {c.isForeignKey && <Link2 className="w-3 h-3 text-[#0B5CAD]" aria-label="foreign key" />}
                            {c.name}
                          </span>
                          <span className="block wb-cap font-normal text-[#0B0B0C]/45">{c.dataType}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.slice(0, PREVIEW_ROWS).map((row, i) => (
                      <tr key={i} className="odd:bg-white even:bg-[#FBFBF9]">
                        {table.columns.map(c => <td key={c.attributeId} className="px-2 py-1 border-b border-[#ECEBE7] whitespace-nowrap tabular-nums max-w-[28ch] truncate" title={cellText(row[c.name])}>{cell(row[c.name])}</td>)}
                      </tr>
                    ))}
                    {table.rows.length === 0 && <tr><td colSpan={Math.max(1, table.columns.length)} className="px-2 py-3 text-center text-[#0B0B0C]/55">No rows were asked for this table.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <details className="bg-white border border-[#D3D2CE] rounded-xs">
            <summary className="px-2.5 py-2 text-[13px] font-medium cursor-pointer focus-techm">How each value was chosen</summary>
            <ul className="px-2.5 pb-2 space-y-0.5 text-[12px] max-h-64 overflow-y-auto">
              {result.rules.map(rule => (
                <li key={rule.attributeId} className="flex gap-2">
                  <span className="shrink-0 font-medium">{entityName.get(rule.entityId) ?? rule.entityId}.{attributeName.get(rule.attributeId) ?? rule.attributeId}</span>
                  <span className="text-[#0B0B0C]/65 min-w-0 truncate" title={describeRule(rule)}>{describeRule(rule)}{rule.source === 'ai' ? ' · AI' : ''}</span>
                </li>
              ))}
              <li className="text-[#0B0B0C]/55 pt-1">Foreign keys are not listed: they always take a key from the parent table.</li>
            </ul>
          </details>

          <button type="button" onClick={data.discard} className="wb-link inline-flex items-center gap-1 text-[#0B0B0C]/60 hover:text-[#0B0B0C] focus-techm"><X className="w-3 h-3" aria-hidden="true" /> Clear the generated data</button>
        </div>
      )}
    </div>
  );
}

function DownloadButton({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-label={`Download ${label}`} className="h-7 px-2 inline-flex items-center gap-1 rounded-xs border border-[#0B0B0C]/18 bg-white wb-cap cursor-pointer focus-techm hover:border-[#0B0B0C]">
      <Download className="w-3 h-3" aria-hidden="true" /> {label}
    </button>
  );
}

const cellText = (value: ErCellValue | undefined): string => (value === null || value === undefined ? '' : String(value));
const cell = (value: ErCellValue | undefined) => (value === null || value === undefined ? <span className="text-[#0B0B0C]/30">null</span> : String(value));
