import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import HI from './hi';
import { setAutoLang } from './autoTranslate';

const Ctx = createContext({ lang: 'en', t: (s) => s, setLang: () => {} });

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('gh-lang') === 'hi' ? 'hi' : 'en'; } catch { return 'en'; } });
  const setLang = useCallback((l) => { setLangState(l); try { localStorage.setItem('gh-lang', l); } catch { /* ignore */ } }, []);
  useEffect(() => { document.documentElement.lang = lang; setAutoLang(lang); }, [lang]);
  const t = useCallback((s) => (lang === 'hi' ? (HI[s] ?? s) : s), [lang]);
  const value = useMemo(() => ({ lang, t, setLang }), [lang, t, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useT = () => useContext(Ctx);

export function LangToggle({ className = '' }) {
  const { lang, setLang } = useT();
  return (
    <button type="button" className={`lang-toggle ${className}`} onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')} aria-label="Change language" title="हिंदी / English">
      <span className={lang === 'en' ? 'on' : ''}>EN</span><span className={lang === 'hi' ? 'on' : ''}>हिं</span>
    </button>
  );
}
