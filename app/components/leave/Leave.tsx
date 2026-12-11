'use client';

import { useEffect, useState } from 'react';
import { PageHeader } from '@/app/components/common/UI';
import { getCompanyBadge } from '@/app/components/common/CompanyBadge';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { LeaveSettings } from '@/app/components/leave/LeaveSettings';
import { Icon, StatusBadge, Tabs, useConfirm } from '@/app/components/common/ui-kit';

export function Leave({
  flash,
  selectedCompany,
}: {
  flash: (s: string) => void;
  selectedCompany?: string;
}) {
  const [leaves, setLeaves] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<any[]>([]);
  const [balances, setBalances] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'Requests' | 'Tracker' | 'Settings'>('Requests');
  const [monthFilter, setMonthFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [quotaStatusFilter, setQuotaStatusFilter] = useState<'all' | 'unpaid' | 'within'>('all');
  const [confirm, confirmNode] = useConfirm();
  const [conversion, setConversion] = useState<{ leave: any; days: number; paidTypeId: number | ''; reason: string } | null>(null);

  const fetchDetails = async () => {
    setLoading(true);
    try {
      const [leavesRes, employeesRes, typesRes] = await Promise.all([
        apiFetch('/api/leaves', { cache: 'no-store' }),
        apiFetch('/api/employees', { cache: 'no-store' }),
        apiFetch('/api/leave-types', { cache: 'no-store' }),
      ]);

      if (!leavesRes.ok || !employeesRes.ok || !typesRes.ok) throw new Error();

      const leavesData = (await leavesRes.json()) as { leaves: any[] };
      const employeesData = (await employeesRes.json()) as { employees: any[] };
      const typesData = (await typesRes.json()) as { leaveTypes: any[] };

      setLeaves(leavesData.leaves || []);
      setEmployees(employeesData.employees || []);
      setLeaveTypes(typesData.leaveTypes || []);

      const company = selectedCompany && selectedCompany !== 'All Companies'
        ? (employeesData.employees || []).find((e: any) => e.company === selectedCompany)
        : null;
      const companyQuery = company?.company_id ? `?companyId=${company.company_id}` : '';
      const balanceRes = await apiFetch(`/api/leave-balances${companyQuery}`, { cache: 'no-store' });
      if (!balanceRes.ok) throw new Error();
      const balanceData = await balanceRes.json() as { balances: any[] };
      setBalances(balanceData.balances || []);
    } catch {
      flash('Error loading leave records and employee data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    setMonthFilter(`${year}-${month}`);
  }, [selectedCompany]);

  const getEmployeeForLeave = (leave: any) => employees.find(e => Number(e.id) === Number(leave.employeeId));

  const handleApprove = async (id: number) => {
    try {
      const res = await apiFetch(`/api/leaves/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'approved' }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to approve this request');
      flash('Leave request approved.');
      fetchDetails();
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Error updating leave status');
      fetchDetails();
    }
  };

  const handleReject = async (id: number) => {
    if (!(await confirm({ title: 'Reject this leave request?', message: 'Any paid balance held for it is released.', confirmLabel: 'Reject', danger: true }))) return;
    try {
      const res = await apiFetch(`/api/leaves/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected' }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to reject this request');
      flash('Leave request rejected; its reserved paid balance was released.');
      fetchDetails();
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Error updating leave status');
      fetchDetails();
    }
  };

  const leavesWithBadges = leaves.map(leave => ({
    ...leave,
    days: Number(leave.totalDays) || 0,
    badge: leave.status,
    deductionForThisLeave: 0,
  }));

  const displayLeaves = leavesWithBadges.sort((a, b) => (b.id || 0) - (a.id || 0));

  const filteredLeaves = displayLeaves.filter(l => {
    const emp = getEmployeeForLeave(l);

    const matchesSearch =
      !searchQuery ||
      l.employeeName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.employeeCode?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.reason?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesType =
      typeFilter === 'All' ||
      (l.leaveType || '').toUpperCase() === typeFilter.toUpperCase() ||
      (l.leaveTypeName || '').toUpperCase() === typeFilter.toUpperCase();
    const matchesStatus =
      statusFilter === 'All' ||
      (statusFilter === 'Pending' && l.status === 'pending') ||
      (statusFilter === 'Approved' && l.status === 'approved') ||
      (statusFilter === 'Rejected' && l.status === 'rejected') ||
      (statusFilter === 'Cancelled' && l.status === 'cancelled');

    // Pending requests are always visible; month filter applies only to resolved rows.
    const matchesMonth =
      !monthFilter ||
      l.status === 'pending' ||
      (l.startsOn <= `${monthFilter}-31` && l.endsOn >= `${monthFilter}-01`);

    const matchesCompany =
      !selectedCompany || selectedCompany === 'All Companies'
        ? true
        : (emp?.company || l.companyName || '') === selectedCompany;

    return matchesSearch && matchesType && matchesStatus && matchesMonth && matchesCompany;
  });

  const filteredEmployeesForTracker = employees.filter(emp => {
    if (!selectedCompany || selectedCompany === 'All Companies') return true;
    return (emp.company || '') === selectedCompany;
  });

  const trackerStats = filteredEmployeesForTracker.map(emp => {
    const empId = Number(emp.id);
    const employeeBalances = balances.filter(b => Number(b.employeeId) === empId && b.isPaid);
    const quotaEntitled = employeeBalances.reduce((sum, b) => sum + (Number(b.entitled) || 0), 0);
    const quotaUsed = employeeBalances.reduce((sum, b) => sum + (Number(b.used) || 0), 0);
    const quotaPending = employeeBalances.reduce((sum, b) => sum + (Number(b.pending) || 0), 0);
    const remainingQuota = employeeBalances.reduce((sum, b) => sum + (Number(b.remaining) || 0), 0);
    const unpaidDays = leaves.filter(l => Number(l.employeeId) === empId && ['approved', 'pending'].includes(l.status))
      .reduce((sum, l) => sum + (Number(l.unpaidDays) || 0), 0);

    return {
      empId,
      code: emp.employee_code ?? '',
      name: emp.full_name ?? emp.name ?? '',
      company: emp.company,
      quotaEntitled,
      quotaUsed,
      quotaPending,
      remainingQuota,
      unpaidDays,
      isOverLimit: remainingQuota < 0,
    };
  });

  const filteredTracker = trackerStats.filter(stat => {
    const matchesSearch =
      !searchQuery ||
      stat.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      stat.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (stat.company || '').toLowerCase().includes(searchQuery.toLowerCase());

    const matchesQuotaStatus =
      quotaStatusFilter === 'all'
        ? true
        : quotaStatusFilter === 'unpaid'
          ? stat.unpaidDays > 0
          : stat.unpaidDays === 0;

    return matchesSearch && matchesQuotaStatus;
  });

  const pendingRequestsCount = leaves.filter(l => l.status === 'pending'
    && (!selectedCompany || selectedCompany === 'All Companies' || (getEmployeeForLeave(l)?.company || l.companyName) === selectedCompany)).length;
  const employeesWithUnpaidLeave = trackerStats.filter(s => s.unpaidDays > 0).length;
  const totalPaidEntitlement = trackerStats.reduce((sum, s) => sum + s.quotaEntitled, 0);

  const handleConvertUnpaid = async () => {
    if (!conversion) return;
    try {
      const res = await apiFetch(`/api/leaves/${conversion.leave.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          convertUnpaidDaysToPaid: conversion.days,
          paidTypeId: conversion.paidTypeId || undefined,
          reason: conversion.reason,
        }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Unable to change leave allocation');
      flash(`Converted ${conversion.days} day(s) to paid leave.`);
      setConversion(null);
      fetchDetails();
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Unable to change leave allocation');
    }
  };

  /* Real XLS export */
  const handleExportReport = () => {
    const filtered = filteredLeaves;
    if (filtered.length === 0) {
      flash('No leave records to export for the current filter.');
      return;
    }

    const headers = [
      'Employee Code',
      'Employee Name',
      'Company',
      'Leave Type',
      'Start Date',
      'End Date',
      'Days',
      'Reason',
      'Status',
      'Paid Days',
      'Unpaid Days',
    ];

    const rowsHtml = filtered
      .map((l, i) => {
        const emp = getEmployeeForLeave(l);
        const bg = i % 2 === 0 ? '#F3F1F8' : '#FFFFFF';
        const statusColor =
          l.status === 'approved' ? '#15803D' : l.status === 'rejected' ? '#B91C1C' : '#D97706';
        const cells = [
          l.employeeCode || '',
          l.employeeName || '',
          emp?.company || 'Unknown',
          l.leaveType || '',
          l.startsOn || '',
          l.endsOn || '',
          l.days ?? '',
          l.reason || '',
          String(l.status || '').toUpperCase(),
          String(l.paidDays ?? 0),
          String(l.unpaidDays ?? 0),
        ];
        return (
          '<tr style="background:' + bg + '">' +
          cells
            .map((v, idx) =>
              idx === 8
                ? '<td style="border:1px solid #E5E7EB;padding:6px 10px;color:' +
                  statusColor +
                  ';font-weight:bold;">' + v + '</td>'
                : '<td style="border:1px solid #E5E7EB;padding:6px 10px;">' + (v ?? '') + '</td>'
            )
            .join('') +
          '</tr>'
        );
      })
      .join('');

    const headerHtml = headers
      .map(
        h =>
          '<th style="background:#382665;color:#FFFFFF;font-weight:bold;padding:8px 10px;border:1px solid #382665;text-align:left;">' +
          h +
          '</th>'
      )
      .join('');

    const html = `
      <html xmlns:x="urn:schemas-microsoft-com:office:excel">
      <head>
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Leave</x:Name>
                <x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <meta charset="UTF-8">
      </head>
      <body>
        <table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:12px;">
          <thead><tr>${headerHtml}</tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </body>
      </html>`;

    const blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const companyLabel = (selectedCompany || 'All_Companies').replace(/\s+/g, '_');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `Leave_Report_${companyLabel}_${monthFilter || 'All'}_${dateStamp}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    flash(`Exported ${filtered.length} leave record${filtered.length === 1 ? '' : 's'}.`);
  };

  return (
    <>
      <PageHeader
        eyebrow="LEAVE & ATTENDANCE"
        title="Leave Management"
        desc="Review leave requests, track paid balances, and correct paid or unpaid allocations."
      >
        <button type="button" className="secondary-btn" onClick={handleExportReport}>
          <Icon name="download" /> Export Report
        </button>
      </PageHeader>

      <div className="kpi-grid" style={{ marginBottom: '18px' }}>
        <div className="kpi-card">
          <span className="kpi-label">Paid Entitlement</span>
          <div className="kpi-val">{totalPaidEntitlement} Days</div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Pending Requests</span>
          <div className="kpi-val" style={{ color: pendingRequestsCount > 0 ? '#d97706' : '#16a34a' }}>
            {pendingRequestsCount} Pending
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Employees with Unpaid Leave</span>
          <div className="kpi-val" style={{ color: employeesWithUnpaidLeave > 0 ? '#dc2626' : '#0f172a' }}>
            {employeesWithUnpaidLeave}
          </div>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Paid Balance Remaining</span>
          <div className="kpi-val" style={{ color: '#16a34a' }}>
            {trackerStats.reduce((sum, s) => sum + s.remainingQuota, 0)} Days
          </div>
        </div>
      </div>

      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '8px',
          padding: '10px 16px',
          marginBottom: '18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <Tabs
          tabs={[
            { key: 'Requests' as const, label: 'Leave Requests', badge: pendingRequestsCount || '' },
            { key: 'Tracker' as const, label: `Quota Matrix (${employees.length})` },
            { key: 'Settings' as const, label: 'Settings' },
          ]}
          value={activeTab}
          onChange={setActiveTab}
        />

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            placeholder="Search employee..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{
              height: '32px',
              fontSize: '12px',
              borderRadius: '6px',
              border: '1px solid #dfe5ec',
              padding: '0 10px',
              minWidth: '180px',
              outline: 'none',
            }}
          />

          {activeTab === 'Requests' && (
            <>
              <select
                value={typeFilter}
                onChange={e => setTypeFilter(e.target.value)}
                style={{
                  height: '32px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: '1px solid #dfe5ec',
                  padding: '0 8px',
                }}
              >
                <option value="All">All Types</option>
                {Array.from(new Map(leaveTypes.map((type: any) => [type.code, type])).values()).map((type: any) => (
                  <option key={type.code} value={type.code}>{type.name} ({type.isPaid ? 'Paid' : 'Unpaid'})</option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                style={{
                  height: '32px',
                  fontSize: '12px',
                  borderRadius: '6px',
                  border: '1px solid #dfe5ec',
                  padding: '0 8px',
                }}
              >
                <option value="All">All Status</option>
                <option value="Pending">Pending</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </>
          )}

          {activeTab === 'Tracker' && (
            <select
              aria-label="Filter employees by leave allocation"
              value={quotaStatusFilter}
              onChange={e => setQuotaStatusFilter(e.target.value as 'all' | 'unpaid' | 'within')}
              style={{ height: '32px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 8px', fontSize: '12px' }}
            >
              <option value="all">All employees</option>
              <option value="unpaid">Has unpaid leave</option>
              <option value="within">No unpaid leave</option>
            </select>
          )}

          {activeTab === 'Requests' && <input
            type="month"
            value={monthFilter}
            onChange={e => setMonthFilter(e.target.value)}
            style={{
              height: '32px',
              borderRadius: '6px',
              border: '1px solid #dfe5ec',
              padding: '0 8px',
              fontSize: '12px',
              fontWeight: 600,
              outline: 'none',
              background: '#f8fafc',
            }}
          />}
        </div>
      </div>

      {activeTab === 'Requests' ? (
        <section className="panel table-panel">
          <div className="panel-header">
            <div>
              <h2>Leave Requests</h2>
            </div>
            <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
              {filteredLeaves.length} Applications
            </span>
          </div>

          {conversion && (
            <div className="panel" style={{ margin: '0 16px 16px', padding: '14px', border: '1px solid #fcd34d', background: '#fffbeb' }}>
              <strong style={{ fontSize: '13px' }}>Convert unpaid leave for {conversion.leave.employeeName}</strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr auto auto', gap: '8px', alignItems: 'end', marginTop: '10px' }}>
                <label className="field"><span>Days to convert</span>
                  <input type="number" min="0.5" max={conversion.leave.unpaidDays} step="0.5" value={conversion.days} onChange={e => setConversion({ ...conversion, days: Number(e.target.value) })} />
                </label>
                <label className="field"><span>Paid leave balance</span>
                  <select value={conversion.paidTypeId} onChange={e => setConversion({ ...conversion, paidTypeId: Number(e.target.value) })}>
                    <option value="">Choose type</option>
                    {leaveTypes.filter((type: any) => type.isPaid && type.active && type.companyId === conversion.leave.companyId
                      && (Number(conversion.leave.paidDays) <= 0 || Number(conversion.leave.leaveTypeId) === type.id))
                      .map((type: any) => <option key={type.id} value={type.id}>{type.name}</option>)}
                  </select>
                </label>
                <label className="field"><span>Reason for correction</span>
                  <input value={conversion.reason} onChange={e => setConversion({ ...conversion, reason: e.target.value })} />
                </label>
                <button type="button" className="primary-btn" onClick={handleConvertUnpaid}>Save</button>
                <button type="button" className="secondary-btn" onClick={() => setConversion(null)}>Cancel</button>
              </div>
            </div>
          )}

          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Type</th>
                  <th>Dates</th>
                  <th>Reason</th>
                  <th>Impact</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeaves.map(leave => {
                  const emp = getEmployeeForLeave(leave);
                  const badge = getCompanyBadge(emp?.company);
                  return (
                    <tr key={leave.id}>
                      <td>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '13px', color: '#0f172a' }}>{leave.employeeName}</strong>
                            <span
                              style={{
                                fontSize: '9.5px',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                border: `1px solid ${badge.borderColor}`,
                                background: badge.background,
                                color: badge.color,
                              }}
                            >
                              {badge.icon} {emp?.company || 'Unknown'}
                            </span>
                          </div>
                          <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginTop: '2px' }}>
                            {leave.employeeCode}
                          </span>
                        </div>
                      </td>

                      <td>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '4px',
                            background: leave.leaveType === 'Half-Day' ? '#faf5ff' : '#f1f5f9',
                            color: leave.leaveType === 'Half-Day' ? '#7e22ce' : '#334155',
                            border: `1px solid ${leave.leaveType === 'Half-Day' ? '#e9d5ff' : '#cbd5e1'}`,
                          }}
                        >
                          {leave.leaveTypeName || leave.leaveType} ({leave.days}d)
                        </span>
                      </td>

                      <td>
                        <span style={{ fontSize: '12px', color: '#334155' }}>
                          {leave.startsOn} {leave.startsOn !== leave.endsOn ? `– ${leave.endsOn}` : ''}
                        </span>
                      </td>

                      <td>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                          {leave.reason || '—'}
                        </span>
                      </td>

                      <td>
                        <div style={{ fontSize: '11px', fontWeight: 700, color: leave.unpaidDays > 0 ? '#b45309' : '#166534' }}>
                          {leave.status === 'pending' ? 'Pending review · ' : `${leave.status} · `}
                          {leave.paidDays || 0} paid / {leave.unpaidDays || 0} unpaid day(s)
                        </div>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        {leave.canReview && leave.status === 'pending' ? (
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            {Number(leave.unpaidDays) > 0 && (
                              <button
                                type="button"
                                className="secondary-btn btn-sm"
                                onClick={() => setConversion({ leave, days: Number(leave.unpaidDays), paidTypeId: leaveTypes.find((type: any) => type.id === Number(leave.leaveTypeId) && type.isPaid && type.active)?.id ?? '', reason: '' })}
                              >
                                Convert to paid
                              </button>
                            )}
                            <button type="button" className="primary-btn btn-sm" onClick={() => handleApprove(leave.id)}>
                              <Icon name="check" /> Approve
                            </button>
                            <button type="button" className="danger-btn btn-sm" onClick={() => handleReject(leave.id)}>
                              <Icon name="x" /> Reject
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                          {leave.canReview && ['pending', 'approved'].includes(leave.status) && Number(leave.unpaidDays) > 0 && (
                            <button
                              type="button"
                              className="secondary-btn btn-sm"
                              onClick={() => setConversion({ leave, days: Number(leave.unpaidDays), paidTypeId: leaveTypes.find((type: any) => type.id === Number(leave.leaveTypeId) && type.isPaid && type.active)?.id ?? '', reason: '' })}
                            >
                              Convert to paid
                            </button>
                          )}
                          <StatusBadge status={leave.status} />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!loading && filteredLeaves.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                      No leave applications found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : activeTab === 'Settings' ? (
        <LeaveSettings flash={flash} />
      ) : (
        <section className="panel table-panel">
          <div className="panel-header">
            <div>
              <h2>Quota Matrix</h2>
            </div>
            <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
              {filteredTracker.length} Employees
            </span>
          </div>

          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Paid Entitlement</th>
                  <th>Used / Pending</th>
                  <th>Remaining</th>
                  <th style={{ textAlign: 'right' }}>Unpaid Days</th>
                </tr>
              </thead>
              <tbody>
                {filteredTracker.map(stat => {
                  const badge = getCompanyBadge(stat.company);
                  return (
                    <tr key={stat.empId}>
                      <td>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '13px', color: '#0f172a' }}>{stat.name}</strong>
                            <span
                              style={{
                                fontSize: '9.5px',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '4px',
                                border: `1px solid ${badge.borderColor}`,
                                background: badge.background,
                                color: badge.color,
                              }}
                            >
                              {badge.icon} {stat.company || 'Unknown'}
                            </span>
                          </div>
                          <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginTop: '2px' }}>
                            {stat.code}
                          </span>
                        </div>
                      </td>

                      <td>
                        <span style={{ fontSize: '12px', fontWeight: 600 }}>{stat.quotaEntitled} Days</span>
                      </td>

                      <td>
                        <span style={{ fontSize: '12px', fontWeight: 600 }}>{stat.quotaUsed} used · {stat.quotaPending} pending</span>
                      </td>

                      <td>
                        <span style={{ fontSize: '12px', fontWeight: 600, color: stat.remainingQuota > 0 ? '#16a34a' : '#64748b' }}>
                          {stat.remainingQuota} Day{stat.remainingQuota !== 1 ? 's' : ''}
                        </span>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <strong style={{ fontSize: '13px', color: stat.unpaidDays > 0 ? '#b45309' : '#16a34a' }}>{stat.unpaidDays} Days</strong>
                      </td>
                    </tr>
                  );
                })}
                {!loading && filteredTracker.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                      No employee records found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {confirmNode}
    </>
  );
}
