'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/app/components/common/UI';
import { Icon, StatusBadge, Tabs } from '@/app/components/common/ui-kit';

export type HolidayCategory =
  | 'Public / Gazetted'
  | 'Religious'
  | 'Company Declared'
  | 'Optional / Restricted';

export type Holiday = {
  id: string | number;
  name: string;
  startDate: string;
  endDate: string;
  days: number;
  category: HolidayCategory;
  description?: string;
  status: 'Upcoming' | 'Past';
};

function inferCategory(name: string): HolidayCategory {
  const n = name.toLowerCase();
  if (n.includes('eid') || n.includes('ashura') || n.includes('milad') || n.includes('ramadan')) {
    return 'Religious';
  }
  if (
    n.includes('retreat') ||
    n.includes('gathering') ||
    n.includes('outing') ||
    n.includes('maintenance') ||
    n.includes('closure')
  ) {
    return 'Company Declared';
  }
  if (n.includes('optional') || n.includes('boxing') || n.includes('easter') || n.includes('diwali')) {
    return 'Optional / Restricted';
  }
  return 'Public / Gazetted';
}

function calculateDays(start: string, end: string): number {
  try {
    const s = new Date(start);
    const e = new Date(end);
    const diff = Math.max(1, Math.round((e.getTime() - s.getTime()) / (24 * 3600 * 1000)) + 1);
    return isNaN(diff) ? 1 : diff;
  } catch {
    return 1;
  }
}

