import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Download, FolderOpen, LayoutGrid, Network, Plus, Redo2, Trash2, Undo2 } from 'lucide-react';
import { BrandHeader } from '../../components/BrandHeader';
import { downloadText } from '../../lib/exportData';
import { addEntity, setEntityPosition, toJson, toMermaid, toSqlDdl, withLayout } from '../../lib/erModel';
import { ROUTES } from '../../routes';
import { SideRail } from '../SideRail';
import { ErDataPanel } from './ErDataPanel';
import { ErDiagram } from './ErDiagram';
import { ErEditor } from './ErEditor';
import { ErInputPanel } from './ErInputPanel';
import { useErData } from './useErData';
import { useErModel } from './useErModel';

type View = 'input' | 'diagram' | 'data' | 'edit';

const PANE = 'bg-white border border-[#D3D2CE] rounded-xs overflow-hidden min-h-0';

/** /workspace/er-model: bring CSV, JSON or SQL, get an ER model drafted by the LLM, then edit it. */
export function ErModelPage() {
  const navigate = useNavigate();
  const state = useErModel();
  const { model, issues, errorCount, warningCount, selection, setSelection, edit, markHistory, undo, redo, canUndo, canRedo, status, result } = state;
  const [view, setView] = useState<View>('input');
  const data = useErData(model, errorCount > 0);
  const openInput = useRef<HTMLInputElement>(null);
  const filename = (model?.name || 'er-model').trim().replace(/[^A-Za-z0-9._-]+/g, '_') || 'er-model';

  // Phones and small windows show one pane at a time; a new model takes the person to the diagram.
  useEffect(() => { if (status === 'idle' && model && result) setView('diagram'); }, [status, model, result]);

  // Undo and redo from the keyboard, unless the person is typing in a box (which has its own undo).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [redo, undo]);

  const errorsByEntity = useMemo(() => {
    const counts = new Map<string, number>();
    for (const issue of issues) if (issue.severity === 'error' && issue.entityId) counts.set(issue.entityId, (counts.get(issue.entityId) ?? 0) + 1);
    return counts;
  }, [issues]);

  const tabs: { id: View; label: string }[] = [
    { id: 'input', label: 'Input' }, { id: 'diagram', label: 'Diagram' }, { id: 'data', label: 'Data' }, { id: 'edit', label: 'Edit' },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#F1F0EC] text-[#0B0B0C] font-sans select-none">
      <header className="h-12 min-h-12 bg-white border-b border-[#D3D2CE] px-3 sm:px-4 flex items-center gap-3 sm:gap-4 z-20">
        <h1 className="sr-only">ModelOS Source - ER model</h1>
        <BrandHeader />
        <span className="hidden sm:block self-stretch w-px bg-[#0B0B0C]/10" aria-hidden="true" />
        <span className="hidden sm:flex items-center gap-2 text-[14px] font-medium tracking-[-0.01em]"><Network className="w-4 h-4 text-[#E31837]" aria-hidden="true" /> ER model</span>
        <button type="button" onClick={() => navigate(ROUTES.workspace)} className="wb-link ml-auto text-[#0B0B0C]/70 hover:text-[#0B0B0C] focus-techm">Data generation</button>
      </header>

      <div className="flex flex-1 h-[calc(100vh-48px)] overflow-hidden">
        <SideRail onHome={() => navigate(ROUTES.home)} />
        <div className="flex-1 min-w-0 flex flex-col p-2.5 gap-2.5 overflow-hidden">
          <div role="tablist" aria-label="Panes" className="lg:hidden grid grid-cols-4 gap-1.5">
            {tabs.map(t => (
              <button key={t.id} type="button" role="tab" aria-selected={view === t.id} onClick={() => setView(t.id)} className={`wb-choice h-8 flex items-center justify-center wb-cap focus-techm ${view === t.id ? 'is-on' : ''}`}>{t.label}</button>
            ))}
          </div>

          <main className="flex-1 min-h-0 lg:grid lg:grid-cols-[320px_minmax(0,1fr)_380px] xl:grid-cols-[340px_minmax(0,1fr)_400px] gap-2.5">
            <section aria-label="Input" className={`${PANE} wb-pane ${view === 'input' ? 'h-full' : 'hidden'} lg:block lg:h-full`}>
              <ErInputPanel state={state} />
            </section>

            <section aria-label="Diagram and data" className={`${PANE} wb-pane flex-col ${view === 'diagram' || view === 'data' ? 'flex h-full' : 'hidden'} lg:flex lg:h-full`}>
              <div role="tablist" aria-label="Show" className="hidden lg:flex border-b border-[#D3D2CE]">
                {([['diagram', 'Diagram'], ['data', 'Data']] as const).map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={(view === 'data') === (id === 'data')} onClick={() => setView(id)} className={`px-4 h-9 wb-cap focus-techm cursor-pointer border-b-2 ${(view === 'data') === (id === 'data') ? 'border-[#E31837] text-[#0B0B0C]' : 'border-transparent text-[#0B0B0C]/55 hover:text-[#0B0B0C]'}`}>
                    {label}{id === 'data' && data.result ? <span className="ml-1.5 opacity-60 tabular-nums">{data.result.totalRows.toLocaleString()}</span> : null}
                  </button>
                ))}
              </div>
              <div className={`${view === 'data' ? 'hidden' : 'flex'} flex-col flex-1 min-h-0`}>
              <div className="flex items-center gap-1.5 flex-wrap px-2.5 py-2 border-b border-[#D3D2CE]">
                <div className="min-w-0 mr-auto">
                  <p className="text-[14px] font-medium truncate">{model?.name || 'ER model'}</p>
                  {model && (
                    <p className="wb-cap text-[#0B0B0C]/55 truncate">
                      {model.entities.length} entities · {model.relationships.length} relationships
                      {result?.generatedBy ? ` · drafted by ${result.generatedBy}` : ''}
                    </p>
                  )}
                </div>
                {model && (
                  <>
                    <ToolButton label="Undo" disabled={!canUndo} onClick={undo}><Undo2 className="w-3.5 h-3.5" /></ToolButton>
                    <ToolButton label="Redo" disabled={!canRedo} onClick={redo}><Redo2 className="w-3.5 h-3.5" /></ToolButton>
                    <ToolButton label="Add entity" onClick={() => { const added = addEntity(model); edit(() => added.model); setSelection({ kind: 'entity', id: added.id }); }}><Plus className="w-3.5 h-3.5" /></ToolButton>
                    <ToolButton label="Tidy the layout" onClick={() => edit(m => withLayout({ ...m, entities: m.entities.map(e => ({ ...e, position: null })) }))}><LayoutGrid className="w-3.5 h-3.5" /></ToolButton>
                    <span className="w-px h-5 bg-[#0B0B0C]/10 mx-0.5" aria-hidden="true" />
                    <Export label="JSON" title="Download the model as JSON (open it again later)" onClick={() => downloadText(`${filename}.json`, toJson(model), 'application/json')} />
                    <Export label="Mermaid" title="Download as a Mermaid erDiagram" onClick={() => downloadText(`${filename}.mmd`, toMermaid(model), 'text/plain;charset=utf-8')} />
                    <Export label="SQL" title="Download as CREATE TABLE statements" onClick={() => downloadText(`${filename}.sql`, toSqlDdl(model), 'text/plain;charset=utf-8')} />
                  </>
                )}
                <ToolButton label="Open a model JSON file" onClick={() => openInput.current?.click()}><FolderOpen className="w-3.5 h-3.5" /></ToolButton>
                <input ref={openInput} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={e => { const f = e.target.files?.[0]; if (f) void state.openModelFile(f); e.target.value = ''; }} />
                {model && <ToolButton label="Discard the model" danger onClick={state.clearModel}><Trash2 className="w-3.5 h-3.5" /></ToolButton>}
              </div>

              {model && (errorCount > 0 || warningCount > 0) && (
                <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[#D3D2CE] bg-[#FFF8EC] text-[12px]">
                  <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${errorCount ? 'text-[#E31837]' : 'text-[#B7791F]'}`} aria-hidden="true" />
                  <span>{errorCount > 0 ? `${errorCount} ${errorCount === 1 ? 'error' : 'errors'}` : ''}{errorCount > 0 && warningCount > 0 ? ' and ' : ''}{warningCount > 0 ? `${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}` : ''}. See the Issues tab.</span>
                </div>
              )}

              <div className="flex-1 min-h-0">
                {model && model.entities.length > 0 ? (
                  <ErDiagram
                    model={model}
                    selection={selection}
                    onSelect={setSelection}
                    onMoveStart={markHistory}
                    onMove={(id, position) => edit(m => setEntityPosition(m, id, position), false)}
                    errorsByEntity={errorsByEntity}
                  />
                ) : (
                  <EmptyDiagram generating={status === 'generating'} hasModel={!!model} onBlank={state.startBlank} onAdd={() => { if (model) { const added = addEntity(model); edit(() => added.model); setSelection({ kind: 'entity', id: added.id }); } }} />
                )}
              </div>
              </div>
              <div className={`${view === 'data' ? 'block' : 'hidden'} flex-1 min-h-0`}>
                <ErDataPanel model={model} data={data} hasErrors={errorCount > 0} />
              </div>
            </section>

            <section aria-label="Edit the model" className={`${PANE} wb-pane ${view === 'edit' ? 'h-full' : 'hidden'} lg:block lg:h-full`}>
              {model ? (
                <ErEditor model={model} issues={issues} selection={selection} onSelect={setSelection} edit={edit} />
              ) : (
                <div className="h-full flex items-center justify-center p-6 text-center text-[13px] text-[#4A4A48]">The model's entities, attributes and relationships can be edited here once it exists.</div>
              )}
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}

function ToolButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`w-8 h-8 flex items-center justify-center rounded-xs border border-[#0B0B0C]/18 bg-white cursor-pointer focus-techm disabled:opacity-30 disabled:cursor-not-allowed ${danger ? 'hover:text-[#E31837] hover:border-[#E31837]' : 'hover:border-[#0B0B0C]'}`}
    >
      {children}
    </button>
  );
}

function Export({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-label={`Download as ${label}`} className="h-8 px-2 inline-flex items-center gap-1 rounded-xs border border-[#0B0B0C]/18 bg-white wb-cap cursor-pointer focus-techm hover:border-[#0B0B0C]">
      <Download className="w-3 h-3" aria-hidden="true" /> {label}
    </button>
  );
}

function EmptyDiagram({ generating, hasModel, onBlank, onAdd }: { generating: boolean; hasModel: boolean; onBlank: () => void; onAdd: () => void }) {
  return (
    <div className="h-full flex flex-col items-center justify-center text-center p-6 bg-[#F7F6F3]">
      <Network className={`w-7 h-7 ${generating ? 'text-[#E31837] animate-pulse' : 'text-[#0B0B0C]/35'}`} aria-hidden="true" />
      <p className="mt-3 text-[15px] font-medium">{generating ? 'Drafting your ER model…' : hasModel ? 'This model has no entities yet.' : 'Your ER model appears here.'}</p>
      <p className="mt-1 text-[12px] text-[#4A4A48] max-w-[44ch]">
        {generating ? 'The model is drafted by the LLM from your scenarios and files.' : hasModel ? 'Add the first entity to begin.' : 'Choose scenarios on the left, add your own CSV, JSON or SQL files, or both, and generate. Everything in the model can then be edited.'}
      </p>
      {!generating && (
        <button type="button" onClick={hasModel ? onAdd : onBlank} className="wb-link mt-3 text-[#E31837] focus-techm">{hasModel ? 'Add an entity' : 'Or start with a blank model'}</button>
      )}
    </div>
  );
}
