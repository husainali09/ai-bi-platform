import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server on 5174 and API on 3001 (so this can run next to ai-payment-operations on 5173/3000).
// In development every /api request is proxied to the Express server,
// so the browser only ever talks to the Vite origin.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:3001';

  return {
    plugins: [react()],
    server: {
      port: 5174,
      strictPort: true,
      proxy: {
        '/api': { target: apiTarget, changeOrigin: true },
      },
    },
  };
});
