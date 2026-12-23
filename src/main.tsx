import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './index.css';
import {
  getMsUntilNextJstMidnight,
  isChristmasEvent,
  resolveSeasonalEvent,
  type SeasonalEvent,
} from './theme/seasonalTheme.js';
import { appTheme, christmasTheme } from './theme/theme.js';

/**
 * 日本時間（JST）の季節イベントに応じてテーマを切り替え、
 * タブを開きっぱなしで日付をまたいだ際にも自動で反映するルートラッパー。
 */
function Root() {
  const [seasonalEvent, setSeasonalEvent] = useState<SeasonalEvent>(() =>
    resolveSeasonalEvent(new Date(), window.location.search),
  );

  useEffect(() => {
    let timerId: number | null = null;
    const scheduleNextCheck = () => {
      const waitMs = getMsUntilNextJstMidnight(new Date());
      timerId = window.setTimeout(() => {
        setSeasonalEvent(resolveSeasonalEvent(new Date(), window.location.search));
        scheduleNextCheck();
      }, waitMs);
    };
    scheduleNextCheck();
    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  const activeTheme = isChristmasEvent(seasonalEvent) ? christmasTheme : appTheme;

  return (
    <ThemeProvider theme={activeTheme}>
      <CssBaseline />
      <App seasonalEvent={seasonalEvent} />
    </ThemeProvider>
  );
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('マウント先の #root 要素が見つかりませんでした。');
}

createRoot(rootElement).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
