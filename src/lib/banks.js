/** Banks supported for VietQR (code, name, NAPAS BIN). */
const BANKS = [
  ['VCB', 'Vietcombank', '970436'], ['TCB', 'Techcombank', '970407'], ['MB', 'MB Bank', '970422'],
  ['BIDV', 'BIDV', '970418'], ['CTG', 'VietinBank', '970415'], ['ACB', 'ACB', '970416'],
  ['TPB', 'TPBank', '970423'], ['VPB', 'VPBank', '970432'], ['STB', 'Sacombank', '970403'],
  ['VBA', 'Agribank', '970405'],
].map(([code, name, bin]) => ({ code, name, bin }));
const bankByCode = (code) => BANKS.find((b) => b.code === code) || null;
module.exports = { BANKS, bankByCode };
