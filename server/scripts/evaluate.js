import { closePool } from '../src/db/pool.js';
import { closeReadOnlyPool } from '../src/db/readOnlyQuery.js';
import { SUITES, listCases, modelFor } from '../src/evaluation/runner.js';
import * as repo from '../src/repositories/evaluationRepository.js';
import { executeRun } from '../src/services/evaluationService.js';

/**
 * Runs the AI evaluation from the command line and stores it (it appears on the Evaluation page).
 *
 *   npm run eval                                   all suites, default provider
 *   npm run eval -- --suites=security,charts       no AI calls
 *   npm run eval -- --suites=questions --provider=gemini --only=ranking,agg-customers
 */
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? 'true']));
const suites = args.suites ? args.suites.split(',') : SUITES.map((s) => s.id);
const only = args.only ? args.only.split(',') : undefined;
const provider = args.provider || undefined;

const cases = listCases(suites, { only });
const { provider: p, model } = modelFor(provider);
const usesAi = suites.some((id) => SUITES.find((s) => s.id === id)?.usesAi);
await repo.failStaleRuns();
const run = await repo.createRun({ suites, provider: usesAi ? p : null, model: usesAi ? model : null, totalCases: cases.length });
console.log(`Evaluation run ${run.id}: ${cases.length} case(s), suites ${suites.join(', ')}${usesAi ? `, ${p} (${model})` : ''}\n`);

const icon = { pass: 'PASS', fail: 'FAIL', error: 'ERR ' };
const finished = await executeRun(run, {
  suites, provider, only,
  onProgress: (r, i, n) => {
    const failed = r.checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`).join(' | ');
    console.log(`[${String(i).padStart(2)}/${n}] ${icon[r.status]} ${r.suite}/${r.caseId} (${((r.latencyMs ?? 0) / 1000).toFixed(1)} s)${r.error ? ` - ${r.error}` : ''}${failed ? `\n        ${failed}` : ''}`);
  },
});

const s = finished.summary;
console.log(`\nScore ${s.score ?? '-'}% (${s.passed} passed, ${s.failed} failed, ${s.errored} errors) · reliability ${s.reliability}%`);
for (const d of Object.values(s.dimensions)) console.log(`  ${d.label.padEnd(28)} ${String(d.score).padStart(5)}%  (${d.passed}/${d.checks} checks)`);
console.log(`  Latency avg ${s.metrics.latencyAvgMs} ms, p95 ${s.metrics.latencyP95Ms} ms · tokens ${s.metrics.inputTokens} in / ${s.metrics.outputTokens} out · ${s.metrics.aiCalls} model calls · ${s.metrics.sqlRegenerations} SQL regenerations · ${s.metrics.executionErrors} execution errors`);
await closePool();
await closeReadOnlyPool();
