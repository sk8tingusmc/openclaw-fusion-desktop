// Ensures native platform binaries are installed for ALL platforms
// so the app works whether run from WSL, PowerShell, CMD, Linux, or Mac.
// npm only installs optional deps for the current platform — this script
// downloads and extracts binaries for the missing platforms.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const nm = path.join(root, 'node_modules');

function installMissingBinary(scope, pkg, version) {
  const fullPkg = scope ? `${scope}/${pkg}` : pkg;
  const pkgDir = path.join(nm, scope || '', pkg);
  if (fs.existsSync(pkgDir)) return;

  try {
    const safePkg = fullPkg.replace(/[^a-zA-Z0-9@/_.-]/g, '');
    const safeVersion = version.replace(/[^a-zA-Z0-9._-]/g, '');
    execSync(`npm pack ${safePkg}@${safeVersion} --pack-destination="${root}"`, { stdio: 'pipe' });

    // npm pack creates: scope-pkg-version.tgz (@ and / replaced with -)
    const tarballName = fullPkg.replace('@', '').replace(/\//g, '-') + '-' + version + '.tgz';
    const tarball = path.join(root, tarballName);
    if (fs.existsSync(tarball)) {
      fs.mkdirSync(pkgDir, { recursive: true });
      execSync(`tar -xzf "${tarball}" -C "${pkgDir}" --strip-components=1`, { stdio: 'pipe' });
      fs.unlinkSync(tarball);
    }
  } catch {
    // Not critical — only needed if running from that platform
  }
}

// --- esbuild platform binaries ---
const esbuildPkg = path.join(nm, 'esbuild', 'package.json');
if (fs.existsSync(esbuildPkg)) {
  const esbuildVersion = JSON.parse(fs.readFileSync(esbuildPkg, 'utf8')).version;
  const esbuildPlatforms = [
    'win32-x64', 'linux-x64', 'darwin-x64', 'darwin-arm64',
  ];
  for (const p of esbuildPlatforms) {
    installMissingBinary('@esbuild', p, esbuildVersion);
  }
}

// --- @lydell/node-pty platform binaries ---
const ptyPkg = path.join(nm, '@lydell', 'node-pty', 'package.json');
if (fs.existsSync(ptyPkg)) {
  const ptyVersion = JSON.parse(fs.readFileSync(ptyPkg, 'utf8')).version;
  const ptyPlatforms = [
    'node-pty-win32-x64', 'node-pty-linux-x64', 'node-pty-darwin-x64', 'node-pty-darwin-arm64',
  ];
  for (const p of ptyPlatforms) {
    installMissingBinary('@lydell', p, ptyVersion);
  }
}

// --- better-sqlite3: needs electron-rebuild on Windows ---
// This is handled separately because better-sqlite3 compiles from source.
// If on WSL and Windows binaries are needed, user must run:
//   powershell.exe -Command "npx electron-rebuild --force"
// from the project directory. We can't cross-compile C++ addons automatically.
