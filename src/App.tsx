import { useEffect, useState } from 'react';
import type { Tab } from './types';
import { useStore } from './lib/store';
import { TabBar } from './components/TabBar';
import { LogScreen } from './screens/LogScreen';
import { StatsScreen } from './screens/StatsScreen';
import { SettingsScreen } from './screens/SettingsScreen';

export default function App() {
  const [tab, setTab] = useState<Tab>('log');
  const { doc } = useStore();
  const theme = doc.settings.theme;

  // Screens stay mounted to preserve their state, but the window scroll offset is
  // shared — without this you'd land halfway down the next tab.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  // 'system' leaves the attribute off, so the prefers-color-scheme rules govern.
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="app">
      <div hidden={tab !== 'log'}>
        <LogScreen />
      </div>
      <div hidden={tab !== 'stats'}>
        <StatsScreen />
      </div>
      <div hidden={tab !== 'settings'}>
        <SettingsScreen />
      </div>
      <TabBar tab={tab} onChange={setTab} />
    </div>
  );
}
