import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.jsx';
import './app.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const base = import.meta.env.BASE_URL;
  const deployed = location.pathname.startsWith(base);
  registerSW({
    immediate: true,
    scope: deployed ? base : './',
    ...(deployed ? {} : { swUrl: './sw.js' }),
  });
}

createRoot(document.getElementById('root')).render(<App />);
