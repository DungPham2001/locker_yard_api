const { z } = require('zod');
const { parse } = require('./validate');
const { listPage, present, need, escapeRe } = require('./data');
const { notFound, unprocessable } = require('./errors');
const { withTx } = require('./tx');
const { uuid, sid } = require('./util');
const { localToUtc, addDays } = require('./time');

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
/** ISO strings in `fields` become Dates (timestamps are stored as Date, dates as yyyy-MM-dd strings). */
const toDates = (o, fields = []) => {
  const out = { ...o };
  for (const f of fields) if (typeof out[f] === 'string') out[f] = new Date(out[f]);
  return out;
};

/**
 * GET list / POST / GET one / PATCH / DELETE for a collection. Every query goes through the tenant plugin, so a foreign
 * id is simply not found (404). Options: shape (zod), filters (equality from the query string), search (fields for ?q=),
 * dateCol (?from=&to=, yyyy-MM-dd; `ts` when the field is a Date), order (explicit sort, disables cursor paging),
 * beforeCreate / afterCreate / beforeDelete / list hooks, noPatch / noDelete.
 */
/** `refs`: { field: Model | async (value) => boolean }. A non-empty value that is not this account's record is 422 INVALID_REFERENCE. */
async function checkRefs(refs, body) {
  for (const [field, target] of Object.entries(refs || {})) {
    const v = body[field];
    if (v === undefined || v === null || v === '') continue;
    const ok = typeof target === 'function' && !target.modelName ? await target(v) : !!(await target.exists({ _id: v }));
    if (!ok) throw unprocessable('INVALID_REFERENCE', 'Tham chiếu không tồn tại.', { field });
  }
}

function crud(r, Model, path, o) {
  const schema = z.object(o.shape);
  const idOf = (req) => req.params.id;
  const mkId = o.sid ? sid : uuid;

  r.get(path, async (req, res) => {
    const qs = req.query;
    const filter = {};
    for (const f of o.filters || []) {
      if (qs[f] === undefined || qs[f] === '') continue;
      filter[f] = qs[f] === 'true' ? true : qs[f] === 'false' ? false : qs[f];
    }
    if (o.search && qs.q) filter.$or = o.search.map((c) => ({ [c]: new RegExp(escapeRe(String(qs.q)), 'i') }));
    if (o.dateCol && (qs.from || qs.to)) {
      const range = {};
      if (o.ts) {
        if (qs.from) range.$gte = localToUtc(String(qs.from));
        if (qs.to) range.$lt = localToUtc(addDays(String(qs.to), 1));
      } else {
        if (qs.from) range.$gte = String(qs.from);
        if (qs.to) range.$lte = String(qs.to);
      }
      filter[o.dateCol] = range;
    }
    const page = await listPage(Model, filter, { limit: qs.limit, cursor: qs.cursor, sort: o.order || null });
    res.json({ items: o.list ? await o.list(page.items) : page.items, nextCursor: page.nextCursor });
  });

  r.post(path, async (req, res) => {
    let body = parse(schema, req.body);
    const doc = await withTx(async () => {
      await checkRefs(o.refs, body);
      if (o.beforeCreate) body = (await o.beforeCreate(body)) ?? body;
      const [d] = await Model.create([{ _id: mkId(), ...(o.defaults || {}), ...toDates(clean(body), o.dates) }]);
      if (o.afterCreate) await o.afterCreate(d.toObject());
      return d.toObject();
    });
    res.status(201).json(present(doc));
  });

  r.get(`${path}/:id`, async (req, res) => res.json(present(await need(Model, idOf(req)))));

  if (!o.noPatch) {
    r.patch(`${path}/:id`, async (req, res) => {
      let patch = toDates(clean(parse(schema.partial(), req.body)), o.dates);
      await checkRefs(o.refs, patch);
      if (o.beforeUpdate) patch = (await o.beforeUpdate(patch, idOf(req))) ?? patch;
      const doc = await Model.findOneAndUpdate({ _id: idOf(req) }, Object.keys(patch).length ? { $set: patch } : {}, { new: true }).lean();
      if (!doc) throw notFound();
      res.json(present(doc));
    });
  }
  if (!o.noDelete) {
    r.delete(`${path}/:id`, async (req, res) => {
      await withTx(async () => {
        const row = await need(Model, idOf(req));
        if (o.beforeDelete) await o.beforeDelete(row);
        await Model.deleteOne({ _id: row._id });
      });
      res.status(204).end();
    });
  }
}

module.exports = { crud, clean, toDates };
