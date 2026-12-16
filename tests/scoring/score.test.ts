import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreToGrade,
  scorePage,
  aggregateReport,
  evaluatePolicy,
} from '../../src/scoring/score.js';
import type { Finding } from '../../src/types.js';

test('scoreToGrade maps exact threshold boundaries', () => {
  assert.equal(scoreToGrade(100), 'A');
  assert.equal(scoreToGrade(90), 'A');
  assert.equal(scoreToGrade(89), 'B');
  assert.equal(scoreToGrade(80), 'B');
  assert.equal(scoreToGrade(79), 'C');
  assert.equal(scoreToGrade(70), 'C');
  assert.equal(scoreToGrade(69), 'D');
  assert.equal(scoreToGrade(55), 'D');
  assert.equal(scoreToGrade(54), 'F');
  assert.equal(scoreToGrade(0), 'F');
});

test('scorePage computes category penalties and normalized weighted score for activeCategories', () => {
  const findings: Finding[] = [
    { ruleId: 'p/e', category: 'pixels', severity: 'error', title: 'e', message: 'm', fix: 'f' }, // -25 => 75
    { ruleId: 'p/w', category: 'pixels', severity: 'warn', title: 'w', message: 'm', fix: 'f' }, // -8 => 67
    { ruleId: 's/i', category: 'social', severity: 'info', title: 'i', message: 'm', fix: 'f' }, // -2 => 98
    { ruleId: 's/p', category: 'social', severity: 'pass', title: 'p', message: 'm', fix: 'f' }, // -0 => 98
  ];

  // pixels weight 25, social weight 15 => total 40; (67*25 + 98*15) / 40 = 78.625 => 79 (C)
  const page = scorePage({
    file: 'index.html',
    detectedPixels: [],
    findings,
    activeCategories: ['pixels', 'social'],
  });

  assert.equal(page.categories.length, 2);
  assert.equal(page.categories[0].score, 67);
  assert.equal(page.categories[1].score, 98);
  assert.equal(page.score, 79);
  assert.equal(page.grade, 'C');
});

test('aggregateReport and evaluatePolicy enforce failOn and minScore', () => {
  const p1 = scorePage({
    file: 'a.html',
    detectedPixels: [],
    findings: [{ ruleId: 'x', category: 'pixels', severity: 'warn', title: 'w', message: 'm', fix: 'f' }],
    activeCategories: ['pixels'],
  });
  const p2 = scorePage({
    file: 'b.html',
    detectedPixels: [],
    findings: [],
    activeCategories: ['pixels'],
  });

  const report = aggregateReport({
    target: '.',
    sourceType: 'local',
    durationMs: 12,
    pages: [p1, p2],
  });

  assert.equal(report.score, 96); // Math.round((92 + 100) / 2)
  assert.equal(report.grade, 'A');
  assert.equal(report.summary.warn, 1);
  assert.equal(report.summary.error, 0);

  assert.equal(evaluatePolicy(report, 'error'), true);
  assert.equal(evaluatePolicy(report, 'warn'), false);
  assert.equal(evaluatePolicy(report, 'none'), true);
  assert.equal(evaluatePolicy(report, 'none', 98), false);
  assert.equal(evaluatePolicy(report, 'error', 90), true);
});
