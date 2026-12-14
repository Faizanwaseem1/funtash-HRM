import 'dotenv/config';
import mysql from 'mysql2/promise';

const url = process.env.DATABASE_URL || 'mysql://root@localhost:3306/hrm_db';

async function main() {
  const conn = await mysql.createConnection(url);
  console.log('Updating subscription_plans table...');

  await conn.execute(`
    ALTER TABLE subscription_plans
      MODIFY COLUMN monthly_price DECIMAL(12,2) NOT NULL DEFAULT 0,
      MODIFY COLUMN quarterly_price DECIMAL(12,2) NOT NULL DEFAULT 0,
      MODIFY COLUMN annual_price DECIMAL(12,2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS extra_employee_price DECIMAL(10,2) NOT NULL DEFAULT 0 AFTER annual_price,
      ADD COLUMN IF NOT EXISTS max_admins INT NOT NULL DEFAULT 0 AFTER max_branches,
      ADD COLUMN IF NOT EXISTS highlights_json TEXT NULL AFTER features_json,
      ADD COLUMN IF NOT EXISTS is_popular TINYINT(1) NOT NULL DEFAULT 0 AFTER highlights_json,
      ADD COLUMN IF NOT EXISTS cta_label VARCHAR(60) NULL AFTER is_popular;
  `);

  const now = Date.now();
  const starterFeatures = ['Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Holidays', 'Designations', 'Companies'];
  const businessFeatures = ['Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Announcements', 'Holidays', 'Designations', 'Companies', 'Biometric Devices', 'Inventory', 'Reports'];
  const enterpriseFeatures = ['Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Performance', 'Announcements', 'Companies', 'Designations', 'Holidays', 'Biometric Devices', 'Inventory', 'Reports'];

  const plans = [
    {
      code: 'starter',
      name: 'Starter',
      description: 'Manual attendance and core payroll',
      monthly_price: 10.84,
      quarterly_price: 29.90,
      annual_price: 108.40,
      extra_employee_price: 0.36,
      currency: 'USD',
      max_employees: 25,
      max_branches: 1,
      max_admins: 1,
      is_popular: 0,
      cta_label: 'Start 14-day free trial',
      sort_order: 1,
      features: starterFeatures,
      highlights: [
        'Manual check-in/out',
        'Employee records, leave and holidays',
        'Basic payroll and payslips',
        'Employee portal',
        '1 admin login',
        'Email support',
      ],
    },
    {
      code: 'business',
      name: 'Business',
      description: 'Biometric attendance and full payroll rules',
      monthly_price: 28.91,
      quarterly_price: 79.90,
      annual_price: 289.10,
      extra_employee_price: 0.29,
      currency: 'USD',
      max_employees: 75,
      max_branches: 5,
      max_admins: 3,
      is_popular: 1,
      cta_label: 'Start 14-day free trial',
      sort_order: 2,
      features: businessFeatures,
      highlights: [
        'Manual and biometric attendance (up to 2 machines)',
        'Full payroll rules for late arrivals, absences, half-days, weekends and holidays',
        'Loans and support',
        'Salary reports (Excel or PDF)',
        'Employee documents',
        'Inventory and asset allocation',
        'Announcements by email',
        'Twice-daily attendance email',
        '3 admin logins',
        'WhatsApp support during business hours',
      ],
    },
    {
      code: 'enterprise',
      name: 'Enterprise',
      description: 'Multi-company management and dedicated onboarding',
      monthly_price: 65.05,
      quarterly_price: 179.90,
      annual_price: 650.50,
      extra_employee_price: 0.21,
      currency: 'USD',
      max_employees: 200,
      max_branches: 0,
      max_admins: 0,
      is_popular: 0,
      cta_label: 'Talk to sales',
      sort_order: 3,
      features: enterpriseFeatures,
      highlights: [
        'Unlimited machines and branches',
        'Multiple companies under one group',
        'Custom roles with page-level permissions',
        'Activity log',
        'Priority support and dedicated onboarding',
        'Unlimited admin logins',
      ],
    },
  ];

  // Rename legacy 'growth' code to 'business' if no 'business' exists yet
  const [bizCheck] = await conn.execute("SELECT id FROM subscription_plans WHERE code = 'business' LIMIT 1");
  if (!bizCheck.length) {
    await conn.execute("UPDATE subscription_plans SET code = 'business' WHERE code = 'growth'");
  }

  for (const p of plans) {
    await conn.execute(
      `INSERT INTO subscription_plans
       (code, name, description, monthly_price, quarterly_price, annual_price, extra_employee_price, currency, max_employees, max_branches, max_admins, features_json, highlights_json, is_popular, cta_label, is_active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         description = VALUES(description),
         monthly_price = VALUES(monthly_price),
         quarterly_price = VALUES(quarterly_price),
         annual_price = VALUES(annual_price),
         extra_employee_price = VALUES(extra_employee_price),
         currency = VALUES(currency),
         max_employees = VALUES(max_employees),
         max_branches = VALUES(max_branches),
         max_admins = VALUES(max_admins),
         features_json = VALUES(features_json),
         highlights_json = VALUES(highlights_json),
         is_popular = VALUES(is_popular),
         cta_label = VALUES(cta_label),
         sort_order = VALUES(sort_order),
         updated_at = VALUES(updated_at)`,
      [
        p.code,
        p.name,
        p.description,
        p.monthly_price,
        p.quarterly_price,
        p.annual_price,
        p.extra_employee_price,
        p.currency,
        p.max_employees,
        p.max_branches,
        p.max_admins,
        JSON.stringify(p.features),
        JSON.stringify(p.highlights),
        p.is_popular,
        p.cta_label,
        p.sort_order,
        now,
        now,
      ],
    );
  }

  await conn.end();
  console.log('Seeded Starter, Business, and Enterprise plans.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
