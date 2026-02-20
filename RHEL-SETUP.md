# Running AI CLI Switcher on RHEL 8

RHEL 8 requires additional packages to build native Node.js modules (better-sqlite3, node-pty). This guide covers the one-time setup.

## Prerequisites

- RHEL 8 (or CentOS Stream 8) x86_64
- Node.js 20+ installed
- Desktop environment (GNOME) for Electron

## 1. Add CentOS Stream 8 Repos (if system is unregistered)

RHEL systems without an active Red Hat subscription need alternative package repos:

```bash
sudo dnf config-manager --add-repo=https://vault.centos.org/8-stream/BaseOS/x86_64/os/
sudo dnf config-manager --add-repo=https://vault.centos.org/8-stream/AppStream/x86_64/os/
```

## 2. Install Build Dependencies

The default GCC 8.5 on RHEL 8 is too old (no C++20 support). Install GCC 12 via gcc-toolset and Python 3.9 (needed by node-gyp):

```bash
sudo dnf install gcc gcc-c++ make gcc-toolset-12-gcc gcc-toolset-12-gcc-c++ python39 -y --nogpgcheck
```

## 3. Install Node Modules

Enable GCC 12 and set Python 3.9 before running npm install:

```bash
source /opt/rh/gcc-toolset-12/enable
export npm_config_python=/usr/bin/python3.9
npm install
```

## 4. Rebuild better-sqlite3 for Electron

```bash
source /opt/rh/gcc-toolset-12/enable
export npm_config_python=/usr/bin/python3.9
npx --yes @electron/rebuild -f -w better-sqlite3
```

## 5. Run the App

```bash
source /opt/rh/gcc-toolset-12/enable
export npm_config_python=/usr/bin/python3.9
npm run dev
```

## Optional: Persist GCC 12 in Your Shell

To avoid running `source /opt/rh/gcc-toolset-12/enable` every time, add it to your `~/.bashrc`:

```bash
echo 'source /opt/rh/gcc-toolset-12/enable' >> ~/.bashrc
echo 'export npm_config_python=/usr/bin/python3.9' >> ~/.bashrc
```

## Notes

- GPU errors in the console (`Exiting GPU process due to errors during initialization`) are harmless — Electron falls back to software rendering.
- The preflight script handles the Electron rebuild automatically on subsequent runs, as long as GCC 12 and Python 3.9 are active in your shell.
