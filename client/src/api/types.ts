// Response shapes of the Express API (see server/src/controllers).

export interface DatabaseHealth {
  status: 'ok' | 'error';
  schema?: string;
  message?: string;
  latencyMs?: number;
  serverVersion?: string;
  migrationsApplied?: number;
  latestMigration?: string | null;
}

export interface HealthReport {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  startedAt: string;
  uptimeSeconds: number;
  node: string;
  database: DatabaseHealth;
}

export interface Overview {
  business: string;
  counts: Record<'categories' | 'products' | 'customers' | 'orders' | 'orderItems' | 'payments', number>;
  orderDateRange: { from: string | null; to: string | null };
}

export interface ListResponse<T> {
  data: T[];
  meta: { total: number; limit?: number; offset?: number };
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  createdAt: string;
  productCount: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  price: number;
  cost: number;
  stockQuantity: number;
  isActive: boolean;
  createdAt: string;
}

export interface Customer {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  country: string;
  region: string;
  segment: 'consumer' | 'small_business' | 'corporate';
  acquisitionChannel: string;
  signupDate: string;
}

export type OrderStatus = 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';

export interface Order {
  id: string;
  customerId: string;
  orderDate: string;
  status: OrderStatus;
  channel: 'web' | 'mobile_app' | 'marketplace';
  currency: string;
  discountCode: string | null;
  subtotal: number;
  discount: number;
  shippingFee: number;
  tax: number;
  total: number;
  shippingCity: string;
  shippingState: string;
  shippingCountry: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Payment {
  id: string;
  orderId: string;
  amount: number;
  currency: string;
  method: string;
  status: 'completed' | 'pending' | 'voided' | 'refunded';
  transactionRef: string;
  paidAt: string | null;
  refundedAt: string | null;
}

export interface OrderDetail extends Order {
  items: OrderItem[];
  payment: Payment | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface DateRange {
  from?: string;
  to?: string;
}

export interface RevenueSummary {
  range: DateRange;
  totalOrders: number;
  paidOrders: number;
  netRevenue: number;
  grossSales: number;
  discounts: number;
  shippingFees: number;
  tax: number;
  averageOrderValue: number;
  payingCustomers: number;
  cancelledOrders: number;
  refundedOrders: number;
  refundedAmount: number;
  itemGrossProfit: number;
  unitsSold: number;
}

export interface PeriodSales {
  period: string;
  orders: number;
  paidOrders: number;
  revenue: number;
  averageOrderValue: number;
  customers: number;
  revenueGrowthPct: number | null;
}

export interface TopProduct {
  productId: string;
  productName: string;
  categoryId: string;
  categoryName: string;
  unitsSold: number;
  orders: number;
  revenue: number;
  grossProfit: number;
}

export interface TopCustomer {
  customerId: string;
  name: string;
  email: string;
  segment: Customer['segment'];
  region: string;
  city: string;
  orders: number;
  revenue: number;
  averageOrderValue: number;
  firstOrderDate: string;
  lastOrderDate: string;
}

export interface CategoryRevenue {
  categoryId: string;
  categoryName: string;
  revenue: number;
  unitsSold: number;
  orders: number;
  grossProfit: number;
  revenueSharePct: number;
}

export interface OrderBreakdown {
  range: DateRange;
  byStatus: { status: OrderStatus; orders: number; orderValue: number; sharePct: number }[];
  byChannel: { channel: Order['channel']; orders: number; revenue: number; averageOrderValue: number }[];
}

export interface PaymentBreakdown {
  range: DateRange;
  byMethod: { method: string; payments: number; completedAmount: number; successRatePct: number; refundRatePct: number }[];
  byStatus: { status: Payment['status']; payments: number; amount: number; sharePct: number }[];
}

export interface AnalyticsList<T> {
  range: DateRange;
  data: T[];
}

export type AiProviderId = 'gemini' | 'claude';

export interface AiProvider {
  id: AiProviderId;
  label: string;
  model: string;
  configured: boolean;
  default: boolean;
}

export interface AiProviders {
  defaultProvider: AiProviderId;
  data: AiProvider[];
}

export interface AiSchemaContext {
  /** The text the models receive: structure and business definitions only, never data or credentials. */
  context: string;
  contextChars: number;
  approxTokens: number;
  schema: {
    schema: string;
    tables: { name: string; columns: { name: string }[] }[];
    views: { name: string }[];
    relationships: { from: string; to: string; cardinality: string }[];
  };
}

export type SqlStatus = 'ready' | 'needs_clarification' | 'unanswerable';
export type SqlParameterType = 'date' | 'timestamptz' | 'integer' | 'numeric' | 'text' | 'boolean';
export type ResultShape = 'single_value' | 'single_row' | 'table' | 'time_series' | 'none';

export interface SqlParameter {
  position: number;
  /** "$1", "$2", ... as used in the SQL */
  placeholder: string;
  name: string;
  type: SqlParameterType;
  value: string | number | boolean;
  description: string;
}

export interface Clarification {
  question?: string;
  answer: string;
}

export interface SqlGeneration {
  question: string;
  clarification: Clarification | null;
  provider: AiProviderId;
  model: string;
  status: SqlStatus;
  /** Parameterized SQL ($1, $2, ...). Empty when there is nothing to run. */
  sql: string;
  parameters: SqlParameter[];
  explanation: string;
  expectedResult: {
    shape: ResultShape;
    columns: { name: string; type: string; description: string }[];
    rows: string;
  };
  /** SQL features detected in the query: join, group_by, aggregate, date_filter, ... */
  features: string[];
  tablesUsed: string[];
  assumptions: string[];
  clarifyingQuestion: string | null;
  suggestedQuestions: string[];
  /** Consistency findings (e.g. a placeholder without a value). Not a security check. */
  warnings: string[];
  /** True only when the query was validated and run (POST /ai/ask). */
  executed: boolean;
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number };
  latencyMs: number;
}

// ---- Step 5: validation and execution ---------------------------------------------------

export type SqlParamValue = string | number | boolean | null;
export type PageQuery = { page?: number; pageSize?: number };

export interface SqlIssue {
  code: string;
  message: string;
  /** 1-based character position in the SQL, when known */
  position?: number;
}

export interface SqlValidation {
  valid: boolean;
  errors: SqlIssue[];
  statement?: string;
  statementType?: 'SELECT';
  tables?: string[];
  columns?: string[];
  functions?: string[];
  parameterCount?: number;
}

export interface ResultColumn {
  name: string;
  /** PostgreSQL type, e.g. "numeric", "timestamp with time zone" */
  type: string;
  category: 'number' | 'datetime' | 'boolean' | 'text' | 'other';
}

export interface QueryResult {
  status: 'success';
  columns: ResultColumn[];
  /** One array per row, in column order. */
  rows: unknown[][];
  rowCount: number;
  page: {
    number: number;
    size: number;
    offset: number;
    hasMore: boolean;
    nextPage: number | null;
    maxRows: number;
    /** More rows exist beyond the maximum row limit. */
    truncated: boolean;
  };
  executionTimeMs: number;
  sql: {
    statement: string;
    parameters: SqlParamValue[];
    tables: string[];
    functions: string[];
    readOnly: true;
    role: string;
    timeoutMs: number;
  };
}

export type QueryExecution =
  | QueryResult
  | { status: 'skipped'; reason: string }
  | { status: 'rejected'; reason: string; errors: SqlIssue[] }
  | { status: 'failed'; error: { code: string; message: string; details?: { postgresCode?: string; position?: number; hint?: string } } };

export interface AskResponse extends SqlGeneration {
  validation: { valid: boolean; errors: SqlIssue[]; tables: string[]; functions: string[] } | null;
  execution: QueryExecution;
  /** Present when the request asked for analysis and the query ran. */
  analysis?: AnalysisResult;
  /** Step 7: the chart for the result (null when there is nothing to chart). */
  visualization?: Visualization | null;
}

// ---- Step 6: AI data analysis -------------------------------------------------------------

export type MetricUnit = 'usd' | 'count' | 'percent' | 'number';

export interface Analysis {
  status: 'answered' | 'partial' | 'insufficient_data' | 'no_data';
  headline: string;
  summary: string;
  keyMetrics: { label: string; value: number; formatted: string; unit: MetricUnit; factId: string; source: string }[];
  comparisons: {
    id: string;
    label: string;
    current: { factId: string; description: string; value: number; formatted: string };
    baseline: { factId: string; description: string; value: number; formatted: string };
    difference: number;
    differenceFormatted: string;
    percentChange: number | null;
    percentChangeFormatted: string | null;
    direction: 'up' | 'down' | 'flat';
    formatted: string;
  }[];
  findings: {
    title: string;
    detail: string;
    type: 'trend' | 'comparison' | 'concentration' | 'outlier' | 'observation';
    importance: 'high' | 'medium' | 'low';
    factIds: string[];
  }[];
  limitations: string[];
  followUpQuestions: string[];
  data: { rowCount: number; analysedRows: number; truncated: boolean; columns: ResultColumn[] };
  grounding: {
    /** True when every number in the text was traced to the query result. */
    verified: boolean;
    factsProvided: number;
    factsCited: string[];
    unverifiedNumbers: string[];
    unknownReferences: string[];
    warnings: string[];
  };
  provider: AiProviderId | null;
  model: string | null;
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number } | null;
  latencyMs: number;
  /** Step 7: the chart the model recommended, validated by the server (rules if it did not fit). */
  visualization?: Visualization | null;
}

