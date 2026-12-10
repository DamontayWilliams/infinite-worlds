import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Two ways to run the dev server:
//   npm run dev        -> http://localhost:5173 (desktop testing on this computer)
//   npm run dev:quest  -> https://<your-computer-ip>:5173 (Meta Quest over Wi-Fi)
//
// WebXR only works on "secure" pages (https:// or localhost), which is why the
// Quest mode turns on a self-signed HTTPS certificate and listens on your network.
export default defineConfig(({ mode }) => {
  const quest = mode === 'quest';
  return {
    // Relative paths, so the built site works from any folder or sub-URL
    // (e.g. https://<you>.github.io/infinite-worlds/).
    base: './',
    plugins: quest ? [basicSsl()] : [],
    server: {
      host: quest ? true : 'localhost',
      port: 5173,
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1200,
    },
  };
});
