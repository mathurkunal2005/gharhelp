import { useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, Link } from 'react-router-dom';
import { useApp } from './context';
import { Toasts, Spinner } from './components/ui';
import { Login, Register } from './pages/Auth';
import Search from './pages/Search';
import HelperProfile from './pages/HelperProfile';
import Bookings from './pages/Bookings';
import BookingDetail from './pages/BookingDetail';
import Dashboard from './pages/Dashboard';
import Ledger from './pages/Ledger';
import Favorites from './pages/Favorites';
import MyProfile from './pages/MyProfile';
import Account from './pages/Account';
import Notifications from './pages/Notifications';
import Outbox from './pages/Outbox';

function Shell({ children }) {
  const { user, unread, logout } = useApp();
  const [open, setOpen] = useState(false);
  const isHelper = user.role === 'helper';
  const links = isHelper
    ? [['/', 'Dashboard', true], ['/bookings', 'Requests & jobs'], ['/ledger', 'Earnings'], ['/profile', 'My profile']]
    : [['/', 'Find help', true], ['/bookings', 'My bookings'], ['/favorites', 'Trusted helpers'], ['/ledger', 'Payments']];
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand" onClick={() => setOpen(false)}>🏠 <span>GharHelp</span></Link>
        <button className="icon-btn menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Menu">☰</button>
        <nav className={`nav ${open ? 'nav-open' : ''}`} onClick={() => setOpen(false)}>
          {links.map(([to, label, end]) => (
            <NavLink key={to} to={to} end={!!end} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>
          ))}
          <span className="nav-spacer" />
          <NavLink to="/notifications" className={({ isActive }) => `bell ${isActive ? 'active' : ''}`}>
            🔔 Alerts{unread > 0 && <span className="count">{unread > 99 ? '99+' : unread}</span>}
          </NavLink>
          <NavLink to="/account" className={({ isActive }) => (isActive ? 'active' : '')}>👤 {user.name.split(' ')[0]}</NavLink>
          <button className="linklike" onClick={logout}>Log out</button>
        </nav>
      </header>
      <main className="container">{children}</main>
      <footer className="footer">GharHelp - college major project. Demo mode: OTPs, SMS and payments are simulated.</footer>
    </div>
  );
}

function Protected({ children }) {
  const { user, booting } = useApp();
  const loc = useLocation();
  if (booting) return <Spinner label="Starting GharHelp..." />;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  return <Shell>{children}</Shell>;
}

export default function App() {
  const { user, toasts, booting } = useApp();
  return (
    <>
      <Routes>
        <Route path="/login" element={booting ? <Spinner /> : user ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/register" element={booting ? <Spinner /> : user ? <Navigate to="/" replace /> : <Register />} />
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/helpers/:id" element={<Protected><HelperProfile /></Protected>} />
        <Route path="/bookings" element={<Protected><Bookings /></Protected>} />
        <Route path="/bookings/:id" element={<Protected><BookingDetail /></Protected>} />
        <Route path="/favorites" element={<Protected><Favorites /></Protected>} />
        <Route path="/ledger" element={<Protected><Ledger /></Protected>} />
        <Route path="/profile" element={<Protected><MyProfile /></Protected>} />
        <Route path="/account" element={<Protected><Account /></Protected>} />
        <Route path="/notifications" element={<Protected><Notifications /></Protected>} />
        <Route path="/messages" element={<Protected><Outbox /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts toasts={toasts} />
    </>
  );
}

function Home() {
  const { user } = useApp();
  return user.role === 'helper' ? <Dashboard /> : <Search />;
}
