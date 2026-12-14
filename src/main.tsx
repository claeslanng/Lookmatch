import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { useStore } from './state/store';
import { usePreviews } from './state/previews';
import { setupPwa } from './pwa';

if (location.search.includes('e2e')) Object.assign(window, { __store: useStore, __previews: usePreviews });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

setupPwa();
