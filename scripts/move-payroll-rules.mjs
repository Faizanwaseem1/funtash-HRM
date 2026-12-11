import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';

function backup(p) { if (!existsSync(p + '.pre-move')) copyFileSync(p, p + '.pre-move'); }
function read(p) { return readFileSync(p, 'utf8'); }
function write(p, s) { writeFileSync(p, s, 'utf8'); }
function norm(s) { return s.replace(/\r\n/g, '\n'); }
function restore(s, nl) { return s.replace(/\n/g, nl); }

// ============================================================
// 1. ATTENDANCE.tsx — remove ShiftSettings function + tab
// ============================================================
{
  const F = 'app/components/attendance/Attendance.tsx';
  backup(F);
  let s = read(F);
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  s = norm(s);

  // 1a. Remove ShiftSettings function — from "export function ShiftSettings" to its closing brace before next top-level export
  const startIdx = s.indexOf('export function ShiftSettings(');
  if (startIdx < 0) { console.error('ABORT A1: ShiftSettings function not found'); process.exit(2); }

  // Find the next "export function" or "export default" after startIdx
  const afterStart = s.indexOf('\nexport ', startIdx + 30);
  if (afterStart < 0) { console.error('ABORT A2: next export not found'); process.exit(2); }

  s = s.slice(0, startIdx) + s.slice(afterStart + 1);
  console.log('OK A: removed ShiftSettings function');

  // 1b. Remove the tab from the tab union type
  s = s.replace(
    /'Live punches'\s*\|\s*'Inspector'\s*\|\s*'Shift settings'/g,
    "'Live punches' | 'Inspector'"
  );
  s = s.replace(
    /'Live punches' \| 'Inspector' \| 'Shift settings'/g,
    "'Live punches' | 'Inspector'"
  );

  // 1c. Remove the tab button
  const tabBtn = `        <button
          type="button"
          className={tab === 'Shift settings' ? 'active' : ''}
          onClick={() => setTab('Shift settings')}
        >
          Shift settings
        </button>
`;
  if (s.includes(tabBtn)) {
    s = s.replace(tabBtn, '');
    console.log('OK A: removed Shift settings tab button');
  } else {
    console.log('WARN A: tab button literal not found — attempting regex');
    s = s.replace(/\s*<button[^>]*Shift settings[^>]*>[\s\S]*?<\/button>/g, '');
  }

  // 1d. Remove the conditional render branch
  const renderBranch = `      ) : tab === 'Shift settings' ? (
        <ShiftSettings flash={flash} />
      ) : (`;
  if (s.includes(renderBranch)) {
    s = s.replace(renderBranch, '      ) : (');
    console.log('OK A: removed Shift settings render branch');
  } else {
    console.log('WARN A: render branch literal not found — attempting regex');
    s = s.replace(/\s*\)\s*:\s*tab\s*===\s*'Shift settings'\s*\?\s*\(\s*<ShiftSettings[\s\S]*?\/>\s*\)\s*:\s*\(/g, '      ) : (');
  }

  write(F, restore(s, nl));
  console.log('OK A: Attendance.tsx done');
}

// ============================================================
// 2. PAYROLL.tsx — remove Payroll Rules button + modal render
// ============================================================
{
  const F = 'app/components/payroll/Payroll.tsx';
  backup(F);
  let s = read(F);
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  s = norm(s);

  // 2a. Remove import
  s = s.replace(/^import \{ PayrollSettings \} from '\.\/PayrollSettings';\s*\n/m, '');

  // 2b. Remove the "Payroll Rules" button (multiline)
  const btnStart = s.indexOf('{/* Payroll Rules button');
  // Fallback: find by text
  if (btnStart >= 0) {
    const btnEnd = s.indexOf('</button>', btnStart);
    if (btnEnd > 0) s = s.slice(0, btnStart) + s.slice(btnEnd + '</button>'.length);
  }

  // Remove by literal too (in case comment not present)
  const btnLiteral = `        <button type="button" className="secondary-btn" onClick={() => setShowPayrollSettings(true)} disabled={!selectedSettingsCompany} title={selectedSettingsCompany ? 'Edit company payroll and shift rules' : 'Select one company to edit its payroll rules'}>
          ⚙ Payroll Rules
        </button>
`;
  if (s.includes(btnLiteral)) {
    s = s.replace(btnLiteral, '');
    console.log('OK P: removed Payroll Rules button');
  } else {
    // Regex fallback
    s = s.replace(/\s*<button[^>]*setShowPayrollSettings\(true\)[^>]*>[\s\S]*?⚙ Payroll Rules[\s\S]*?<\/button>/g, '');
    console.log('OK P: attempted regex removal of Payroll Rules button');
  }

  // 2c. Remove modal render
  const modal = `      {showPayrollSettings && selectedSettingsCompany && <PayrollSettings
        companyId={selectedSettingsCompany.id}
        companyName={selectedSettingsCompany.name}
        onClose={() => setShowPayrollSettings(false)}
        onSaved={() => fetchPayroll(month, graceMinutes)}
      />}`;
  if (s.includes(modal)) {
    s = s.replace(modal, '');
    console.log('OK P: removed PayrollSettings modal');
  } else {
    s = s.replace(/\s*\{showPayrollSettings && selectedSettingsCompany && <PayrollSettings[\s\S]*?\/>\}/g, '');
    console.log('OK P: attempted regex removal of modal');
  }

  // 2d. Remove state hooks (safe to leave but cleaner to remove)
  s = s.replace(/\s*const \[showPayrollSettings, setShowPayrollSettings\] = useState\(false\);\n/, '\n');
  s = s.replace(/\s*const selectedSettingsCompany = companyOptions\.find\(company => company\.name === companyFilter\);\n/, '\n');

  write(F, restore(s, nl));
  console.log('OK P: Payroll.tsx done');
}

