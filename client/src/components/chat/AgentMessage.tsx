import type { AgentAction, ConversationMessage, QueryResult, WorkflowRun } from '../../api/types';
import { ChartView, ResultTable } from '../charts';
import { SqlIssueList } from '../QueryResults';
import { formatNumber } from '../../utils/format';

const NODE_LABEL: Record<string, string> = {
  understand: 'Understand',
  checkAnswer: 'Check answer',
  retrieveSchema: 'Schema',
  generateSql: 'Generate SQL',
  validateSql: 'Validate',
  executeSql: 'Execute',
  analyzeResults: 'Analyse',
  generateChart: 'Chart',
  respond: 'Answer',
};

/** The LangGraph run behind a reply: the nodes in order, with their outcome and time, and any SQL retries. */
function WorkflowTrace({ run }: { run: WorkflowRun }) {
  const retried = run.sqlAttempts > 1 || run.failedAttempts.length > 0;
  return (
    <details className="chat-details">
      <summary>
        Workflow · {run.trace.length} steps{retried ? ` · SQL regenerated ${run.failedAttempts.length}×` : ''}
      </summary>
      <ol className="workflow-trace">
        {run.trace.map((t, i) => (
          <li key={i} className={/^(rejected|failed)/.test(t.outcome) ? 'is-failed' : undefined}>
            <span className="workflow-node">{NODE_LABEL[t.node] ?? t.node}</span>
            <span className="muted small">{t.outcome} · {t.ms < 1000 ? `${t.ms} ms` : `${(t.ms / 1000).toFixed(1)} s`}</span>
          </li>
        ))}
      </ol>
      {run.failedAttempts.map((a, i) => (
        <div key={i} className="callout callout-warning small">
          <strong>Attempt {i + 1} {a.stage === 'validation' ? 'rejected by the validator' : 'failed in the database'}:</strong> {a.errors.join('; ')}
          <pre className="sql">{a.sql}</pre>
        </div>
      ))}
      {run.checkpoints && <p className="muted small">State checkpointed after every step ({run.checkpoints === 'postgres' ? 'PostgreSQL' : 'in memory'}).</p>}
    </details>
  );
}

const ACTION: Record<AgentAction, { label: string; badge: string }> = {
  query: { label: 'new query', badge: 'badge-info' },
  answer_from_context: { label: 'earlier result', badge: 'badge-success' },
  rechart: { label: 're-chart', badge: 'badge-success' },
  clarify: { label: 'clarify', badge: 'badge-warning' },
  out_of_scope: { label: 'no query', badge: 'badge-neutral' },
};

interface Props {
  message: ConversationMessage;
  /** Sends a follow-up (clarification options and suggested questions). */
  onAsk: (text: string) => void;
  disabled?: boolean;
}

/** One reply of the BI agent: the answer, how the message was understood, and what was run. */
export function AgentMessage({ message, onAsk, disabled }: Props) {
  const p = message.payload ?? {};
  const action = p.action ? ACTION[p.action] : null;
  const ex = p.execution;
  const result = ex?.status === 'success' ? (ex as QueryResult & { previewRows?: number }) : null;
  const analysis = p.analysis && p.analysis.status !== 'failed' ? p.analysis : null;
  const followUps = analysis?.followUpQuestions ?? [];
  const seconds = (p.steps ?? []).reduce((s, x) => s + x.latencyMs, 0) / 1000;

  return (
    <div className={`chat-message assistant${message.kind === 'error' ? ' is-error' : ''}`}>
      <div className="chat-meta">
        {action && <span className={`badge ${action.badge}`}>{action.label}</span>}
        {p.sourceTurn ? <span className="muted small">uses turn {p.sourceTurn}</span> : null}
        {p.steps && p.steps.length > 0 && (
          <span className="muted small" title={p.steps.map((s) => `${s.step}: ${s.provider} ${s.model}, ${(s.latencyMs / 1000).toFixed(1)} s`).join('\n')}>
            {p.steps[0]?.provider} · {p.steps.map((s) => s.step).join(' → ')} · {seconds.toFixed(1)} s
          </span>
        )}
      </div>

      {p.interpretation && <p className="chat-understood">Understood as: {p.interpretation}</p>}
      <p className="chat-text">{message.content}</p>

      {p.fallback && <p className="muted small">{p.fallback}</p>}
      {p.grounding && !p.grounding.verified && (
        <p className="callout callout-warning small">Not every number in this answer could be traced to an earlier result: {p.grounding.unverifiedNumbers.join(', ')}.</p>
      )}

      {p.options && p.options.length > 0 && (
        <div className="chips">
          {p.options.map((o) => (
            <button key={o} type="button" className="chip" disabled={disabled} onClick={() => onAsk(o)}>{o}</button>
          ))}
        </div>
      )}

      {analysis && analysis.keyMetrics.length > 0 && (
        <div className="chat-metrics">
          {analysis.keyMetrics.slice(0, 4).map((m) => (
            <div key={m.factId} className="chat-metric">
              <div className="stat-label">{m.label}</div>
              <div className="chat-metric-value">{m.formatted}</div>
            </div>
          ))}
        </div>
      )}

      {p.visualization && (
        <ChartView key={`${message.id}:${p.visualization.config.type}`} visualization={p.visualization}
          table={result ? <ResultTable result={result} /> : undefined} />
      )}
      {!p.visualization && result && <ResultTable result={result} />}

      {ex?.status === 'rejected' && <SqlIssueList issues={ex.errors} />}

      {p.chartErrors && p.chartErrors.length > 0 && p.action === 'rechart' && (
        <p className="muted small">Why not a {p.requestedChart} chart: {p.chartErrors.join(' ')}</p>
      )}

      {p.sql && (
        <details className="chat-details">
          <summary>
            SQL{result ? ` · ${formatNumber(result.rowCount)} row${result.rowCount === 1 ? '' : 's'}` : ''}
            {result?.previewRows !== undefined && result.previewRows < result.rowCount ? ` (first ${result.previewRows} stored)` : ''}
            {p.standaloneQuestion ? ` · "${p.standaloneQuestion}"` : ''}
          </summary>
          <pre className="sql">{p.sql}</pre>
          {p.parameters && p.parameters.length > 0 && (
            <p className="muted small">
              Parameters: {p.parameters.map((x, i) => <code key={i} className="tag">{`$${i + 1} ${x.name} = ${String(x.value)}`}</code>)}
            </p>
          )}
          {p.assumptions && p.assumptions.length > 0 && (
            <ul className="plain-list small">{p.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
          )}
          <p className="muted small">Validated (one read-only SELECT over permitted tables) and run with a read-only role.</p>
        </details>
      )}

      {p.workflow && <WorkflowTrace run={p.workflow} />}

      {followUps.length > 0 && (
        <div className="chips">
          {followUps.slice(0, 3).map((q) => (
            <button key={q} type="button" className="chip" disabled={disabled} onClick={() => onAsk(q)}>{q}</button>
          ))}
        </div>
      )}
    </div>
  );
}
