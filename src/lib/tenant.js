/**
 * Multi-account context. Every account owns its own catalog, orders, money... The id of a account is the id of its
 * first admin account (`account.accountId`). The request's account travels in an AsyncLocalStorage; the Mongoose plugin in
 * `tenantPlugin.js` adds it to every query and every new document of the account-owned collections, so a service can
 * never read or write another account's data (`accountId` never comes from the client). The store also carries a small
 * per-request memo (settings are read many times per request).
 */
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();

/** Runs `fn` as account `accountId` (null = no filter at all, for cross-account jobs). */
// `async` + `await`: a Mongoose query is lazy and only runs when awaited, so it must be awaited inside the context.
const run = (accountId, fn) => als.run({ accountId: accountId || null, memo: new Map(), session: null }, async () => await fn());
const unscoped = (fn) => run(null, fn);
const current = () => als.getStore()?.accountId || null;

/** Per-request cache: `memo('settings', () => load())`. Cleared with `forget(key)` after a write. */
async function memo(key, fn) {
  const store = als.getStore();
  if (!store) return fn();
  if (!store.memo.has(key)) store.memo.set(key, Promise.resolve().then(fn));
  return store.memo.get(key);
}
const forget = (key) => als.getStore()?.memo.delete(key);

/** MongoDB session of the running transaction (see tx.js); queries and saves of every model join it automatically. */
const session = () => als.getStore()?.session || null;
const setSession = (s) => { const st = als.getStore(); if (st) st.session = s; };

module.exports = { run, unscoped, current, memo, forget, session, setSession };
