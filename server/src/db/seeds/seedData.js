import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** Reads the synthetic datasets (src/data/*.json) that seed the database. */
const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');

export const DATASETS = ['categories', 'products', 'customers', 'orders', 'orderItems', 'payments'];

export async function loadSeedData() {
  const entries = await Promise.all(
    DATASETS.map(async (name) => [name, JSON.parse(await readFile(path.join(DATA_DIR, `${name}.json`), 'utf8'))]),
  );
  return Object.fromEntries(entries);
}
