import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { downloadOrShareFile } from '@/lib/downloadHelper';

interface DemographicStats {
  totalVolunteers: number;
  maleCount: number;
  femaleCount: number;
  otherGenderCount: number;
  unspecGenderCount: number;
  hostellerCount: number;
  dayScholarCount: number;
  unspecResidenceCount: number;
  totalEventsAttended: number;
  totalEventsAbsent: number;
}

function computeStats(list: any[]): DemographicStats {
  return {
    totalVolunteers: list.length,
    maleCount: list.filter((v: any) => v.gender === 'Male').length,
    femaleCount: list.filter((v: any) => v.gender === 'Female').length,
    otherGenderCount: list.filter((v: any) => v.gender && v.gender !== 'Male' && v.gender !== 'Female').length,
    unspecGenderCount: list.filter((v: any) => !v.gender).length,
    hostellerCount: list.filter((v: any) => v.residenceType === 'Hosteller').length,
    dayScholarCount: list.filter((v: any) => v.residenceType === 'Day Scholar').length,
    unspecResidenceCount: list.filter((v: any) => !v.residenceType).length,
    totalEventsAttended: list.reduce(
      (sum: number, v: any) => sum + Number(v.eventsAttendedCount ?? (v.participatedActivities?.length || 0)),
      0
    ),
    totalEventsAbsent: list.reduce((sum: number, v: any) => sum + Number(v.bunks || 0), 0),
  };
}

function drawHeaderBanner(doc: jsPDF, subtitle: string, refCode: string, nowFormatted: string) {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Top Navy Blue Banner
  doc.setFillColor(10, 25, 47);
  doc.rect(0, 0, pageWidth, 28, 'F');

  // Crimson Red Stripe Accent
  doc.setFillColor(211, 47, 47);
  doc.rect(0, 28, pageWidth, 2, 'F');

  // Header Typography
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('NATIONAL SERVICE SCHEME (NSS) • VIT BHOPAL UNIVERSITY', pageWidth / 2, 11, { align: 'center' });

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(subtitle, pageWidth / 2, 18, { align: 'center' });

  doc.setFontSize(8);
  doc.setTextColor(254, 202, 202);
  doc.text('"NOT ME, BUT YOU"', pageWidth / 2, 24, { align: 'center' });

  // Sub-meta bar
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated on: ${nowFormatted} (Official Database Record)`, 14, 35);
  doc.text(`Roster Ref: ${refCode}`, pageWidth - 14, 35, { align: 'right' });
}

function drawKpiCards(doc: jsPDF, stats: DemographicStats, boxY = 38) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const boxH = 18;
  const margin = 14;
  const spacing = 4;
  const totalWidth = pageWidth - margin * 2;
  const boxW = (totalWidth - spacing * 4) / 5;

  // Card 1: Total Volunteers
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(margin, boxY, boxW, boxH, 2, 2, 'FD');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 64, 175);
  doc.text('TOTAL VOLUNTEERS', margin + boxW / 2, boxY + 5.5, { align: 'center' });
  doc.setFontSize(12);
  doc.text(String(stats.totalVolunteers), margin + boxW / 2, boxY + 13, { align: 'center' });

  // Card 2: Gender Distribution
  const c2X = margin + boxW + spacing;
  doc.setFillColor(245, 243, 255);
  doc.setDrawColor(221, 214, 254);
  doc.roundedRect(c2X, boxY, boxW, boxH, 2, 2, 'FD');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(109, 40, 217);
  doc.text('GENDER RATIO', c2X + boxW / 2, boxY + 5.5, { align: 'center' });
  doc.setFontSize(9.5);
  doc.text(`Male: ${stats.maleCount}  |  Female: ${stats.femaleCount}`, c2X + boxW / 2, boxY + 11.5, { align: 'center' });
  if (stats.otherGenderCount > 0 || stats.unspecGenderCount > 0) {
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Other/Unspec: ${stats.otherGenderCount + stats.unspecGenderCount}`,
      c2X + boxW / 2,
      boxY + 15.5,
      { align: 'center' }
    );
  }

  // Card 3: Residence Type
  const c3X = c2X + boxW + spacing;
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(253, 230, 138);
  doc.roundedRect(c3X, boxY, boxW, boxH, 2, 2, 'FD');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9);
  doc.text('RESIDENCE STATUS', c3X + boxW / 2, boxY + 5.5, { align: 'center' });
  doc.setFontSize(9.5);
  doc.text(`Hostel: ${stats.hostellerCount}  |  Day: ${stats.dayScholarCount}`, c3X + boxW / 2, boxY + 11.5, {
    align: 'center',
  });
  if (stats.unspecResidenceCount > 0) {
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'normal');
    doc.text(`Unspecified: ${stats.unspecResidenceCount}`, c3X + boxW / 2, boxY + 15.5, { align: 'center' });
  }

  // Card 4: Total Events Attended
  const c4X = c3X + boxW + spacing;
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(c4X, boxY, boxW, boxH, 2, 2, 'FD');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(6, 95, 70);
  doc.text('EVENTS ATTENDED (SUM)', c4X + boxW / 2, boxY + 5.5, { align: 'center' });
  doc.setFontSize(12);
  doc.text(String(stats.totalEventsAttended), c4X + boxW / 2, boxY + 13, { align: 'center' });

  // Card 5: Total Events Absent / Bunked
  const c5X = c4X + boxW + spacing;
  doc.setFillColor(254, 242, 242);
  doc.setDrawColor(254, 202, 202);
  doc.roundedRect(c5X, boxY, boxW, boxH, 2, 2, 'FD');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(153, 27, 27);
  doc.text('EVENTS ABSENT / BUNKS', c5X + boxW / 2, boxY + 5.5, { align: 'center' });
  doc.setFontSize(12);
  doc.text(String(stats.totalEventsAbsent), c5X + boxW / 2, boxY + 13, { align: 'center' });
}

