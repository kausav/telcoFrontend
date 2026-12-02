/** Request and response shapes of the ModelOS backend (FastAPI). Field names are the backend's own. */

export type DataType = 'transactional' | 'aggregational';

// ---- error envelope ------------------------------------------------------------------------------------------------
export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: unknown;
  request_id?: string;
}

export interface ApiErrorBody {
  success: false;
  error: ApiErrorDetail;
}

// ---- catalog (the choices behind the dropdowns) ------------------------------------------------------------------
export interface CatalogItem {
  id: string;
  name: string;
  description?: string | null;
  order: number;
}

export interface CatalogCountry {
  code: string;
  name: string;
  currency: string;
}

export interface CatalogJourney extends CatalogItem {
  dataTypes: DataType[];
  industryType: string;
  domain: string;
  entityKey: string | null;
}

export interface CatalogScenario {
  scenarioId: string;
  scenarioType: string;
  /** What the dropdown shows, for example "LB-01: Normal" */
  label: string;
  order: number;
  businessScenario: string | null;
  /** One or two plain sentences that explain what the scenario is about (shown in the UI). May be missing on older data. */
  description?: string | null;
}

export interface CatalogScenarioList {
  journeyId: string;
  count: number;
  allLabel: string;
  scenarios: CatalogScenario[];
}

/** What /scenario/propose needs that the catalog knows; the client adds `country`. */
export interface CatalogProposeDefaults {
  requestedScenarioId: string;
  scenarioType: string;
  industryType: string;
  domain: string;
  useCase: string;
  typeOfData: DataType;
  businessScenario: string | null;
  entityKey: string | null;
}

export interface CatalogScenarioDetail extends CatalogScenario {
  industry: CatalogItem;
  subDomain: CatalogItem;
  useCase: CatalogItem;
  journey: CatalogJourney;
  proposeRequest: CatalogProposeDefaults;
}

export type CatalogScenarioNode = CatalogScenario;
export interface CatalogJourneyNode extends CatalogJourney {
  scenarios: CatalogScenarioNode[];
}
export interface CatalogUseCaseNode extends CatalogItem {
  journeys: CatalogJourneyNode[];
}
export interface CatalogSubDomainNode extends CatalogItem {
  useCases: CatalogUseCaseNode[];
}
export interface CatalogIndustryNode extends CatalogItem {
  subDomains: CatalogSubDomainNode[];
}
export interface CatalogTree {
  industries: CatalogIndustryNode[];
}

export interface CatalogImportScenario {
  scenarioId: string;
  scenarioType: string;
  businessScenario?: string | null;
  description?: string | null;
  active?: boolean;
}
export interface CatalogImportJourney {
  id?: string;
  name: string;
  dataTypes?: DataType[];
  industryType?: string | null;
  domain?: string | null;
  entityKey?: string | null;
  active?: boolean;
  scenarios?: CatalogImportScenario[];
}
export interface CatalogImportUseCase {
  id?: string;
  name: string;
  proposeValue?: string | null;
  active?: boolean;
  journeys?: CatalogImportJourney[];
}
export interface CatalogImportSubDomain {
  id?: string;
  name: string;
  active?: boolean;
  useCases?: CatalogImportUseCase[];
}
export interface CatalogImportIndustry {
  id?: string;
  name: string;
  active?: boolean;
  subDomains?: CatalogImportSubDomain[];
}
export interface CatalogImportRequest {
  industries: CatalogImportIndustry[];
}

export interface LevelCount {
  created: number;
  updated: number;
}
export interface CatalogImportResponse {
  success: boolean;
  industries: LevelCount;
  subDomains: LevelCount;
  useCases: LevelCount;
  journeys: LevelCount;
  scenarios: LevelCount;
}

// ---- scenario: propose -> confirm -> generate --------------------------------------------------------------------
export interface ScenarioProposeRequest {
  requestedScenarioId: string;
  scenarioType: string;
  industryType: string;
  domain: string;
  businessScenario: string;
  typeOfData: DataType;
  country: string;
  entityKey?: string | null;
  useCase: string;
  userId?: string | null;
}

/** One variable of a proposed or confirmed schema. Only the keys the UI reads are typed. */
export interface SchemaVariable {
  name: string;
  dtype?: string;
  description?: string | null;
  gen?: string | null;
  params?: Record<string, unknown> | null;
  depends_on?: string[];
  nullable?: boolean;
  required?: boolean;
  formula?: string | null;
  scope?: string | null;
  useCase?: string | null;
  source?: string | null;
  /** Where the column sits in the delivered data (smaller comes first); the backend fills it in from the data's story order. */
  sequence?: number | null;
  [key: string]: unknown;
}

