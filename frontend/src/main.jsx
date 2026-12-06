import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import Portal from './App';

function App() {
  return (
    <main className="page-shell">
      <section className="hero-card">
        <p className="eyebrow">Rodic Consultants</p>
        <h1>The Clear Path</h1>
        <p className="tagline">Contractor Grievance Redressal System</p>
        <div className="status-pill"><span /> Phase 1 foundation is ready</div>
      </section>
      <section className="info-grid">
        <article><h2>For contractors</h2><p>Raise and follow grievances with visibility into their status.</p></article>
        <article><h2>For officers</h2><p>Keep ownership, deadlines and escalations in one place.</p></article>
        <article><h2>Built for trust</h2><p>Every future update will be supported by a clear audit trail.</p></article>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<Portal />);
