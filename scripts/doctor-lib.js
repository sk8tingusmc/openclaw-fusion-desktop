const fs = require('node:fs');
const path = require('node:path');

const REQUIRED_FILES = [
  { label: 'Windows icon', relPath: 'assets/Claw Fusion.ico' },
  { label: 'macOS icon', relPath: 'assets/Claw Fusion.icns' },
  { label: 'Platform tests', relPath: 'tests/unit/platform.test.ts' },
  { label: 'Node tsconfig', relPath: 'tsconfig.node.json' },
];

const MIN_TOOLCHAIN_VERSIONS = [
  { section: 'devDependencies', pkg: 'electron', min: '35.7.5' },
  { section: 'devDependencies', pkg: 'electron-builder', min: '26.8.1' },
  { section: 'devDependencies', pkg: 'vite', min: '7.3.1' },
  { section: 'devDependencies', pkg: 'vitest', min: '4.0.18' },
];

function parseVersion(versionLike) {
  if (typeof versionLike !== 'string') return null;
  const match = versionLike.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] > right[index]) return 1;
    if (left[index] < right[index]) return -1;
  }
  return 0;
}

function isVersionAtLeast(versionLike, minimumVersion) {
  const parsedVersion = parseVersion(versionLike);
  const parsedMinimum = parseVersion(minimumVersion);
  if (!parsedVersion || !parsedMinimum) return false;
  return compareVersions(parsedVersion, parsedMinimum) >= 0;
}

function readJson(fsImpl, filePath) {
  try {
    return JSON.parse(fsImpl.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function runFileChecks(rootDir, fsImpl, pathImpl) {
  return REQUIRED_FILES.map(({ label, relPath }) => {
    const absolutePath = pathImpl.join(rootDir, relPath);
    return {
      label,
      relPath,
      ok: fsImpl.existsSync(absolutePath),
    };
  });
}

function runToolchainChecks(rootDir, fsImpl, pathImpl) {
  const packageJsonPath = pathImpl.join(rootDir, 'package.json');
  const packageJson = readJson(fsImpl, packageJsonPath);

  if (!packageJson) {
    return [{
      label: 'Toolchain baseline versions',
      relPath: 'package.json',
      ok: false,
      details: 'package.json missing or invalid JSON',
    }];
  }

  return MIN_TOOLCHAIN_VERSIONS.map(({ section, pkg, min }) => {
    const configuredVersion = packageJson?.[section]?.[pkg];
    return {
      label: `Toolchain floor: ${pkg} >= ${min}`,
      relPath: 'package.json',
      ok: isVersionAtLeast(configuredVersion, min),
      details: `configured=${configuredVersion || 'missing'}`,
    };
  });
}

function runAuditChecks(rootDir, fsImpl, pathImpl) {
  const auditPath = pathImpl.join(rootDir, 'audit-report.json');
  const securityDocPath = pathImpl.join(rootDir, 'SECURITY_AUDIT.md');

  if (!fsImpl.existsSync(auditPath)) {
    return [{
      label: 'Audit snapshot exists',
      relPath: 'audit-report.json',
      ok: false,
      details: 'run npm audit --json > audit-report.json',
    }];
  }

  const auditReport = readJson(fsImpl, auditPath);
  const vulnerabilitySummary = auditReport?.metadata?.vulnerabilities;

  if (!vulnerabilitySummary) {
    return [{
      label: 'Audit snapshot is parseable',
      relPath: 'audit-report.json',
      ok: false,
      details: 'metadata.vulnerabilities missing',
    }];
  }

  const critical = Number(vulnerabilitySummary.critical ?? -1);
  const high = Number(vulnerabilitySummary.high ?? -1);
  const hasSecurityDoc = fsImpl.existsSync(securityDocPath);

  return [
    {
      label: 'Audit critical vulnerabilities = 0',
      relPath: 'audit-report.json',
      ok: critical === 0,
      details: `critical=${critical}`,
    },
    {
      label: 'High vulnerabilities mitigated or documented',
      relPath: 'SECURITY_AUDIT.md',
      ok: high === 0 || hasSecurityDoc,
      details: `high=${high}; documentation=${hasSecurityDoc ? 'present' : 'missing'}`,
    },
  ];
}

function runDoctorChecks(options = {}) {
  const rootDir = options.rootDir || process.cwd();
  const fsImpl = options.fs || fs;
  const pathImpl = options.path || path;
  const checks = [
    ...runFileChecks(rootDir, fsImpl, pathImpl),
    ...runToolchainChecks(rootDir, fsImpl, pathImpl),
    ...runAuditChecks(rootDir, fsImpl, pathImpl),
  ];

  return {
    rootDir,
    checks,
    passed: checks.every(check => check.ok),
  };
}

function formatDoctorReport(report) {
  const lines = [
    'Claw Fusion doctor report',
    `Root: ${report.rootDir}`,
    '',
  ];

  for (const check of report.checks) {
    const detailsSuffix = check.details ? ` :: ${check.details}` : '';
    lines.push(`${check.ok ? 'PASS' : 'FAIL'}  ${check.label} (${check.relPath})${detailsSuffix}`);
  }

  lines.push('');
  lines.push(report.passed ? 'All checks passed.' : 'One or more checks failed.');

  return lines.join('\n');
}

module.exports = {
  runDoctorChecks,
  formatDoctorReport,
};
