import { useState } from 'react';
import { api } from '../api/client';
import { useApi } from '../hooks/useApi';
import { StatusBadge } from '../components/StatusBadge';
import { ErrorMessage, Loading } from '../components/StateMessage';
import { formatCurrency } from '../utils/format';

export function ProductsPage() {
  const [categoryId, setCategoryId] = useState('');
  const categories = useApi((signal) => api.categories({ signal }));
  const products = useApi((signal) => api.products({ categoryId: categoryId || undefined }, { signal }), [categoryId]);
  const categoryName = new Map(categories.data?.data.map((c) => [c.id, c.name]));

  return (
    <>
      <header className="page-header">
        <h1>Products</h1>
        <p className="muted">{products.data?.meta.total ?? 0} products in the catalog</p>
      </header>
      <section className="card">
        <div className="toolbar">
          <label>
            Category{' '}
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All</option>
              {categories.data?.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        {products.error && <ErrorMessage error={products.error} onRetry={products.reload} />}
        {!products.data && !products.error && <Loading />}
        {products.data && (
          <table className="table">
            <thead>
              <tr><th>SKU</th><th>Name</th><th>Category</th><th className="num">Price</th><th className="num">Cost</th><th className="num">Stock</th><th>Status</th></tr>
            </thead>
            <tbody>
              {products.data.data.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.sku}</td>
                  <td>{p.name}</td>
                  <td>{categoryName.get(p.categoryId) ?? p.categoryId}</td>
                  <td className="num">{formatCurrency(p.price)}</td>
                  <td className="num">{formatCurrency(p.cost)}</td>
                  <td className="num">{p.stockQuantity}</td>
                  <td><StatusBadge status={p.isActive ? 'ok' : 'cancelled'} label={p.isActive ? 'active' : 'inactive'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
