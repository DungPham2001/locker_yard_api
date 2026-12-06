const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const h = require('./helpers');
const tenant = require('../src/lib/tenant');
const { withTx } = require('../src/lib/tx');
const { Zone } = require('../src/models');

before(h.start);
after(h.stop);

test('withTx rolls back every write of the callback when it throws', async () => {
  const id = (await h.register('tx@example.com')).accessToken && (await mongoose.model('Account').findOne({ emailLower: 'tx@example.com' }).lean())._id;
  await assert.rejects(tenant.run(id, () => withTx(async () => {
    await Zone.create({ code: 'Z', name: 'Z' });
    assert.equal(await Zone.countDocuments({}), 1); // visible inside the transaction
    throw new Error('boom');
  })), /boom/);
  assert.equal(await tenant.run(id, () => Zone.countDocuments({})), 0);
});

test('the tenant plugin scopes every query to the current account', async () => {
  const a = (await mongoose.model('Account').findOne({ emailLower: 'tx@example.com' }).lean())._id;
  const b = (await h.register('tx2@example.com')) && (await mongoose.model('Account').findOne({ emailLower: 'tx2@example.com' }).lean())._id;
  await tenant.run(a, () => Zone.create({ code: 'A', name: 'A' }));
  assert.equal(await tenant.run(b, () => Zone.countDocuments({})), 0);
  assert.equal(await tenant.run(a, () => Zone.countDocuments({})), 1);
  assert.equal((await tenant.run(a, () => Zone.findOne({}).lean())).accountId, a);
});