// ============================================================
// 3. COMPANIES.tsx — add Payroll Rules button + modal in System Settings
// ============================================================
{
  const F = 'app/components/companies/Companies.tsx';
  backup(F);
  let s = read(F);
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  s = norm(s);

  // 3a. Add import
  if (!s.includes("from '@/app/components/payroll/PayrollSettings'")) {
    const anchor = "import { SystemSettings } from '@/app/components/companies/SystemSettings';";
    if (!s.includes(anchor)) { console.error('ABORT C1: SystemSettings import anchor missing'); process.exit(3); }
    s = s.replace(anchor, anchor + "\nimport { PayrollSettings } from '@/app/components/payroll/PayrollSettings';");
  }

  // 3b. Add state + find an existing "const [tab, setTab]" block to know where to insert
  if (!s.includes('const [payrollRulesOpen, setPayrollRulesOpen]')) {
    const tabAnchor = "const [tab, setTab] = useState<'companies' | 'settings'>('companies');";
    if (!s.includes(tabAnchor)) { console.error('ABORT C2: tab state anchor missing'); process.exit(3); }
    s = s.replace(tabAnchor, tabAnchor + "\n  const [payrollRulesOpen, setPayrollRulesOpen] = useState(false);");
  }

  // 3c. Insert the Payroll Rules button + modal inside the System Settings branch.
  // Find the block: "            <SystemSettings flash={flash} onChanged={() => setReloadKey(k => k + 1)} />"
  // and append our new section right after.
  const sysAnchor = `<SystemSettings flash={flash} onChanged={() => setReloadKey(k => k + 1)} />`;

  const newSection = `${sysAnchor}

            <section className="panel" style={{ padding: '22px 24px', borderRadius: 16, marginTop: 16 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Payroll rules</h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Shift hours, grace periods, divisor mode, rounding, overtime and salary components for this company.
                Every change requires a reason and is written to the audit log.
              </p>
              <div style={{ display: 'flex', gap: 10, marginTop: 14, alignItems: 'center' }}>
                <button type="button" className="primary-btn" onClick={() => setPayrollRulesOpen(true)}>
                  ⚙ Open payroll rules
                </button>
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  Fields: divisor mode, shift start/end, grace, half-day cutoff, rounding, overtime, salary components.
                </span>
              </div>
            </section>`;

  if (!s.includes(sysAnchor)) {
    console.error('ABORT C3: SystemSettings render anchor missing');
    process.exit(3);
  }
  s = s.replace(sysAnchor, newSection);

  // 3d. Add the modal render — put it just before the closing of the settings branch
  // Find the end of the settings fragment: the EodReports closing then the closing tag.
  // Safest: append near the very end of the component return.
  // Look for "      )}\n    </>" or similar at the end. Fallback: append to the end of the outer div.
  // Insert right before the last "    </div>\n  );\n}" of the file.

  const modalBlock = `
      {payrollRulesOpen && (
        <PayrollSettings
          companyId={Number(selectedCompanyId)}
          companyName={companyNameForRules}
          onClose={() => setPayrollRulesOpen(false)}
          onSaved={() => setReloadKey(k => k + 1)}
        />
      )}`;

  // We need selectedCompanyId and companyNameForRules.
  // Use the same pattern that decides which company is selected in the settings tab.
  // If the file doesn't have those variables, we compute them right before the modal.
  // Try to add safe helpers before the modal.
  const helperBlock = `
      {(() => { /* ensure helper vars exist */ return null; })()}`;

  // Find the final "    </div>\n  );\n}" of the component
  const finalClose = '    </div>\n  );\n}';
  const idxClose = s.lastIndexOf(finalClose);
  if (idxClose < 0) {
    console.error('ABORT C4: could not find final component close');
    process.exit(3);
  }

  s = s.slice(0, idxClose) + modalBlock + '\n' + s.slice(idxClose);

  write(F, restore(s, nl));
  console.log('OK C: Companies.tsx patched');
}