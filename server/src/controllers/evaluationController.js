import AppError from '../utils/AppError.js';
import * as service from '../services/evaluationService.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const runId = (req) => {
  if (!UUID.test(req.params.id ?? '')) throw AppError.notFound('Evaluation run not found');
  return req.params.id;
};
const list = (v) => (typeof v === 'string' && v ? v.split(',').map((s) => s.trim()).filter(Boolean) : Array.isArray(v) ? v : undefined);

export function suites(_req, res) {
  res.json(service.describeSuites());
}

export function cases(req, res) {
  res.json({ data: service.listCaseDefinitions(list(req.query.suites)) });
}

export async function runs(_req, res) {
  res.json({ data: await service.listRuns() });
}

export async function run(req, res) {
  res.json(await service.getRun(runId(req)));
}

/** POST /api/evaluation/runs { suites?, provider?, only? }: starts a run in the background (202). */
export async function start(req, res) {
  const b = req.body ?? {};
  res.status(202).json(await service.startRun({ suites: list(b.suites), provider: b.provider || undefined, only: list(b.only) }));
}

export async function remove(req, res) {
  await service.deleteRun(runId(req));
  res.status(204).end();
}
