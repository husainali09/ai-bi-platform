import { useState } from 'react';
import { api } from '../api/client';
import { useApi } from '../hooks/useApi';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { formatDate, humanize } from '../utils/format';

const PAGE_SIZE = 25;

export function CustomersPage() {
  const [page, setPage] = useState(0);
  const { data, error, reload } = useApi((signal) => api.customers({ limit: PAGE_SIZE, offset: page * PAGE_SIZE }, { signal }), [page]);
  const pages = Math.max(1, Math.ceil((data?.meta.total ?? 0) / PAGE_SIZE));

  return (
    <>
      <header className="page-header">
        <h1>Customers</h1>
        <p className="muted">{data?.meta.total ?? 0} customers</p>
      </header>
      <section className="card">
        <div className="toolbar">
          <span />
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
              <tr><th>ID</th><th>Name</th><th>Email</th><th>Location</th><th>Segment</th><th>Channel</th><th>Signed up</th></tr>
            </thead>
            <tbody>
              {data.data.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.id}</td>
                  <td>{c.firstName} {c.lastName}</td>
                  <td>{c.email}</td>
                  <td>{c.city}, {c.state}</td>
                  <td>{humanize(c.segment)}</td>
                  <td>{humanize(c.acquisitionChannel)}</td>
                  <td>{formatDate(c.signupDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
