/**
 * WhatsApp sharing without any API — the same as a normal "Share on WhatsApp" link.
 *  - 'app' opens the WhatsApp app installed on this PC (whatsapp://), with the text already typed.
 *  - 'web' opens WhatsApp Web in a new tab, with the text already typed.
 * The person then picks the chat or group inside WhatsApp and presses send.
 * The HRM cannot see which chat was picked or whether it was sent.
 */

export type WhatsAppMode = 'app' | 'web';

const MODE_KEY = 'hrm_whatsapp_mode';

export function getWhatsAppMode(): WhatsAppMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'web' ? 'web' : 'app';
  } catch {
    return 'app';
  }
}

export function setWhatsAppMode(mode: WhatsAppMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* storage not available */
  }
}

export function announcementShareText(a: {
  title: string;
  body: string;
  company?: string;
  category?: string;
  isOfficeClosure?: boolean;
  startDate?: string | null;
  endDate?: string | null;
}) {
  const lines = [`*${a.title.trim()}*`, '', a.body.trim()];
  if (a.isOfficeClosure && a.startDate) {
    lines.push('', `Dates: ${a.startDate}${a.endDate && a.endDate !== a.startDate ? ' to ' + a.endDate : ''}`);
  }
  const from = a.company && a.company !== 'All companies' ? `${a.company} HR` : 'HR';
  lines.push('', `— ${from}`);
  return lines.join('\n');
}

/** Must be called directly from a click (browsers block it otherwise). */
export function openWhatsApp(text: string, mode: WhatsAppMode = getWhatsAppMode()) {
  setWhatsAppMode(mode);
  const encoded = encodeURIComponent(text);
  if (mode === 'web') {
    window.open(`https://web.whatsapp.com/send?text=${encoded}`, '_blank', 'noopener');
    return;
  }
  window.location.href = `whatsapp://send?text=${encoded}`;
}
