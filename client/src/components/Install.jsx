import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './ui';

let deferred = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; window.dispatchEvent(new Event('gh-installable')); });
}
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

export default function InstallButton({ className = 'btn btn-accent', label = 'Get the app' }) {
  const [, force] = useState(0);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    window.addEventListener('gh-installable', f);
    window.addEventListener('appinstalled', f);
    return () => { window.removeEventListener('gh-installable', f); window.removeEventListener('appinstalled', f); };
  }, []);
  if (standalone()) return null;
  const ua = navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua);
  const click = async () => {
    if (deferred) {
      deferred.prompt();
      try { await deferred.userChoice; } catch { /* ignore */ }
      deferred = null;
      force((n) => n + 1);
    } else setHelp(true);
  };
  return (
    <>
      <button type="button" className={className} onClick={click}>📲 {label}</button>
      {help && createPortal(
        <Modal title="Install GharHelp on your phone" onClose={() => setHelp(false)}>
          <div className="stack">
            {ios ? (
              <ol className="small" style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 8 }}>
                <li>Open this page in <b>Safari</b> (it will not work from inside other apps).</li>
                <li>Tap the <b>Share</b> button (square with an up arrow).</li>
                <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
              </ol>
            ) : (
              <ol className="small" style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 8 }}>
                <li>Open this page in <b>Chrome</b> on your Android phone.</li>
                <li>Tap the <b>⋮</b> menu at the top right.</li>
                <li>Tap <b>Install app</b> (or <b>Add to Home screen</b>), then confirm.</li>
              </ol>
            )}
            <div className="muted small">GharHelp then opens full screen from your home screen, like any other app, with no app store needed.</div>
            <button type="button" className="btn btn-primary" onClick={() => setHelp(false)}>Got it</button>
          </div>
        </Modal>, document.body)}
    </>
  );
}
