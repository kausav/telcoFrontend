// Pure helpers for editing, laying out and exporting an ER model. No React and no network, so every function can be tested on its own.
// The model's rules (what is an error, what is a warning) live on the server (POST /er/validate); nothing here repeats them.
import type { ErAttribute, ErBusinessRule, ErCardinality, ErEntity, ErFanOutGroup, ErModel, ErOrigin, ErRelationship, ErRuleOp } from '../api/types';

export const ENTITY_WIDTH = 248;
export const HEADER_HEIGHT = 32;
export const ROW_HEIGHT = 22;
const BOX_PADDING = 6;
const GAP_X = 90;
const GAP_Y = 56;

export const CARDINALITY_OPTIONS: { value: ErCardinality; label: string; ends: [string, string] }[] = [
  { value: 'one_to_many', label: 'One to many', ends: ['1', 'N'] },
  { value: 'many_to_one', label: 'Many to one', ends: ['N', '1'] },
  { value: 'one_to_one', label: 'One to one', ends: ['1', '1'] },
  { value: 'many_to_many', label: 'Many to many', ends: ['N', 'N'] },
];

/** Suggestions for the data-type box. A model may use any text (SQL types are kept as written); these are the generic ones. */
export const GENERIC_TYPES = ['integer', 'decimal', 'string', 'boolean', 'date', 'datetime', 'uuid', 'json'];

