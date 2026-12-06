const { Router } = require('../lib/router');
const { Staff, StaffSchedule, CommissionRule, CommissionEntry, Zone } = require('../models');
const { crud } = require('../lib/crud');
const { dateStr, z } = require('../lib/validate');
const { listPage } = require('../lib/data');

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const r = Router();

crud(r, Staff, '/staff', {
  filters: ['position'], search: ['name', 'phone'],
  shape: { name: z.string().trim().min(1).max(100), phone: z.string().max(30).default(''), position: z.enum(['MANAGER', 'RECEPTION', 'SECURITY', 'CLEANER', 'PORTER']) },
});
crud(r, StaffSchedule, '/staff-schedules', {
  filters: ['staffId', 'date'], dateCol: 'date', refs: { staffId: Staff, zoneId: Zone },
  shape: { staffId: z.string().min(1), date: dateStr, fromTime: time, toTime: time, zoneId: z.string().nullish() },
});
crud(r, CommissionRule, '/commission-rules', {
  shape: { name: z.string().trim().min(1).max(100), ratePct: z.number().min(0).max(100), clawbackDays: z.number().int().min(0).max(365).default(30), active: z.boolean().default(true) },
});

r.get('/commission-entries', async (req, res) => {
  const f = {};
  if (req.query.staffId) f.staffId = String(req.query.staffId);
  if (req.query.contractId) f.contractId = String(req.query.contractId);
  res.json(await listPage(CommissionEntry, f, { limit: req.query.limit, cursor: req.query.cursor }));
});

module.exports = r;
