import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Info, Plus, Trash2 } from 'lucide-react';
import type { ErBusinessRule, ErEntity, ErIssue, ErModel, ErRelationship, ErRuleOp } from '../../api/types';
import {
  CARDINALITY_OPTIONS, GENERIC_TYPES, RULE_OPS, addAttribute, addEntity, addFanOutGroup, addRelationship, addRule, canSetChildren, describeBusinessRule, foreignKeyIds,
  moveAttribute, parentLinksOf, parentOf, removeAttribute, removeEntity, removeFanOutGroup, removeRelationship, removeRule, updateAttribute, updateEntity, updateFanOutGroup,
  updateModelInfo, updateRelationship, updateRule,
} from '../../lib/erModel';
import { Check, FIELD, TextField } from './ErFields';
import type { Selection } from './useErModel';

type Tab = 'entities' | 'relationships' | 'rules' | 'issues';
type Edit = (update: (model: ErModel) => ErModel) => void;

/** The right-hand pane: everything about the model can be changed here, and the server's checks are listed under Issues. */
export function ErEditor({ model, issues, selection, onSelect, edit }: {
  model: ErModel;
  issues: ErIssue[];
  selection: Selection;
  onSelect: (selection: Selection) => void;
  edit: Edit;
}) {
  const [tab, setTab] = useState<Tab>('entities');
  const errors = issues.filter(i => i.severity === 'error').length;
  // Picking something (in the diagram, or from an issue) shows it here; the tabs can still be used freely afterwards.
  useEffect(() => { if (selection) setTab(selection.kind === 'relationship' ? 'relationships' : 'entities'); }, [selection]);
  const shownTab = tab;

  return (
    <div className="h-full min-h-0 flex flex-col">
      <div className="p-3 border-b border-[#D3D2CE] space-y-2">
        <TextField value={model.name} label="Model name" placeholder="Model name" onCommit={name => edit(m => updateModelInfo(m, { name }))} className="font-medium" />
        <TextField value={model.description} label="Model description" placeholder="What the model covers" onCommit={description => edit(m => updateModelInfo(m, { description }))} />
        {(model.scenarios?.length ?? 0) > 0 && (
          <p className="text-[11px] text-[#0B0B0C]/60" title={model.scenarios?.map(s => s.label).join(', ')}>
            Drafted for {model.scenarios!.length === 1 ? model.scenarios![0].label : `${model.scenarios!.length} scenarios`}
          </p>
        )}
      </div>

      <div role="tablist" aria-label="Edit the model" className="flex border-b border-[#D3D2CE]">
        {([
          ['entities', `Entities ${model.entities.length}`],
          ['relationships', `Relations ${model.relationships.length}`],
          ['rules', `Rules ${model.rules?.length ?? 0}`],
          ['issues', `Issues ${issues.length}`],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={shownTab === id}
            onClick={() => setTab(id)}
            className={`flex-1 h-9 wb-cap focus-techm cursor-pointer border-b-2 ${shownTab === id ? 'border-[#E31837] text-[#0B0B0C]' : 'border-transparent text-[#0B0B0C]/55 hover:text-[#0B0B0C]'}`}
          >
            {label}
            {id === 'issues' && errors > 0 && <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-[#E31837] align-middle" aria-label={`${errors} errors`} />}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="flex-1 min-h-0 overflow-y-auto p-3">
        {shownTab === 'entities' && <EntitiesTab model={model} selection={selection} onSelect={onSelect} edit={edit} />}
        {shownTab === 'relationships' && <RelationshipsTab model={model} selection={selection} onSelect={onSelect} edit={edit} />}
        {shownTab === 'rules' && <RulesTab model={model} edit={edit} />}
        {shownTab === 'issues' && <IssuesTab issues={issues} onSelect={onSelect} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------

function EntitiesTab({ model, selection, onSelect, edit }: { model: ErModel; selection: Selection; onSelect: (s: Selection) => void; edit: Edit }) {
  const selected = selection?.kind === 'entity' ? model.entities.find(e => e.id === selection.id) : undefined;
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => { const added = addEntity(model); edit(() => added.model); onSelect({ kind: 'entity', id: added.id }); }}
        className="wb-ghost h-8 px-3 text-[12px] w-full"
      >
        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add entity
      </button>
      <ul className="space-y-1.5">
        {model.entities.map(entity => {
          const on = entity.id === selected?.id;
          return (
            <li key={entity.id} className={`border rounded-xs bg-white ${on ? 'border-[#E31837] shadow-[inset_3px_0_0_#E31837]' : 'border-[#0B0B0C]/18'}`}>
              <button
                type="button"
                onClick={() => onSelect(on ? null : { kind: 'entity', id: entity.id })}
                aria-expanded={on}
                className="w-full flex items-center gap-2 px-3 h-9 text-left cursor-pointer focus-techm"
              >
                <span className="text-[13px] font-medium truncate flex-1">{entity.name || <em className="text-[#0B0B0C]/45">Unnamed</em>}</span>
                {entity.origin === 'scenario' && <ScenarioTag title="Added so a chosen scenario is covered; it is not in your files" />}
                <span className="wb-cap text-[#0B0B0C]/50">{entity.attributes.length} attr</span>
              </button>
              {on && <EntityForm model={model} entity={entity} edit={edit} onGone={() => onSelect(null)} />}
            </li>
          );
        })}
      </ul>
      {model.entities.length === 0 && <p className="text-[12px] text-[#0B0B0C]/55">No entities. Add one, or generate a model from your input.</p>}
    </div>
  );
}

function EntityForm({ model, entity, edit, onGone }: { model: ErModel; entity: ErEntity; edit: Edit; onGone: () => void }) {
  const fks = useMemo(() => foreignKeyIds(model), [model]);
  return (
    <div className="px-3 pb-3 space-y-2 border-t border-[#0B0B0C]/10 pt-2">
      <TextField value={entity.name} label="Entity name" placeholder="Entity name" onCommit={name => edit(m => updateEntity(m, entity.id, { name }))} />
      <TextField value={entity.description} label="Entity description" placeholder="Description" onCommit={description => edit(m => updateEntity(m, entity.id, { description }))} />

      <ul className="space-y-1.5" aria-label={`Attributes of ${entity.name || 'this entity'}`}>
        {entity.attributes.map((a, i) => (
          <li key={a.id} className="border border-[#0B0B0C]/12 rounded-xs p-2 space-y-1.5 bg-[#FAFAF8]">
            <div className="flex gap-1.5">
              <div className="flex-1 min-w-0"><TextField value={a.name} label={`Name of attribute ${i + 1}`} placeholder="Attribute name" onCommit={name => edit(m => updateAttribute(m, entity.id, a.id, { name }))} /></div>
              <div className="w-[7.5rem] shrink-0"><TextField value={a.dataType} label={`Type of ${a.name || 'attribute'}`} placeholder="Type" list="er-generic-types" onCommit={dataType => edit(m => updateAttribute(m, entity.id, a.id, { dataType }))} /></div>
            </div>
            <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
              <Check text="Primary key" checked={a.isPrimaryKey} title={`${a.name} is a primary key`} onChange={isPrimaryKey => edit(m => updateAttribute(m, entity.id, a.id, { isPrimaryKey }))} />
              <Check text="Can be empty" checked={a.isNullable} title={`${a.name} can be empty`} onChange={isNullable => edit(m => updateAttribute(m, entity.id, a.id, { isNullable }))} />
              <Check text="Unique" checked={a.isUnique} title={`${a.name} is unique`} onChange={isUnique => edit(m => updateAttribute(m, entity.id, a.id, { isUnique }))} />
              {fks.has(a.id) && <span className="wb-cap text-[10px] text-[#0B0B0C]/60" title="A relationship uses this attribute as its foreign key">foreign key</span>}
              {a.origin === 'scenario' && entity.origin !== 'scenario' && <ScenarioTag title="Added so a chosen scenario is covered; it is not in your files" />}
              {a.profile?.sensitive && <span className="wb-cap text-[10px] text-[#9C1936]" title="Looks like personal data: its values were not kept, and generated values are made up">sensitive</span>}
              <span className="ml-auto whitespace-nowrap">
                <IconButton label={`Move ${a.name} up`} disabled={i === 0} onClick={() => edit(m => moveAttribute(m, entity.id, a.id, -1))}><ArrowUp className="w-3.5 h-3.5" /></IconButton>
                <IconButton label={`Move ${a.name} down`} disabled={i === entity.attributes.length - 1} onClick={() => edit(m => moveAttribute(m, entity.id, a.id, 1))}><ArrowDown className="w-3.5 h-3.5" /></IconButton>
                <IconButton label={`Delete ${a.name}`} danger onClick={() => edit(m => removeAttribute(m, entity.id, a.id))}><Trash2 className="w-3.5 h-3.5" /></IconButton>
              </span>
            </div>
          </li>
        ))}
      </ul>
      <datalist id="er-generic-types">{GENERIC_TYPES.map(t => <option key={t} value={t} />)}</datalist>

      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => edit(m => addAttribute(m, entity.id).model)} className="wb-ghost h-8 px-3 text-[12px]"><Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add attribute</button>
        <button
          type="button"
          onClick={() => { edit(m => removeEntity(m, entity.id)); onGone(); }}
          className="wb-link text-[#9C1936] focus-techm"
          title="Delete this entity and the relationships that use it"
        >
          Delete entity
        </button>
      </div>
    </div>
  );
}

function ScenarioTag({ title }: { title: string }) {
  return <span className="wb-cap text-[9px] px-1 rounded-xs border border-[#0B0B0C]/25 text-[#0B0B0C]/65 shrink-0" title={title}>from scenario</span>;
}

function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`p-1 cursor-pointer focus-techm rounded-xs disabled:opacity-25 disabled:cursor-not-allowed ${danger ? 'text-[#0B0B0C]/55 hover:text-[#E31837]' : 'text-[#0B0B0C]/55 hover:text-[#0B0B0C]'}`}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------

function RelationshipsTab({ model, selection, onSelect, edit }: { model: ErModel; selection: Selection; onSelect: (s: Selection) => void; edit: Edit }) {
  const selected = selection?.kind === 'relationship' ? selection.id : null;
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={model.entities.length === 0}
        onClick={() => {
          const first = model.entities[0].id;
          const added = addRelationship(model, first, model.entities[1]?.id ?? first);
          edit(() => added.model);
          onSelect({ kind: 'relationship', id: added.id });
        }}
        className="wb-ghost h-8 px-3 text-[12px] w-full"
      >
        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add relationship
      </button>
      <ul className="space-y-1.5">
        {model.relationships.map(rel => (
          <RelationshipCard key={rel.id} model={model} rel={rel} on={rel.id === selected} edit={edit} onToggle={() => onSelect(rel.id === selected ? null : { kind: 'relationship', id: rel.id })} onGone={() => onSelect(null)} />
        ))}
      </ul>
      {model.relationships.length === 0 && <p className="text-[12px] text-[#0B0B0C]/55">No relationships yet.</p>}
    </div>
  );
}

function RelationshipCard({ model, rel, on, edit, onToggle, onGone }: { model: ErModel; rel: ErRelationship; on: boolean; edit: Edit; onToggle: () => void; onGone: () => void }) {
  const name = (id: string) => model.entities.find(e => e.id === id)?.name || 'Unnamed';
  const from = model.entities.find(e => e.id === rel.fromEntity);
  const to = model.entities.find(e => e.id === rel.toEntity);
  const set = (patch: Partial<Omit<ErRelationship, 'id'>>) => edit(m => updateRelationship(m, rel.id, patch));
  const cardinality = CARDINALITY_OPTIONS.find(o => o.value === rel.cardinality);
  return (
    <li className={`border rounded-xs bg-white ${on ? 'border-[#E31837] shadow-[inset_3px_0_0_#E31837]' : 'border-[#0B0B0C]/18'}`}>
      <button type="button" onClick={onToggle} aria-expanded={on} className="w-full flex items-center gap-2 px-3 h-9 text-left cursor-pointer focus-techm">
        <span className="text-[13px] font-medium truncate flex-1">{name(rel.fromEntity)} <span className="text-[#0B0B0C]/45">→</span> {name(rel.toEntity)}</span>
        <span className="wb-cap text-[#0B0B0C]/50">{cardinality?.ends.join(':')}</span>
      </button>
      {on && (
        <div className="px-3 pb-3 pt-2 border-t border-[#0B0B0C]/10 space-y-2">
          <TextField value={rel.name} label="Relationship label" placeholder="Label (optional)" onCommit={label => set({ name: label })} />
          <div className="grid grid-cols-2 gap-2">
            <EndPicker title="From (the one side)" model={model} entity={from} entityId={rel.fromEntity} attributeId={rel.fromAttribute} onEntity={id => set({ fromEntity: id })} onAttribute={id => set({ fromAttribute: id })} />
            <EndPicker title="To (holds the key)" model={model} entity={to} entityId={rel.toEntity} attributeId={rel.toAttribute} onEntity={id => set({ toEntity: id })} onAttribute={id => set({ toAttribute: id })} />
          </div>
          <label className="block">
            <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Cardinality, read from → to</span>
            <select value={rel.cardinality} onChange={e => set({ cardinality: e.target.value as ErRelationship['cardinality'] })} className={`${FIELD} cursor-pointer`}>
              {CARDINALITY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          {canSetChildren(rel.cardinality) && <ChildrenPerParent model={model} rel={rel} edit={edit} />}
          <div className="text-right">
            <button type="button" onClick={() => { edit(m => removeRelationship(m, rel.id)); onGone(); }} className="wb-link text-[#9C1936] focus-techm">Delete relationship</button>
          </div>
        </div>
      )}
    </li>
  );
}

/** A whole number from 0 to 1000 typed into a box: the number, null when the box is empty, undefined when it is not a number (the old value stays). */
function countFrom(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  return /^\d{1,4}$/.test(t) && Number(t) <= 1000 ? Number(t) : undefined;
}

/** How many child rows each parent row gets: one range for every parent, or a range per value of a parent attribute. Left empty, the spread follows the child's row count. */
function ChildrenPerParent({ model, rel, edit }: { model: ErModel; rel: ErRelationship; edit: Edit }) {
  const parent = parentOf(model, rel);
  const child = model.entities.find(e => e.id === (rel.cardinality === 'many_to_one' ? rel.fromEntity : rel.toEntity));
  const keys = useMemo(() => foreignKeyIds(model), [model]);
  const candidates = (parent?.attributes ?? []).filter(a => !a.isPrimaryKey && !keys.has(a.id));
  const set = (patch: Partial<Omit<ErRelationship, 'id'>>) => edit(m => updateRelationship(m, rel.id, patch));
  const hasMin = rel.minChildren !== null && rel.minChildren !== undefined;
  const hasMax = rel.maxChildren !== null && rel.maxChildren !== undefined;
  const half = hasMin !== hasMax;
  const groups = rel.fanOutGroups ?? [];
  return (
    <fieldset className="border border-[#0B0B0C]/12 rounded-xs p-2 space-y-2 bg-[#FAFAF8]">
      <legend className="wb-cap text-[#0B0B0C]/60 px-1">Children per {parent?.name || 'parent'}</legend>
      <p className="text-[11px] text-[#4A4A48]">
        How many {child?.name || 'child'} rows each {parent?.name || 'parent'} gets. Use the same number twice for exactly that many. Leave empty to let the spread follow the number of rows asked for.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0">
          <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Fewest</span>
          <TextField
            value={rel.minChildren === null || rel.minChildren === undefined ? '' : String(rel.minChildren)}
            label="Fewest children per parent"
            placeholder="e.g. 1"
            onCommit={v => { const n = countFrom(v); if (n !== undefined) set({ minChildren: n, ...(n !== null && (rel.maxChildren ?? null) === null ? { maxChildren: n } : {}) }); }}
          />
        </label>
        <label className="block min-w-0">
          <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Most</span>
          <TextField
            value={rel.maxChildren === null || rel.maxChildren === undefined ? '' : String(rel.maxChildren)}
            label="Most children per parent"
            placeholder="e.g. 3"
            onCommit={v => { const n = countFrom(v); if (n !== undefined) set({ maxChildren: n, ...(n !== null && (rel.minChildren ?? null) === null ? { minChildren: n } : {}) }); }}
          />
        </label>
      </div>
      {half && <p role="status" className="text-[11px] text-[#B4122B]">Set both numbers, or clear both.</p>}
      <label className="block">
        <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Different by {parent?.name || 'parent'} attribute</span>
        <select
          value={rel.fanOutBy ?? ''}
          onChange={e => set({ fanOutBy: e.target.value || null, fanOutGroups: e.target.value === (rel.fanOutBy ?? '') ? groups : [] })}
          className={`${FIELD} cursor-pointer`}
          aria-label="Attribute that decides the number of children"
        >
          <option value="">(the same for every {parent?.name || 'parent'})</option>
          {candidates.map(a => <option key={a.id} value={a.id}>{a.name || 'unnamed'}</option>)}
        </select>
      </label>
      {rel.fanOutBy && (
        <div className="space-y-1.5">
          <ul className="space-y-1.5" aria-label="Children per value">
            {groups.map((g, i) => (
              <li key={i} className="grid grid-cols-[1fr_3.5rem_3.5rem_auto] gap-1.5 items-center">
                <TextField value={g.value === null || g.value === undefined ? '' : String(g.value)} label={`Value ${i + 1}`} placeholder="Value" onCommit={v => edit(m => updateFanOutGroup(m, rel.id, i, { value: v.trim() }))} />
                <TextField value={String(g.minChildren)} label={`Fewest for value ${i + 1}`} placeholder="min" onCommit={v => { const n = countFrom(v); if (n !== undefined && n !== null) edit(m => updateFanOutGroup(m, rel.id, i, { minChildren: n, maxChildren: Math.max(g.maxChildren, n) })); }} />
                <TextField value={String(g.maxChildren)} label={`Most for value ${i + 1}`} placeholder="max" onCommit={v => { const n = countFrom(v); if (n !== undefined && n !== null) edit(m => updateFanOutGroup(m, rel.id, i, { maxChildren: n, minChildren: Math.min(g.minChildren, n) })); }} />
                <IconButton label={`Remove value ${i + 1}`} danger onClick={() => edit(m => removeFanOutGroup(m, rel.id, i))}><Trash2 className="w-3.5 h-3.5" /></IconButton>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => edit(m => addFanOutGroup(m, rel.id))} className="wb-ghost h-7 px-2.5 text-[12px]"><Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add a value</button>
          <p className="text-[11px] text-[#0B0B0C]/60">A {parent?.name || 'parent'} whose value is not listed uses the numbers above (one child when they are empty).</p>
        </div>
      )}
    </fieldset>
  );
}

function EndPicker({ title, model, entity, entityId, attributeId, onEntity, onAttribute }: {
  title: string; model: ErModel; entity?: ErEntity; entityId: string; attributeId: string | null; onEntity: (id: string) => void; onAttribute: (id: string | null) => void;
}) {
  return (
    <div className="space-y-1.5 min-w-0">
      <span className="wb-cap text-[#0B0B0C]/60 block">{title}</span>
      <select aria-label={`${title}: entity`} value={entityId} onChange={e => onEntity(e.target.value)} className={`${FIELD} cursor-pointer`}>
        {model.entities.map(e => <option key={e.id} value={e.id}>{e.name || 'Unnamed'}</option>)}
      </select>
      <select aria-label={`${title}: attribute`} value={attributeId ?? ''} onChange={e => onAttribute(e.target.value || null)} className={`${FIELD} cursor-pointer`}>
        <option value="">(no attribute)</option>
        {(entity?.attributes ?? []).map(a => <option key={a.id} value={a.id}>{a.name || 'unnamed'}</option>)}
      </select>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------

function RulesTab({ model, edit }: { model: ErModel; edit: Edit }) {
  const rules = model.rules ?? [];
  const canAdd = model.entities.some(e => e.attributes.filter(a => !a.isPrimaryKey).length >= 2);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <p className="text-[12px] text-[#4A4A48]">Rules the generated data must follow. Rows that break one are corrected, and the Data tab reports how many were. A rule can compare with the row's parent too, for example a SIM's activation date with its subscription's start date.</p>
      <button
        type="button"
        disabled={!canAdd}
        title={canAdd ? undefined : 'A rule compares two non-key attributes of one entity'}
        onClick={() => { const added = addRule(model); if (added) { edit(() => added.model); setOpenId(added.id); } }}
        className="wb-ghost h-8 px-3 text-[12px] w-full"
      >
        <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add rule
      </button>
      <ul className="space-y-1.5">
        {rules.map(rule => <RuleCard key={rule.id} model={model} rule={rule} on={rule.id === openId} onToggle={() => setOpenId(rule.id === openId ? null : rule.id)} edit={edit} />)}
      </ul>
      {rules.length === 0 && <p className="text-[12px] text-[#0B0B0C]/55">No rules. Write them in the input pane in plain words, or add one here.</p>}
    </div>
  );
}

function RuleCard({ model, rule, on, onToggle, edit }: { model: ErModel; rule: ErBusinessRule; on: boolean; onToggle: () => void; edit: Edit }) {
  const entity = model.entities.find(e => e.id === rule.entityId);
  const attributes = (entity?.attributes ?? []).filter(a => !a.isPrimaryKey);
  const set = (patch: Partial<Omit<ErBusinessRule, 'id'>>) => edit(m => updateRule(m, rule.id, patch));
  const againstValue = !rule.otherAttributeId;
  const keys = useMemo(() => foreignKeyIds(model), [model]);
  const parents = useMemo(() => parentLinksOf(model, rule.entityId), [model, rule.entityId]);
  const compared = rule.viaRelationship && rule.otherAttributeId ? `${rule.viaRelationship}::${rule.otherAttributeId}` : rule.otherAttributeId ?? '';
  return (
    <li className="border rounded-xs bg-white border-[#0B0B0C]/18">
      <button type="button" onClick={onToggle} aria-expanded={on} className="w-full flex items-center gap-2 px-3 min-h-9 py-1.5 text-left cursor-pointer focus-techm">
        <span className="text-[12px] font-medium flex-1 break-words">{rule.name || describeBusinessRule(model, rule)}</span>
      </button>
      {on && (
        <div className="px-3 pb-3 pt-2 border-t border-[#0B0B0C]/10 space-y-2">
          {rule.name && <p className="text-[12px] text-[#4A4A48]">{describeBusinessRule(model, rule)}</p>}
          {rule.description && <p className="text-[11px] text-[#0B0B0C]/60">{rule.description}</p>}
          <label className="block">
            <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Entity</span>
            <select value={rule.entityId} onChange={e => set({ entityId: e.target.value })} className={`${FIELD} cursor-pointer`}>
              {model.entities.map(e => <option key={e.id} value={e.id}>{e.name || 'Unnamed'}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-[1fr_4.5rem] gap-2">
            <label className="block min-w-0">
              <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Attribute</span>
              <select value={rule.attributeId} onChange={e => set({ attributeId: e.target.value })} className={`${FIELD} cursor-pointer`}>
                {!attributes.some(a => a.id === rule.attributeId) && <option value={rule.attributeId}>?</option>}
                {attributes.map(a => <option key={a.id} value={a.id}>{a.name || 'unnamed'}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Must be</span>
              <select value={rule.op} onChange={e => set({ op: e.target.value as ErRuleOp })} className={`${FIELD} cursor-pointer`} aria-label="Comparison">
                {RULE_OPS.map(op => <option key={op} value={op}>{op}</option>)}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="wb-cap text-[#0B0B0C]/60 block mb-1">Compared with</span>
            <select
              value={compared}
              onChange={e => {
                const v = e.target.value;
                if (!v) set({ otherAttributeId: null, viaRelationship: null, factor: 1, value: rule.value ?? 0 });
                else if (v.includes('::')) { const [via, other] = v.split('::'); set({ viaRelationship: via, otherAttributeId: other, value: null }); }
                else set({ viaRelationship: null, otherAttributeId: v, value: null });
              }}
              className={`${FIELD} cursor-pointer`}
            >
              <option value="">a fixed value</option>
              <optgroup label={entity?.name || 'This entity'}>
                {attributes.filter(a => a.id !== rule.attributeId).map(a => <option key={a.id} value={a.id}>{a.name || 'unnamed'}</option>)}
              </optgroup>
              {parents.map(({ rel, parent }) => (
                <optgroup key={rel.id} label={`${parent.name || 'Parent'} (each row's own ${parent.name || 'parent'})`}>
                  {parent.attributes.filter(a => !a.isPrimaryKey && !keys.has(a.id)).map(a => <option key={a.id} value={`${rel.id}::${a.id}`}>{parent.name}.{a.name || 'unnamed'}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {againstValue ? (
            <TextField value={String(rule.value ?? '')} label="Value" placeholder="Value" onCommit={v => set({ value: v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v })} />
          ) : (
            <TextField value={String(rule.factor ?? 1)} label="Multiplied by" placeholder="Factor (1 = the same)" onCommit={v => { const n = Number(v); if (Number.isFinite(n) && n > 0) set({ factor: n }); }} />
          )}
          <div className="text-right">
            <button type="button" onClick={() => edit(m => removeRule(m, rule.id))} className="wb-link text-[#9C1936] focus-techm">Delete rule</button>
          </div>
        </div>
      )}
    </li>
  );
}

function IssuesTab({ issues, onSelect }: { issues: ErIssue[]; onSelect: (s: Selection) => void }) {
  if (issues.length === 0) return <p className="text-[12px] text-[#0B0B0C]/65">No issues. The checks run again after every change.</p>;
  const ordered = [...issues].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  return (
    <ul className="space-y-1.5">
      {ordered.map((issue, i) => {
        const target: Selection = issue.relationshipId ? { kind: 'relationship', id: issue.relationshipId } : issue.entityId ? { kind: 'entity', id: issue.entityId } : null;
        const Icon = issue.severity === 'error' ? AlertTriangle : Info;
        return (
          <li key={`${issue.path}-${i}`}>
            <button
              type="button"
              disabled={!target}
              onClick={() => onSelect(target)}
              className={`w-full text-left flex gap-2 p-2 rounded-xs border bg-white focus-techm ${target ? 'cursor-pointer hover:border-[#0B0B0C]' : 'cursor-default'} ${issue.severity === 'error' ? 'border-[#E31837]/50' : 'border-[#0B0B0C]/15'}`}
            >
              <Icon className={`w-4 h-4 mt-px shrink-0 ${issue.severity === 'error' ? 'text-[#E31837]' : 'text-[#0B0B0C]/50'}`} aria-hidden="true" />
              <span className="text-[12px] leading-snug"><span className="sr-only">{issue.severity}: </span>{issue.message}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