export interface ScenarioDraftResponse {
  success: boolean;
  draft_id: string;
  scenario_id: string;
  requested_scenario_id: string;
  journey: string;
  description: string;
  variables: SchemaVariable[];
  field_order: string[];
  typeOfData: DataType;
  entityKey: string | null;
  variableSources: Record<string, string>;
  conceptReport: Record<string, unknown> | null;
}

export interface VariableEdit {
  name: string;
  changes: Record<string, unknown>;
}

export interface ScenarioConfirmRequest {
  draft_id: string;
  add?: Record<string, unknown>[];
  edit?: VariableEdit[];
  delete?: string[];
  feedback?: string | null;
}

export interface ScenarioConfirmResponse {
  success: boolean;
  scenario_id: string;
  requested_scenario_id: string | null;
  scenario_id_reassigned: boolean;
  draft_id: string;
  label: string;
  journey: string;
  description: string;
  variables: SchemaVariable[];
  field_order: string[];
  typeOfData: DataType;
  entityKey: string | null;
  variableSources: Record<string, string>;
  generationSpecKey: string | null;
  specReport: Record<string, unknown> | null;
}

export interface ScenarioGenerateRequest {
  draftId?: string;
  requestedScenarioId?: string;
  /** Users/entities to generate (1..5000) */
  count?: number;
  /** Most-recent records returned per user (1..10) */
  recordsPerUser?: number;
  /** 0..2147483647; with the same seed (and asOf) a run is exactly reproducible */
  seed?: number;
  asOf?: string;
}

/** Quality report of a generation run; every score is 0..1. */
export interface ValidationReport {
  rows?: number;
  overall?: number;
  verdict?: string;
  rows_failed?: number;
  components?: { consistency?: number; clean_rows?: number; realism?: number; [key: string]: number | undefined };
  invariants?: { evaluated?: number; skipped?: number; failed?: unknown[] };
  targets?: { scored?: number; skipped?: number };
  [key: string]: unknown;
}

export interface ScenarioGenerateResponse {
  success: boolean;
  scenario_id: string;
  requested_scenario_id: string | null;
  typeOfData: DataType;
  draft_id: string | null;
  scenario_label: string;
  fields: string[];
  total_records: number;
  validation_report: ValidationReport;
  records: Record<string, unknown>[];
  entityKey: string | null;
  totalCount: number;
  recordsPerUser: number;
  errors: string[];
  record_errors: Record<string, unknown>[];
}

// ---------------------------------------------------------------------------------------------------------------------------
// ER model (POST /er/generate, POST /er/validate)
// ---------------------------------------------------------------------------------------------------------------------------

export type ErInputType = 'csv' | 'json' | 'sql';
/** Read from `fromEntity` towards `toEntity`: one_to_many = one `from` row to many `to` rows; the foreign key is the `toAttribute`. */
export type ErCardinality = 'one_to_one' | 'one_to_many' | 'many_to_one' | 'many_to_many';

/** Where an entity or attribute came from: the uploaded files / the user's own entry, or added by the LLM so a chosen scenario is covered. */
export type ErOrigin = 'input' | 'scenario';

export interface ErValueShare { value: string | number | boolean | null; weight: number }

/** What the uploaded data showed about a column. A sensitive column keeps no values and no range. */
export interface ErAttributeProfile {
  rows?: number | null;
  distinct?: number | null;
  nullRate?: number | null;
  min?: number | null;
  max?: number | null;
  values?: ErValueShare[];
  sensitive?: boolean;
}

export interface ErAttribute {
  id: string;
  name: string;
  dataType: string;
  isPrimaryKey: boolean;
  isNullable: boolean;
  isUnique: boolean;
  description: string;
  origin?: ErOrigin;
  profile?: ErAttributeProfile | null;
}

export interface ErEntity {
  id: string;
  name: string;
  description: string;
  attributes: ErAttribute[];
  origin?: ErOrigin;
  /** Reserved for model styles that give entities a role (fact / dimension). Empty for 'er'. */
  kind?: string;
  /** Where the diagram draws the entity (set by the UI; a model from the server has none). */
  position?: { x: number; y: number } | null;
}