export function Holidays({ flash }: { flash: (s: string) => void }) {
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Form State
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<HolidayCategory>('Public / Gazetted');
  const [newStartDate, setNewStartDate] = useState('');
  const [newEndDate, setNewEndDate] = useState('');
  type Channel = 'Portal' | 'Email' | 'WhatsApp';
  const [channels, setChannels] = useState<Channel[]>(['Portal', 'Email', 'WhatsApp']);

  const toggleChannel = (ch: Channel) => {
    if (channels.includes(ch)) {
      setChannels(channels.filter(c => c !== ch));
    } else {
      setChannels([...channels, ch]);
    }
  };

  const fetchLiveHolidays = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/holidays');
          if (res.ok) {
      const data = (await res.json()) as { holidays?: any[] };
        const today = new Date().toISOString().split('T')[0];
        const mapped: Holiday[] = (data.holidays || []).map((h: any) => {
          const days = calculateDays(h.startsOn, h.endsOn);
          const status = (h.endsOn < today ? 'Past' : 'Upcoming') as 'Upcoming' | 'Past';
          return {
            id: h.id,
            name: h.name,
            startDate: h.startsOn,
            endDate: h.endsOn,
            days,
            category: inferCategory(h.name),
            status,
          };
        });
        setHolidays(mapped);
      }
    } catch (err) {
      console.error('Failed to load holidays:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLiveHolidays();
  }, []);

  const categories = [
    { label: 'All', value: 'All' },
    { label: 'Gazetted', value: 'Public / Gazetted' },
    { label: 'Religious', value: 'Religious' },
    { label: 'Company', value: 'Company Declared' },
    { label: 'Optional', value: 'Optional / Restricted' },
  ];

  const filtered = useMemo(() => {
    return holidays.filter(h => {
      const matchesCategory = categoryFilter === 'All' || h.category === categoryFilter;
      const matchesSearch = !searchQuery || h.name.toLowerCase().includes(searchQuery.toLowerCase());
      let matchesDate = true;
      if (fromDate && h.endDate < fromDate) matchesDate = false;
      if (toDate && h.startDate > toDate) matchesDate = false;
      return matchesCategory && matchesSearch && matchesDate;
    });
  }, [holidays, categoryFilter, searchQuery, fromDate, toDate]);

  const totalHolidaysCount = filtered.length;
  const totalPaidOffDays = filtered.reduce((sum, h) => sum + h.days, 0);
  const upcomingCount = filtered.filter(h => h.status === 'Upcoming').length;

  const handleAddHoliday = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName || !newStartDate || !newEndDate) {
      flash('Please fill in all required fields.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch('/api/holidays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          startsOn: newStartDate,
          endsOn: newEndDate,
          isPaid: true,
          decidedBy: 'HR Administration',
        }),
      });

      if (res.ok) {
        // Broadcast confirmation
        const broadcastChannelsText = channels.length > 0 ? ` & broadcasted via ${channels.join(', ')}` : '';
        flash(`Holiday "${newName.trim()}" published to calendar${broadcastChannelsText}!`);
        setShowAddModal(false);
        setNewName('');
        setNewStartDate('');
        setNewEndDate('');
        await fetchLiveHolidays();
           } else {
        const err = (await res.json()) as { error?: string };
        flash(`Error: ${err.error || 'Failed to save'}`);
      }
          } catch (err) {
      flash(`Connection error: ${(err as Error).message}`);
    } finally {
      setSubmitting(false);
    }
  };
    const handleExportCalendar = () => {
    if (filtered.length === 0) {
      flash('No holidays to export for the current filter.');
      return;
    }

    const headers = ['Holiday Name', 'Start Date', 'End Date', 'Days', 'Category', 'Status'];

    const rowsHtml = filtered
      .map((h, i) => {
        const bg = i % 2 === 0 ? '#F3F1F8' : '#FFFFFF';
        const statusColor = h.status === 'Upcoming' ? '#15803D' : '#64748B';
        const cells = [
          h.name,
          h.startDate,
          h.endDate,
          String(h.days),
          h.category,
          h.status,
        ];
        return (
          '<tr style="background:' + bg + '">' +
          cells
            .map((v, idx) =>
              idx === 5
                ? '<td style="border:1px solid #E5E7EB;padding:6px 10px;color:' + statusColor + ';font-weight:bold;">' + v + '</td>'
                : '<td style="border:1px solid #E5E7EB;padding:6px 10px;">' + (v ?? '') + '</td>'
            )
            .join('') +
          '</tr>'
        );
      })
      .join('');

    const headerHtml = headers
      .map(h => '<th style="background:#382665;color:#FFFFFF;font-weight:bold;padding:8px 10px;border:1px solid #382665;text-align:left;">' + h + '</th>')
      .join('');

    const html = `
      <html xmlns:x="urn:schemas-microsoft-com:office:excel">
      <head>
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Holidays</x:Name>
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
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `Holidays_Calendar_${dateStamp}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    flash(`Exported ${filtered.length} holiday record${filtered.length === 1 ? '' : 's'}.`);
  };

  return (
    <>
      <PageHeader
        eyebrow="ORGANIZATION"
        title="Holidays"
        desc="Official gazetted holidays, religious festivals, and company-wide office closures."
      >
               <button
          type="button"
          className="secondary-btn"
          onClick={handleExportCalendar}
        >
          <Icon name="download" /> Export Calendar
        </button>
        <button
          type="button"
          className="primary-btn"
          onClick={() => setShowAddModal(true)}
        >
          <Icon name="plus" /> Declare Holiday
        </button>
      </PageHeader>

      {/* Clean KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '14px',
          marginBottom: '18px',
        }}
      >
        <div className="panel" style={{ padding: '14px 18px', borderLeft: '4px solid #382665' }}>
          <small style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
            Total Holidays
          </small>
          <div style={{ marginTop: '4px' }}>
            <span style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a' }}>
              {loading ? '—' : totalHolidaysCount}
            </span>
          </div>
        </div>

        <div className="panel" style={{ padding: '14px 18px', borderLeft: '4px solid #16a34a' }}>
          <small style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
            Paid Off Days
          </small>
          <div style={{ marginTop: '4px' }}>
            <span style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a' }}>
              {loading ? '—' : `${totalPaidOffDays} Days`}
            </span>
          </div>
        </div>

        <div className="panel" style={{ padding: '14px 18px', borderLeft: '4px solid #382665' }}>
          <small style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
            Upcoming
          </small>
          <div style={{ marginTop: '4px' }}>
            <span style={{ fontSize: '24px', fontWeight: 700, color: '#0f172a' }}>
              {loading ? '—' : upcomingCount}
            </span>
          </div>
        </div>
      </div>

      {/* Clean Filter Toolbar */}
      <section className="panel table-panel">
        <div className="table-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          {/* Category Tabs */}
          <Tabs
            tabs={categories.map(cat => ({
              key: cat.value,
              label: cat.label,
              badge: cat.value === 'All' ? holidays.length : holidays.filter(h => h.category === cat.value).length,
            }))}
            value={categoryFilter}
            onChange={setCategoryFilter}
          />

          {/* Search and Date Range Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div className="inline-search" style={{ height: '32px' }}>
              <Icon name="search" />
              <input
                placeholder="Search holiday..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ width: '150px' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '2px 6px' }}>
              <input
                type="date"
                value={fromDate}
                onChange={e => setFromDate(e.target.value)}
                style={{ border: 'none', background: 'transparent', fontSize: '11px', outline: 'none', color: '#334155' }}
              />
              <span style={{ color: '#94a3b8', fontSize: '11px' }}>–</span>
              <input
                type="date"
                value={toDate}
                onChange={e => setToDate(e.target.value)}
                style={{ border: 'none', background: 'transparent', fontSize: '11px', outline: 'none', color: '#334155' }}
              />
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                  }}
                  style={{ border: 'none', background: 'none', color: '#dc2626', fontWeight: 700, fontSize: '12px', cursor: 'pointer', padding: '0 2px' }}
                  title="Clear dates"
                >
                  ×
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Holidays Table */}
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>Holiday</th>
                <th>Date</th>
                <th>Duration</th>
                <th>Category</th>
                <th style={{ textAlign: 'right' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(h => (
                <tr key={h.id}>
                  <td>
                    <strong style={{ fontSize: '13px', color: '#0f172a' }}>{h.name}</strong>
                  </td>
                  <td>
                    <span style={{ fontSize: '12px', color: '#334155' }}>
                      {new Date(h.startDate).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                      {h.startDate !== h.endDate && (
                        <>
                          {' '}–{' '}
                          {new Date(h.endDate).toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </>
                      )}
                    </span>
                  </td>
                  <td>
                    <span
                      style={{
                        fontSize: '11px',
                        background: '#f1f5f9',
                        color: '#334155',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        fontWeight: 600,
                      }}
                    >
                      {h.days} {h.days === 1 ? 'Day' : 'Days'}
                    </span>
                  </td>
                  <td>
                    <span className="soft-tag" style={{ fontSize: '11px' }}>
                      {h.category}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <StatusBadge status={h.status} tone={h.status === 'Upcoming' ? 'brand' : 'muted'} />
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                    No holidays found matching your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add Holiday & Automated Broadcast Modal */}
      {showAddModal && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setShowAddModal(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '580px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">ORGANIZATION SETUP</p>
                <h2>Declare Holiday & Broadcast</h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowAddModal(false)}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleAddHoliday}>
              <div className="modal-body">
                <div className="form-grid">
                  <label className="field wide">
                    <span>Holiday / Closure Name *</span>
                    <input
                      required
                      placeholder="e.g. Eid-ul-Fitr Holidays (Office Closure)"
                      value={newName}
                      onChange={e => setNewName(e.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>Category *</span>
                    <select
                      value={newCategory}
                      onChange={e => setNewCategory(e.target.value as HolidayCategory)}
                    >
                      <option value="Public / Gazetted">Public / Gazetted</option>
                      <option value="Religious">Religious</option>
                      <option value="Company Declared">Company Declared</option>
                      <option value="Optional / Restricted">Optional / Restricted</option>
                    </select>
                  </label>

                  <label className="field">
                    <span>Start Date *</span>
                    <input
                      required
                      type="date"
                      value={newStartDate}
                      onChange={e => setNewStartDate(e.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>End Date *</span>
                    <input
                      required
                      type="date"
                      value={newEndDate}
                      onChange={e => setNewEndDate(e.target.value)}
                    />
                  </label>

                  {/* Multi-Channel Automated Broadcast Checkboxes */}
                  <div className="field wide" style={{ marginTop: '4px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#0f172a' }}>
                      Automated Notification Channels:
                    </span>
                    <div style={{ display: 'flex', gap: '12px', marginTop: '6px', flexWrap: 'wrap' }}>
                      {(['Portal', 'Email', 'WhatsApp'] as const).map(ch => (
                        <label
                          key={ch}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            cursor: 'pointer',
                            fontSize: '11.5px',
                            background: channels.includes(ch) ? '#f3f1f8' : '#f8fafc',
                            border: channels.includes(ch) ? '1px solid #382665' : '1px solid #e2e8f0',
                            padding: '5px 10px',
                            borderRadius: '6px',
                            color: channels.includes(ch) ? '#382665' : '#64748b',
                            fontWeight: channels.includes(ch) ? 700 : 500,
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={channels.includes(ch)}
                            onChange={() => toggleChannel(ch)}
                          />
                          <span>
                            <Icon name={ch === 'Portal' ? 'monitor' : ch === 'Email' ? 'mail' : 'phone'} />{' '}
                            {ch === 'Portal' ? 'Website Portal' : ch === 'Email' ? 'Business Email' : 'WhatsApp'}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setShowAddModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="primary-btn" disabled={submitting}>
                  {submitting ? 'Publishing & Broadcasting...' : 'Publish & Broadcast'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
