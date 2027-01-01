#!/usr/bin/env node
// node tests/approvals-guard.mjs [--clean]
// Compares every QA rejection under /workspace/qa/tv-ia/pending/**/approvals.json
// with the published app. Only videos.json blockedIds may list rejections,
// except videos privately awaiting Pascal's decision, which appear nowhere.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkQARejections, finishQACheck, lockReview } from '../tools/review.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  let r;
  if (process.argv.includes('--clean')) {
    lockReview(root);
    r = finishQACheck(root);
  } else r = checkQARejections(root);
  if (r.problems.length) {
    console.error('FAIL ' + r.problems.length + ' présence(s) de vidéos refusées par le QA dans les fichiers publics');
    for (const p of r.problems) console.error('  ' + p.file + ': ' + p.id);
    process.exitCode = 1;
  } else {
    console.log('PASS garde QA : ' + r.rejected.size + ' refus dans ' + r.files.length + ' fichiers approvals.json, absents des fichiers publics (' + r.awaiting.size + ' en attente privée de Pascal)');
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
