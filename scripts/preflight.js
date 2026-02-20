#!/usr/bin/env node
/**
 * Preflight Check & Auto-Install System
 *
 * Checks and auto-fixes native module dependencies before Electron starts.
 * Zero external dependencies - pure CommonJS.
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Root directory (parent of scripts/)
const root = path.join(__dirname, '..');
const packageJsonPath = path.join(root, 'package.json');

/**
 * Detect host shell for platform display
 */
function detectShell() {
  if (process.platform === 'win32') {
    return process.env.PSModulePath ? 'PowerShell' : 'CMD';
  }
  if (process.platform === 'linux' && process.env.WSL_DISTRO_NAME) {
    return `WSL ${process.env.WSL_DISTRO_NAME}`;
  }
  const shell = process.env.SHELL || 'bash';
  return path.basename(shell);
}

/**
 * Get platform-specific binary package names
 */
function getPlatformBinaries() {
  const platform = process.platform;
  const arch = process.arch;
  const platformArch = `${platform}-${arch}`;

  return {
    esbuild: `@esbuild/${platformArch}`,
    nodePty: `@lydell/node-pty-${platformArch}`,
    platformArch
  };
}

/**
 * Read version from package.json dependencies
 */
function getPackageVersions() {
  try {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

    // Get esbuild version from optionalDependencies
    const esbuildVersion = pkg.optionalDependencies?.['@esbuild/win32-x64']
      || pkg.optionalDependencies?.['@esbuild/darwin-arm64']
      || pkg.optionalDependencies?.['@esbuild/darwin-x64']
      || pkg.optionalDependencies?.['@esbuild/linux-x64']
      || '^0.21.5'; // fallback

    // Get node-pty version from dependencies
    const nodePtyVersion = pkg.dependencies?.['@lydell/node-pty'] || '^1.1.0';

    return { esbuildVersion, nodePtyVersion };
  } catch (err) {
    console.error('[preflight] ERROR: Could not read package.json:', err.message);
    process.exit(1);
  }
}

/**
 * Check if a package is installed
 */
function isPackageInstalled(packageName) {
  const packagePath = path.join(root, 'node_modules', ...packageName.split('/'));
  return fs.existsSync(packagePath);
}

const SAFE_VERSION = /^[\^~]?[\d.]+(-[\w.]+)?$/;

/**
 * Install a package
 */
function installPackage(packageName, version) {
  if (version && !SAFE_VERSION.test(version)) {
    console.error(`[preflight] ERROR: Invalid version format: ${version}`);
    process.exit(1);
  }
  const packageSpec = version ? `${packageName}@${version}` : packageName;
  try {
    execSync(`npm install --no-save ${packageSpec}`, {
      cwd: root,
      stdio: 'inherit',
      timeout: 120000
    });
    return true;
  } catch (err) {
    console.error(`[preflight] ERROR: Failed to install ${packageName}:`, err.message);
    return false;
  }
}

/**
 * Check and install node_modules
 */
function checkNodeModules() {
  process.stdout.write('[preflight] Checking node_modules... ');

  const nodeModulesPath = path.join(root, 'node_modules');

  if (!fs.existsSync(nodeModulesPath)) {
    console.log('MISSING');
    console.log('[preflight] Running npm install...');

    try {
      execSync('npm install --prefer-offline --no-audit --no-fund', {
        cwd: root,
        stdio: 'inherit',
        timeout: 300000
      });
      console.log('[preflight] npm install completed');
      return true;
    } catch (err) {
      console.error('[preflight] ERROR: npm install failed:', err.message);
      process.exit(1);
    }
  }

  console.log('OK');
  return true;
}

/**
 * Check and install platform-specific esbuild binary
 */
function checkEsbuild(binaryName, version) {
  process.stdout.write(`[preflight] Checking ${binaryName}... `);

  if (isPackageInstalled(binaryName)) {
    console.log('OK');
    return true;
  }

  console.log('MISSING');
  process.stdout.write(`[preflight] Installing ${binaryName}... `);

  if (installPackage(binaryName, version)) {
    console.log('OK');
    return true;
  }

  console.error('[preflight] ERROR: Failed to install esbuild binary');
  process.exit(1);
}

/**
 * Check and install platform-specific node-pty binary
 */
