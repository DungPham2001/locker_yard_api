/**
 * Mongoose plugin: scopes a collection to the current account (see tenant.js) and joins the current transaction.
 * Services never mention `accountId`: reading/writing another account's data is impossible by construction
 * (the doc's "cô lập dữ liệu": a foreign id simply matches nothing → 404).
 */
const tenant = require('./tenant');
const { uuid } = require('./util');

const QUERY_OPS = [
  'find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'updateOne', 'updateMany', 'replaceOne',
  'deleteOne', 'deleteMany', 'countDocuments', 'distinct',
];

module.exports = function tenantPlugin(schema) {
  schema.add({ accountId: { type: String, default: null } });

  schema.pre(QUERY_OPS, function scope() {
    const acct = tenant.current();
    if (acct) this.where({ accountId: acct });
    const s = tenant.session();
    if (s && !this.getOptions().session) this.session(s);
  });
  schema.pre('aggregate', function scopeAggregate() {
    const acct = tenant.current();
    if (acct) this.pipeline().unshift({ $match: { accountId: acct } });
    const s = tenant.session();
    if (s && !this.options.session) this.session(s);
  });
  schema.pre('validate', function stamp() {
    const acct = tenant.current();
    if (acct && this.isNew && !this.accountId) this.accountId = acct;
  });
  schema.pre('save', function joinTx() {
    const s = tenant.session();
    if (s && !this.$session()) this.$session(s);
  });
};
module.exports.uuid = uuid;
