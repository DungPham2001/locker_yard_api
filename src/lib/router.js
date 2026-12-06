const express = require('express');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Express 4 router whose async handlers forward rejections to the error middleware. */
function Router() {
  const r = express.Router();
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'use']) {
    const orig = r[m].bind(r);
    r[m] = (...args) => orig(...args.map((a) => (typeof a === 'function' && a.length < 4 ? wrap(a) : a)));
  }
  return r;
}
module.exports = { Router, wrap };
