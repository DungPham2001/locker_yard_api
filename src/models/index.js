/**
 * All collections. Schemas are deliberately loose (`strict: false`): input is validated with zod in the routes,
 * and the shape of each document is the one used by the code. Account-owned collections get the tenant plugin
 * (`accountId` on every query and every new document); `SHARED` ones are looked up by id or are cross-account.
 * Run `npm run db:init` once to create the collections and indexes (autoIndex is off).
 */
const mongoose = require('mongoose');
const tenantPlugin = require('../lib/tenantPlugin');
const { uuid } = require('../lib/util');

const SHARED = new Set();
const names = [];

function define(name, coll, { tenant = true, indexes = [], ttl = null } = {}) {
  const schema = new mongoose.Schema({ _id: { type: String, default: uuid } }, { strict: false, versionKey: false, timestamps: true });
  if (tenant) schema.plugin(tenantPlugin);
  else SHARED.add(coll);
  for (const [spec, opts] of indexes) schema.index(spec, opts || {});
  if (tenant && !indexes.some(([spec]) => Object.keys(spec)[0] === 'accountId')) schema.index({ accountId: 1 });
  if (ttl) schema.index({ [ttl]: 1 }, { expireAfterSeconds: 0 });
  names.push(name);
  return mongoose.model(name, schema, coll);
}
const A = (spec, opts) => [{ accountId: 1, ...spec }, opts];
const UQ = (spec) => A(spec, { unique: true });

