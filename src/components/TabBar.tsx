import type { Tab } from '../types';
import { cx } from '../lib/util';

function LogIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h10" strokeLinecap="round" />
    </svg>
  );
}

function StatsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M5 19V9M12 19V5M19 19v-6" strokeLinecap="round" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4 7h1.4M9.6 7H20" strokeLinecap="round" />
      <circle cx="7.5" cy="7" r="2.1" />
      <path d="M4 12h9.4M17.6 12H20" strokeLinecap="round" />
      <circle cx="15.5" cy="12" r="2.1" />
      <path d="M4 17h3.9M12.1 17H20" strokeLinecap="round" />
      <circle cx="10" cy="17" r="2.1" />
    </svg>
  );
}

const TABS: Array<{ id: Tab; label: string; icon: () => React.ReactElement }> = [
  { id: 'log', label: 'Log', icon: LogIcon },
  { id: 'stats', label: 'Stats', icon: StatsIcon },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

export function TabBar({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <nav className="tabbar" aria-label="Sections">
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          className={cx('tab', tab === id && 'is-active')}
          onClick={() => onChange(id)}
          aria-current={tab === id ? 'page' : undefined}
        >
          <Icon />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
