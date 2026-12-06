/**
 * Creates a test account for the Google Play reviewer:
 *   REVIEW_EMAIL=... REVIEW_PASSWORD=... npm run seed:review
 * The account must change its password at first login (mustChangePassword = true).
 */
const mongoose = require('mongoose');
const config = require('../src/config');
const { Account, Site } = require('../src/models');
const password = require('../src/lib/password');
const tenant = require('../src/lib/tenant');
const { uuid } = require('../src/lib/util');

async function main() {
  const email = (process.env.REVIEW_EMAIL || '').trim().toLowerCase();
  const plain = process.env.REVIEW_PASSWORD;
  if (!email || !plain) throw new Error('REVIEW_EMAIL and REVIEW_PASSWORD are required');
  await mongoose.connect(config.mongoUri);
  if (await Account.exists({ emailLower: email })) {
    console.log('Account already exists');
  } else {
    const _id = uuid();
    await Account.create({ _id, email, emailLower: email, name: 'Tài khoản thử', displayName: 'Tài khoản thử', phone: '', language: 'vi', passwordHash: await password.hash(plain), mustChangePassword: true });
    await tenant.run(_id, () => Site.create({ _id: uuid(), name: 'Kho thử nghiệm', address: '', phone: '', openFrom: '07:00', openTo: '21:00', timezone: config.timezone, totalAreaCm2: 0 }));
    console.log(`Created review account ${email}`);
  }
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