function buildRosterRows(list: any[]) {
  return list.map((vol: any, index: number) => {
    const attended = vol.eventsAttendedCount ?? (vol.participatedActivities?.length || 0);
    const absent = vol.bunks || 0;
    return [
      String(index + 1),
      vol.name || 'Unnamed Volunteer',
      vol.registrationNumber || '-',
      vol.email || 'Not provided',
      vol.phoneNumber || 'Not provided',
      vol.gender || 'Unspecified',
      vol.residenceType || 'Unspecified',
      String(attended),
      String(absent),
    ];
  });
}

function renderRosterTable(doc: jsPDF, list: any[], startY: number) {
  autoTable(doc, {
    startY,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [['#', 'Volunteer Name', 'Reg. No.', 'Email Address', 'Contact No.', 'Gender', 'Residence', 'Attended', 'Absent']],
    body: buildRosterRows(list),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: { top: 2.2, bottom: 2.2, left: 2.5, right: 2.5 },
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'left',
      lineWidth: 0,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 46, fontStyle: 'bold' },
      2: { cellWidth: 26, font: 'courier', fontStyle: 'bold' },
      3: { cellWidth: 56 },
      4: { cellWidth: 28 },
      5: { cellWidth: 22, halign: 'center' },
      6: { cellWidth: 26, halign: 'center' },
      7: { cellWidth: 22, halign: 'center', fontStyle: 'bold', textColor: [21, 128, 61] },
      8: { cellWidth: 20, halign: 'center', fontStyle: 'bold', textColor: [185, 28, 28] },
    },
  });
}

function applyAllPageFooters(doc: jsPDF, footerTitle: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const totalPages = doc.getNumberOfPages();

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(148, 163, 184);
    doc.text(footerTitle, 14, pageHeight - 8);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
  }
}

export async function downloadSingleBatchPdf(batchYear: string, batchList: any[]) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const nowFormatted = new Date().toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  drawHeaderBanner(
    doc,
    `OFFICIAL BATCH PERFORMANCE & VOLUNTEER ROSTER REPORT - BATCH ${batchYear}`,
    `NSS-VITB-BATCH-${batchYear}-${new Date().getFullYear()}`,
    nowFormatted
  );
  drawKpiCards(doc, computeStats(batchList), 38);
  renderRosterTable(doc, batchList, 60);
  applyAllPageFooters(doc, 'National Service Scheme (NSS) • VIT Bhopal University • Official Batch Performance Record');

  const pdfBlob = doc.output('blob');
  await downloadOrShareFile({
    blob: pdfBlob,
    filename: `NSS_VIT_Batch_${batchYear}_Volunteer_Roster.pdf`,
    mimeType: 'application/pdf',
    title: `NSS VIT Batch ${batchYear} Volunteer Roster`,
    text: `Official NSS Unit Volunteer Roster for Batch ${batchYear}`,
  });
}

