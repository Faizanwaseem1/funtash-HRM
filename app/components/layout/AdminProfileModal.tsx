'use client';

import type React from 'react';
import { SidebarAvatar } from './SidebarAvatar';

export function AdminProfileModal({
  open,
  onClose,
  name,
  email,
  logoUrl,
  isSuper,
  accessRoleName,
  designationLabel,
  companyLabel,
  companyAddress,
  accessLabel,
  cardStyle,
  cardLabelStyle,
  cardValueStyle,
  onNavigateUsersAccess,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  email: string;
  logoUrl?: string | null;
  isSuper: boolean;
  accessRoleName?: string | null;
  designationLabel: string;
  companyLabel: string;
  companyAddress?: string | null;
  accessLabel: string;
  cardStyle: React.CSSProperties;
  cardLabelStyle: React.CSSProperties;
  cardValueStyle: React.CSSProperties;
  onNavigateUsersAccess: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <SidebarAvatar name={name} logoUrl={logoUrl} size={42} />
            <div style={{ minWidth: 0 }}>
              <p className="eyebrow">{isSuper ? 'SUPER ADMINISTRATOR' : (accessRoleName || 'Company admin').toUpperCase()}</p>
              <h2 style={{ margin: 0, wordBreak: 'break-word' }}>{name}</h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                {designationLabel} · {companyLabel}
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div style={cardStyle}>
              <span style={cardLabelStyle}>Designation</span>
              <span style={cardValueStyle}>{designationLabel}</span>
            </div>
            <div style={cardStyle}>
              <span style={cardLabelStyle}>Login email</span>
              <span style={cardValueStyle}>{email}</span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: companyAddress ? '1fr 1fr' : '1fr', gap: '10px' }}>
            <div style={cardStyle}>
              <span style={cardLabelStyle}>Assigned organization</span>
              <span style={cardValueStyle}>{companyLabel}</span>
            </div>
            {companyAddress && (
              <div style={cardStyle}>
                <span style={cardLabelStyle}>Company address</span>
                <span style={cardValueStyle}>{companyAddress}</span>
              </div>
            )}
          </div>

          <div style={cardStyle}>
            <span style={{ ...cardLabelStyle, fontWeight: 600 }}>Access level</span>
            <span style={{ ...cardValueStyle, fontSize: '12.5px' }}>{accessLabel}</span>
          </div>

          <p style={{ margin: 0, fontSize: '11.5px', color: '#64748b' }}>
            Name, designation, company and role are set by the super admin on the Users &amp; Access page.
          </p>
        </div>

        <div className="modal-footer">
          {isSuper && (
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                onClose();
                onNavigateUsersAccess();
              }}
            >
              Edit in Users &amp; Access
            </button>
          )}
          <button type="button" className="secondary-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
