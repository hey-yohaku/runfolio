import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadRunsDataset } from './data/loadRuns';
import './index.css';

// Start fetching activities.json immediately as main JS executes (single deduplicated request)
void loadRunsDataset().catch(() => {});
// Warm the lazy Leaflet map chunk in parallel so the route card paints without waiting on first render
void import('./components/RealStreetMap').catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
