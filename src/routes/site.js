const { Router } = require('../lib/router');
const { Site, SiteRule, BankInfo, Policy, ClosedDate, SetupStep } = require('../models');
const { parse, z, dateStr, money } = require('../lib/validate');
const { audit } = require('../lib/shared');
const { badRequest, notFound } = require('../lib/errors');
const { withTx } = require('../lib/tx');
const { BANKS, bankByCode } = require('../lib/banks');
const { crud } = require('../lib/crud');
const { present } = require('../lib/data');
const tenant = require('../lib/tenant');
const { RULE_DEFAULTS } = require('../lib/rules');
const { loadRules } = require('../lib/rules');

const ruleSchemas = {
  graceDays: z.number().int().min(0).max(90),
  holdMaxDays: z.number().int().min(1).max(60),
  lateFeeRule: z.object({ type: z.enum(['NONE', 'PER_DAY', 'FLAT']), amount: money }),
  expiryNoticeDays: z.number().int().min(1).max(60),
  longVacantDays: z.number().int().min(1).max(365),
  noAccessDays: z.number().int().min(1).max(730),
};
const STEPS = ['site', 'bank', 'sizes', 'units', 'policies', 'rules'];
const POLICY_KINDS = ['EARLY_RETURN', 'DEPOSIT_REFUND', 'EXPIRY_GRACE', 'PROHIBITED_GOODS', 'LIABILITY'];

const isTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ dạng HH:MM');

const r = Router();

// ----- Site -----
r.get('/site', async (_req, res) => res.json(present(await Site.findOne({}).lean())));

r.put('/site', async (req, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(1).max(120), address: z.string().max(300).default(''), phone: z.string().max(30).default(''),
    openFrom: timeStr, openTo: timeStr, timezone: z.string().refine(isTz, 'Múi giờ không hợp lệ'),
    totalAreaCm2: z.number().int().nonnegative(),
  }), req.body);
  const out = await withTx(async () => {
    const old = await Site.findOne({}).lean();
    const n = await Site.findOneAndUpdate({}, { $set: b }, { new: true }).lean();
    tenant.forget('site');
    await audit('UPDATE', 'site', n._id, old, n);
    return n;
  });
  res.json(present(out));
});

// ----- Operating rules -----
r.get('/site/rules', async (_req, res) => res.json(await loadRules()));

r.put('/site/rules/:key', async (req, res) => {
  const schema = ruleSchemas[req.params.key];
  if (!schema) throw notFound('Quy tắc không tồn tại.');
  const { value } = parse(z.object({ value: schema }), req.body);
  await withTx(async () => {
    const old = await SiteRule.findOne({ key: req.params.key }).lean();
    await SiteRule.updateOne({ key: req.params.key }, { $set: { value } }, { upsert: true });
    tenant.forget('rules');
    await audit('UPDATE', 'site_rule', req.params.key, old?.value ?? RULE_DEFAULTS[req.params.key], value);
  });
  res.json({ key: req.params.key, value });
});

// ----- Banks -----
r.get('/banks', async (_req, res) => res.json([...BANKS].sort((a, b) => a.name.localeCompare(b.name))));

r.get('/bank-info', async (_req, res) => {
  const b = await BankInfo.findOne({}).lean();
  res.json(b ? { bankCode: b.bankCode, accountNo: b.accountNo, holderName: b.holderName } : null);
});
r.put('/bank-info', async (req, res) => {
  const b = parse(z.object({
    bankCode: z.string().min(1), accountNo: z.string().regex(/^\d{4,20}$/, 'Số tài khoản 4–20 chữ số'), holderName: z.string().trim().min(1).max(100),
  }), req.body);
  if (!bankByCode(b.bankCode)) throw badRequest('Ngân hàng không có trong danh mục.', [{ field: 'bankCode', message: 'không hợp lệ' }]);
  await withTx(async () => {
    const old = await BankInfo.findOne({}).lean();
    await BankInfo.updateOne({}, { $set: b }, { upsert: true });
    await audit('UPDATE', 'bank_info', null, old && { bankCode: old.bankCode, accountNo: old.accountNo, holderName: old.holderName }, b);
  });
  res.json(b);
});

// ----- Policies -----
const policyBody = z.object({ kind: z.enum(POLICY_KINDS), title: z.string().max(200).default(''), body: z.string().min(1).max(10000) });
crud(r, Policy, '/policies', { shape: policyBody.shape, filters: ['kind'] });

// ----- Closed dates -----
crud(r, ClosedDate, '/closed-dates', { shape: { date: dateStr, note: z.string().max(200).default('') }, dateCol: 'date', order: { date: 1 } });

// ----- Setup checklist -----
r.get('/setup-checklist', async (_req, res) => {
  const rows = await SetupStep.find({}).lean();
  const m = new Map(rows.map((x) => [x.step, x.done]));
  res.json(STEPS.map((step) => ({ step, done: m.get(step) ?? false })));
});
r.patch('/setup-checklist/:step', async (req, res) => {
  if (!STEPS.includes(req.params.step)) throw notFound();
  const { done } = parse(z.object({ done: z.boolean() }), req.body);
  await SetupStep.updateOne({ step: req.params.step }, { $set: { done } }, { upsert: true });
  res.json({ step: req.params.step, done });
});

module.exports = r;
