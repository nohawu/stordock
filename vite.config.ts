import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import fs from 'node:fs/promises';
import path from 'node:path';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'local-pdf-resources',
      async configResolved(config) {
        if (process.env.VITEST) return;
        for (const folder of ['cmaps', 'standard_fonts', 'wasm'])
          await fs.cp(
            path.resolve(config.root, 'node_modules/pdfjs-dist', folder),
            path.resolve(config.publicDir, 'pdf-assets', folder),
            { recursive: true },
          );
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/'))
            return 'react-vendor';
          if (id.includes('node_modules/lucide-react/')) return 'icons';
          if (id.includes('node_modules/@tanstack/react-virtual/')) return 'virtual';
          if (id.includes('node_modules/pdfjs-dist/')) return 'pdf';
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/.desktop-smoke/**', '**/test-results/**', '**/release/**', '**/.openidea/**'],
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
