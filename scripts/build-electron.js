const { build } = require('esbuild');
const fs = require('fs');
const path = require('path');

const projectRoot = path.join(__dirname, '..');
const outDir = path.join(projectRoot, 'dist-electron');

async function buildElectronFiles() {
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const common = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron', '@lydell/node-pty', 'better-sqlite3'],
    logLevel: 'info',
  };

  await Promise.all([
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'electron', 'main.ts')],
      outfile: path.join(outDir, 'main.js'),
    }),
    build({
      ...common,
      entryPoints: [path.join(projectRoot, 'electron', 'preload.ts')],
      outfile: path.join(outDir, 'preload.js'),
    }),
  ]);
}

buildElectronFiles().catch((err) => {
  console.error('Failed to build Electron files:', err);
  process.exit(1);
});
