import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './index.css';
import { App } from './App';
import { initInstallPrompt } from './lib/install';
import { installGlass } from './components/glass/runtime';

initInstallPrompt();
installGlass();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