export function newId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${random}`;
}

export const emptyModel = (): ErModel => ({ name: '', description: '', style: 'er', entities: [], relationships: [], rules: [], scenarios: [] });

/** The attributes that act as a foreign key: the one a relationship names on its "many" side. */
export function foreignKeyIds(model: ErModel): Set<string> {
  const ids = new Set<string>();
  for (const rel of model.relationships) {
    if ((rel.cardinality === 'one_to_many' || rel.cardinality === 'one_to_one') && rel.toAttribute) ids.add(rel.toAttribute);
    else if (rel.cardinality === 'many_to_one' && rel.fromAttribute) ids.add(rel.fromAttribute);
  }
  return ids;
}

export const entityHeight = (entity: ErEntity): number => HEADER_HEIGHT + Math.max(1, entity.attributes.length) * ROW_HEIGHT + BOX_PADDING;

// ---------------------------------------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Gives every entity without a position one. The most connected entities come first and sit in a grid, so related entities start
 * near each other; entities that already have a position (a person moved them) are left where they are.
 */
export function withLayout(model: ErModel): ErModel {
  const missing = model.entities.filter(e => !e.position);
  if (missing.length === 0) return model;
  const degree = new Map<string, number>();
  for (const rel of model.relationships) {
    degree.set(rel.fromEntity, (degree.get(rel.fromEntity) ?? 0) + 1);
    degree.set(rel.toEntity, (degree.get(rel.toEntity) ?? 0) + 1);
  }
  const order = [...missing].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0));
  const columns = Math.max(1, Math.ceil(Math.sqrt(order.length * 1.3)));
  const placed = new Map<string, { x: number; y: number }>();
  const rowHeights: number[] = [];
  order.forEach((entity, index) => {
    const row = Math.floor(index / columns);
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, entityHeight(entity));
  });
  const rowTops: number[] = [];
  // Entities that are already placed stay where they are; new ones go in a block below them, never on top of them.
  const placedAlready = model.entities.filter(e => e.position);
  let top = placedAlready.length ? Math.max(...placedAlready.map(e => (e.position?.y ?? 0) + entityHeight(e))) + GAP_Y : 40;
  rowHeights.forEach((height, row) => { rowTops[row] = top; top += height + GAP_Y; });
  order.forEach((entity, index) => {
    placed.set(entity.id, { x: 40 + (index % columns) * (ENTITY_WIDTH + GAP_X), y: rowTops[Math.floor(index / columns)] });
  });
  return { ...model, entities: model.entities.map(e => (e.position ? e : { ...e, position: placed.get(e.id) ?? { x: 40, y: 40 } })) };
}

export function diagramBounds(model: ErModel): { width: number; height: number } {
  let width = 600;
  let height = 400;
  for (const entity of model.entities) {
    const at = entity.position ?? { x: 0, y: 0 };
    width = Math.max(width, at.x + ENTITY_WIDTH + 80);
    height = Math.max(height, at.y + entityHeight(entity) + 80);
  }
  return { width, height };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Edits (each returns a new model; the old one is never changed, so undo is just keeping it)
// ---------------------------------------------------------------------------------------------------------------------------

const mapEntity = (model: ErModel, id: string, change: (entity: ErEntity) => ErEntity): ErModel => ({
  ...model,
  entities: model.entities.map(e => (e.id === id ? change(e) : e)),
});

export const updateModelInfo = (model: ErModel, patch: Partial<Pick<ErModel, 'name' | 'description'>>): ErModel => ({ ...model, ...patch });

export function addEntity(model: ErModel, at?: { x: number; y: number }): { model: ErModel; id: string } {
  const taken = new Set(model.entities.map(e => e.name.toLowerCase()));
  let n = model.entities.length + 1;
  while (taken.has(`new_entity_${n}`)) n += 1;
  const keyId = newId('att');
  const entity: ErEntity = {
    id: newId('ent'),
    name: `new_entity_${n}`,
    description: '',
    attributes: [{ id: keyId, name: 'id', dataType: 'integer', isPrimaryKey: true, isNullable: false, isUnique: false, description: '' }],
    position: at ?? null,
  };
  return { model: withLayout({ ...model, entities: [...model.entities, entity] }), id: entity.id };
}

export const updateEntity = (model: ErModel, id: string, patch: Partial<Pick<ErEntity, 'name' | 'description'>>): ErModel =>
  mapEntity(model, id, e => ({ ...e, ...patch }));

export const setEntityPosition = (model: ErModel, id: string, position: { x: number; y: number }): ErModel =>
  mapEntity(model, id, e => ({ ...e, position }));

export const removeEntity = (model: ErModel, id: string): ErModel => {
  const gone = new Set(model.relationships.filter(r => r.fromEntity === id || r.toEntity === id).map(r => r.id));
  return {
    ...model,
    entities: model.entities.filter(e => e.id !== id),
    relationships: model.relationships.filter(r => !gone.has(r.id)),
    rules: (model.rules ?? []).filter(r => r.entityId !== id && !(r.viaRelationship && gone.has(r.viaRelationship))),
  };
};

export function addAttribute(model: ErModel, entityId: string): { model: ErModel; id: string } {
  const id = newId('att');
  const next = mapEntity(model, entityId, e => {
    const taken = new Set(e.attributes.map(a => a.name.toLowerCase()));
    let n = e.attributes.length + 1;
    while (taken.has(`attribute_${n}`)) n += 1;
    const attribute: ErAttribute = { id, name: `attribute_${n}`, dataType: 'string', isPrimaryKey: false, isNullable: true, isUnique: false, description: '' };
    return { ...e, attributes: [...e.attributes, attribute] };
  });
  return { model: next, id };
}

export const updateAttribute = (model: ErModel, entityId: string, attributeId: string, patch: Partial<Omit<ErAttribute, 'id'>>): ErModel =>
  mapEntity(model, entityId, e => ({
    ...e,
    attributes: e.attributes.map(a => {
      if (a.id !== attributeId) return a;
      const merged = { ...a, ...patch };
      return merged.isPrimaryKey ? { ...merged, isNullable: false } : merged;                       // a key can never be empty
    }),
  }));

/** Removing an attribute also clears the relationships that named it and drops the business rules that used it, so nothing points at something that is gone. */
export const removeAttribute = (model: ErModel, entityId: string, attributeId: string): ErModel => ({
  ...mapEntity(model, entityId, e => ({ ...e, attributes: e.attributes.filter(a => a.id !== attributeId) })),
  rules: (model.rules ?? []).filter(r => r.attributeId !== attributeId && r.otherAttributeId !== attributeId),
  relationships: model.relationships.map(r => ({
    ...r,
    fromAttribute: r.fromAttribute === attributeId ? null : r.fromAttribute,
    toAttribute: r.toAttribute === attributeId ? null : r.toAttribute,
    ...(r.fanOutBy === attributeId ? { fanOutBy: null, fanOutGroups: [] } : {}),                // the groups were by this attribute
  })),
});

export const moveAttribute = (model: ErModel, entityId: string, attributeId: string, by: -1 | 1): ErModel =>
  mapEntity(model, entityId, e => {
    const from = e.attributes.findIndex(a => a.id === attributeId);
    const to = from + by;
    if (from < 0 || to < 0 || to >= e.attributes.length) return e;
    const attributes = [...e.attributes];
    [attributes[from], attributes[to]] = [attributes[to], attributes[from]];
    return { ...e, attributes };
  });

export function addRelationship(model: ErModel, fromEntity: string, toEntity: string): { model: ErModel; id: string } {
  const rel: ErRelationship = { id: newId('rel'), name: '', fromEntity, toEntity, fromAttribute: null, toAttribute: null, cardinality: 'one_to_many' };
  return { model: { ...model, relationships: [...model.relationships, rel] }, id: rel.id };
}

/** Changing an end of a relationship clears the attribute chosen for it, because that attribute belonged to the old entity. */
export const updateRelationship = (model: ErModel, id: string, patch: Partial<Omit<ErRelationship, 'id'>>): ErModel => ({
  ...model,
  relationships: model.relationships.map(r => {
    if (r.id !== id) return r;
    const next = { ...r, ...patch };
    if (patch.fromEntity && patch.fromEntity !== r.fromEntity && !('fromAttribute' in patch)) next.fromAttribute = null;
    if (patch.toEntity && patch.toEntity !== r.toEntity && !('toAttribute' in patch)) next.toAttribute = null;
    // The groups are by an attribute of the parent, which a change of ends or of cardinality can make a different entity; a range only fits links with many children.
    if ((patch.fromEntity && patch.fromEntity !== r.fromEntity) || (patch.toEntity && patch.toEntity !== r.toEntity) || (patch.cardinality && patch.cardinality !== r.cardinality)) {
      next.fanOutBy = null;
      next.fanOutGroups = [];
    }
    if (patch.cardinality && !canSetChildren(patch.cardinality)) {
      next.minChildren = null;
      next.maxChildren = null;
    }
    return next;
  }),
});

/** A new rule on the first entity's first non-key attribute that has a sibling to compare with; the editor then lets the person change every part of it. */
export function addRule(model: ErModel): { model: ErModel; id: string } | null {
  for (const entity of model.entities) {
    const plain = entity.attributes.filter(a => !a.isPrimaryKey);
    if (plain.length >= 2) {
      const rule: ErBusinessRule = { id: newId('rule'), name: '', entityId: entity.id, attributeId: plain[0].id, op: '<=', otherAttributeId: plain[1].id, value: null, factor: 1, description: '' };
      return { model: { ...model, rules: [...(model.rules ?? []), rule] }, id: rule.id };
    }
  }
  return null;
}

export const updateRule = (model: ErModel, id: string, patch: Partial<Omit<ErBusinessRule, 'id'>>): ErModel => ({
  ...model,
  rules: (model.rules ?? []).map(r => {
    if (r.id !== id) return r;
    const next = { ...r, ...patch };
    if (patch.entityId && patch.entityId !== r.entityId) {                       // the attributes belonged to the old entity
      const attributes = model.entities.find(e => e.id === patch.entityId)?.attributes.filter(a => !a.isPrimaryKey) ?? [];
      next.attributeId = attributes[0]?.id ?? '';
      next.otherAttributeId = attributes[1]?.id ?? null;
      next.viaRelationship = null;
    }
    return next;
  }),
});

export const removeRule = (model: ErModel, id: string): ErModel => ({ ...model, rules: (model.rules ?? []).filter(r => r.id !== id) });

/** A rule in words, for the editor: "orders: total <= 2 × limit". Names that are gone read as "?". */
export function describeBusinessRule(model: ErModel, rule: ErBusinessRule): string {
  const entity = model.entities.find(e => e.id === rule.entityId);
  const via = rule.viaRelationship ? model.relationships.find(r => r.id === rule.viaRelationship) : undefined;
  const parent = via ? parentOf(model, via) : undefined;
  const name = (id: string | null | undefined, owner = entity) => owner?.attributes.find(a => a.id === id)?.name ?? '?';
  const factor = rule.factor && rule.factor !== 1 ? `${rule.factor} × ` : '';
  const right = rule.otherAttributeId
    ? (rule.viaRelationship ? `${factor}${parent?.name ?? '?'}.${name(rule.otherAttributeId, parent)}` : `${factor}${name(rule.otherAttributeId)}`)
    : String(rule.value ?? '?');
  return `${entity?.name ?? '?'}: ${name(rule.attributeId)} ${rule.op} ${right}`;
}

/** The "one" side of a relationship (the entity whose rows are the parents), or undefined for many-to-many, which has no foreign key. */
export function parentOf(model: ErModel, rel: ErRelationship): ErEntity | undefined {
  const id = rel.cardinality === 'many_to_one' ? rel.toEntity : rel.cardinality === 'many_to_many' ? '' : rel.fromEntity;
  return model.entities.find(e => e.id === id);
}

/** Only links where one parent has many children can be given a number of children per parent. */
export const canSetChildren = (cardinality: ErCardinality): boolean => cardinality === 'one_to_many' || cardinality === 'many_to_one';

/**
 * The entities whose row count comes from their parents: the child of a relationship that sets how many children each parent gets. Their count is the sum over the
 * parents, so it is not asked for. Mirrors the server: the first such link of a child decides, and a link from an entity to itself does not count.
 */
export function drivenEntities(model: ErModel): Map<string, ErRelationship> {
  const driven = new Map<string, ErRelationship>();
  for (const rel of model.relationships) {
    if (!canSetChildren(rel.cardinality) || rel.fromEntity === rel.toEntity) continue;
    const hasRange = rel.minChildren !== null && rel.minChildren !== undefined && rel.maxChildren !== null && rel.maxChildren !== undefined;
    const hasGroups = !!rel.fanOutBy && (rel.fanOutGroups?.length ?? 0) > 0;
    const childId = rel.cardinality === 'many_to_one' ? rel.fromEntity : rel.toEntity;
    if ((hasRange || hasGroups) && !driven.has(childId)) driven.set(childId, rel);
  }
  return driven;
}

/** The relationships that lead from an entity (as the child) to a parent, with that parent: what a rule can reach across. */
export function parentLinksOf(model: ErModel, entityId: string): { rel: ErRelationship; parent: ErEntity }[] {
  const out: { rel: ErRelationship; parent: ErEntity }[] = [];
  for (const rel of model.relationships) {
    if (rel.cardinality === 'many_to_many') continue;
    const childId = rel.cardinality === 'many_to_one' ? rel.fromEntity : rel.toEntity;
    const parent = parentOf(model, rel);
    if (childId === entityId && parent && parent.id !== entityId) out.push({ rel, parent });
  }
  return out;
}

/** Sets how many children each parent gets. Empty boxes clear it (the spread then follows the child's row count); a half-filled pair stays half-filled until the other is typed. */
export const setChildrenRange = (model: ErModel, id: string, patch: { minChildren?: number | null; maxChildren?: number | null }): ErModel =>
  updateRelationship(model, id, patch);

export function addFanOutGroup(model: ErModel, id: string): ErModel {
  const rel = model.relationships.find(r => r.id === id);
  if (!rel) return model;
  const group: ErFanOutGroup = { value: '', minChildren: rel.minChildren ?? 1, maxChildren: rel.maxChildren ?? rel.minChildren ?? 1 };
  return updateRelationship(model, id, { fanOutGroups: [...(rel.fanOutGroups ?? []), group] });
}

export function updateFanOutGroup(model: ErModel, id: string, index: number, patch: Partial<ErFanOutGroup>): ErModel {
  const rel = model.relationships.find(r => r.id === id);
  if (!rel) return model;
  return updateRelationship(model, id, { fanOutGroups: (rel.fanOutGroups ?? []).map((g, i) => (i === index ? { ...g, ...patch } : g)) });
}

export function removeFanOutGroup(model: ErModel, id: string, index: number): ErModel {
  const rel = model.relationships.find(r => r.id === id);
  return rel ? updateRelationship(model, id, { fanOutGroups: (rel.fanOutGroups ?? []).filter((_, i) => i !== index) }) : model;
}

export const RULE_OPS: ErRuleOp[] = ['<', '<=', '>', '>=', '=', '!='];

export const removeRelationship = (model: ErModel, id: string): ErModel => ({
  ...model,
  relationships: model.relationships.filter(r => r.id !== id),
  rules: (model.rules ?? []).filter(r => r.viaRelationship !== id),                       // a rule that reached across it has nothing to follow
});

// ---------------------------------------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------------------------------------

export const toJson = (model: ErModel): string => JSON.stringify(model, null, 2) + '\n';

const identifier = (value: string, fallback: string): string => value.trim().replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || fallback;

const MERMAID_ENDS: Record<ErCardinality, string> = {
  one_to_many: '||--o{',
  many_to_one: '}o--||',
  one_to_one: '||--||',
  many_to_many: '}o--o{',
};

/** Mermaid `erDiagram` text, for a README or any Mermaid viewer. */
export function toMermaid(model: ErModel): string {
  const fks = foreignKeyIds(model);
  const names = new Map(model.entities.map(e => [e.id, identifier(e.name, 'entity')] as const));
  const lines = ['erDiagram'];
  for (const entity of model.entities) {
    lines.push(`  ${names.get(entity.id)} {`);
    for (const a of entity.attributes) {
      const keys = [a.isPrimaryKey ? 'PK' : '', fks.has(a.id) ? 'FK' : '', a.isUnique && !a.isPrimaryKey ? 'UK' : ''].filter(Boolean).join(',');
      lines.push(`    ${identifier(a.dataType, 'string')} ${identifier(a.name, 'attribute')}${keys ? ` ${keys}` : ''}`);
    }
    lines.push('  }');
  }
  for (const rel of model.relationships) {
    const from = names.get(rel.fromEntity);
    const to = names.get(rel.toEntity);
    if (from && to) lines.push(`  ${from} ${MERMAID_ENDS[rel.cardinality]} ${to} : "${(rel.name || 'relates').replace(/"/g, "'")}"`);
  }
  return lines.join('\n') + '\n';
}

