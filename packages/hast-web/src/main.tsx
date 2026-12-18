import 'virtual:uno.css';
import '@hamsterbase-modules/ui/styles.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadAnalytics } from './analytics';
import { App } from './App';

loadAnalytics();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
