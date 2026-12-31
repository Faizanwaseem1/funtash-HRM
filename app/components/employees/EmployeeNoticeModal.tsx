'use client';

import { useEffect, useState } from 'react';
import { Employee } from '@/app/types/hrm';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Icon, StatusBadge } from '@/app/components/common/ui-kit';

type NoticeType = 'appreciation' | 'warning';

interface EmployeeNoticeItem {
  id: number;
  employeeId: number;
  noticeType: NoticeType;
  subject: string;
  message: string;
  issuedByName: string;
  emailSent: boolean;
  emailError: string | null;
  createdAt: number;
}

const fieldInputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  border: '1px solid #cbd5e1',
  borderRadius: 9,
  background: '#ffffff',
  padding: '10px 12px',
  fontSize: 13.5,
  color: '#0f172a',
  outline: 'none',
  fontFamily: 'inherit',
  lineHeight: 1.45,
};

export function EmployeeNoticeModal({
  employee,
  onClose,
  onNoticeSent,
}: {
  employee: Employee;
  onClose: () => void;
  onNoticeSent?: () => void;
}) {
  const empId = Number((employee as unknown as { dbId?: number }).dbId || employee.id);
  const [noticeType, setNoticeType] = useState<NoticeType>('appreciation');
  const [notices, setNotices] = useState<EmployeeNoticeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    if (!Number.isFinite(empId) || empId <= 0) {
      Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }
    apiFetch(`/api/employees/notices?employeeId=${empId}`)
      .then(res => (res.ok ? (res.json() as Promise<{ notices?: EmployeeNoticeItem[] }>) : { notices: [] }))
      .then(data => {
        if (active && Array.isArray(data.notices)) {
          setNotices(data.notices);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [empId]);

  const appreciationCount = notices.filter(n => n.noticeType === 'appreciation').length;
  const warningCount = notices.filter(n => n.noticeType === 'warning').length;
  const filtered = notices.filter(n => n.noticeType === noticeType);
  const isAppreciation = noticeType === 'appreciation';
  const accentColor = isAppreciation ? '#059669' : '#dc2626';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const trimmedSubject = subject.trim();
    const trimmedMessage = message.trim();
    if (!trimmedSubject || !trimmedMessage) {
      setFeedback({ tone: 'error', text: 'Please enter both a subject and a message.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/employees/notices', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: empId,
          noticeType,
          subject: trimmedSubject,
          message: trimmedMessage,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        notice?: EmployeeNoticeItem;
      };
      if (!res.ok || !data.notice) {
        setFeedback({ tone: 'error', text: data.error || 'Failed to send notice.' });
        return;
      }
      setNotices(prev => [data.notice!, ...prev]);
      setSubject('');
      setMessage('');
      const emailNote = data.notice.emailSent
        ? 'In-app notification and email delivered.'
        : 'In-app notification saved (email not sent — check company email settings).';
      setFeedback({
        tone: 'success',
        text: `${isAppreciation ? 'Appreciation' : 'Warning'} notice sent. ${emailNote}`,
      });
      onNoticeSent?.();
    } catch {
      setFeedback({ tone: 'error', text: 'Network error while sending notice.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" style={{ zIndex: 90 }} onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Notices for ${employee.name}`}
        style={{
          width: 'min(740px, 95vw)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
        onClick={ev => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header" style={{ alignItems: 'center', background: '#ffffff' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: isAppreciation ? '#ecfdf5' : '#fef2f2',
                color: accentColor,
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
                border: `1px solid ${isAppreciation ? '#a7f3d0' : '#fecaca'}`,
              }}
            >
              <Icon name={isAppreciation ? 'check' : 'alert'} size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <span
                style={{
                  display: 'block',
                  fontSize: 10.5,
                  fontWeight: 700,
                  letterSpacing: '0.07em',
                  textTransform: 'uppercase',
                  color: '#64748b',
                }}
              >
                HR Notice Management
              </span>
              <h2 style={{ margin: '2px 0 0', fontSize: 18, fontWeight: 700, color: '#0f172a' }}>
                Employee Notice
              </h2>
              <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#64748b' }}>
                {employee.name}
                {employee.id ? ` (${employee.id})` : ''}
                {employee.department || employee.designation
                  ? ` · ${employee.department || employee.designation}`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            ×
          </button>
        </div>

        {/* Scrollable Body */}
        <div
          className="modal-body"
          style={{
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
            background: '#f8fafc',
          }}
        >
          {/* Notice Type Selector */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: 12,
            }}
          >
            <button
              type="button"
              onClick={() => {
                setNoticeType('appreciation');
                setFeedback(null);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '12px 16px',
                borderRadius: 11,
                border: isAppreciation ? '2px solid #059669' : '1px solid #e2e8f0',
                background: isAppreciation ? '#ecfdf5' : '#ffffff',
                color: isAppreciation ? '#065f46' : '#334155',
                fontWeight: 600,
                fontSize: 13.5,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: isAppreciation ? '0 2px 8px rgba(5, 150, 105, 0.12)' : 'none',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Icon name="check" size={16} />
                Appreciation
              </span>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: isAppreciation ? '#d1fae5' : '#f1f5f9',
                  color: isAppreciation ? '#065f46' : '#475569',
                }}
              >
                {appreciationCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setNoticeType('warning');
                setFeedback(null);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '12px 16px',
                borderRadius: 11,
                border: !isAppreciation ? '2px solid #dc2626' : '1px solid #e2e8f0',
                background: !isAppreciation ? '#fef2f2' : '#ffffff',
                color: !isAppreciation ? '#991b1b' : '#334155',
                fontWeight: 600,
                fontSize: 13.5,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: !isAppreciation ? '0 2px 8px rgba(220, 38, 38, 0.12)' : 'none',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Icon name="alert" size={16} />
                Warning
              </span>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: !isAppreciation ? '#fee2e2' : '#f1f5f9',
                  color: !isAppreciation ? '#991b1b' : '#475569',
                }}
              >
                {warningCount}
              </span>
            </button>
          </div>

          {/* Compose Form Card */}
          <form
            id="employee-notice-form"
            onSubmit={handleSubmit}
            style={{
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingBottom: 10,
                borderBottom: '1px solid #f1f5f9',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: '#0f172a' }}>
                  New {isAppreciation ? 'Appreciation' : 'Warning'} Message
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                  Delivered to the employee&apos;s HRM portal and registered email address.
                </p>
              </div>
              <StatusBadge
                status={isAppreciation ? 'Appreciation' : 'Warning'}
                tone={isAppreciation ? 'good' : 'bad'}
              />
            </div>

            {feedback && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 9,
                  fontSize: 13,
                  lineHeight: 1.45,
                  background: feedback.tone === 'success' ? '#ecfdf5' : '#fef2f2',
                  color: feedback.tone === 'success' ? '#065f46' : '#991b1b',
                  border: `1px solid ${feedback.tone === 'success' ? '#a7f3d0' : '#fecaca'}`,
                }}
              >
                {feedback.text}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label
                htmlFor="notice-subject"
                style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}
              >
                Subject <span style={{ color: '#dc2626' }}>*</span>
              </label>
              <input
                id="notice-subject"
                type="text"
                value={subject}
                onChange={e => setSubject(e.target.value)}
                placeholder={
                  isAppreciation
                    ? 'e.g., Outstanding Performance on Q4 Delivery'
                    : 'e.g., Formal Warning Regarding Attendance Policy'
                }
                maxLength={255}
                required
                style={{ ...fieldInputStyle, height: 40 }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label
                htmlFor="notice-message"
                style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}
              >
                Message <span style={{ color: '#dc2626' }}>*</span>
              </label>
              <textarea
                id="notice-message"
                rows={4}
                value={message}
                onChange={e => setMessage(e.target.value)}
                placeholder={
                  isAppreciation
                    ? 'Write a clear appreciation message highlighting the employee’s contribution...'
                    : 'Describe the concern, policy expectation, and required next steps clearly...'
                }
                required
                style={{ ...fieldInputStyle, minHeight: 104, resize: 'vertical' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
              <button
                type="submit"
                className="primary-btn"
                disabled={submitting}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 18px',
                  fontSize: 13.5,
                  fontWeight: 600,
                  borderRadius: 9,
                  background: accentColor,
                  borderColor: accentColor,
                }}
              >
                <Icon name="mail" size={15} />
                {submitting
                  ? 'Sending Notice...'
                  : `Send ${isAppreciation ? 'Appreciation' : 'Warning'} Notice`}
              </button>
            </div>
          </form>

          {/* Notice History */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 14, color: '#0f172a' }}>
                Previous {isAppreciation ? 'Appreciation' : 'Warning'} History
              </strong>
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 500 }}>
                {filtered.length} record{filtered.length === 1 ? '' : 's'}
              </span>
            </div>

            {loading ? (
              <div
                style={{
                  padding: 24,
                  textAlign: 'center',
                  color: '#64748b',
                  fontSize: 13,
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                }}
              >
                Loading notice history...
              </div>
            ) : filtered.length === 0 ? (
              <div
                style={{
                  padding: '24px 16px',
                  textAlign: 'center',
                  color: '#64748b',
                  fontSize: 13,
                  background: '#ffffff',
                  border: '1px dashed #cbd5e1',
                  borderRadius: 10,
                }}
              >
                No previous {noticeType} notices recorded for {employee.name}.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {filtered.map(item => (
                  <div
                    key={item.id}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderLeft: `4px solid ${item.noticeType === 'appreciation' ? '#059669' : '#dc2626'}`,
                      borderRadius: 10,
                      padding: '13px 15px',
                      background: '#ffffff',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 14, color: '#0f172a' }}>
                        {item.subject}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <StatusBadge
                          status={item.noticeType === 'appreciation' ? 'Appreciation' : 'Warning'}
                          tone={item.noticeType === 'appreciation' ? 'good' : 'bad'}
                        />
                        <StatusBadge
                          status={item.emailSent ? 'Email Sent' : 'In-App Only'}
                          tone={item.emailSent ? 'brand' : 'muted'}
                        />
                      </div>
                    </div>
                    <p
                      style={{
                        margin: '8px 0',
                        fontSize: 13,
                        lineHeight: 1.55,
                        color: '#334155',
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {item.message}
                    </p>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: '#64748b',
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <span>Issued by {item.issuedByName}</span>
                      <span>
                        {new Date(item.createdAt).toLocaleString('en-GB', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="modal-footer" style={{ background: '#ffffff' }}>
          <button type="button" className="secondary-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