const SQL_TYPES: Record<string, string> = {
  integer: 'INTEGER', decimal: 'NUMERIC', string: 'TEXT', boolean: 'BOOLEAN', date: 'DATE', datetime: 'TIMESTAMP', uuid: 'UUID', json: 'JSONB',
};
const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** `CREATE TABLE` statements with primary and foreign keys. Generic types become SQL types; any other type is written as it is. */
export function toSqlDdl(model: ErModel): string {
  const entityById = new Map(model.entities.map(e => [e.id, e] as const));
  const attributeById = new Map(model.entities.flatMap(e => e.attributes.map(a => [a.id, a] as const)));
  const blocks: string[] = [];
  const skipped: string[] = [];
  for (const entity of model.entities) {
    const lines = entity.attributes.map(a => {
      const type = SQL_TYPES[a.dataType.trim().toLowerCase()] ?? (a.dataType.trim() || 'TEXT');
      return `  ${quote(a.name)} ${type}${a.isNullable || a.isPrimaryKey ? '' : ' NOT NULL'}${a.isUnique && !a.isPrimaryKey ? ' UNIQUE' : ''}`;
    });
    const keys = entity.attributes.filter(a => a.isPrimaryKey).map(a => quote(a.name));
    if (keys.length) lines.push(`  PRIMARY KEY (${keys.join(', ')})`);
    for (const rel of model.relationships) {
      const childIsTo = rel.cardinality === 'one_to_many' || rel.cardinality === 'one_to_one';
      const childId = childIsTo ? rel.toEntity : rel.fromEntity;
      const parentId = childIsTo ? rel.fromEntity : rel.toEntity;
      if (childId !== entity.id || rel.cardinality === 'many_to_many') continue;
      const fk = attributeById.get((childIsTo ? rel.toAttribute : rel.fromAttribute) ?? '');
      const parentKey = attributeById.get((childIsTo ? rel.fromAttribute : rel.toAttribute) ?? '');
      const parent = entityById.get(parentId);
      if (fk && parentKey && parent) lines.push(`  FOREIGN KEY (${quote(fk.name)}) REFERENCES ${quote(parent.name)} (${quote(parentKey.name)})`);
    }
    blocks.push(`CREATE TABLE ${quote(entity.name)} (\n${lines.join(',\n')}\n);`);
  }
  for (const rel of model.relationships) {
    if (rel.cardinality === 'many_to_many') {
      skipped.push(`-- ${entityById.get(rel.fromEntity)?.name ?? '?'} to ${entityById.get(rel.toEntity)?.name ?? '?'} is many-to-many: add a junction table to store it.`);
    }
  }
  return [...blocks, ...skipped].join('\n\n') + '\n';
}

