import type {
  AiProviderId,
  AiProviders,
  AiSchemaContext,
  Clarification,
  Analysis,
  ChartRecommendation,
  InsightWindow,
  InsightsResponse,
  SignalsResponse,
  Conversation,
  ConversationDetail,
  SendMessageResponse,
  EvalRun,
  EvalRunDetail,
  EvalSuites,
  AskResponse,
  PageQuery,
  QueryResult,
  SqlParamValue,
  SqlValidation,
  SqlGeneration,
  AnalyticsList,
  CategoryRevenue,
  DateRange,
  OrderBreakdown,
  PaymentBreakdown,
  PeriodSales,
  RevenueSummary,
  TopCustomer,
  TopProduct,
  Category,
  Customer,
  HealthReport,
  ListResponse,
  Order,
  OrderDetail,
  OrderStatus,
  Overview,
  Payment,
  Product,
  ApiErrorBody,
} from './types';

/** Relative base: Vite proxies /api to the Express server in development. */
const API_BASE = '/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Extra information from the API, e.g. { errors: [...] } for SQL_VALIDATION_FAILED. */
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Any flat object of query values (undefined/empty values are dropped). */
type Query = object;

const toQueryString = (query?: Query): string => {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query) as [string, unknown][]) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

const isApiErrorBody = (body: unknown): body is ApiErrorBody =>
  typeof body === 'object' && body !== null && 'error' in body && typeof (body as ApiErrorBody).error?.message === 'string';

