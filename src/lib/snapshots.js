const { Policy, BankInfo } = require('../models');
const { bankByCode } = require('./banks');

/** Copy of policies and bank info at the moment a contract/bill is created. */
async function takeSnapshots() {
  const pol = await Policy.find({}).sort({ createdAt: 1 }).lean();
  const info = await BankInfo.findOne({}).lean();
  let bank = null;
  if (info) {
    const b = bankByCode(info.bankCode);
    if (b) bank = { bankCode: b.code, bankName: b.name, bin: b.bin, accountNo: info.accountNo, holderName: info.holderName };
  }
  return { policies: pol.map((p) => ({ kind: p.kind, title: p.title, body: p.body })), bank };
}

module.exports = { takeSnapshots };