export async function downloadAllBatchesCombinedPdf(allVolunteers: any[]) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const nowFormatted = new Date().toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateStr = new Date().toISOString().split('T')[0];

  // Group volunteers by batch
  const batchMap = new Map<string, any[]>();
  const unassigned: any[] = [];
  allVolunteers.forEach((v: any) => {
    const b = (v.batch ? String(v.batch) : '').trim();
    if (!b) {
      unassigned.push(v);
      return;
    }
    if (!batchMap.has(b)) batchMap.set(b, []);
    batchMap.get(b)!.push(v);
  });

  const sortedBatches = Array.from(batchMap.keys()).sort((a, b) => (parseInt(b) || 0) - (parseInt(a) || 0));
  const sections: { label: string; list: any[] }[] = sortedBatches.map((b) => ({
    label: `Batch ${b}`,
    list: batchMap.get(b) || [],
  }));
  if (unassigned.length > 0) {
    sections.push({ label: 'Unassigned / Other', list: unassigned });
  }

  // Page 1: Executive Summary + Batch-wise Breakdown
  const grandStats = computeStats(allVolunteers);
  drawHeaderBanner(
    doc,
    'OFFICIAL COMBINED ALL-BATCHES VOLUNTEER ROSTER & PERFORMANCE REPORT',
    `NSS-VITB-ALL-BATCHES-${new Date().getFullYear()}`,
    nowFormatted
  );
  drawKpiCards(doc, grandStats, 38);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Batch-Wise Demographics & Performance Breakdown', 14, 65);

  const summaryRows = sections.map((sec) => {
    const s = computeStats(sec.list);
    return [
      sec.label,
      String(s.totalVolunteers),
      String(s.maleCount),
      String(s.femaleCount),
      String(s.otherGenderCount + s.unspecGenderCount),
      String(s.hostellerCount),
      String(s.dayScholarCount),
      String(s.totalEventsAttended),
      String(s.totalEventsAbsent),
    ];
  });

  summaryRows.push([
    'ALL BATCHES TOTAL',
    String(grandStats.totalVolunteers),
    String(grandStats.maleCount),
    String(grandStats.femaleCount),
    String(grandStats.otherGenderCount + grandStats.unspecGenderCount),
    String(grandStats.hostellerCount),
    String(grandStats.dayScholarCount),
    String(grandStats.totalEventsAttended),
    String(grandStats.totalEventsAbsent),
  ]);

  autoTable(doc, {
    startY: 68,
    margin: { left: 14, right: 14, bottom: 18 },
    head: [['Batch', 'Total', 'Male', 'Female', 'Other / Unspec', 'Hosteller', 'Day Scholar', 'Events Attended', 'Absent / Bunks']],
    body: summaryRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: { top: 3, bottom: 3, left: 3, right: 3 },
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
      halign: 'center',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9,
    },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold' },
      1: { fontStyle: 'bold', textColor: [30, 64, 175] },
      7: { fontStyle: 'bold', textColor: [21, 128, 61] },
      8: { fontStyle: 'bold', textColor: [185, 28, 28] },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.row.index === summaryRows.length - 1) {
        data.cell.styles.fillColor = [239, 246, 255];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = [15, 23, 42];
      }
    },
  });

  // Subsequent Pages: Each Batch Roster in Full
  sections.forEach((sec) => {
    doc.addPage();
    const s = computeStats(sec.list);

    // Compact Batch Banner Header
    doc.setFillColor(10, 25, 47);
    doc.rect(14, 12, pageWidth - 28, 12, 'F');
    doc.setFillColor(211, 47, 47);
    doc.rect(14, 24, pageWidth - 28, 1.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text(`${sec.label.toUpperCase()} - VOLUNTEER ROSTER`, 18, 19.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(226, 232, 240);
    doc.text(
      `Total: ${s.totalVolunteers}  |  M: ${s.maleCount}  |  F: ${s.femaleCount}  |  Hosteller: ${s.hostellerCount}  |  Day: ${s.dayScholarCount}`,
      pageWidth - 18,
      19.5,
      { align: 'right' }
    );

    renderRosterTable(doc, sec.list, 28);
  });

  applyAllPageFooters(
    doc,
    'National Service Scheme (NSS) • VIT Bhopal University • Combined All-Batches Official Roster'
  );

  const pdfBlob = doc.output('blob');
  await downloadOrShareFile({
    blob: pdfBlob,
    filename: `NSS_VIT_All_Batches_Combined_Roster_${dateStr}.pdf`,
    mimeType: 'application/pdf',
    title: 'NSS VIT Combined All-Batches Volunteer Roster',
    text: 'Official Combined NSS Unit Volunteer Roster (All Batches)',
  });
}
