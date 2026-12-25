import fs from 'node:fs';
import { getQuery } from './db.js';
import { parseItems } from './parse.js';
import { AISLES, guessAisle } from './aisles.js';
import { HttpError } from './http.js';

export { HttpError };

const COLS = `id, name, home_group AS "homeGroup", home_order AS "homeOrder", aisle,
  yellow, red, red_added_at AS "redAddedAt", bought, urgent_only AS "urgentOnly"`;

let ready;
export function ensureReady() {
  ready ??= setup().catch((e) => {
    ready = undefined;
    throw e;
  });
  return ready;
}

async function setup() {
  const q = await getQuery();
  await q(`CREATE TABLE IF NOT EXISTS items (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    home_group TEXT NOT NULL,
    home_order DOUBLE PRECISION NOT NULL,
    aisle TEXT NOT NULL DEFAULT 'Other',
    yellow BOOLEAN NOT NULL DEFAULT false,
    red BOOLEAN NOT NULL DEFAULT false,
    red_added_at TIMESTAMPTZ,
    bought BOOLEAN NOT NULL DEFAULT false
  )`);
  // urgent_only = typed on the Urgent tab: lives only there, and is deleted once bought.
  await q(`ALTER TABLE items ADD COLUMN IF NOT EXISTS urgent_only BOOLEAN NOT NULL DEFAULT false`);
  await q(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`);
  // Seed exactly once, even if two phones hit a fresh database at the same moment.
  const claimed = await q(
    `INSERT INTO meta (key, value) VALUES ('seeded', now()::text)
     ON CONFLICT (key) DO NOTHING RETURNING key`,
  );
  if (claimed.length) await seed(q);
}

export function readItemsFile() {
  // ITEMS_FILE lets tests seed from a fixture instead of the real list.
  const file = process.env.ITEMS_FILE || new URL('../items.txt', import.meta.url);
  return fs.readFileSync(file, 'utf8');
}

async function seed(q, text = readItemsFile()) {
  const items = parseItems(text);
  if (!items.length) return;
  const params = [];
  const rows = items.map((it, i) => {
    params.push(it.name, it.homeGroup, it.homeOrder, it.aisle);
    const b = i * 4;
    return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4})`;
  });
  await q(
    `INSERT INTO items (name, home_group, home_order, aisle) VALUES ${rows.join(', ')}`,
    params,
  );
}

export async function listItems() {
  await ensureReady();
  const q = await getQuery();
  return q(`SELECT ${COLS} FROM items ORDER BY home_order, id`);
}

// Update one or many items. Allowed fields: yellow, red, bought, name, aisle.
export async function updateItems(ids, patch) {
  await ensureReady();
  const q = await getQuery();
  ids = [].concat(ids).map(Number).filter(Number.isInteger);
  if (!ids.length) throw new HttpError(400, 'No item id given');
  const sets = [];
  const params = [ids];
  const p = (v) => (params.push(v), `$${params.length}`);

  for (const key of ['yellow', 'red', 'bought']) {
    if (key in patch && typeof patch[key] !== 'boolean') {
      throw new HttpError(400, `${key} must be true or false`);
    }
  }
  if ('yellow' in patch) {
    sets.push(`yellow = ${p(patch.yellow)}`);
    if (!patch.yellow) sets.push('bought = false'); // off the list = not in trolley
  }
  if ('bought' in patch && patch.yellow !== false) sets.push(`bought = ${p(patch.bought)}`);
  if ('red' in patch) {
    const r = p(patch.red);
    sets.push(`red = ${r}`);
    // Keep the original time if it was already red; clear it when unticked.
    sets.push(`red_added_at = CASE WHEN ${r} AND NOT red THEN clock_timestamp()
      WHEN ${r} THEN red_added_at ELSE NULL END`);
  }
  if ('name' in patch) sets.push(`name = ${p(cleanName(patch.name))}`);
  if ('aisle' in patch) sets.push(`aisle = ${p(cleanAisle(patch.aisle))}`);
  if (!sets.length) throw new HttpError(400, 'Nothing to update');

  const rows = await q(`UPDATE items SET ${sets.join(', ')} WHERE id = ANY($1::int[]) RETURNING ${COLS}`, params);
  if (patch.red === false) await q(`DELETE FROM items WHERE id = ANY($1::int[]) AND urgent_only AND NOT red`, [ids]);
  return rows;
}