function checkNodePty(binaryName, version) {
  process.stdout.write(`[preflight] Checking ${binaryName}... `);

  if (isPackageInstalled(binaryName)) {
    console.log('OK');
    return true;
  }

  console.log('MISSING');
  process.stdout.write(`[preflight] Installing ${binaryName}... `);

  if (installPackage(binaryName, version)) {
    console.log('OK');
    return true;
  }

  console.error('[preflight] ERROR: Failed to install node-pty binary');
  process.exit(1);
}

/**
 * The effective platform for Electron and native modules.
 * WSL is special: it's Linux but runs Windows Electron via interop,
 * so the effective platform is 'win32' — not 'linux'.
 * On all other platforms, it's just process.platform.
 */
function getEffectivePlatform() {
  if (process.platform === 'linux' && process.env.WSL_DISTRO_NAME) {
    return 'win32';
  }
  return process.platform;
}

/**
 * Check which platform the installed Electron binary targets.
 */
function getInstalledElectronPlatform() {
  const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
  if (fs.existsSync(path.join(electronDist, 'electron.exe'))) return 'win32';
  if (fs.existsSync(path.join(electronDist, 'Electron.app'))) return 'darwin';
  if (fs.existsSync(path.join(electronDist, 'electron'))) return 'linux';
  return null;
}

/**
 * Ensure the installed Electron binary matches the effective platform.
 * On native platforms, re-downloads if mismatched.
 * On WSL, ensures Windows electron.exe is present.
 */
