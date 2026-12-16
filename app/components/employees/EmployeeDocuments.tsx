'use client';

import { useEffect, useRef, useState } from 'react';
import { DOC_KINDS, MAX_DOC_LABEL, tooLargeFiles, type EmployeeDoc } from '@/app/lib/employees/document-kinds';
import { Icon, StatusBadge, useConfirm } from '@/app/components/common/ui-kit';

const fileUrl = (key: string, download = false) =>
  `/api/employees/documents?key=${encodeURIComponent(key)}${download ? '&download=1' : ''}`;

/**
 * Employee documents (admin side).
 * - editable=true (Edit Profile): every document type listed; upload, replace, delete. Saves immediately.
 * - editable=false (Profile window): choose a document type from a dropdown, then view / download it.
 * "Employee access" turns on show/hide for the Employee Portal (single or several at once).
 */
export function EmployeeDocuments({ employeeId, editable = false }: { employeeId: number; editable?: boolean }) {
  const [docs, setDocs] = useState<EmployeeDoc[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [access, setAccess] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [kindView, setKindView] = useState<string>('');
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [confirm, confirmNode] = useConfirm();
  const togglePick = (id: number) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const load = async () => {
    try {
      const res = await fetch(`/api/employees/files?employeeId=${employeeId}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { documents?: EmployeeDoc[]; error?: string };
      if (!res.ok) { setError(data.error || `Could not load documents (HTTP ${res.status}).`); setDocs([]); return; }
      setDocs(data.documents || []);
    } catch {
      setError('Could not load documents.');
      setDocs([]);
    }
  };
  useEffect(() => { setDocs(null); setError(''); load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [employeeId]);

  const call = async (key: string, send: () => Promise<Response>) => {
    setBusy(key);
    setError('');
    try {
      const res = await send();
      const data = (await res.json().catch(() => ({}))) as { documents?: EmployeeDoc[]; error?: string };
      if (!res.ok) { setError(data.error || `Request failed (HTTP ${res.status}).`); return; }
      if (Array.isArray(data.documents)) setDocs(data.documents); else await load();
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy('');
    }
  };

  const upload = (kind: string, files: FileList | null) => {
    if (!files?.length) return;
    const big = tooLargeFiles(Array.from(files));
    if (big.length) {
      setError(`Not added: ${big.join(', ')} ${big.length === 1 ? 'is' : 'are'} over ${MAX_DOC_LABEL}. Each file must be ${MAX_DOC_LABEL} or less.`);
      return;
    }
    const fd = new FormData();
    fd.append('employeeId', String(employeeId));
    fd.append('kind', kind);
    Array.from(files).forEach(f => fd.append('file', f));
    call(`up-${kind}`, () => fetch('/api/employees/files', { method: 'POST', body: fd }));
  };
  const setVisible = (body: { id?: number; ids?: number[]; employeeId?: number; visible: boolean }, key: string) =>
    call(key, () => fetch('/api/employees/files', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  const verifyDoc = (id: number, verificationStatus: 'verified' | 'rejected', rejectionReason?: string) =>
    call(`ver-${id}`, () => fetch('/api/employees/files', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, verificationStatus, rejectionReason }),
    }));
  const remove = async (d: EmployeeDoc) => {
    if (!(await confirm({ title: 'Delete document?', message: `"${d.fileName}" will be removed.`, confirmLabel: 'Delete', danger: true }))) return;
    call(`del-${d.id}`, () => fetch(`/api/employees/files?id=${d.id}`, { method: 'DELETE' }));
  };

  const list = docs || [];
  const shownCount = list.filter(d => d.visible).length;
  const allPicked = list.length > 0 && list.every(d => picked.has(d.id));
  const applyPicked = async (visible: boolean) => {
    await setVisible({ employeeId, ids: Array.from(picked), visible }, 'picked');
    setPicked(new Set());
  };

  // Read-only view: one document type at a time, chosen from a dropdown.
  const kindsWithFiles = DOC_KINDS.filter(k => list.some(d => d.kind === k.kind));
  const currentKind = !editable ? (kindView || kindsWithFiles[0]?.kind || '') : '';
  const kindsToShow = editable ? DOC_KINDS : DOC_KINDS.filter(k => k.kind === currentKind);

  const verificationBadge = (d: EmployeeDoc) => {
    if (d.verificationStatus === 'verified') {
      return <StatusBadge status="verified" label="Verified" />;
    }
    if (d.verificationStatus === 'rejected') {
      return <StatusBadge status="rejected" label="Rejected" />;
    }
    return <StatusBadge status="pending" label="Pending" />;
  };

  const fileRow = (d: EmployeeDoc) => (
    <div key={d.id} style={{ marginTop: 6 }}>
      <div className="doc-file-row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {access && <input type="checkbox" aria-label={`Select ${d.fileName}`} checked={picked.has(d.id)} onChange={() => togglePick(d.id)} />}
        <Icon name="file" />
        <span style={{ color: '#334155', fontSize: 12.5, flex: 1, minWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={d.fileName}>
          {d.fileName}
        </span>
        {verificationBadge(d)}
        {access ? (
          <button type="button" className="secondary-btn btn-sm" disabled={!!busy}
            onClick={() => setVisible({ id: d.id, visible: !d.visible }, `vis-${d.id}`)}
            title={d.visible ? 'Employee can see this. Click to hide.' : 'Hidden from employee. Click to show.'}>
            <Icon name={d.visible ? 'eye' : 'eyeOff'} />{busy === `vis-${d.id}` ? '…' : d.visible ? 'Shown' : 'Hidden'}
          </button>
        ) : (
          <StatusBadge status={d.visible ? 'shown' : 'hidden'} label={d.visible ? 'Shown to employee' : 'Hidden'} />
        )}
        <button type="button" className="secondary-btn btn-sm" onClick={() => window.open(fileUrl(d.fileKey), '_blank')}><Icon name="eye" />View</button>
        <button type="button" className="secondary-btn btn-sm" aria-label="Download" onClick={() => window.open(fileUrl(d.fileKey, true), '_blank')}><Icon name="download" /></button>
        {editable && d.verificationStatus !== 'verified' && (
          <button type="button" className="primary-btn btn-sm" disabled={!!busy}
            onClick={() => { setRejectingId(null); void verifyDoc(d.id, 'verified'); }}>
            {busy === `ver-${d.id}` ? '…' : 'Verify'}
          </button>
        )}
        {editable && d.verificationStatus !== 'rejected' && (
          <button type="button" className="secondary-btn btn-sm" style={{ color: '#dc2626', borderColor: '#fecaca' }} disabled={!!busy}
            onClick={() => { setRejectingId(rejectingId === d.id ? null : d.id); setRejectReason(d.rejectionReason || ''); }}>
            Reject
          </button>
        )}
        {editable && (
          <button type="button" className="danger-btn outline btn-sm" disabled={!!busy} aria-label="Delete" onClick={() => remove(d)}>
            {busy === `del-${d.id}` ? '…' : <Icon name="trash" />}
          </button>
        )}
      </div>
      {d.verificationStatus === 'rejected' && d.rejectionReason && (
        <div style={{ marginTop: 4, fontSize: 11.5, color: '#b91c1c', paddingLeft: 24 }}>
          Reason: {d.rejectionReason}
        </div>
      )}
      {editable && rejectingId === d.id && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, paddingLeft: 24 }}>
          <input
            type="text"
            placeholder="Reason for rejection (shown to employee)…"
            value={rejectReason}
            onChange={e => setRejectReason(e.target.value)}
            style={{ flex: 1, height: 32, borderRadius: 6, border: '1px solid #fecaca', padding: '0 8px', fontSize: 12 }}
          />
          <button type="button" className="danger-btn btn-sm" disabled={!!busy}
            onClick={async () => { await verifyDoc(d.id, 'rejected', rejectReason); setRejectingId(null); setRejectReason(''); }}>
            Confirm reject
          </button>
          <button type="button" className="secondary-btn btn-sm" onClick={() => { setRejectingId(null); setRejectReason(''); }}>Cancel</button>
        </div>
      )}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: '#64748b' }}>
          {docs === null ? 'Loading…' : `${list.length} file${list.length === 1 ? '' : 's'} · ${shownCount} shown to employee`}
          {editable && ` · max ${MAX_DOC_LABEL} per file`}
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {access && list.length > 0 && (
            <>
              <label className="secondary-btn btn-sm" style={{ gap: 6 }}>
                <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(list.map(d => d.id)))} />
                Select all
              </label>
              <button type="button" className="secondary-btn btn-sm" disabled={!!busy || picked.size === 0} onClick={() => applyPicked(true)}>
                <Icon name="eye" />{busy === 'picked' ? '…' : `Show (${picked.size})`}
              </button>
              <button type="button" className="secondary-btn btn-sm" disabled={!!busy || picked.size === 0} onClick={() => applyPicked(false)}>
                <Icon name="eyeOff" />{`Hide (${picked.size})`}
              </button>
            </>
          )}
          <button type="button" className={access ? 'primary-btn btn-sm' : 'secondary-btn btn-sm'}
            onClick={() => { setAccess(a => !a); setPicked(new Set()); }}>
            {access ? <><Icon name="check" />Done</> : <><Icon name="users" />Employee access</>}
          </button>
        </div>
      </div>

      {error && <div style={{ fontSize: 12, color: '#b91c1c' }}>{error}</div>}

      {!editable && docs !== null && (
        kindsWithFiles.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 18, border: '1px dashed #cbd5e1', borderRadius: 10, color: '#64748b', fontSize: 13 }}>
            No documents uploaded yet.
          </div>
        ) : (
          <label className="field" style={{ maxWidth: 360 }}>
            <span>Document</span>
            <select value={currentKind} onChange={e => setKindView(e.target.value)}>
              {kindsWithFiles.map(k => (
                <option key={k.kind} value={k.kind}>
                  {k.label} ({list.filter(d => d.kind === k.kind).length})
                </option>
              ))}
            </select>
          </label>
        )
      )}

      {kindsToShow.map(k => {
        const items = list.filter(d => d.kind === k.kind);
        return (
          <div key={k.kind} className="doc-item-row" style={{ alignItems: 'flex-start', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 12.5 }}>
                {k.label}
                {k.multi && <span style={{ color: '#64748b', fontWeight: 500 }}> (multiple)</span>}
              </strong>
              {items.length === 0 ? <div><small style={{ color: '#94a3b8' }}>Not uploaded</small></div> : items.map(fileRow)}
            </div>
            {editable && (
              <>
                <input type="file" multiple={k.multi} style={{ display: 'none' }}
                  ref={el => { inputs.current[k.kind] = el; }}
                  onChange={e => { upload(k.kind, e.target.files); e.target.value = ''; }} />
                <button type="button" className="secondary-btn btn-sm" disabled={!!busy} onClick={() => inputs.current[k.kind]?.click()}>
                  <Icon name={k.multi ? 'plus' : 'upload'} />
                  {busy === `up-${k.kind}` ? 'Uploading…' : k.multi ? 'Add' : items.length ? 'Replace' : 'Upload'}
                </button>
              </>
            )}
          </div>
        );
      })}
      {confirmNode}
    </div>
  );
}
