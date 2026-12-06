// Tạo tài khoản thử cho người duyệt Google Play: `REVIEW_EMAIL=... REVIEW_PASSWORD=... npm run seed:review`
// Tài khoản bị buộc đổi mật khẩu ở lần đăng nhập đầu (mustChangePassword = true).
import bcrypt from 'bcryptjs';
import { createDb } from './driver';
import { migrate } from './migrate';
import { newId } from '../lib/util';

(async () => {
  const email = process.env.REVIEW_EMAIL; const password = process.env.REVIEW_PASSWORD;
  if (!email || !password) throw new Error('Cần REVIEW_EMAIL và REVIEW_PASSWORD');
  const db = await createDb(); await migrate(db);
  const id = newId();
  const r = await db.query(
    `INSERT INTO accounts (id,email,password_hash,display_name,must_change_password) VALUES ($1,lower($2),$3,'Tài khoản thử',true) ON CONFLICT DO NOTHING RETURNING id`,
    [id, email, await bcrypt.hash(password, 10)]);
  if (r.length) await db.query('INSERT INTO sites (account_id, name) VALUES ($1, $2)', [id, 'Kho thử nghiệm']);
  console.log(r.length ? `Đã tạo tài khoản thử ${email}` : 'Tài khoản đã tồn tại');
  await db.close();
})().catch((e) => { console.error(e); process.exit(1); });
