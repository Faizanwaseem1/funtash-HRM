-- Schema-only: auditable paid/unpaid leave allocation and request idempotency.
ALTER TABLE leave_requests ADD COLUMN paid_days REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE leave_requests ADD COLUMN unpaid_days REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE leave_requests ADD COLUMN idempotency_key TEXT;
--> statement-breakpoint

CREATE UNIQUE INDEX idx_leave_requests_idempotency ON leave_requests(idempotency_key);
--> statement-breakpoint

CREATE TABLE leave_balance_audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  leave_balance_id INTEGER REFERENCES leave_balances(id),
  leave_request_id INTEGER REFERENCES leave_requests(id),
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  actor_user_id INTEGER REFERENCES users(id),
  actor_email TEXT NOT NULL,
  before_entitled REAL,
  after_entitled REAL,
  before_used REAL,
  after_used REAL,
  before_pending REAL,
  after_pending REAL,
  before_paid_days REAL,
  after_paid_days REAL,
  before_unpaid_days REAL,
  after_unpaid_days REAL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint

CREATE INDEX idx_leave_balance_audits_employee ON leave_balance_audits(employee_id, created_at);
--> statement-breakpoint
CREATE INDEX idx_leave_balance_audits_company ON leave_balance_audits(company_id, created_at);
