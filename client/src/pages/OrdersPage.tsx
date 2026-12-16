import { useState } from 'react';
import { api } from '../api/client';
import type { OrderStatus } from '../api/types';
import { useApi } from '../hooks/useApi';
import { StatusBadge } from '../components/StatusBadge';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { formatCurrency, formatDate, humanize } from '../utils/format';

const STATUSES: OrderStatus[] = ['pending', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'];
const PAGE_SIZE = 25;

export function OrdersPage() {
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [page, setPage] = useState(0);
  const { data, error, reload } = useApi(
    (signal) => api.orders({ status: status || undefined, limit: PAGE_SIZE, offset: page * PAGE_SIZE }, { signal }),
    [status, page],
  );
  const total = data?.meta.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <header className="page-header">
        <h1>Orders</h1>
        <p className="muted">{total} orders, newest first</p>
      </header>
      <section className="card">
        <div className="toolbar">
          <label>
            Status{' '}
            <select value={status} onChange={(e) => { setStatus(e.target.value as OrderStatus | ''); setPage(0); }}>
              <option value="">All</option>
              {STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </select>
          </label>
          <div className="pager">
            <button type="button" className="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <span>Page {page + 1} of {pages}</span>
            <button type="button" className="button" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        </div>
        {error && <ErrorMessage error={error} onRetry={reload} />}
        {!data && !error && <Loading />}
        {data && (
          <table className="table">
            <thead>
              <tr><th>Order</th><th>Date</th><th>Customer</th><th>Channel</th><th>Status</th><th className="num">Subtotal</th><th className="num">Total</th></tr>
            </thead>
            <tbody>
              {data.data.map((o) => (
                <tr key={o.id}>
                  <td className="mono">{o.id}</td>
                  <td>{formatDate(o.orderDate)}</td>
                  <td className="mono">{o.customerId}</td>
                  <td>{humanize(o.channel)}</td>
                  <td><StatusBadge status={o.status} /></td>
                  <td className="num">{formatCurrency(o.subtotal)}</td>
                  <td className="num">{formatCurrency(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
