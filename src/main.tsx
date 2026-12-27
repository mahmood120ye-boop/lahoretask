import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  const APP_VERSION = '3.1';
  const VERSION_STORAGE_KEY = 'lahoretask_app_version';
  const SW_RELOAD_GUARD_KEY = 'lahoretask_sw_reloaded_v3_1';
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;

  const triggerCleanReloadOnce = () => {
    if (refreshing) return;
    try {
      if (window.sessionStorage.getItem(SW_RELOAD_GUARD_KEY) === '1') {
        return;
      }
      window.sessionStorage.setItem(SW_RELOAD_GUARD_KEY, '1');
    } catch {
      // Proceed if sessionStorage is restricted
    }
    refreshing = true;
    window.location.reload();
  };

  try {
    if (window.localStorage.getItem(VERSION_STORAGE_KEY) !== APP_VERSION) {
      window.localStorage.setItem(VERSION_STORAGE_KEY, APP_VERSION);
      if ('caches' in window) {
        void window.caches.keys().then((keys) => {
          keys.forEach((key) => {
            if (!key.includes(APP_VERSION) && !key.includes('fonts')) {
              void window.caches.delete(key);
            }
          });
        });
      }
    }
  } catch {
    // Ignore storage restrictions
  }

  if (hadController) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      triggerCleanReloadOnce();
    });
  }

  const updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration || !import.meta.env.PROD) return;
      void registration.update().catch(() => undefined);
    },
    onNeedRefresh() {
      void updateSW(true);
    },
    onRegisterError() {
      // Non-fatal in preview/restricted iframes
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