/** A model read from a JSON file, or null when the file is not an ER model (the server checks the rest). */
export function modelFromJson(text: string): ErModel | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  const raw = data as Partial<ErModel>;
  if (!Array.isArray(raw.entities)) return null;
  const entities: ErEntity[] = raw.entities.map(e => ({
    id: typeof e?.id === 'string' && e.id ? e.id : newId('ent'),
    name: String(e?.name ?? ''),
    description: String(e?.description ?? ''),
    position: e?.position && Number.isFinite(e.position.x) && Number.isFinite(e.position.y) ? e.position : null,
    origin: originOf(e?.origin),
    kind: String(e?.kind ?? ''),
    attributes: (Array.isArray(e?.attributes) ? e.attributes : []).map(a => ({
      id: typeof a?.id === 'string' && a.id ? a.id : newId('att'),
      name: String(a?.name ?? ''),
      dataType: String(a?.dataType ?? 'string'),
      isPrimaryKey: !!a?.isPrimaryKey,
      isNullable: a?.isNullable !== false,
      isUnique: !!a?.isUnique,
      description: String(a?.description ?? ''),
      origin: originOf(a?.origin),
      profile: a?.profile && typeof a.profile === 'object' ? a.profile : null,
    })),
  }));
  const relationships: ErRelationship[] = (Array.isArray(raw.relationships) ? raw.relationships : []).map(r => ({
    id: typeof r?.id === 'string' && r.id ? r.id : newId('rel'),
    name: String(r?.name ?? ''),
    fromEntity: String(r?.fromEntity ?? ''),
    toEntity: String(r?.toEntity ?? ''),
    fromAttribute: r?.fromAttribute ? String(r.fromAttribute) : null,
    toAttribute: r?.toAttribute ? String(r.toAttribute) : null,
    cardinality: CARDINALITY_OPTIONS.some(o => o.value === r?.cardinality) ? (r.cardinality as ErCardinality) : 'one_to_many',
    minChildren: wholeOrNull(r?.minChildren),
    maxChildren: wholeOrNull(r?.maxChildren),
    fanOutBy: r?.fanOutBy ? String(r.fanOutBy) : null,
    fanOutGroups: (Array.isArray(r?.fanOutGroups) ? r.fanOutGroups : []).map(g => ({
      value: g?.value === null || g?.value === undefined ? '' : (g.value as ErFanOutGroup['value']),
      minChildren: wholeOrNull(g?.minChildren) ?? 0,
      maxChildren: wholeOrNull(g?.maxChildren) ?? 0,
    })),
  }));
  const rules: ErBusinessRule[] = (Array.isArray(raw.rules) ? raw.rules : []).map(r => ({
    id: typeof r?.id === 'string' && r.id ? r.id : newId('rule'),
    name: String(r?.name ?? ''),
    entityId: String(r?.entityId ?? ''),
    attributeId: String(r?.attributeId ?? ''),
    op: RULE_OPS.includes(r?.op as ErRuleOp) ? (r.op as ErRuleOp) : '<=',
    otherAttributeId: r?.otherAttributeId ? String(r.otherAttributeId) : null,
    value: r?.value ?? null,
    factor: Number.isFinite(r?.factor) ? Number(r.factor) : 1,
    description: String(r?.description ?? ''),
    viaRelationship: r?.viaRelationship ? String(r.viaRelationship) : null,
  }));
  const scenarios = (Array.isArray(raw.scenarios) ? raw.scenarios : [])
    .filter(s => s && typeof s.id === 'string' && s.id)
    .map(s => ({ id: s.id, label: String(s.label ?? ''), kind: s.kind === 'journey' ? ('journey' as const) : ('scenario' as const) }));
  return withLayout({ name: String(raw.name ?? ''), description: String(raw.description ?? ''), style: String(raw.style || 'er'), entities, relationships, rules, scenarios });
}

const wholeOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);

const originOf = (value: unknown): ErOrigin => (value === 'scenario' ? 'scenario' : 'input');