export type AnalysisResult = Analysis | { status: 'failed'; error: { code: string; message: string } };

// ---- Step 7: charts ------------------------------------------------------------------------

export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'table';

export interface ChartSeries {
  /** Key of the value in each data point: s1, s2, ... */
  key: string;
  column: string;
  label: string;
  unit: MetricUnit;
}

/** A validated, normalized chart configuration (built by the server). */
export interface ChartConfig {
  type: ChartType;
  title: string;
  reason: string;
  xAxis: { column: string; label: string; kind: 'time' | 'category' } | null;
  yAxis: { label: string; unit: MetricUnit } | null;
  series: ChartSeries[];
  orientation: 'vertical' | 'horizontal';
  stacked: boolean;
}

/** One plotted point: x plus one value per series key. */
export type ChartPoint = { x: string | number } & Record<string, string | number | null>;

export interface Visualization {
  display: 'chart' | 'table';
  /** ai: the model's recommendation passed validation. rules: the deterministic fallback. */
  source: 'ai' | 'rules';
  config: ChartConfig;
  data: ChartPoint[];
  validation: { valid: boolean; errors: string[]; warnings: string[] };
  fallbackReason?: string;
  rowsCharted: number;
  truncated: boolean;
}

export interface ChartRecommendation {
  visualization: Visualization | null;
  reason?: string;
  ai: { provider: AiProviderId; model: string; latencyMs: number } | null;
}

