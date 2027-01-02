import { lazy, useEffect, useLayoutEffect, useRef } from 'react';
import { HashRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { ConfirmProvider, ToastProvider } from './components/ui/feedback';
import { AppDataProvider } from './state/AppData';
import { applyTheme, applyTransparency, usePrefs } from './lib/storage';
import { DashboardPage } from './pages/DashboardPage';
import StudyPage from './pages/StudyPage';

// Route-level code splitting keeps the first load small; PDF.js is only fetched on the upload screens.
// The study page and its modes are part of that first load: a screen that loads late shows a spinner for at least 300 ms.
const SetsPage = lazy(() => import('./pages/SetsPage'));
const SetDetailPage = lazy(() => import('./pages/SetDetailPage'));
const SetEditorPage = lazy(() => import('./pages/SetEditorPage'));
const UploadPage = lazy(() => import('./pages/UploadPage'));
const ImportReviewPage = lazy(() => import('./pages/ImportReviewPage'));
const ReviewDuePage = lazy(() => import('./pages/ReviewDuePage'));
const ProgressPage = lazy(() => import('./pages/ProgressPage'));
const StreakPage = lazy(() => import('./pages/StreakPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function ThemeSync() {
  const { theme, reduceTransparency } = usePrefs();
  useEffect(() => applyTransparency(reduceTransparency), [reduceTransparency]);
  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);
  return null;
}

/** Each screen starts at its top. Going back returns to where you were on it. */
function ScrollPlace() {
  const { pathname, state } = useLocation();
  const type = useNavigationType();
  const places = useRef(new Map<string, number>());
  useEffect(() => {
    window.history.scrollRestoration = 'manual';
  }, []);
  useLayoutEffect(() => {
    const back = type === 'POP' || (state as { back?: boolean } | null)?.back;
    window.scrollTo(0, (back && places.current.get(pathname)) || 0);
    const onScroll = () => places.current.set(pathname, window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AppDataProvider>
          <ThemeSync />
          <HashRouter>
            <ScrollPlace />
            <Routes>
              <Route element={<AppLayout />}>
                <Route index element={<DashboardPage />} />
                <Route path="sets" element={<SetsPage />} />
                <Route path="sets/new" element={<SetEditorPage />} />
                <Route path="sets/:setId" element={<SetDetailPage />} />
                <Route path="sets/:setId/edit" element={<SetEditorPage />} />
                <Route path="upload" element={<UploadPage />} />
                <Route path="upload/:importId" element={<ImportReviewPage />} />
                <Route path="review" element={<ReviewDuePage />} />
                <Route path="progress" element={<ProgressPage />} />
                <Route path="streak" element={<StreakPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
              <Route path="study/:mode" element={<StudyPage />} />
            </Routes>
          </HashRouter>
        </AppDataProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
