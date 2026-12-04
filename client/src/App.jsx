import { Navigate, NavLink, Route, Routes, useLocation, Link } from 'react-router-dom';
import { useApp } from './context';
import { Toasts, Spinner } from './components/ui';
import Icon from './components/Icon';
import { useT, LangToggle } from './i18n';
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
import SharePage from './pages/SharePage';
import Calendar from './pages/Calendar';
import InstallButton from './components/Install';
import Receipt from './pages/Receipt';

function Shell({ children }) {
  const { user, unread, logout } = useApp();
  const { t } = useT();
  const isHelper = user.role === 'helper';
  const links = isHelper
    ? [['/', 'Dashboard', 'home', true], ['/bookings', 'Requests', 'calendar'], ['/ledger', 'Earnings', 'wallet'], ['/profile', 'Profile', 'user']]
    : [['/', 'Find help', 'home', true], ['/bookings', 'Bookings', 'calendar'], ['/favorites', 'Saved', 'heart'], ['/ledger', 'Payments', 'wallet']];
  const bell = unread > 0 ? <span className="count">{unread > 99 ? '99+' : unread}</span> : null;
  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand"><span className="logo"><Icon name="home" size={17} /></span><span>GharHelp</span></Link>
        <nav className="nav">
          {links.map(([to, label, , end]) => (
            <NavLink key={to} to={to} end={!!end} className={({ isActive }) => (isActive ? 'active' : '')}>{t(label)}</NavLink>
          ))}
        </nav>
        <div className="top-actions">
          <LangToggle />
          <NavLink to="/notifications" className="top-btn" aria-label="Alerts"><Icon name="bell" />{bell}</NavLink>
          <NavLink to="/account" className="top-btn top-user" aria-label="Account"><Icon name="user" /><span className="top-name">{user.name.split(' ')[0]}</span></NavLink>
          <button className="top-btn" onClick={logout} aria-label={t('Log out')} title={t('Log out')}><Icon name="logout" /></button>
        </div>
      </header>
      <main className="container">{children}</main>
      <footer className="footer"><b>GharHelp</b> · Bharosemand madad, aapke darwaze par.<div style={{ marginTop: 8 }}><InstallButton className="btn btn-sm" label="Get the app" /></div></footer>
      <nav className="tabbar" aria-label="Main">
        {links.map(([to, label, icon, end]) => (
          <NavLink key={to} to={to} end={!!end} className={({ isActive }) => (isActive ? 'active' : '')}><Icon name={icon} size={22} /><span>{t(label)}</span></NavLink>
        ))}
        <NavLink to="/notifications" className={({ isActive }) => (isActive ? 'active' : '')}><span className="tab-ic"><Icon name="bell" size={22} />{bell}</span><span>{t('Alerts')}</span></NavLink>
        <NavLink to="/account" className={({ isActive }) => (isActive ? 'active' : '')}><Icon name="user" size={22} /><span>{t('Account')}</span></NavLink>
      </nav>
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
        <Route path="/share/:token" element={<SharePage />} />
        <Route path="/login" element={booting ? <Spinner /> : user ? <Navigate to="/" replace /> : <Login />} />
        <Route path="/register" element={booting ? <Spinner /> : user ? <Navigate to="/" replace /> : <Register />} />
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/helpers/:id" element={<Protected><HelperProfile /></Protected>} />
        <Route path="/bookings" element={<Protected><Bookings /></Protected>} />
        <Route path="/bookings/:id" element={<Protected><BookingDetail /></Protected>} />
        <Route path="/bookings/:id/receipt" element={<Protected><Receipt /></Protected>} />
        <Route path="/calendar" element={<Protected><Calendar /></Protected>} />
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