// ---- Step 8: business insights -------------------------------------------------------------

export type EvidenceUnit = 'usd' | 'count' | 'percent' | 'change' | 'pp' | 'number';

/** A number measured by the server; cited by insights as E#. */
export interface EvidenceItem {
  id: string;
  label: string;
  value: number;
  unit: EvidenceUnit;
  formatted: string;
  /** How it was computed. */
  source: string;
}

export type SignalStrength = 'strong' | 'moderate' | 'weak';
export type InsightType = 'trend' | 'anomaly' | 'product' | 'customer' | 'pattern' | 'opportunity' | 'risk';

/** Something detected in the data by fixed rules (no AI). */
export interface BusinessSignal {
  id: string;
  kind: string;
  category: InsightType;
  subject: string;
  title: string;
  strength: SignalStrength;
  direction: 'up' | 'down' | 'flat';
  evidenceIds: string[];
  /** Confirmed non-numeric facts, e.g. catalog status. */
  notes: string[];
  facts: Record<string, unknown>;
  visualization: Visualization | null;
}

export interface InsightPeriodRange { from: string; to: string; label: string }

export interface InsightPeriod {
  asOf: string;
  months: number;
  current: InsightPeriodRange;
  previous: InsightPeriodRange | null;
  lastYear: InsightPeriodRange | null;
  trailing12: InsightPeriodRange;
  dataEnds: string | null;
}

export interface SignalsResponse {
  period: InsightPeriod;
  signals: BusinessSignal[];
  evidence: EvidenceItem[];
  /** Every check that was run, including those that found nothing. */
  checks: string[];
  generatedAt: string;
}

export interface Insight {
  id: string;
  type: InsightType;
  title: string;
  /** Confirmed: what the evidence shows. */
  finding: string;
  /** From the strength of the signals it is based on. */
  confidence: 'high' | 'medium' | 'low';
  signalIds: string[];
  evidence: EvidenceItem[];
  notes: string[];
  /** Hypotheses, not confirmed. */
  possibleExplanations: { explanation: string; howToVerify: string; testableWithAvailableData: boolean; hedged: boolean }[];
  recommendations: { action: string; rationale: string; priority: 'high' | 'medium' | 'low'; evidence: EvidenceItem[] }[];
  visualization: Visualization | null;
}

