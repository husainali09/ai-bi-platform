import { Link } from 'react-router';
import { api } from '../api/client';
import { useApi } from '../hooks/useApi';
import { HealthPanel } from '../components/HealthPanel';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { formatCurrency, formatDate, formatNumber } from '../utils/format';

export function DashboardPage() {
  const overview = useApi((signal) => api.overview({ signal }));
  const summary = useApi((signal) => api.analytics.summary({}, { signal }));
  const recent = useApi((signal) => api.orders({ limit: 5 }, { signal }));
  const s = summary.data;

  return (
    <>
      <header className="page-header">
        <h1>Dashboard</h1>
        <p className="muted">{overview.data?.business ?? 'E-commerce business overview'}</p>
      </header>

      <section>
        <h2 className="section-title">Key metrics <span className="muted small">(all time, paid orders)</span></h2>
        {summary.error && <ErrorMessage error={summary.error} onRetry={summary.reload} />}
        {!s && !summary.error && <Loading />}
        {s && (
          <div className="stat-grid">
            <StatCard label="Net revenue" value={formatCurrency(s.netRevenue)} hint={`${formatCurrency(s.discounts)} in discounts`} />
            <StatCard label="Paid orders" value={formatNumber(s.paidOrders)} hint={`of ${formatNumber(s.totalOrders)} orders`} />
            <StatCard label="Average order value" value={formatCurrency(s.averageOrderValue)} />
            <StatCard label="Paying customers" value={formatNumber(s.payingCustomers)} />
            <StatCard label="Item gross profit" value={formatCurrency(s.itemGrossProfit)} hint={`${formatNumber(s.unitsSold)} units sold`} />
            <StatCard label="Refunded" value={formatCurrency(s.refundedAmount)} hint={`${s.refundedOrders} orders, ${s.cancelledOrders} cancelled`} />
          </div>
        )}
      </section>

      <HealthPanel />

      <section>
        <h2 className="section-title">Datasets</h2>
        {overview.error && <ErrorMessage error={overview.error} onRetry={overview.reload} />}
        {!overview.data && !overview.error && <Loading />}
        {overview.data && (
          <div className="stat-grid">
            <StatCard label="Customers" value={formatNumber(overview.data.counts.customers)} />
            <StatCard label="Products" value={formatNumber(overview.data.counts.products)} hint={`${overview.data.counts.categories} categories`} />
            <StatCard
              label="Orders"
              value={formatNumber(overview.data.counts.orders)}
              hint={`${formatDate(overview.data.orderDateRange.from)} – ${formatDate(overview.data.orderDateRange.to)}`}
            />
            <StatCard label="Order items" value={formatNumber(overview.data.counts.orderItems)} />
            <StatCard label="Payments" value={formatNumber(overview.data.counts.payments)} />
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <h2>Recent orders</h2>
          <Link to="/orders">View all</Link>
        </div>
        {recent.error && <ErrorMessage error={recent.error} onRetry={recent.reload} />}
        {!recent.data && !recent.error && <Loading />}
        {recent.data && (
          <table className="table">
            <thead>
              <tr><th>Order</th><th>Date</th><th>Customer</th><th>Status</th><th className="num">Total</th></tr>
            </thead>
            <tbody>
              {recent.data.data.map((o) => (
                <tr key={o.id}>
                  <td className="mono">{o.id}</td>
                  <td>{formatDate(o.orderDate)}</td>
                  <td className="mono">{o.customerId}</td>
                  <td><StatusBadge status={o.status} /></td>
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
