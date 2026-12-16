import 'dotenv/config';
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://root@localhost:3306/hrm_db';

async function main() {
  const conn = await mysql.createConnection(url);
  console.log('Connected to MySQL...');

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS subscription_plans (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(40) NOT NULL UNIQUE,
      name VARCHAR(80) NOT NULL,
      description TEXT,
      monthly_price INT NOT NULL DEFAULT 0,
      quarterly_price INT NOT NULL DEFAULT 0,
      annual_price INT NOT NULL DEFAULT 0,
      currency VARCHAR(10) NOT NULL DEFAULT 'PKR',
      max_employees INT NOT NULL DEFAULT 0,
      max_branches INT NOT NULL DEFAULT 0,
      max_admins INT NOT NULL DEFAULT 0,
      max_devices INT NOT NULL DEFAULT 0,
      features_json TEXT NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      sort_order INT NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS company_subscriptions (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL,
      plan_id INT NOT NULL,
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      billing_period VARCHAR(20) NOT NULL DEFAULT 'monthly',
      price INT NOT NULL DEFAULT 0,
      currency VARCHAR(10) NOT NULL DEFAULT 'PKR',
      extra_employees INT NOT NULL DEFAULT 0,
      starts_at VARCHAR(32) NOT NULL,
      ends_at VARCHAR(32) NOT NULL,
      auto_renew TINYINT(1) NOT NULL DEFAULT 1,
      notes TEXT,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      INDEX idx_company_subs_company (company_id),
      INDEX idx_company_subs_status (status),
      CONSTRAINT fk_company_subs_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_company_subs_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS subscription_payments (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL,
      subscription_id INT NOT NULL,
      plan_id INT NOT NULL,
      amount INT NOT NULL DEFAULT 0,
      currency VARCHAR(10) NOT NULL DEFAULT 'PKR',
      status VARCHAR(20) NOT NULL DEFAULT 'paid',
      payment_method VARCHAR(40) NOT NULL DEFAULT 'bank_transfer',
      reference_no VARCHAR(100),
      paid_at VARCHAR(32),
      period_start VARCHAR(32),
      period_end VARCHAR(32),
      notes TEXT,
      recorded_by INT,
      created_at BIGINT NOT NULL,
      INDEX idx_sub_payments_company (company_id),
      INDEX idx_sub_payments_sub (subscription_id),
      CONSTRAINT fk_sub_payments_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_sub_payments_sub FOREIGN KEY (subscription_id) REFERENCES company_subscriptions(id) ON DELETE CASCADE,
      CONSTRAINT fk_sub_payments_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  const now = Date.now();
  const plans = [
    {
      code: 'starter',
      name: 'Starter',
      description: 'Core HR directory, attendance tracking, leave, holidays, and company setup.',
      monthly_price: 9900,
      quarterly_price: 27000,
      annual_price: 99000,
      max_employees: 25,
      sort_order: 1,
      features: ['Overview', 'Employees', 'Attendance', 'Leave', 'Holidays', 'Designations', 'Companies'],
    },
    {
      code: 'growth',
      name: 'Growth',
      description: 'Adds payroll processing, announcements, and performance reviews.',
      monthly_price: 24900,
      quarterly_price: 69000,
      annual_price: 249000,
      max_employees: 100,
      sort_order: 2,
      features: ['Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Performance', 'Announcements', 'Holidays', 'Designations', 'Companies'],
    },
    {
      code: 'enterprise',
      name: 'Enterprise',
      description: 'Full HRM suite including Biometric Devices, Inventory, and unlimited employees.',
      monthly_price: 49900,
      quarterly_price: 139000,
      annual_price: 499000,
      max_employees: 0,
      sort_order: 3,
      features: ['Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Performance', 'Announcements', 'Companies', 'Designations', 'Holidays', 'Biometric Devices', 'Inventory'],
    },
  ];

  for (const p of plans) {
    await conn.execute(
      `INSERT IGNORE INTO subscription_plans
       (code, name, description, monthly_price, quarterly_price, annual_price, currency, max_employees, features_json, is_active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'PKR', ?, ?, 1, ?, ?, ?)`,
      [p.code, p.name, p.description, p.monthly_price, p.quarterly_price, p.annual_price, p.max_employees, JSON.stringify(p.features), p.sort_order, now, now],
    );
  }

  // Assign existing companies without a subscription to Enterprise (1-year active) so existing operations continue smoothly
  const [entRows] = await conn.execute("SELECT id, annual_price, currency FROM subscription_plans WHERE code = 'enterprise' LIMIT 1");
  const ent = entRows[0];
  if (ent) {
    const [comps] = await conn.execute(
      'SELECT c.id FROM companies c LEFT JOIN company_subscriptions s ON s.company_id = c.id WHERE s.id IS NULL',
    );
    const start = new Date().toISOString().slice(0, 10);
    const endD = new Date();
    endD.setFullYear(endD.getFullYear() + 1);
    const end = endD.toISOString().slice(0, 10);
    for (const c of comps) {
      await conn.execute(
        `INSERT INTO company_subscriptions (company_id, plan_id, status, billing_period, price, currency, starts_at, ends_at, auto_renew, notes, created_at, updated_at)
         VALUES (?, ?, 'active', 'annual', ?, ?, ?, ?, 1, 'Initial Enterprise subscription', ?, ?)`,
        [c.id, ent.id, ent.annual_price, ent.currency, start, end, now, now],
      );
    }
    console.log(`Seeded subscriptions for ${comps.length} existing companies.`);
  }

  await conn.end();
  console.log('Done creating SaaS tables.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
