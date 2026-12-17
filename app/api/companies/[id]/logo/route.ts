import { NextResponse } from 'next/server';
import { fetchFileResponse, saveFile } from '@/app/lib/fileStorage';
import { canEditCompany, companyRuntime as rt, forbid, requireCompanyUser } from '@/app/lib/companies/store';

type Context = { params: Promise<{ id: string }> };

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/x-png', 'image/webp', 'image/svg+xml']);
const EXT_RE = /\.(png|jpe?g|webp|svg)$/i;

/** GET /api/companies/:id/logo — the uploaded logo image (public, so it also works in printed payslips). */
export async function GET(_request: Request, { params }: Context) {
  const id = Number((await params).id);
  const row = await rt.DB.prepare('SELECT logo_file FROM companies WHERE id = ?').bind(id).first<{ logo_file: string | null }>();
  if (!row?.logo_file) return NextResponse.json({ error: 'No uploaded logo.' }, { status: 404 });
  const res = await fetchFileResponse(row.logo_file, false);
  if (!res) return NextResponse.json({ error: 'Logo file is missing from storage.' }, { status: 404 });
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'public, max-age=86400');
  headers.set('X-Content-Type-Options', 'nosniff');
  if ((headers.get('Content-Type') || '').includes('svg')) headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  return new Response(res.body, { status: 200, headers });
}

/** POST /api/companies/:id/logo (multipart, field "logo") — upload a new logo. PNG/JPG/WebP/SVG, max 2 MB. */
export async function POST(request: Request, { params }: Context) {
  try {
    const guard = await requireCompanyUser(request);
    if (!guard.ok) return guard.response;
    const id = Number((await params).id);
    if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid company.' }, { status: 400 });
    if (!canEditCompany(guard.ctx.user, id)) return forbid();

    const company = await rt.DB.prepare('SELECT id FROM companies WHERE id = ?').bind(id).first();
    if (!company) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });

    let file: File | null = null;
    try {
      const fd = await request.formData();
      const f = fd.get('logo');
      file = f instanceof File ? f : null;
    } catch {
      return NextResponse.json({ error: 'Expected a file upload.' }, { status: 400 });
    }
    if (!file || !file.size) return NextResponse.json({ error: 'Choose an image to upload.' }, { status: 400 });
    if (!TYPES.has(file.type) && !( !file.type && EXT_RE.test(file.name || '') )) {
      return NextResponse.json({ error: 'Use a PNG, JPG, WebP or SVG image.' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The image is larger than 2 MB. Please use a smaller file.' }, { status: 400 });

    const key = await saveFile(file, `company-${id}-logo`);
    if (!key || key.startsWith('[too-large]') || (!key.startsWith('data:') && !key.startsWith('d1:') && !key.includes('company-'))) {
      return NextResponse.json({ error: 'The logo could not be stored. File storage is not available.' }, { status: 503 });
    }
    const version = Date.now();
    const logoUrl = `/api/companies/${id}/logo?v=${version}`;
    await rt.DB.prepare('UPDATE companies SET logo_file = ?, logo_url = ?, updated_by = ?, updated_at = ? WHERE id = ?')
      .bind(key, logoUrl, guard.ctx.user.email, version, id).run();
    return NextResponse.json({ success: true, logoUrl });
  } catch (err) {
    console.error('[POST /api/companies/[id]/logo]', err);
    return NextResponse.json({ error: 'Upload failed: ' + ((err as Error)?.message || 'could not save logo.') }, { status: 500 });
  }
}

/** DELETE /api/companies/:id/logo — remove the logo (initials are shown instead). */
export async function DELETE(request: Request, { params }: Context) {
  const guard = await requireCompanyUser(request);
  if (!guard.ok) return guard.response;
  const id = Number((await params).id);
  if (!canEditCompany(guard.ctx.user, id)) return forbid();
  await rt.DB.prepare('UPDATE companies SET logo_file = NULL, logo_url = NULL, updated_by = ?, updated_at = ? WHERE id = ?')
    .bind(guard.ctx.user.email, Date.now(), id).run();
  return NextResponse.json({ success: true });
}