async function request<T>(
  path: string,
  options: { query?: Query; signal?: AbortSignal; method?: 'GET' | 'POST' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}${toQueryString(options.query)}`, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the API server. Is it running?');
  }

  const body: unknown = await response.json().catch(() => null);

  // The health endpoint answers 503 with a full report when degraded; anything else non-2xx is an error.
  if (!response.ok && !(response.status === 503 && path === '/health' && body && !isApiErrorBody(body))) {
    if (isApiErrorBody(body)) throw new ApiError(response.status, body.error.code, body.error.message, body.error.details);
    throw new ApiError(response.status, 'HTTP_ERROR', `Request failed with status ${response.status}`);
  }
  return body as T;
}

type Opts = { signal?: AbortSignal };
/** Analytics filters: a date range (YYYY-MM-DD, inclusive) or a calendar year. */
export type RangeQuery = DateRange & { year?: number };
type Page = { limit?: number; offset?: number };

export const api = {
  health: (o?: Opts) => request<HealthReport>('/health', o),
  overview: (o?: Opts) => request<Overview>('/overview', o),
  categories: (o?: Opts) => request<ListResponse<Category>>('/categories', o),
  products: (q: { categoryId?: string } = {}, o?: Opts) => request<ListResponse<Product>>('/products', { query: q, ...o }),
  product: (id: string, o?: Opts) => request<Product>(`/products/${encodeURIComponent(id)}`, o),
  customers: (q: Page = {}, o?: Opts) => request<ListResponse<Customer>>('/customers', { query: q, ...o }),
  customer: (id: string, o?: Opts) => request<Customer>(`/customers/${encodeURIComponent(id)}`, o),
  orders: (q: Page & { status?: OrderStatus; customerId?: string } = {}, o?: Opts) =>
    request<ListResponse<Order>>('/orders', { query: q, ...o }),
  order: (id: string, o?: Opts) => request<OrderDetail>(`/orders/${encodeURIComponent(id)}`, o),
  payments: (q: Page = {}, o?: Opts) => request<ListResponse<Payment>>('/payments', { query: q, ...o }),

  analytics: {
    summary: (q: RangeQuery = {}, o?: Opts) => request<RevenueSummary>('/analytics/summary', { query: q, ...o }),
    monthlySales: (q: RangeQuery = {}, o?: Opts) =>
      request<AnalyticsList<PeriodSales>>('/analytics/sales/monthly', { query: q, ...o }),
    yearlySales: (q: RangeQuery = {}, o?: Opts) =>
      request<AnalyticsList<PeriodSales>>('/analytics/sales/yearly', { query: q, ...o }),
    topProducts: (q: RangeQuery & { limit?: number; sortBy?: 'revenue' | 'units' } = {}, o?: Opts) =>
      request<AnalyticsList<TopProduct>>('/analytics/top-products', { query: q, ...o }),
    topCustomers: (q: RangeQuery & { limit?: number } = {}, o?: Opts) =>
      request<AnalyticsList<TopCustomer>>('/analytics/top-customers', { query: q, ...o }),
    revenueByCategory: (q: RangeQuery = {}, o?: Opts) =>
      request<AnalyticsList<CategoryRevenue>>('/analytics/revenue-by-category', { query: q, ...o }),
    orders: (q: RangeQuery = {}, o?: Opts) => request<OrderBreakdown>('/analytics/orders', { query: q, ...o }),
    payments: (q: RangeQuery = {}, o?: Opts) => request<PaymentBreakdown>('/analytics/payments', { query: q, ...o }),
  },

  ai: {
    providers: (o?: Opts) => request<AiProviders>('/ai/providers', o),
    schema: (o?: Opts) => request<AiSchemaContext>('/ai/schema', o),
    /** Generates SQL for a question. The SQL is returned for review only - it is not executed. */
    generateSql: (body: { question: string; provider?: AiProviderId; clarification?: Clarification }, o?: Opts) =>
      request<SqlGeneration>('/ai/sql', { method: 'POST', body, ...o }),
    /** Generates SQL, validates it and runs it read-only. */
    ask: (
      body: { question: string; provider?: AiProviderId; clarification?: Clarification; analyze?: boolean } & PageQuery,
      o?: Opts,
    ) => request<AskResponse>('/ai/ask', { method: 'POST', body, ...o }),
    /** Runs the query (validated, read-only) and explains its result. */
    analyze: (
      body: { question: string; sql: string; params?: SqlParamValue[]; parameterNames?: string[]; provider?: AiProviderId },
      o?: Opts,
    ) => request<Analysis>('/ai/analyze', { method: 'POST', body, ...o }),
    /** Runs the query (validated, read-only) and recommends a chart; useAi: false uses the rules only. */
    chart: (
      body: { question: string; sql: string; params?: SqlParamValue[]; provider?: AiProviderId; useAi?: boolean },
      o?: Opts,
    ) => request<ChartRecommendation>('/ai/chart', { method: 'POST', body, ...o }),
    /** Evidence-based business insights and recommendations (the model explains the detected signals). */
    insights: (body: InsightWindow & { provider?: AiProviderId; focus?: string }, o?: Opts) =>
      request<InsightsResponse>('/ai/insights', { method: 'POST', body, ...o }),
  },

  insights: {
    /** Signals and evidence measured in the data (no AI). */
    signals: (q: InsightWindow = {}, o?: Opts) => request<SignalsResponse>('/insights/signals', { query: q, ...o }),
  },

  /** Step 9: the conversational BI agent. Conversations are stored on the server. */
  conversations: {
    list: (o?: Opts) => request<{ data: Conversation[] }>('/conversations', o),
    create: (body: { title?: string; provider?: AiProviderId } = {}, o?: Opts) =>
      request<Conversation>('/conversations', { method: 'POST', body, ...o }),
    get: (id: string, o?: Opts) => request<ConversationDetail>(`/conversations/${encodeURIComponent(id)}`, o),
    remove: (id: string, o?: Opts) => request<null>(`/conversations/${encodeURIComponent(id)}`, { method: 'DELETE', ...o }),
    /** One turn: the agent routes the message, runs what it needs and stores both messages. */
    send: (id: string, body: { content: string; provider?: AiProviderId }, o?: Opts) =>
      request<SendMessageResponse>(`/conversations/${encodeURIComponent(id)}/messages`, { method: 'POST', body, ...o }),
  },

  /** Step 11: AI evaluation runs (stored on the server). */
  evaluation: {
    suites: (o?: Opts) => request<EvalSuites>('/evaluation/suites', o),
    runs: (o?: Opts) => request<{ data: EvalRun[] }>('/evaluation/runs', o),
    run: (id: string, o?: Opts) => request<EvalRunDetail>(`/evaluation/runs/${encodeURIComponent(id)}`, o),
    /** Starts a run in the background; poll run(id) for progress. */
    start: (body: { suites?: string[]; provider?: AiProviderId }, o?: Opts) =>
      request<EvalRun>('/evaluation/runs', { method: 'POST', body, ...o }),
    remove: (id: string, o?: Opts) => request<null>(`/evaluation/runs/${encodeURIComponent(id)}`, { method: 'DELETE', ...o }),
  },

  sql: {
    validate: (body: { sql: string; params?: SqlParamValue[] }, o?: Opts) =>
      request<SqlValidation>('/sql/validate', { method: 'POST', body, ...o }),
    /** Validates, then runs read-only. Rejected SQL fails with ApiError code SQL_VALIDATION_FAILED. */
    execute: (body: { sql: string; params?: SqlParamValue[] } & PageQuery, o?: Opts) =>
      request<QueryResult>('/sql/execute', { method: 'POST', body, ...o }),
  },
};
