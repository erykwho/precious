import { createBootstrapInfo } from '@precious/core';

export function App() {
  const info = createBootstrapInfo();

  return (
    <main className="app-shell">
      <div className="bootstrap-card">
        <h1>{info.name}</h1>
        <p>Roguelike de Vida Real — v{info.version}</p>
        <p className="bootstrap-sub">Base do monorepo inicializada e pronta para o MVP 0.1.</p>
      </div>
    </main>
  );
}
