import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { spawn } from 'child_process';
import fs from 'fs';

// Custom plugin to build electron files without auto-starting
function electronBuildPlugin() {
  return {
    name: 'electron-build',
    async buildStart() {
      // Ensure dist-electron directory exists
      if (!fs.existsSync('dist-electron')) {
        fs.mkdirSync('dist-electron', { recursive: true });
      }
    },
    async configureServer() {
      // Build electron files with esbuild
      const { build } = await import('esbuild');

      const buildElectron = async () => {
        await build({
          entryPoints: ['electron/main.ts'],
          bundle: true,
          platform: 'node',
          outfile: 'dist-electron/main.js',
          external: ['electron', '@lydell/node-pty', 'better-sqlite3'],
          format: 'cjs',
        });

        await build({
          entryPoints: ['electron/preload.ts'],
          bundle: true,
          platform: 'node',
          outfile: 'dist-electron/preload.js',
          external: ['electron', '@lydell/node-pty', 'better-sqlite3'],
          format: 'cjs',
        });

        console.log('Electron files built');
      };

      await buildElectron();

      // Watch for changes
      fs.watch('electron', { recursive: true }, async (eventType, filename) => {
        if (filename?.endsWith('.ts')) {
          console.log('Rebuilding electron files...');
          await buildElectron();
        }
      });
    },
  };
}

export default defineConfig({
  base: './', // Critical for file:// protocol in Electron production builds
  plugins: [
    react(),
    electronBuildPlugin(),
  ],
  server: {
    // LAN exposure must be explicitly enabled via VITE_ALLOW_LAN=1.
    // Default is localhost-only for safer dev behavior, including from WSL.
    host: process.env.VITE_ALLOW_LAN === '1' ? '0.0.0.0' : 'localhost',
    port: 5173,
    strictPort: true,
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        ide: resolve(__dirname, 'ide.html'),
      },
    },
  },
});