function checkElectronBinary() {
  process.stdout.write('[preflight] Checking electron binary... ');

  const effective = getEffectivePlatform();
  const installed = getInstalledElectronPlatform();

  if (installed === effective) {
    console.log('OK');
    return;
  }

  if (!installed) {
    console.log('MISSING');
  } else {
    console.log(`WRONG PLATFORM (have ${installed}, need ${effective})`);
  }

  console.log(`[preflight] Re-downloading electron for ${effective}...`);
  try {
    const electronDir = path.join(root, 'node_modules', 'electron');
    const distDir = path.join(electronDir, 'dist');
    if (fs.existsSync(distDir)) {
      // Kill stale Electron processes that may lock files
      try {
        if (effective === 'win32') {
          execSync('taskkill.exe /f /im electron.exe', { stdio: 'ignore' });
        } else {
          execSync('pkill -f electron || true', { stdio: 'ignore' });
        }
      } catch {}
      execSync(process.platform === 'win32' ? 'timeout /t 1 /nobreak >nul' : 'sleep 1', { stdio: 'ignore' });

      // Delete dist folder — use cmd.exe for NTFS on WSL/Windows
      if (effective === 'win32' && process.platform === 'linux') {
        const winPath = distDir.replace(/^\/mnt\/([a-z])\//, (_, d) => `${d.toUpperCase()}:\\`).replace(/\//g, '\\');
        execSync(`cmd.exe /c "rmdir /s /q ${winPath}"`, { stdio: 'ignore' });
      } else if (process.platform === 'win32') {
        execSync(`rmdir /s /q "${distDir}"`, { stdio: 'ignore', shell: 'cmd.exe' });
      } else {
        execSync(`rm -rf "${distDir}"`, { stdio: 'ignore' });
      }
    }
    try { fs.unlinkSync(path.join(electronDir, 'path.txt')); } catch {}

    // Download electron for the effective platform
    const env = { ...process.env };
    if (effective !== process.platform) {
      // Force electron to download for the target platform
      env.npm_config_platform = effective;
      env.npm_config_arch = 'x64';
    }
    execSync('node node_modules/electron/install.js', {
      cwd: root,
      stdio: 'inherit',
      timeout: 300000,
      env
    });
    console.log('[preflight] Electron binary downloaded successfully');
  } catch (err) {
    console.error('[preflight] ERROR: Failed to download electron:', err.message);
    process.exit(1);
  }
}

/**
 * Check if better-sqlite3 native module is built for the correct platform and Electron ABI.
 * Uses getEffectivePlatform() so WSL checks for Windows PE format (matching electron.exe).
 */
function checkBetterSqlite3() {
  process.stdout.write('[preflight] Checking better-sqlite3... ');

  const effective = getEffectivePlatform();
  const nativeModule = path.join(root, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
  const markerPath = path.join(root, 'node_modules', 'better-sqlite3', '.electron-rebuild-marker');

  let needsRebuild = false;
  let reason = '';

  // Check 1: Does the native binary exist?
  if (!fs.existsSync(nativeModule)) {
    needsRebuild = true;
    reason = 'native module missing';
  }

  // Check 2: Does the binary format match the effective platform?
  if (!needsRebuild) {
    try {
      const fd = fs.openSync(nativeModule, 'r');
      const header = Buffer.alloc(4);
      fs.readSync(fd, header, 0, 4, 0);
      fs.closeSync(fd);

      const isPE = header[0] === 0x4D && header[1] === 0x5A;   // MZ (Windows PE)
      const isELF = header[0] === 0x7F && header[1] === 0x45;   // .ELF (Linux)
      const isMachO = (header[0] === 0xCF && header[1] === 0xFA) || (header[0] === 0xFE && header[1] === 0xED); // macOS

      if (effective === 'win32' && !isPE) {
        needsRebuild = true;
        reason = 'binary compiled for wrong platform';
      } else if (effective === 'linux' && !isELF) {
        needsRebuild = true;
        reason = 'binary compiled for wrong platform';
      } else if (effective === 'darwin' && !isMachO) {
        needsRebuild = true;
        reason = 'binary compiled for wrong platform';
      }
    } catch {
      needsRebuild = true;
      reason = 'cannot read native module header';
    }
  }

  // Check 3: Does the rebuild marker match effective platform + Electron version?
  if (!needsRebuild) {
    try {
      const electronPkg = path.join(root, 'node_modules', 'electron', 'package.json');
      const electronVersion = JSON.parse(fs.readFileSync(electronPkg, 'utf8')).version;
      const expected = `${effective}-x64-electron-${electronVersion}`;
      const marker = fs.readFileSync(markerPath, 'utf8').trim();
      if (marker !== expected) {
        needsRebuild = true;
        reason = 'Electron version or platform changed';
      }
    } catch {
      needsRebuild = true;
      reason = 'no Electron rebuild marker';
    }
  }

  if (!needsRebuild) {
    console.log('OK');
    return true;
  }

  // WSL can't rebuild Windows native modules — need PowerShell for that
  if (effective !== process.platform) {
    console.log(`REBUILD NEEDED (${reason})`);
    console.error(`[preflight] ERROR: Native module needs ${effective} build but running on ${process.platform}.`);
    console.error(`[preflight] Run "npm run dev" from PowerShell once to rebuild, then WSL will work.`);
    process.exit(1);
  }

  console.log(`REBUILD NEEDED (${reason})`);
  console.log('[preflight] Rebuilding better-sqlite3 for Electron...');

  try {
    execSync('npx --yes @electron/rebuild -f -w better-sqlite3', {
      cwd: root,
      stdio: 'inherit',
      timeout: 120000
    });

    // Write marker so we skip rebuilding next time
    try {
      const electronPkg = path.join(root, 'node_modules', 'electron', 'package.json');
      const electronVersion = JSON.parse(fs.readFileSync(electronPkg, 'utf8')).version;
      fs.writeFileSync(markerPath, `${effective}-x64-electron-${electronVersion}`);
    } catch {}

    console.log('[preflight] better-sqlite3 rebuilt successfully');
    return true;
  } catch (err) {
    console.error('[preflight] ERROR: Failed to rebuild better-sqlite3:', err.message);
    process.exit(1);
  }
}

/**
 * Main preflight check sequence
 */
function main() {
  const shell = detectShell();
  const { esbuild, nodePty, platformArch } = getPlatformBinaries();
  const { esbuildVersion, nodePtyVersion } = getPackageVersions();

  console.log(`[preflight] Platform: ${platformArch} (${shell})`);
  console.log(`[preflight] Node: ${process.version}`);

  // Step 1: Check node_modules
  checkNodeModules();

  // Step 2: Ensure Electron binary matches current platform
  checkElectronBinary();

  // Step 3: Check esbuild platform binary
  checkEsbuild(esbuild, esbuildVersion);

  // Step 4: Check node-pty platform binary
  checkNodePty(nodePty, nodePtyVersion);

  // Step 5: Check better-sqlite3
  checkBetterSqlite3();

  console.log('[preflight] All prerequisites satisfied. Launching app...');
  console.log('');
}

// Run preflight checks
main();
