import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from '@/ui/App';
import '@/ui/styles/globals.css';

// Compact popup is P1 (PRD §9.1) — reuses the same App shell in a smaller frame.
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App surface="popup" />
  </React.StrictMode>,
);
