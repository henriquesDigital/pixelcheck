import test from 'node:test';
import assert from 'node:assert/strict';
import { VERSION } from '../src/version.js';
import type { AuditReport, CategoryId, Severity } from '../src/types.js';

test('VERSION is 1.0.0 and core types compile', () => {
  assert.equal(VERSION, '1.0.0');
  const cat: CategoryId = 'pixels';
  const sev: Severity = 'error';
  const report: Pick<AuditReport, 'tool' | 'version'> = { tool: 'pixelcheck', version: VERSION };
  assert.equal(cat, 'pixels');
  assert.equal(sev, 'error');
  assert.equal(report.tool, 'pixelcheck');
});
