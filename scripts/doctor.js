#!/usr/bin/env node

const { formatDoctorReport, runDoctorChecks } = require('./doctor-lib');

const report = runDoctorChecks({ rootDir: process.cwd() });
console.log(formatDoctorReport(report));
process.exitCode = report.passed ? 0 : 1;
