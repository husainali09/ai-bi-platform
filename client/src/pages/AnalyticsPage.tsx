import { useState } from 'react';
import { api } from '../api/client';
import { useApi } from '../hooks/useApi';
import { YearFilter } from '../components/DateRangeFilter';
import { StatusBadge } from '../components/StatusBadge';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { formatCurrency, formatNumber, humanize } from '../utils/format';

const pct = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
const monthName = (period: string) =>
  new Date(`${period}-01T00:00:00Z`).toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Tables backed by the /api/analytics endpoints. */
export function AnalyticsPage() {
  const [year, setYear] = useState<number | ''>(2026);
  const range = year ? { year } : {};
  const deps = [year];

  const yearly = useApi((signal) => api.analytics.yearlySales({}, { signal }));
  const monthly = useApi((signal) => api.analytics.monthlySales(range, { signal }), deps);
  const products = useApi((signal) => api.analytics.topProducts({ ...range, limit: 10 }, { signal }), deps);
  const customers = useApi((signal) => api.analytics.topCustomers({ ...range, limit: 10 }, { signal }), deps);
  const categories = useApi((signal) => api.analytics.revenueByCategory(range, { signal }), deps);
  const orders = useApi((signal) => api.analytics.orders(range, { signal }), deps);
  const payments = useApi((signal) => api.analytics.payments(range, { signal }), deps);

  return (
    <>
      <header className="page-header row">
        <div>
          <h1>Analytics</h1>
          <p className="muted">Revenue counts paid orders only (payment completed).</p>
        </div>
        <YearFilter value={year} onChange={setYear} />
      </header>

      <section className="card">
        <div className="card-header"><h2>Yearly sales</h2></div>
        {yearly.error && <ErrorMessage error={yearly.error} onRetry={yearly.reload} />}
        {!yearly.data && !yearly.error && <Loading />}
        {yearly.data && (
          <table className="table">
            <thead><tr><th>Year</th><th className="num">Orders</th><th className="num">Paid</th><th className="num">Customers</th><th className="num">Avg order</th><th className="num">Revenue</th><th className="num">Growth</th></tr></thead>
            <tbody>
              {yearly.data.data.map((r) => (
                <tr key={r.period}>
                  <td>{r.period}</td>
                  <td className="num">{formatNumber(r.orders)}</td>
                  <td className="num">{formatNumber(r.paidOrders)}</td>
                  <td className="num">{formatNumber(r.customers)}</td>
                  <td className="num">{formatCurrency(r.averageOrderValue)}</td>
                  <td className="num">{formatCurrency(r.revenue)}</td>
                  <td className="num">{pct(r.revenueGrowthPct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="card-header"><h2>Monthly sales {year && `· ${year}`}</h2></div>
        {monthly.error && <ErrorMessage error={monthly.error} onRetry={monthly.reload} />}
        {!monthly.data && !monthly.error && <Loading />}
        {monthly.data && (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Month</th><th className="num">Orders</th><th className="num">Paid</th><th className="num">Avg order</th><th className="num">Revenue</th><th className="num">vs prev. month</th></tr></thead>
              <tbody>
                {monthly.data.data.map((r) => (
                  <tr key={r.period}>
                    <td>{monthName(r.period)}</td>
                    <td className="num">{formatNumber(r.orders)}</td>
                    <td className="num">{formatNumber(r.paidOrders)}</td>
                    <td className="num">{formatCurrency(r.averageOrderValue)}</td>
                    <td className="num">{formatCurrency(r.revenue)}</td>
                    <td className="num">{pct(r.revenueGrowthPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-header"><h2>Top products</h2></div>
          {products.error && <ErrorMessage error={products.error} onRetry={products.reload} />}
          {!products.data && !products.error && <Loading />}
          {products.data && (
            <table className="table">
              <thead><tr><th>Product</th><th className="num">Units</th><th className="num">Revenue</th></tr></thead>
              <tbody>
                {products.data.data.map((r) => (
                  <tr key={r.productId}>
                    <td>{r.productName}<div className="muted small">{r.categoryName}</div></td>
                    <td className="num">{formatNumber(r.unitsSold)}</td>
                    <td className="num">{formatCurrency(r.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card">
          <div className="card-header"><h2>Top customers</h2></div>
          {customers.error && <ErrorMessage error={customers.error} onRetry={customers.reload} />}
          {!customers.data && !customers.error && <Loading />}
          {customers.data && (
            <table className="table">
              <thead><tr><th>Customer</th><th className="num">Orders</th><th className="num">Revenue</th></tr></thead>
              <tbody>
                {customers.data.data.map((r) => (
                  <tr key={r.customerId}>
                    <td>{r.name}<div className="muted small">{humanize(r.segment)} · {r.city}</div></td>
                    <td className="num">{formatNumber(r.orders)}</td>
                    <td className="num">{formatCurrency(r.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card-header"><h2>Revenue by category</h2></div>
        {categories.error && <ErrorMessage error={categories.error} onRetry={categories.reload} />}
        {!categories.data && !categories.error && <Loading />}
        {categories.data && (
          <table className="table">
            <thead><tr><th>Category</th><th className="num">Orders</th><th className="num">Units</th><th className="num">Gross profit</th><th className="num">Revenue</th><th className="num">Share</th></tr></thead>
            <tbody>
              {categories.data.data.map((r) => (
                <tr key={r.categoryId}>
                  <td>{r.categoryName}</td>
                  <td className="num">{formatNumber(r.orders)}</td>
                  <td className="num">{formatNumber(r.unitsSold)}</td>
                  <td className="num">{formatCurrency(r.grossProfit)}</td>
                  <td className="num">{formatCurrency(r.revenue)}</td>
                  <td className="num">{r.revenueSharePct.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-header"><h2>Orders</h2></div>
          {orders.error && <ErrorMessage error={orders.error} onRetry={orders.reload} />}
          {!orders.data && !orders.error && <Loading />}
          {orders.data && (
            <>
              <table className="table">
                <thead><tr><th>Status</th><th className="num">Orders</th><th className="num">Share</th></tr></thead>
                <tbody>
                  {orders.data.byStatus.map((r) => (
                    <tr key={r.status}>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="num">{formatNumber(r.orders)}</td>
                      <td className="num">{r.sharePct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="table spaced">
                <thead><tr><th>Channel</th><th className="num">Orders</th><th className="num">Avg order</th><th className="num">Revenue</th></tr></thead>
                <tbody>
                  {orders.data.byChannel.map((r) => (
                    <tr key={r.channel}>
                      <td>{humanize(r.channel)}</td>
                      <td className="num">{formatNumber(r.orders)}</td>
                      <td className="num">{formatCurrency(r.averageOrderValue)}</td>
                      <td className="num">{formatCurrency(r.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>

        <section className="card">
          <div className="card-header"><h2>Payments</h2></div>
          {payments.error && <ErrorMessage error={payments.error} onRetry={payments.reload} />}
          {!payments.data && !payments.error && <Loading />}
          {payments.data && (
            <>
              <table className="table">
                <thead><tr><th>Method</th><th className="num">Payments</th><th className="num">Success</th><th className="num">Collected</th></tr></thead>
                <tbody>
                  {payments.data.byMethod.map((r) => (
                    <tr key={r.method}>
                      <td>{humanize(r.method)}</td>
                      <td className="num">{formatNumber(r.payments)}</td>
                      <td className="num">{r.successRatePct.toFixed(1)}%</td>
                      <td className="num">{formatCurrency(r.completedAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="table spaced">
                <thead><tr><th>Status</th><th className="num">Payments</th><th className="num">Amount</th></tr></thead>
                <tbody>
                  {payments.data.byStatus.map((r) => (
                    <tr key={r.status}>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="num">{formatNumber(r.payments)}</td>
                      <td className="num">{formatCurrency(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
      </div>
    </>
  );
}
