'use client';

import { ReactNode } from 'react';

export function NavButton({
  item,
  icon,
  active,
  onClick,
  badge,
}: {
  item: string;
  icon: string;
  active: string;
  onClick: (item: string) => void;
  badge?: string;
}) {
  return (
    <button
      type="button"
      className={active === item ? 'nav-item active' : 'nav-item'}
      onClick={() => onClick(item)}
    >
      <span className="nav-glyph">{icon}</span>
      {item}
      {badge && <span className="nav-badge">{badge}</span>}
    </button>
  );
}

export function PageHeader({
  eyebrow,
  title,
  desc,
  children,
}: {
  eyebrow: string;
  title: string;
  desc: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{desc}</p>
      </div>
      {children && <div className="heading-actions">{children}</div>}
    </div>
  );
}

export function Metric({
  icon,
  title,
  value,
  trend,
  tone,
  warning = false,
}: {
  icon: ReactNode;
  title: string;
  value: string;
  trend?: string;
  tone: string;
  warning?: boolean;
}) {
  return (
    <article className="metric-card">
      <span className={`metric-icon ${tone}`}>{icon}</span>
      <div>
        <p>{title}</p>
        <strong>{value}</strong>
        {trend ? (
          <small className={warning ? 'warn' : ''}>
            {trend}
          </small>
        ) : null}
      </div>
    </article>
  );
}

export function Legend({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <div className="legend-row">
      <span className={`legend-dot ${color}`} />
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function Action({
  icon,
  color,
  title,
  desc,
  meta,
  onClick,
}: {
  icon: ReactNode;
  color: string;
  title: string;
  desc: string;
  meta: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="action-row" onClick={onClick}>
      <span className={`action-icon ${color}`}>{icon}</span>
      <div>
        <strong>{title}</strong>
        <small>{desc}</small>
      </div>
      <span className="action-meta">{meta} ›</span>
    </button>
  );
}

export function Activity({
  initials,
  tone,
  text,
  time,
  tag,
}: {
  initials: string;
  tone: string;
  text: ReactNode;
  time: string;
  tag: string;
}) {
  return (
    <div className="activity-row">
      <span className={`activity-avatar ${tone}`}>{initials}</span>
      <div>
        <p>{text}</p>
        <small>{time}</small>
      </div>
      <span className="activity-tag">{tag}</span>
    </div>
  );
}

export function Summary({
  label,
  value,
  note,
  good = false,
}: {
  label: string;
  value: string;
  note?: string;
  good?: boolean;
}) {
  return (
    <div>
      <p>{label}</p>
      <strong>{value}</strong>
      {note ? <small className={good ? 'positive' : ''}>{note}</small> : null}
    </div>
  );
}



export type NotificationItem = {
  id: string | number;
  icon: ReactNode;
  color?: 'amber' | 'violet' | 'red' | 'blue' | 'green';
  title: string;
  desc: string;
  meta?: string;
  onClick?: () => void;
};

export function NotificationPanel({
  items = [],
  onClose,
  onClearAll,
}: {
  items?: NotificationItem[];
  onClose: () => void;
  onClearAll?: () => void;
}) {
  return (
    <div id="notifications-panel" className="notifications-panel">
      <div className="panel-header">
        <div>
          <h2>Notifications</h2>
          <p>{items.length === 0 ? 'No unread notifications' : `${items.length} live update${items.length === 1 ? '' : 's'}`}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close notifications">
          ×
        </button>
      </div>

      {items.length === 0 ? (
        <div style={{ padding: '36px 16px', textAlign: 'center', color: '#64748b' }}>
          <div style={{ fontSize: '26px', marginBottom: '8px' }}>✓</div>
          <strong style={{ fontSize: '13.5px', color: '#0f172a', display: 'block', marginBottom: '4px' }}>All caught up!</strong>
          <span style={{ fontSize: '11.5px', color: '#64748b' }}>No pending alerts or messages at this time.</span>
        </div>
      ) : (
        <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
          {items.map(item => (
            <Action
              key={item.id}
              icon={item.icon}
              color={item.color || 'blue'}
              title={item.title}
              desc={item.desc}
              meta={item.meta || 'Now'}
              onClick={() => {
                if (item.onClick) item.onClick();
                onClose();
              }}
            />
          ))}
        </div>
      )}

      {items.length > 0 && onClearAll && (
        <button type="button" className="all-actions" onClick={onClearAll}>
          Clear notifications
        </button>
      )}
    </div>
  );
}