// New items go at the end of their group, without moving anything else.
// yellow / red put the new item straight onto the shopping or urgent list.
// urgentOnly: no category or section, never on Items or Shopping.
export async function addItem({ name, homeGroup, aisle, yellow = false, red = false, urgentOnly = false }) {
  await ensureReady();
  const q = await getQuery();
  name = cleanName(name);
  if (urgentOnly) {
    const [item] = await q(
      `INSERT INTO items (name, home_group, home_order, red, red_added_at, urgent_only)
       VALUES ($1, '', 0, true, clock_timestamp(), true) RETURNING ${COLS}`,
      [name],
    );
    return item;
  }
  homeGroup = cleanGroup(homeGroup);
  aisle = aisle ? cleanAisle(aisle) : guessAisle(name);
  if (typeof yellow !== 'boolean' || typeof red !== 'boolean') {
    throw new HttpError(400, 'yellow and red must be true or false');
  }

  const order = await endOfGroupOrder(q, homeGroup);
  const [item] = await q(
    `INSERT INTO items (name, home_group, home_order, aisle, yellow, red, red_added_at)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 THEN clock_timestamp() END) RETURNING ${COLS}`,
    [name, homeGroup, order, aisle, yellow, red],
  );
  return item;
}

export async function deleteItem(id) {
  await ensureReady();
  const q = await getQuery();
  const rows = await q(`DELETE FROM items WHERE id = $1 RETURNING id`, [Number(id)]);
  if (!rows.length) throw new HttpError(404, 'Item not found');
}

function cleanName(name) {
  const n = String(name ?? '').trim();
  if (!n) throw new HttpError(400, 'Name is required');
  if (n.length > 200) throw new HttpError(400, 'Name is too long');
  return n;
}

function cleanAisle(aisle) {
  if (!AISLES.includes(aisle)) throw new HttpError(400, `Unknown aisle: ${aisle}`);
  return aisle;
}

// ---------- Categories (Simcha's headings) ----------

function cleanGroup(name) {
  const n = String(name ?? '').trim();
  if (!n) throw new HttpError(400, 'Category name is required');
  if (n.length > 100) throw new HttpError(400, 'Category name is too long');
  return n;
}

// Categories in display order (by their first item).
async function groupOrder(q) {
  const rows = await q(`SELECT home_group AS g, MIN(home_order) AS first FROM items WHERE NOT urgent_only GROUP BY home_group ORDER BY first`);
  return rows.map((r) => r.g);
}

export async function renameGroup(from, to) {
  await ensureReady();
  const q = await getQuery();
  from = cleanGroup(from);
  to = cleanGroup(to);
  if (from === to) return listItems();
  const [{ n }] = await q(`SELECT COUNT(*)::int AS n FROM items WHERE home_group = $1`, [to]);
  if (n) throw new HttpError(409, `There is already a category called “${to}”`);
  const rows = await q(`UPDATE items SET home_group = $2 WHERE home_group = $1 RETURNING id`, [from, to]);
  if (!rows.length) throw new HttpError(404, 'Category not found');
  return listItems();
}

// Move a whole category one place up or down. Items keep their order inside it.
export async function moveGroup(name, direction) {
  await ensureReady();
  const q = await getQuery();
  const groups = await groupOrder(q);
  const i = groups.indexOf(name);
  if (i < 0) throw new HttpError(404, 'Category not found');
  const j = direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= groups.length) return listItems();
  [groups[i], groups[j]] = [groups[j], groups[i]];
  // Renumber every item: category order first, then the item's current order inside it.
  await q(
    `WITH g AS (SELECT name, ord FROM unnest($1::text[]) WITH ORDINALITY AS t(name, ord)),
     ranked AS (
       SELECT i.id, ROW_NUMBER() OVER (ORDER BY g.ord, i.home_order, i.id) AS rn
       FROM items i JOIN g ON g.name = i.home_group
     )
     UPDATE items SET home_order = ranked.rn * 1000 FROM ranked WHERE items.id = ranked.id`,
    [groups],
  );
  return listItems();
}

export async function deleteGroup(name) {
  await ensureReady();
  const q = await getQuery();
  const rows = await q(`DELETE FROM items WHERE home_group = $1 RETURNING id`, [cleanGroup(name)]);
  if (!rows.length) throw new HttpError(404, 'Category not found');
  return listItems();
}

// Move one item into another (or a new) category: it goes to the end of that category.
export async function moveItemToGroup(id, group) {
  await ensureReady();
  const q = await getQuery();
  group = cleanGroup(group);
  const order = await endOfGroupOrder(q, group, Number(id));
  const rows = await q(`UPDATE items SET home_group = $2, home_order = $3 WHERE id = $1 RETURNING ${COLS}`, [Number(id), group, order]);
  if (!rows.length) throw new HttpError(404, 'Item not found');
  return rows;
}

async function endOfGroupOrder(q, group, excludeId = 0) {
  const [{ last, overall }] = await q(
    `SELECT MAX(home_order) FILTER (WHERE home_group = $1 AND id <> $2) AS last,
            MAX(home_order) FILTER (WHERE id <> $2) AS overall FROM items`,
    [group, excludeId],
  );
  if (last == null) return (overall ?? 0) + 1000; // new category: at the very end
  const [{ next }] = await q(`SELECT MIN(home_order) AS next FROM items WHERE home_order > $1 AND id <> $2`, [last, excludeId]);
  return next == null ? last + 1000 : (last + next) / 2;
}
