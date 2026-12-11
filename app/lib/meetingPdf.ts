export interface MeetingPdfData {
  title?: string;
  roomCode?: string;
  date?: string;
  time?: string;
  duration?: string;
  participants?: string[];
  notes: string;
}

export async function exportNotesToPdf({
  title = 'Funtash Video Meeting',
  roomCode = 'funtash-meet',
  date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  duration,
  participants = [],
  notes,
}: MeetingPdfData) {
  try {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 16;
    const maxLineWidth = pageWidth - margin * 2;
    let y = 18;

    // Header Top Bar (Funtash Royal Blue)
    doc.setFillColor(37, 99, 235);
    doc.roundedRect(margin, y, maxLineWidth, 20, 2, 2, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('FUNTASH MEET — MINUTES OF MEETING (MoM)', margin + 8, y + 12);

    y += 27;

    // Meeting Info Box
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, maxLineWidth, 24, 2, 2, 'FD');

    doc.setTextColor(71, 85, 105);
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.text('Meeting:', margin + 6, y + 7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text((title || 'Team Meeting').substring(0, 42), margin + 26, y + 7);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.text('Room Code:', margin + 115, y + 7);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(37, 99, 235);
    doc.text(roomCode || 'N/A', margin + 140, y + 7);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.text('Date & Time:', margin + 6, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(`${date} at ${time}${duration ? ` (${duration})` : ''}`, margin + 26, y + 16);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.text('Attendees:', margin + 115, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const partText = (participants || []).filter(Boolean).join(', ') || 'Meeting Participants';
    doc.text(partText.substring(0, 32), margin + 140, y + 16);

    y += 32;

    // Body Content parsing with Executive Sections
    const rawContent = (notes || '').replace(/\r\n/g, '\n');
    const lines = rawContent.split('\n');
    let currentSection = '';

    lines.forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        y += 2;
        return;
      }

      const lower = trimmed.toLowerCase();

      // 1. Filter out raw session starters or active verbal discussion logs
      if (
        lower.startsWith('active verbal discussion recorded') ||
        lower.includes('active verbal discussion') ||
        lower.startsWith('meeting session started at')
      ) {
        return;
      }

      // 2. Headings (## Heading)
      if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
        const headingText = trimmed.replace(/^#+\s*/, '').replace(/[📌💡🎯✅📅⚡✍️📋•]/g, '').trim();
        const lowerHeading = headingText.toLowerCase();

        // Completely omit Action Items and Next Steps from PDF output
        if (
          lowerHeading.includes('action item') ||
          lowerHeading.includes('action items') ||
          lowerHeading.includes('action') ||
          lowerHeading.includes('next step') ||
          lowerHeading.includes('next steps') ||
          lowerHeading.includes('تفویض کردہ کام') ||
          lowerHeading.includes('آئندہ لائحہ عمل')
        ) {
          currentSection = 'ignored_section';
          return;
        }

        currentSection = lowerHeading;

        // Check page boundary
        if (y > 260) {
          doc.addPage();
          y = 20;
        }

        y += 4;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);

        if (currentSection.includes('decision') || currentSection.includes('فیصلے')) {
          doc.setTextColor(16, 149, 193); // Teal / Deep Cyan
        } else {
          doc.setTextColor(37, 99, 235); // Royal Blue
        }

        doc.text(headingText.toUpperCase(), margin, y);

        // Underline Divider
        y += 2;
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y, margin + maxLineWidth, y);
        y += 4.5;
        doc.setTextColor(30, 41, 59);
        return;
      }

      // 3. If in an ignored section (e.g. Action Items / Next Steps), skip its bullet points and text
      if (currentSection === 'ignored_section') {
        return;
      }

      // Check page boundary
      if (y > 265) {
        doc.addPage();
        y = 20;
      }

      // 4. Bullet points (- Point or * Point)
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        const bulletContent = trimmed.replace(/^[-*]\s*(\[\s*\]\s*)?/, '').trim();

        // Special styling for Decisions Made
        if (currentSection.includes('decision') || currentSection.includes('فیصلے')) {
          const wrapped = doc.splitTextToSize(bulletContent, maxLineWidth - 10);
          const boxHeight = Math.max(wrapped.length * 4.6 + 4, 8);
          if (y + boxHeight > 268) {
            doc.addPage();
            y = 20;
          }
          doc.setFillColor(240, 249, 255);
          doc.setDrawColor(186, 230, 253);
          doc.roundedRect(margin, y - 3, maxLineWidth, boxHeight, 1.5, 1.5, 'FD');

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(2, 132, 199);
          doc.text('DECISION:', margin + 3, y + 1.5);

          doc.setFont('helvetica', 'normal');
          doc.setTextColor(15, 23, 42);
          doc.text(wrapped, margin + 24, y + 1.5);
          y += boxHeight + 2;
        }
        // Standard bullet items (Discussion Topics, etc.)
        else {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.5);
          doc.setTextColor(30, 41, 59);

          const wrapped = doc.splitTextToSize(bulletContent, maxLineWidth - 8);
          doc.text('•', margin + 2, y);
          doc.text(wrapped, margin + 7, y);
          y += wrapped.length * 4.6 + 1.5;
        }
      }
      // 5. Normal paragraph (Executive Summary, etc.)
      else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(51, 65, 85);

        const wrapped = doc.splitTextToSize(trimmed, maxLineWidth);
        doc.text(wrapped, margin, y);
        y += wrapped.length * 4.6 + 1.5;
      }
    });

    // Page count and footer
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, 283, margin + maxLineWidth, 283);
      doc.text('Funtash Meet AI Notes Agent • Confidential Executive Document', margin, 288);
      doc.text(`Page ${i} of ${totalPages}`, margin + maxLineWidth - 18, 288);
    }

    doc.save(`Meeting-Notes-${roomCode || 'funtash'}.pdf`);
    return true;
  } catch (err) {
    console.error('PDF generation error:', err);
    return false;
  }
}

