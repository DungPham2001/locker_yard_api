/** English texts by error code (Vietnamese is the default text at the throw site). The app should translate by `code`. */
const en = {
  VALIDATION_FAILED: 'Invalid data.', UNAUTHENTICATED: 'Not signed in.', TOKEN_EXPIRED: 'Session expired.', NOT_FOUND: 'Not found.',
  INVALID_CREDENTIALS: 'Incorrect email or password.', EMAIL_TAKEN: 'This email is already registered.', RATE_LIMITED: 'Too many requests, try again later.',
  UNIT_NOT_VACANT: 'The unit is no longer vacant.', UNIT_NOT_LOCKED: 'The unit is not locked.', UNIT_CODE_EXISTS: 'A unit code already exists.',
  HOLD_EXISTS: 'The unit already has an active hold.', HOLD_TOO_LONG: 'The hold is longer than allowed.', HOLD_ACTIVE: 'Release the hold first.',
  PAYMENT_INCOMPLETE: 'The full amount has not been collected.', OVERPAYMENT: 'The amount exceeds what is due.', FREE_REASON_REQUIRED: 'A reason is required for a free payment.',
  HAS_REFERENCES: 'The record is still referenced.', INVALID_REFERENCE: 'A referenced record does not exist.', SHIFT_NOT_OPEN: 'Open a shift first.',
  SHIFT_ALREADY_OPEN: 'A shift is already open.', ALREADY_PROCESSED: 'Already processed.', SNOOZE_LIMIT: 'A task can be snoozed at most 3 times.',
  MERGE_NOT_SAME_ROW: 'Units must be in the same row.', MERGE_NOT_ADJACENT: 'Units must be adjacent.', MERGE_SIZE_MISMATCH: 'Only units of the same size can be merged.',
  CONTRACT_NOT_DRAFT: 'Only draft contracts can be deleted.', CONTRACT_NOT_ACTIVE: 'The contract is not active.', CONTRACT_NOT_RENEWABLE: 'The contract cannot be renewed.',
  CONTRACT_NOT_GRACE: 'The contract is not in grace.', TENANT_HAS_ACTIVE_CONTRACT: 'The tenant still has an open contract.', TENANT_ANONYMIZED: 'The tenant is anonymized.',
  PROMOTION_INVALID: 'The promotion is invalid or used up.', VOUCHER_USED: 'The voucher has been used.', OUT_OF_STOCK: 'Not enough stock.',
  WITNESSES_REQUIRED: 'Finalizing needs two different witnesses.', INVENTORY_FINAL: 'The inventory is final.', UNIT_NOT_CLEARED: 'Clear the unit first.',
  IDEMPOTENCY_KEY_REQUIRED: 'Idempotency-Key header is required.', IDEMPOTENCY_KEY_REUSED: 'The Idempotency-Key was used for another request.', REQUEST_IN_PROGRESS: 'The same request is still running.',
  BILL_REQUIRES_ACTIVATION: 'The first bill of a contract is handled through the contract.', BANK_INFO_MISSING: 'Bank info is not set.', INTERNAL: 'Server error.',
  UPGRADE_REQUIRED: 'Please update the app.', DEDUCTION_TOO_LARGE: 'The deduction exceeds the held deposit.', DEPOSIT_INSUFFICIENT: 'Exceeds the deposit held.',
};
const langOf = (header) => (/^\s*en/i.test(header || '') ? 'en' : 'vi');
const t = (code, lang) => (lang === 'en' ? en[code] : null) || null;
module.exports = { langOf, t };
