import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { AiProviderId, ConversationDetail, ConversationMessage } from '../api/types';
import { AgentMessage } from '../components/chat/AgentMessage';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { useApi } from '../hooks/useApi';
import { formatDateTime } from '../utils/format';

const STARTERS = [
  'Show me total revenue this year.',
  'What was our net revenue by month in 2026?',
  'Which categories brought the most revenue last quarter?',
  'Who are our top 5 customers this year?',
];

const toError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

/**
 * Step 9: chat with the BI agent. Each conversation is stored on the server; follow-up questions
 * are resolved against the earlier turns ("that month", "those products") before any SQL is written.
 */
export function ChatPage() {
  const providers = useApi((signal) => api.ai.providers({ signal }));
  const [listVersion, setListVersion] = useState(0);
  const list = useApi((signal) => api.conversations.list({ signal }), [listVersion]);
  const [provider, setProvider] = useState<AiProviderId | ''>('');
  const [current, setCurrent] = useState<ConversationDetail | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (providers.data && !provider) setProvider(providers.data.defaultProvider);
  }, [providers.data, provider]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [current?.messages.length, pendingText]);

  const open = async (id: string) => {
    setLoadingId(id);
    setError(null);
    try {
      setCurrent(await api.conversations.get(id));
    } catch (err) {
      setError(toError(err));
    } finally {
      setLoadingId(null);
    }
  };

  const startNew = () => {
    setCurrent(null);
    setError(null);
    setDraft('');
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this conversation and its messages?')) return;
    try {
      await api.conversations.remove(id);
      if (current?.id === id) setCurrent(null);
      setListVersion((v) => v + 1);
    } catch (err) {
      setError(toError(err));
    }
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || pendingText) return;
    setPendingText(content);
    setError(null);
    setDraft('');
    let created: string | null = null;
    try {
      let conv = current;
      if (!conv) {
        conv = { ...(await api.conversations.create({ provider: provider || undefined })), messages: [] as ConversationMessage[] };
        created = conv.id;
      }
      const r = await api.conversations.send(conv.id, { content, provider: provider || undefined });
      setCurrent({ ...conv, ...r.conversation, messages: [...conv.messages, r.userMessage, r.assistantMessage] });
      setListVersion((v) => v + 1);
    } catch (err) {
      setError(toError(err));
      setDraft(content); // nothing was stored: let the user send it again
      // A conversation created just for this message stays empty: remove it rather than list it.
      if (created) await api.conversations.remove(created).catch(() => undefined);
    } finally {
      setPendingText(null);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(draft);
  };

  const messages = current?.messages ?? [];
  let turn = 0;

  return (
    <>
      <header className="page-header">
        <h1>BI Assistant</h1>
        <p className="muted">
          Ask a question, then follow up: "Which month performed the best?", "Show me the top five products in that
          month." The assistant resolves each follow-up against the conversation, runs a new validated read-only query
          when it needs one, and reuses earlier results when it can.
        </p>
      </header>

      <div className="chat-layout">
        <aside className="card chat-sidebar">
          <button type="button" className="button primary chat-new" onClick={startNew}>New conversation</button>
          {list.error && <ErrorMessage error={list.error} onRetry={list.reload} />}
          {!list.data && !list.error && <Loading />}
          {list.data && list.data.data.length === 0 && <p className="muted small">No conversations yet.</p>}
          <ul className="chat-list">
            {list.data?.data.map((c) => (
              <li key={c.id} className={current?.id === c.id ? 'active' : undefined}>
                <button type="button" className="chat-list-open" onClick={() => void open(c.id)} disabled={loadingId === c.id}>
                  <span className="chat-list-title">{c.title}</span>
                  <span className="muted small">{formatDateTime(c.updatedAt)} · {Math.floor((c.messageCount ?? 0) / 2)} turns</span>
                </button>
                <button type="button" className="chat-list-delete" aria-label={`Delete ${c.title}`} title="Delete" onClick={() => void remove(c.id)}>×</button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="card chat-main">
          <div className="chat-thread" aria-live="polite">
            {!current && !pendingText && (
              <div className="chat-empty">
                <p className="muted">Start with a question about sales, orders, products, customers or payments.</p>
                <div className="chips">
                  {STARTERS.map((q) => (
                    <button key={q} type="button" className="chip" onClick={() => void send(q)}>{q}</button>
                  ))}
                </div>
              </div>
            )}
            {loadingId && <Loading label="Loading the conversation…" />}
            {messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="chat-message user">
                  <span className="chat-turn">Turn {++turn}</span>
                  <p className="chat-text">{m.content}</p>
                </div>
              ) : (
                <AgentMessage key={m.id} message={m} onAsk={(q) => void send(q)} disabled={!!pendingText} />
              ),
            )}
            {pendingText && (
              <>
                <div className="chat-message user pending"><p className="chat-text">{pendingText}</p></div>
                <Loading label="Reading the conversation, then querying the data if needed…" />
              </>
            )}
            {error && <ErrorMessage error={error} />}
            <div ref={endRef} />
          </div>

          <form className="chat-input" onSubmit={submit}>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={current ? 'Ask a follow-up, e.g. "Which month performed the best?"' : 'e.g. Show me total revenue this year.'}
              rows={2}
              maxLength={1000}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
            />
            <div className="toolbar">
              <label>
                Model{' '}
                <select value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)} disabled={!providers.data}>
                  {providers.data?.data.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.configured}>
                      {p.label} ({p.model}){p.configured ? '' : ' - not configured'}
                    </option>
                  ))}
                </select>
              </label>
              <span className="muted small">Enter to send · Shift+Enter for a new line</span>
              <button type="submit" className="button primary" disabled={!draft.trim() || !!pendingText}>
                {pendingText ? 'Working…' : 'Send'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
