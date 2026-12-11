'use client';

import { useRef, useState } from 'react';

/** Crops the image to a centred square and shrinks it to 320×320 JPEG (~20–40 KB). */
export async function photoToDataUrl(file: File, size = 320): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('This file is not a readable image.'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Round profile-photo picker.
 * value: current image (data URL or /api/employees/photo URL) or ''.
 * onChange: new data URL, or '' when removed.
 */
export function PhotoPicker({ value, initials = '', onChange }: { value: string; initials?: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const btn: React.CSSProperties = {
    border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', borderRadius: 6,
    padding: '5px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, gridColumn: '1 / -1' }}>
      <div style={{
        width: 84, height: 84, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: '#e0e7ff',
        border: '2px solid #c7d2fe', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#3730a3', fontWeight: 800, fontSize: 24,
      }}>
        {value ? <img src={value} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (initials || '👤')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <strong style={{ fontSize: 13 }}>Profile photo</strong>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" style={btn} onClick={() => input.current?.click()}>{value ? '↻ Change photo' : '＋ Upload photo'}</button>
          {value && (
            <button type="button" style={{ ...btn, borderColor: '#fecaca', background: '#fef2f2', color: '#dc2626' }} onClick={() => onChange('')}>
              ✕ Remove
            </button>
          )}
        </div>
        <small style={{ color: error ? '#dc2626' : '#64748b', fontSize: 11 }}>{error || 'JPG or PNG. It is cropped to a square automatically.'}</small>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: 'none' }}
        onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (f.size > 15 * 1024 * 1024) return setError('Image is too large (max 15 MB).');
          try {
            setError('');
            onChange(await photoToDataUrl(f));
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      />
    </div>
  );
}

/** Avatar circle: photo if there is one, otherwise the coloured initials badge. */
export function EmployeeAvatar({ photoUrl, initials, tone = 'blue', size = 38 }: { photoUrl?: string; initials: string; tone?: string; size?: number }) {
  return (
    <span
      className={`activity-avatar ${tone}`}
      style={{ width: size, height: size, fontSize: Math.round(size / 3.2), flexShrink: 0, overflow: 'hidden', padding: 0 }}
    >
      {photoUrl ? <img src={photoUrl} alt={initials} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}
    </span>
  );
}