export interface InsightsResponse {
  period: InsightPeriod;
  overview: string;
  insights: Insight[];
  dataGaps: string[];
  signals: BusinessSignal[];
  checks: string[];
  grounding: {
    verified: boolean;
    evidenceProvided: number;
    evidenceCited: string[];
    unverifiedNumbers: string[];
    unknownReferences: string[];
    strongSignalsNotCovered: string[];
    warnings: string[];
  };
  provider: AiProviderId;
  model: string;
  latencyMs: number;
  generatedAt: string;
}

export interface InsightWindow { months?: number; asOf?: string }

// ---- Step 9: conversational BI agent -------------------------------------------------------

export type AgentAction = 'query' | 'answer_from_context' | 'rechart' | 'clarify' | 'out_of_scope';
export type MessageKind = 'text' | 'query' | 'answer' | 'chart' | 'clarify' | 'error';

export interface Conversation {
  id: string;
  title: string;
  provider: AiProviderId | null;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

export interface AgentStep {
  /** route, sql, sql (retry n), analysis */
  step: string;
  provider: AiProviderId;
  model: string;
  latencyMs: number;
}

/** What the agent stored with a reply: how it understood the message and what it ran. */
export interface AgentPayload {
  action?: AgentAction;
  interpretation?: string;
  standaloneQuestion?: string;
  contextTurns?: number[];
  /** answer_from_context / rechart: the turn whose result was used. */
  sourceTurn?: number | null;
  sql?: string;
  parameters?: SqlParameter[];
  explanation?: string;
  assumptions?: string[];
  execution?: QueryExecution & { previewRows?: number };
  analysis?: AnalysisResult | null;
  visualization?: Visualization | null;
  options?: string[];
  source?: 'agent' | 'text_to_sql';
  requestedChart?: ChartType;
  chartErrors?: string[];
  grounding?: { verified: boolean; unverifiedNumbers: string[] };
  /** Set when an answer from earlier results quoted an untraceable number and a query was run instead. */
  fallback?: string;
  steps?: AgentStep[];
  provider?: AiProviderId | null;
  /** Step 10: how the LangGraph workflow ran this message. */
  workflow?: WorkflowRun;
}

export interface WorkflowRun {
  runId: string;
  /** Node names in the order they ran, e.g. understand, retrieveSchema, generateSql, ... */
  path: string[];
  trace: { node: string; ms: number; outcome: string }[];
  sqlAttempts: number;
  failedAttempts: { stage: 'validation' | 'execution'; sql: string; errors: string[] }[];
  threadId?: string;
  checkpoints?: 'postgres' | 'memory';
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  kind: MessageKind;
  payload: AgentPayload;
  createdAt: string;
}

export interface ConversationDetail extends Conversation {
  messages: ConversationMessage[];
}

export interface SendMessageResponse {
  conversation: Conversation;
  userMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
}

// ---- Step 11: AI evaluation ----------------------------------------------------------------

export type EvalStatus = 'pass' | 'fail' | 'error';

export interface EvalCheck {
  dimension: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface EvalGroup { total: number; passed: number; failed: number; errored: number; score: number | null }

export interface EvalSummary {
  total: number;
  passed: number;
  failed: number;
  errored: number;
  score: number | null;
  reliability: number | null;
  suites: Record<string, EvalGroup>;
  categories: Record<string, EvalGroup>;
  dimensions: Record<string, { label: string; checks: number; passed: number; score: number | null }>;
  metrics: {
    latencyAvgMs: number | null;
    latencyP50Ms: number | null;
    latencyP95Ms: number | null;
    inputTokens: number;
    outputTokens: number;
    aiCalls: number;
    executionErrors: number;
    sqlRegenerations: number;
    aiErrors: number;
  };
}

export interface EvalRun {
  id: string;
  status: 'running' | 'completed' | 'failed';
  suites: string[];
  provider: AiProviderId | null;
  model: string | null;
  totalCases: number;
  completedCases: number;
  summary: EvalSummary | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface EvalResult {
  id: string;
  suite: string;
  caseId: string;
  category: string;
  title: string;
  status: EvalStatus;
  checks: EvalCheck[];
  latencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  aiCalls: number;
  executionErrors: number;
  regenerations: number;
  error: string | null;
  /** Suite-specific: question, outcome, reply, sql, reference, expected / actual previews, turns, ... */
  details: Record<string, unknown>;
}

export interface EvalRunDetail extends EvalRun {
  results: EvalResult[];
}

export interface EvalSuites {
  suites: { id: string; label: string; usesAi: boolean; cases: number }[];
  categories: Record<string, string>;
  dimensions: Record<string, string>;
  providers: AiProviderId[];
}