const m = {
  // ----- shared (not account-owned) -----
  Account: define('Account', 'accounts', { tenant: false, indexes: [[{ emailLower: 1 }, { unique: true }]] }),
  Session: define('Session', 'sessions', { tenant: false, indexes: [[{ accountId: 1 }]], ttl: 'expireAt' }),
  PasswordReset: define('PasswordReset', 'password_resets', { tenant: false, ttl: 'expireAt' }),
  RateHit: define('RateHit', 'rate_hits', { tenant: false, ttl: 'expireAt' }),
  Receipt: define('Receipt', 'receipts', { tenant: false, ttl: 'expireAt' }),
  Counter: define('Counter', 'counters', { tenant: false }),

  // ----- site and rules -----
  Site: define('Site', 'sites', { indexes: [UQ({})] }),
  SiteRule: define('SiteRule', 'site_rules', { indexes: [UQ({ key: 1 })] }),
  BankInfo: define('BankInfo', 'bank_info', { indexes: [UQ({})] }),
  Policy: define('Policy', 'policies', { indexes: [A({ createdAt: 1 })] }),
  ClosedDate: define('ClosedDate', 'closed_dates', { indexes: [UQ({ date: 1 })] }),
  SetupStep: define('SetupStep', 'setup_steps', { indexes: [UQ({ step: 1 })] }),
  AdminAction: define('AdminAction', 'admin_actions', { indexes: [A({ createdAt: -1 })] }),

  // ----- yard -----
  Zone: define('Zone', 'zones', { indexes: [UQ({ code: 1 })] }),
  UnitSize: define('UnitSize', 'unit_sizes'),
  Unit: define('Unit', 'units', { indexes: [UQ({ code: 1 }), A({ seq: 1 }), A({ zoneId: 1, position: 1 }), A({ status: 1 })] }),
  UnitStatusLog: define('UnitStatusLog', 'unit_status_log', { indexes: [A({ unitId: 1, createdAt: 1 })] }),

  // ----- people -----
  Tenant: define('Tenant', 'tenants', { indexes: [A({ search: 1 })] }),
  TenantGroup: define('TenantGroup', 'tenant_groups'),
  EmergencyContact: define('EmergencyContact', 'emergency_contacts', { indexes: [A({ tenantId: 1 })] }),
  AuthorizedPerson: define('AuthorizedPerson', 'authorized_persons', { indexes: [A({ tenantId: 1 })] }),
  Staff: define('Staff', 'staff'),
  StaffSchedule: define('StaffSchedule', 'staff_schedules', { indexes: [A({ staffId: 1, date: 1 })] }),
  CommissionRule: define('CommissionRule', 'commission_rules'),
  CommissionEntry: define('CommissionEntry', 'commission_entries', { indexes: [A({ contractId: 1 })] }),

  // ----- contracts and money -----
  Contract: define('Contract', 'contracts', { indexes: [
    UQ({ code: 1 }), A({ endDate: 1, seq: 1 }),
    // one live (ACTIVE or GRACE) contract per unit: `live` is true only while the contract is in those states
    A({ unitId: 1 }, { unique: true, partialFilterExpression: { live: true } }),
    A({ status: 1, endDate: 1 }), A({ tenantId: 1 }),
  ] }),
  ContractPeriod: define('ContractPeriod', 'contract_periods', { indexes: [A({ contractId: 1, fromDate: 1 })] }),
  ContractEvent: define('ContractEvent', 'contract_events', { indexes: [A({ contractId: 1, createdAt: 1 })] }),
  ContractMove: define('ContractMove', 'contract_moves', { indexes: [A({ contractId: 1 })] }),
  Bill: define('Bill', 'bills', { indexes: [A({ contractId: 1 }), A({ createdAt: -1 })] }),
  Payment: define('Payment', 'payments', { indexes: [A({ at: 1 }), A({ billId: 1 }), A({ contractId: 1 }), A({ shiftId: 1 })] }),
  Refund: define('Refund', 'refunds', { indexes: [A({ at: 1 }), A({ contractId: 1 })] }),
  DepositEntry: define('DepositEntry', 'deposit_entries', { indexes: [A({ contractId: 1 })] }),
  Shift: define('Shift', 'shifts', { indexes: [A({}, { unique: true, partialFilterExpression: { open: true }, name: 'one_open_shift' })] }),
  CashEntry: define('CashEntry', 'cash_entries', { indexes: [A({ shiftId: 1 })] }),

  // ----- CRM -----
  Lead: define('Lead', 'leads'),
  Hold: define('Hold', 'holds', { indexes: [A({ unitId: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'one_active_hold' }), A({ status: 1, expiresAt: 1 })] }),
  Tour: define('Tour', 'tours', { indexes: [A({ startAt: 1 })] }),
  Waitlist: define('Waitlist', 'waitlist', { indexes: [A({ sizeId: 1, status: 1 })] }),
  GraceStep: define('GraceStep', 'grace_steps', { indexes: [A({ contractId: 1 })] }),
  ContactLog: define('ContactLog', 'contact_logs', { indexes: [A({ contractId: 1 })] }),
  Inventory: define('Inventory', 'inventories', { indexes: [A({ contractId: 1 })] }),

  // ----- access, safety, facilities -----
  AccessLog: define('AccessLog', 'access_logs', { indexes: [A({ unitId: 1, inAt: 1 }), A({ outAt: 1 })] }),
  Incident: define('Incident', 'incidents'),
  Complaint: define('Complaint', 'complaints'),
  Inspection: define('Inspection', 'inspections', { indexes: [A({ dueDate: 1 })] }),
  ChecklistRun: define('ChecklistRun', 'checklist_runs'),
  Vendor: define('Vendor', 'vendors'),
  Facility: define('Facility', 'facilities', { indexes: [A({ nextDueDate: 1 })] }),
  FacilityLog: define('FacilityLog', 'facility_logs', { indexes: [A({ facilityId: 1 })] }),
  UtilityReading: define('UtilityReading', 'utility_readings', { indexes: [A({ at: -1 })] }),
  SecurityDevice: define('SecurityDevice', 'security_devices'),
  SecurityCheck: define('SecurityCheck', 'security_checks', { indexes: [A({ deviceId: 1 })] }),

  // ----- pricing, retail -----
  Promotion: define('Promotion', 'promotions', { indexes: [UQ({ code: 1 })] }),
  Voucher: define('Voucher', 'vouchers', { indexes: [UQ({ code: 1 })] }),
  Service: define('Service', 'services'),
  Supplier: define('Supplier', 'suppliers'),
  StockItem: define('StockItem', 'stock_items', { indexes: [A({ search: 1 })] }),
  StockMovement: define('StockMovement', 'stock_movements', { indexes: [A({ itemId: 1 })] }),
  Loan: define('Loan', 'loans'),

  // ----- finance, misc -----
  Expense: define('Expense', 'expenses', { indexes: [A({ at: -1 })] }),
  SalesTarget: define('SalesTarget', 'sales_targets', { indexes: [UQ({ month: 1 })] }),
  Todo: define('Todo', 'todos'),
  Note: define('Note', 'notes'),
  AlertState: define('AlertState', 'alert_states', { indexes: [UQ({ key: 1 })] }),
  AlertPrefs: define('AlertPrefs', 'alert_prefs', { indexes: [UQ({})] }),
  Export: define('Export', 'exports'),
};

module.exports = { ...m, SHARED, names };
