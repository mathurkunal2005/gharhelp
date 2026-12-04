import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getToken, setToken } from './api';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }) {
  const [me, setMe] = useState(null); // { user, profile?, services?, availability? }
  const [booting, setBooting] = useState(!!getToken());
  const [meta, setMeta] = useState({ services: [], localities: {} });
  const [toasts, setToasts] = useState([]);
  const [tick, setTick] = useState(0); // bumps whenever the server says "something changed"
  const [unread, setUnread] = useState(0);
  const socketRef = useRef(null);
  const toastId = useRef(0);

  const toast = useCallback((message, tone = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 4000);
  }, []);

  const reloadMe = useCallback(async () => {
    const data = await api.get('/me');
    setMe(data);
    return data;
  }, []);

  const refreshUnread = useCallback(async () => {
    try {
      const r = await api.get('/notifications');
      setUnread(r.unread);
    } catch { /* ignore */ }
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setMe(null);
    setUnread(0);
    socketRef.current?.disconnect();
    socketRef.current = null;
  }, []);

  const login = useCallback(async (token) => {
    setToken(token);
    await reloadMe();
  }, [reloadMe]);

  useEffect(() => {
    api.get('/meta').then(setMeta).catch(() => {});
    if (getToken()) {
      reloadMe().catch(() => setToken(null)).finally(() => setBooting(false));
    }
    const onUnauthorized = () => logout();
    window.addEventListener('gharhelp:unauthorized', onUnauthorized);
    return () => window.removeEventListener('gharhelp:unauthorized', onUnauthorized);
  }, [reloadMe, logout]);

  // live updates
  useEffect(() => {
    if (!me) return undefined;
    refreshUnread();
    const socket = io({ auth: { token: getToken() } });
    socketRef.current = socket;
    socket.on('notification', (n) => {
      toast(`${n.title}${n.body ? ' - ' + n.body : ''}`, 'info');
      setUnread((u) => u + 1);
      setTick((t) => t + 1);
    });
    socket.on('refresh', () => setTick((t) => t + 1));
    return () => socket.disconnect();
  }, [me?.user?.id, refreshUnread, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(
    () => ({ me, user: me?.user, booting, meta, toast, toasts, tick, unread, setUnread, login, logout, reloadMe, refreshUnread }),
    [me, booting, meta, toasts, tick, unread, toast, login, logout, reloadMe, refreshUnread]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// Load data from the API; reloads automatically on live "refresh" events.
export function useLoad(fn, deps = []) {
  const { tick } = useApp();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const run = useCallback(async (silent) => {
    if (!silent) setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fnRef.current();
      setState({ data, error: null, loading: false });
    } catch (e) {
      setState({ data: null, error: e.message, loading: false });
    }
  }, []);
  useEffect(() => {
    run(false);
  }, [...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tick > 0) run(true);
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: () => run(true) };
}
