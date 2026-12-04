import { useState } from 'react';
import Icon from './Icon';
import { useT } from '../i18n';

const FACTS = {
  customer: [
    { icon: 'shield', q: 'Is my phone number safe?', a: 'Yes. A helper only sees your number and full address after they accept your request.' },
    { icon: 'calendar', q: 'What if the helper is busy?', a: 'Nothing is double booked. When a helper accepts one request, clashing requests are declined automatically.' },
    { icon: 'bell', q: 'How long do I wait?', a: 'Helpers answer each request themselves. If nobody replies in 24 hours, it expires and you can try someone else.' },
    { icon: 'wallet', q: 'Do I pay inside the app?', a: 'No. You record cash or UPI payments, and the helper confirms them. A monthly statement adds it all up.' },
    { icon: 'star', q: 'What is a trust score?', a: 'A 0 to 100 number built from ratings, finished jobs, quick replies and attendance. Reports lower it.' },
    { icon: 'list', q: 'A visit was missed. Now what?', a: 'Mark it disputed. Disputed visits are not counted in the monthly statement.' },
  ],
  helper: [
    { icon: 'bell', q: 'Do I have to accept everything?', a: 'Never. Accept, decline, or counter with your own time. The choice is always yours.' },
    { icon: 'star', q: 'How do I grow my trust score?', a: 'Reply fast, show up, finish jobs and collect good ratings. New helpers start near 75.' },
    { icon: 'shield', q: 'What do reports do?', a: 'Each distinct customer report lowers your score. At 3 reports your profile is paused until you appeal.' },
    { icon: 'wallet', q: 'How do I get paid?', a: 'Customers record payments and you confirm them. Advances are subtracted from your monthly statement.' },
    { icon: 'calendar', q: 'Can two jobs clash?', a: 'No. Once you accept a request, overlapping ones are declined for you automatically.' },
  ],
  guest: [
    { icon: 'shield', q: 'Phone numbers stay private', a: 'Contact details are shared only after a helper accepts your booking.' },
    { icon: 'bell', q: 'Helpers choose their jobs', a: 'Every request goes to the helper, who can accept, decline or counter it.' },
    { icon: 'star', q: 'Trust you can see', a: 'A trust score from ratings, reliability and reports sits on every profile.' },
    { icon: 'wallet', q: 'Simple payment records', a: 'Log cash or UPI, get a clear monthly statement. No gateway, no fees.' },
  ],
};

export default function FactCards({ kind = 'customer', dark = false }) {
  const { t } = useT();
  const [flipped, setFlipped] = useState({});
  const items = FACTS[kind] || FACTS.customer;
  return (
    <section className={`facts-strip ${dark ? 'facts-dark' : ''}`} aria-label="How GharHelp works">
      <div className="facts-head"><b>{t('Did you know?')}</b><span>{t('Tap a card')}</span></div>
      <div className="facts-row">
        {items.map((f, i) => (
          <button type="button" key={f.q} className={`fcard ${flipped[i] ? 'flip' : ''}`} onClick={() => setFlipped((s) => ({ ...s, [i]: !s[i] }))} aria-label={`${t(f.q)} ${t('Tap a card')}`}>
            <span className="fcard-in">
              <span className="fcard-face fcard-front">
                <span className="fcard-ic"><Icon name={f.icon} size={20} /></span>
                <span className="fcard-q">{t(f.q)}</span>
                <span className="fcard-tap">{t('Tap for answer')}</span>
              </span>
              <span className="fcard-face fcard-back"><span className="fcard-a">{t(f.a)}</span></span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