/** For parents whose `fanOutBy` attribute equals `value`: how many children each gets (both ends included). */
export interface ErFanOutGroup { value: string | number | boolean | null; minChildren: number; maxChildren: number }

export interface ErRelationship {
  id: string;
  name: string;
  fromEntity: string;
  toEntity: string;
  fromAttribute: string | null;
  toAttribute: string | null;
  cardinality: ErCardinality;
  /** How many child rows each parent row gets (both set, or neither). The same number twice means exactly that many. */
  minChildren?: number | null;
  maxChildren?: number | null;
  /** An attribute of the parent that decides the number of children; `fanOutGroups` give each of its values a range. */
  fanOutBy?: string | null;
  fanOutGroups?: ErFanOutGroup[];
}

export type ErRuleOp = '<' | '<=' | '>' | '>=' | '=' | '!=';

/** A business rule: `attribute op otherAttribute × factor`, or `attribute op value`. Data generation keeps rows within it. */
export interface ErBusinessRule {
  id: string;
  name: string;
  entityId: string;
  attributeId: string;
  op: ErRuleOp;
  otherAttributeId?: string | null;
  value?: number | string | null;
  factor?: number;
  description?: string;
  /** A relationship that leads from `entityId` (the child) to its parent: `otherAttributeId` is then an attribute of that parent. */
  viaRelationship?: string | null;
}

/** A catalog scenario (or journey) the model was drafted for. */
export interface ErScenarioRef { id: string; label: string; kind: 'scenario' | 'journey' }

export interface ErModel {
  name: string;
  description: string;
  /** The modelling style ('er' today; see GET /er/styles). */
  style?: string;
  entities: ErEntity[];
  relationships: ErRelationship[];
  rules?: ErBusinessRule[];
  scenarios?: ErScenarioRef[];
}

export interface ErStyle { id: string; label: string; description: string; available: boolean }
export interface ErStylesResponse { default: string; styles: ErStyle[] }

export interface ErIssue {
  severity: 'error' | 'warning';
  message: string;
  path: string;
  entityId?: string | null;
  attributeId?: string | null;
  relationshipId?: string | null;
}

export interface ErSource {
  name: string;
  content: string;
}

/** Scenarios, uploaded files, or both. `inputType` is needed (and must match the files) whenever `sources` is not empty. */
export interface ErGenerateRequest {
  inputType?: ErInputType;
  sources?: ErSource[];
  scenarioIds?: string[];
  journeyIds?: string[];
  /** Declared relationships, one per line: `orders.customer_id -> customers.customer_id`. Recommended; they win over the LLM. */
  relationships?: string;
  /** Business rules in words, one per line. */
  rules?: string;
  modelStyle?: string;
  modelName?: string;
  notes?: string;
}

export interface ErGenerateResponse {
  model: ErModel;
  issues: ErIssue[];
  /** What was read from each source (tables, columns, rows) and how many entities came out. */
  inputSummary: {
    inputType?: string | null;
    sources?: { source: string; tables?: number; columns?: number; rows?: number }[];
    truncated?: boolean;
    entities?: number;
    relationships?: number;
    rules?: number;
    scenarios?: ErScenarioRef[];
    declaredRelationships?: number;
    profiledTables?: number;
  };
  generatedBy: string;
}

export interface ErValidateResponse {
  valid: boolean;
  issues: ErIssue[];
}

// ---------------------------------------------------------------------------------------------------------------------------
// ER model data (POST /er/generate-data)
// ---------------------------------------------------------------------------------------------------------------------------

export type ErRuleKind = 'sequence' | 'uuid' | 'choice' | 'integer' | 'decimal' | 'boolean' | 'date' | 'datetime' | 'semantic' | 'pattern' | 'constant' | 'text';

/** How one attribute is filled. Only the fields its `kind` uses matter. */
export interface ErFieldRule {
  entityId: string;
  attributeId: string;
  kind: ErRuleKind;
  choices?: { value: string | number | boolean; weight?: number }[];
  min?: number | null;
  max?: number | null;
  decimals?: number;
  skewed?: boolean;
  start?: string | null;
  end?: string | null;
  semantic?: string | null;
  pattern?: string | null;
  prefix?: string;
  startAt?: number;
  value?: string | number | boolean | null;
  trueRate?: number;
  /** 'user' = chosen by the caller, 'ai' = proposed by the LLM, 'inferred' = from the attribute's name and type. */
  source?: 'inferred' | 'ai' | 'user';
}

