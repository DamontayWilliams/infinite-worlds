import { App } from './core/App.js';

/**
 * Entry point. index.html loads this file; it creates the App and starts it.
 * The app is also exposed as `window.app` so you can poke at it from the
 * browser's developer console (F12), e.g. `app.worlds.history`.
 */
const app = new App(document.getElementById('app'));
window.app = app;
app.start().catch((err) => {
  console.error('Infinite Worlds failed to start:', err);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre class="fatal">Something went wrong while starting.\n${err?.message || err}</pre>`
  );
});
