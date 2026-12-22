import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadRunsDataset } from './data/loadRuns';
import './index.css';

// Start fetching activities.json immediately as main JS executes (single deduplicated request)
void loadRunsDataset().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
