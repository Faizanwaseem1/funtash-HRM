import { jsPDF } from 'jspdf';
import type { Employee } from '@/app/types/hrm';

/** Admin-editable Employee ID (employees.staff_id). Never the database row id or the machine codes. */
export const empIdOf = (e: any): string => String(e?.staffId || e?.staff_id || '');

/* ---------- Document opener: handles both R2 keys and base64 data URLs ---------- */
export function openDocument(value: string | undefined | null, download = false) {
  if (!value) return;

  if (value.startsWith('data:')) {
    if (download) {
      const a = document.createElement('a');
      a.href = value;
      a.download = 'document';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else {
      const w = window.open();
      if (w) {
        w.document.write(
          `<title>Document</title><iframe src="${value}" style="border:0;width:100vw;height:100vh"></iframe>`
        );
      }
    }
    return;
  }

  const url = `/api/employees/documents?key=${encodeURIComponent(value)}${
    download ? '&download=1' : ''
  }`;
  window.open(url, '_blank');
}

export function downloadEmployeeCV(employee: Employee) {
  const empCode = empIdOf(employee);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const contentWidth = 180;
  let y = 16;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.4);
  doc.rect(margin, y, contentWidth, 18, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text('EMPLOYEE PERSONNEL RECORD & DOSSIER', margin + 6, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(70, 70, 70);
  doc.text(`${((employee as any).company_name || employee.company || "").toUpperCase()}   |   OFFICIAL HR ARCHIVE`, margin + 6, y + 13.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text(`DOC REF: ${empCode || '—'}`, pageWidth - margin - 6, y + 7.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(
    `DATE: ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`,
    pageWidth - margin - 6,
    y + 13.5,
    { align: 'right' }
  );

  y += 22;

  const colW = { l1: 34, v1: 56, l2: 34, v2: 56 };

  const drawSectionTitle = (title: string) => {
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text(title.toUpperCase(), margin + 4, y + 4.5);
    y += 6.5;
  };

  const draw2ColRow = (l1: string, v1: string, l2: string, v2: string, rowH = 7) => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, colW.l1, rowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(l1, margin + 2.5, y + 4.8);

    doc.setFillColor(255, 255, 255);
    doc.rect(margin + colW.l1, y, colW.v1, rowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    const splitV1 = doc.splitTextToSize(v1 || 'N/A', colW.v1 - 4);
    doc.text(splitV1[0] || '', margin + colW.l1 + 2.5, y + 4.8);

    doc.setFillColor(248, 250, 252);
    doc.rect(margin + colW.l1 + colW.v1, y, colW.l2, rowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(l2, margin + colW.l1 + colW.v1 + 2.5, y + 4.8);

    doc.setFillColor(255, 255, 255);
    doc.rect(margin + colW.l1 + colW.v1 + colW.l2, y, colW.v2, rowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    const splitV2 = doc.splitTextToSize(v2 || 'N/A', colW.v2 - 4);
    doc.text(splitV2[0] || '', margin + colW.l1 + colW.v1 + colW.l2 + 2.5, y + 4.8);

    y += rowH;
  };

  const drawFullRow = (l: string, v: string, rowH = 7) => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, colW.l1, rowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(l, margin + 2.5, y + 4.8);

    doc.setFillColor(255, 255, 255);
    doc.rect(margin + colW.l1, y, contentWidth - colW.l1, rowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    const splitV = doc.splitTextToSize(v || 'N/A', contentWidth - colW.l1 - 4);
    doc.text(splitV[0] || '', margin + colW.l1 + 2.5, y + 4.8);

    y += rowH;
  };

  drawSectionTitle('1. Employment Information');
  draw2ColRow('Employee ID:', empCode, 'Status:', employee.status);
  draw2ColRow('Full Name:', employee.name, 'Date of Joining:', employee.joined);
  draw2ColRow('Designation:', employee.designation, 'Category:', employee.category);
  draw2ColRow('Department:', employee.department, 'Company / Org:', employee.company);
  y += 4;

  drawSectionTitle('2. Personal Particulars');
  draw2ColRow('Father / Guardian:', employee.fatherName, 'CNIC / National ID:', employee.cnic);
  draw2ColRow('Date of Birth:', employee.dob, 'Marital Status:', employee.maritalStatus);
  drawFullRow('Residential Address:', employee.address);
  y += 4;

  drawSectionTitle('3. Contact & Communication Channels');
  draw2ColRow('Official Email:', employee.workingEmail, 'Mobile Number:', employee.phone);
  draw2ColRow('WhatsApp Number:', employee.whatsapp, 'Microsoft Teams ID:', employee.teamsId);
  y += 4;

  drawSectionTitle('4. Education & Academic Background');
  draw2ColRow(
    'Highest Degree:',
    employee.highestDegree,
    'Academic Record:',
    ((employee as any).documents?.educationDoc ?? (employee as any).education_doc ?? '') || 'Degree_Certificate.pdf'
  );
  y += 4;

  drawSectionTitle('5. Emergency Contact Details');
  draw2ColRow(
    'Contact Person:',
    (employee as any).emergency_name || employee.emergencyContact?.name || "—",
    'Relationship:',
    (employee as any).emergency_relation || employee.emergencyContact?.relation || "—"
  );
  draw2ColRow(
    'Emergency Phone:',
    employee.emergencyContact.phone,
    'Emergency WhatsApp:',
    (employee as any).emergency_whatsapp || employee.emergencyContact?.whatsapp || (employee as any).emergency_phone || employee.emergencyContact?.phone || "—"
  );
  y += 4;

  drawSectionTitle('6. Documents Archive On File');
  draw2ColRow(
    'CNIC (Front & Back):',
    ((employee as any).documents?.cnicDoc ?? (employee as any).cnic_doc ?? '') || 'CNIC_Front_Back.pdf',
    'Degree / Transcript:',
    ((employee as any).documents?.educationDoc ?? (employee as any).education_doc ?? '') || 'Degree_Certificate.pdf'
  );
  drawFullRow(
    'Recent Experience Certificate:',
    ((employee as any).documents?.experienceDoc ?? (employee as any).experience_doc ?? '') || 'Not uploaded (Optional previous experience record)'
  );
  y += 10;

  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 80);
  doc.text('Employee Signature: ____________________________', margin, y);
  doc.text('HR Authorized Signature: ____________________________', pageWidth - margin, y, {
    align: 'right',
  });
  y += 11;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(140, 140, 140);
  doc.text(
    'Confidential personnel record generated electronically via HRM Platform.',
    margin,
    y
  );
  doc.text('Page 1 of 1', pageWidth - margin, y, { align: 'right' });

  const fileName = `${employee.name.replace(/[^a-zA-Z0-9]/g, '_')}${empCode ? '_' + empCode.replace(/[^a-zA-Z0-9-]/g, '') : ''}_Profile.pdf`;
  doc.save(fileName);
}
