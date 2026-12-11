import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';

const F = 'app/components/companies/Companies.tsx';
if (!existsSync(F + '.pre-move')) copyFileSync(F, F + '.pre-move');

let s = readFileSync(F, 'utf8');
const nl = s.includes('\r\n') ? '\r\n' : '\n';
s = s.replace(/\r\n/g, '\n');

// 1. Add import
if (!s.includes("from '@/app/components/payroll/PayrollSettings'")) {
  const anchor = "import { SystemSettings } from '@/app/components/companies/SystemSettings';";
  if (!s.includes(anchor)) { console.error('ABORT: SystemSettings import missing'); process.exit(2); }
  s = s.replace(anchor, anchor + "\nimport { PayrollSettings } from '@/app/components/payroll/PayrollSettings';");
  console.log('OK: import added');
} else {
  console.log('SKIP: import already present');
}

// 2. Add state after reloadKey
if (!s.includes('payrollRulesOpen')) {
  const anchor = "const [reloadKey, setReloadKey] = useState(0);";
  if (!s.includes(anchor)) { console.error('ABORT: reloadKey state missing'); process.exit(3); }
  s = s.replace(anchor, anchor + "\n  const [payrollRulesOpen, setPayrollRulesOpen] = useState(false);\n  const [payrollRulesCompanyId, setPayrollRulesCompanyId] = useState<number | ''>('');");
  console.log('OK: state added');
} else {
  console.log('SKIP: state already present');
}

// 3. Insert Payroll Rules section into the settings tab.
//    Find the settings tab fragment and place the section right after the opening <>.
const settingsPattern = /\{tab === 'settings'\s*\?\s*\(\s*<>/;
if (!settingsPattern.test(s)) {
  console.error('ABORT: settings tab fragment not found');
  process.exit(4);
}

const section = `
          <section className="panel" style={{ padding: '22px 24px', borderRadius: 16, marginBottom: 16, border: '1px solid #e2e8f0' }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Payroll rules</h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Shift hours, grace periods, divisor mode, rounding, overtime and salary components per company.
              Every change requires a reason and is written to the audit log.
            </p>
            <div style={{ display: 'flex', gap: 10, marginTop: 14, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                value={payrollRulesCompanyId === '' ? '' : String(payrollRulesCompanyId)}
                onChange={e => setPayrollRulesCompanyId(e.target.value === '' ? '' : Number(e.target.value))}
                style={{ height: 36, borderRadius: 6, border: '1px solid #dfe5ec', padding: '0 10px', fontSize: 13, minWidth: 240 }}
              >
                <option value="">Pick a company…</option>
                {companies.map(c => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
              <button
                type="button"
                className="primary-btn"
                disabled={payrollRulesCompanyId === ''}
                onClick={() => setPayrollRulesOpen(true)}
              >
                ⚙ Open payroll rules
              </button>
            </div>
          </section>`;

s = s.replace(settingsPattern, (m) => m + section);
console.log('OK: settings section inserted');

// 4. Insert modal before the final closing fragment
const finalClose = '    </>\n  );\n}';
const idxClose = s.lastIndexOf(finalClose);
if (idxClose < 0) { console.error('ABORT: final close not found'); process.exit(5); }

const modalBlock = `
      {payrollRulesOpen && payrollRulesCompanyId !== '' && (
        <PayrollSettings
          companyId={Number(payrollRulesCompanyId)}
          companyName={companies.find(c => Number(c.id) === Number(payrollRulesCompanyId))?.name || ''}
          onClose={() => setPayrollRulesOpen(false)}
          onSaved={() => setReloadKey(k => k + 1)}
        />
      )}

`;

s = s.slice(0, idxClose) + modalBlock + s.slice(idxClose);

writeFileSync(F, s.replace(/\n/g, nl), 'utf8');
console.log('OK: modal inserted, file written');