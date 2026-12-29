import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/noto-sans-jp/index.css';
import { render } from 'preact';
import { App } from './App.tsx';
import { Lager } from './lager.ts';
import './stil.css';
import './graph.css';
import './statistik.css';
import './ueben.css';
import './aussprache.css';
import './tutor.css';

const lager = new Lager();
render(<App lager={lager} />, document.getElementById('app')!);
void lager.starte();
if (!import.meta.env.DEV && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js');
// Nur für Prüfläufe im Browser: `vite build --mode test`
if (import.meta.env.MODE === 'test') Object.assign(globalThis, { lager });
