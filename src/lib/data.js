/** Shared data helpers: response shape, cursor pagination, id lookups. */
const { notFound } = require('./errors');

const HIDDEN = new Set(['_id', 'accountId', 'lockVersion', 'search', 'live', 'open', 'active']);

/** Document → API shape: `_id` becomes `id`, internal fields are dropped. */
function present(d, idKey = '_id') {
  if (!d) return d;
  const o = { id: d[idKey] };
  for (const k of Object.keys(d)) if (!HIDDEN.has(k)) o[k] = d[k];
  return o;
}
const presentAll = (rows, idKey) => rows.map((r) => present(r, idKey));

const enc = (s) => Buffer.from(s).toString('base64url');
const dec = (s) => Buffer.from(s, 'base64url').toString();

/**
 * Cursor pagination, newest first (`createdAt` desc, `_id` as tie-break): `?limit=50&cursor=...` →
 * { items, nextCursor }. With `sort` (an explicit order) the list is not paged by cursor.
 */
async function listPage(Model, filter, { limit = 50, cursor = null, sort = null, idKey } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 500);
  if (sort) return { items: presentAll(await Model.find(filter).sort(sort).limit(lim).lean(), idKey), nextCursor: null };
  const f = { ...filter };
  if (cursor) {
    const [ms, id] = dec(String(cursor)).split('|');
    const at = new Date(Number(ms));
    f.$and = [...(f.$and || []), { $or: [{ createdAt: { $lt: at } }, { createdAt: at, _id: { $lt: id } }] }];
  }
  const rows = await Model.find(f).sort({ createdAt: -1, _id: -1 }).limit(lim + 1).lean();
  const more = rows.length > lim;
  const items = more ? rows.slice(0, lim) : rows;
  const last = items[items.length - 1];
  return { items: presentAll(items, idKey), nextCursor: more ? enc(`${last.createdAt.getTime()}|${last._id}`) : null };
}

async function need(Model, id, what) {
  const d = await Model.findById(id).lean();
  if (!d) throw notFound(what);
  return d;
}
const byId = async (Model, ids, field = '_id') => {
  const uniq = [...new Set(ids.filter(Boolean))];
  const rows = uniq.length ? await Model.find({ [field]: { $in: uniq } }).lean() : [];
  return new Map(rows.map((r) => [r[field], r]));
};
const sum = (rows, f) => rows.reduce((s, r) => s + (f(r) || 0), 0);
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { present, presentAll, listPage, need, byId, sum, escapeRe, enc, dec };
