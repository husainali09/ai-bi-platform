import { NavLink, Outlet } from 'react-router';

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/analytics', label: 'Analytics' },
  { to: '/chat', label: 'BI Assistant' },
  { to: '/ask', label: 'Ask AI' },
  { to: '/insights', label: 'Insights' },
  { to: '/evaluation', label: 'Evaluation' },
  { to: '/orders', label: 'Orders' },
  { to: '/products', label: 'Products' },
  { to: '/customers', label: 'Customers' },
];

export function DashboardLayout() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>▮▮▮</span>
          <div>
            <div className="brand-name">AI BI Platform</div>
            <div className="brand-sub">Business Intelligence</div>
          </div>
        </div>
        <nav aria-label="Main">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">Step 11 · Evaluation</div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
