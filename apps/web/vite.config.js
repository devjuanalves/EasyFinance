import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'deployment-mode',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'deployment.json',
          source: JSON.stringify({
            authMode: process.env.VITE_AUTH_MODE === 'api' ? 'api' : 'demo',
          }),
        });
      },
    },
  ],
  envDir: fileURLToPath(new URL('../../', import.meta.url)),
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3001' } },
  },
});
