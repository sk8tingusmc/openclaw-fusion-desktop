import { describe, expect, it } from 'vitest';

const { runDoctorChecks, formatDoctorReport } = require('../../scripts/doctor-lib.js');

function createPathMock() {
  return {
    join: (...parts: string[]) => parts.join('/'),
  };
}

function createFsMock(existing: Set<string>, fileMap: Record<string, string> = {}) {
  return {
    existsSync: (targetPath: string) => existing.has(targetPath),
    readFileSync: (targetPath: string) => {
      if (!(targetPath in fileMap)) {
        throw new Error(`Missing mock file: ${targetPath}`);
      }
      return fileMap[targetPath];
    },
  };
}

describe('runDoctorChecks', () => {
  it('passes when required files, toolchain floors, and audit policy are satisfied', () => {
    const existing = new Set([
      '/repo/assets/Claw Fusion.ico',
      '/repo/assets/Claw Fusion.icns',
      '/repo/tests/unit/platform.test.ts',
      '/repo/tsconfig.node.json',
      '/repo/package.json',
      '/repo/audit-report.json',
      '/repo/SECURITY_AUDIT.md',
    ]);

    const mockFs = createFsMock(existing, {
      '/repo/package.json': JSON.stringify({
        devDependencies: {
          electron: '^35.7.5',
          'electron-builder': '^26.8.1',
          vite: '^7.3.1',
          vitest: '^4.0.18',
        },
      }),
      '/repo/audit-report.json': JSON.stringify({
        metadata: {
          vulnerabilities: {
            critical: 0,
            high: 2,
          },
        },
      }),
    });

    const report = runDoctorChecks({ rootDir: '/repo', fs: mockFs, path: createPathMock() });
    expect(report.passed).toBe(true);
    expect(report.checks.length).toBeGreaterThanOrEqual(10);
    expect(report.checks.every((check: { ok: boolean }) => check.ok)).toBe(true);
  });

  it('fails when audit report is missing', () => {
    const existing = new Set([
      '/repo/assets/Claw Fusion.ico',
      '/repo/assets/Claw Fusion.icns',
      '/repo/tests/unit/platform.test.ts',
      '/repo/tsconfig.node.json',
      '/repo/package.json',
    ]);

    const mockFs = createFsMock(existing, {
      '/repo/package.json': JSON.stringify({
        devDependencies: {
          electron: '^35.7.5',
          'electron-builder': '^26.8.1',
          vite: '^7.3.1',
          vitest: '^4.0.18',
        },
      }),
    });

    const report = runDoctorChecks({ rootDir: '/repo', fs: mockFs, path: createPathMock() });
    expect(report.passed).toBe(false);
    const auditExistsCheck = report.checks.find((check: { label: string }) => check.label === 'Audit snapshot exists');
    expect(auditExistsCheck?.ok).toBe(false);
  });

  it('fails when toolchain floor is violated', () => {
    const existing = new Set([
      '/repo/assets/Claw Fusion.ico',
      '/repo/assets/Claw Fusion.icns',
      '/repo/tests/unit/platform.test.ts',
      '/repo/tsconfig.node.json',
      '/repo/package.json',
      '/repo/audit-report.json',
    ]);

    const mockFs = createFsMock(existing, {
      '/repo/package.json': JSON.stringify({
        devDependencies: {
          electron: '^28.0.0',
          'electron-builder': '^26.8.1',
          vite: '^7.3.1',
          vitest: '^4.0.18',
        },
      }),
      '/repo/audit-report.json': JSON.stringify({
        metadata: {
          vulnerabilities: {
            critical: 0,
            high: 0,
          },
        },
      }),
    });

    const report = runDoctorChecks({ rootDir: '/repo', fs: mockFs, path: createPathMock() });
    expect(report.passed).toBe(false);
    const electronFloor = report.checks.find((check: { label: string }) =>
      check.label.includes('Toolchain floor: electron >= 35.7.5'));
    expect(electronFloor?.ok).toBe(false);
  });
});

describe('formatDoctorReport', () => {
  it('renders PASS/FAIL lines and details', () => {
    const output = formatDoctorReport({
      rootDir: '/repo',
      passed: false,
      checks: [
        { label: 'Windows icon', relPath: 'assets/Claw Fusion.ico', ok: true },
        { label: 'Audit critical vulnerabilities = 0', relPath: 'audit-report.json', ok: false, details: 'critical=3' },
      ],
    });

    expect(output).toContain('PASS  Windows icon (assets/Claw Fusion.ico)');
    expect(output).toContain('FAIL  Audit critical vulnerabilities = 0 (audit-report.json) :: critical=3');
    expect(output).toContain('One or more checks failed.');
  });
});
