/**
 * Turns a full HTML page (e.g. the payslip) into a real PDF file and downloads it — no print dialog,
 * so the printer's orientation can never rotate it.
 *
 *  1. The HTML is rendered in an invisible iframe at its designed width.
 *  2. Fonts and images are awaited, then the chosen element is captured at 3x resolution (sharp text).
 *  3. The capture is placed on upright A4 portrait pages, scaled to the page width
 *     (long content continues on the next page).
 *
 * Browser only. Uses jspdf + html2canvas (html2canvas ships with jspdf).
 */
export async function downloadHtmlAsPdf(opts: {
  html: string;
  /** CSS selector of the element to capture, e.g. '.luxury-card'. Defaults to <body>. */
  selector?: string;
  /** Width (px) the page is rendered at. Use the design width of the element. */
  renderWidth?: number;
  fileName: string;
  /** Page margin in mm. */
  marginMm?: number;
}) {
  const { html, selector, renderWidth = 1000, fileName, marginMm = 10 } = opts;

  const [{ jsPDF }, html2canvasMod] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const html2canvas = (html2canvasMod as unknown as { default: typeof import('html2canvas').default }).default;

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, {
    position: 'fixed', left: '-12000px', top: '0', width: `${renderWidth}px`, height: '1400px', border: '0', opacity: '0', pointerEvents: 'none',
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(frame);

  try {
    const doc = frame.contentDocument || frame.contentWindow?.document;
    if (!doc) throw new Error('Could not prepare the document.');
    doc.open();
    doc.write(html);
    doc.close();

    // Wait for the page, its web fonts and its images (logo) — with a time limit so a slow logo can't hang it.
    await new Promise<void>(resolve => {
      if (doc.readyState === 'complete') resolve();
      else frame.addEventListener('load', () => resolve(), { once: true });
      setTimeout(resolve, 4000);
    });
    await Promise.race([
      (async () => {
        try { await doc.fonts?.ready; } catch { /* ignore */ }
        await Promise.all(
          Array.from(doc.images).map(img =>
            img.complete ? Promise.resolve() : new Promise<void>(r => { img.onload = () => r(); img.onerror = () => r(); }),
          ),
        );
      })(),
      new Promise(r => setTimeout(r, 5000)),
    ]);

    const target = (selector ? doc.querySelector(selector) : doc.body) as HTMLElement | null;
    if (!target) throw new Error('Nothing to export.');
    // Let the iframe grow to the full content height so nothing is cut off.
    frame.style.height = `${Math.max(1400, doc.documentElement.scrollHeight + 40)}px`;

    const canvas = await html2canvas(target, {
      scale: 3,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: renderWidth,
    });

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const usableW = pageW - marginMm * 2;
    const usableH = pageH - marginMm * 2;
    const mmPerPx = usableW / canvas.width;
    const pageSlicePx = Math.floor(usableH / mmPerPx);

    if (canvas.height <= pageSlicePx) {
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', marginMm, marginMm, usableW, canvas.height * mmPerPx, undefined, 'FAST');
    } else {
      // Long content: cut into page-sized slices.
      for (let y = 0, page = 0; y < canvas.height; y += pageSlicePx, page++) {
        const h = Math.min(pageSlicePx, canvas.height - y);
        const slice = document.createElement('canvas');
        slice.width = canvas.width;
        slice.height = h;
        const ctx = slice.getContext('2d');
        if (!ctx) throw new Error('Canvas is not available.');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, slice.width, slice.height);
        ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
        if (page > 0) pdf.addPage();
        pdf.addImage(slice.toDataURL('image/png'), 'PNG', marginMm, marginMm, usableW, h * mmPerPx, undefined, 'FAST');
      }
    }

    pdf.save(fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`);
  } finally {
    frame.remove();
  }
}