export interface ErDataRequest {
  model: ErModel;
  /** Rows per entity id; an entity not listed gets `defaultRows`. */
  rowCounts: Record<string, number>;
  defaultRows?: number;
  seed?: number;
  asOf?: string;
  nullRate?: number;
  useLlm?: boolean;
  rules?: ErFieldRule[];
  /** What the data is about; when empty and the model carries scenarios, the server reads them from the catalog. */
  context?: string;
  /** Follow the profile of the uploaded columns (observed values, ranges, empty share). Default true. */
  useProfile?: boolean;
}

export type ErCellValue = string | number | boolean | null;

export interface ErTable {
  entityId: string;
  entityName: string;
  columns: { attributeId: string; name: string; dataType: string; isPrimaryKey: boolean; isForeignKey: boolean }[];
  rowCount: number;
  rows: Record<string, ErCellValue>[];
}

export interface ErLinkCheck {
  relationshipId: string;
  name: string;
  child: string;
  column: string;
  parent: string;
  parentColumn: string;
  checked: number;
  orphans: number;
  ok: boolean;
}

export interface ErRuleCheck {
  ruleId: string;
  name: string;
  entity: string;
  evaluated: number;
  violations: number;
  repaired: number;
  /** False when the rule could not be applied to this model (the issues say why). */
  applied: boolean;
  category?: string;
  acrossRelationship?: boolean;
  ok: boolean;
}

export type ErReportCategory = 'referential' | 'keys' | 'cardinality' | 'rules' | 'temporal';

export interface ErCheckItem {
  id: string;
  category: ErReportCategory;
  name: string;
  entity: string;
  relationshipId?: string | null;
  status: 'pass' | 'fail' | 'info' | 'skipped';
  evaluated: number;
  violations: number;
  detail: string;
  /** A few offending rows, in words. */
  samples: string[];
}

export interface ErCategoryScore {
  category: ErReportCategory;
  label: string;
  evaluated: number;
  violations: number;
  /** Share of what was evaluated that passed, 0 to 1; null when nothing was evaluated. */
  passRate: number | null;
  status: 'pass' | 'fail' | 'none';
}

/** The data-quality scorecard, measured from the rows themselves. */
export interface ErDataReport {
  ok: boolean;
  categories: ErCategoryScore[];
  checks: ErCheckItem[];
  rowCounts: Record<string, number>;
}

export interface ErDataResponse {
  tables: ErTable[];
  /** Run on the rows themselves: orphans, repeated keys, empty required values, business rules. */
  check: { ok: boolean; links: ErLinkCheck[]; duplicateKeys: string[]; emptyRequired: string[]; ruleChecks?: ErRuleCheck[] };
  report?: ErDataReport | null;
  rules: ErFieldRule[];
  issues: ErIssue[];
  seed: number;
  asOf: string;
  totalRows: number;
  rulesFrom: 'inferred' | 'inferred+ai';
  /** Catalog scenarios that were given to the LLM as context. */
  scenariosUsed?: string[];
  /** Attributes whose values followed the profile of the uploaded data. */
  profileUsed?: number;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Sample input for the ER model feature, made from the data-generation catalog (POST /er/sample)
// ---------------------------------------------------------------------------------------------------------------------------

export type ErSampleRelationships = 'declared' | 'implied';
/** 'single' is one nested JSON document (JSON only); 'files' is one file per table. */
export type ErSampleLayout = 'files' | 'single';

export interface ErSampleRequest {
  inputType: ErInputType;
  /** declared: the files say how they join (recommended). implied: they do not. */
  relationships?: ErSampleRelationships;
  layout?: ErSampleLayout;
  /** A scenario of the catalog, for example "LB-02". */
  scenarioId?: string;
  /** A journey of the catalog: the sample then covers all of its scenarios. */
  journeyId?: string;
  rows?: number;
  seed?: number;
}

export interface ErSampleResponse {
  inputType: ErInputType;
  title: string;
  sources: ErSource[];
  /** What the data is; goes in the notes box. */
  notes: string;
  /** The joins of the sample as lines (`child.column -> parent.column`), for the Relationships box. Empty when the files declare or imply them. */
  relationshipsText?: string;
  relationships?: ErSampleRelationships;
  layout?: ErSampleLayout;
  scenario: { id: string; label: string; industry: string; journey: string; scenarioType: string };
  tables: Record<string, number>;
  issues: ErIssue[];
  designedBy: string;
}
