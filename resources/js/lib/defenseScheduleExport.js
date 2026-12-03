import * as XLSX from 'xlsx';
import { buildPrintDocumentTitle } from './printUtils.js';
import {
  formatDefenseScheduleDate,
  formatDefenseTimeRange,
  isPlaceholderThesisTitle,
  resolveDefenseCommittee,
  resolveDefenseScheduleTitle,
} from './defenseScheduleUtils.js';

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const EXCEL_TEXT_HEADER_KEYWORDS = ['nim', 'nip', 'nidn', 'telp', 'telepon', 'hp', 'wa'];

const escapeHtml = (value) => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

export const formatExportDateIndonesian = (dateInput = new Date()) => {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return `${date.getDate()} ${INDONESIAN_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
};

export const formatExportTimestampIndonesian = (dateInput = new Date()) => {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${formatExportDateIndonesian(date)}, ${hours}.${minutes} WIB`;
};

const sanitizeFilenameSegment = (value = '') => {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
};

export const buildScheduleExportFilenameBase = ({
  stageFilter = 'all',
  roomFilter = 'all',
  generatedAt = new Date(),
} = {}) => {
  const date = generatedAt instanceof Date ? generatedAt : new Date(generatedAt);
  const isoDate = Number.isNaN(date.getTime())
    ? 'jadwal'
    : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  const parts = ['Jadwal_Sidang_TA_D3MI'];
  if (stageFilter && stageFilter !== 'all') {
    parts.push(sanitizeFilenameSegment(stageFilter));
  }
  if (roomFilter && roomFilter !== 'all') {
    parts.push(sanitizeFilenameSegment(roomFilter));
  }
  parts.push(isoDate);
  return parts.filter(Boolean).join('_');
};

export const resolveScheduleExportStatusLabel = (schedule) => {
  const normStatus = String(schedule?.status || '').toLowerCase().trim();
  if (normStatus === 'selesai') {
    return 'Selesai';
  }
  if (normStatus === 'dibatalkan') {
    return 'Dibatalkan';
  }
  if (normStatus === 'diajukan' || !String(schedule?.tanggal || '').trim()) {
    return 'Menunggu Jadwal';
  }
  return 'Terjadwal';
};

/**
 * Resolves schedule rows into a single canonical structure shared between
 * Excel (.xlsx) and formal PDF export outputs.
 */
export const buildFormalScheduleExportRows = (
  schedules = [],
  {
    thesisTitles = [],
    studentAdvisors = [],
    resolveAngkatan = null,
    resolveAdvisors = null,
  } = {}
) => {
  return (schedules || []).map((sch, idx) => {
    const cleanNim = String(sch?.mhs_nim || '').trim();
    const advisorFallback = resolveAdvisors ? resolveAdvisors(cleanNim) : { adv1: null, adv2: null };
    const committee = resolveDefenseCommittee(sch, {
      dospem1: advisorFallback?.adv1 || {},
      dospem2: advisorFallback?.adv2 || {},
    });

    const rawJudul = resolveDefenseScheduleTitle(sch, thesisTitles, studentAdvisors);
    const displayJudul = isPlaceholderThesisTitle(rawJudul) ? '-' : rawJudul;
    const rawAngkatan = resolveAngkatan
      ? resolveAngkatan(sch)
      : (sch?.angkatan || sch?.tahun_angkatan || '');

    const examiners = committee.examiners || [];
    const primaryPenguji1 = examiners[0]?.nama || '-';
    const remainingExaminers = examiners.slice(1).map((ex) => ex.nama).filter(Boolean);
    const primaryPenguji2 = remainingExaminers.length > 0 ? remainingExaminers.join('; ') : '-';

    return {
      no: idx + 1,
      nim: cleanNim || '-',
      nama: String(sch?.mhs_nama || '').trim() || '-',
      angkatan: String(rawAngkatan || '').trim() || '-',
      jenisSidang: String(sch?.jenis_sidang || 'Sidang Akhir').trim(),
      judul: displayJudul,
      tanggal: sch?.tanggal ? formatDefenseScheduleDate(sch.tanggal) : 'Menunggu Jadwal',
      waktu: sch?.tanggal
        ? formatDefenseTimeRange(sch.waktu_mulai || '09:00', sch.waktu_selesai || '10:30')
        : '-',
      ruangan: String(sch?.ruangan || '').trim() || 'Belum Dialokasikan',
      pembimbing1: committee.pembimbing1?.nama || '-',
      pembimbing2: committee.pembimbing2?.nama || '-',
      ketuaSidang: committee.ketua?.nama || '-',
      penguji1: primaryPenguji1,
      penguji2: primaryPenguji2,
      examinersList: examiners.map((ex) => ex.nama).filter(Boolean),
      status: resolveScheduleExportStatusLabel(sch),
    };
  });
};

const resolveSignerDetails = (currentUser = null) => {
  const isKaprodi = String(currentUser?.role || '').toLowerCase().trim() === 'kaprodi';
  const rawName = String(currentUser?.nama || currentUser?.name || '').trim();
  const rawNip = String(currentUser?.nip || '').trim();

  if (isKaprodi && rawName) {
    return {
      signerName: rawName,
      signerNip: rawNip || '-',
    };
  }

  return {
    signerName: 'Ketua Program Studi D3 Manajemen Informatika',
    signerNip: '',
  };
};

const resolveStageHeadline = (stageFilter = 'all') => {
  if (!stageFilter || stageFilter === 'all') {
    return 'JADWAL PELAKSANAAN SIDANG TUGAS AKHIR';
  }
  return `JADWAL PELAKSANAAN ${String(stageFilter).toUpperCase()}`;
};

const enforceTextFormatOnExcelColumns = (worksheet, colHeaders = [], headerRowIndex = 0) => {
  if (!worksheet || !worksheet['!ref']) return;
  const range = XLSX.utils.decode_range(worksheet['!ref']);

  for (let row = headerRowIndex + 1; row <= range.e.r; row++) {
    for (let col = range.s.c; col <= range.e.c; col++) {
      const address = XLSX.utils.encode_cell({ r: row, c: col });
      const cell = worksheet[address];
      if (!cell || cell.v == null) continue;

      const headerName = String(colHeaders[col] || '').toLowerCase();
      const rawValue = String(cell.v).trim();
      const isTextColumn = EXCEL_TEXT_HEADER_KEYWORDS.some((kw) => headerName.includes(kw));
      const isLongDigitCode = /^0\d{5,}$/.test(rawValue) || /^\d{10,}$/.test(rawValue);

      if (isTextColumn || isLongDigitCode) {
        cell.t = 's';
        cell.v = rawValue;
        cell.z = '@';
      }
    }
  }
};

/**
 * Builds the SheetJS workbook object cleanly so tests can inspect both
 * the worksheet layout and data without needing a browser download.
 */
export const buildFormalDefenseScheduleWorkbook = (
  rows = [],
  {
    stageFilter = 'all',
    roomFilter = 'all',
    currentUser = null,
    generatedAt = new Date(),
  } = {}
) => {
  const { signerName, signerNip } = resolveSignerDetails(currentUser);
  const stageLabel = stageFilter && stageFilter !== 'all' ? stageFilter : 'Semua Jenis Sidang';
  const roomLabel = roomFilter && roomFilter !== 'all' ? roomFilter : 'Semua Ruangan';
  const printDateOnly = formatExportDateIndonesian(generatedAt);
  const printTimestamp = formatExportTimestampIndonesian(generatedAt);

  const tableHeaders = [
    'NO',
    'NIM',
    'NAMA MAHASISWA',
    'ANGKATAN',
    'TAHAP SIDANG',
    'JUDUL TUGAS AKHIR',
    'HARI / TANGGAL',
    'WAKTU',
    'RUANGAN',
    'PEMBIMBING 1',
    'PEMBIMBING 2',
    'KETUA SIDANG',
    'PENGUJI 1',
    'PENGUJI 2',
    'STATUS',
  ];

  const colCount = tableHeaders.length;
  const padRow = (firstCell = '') => [firstCell, ...new Array(colCount - 1).fill('')];

  const headerRowIndex = 8;
  const aoa = [
    padRow('KEMENTERIAN PENDIDIKAN TINGGI, SAINS, DAN TEKNOLOGI'),
    padRow('UNIVERSITAS SRIWIJAYA — FAKULTAS ILMU KOMPUTER'),
    padRow('PROGRAM STUDI D3 MANAJEMEN INFORMATIKA'),
    padRow('Kampus Unsri, Jalan Srijaya Negara Bukit Besar, Palembang 30139 | Pos-el: humas@ilkom.unsri.ac.id'),
    padRow(''),
    padRow(resolveStageHeadline(stageFilter)),
    padRow(`Tahap Sidang: ${stageLabel}   |   Ruangan: ${roomLabel}   |   Jumlah Peserta: ${rows.length} Mahasiswa   |   Dicetak: ${printTimestamp}`),
    padRow(''),
    tableHeaders,
    ...rows.map((r) => [
      r.no,
      r.nim,
      r.nama,
      r.angkatan,
      r.jenisSidang,
      r.judul,
      r.tanggal,
      r.waktu,
      r.ruangan,
      r.pembimbing1,
      r.pembimbing2,
      r.ketuaSidang,
      r.penguji1,
      r.penguji2,
      r.status,
    ]),
  ];

  const signatureStartCol = 10;
  const sigRow = (text = '') => {
    const row = new Array(colCount).fill('');
    row[signatureStartCol] = text;
    return row;
  };

  const dataEndRowIndex = headerRowIndex + rows.length;
  aoa.push(padRow(''));
  const sigCityRow = aoa.length;
  aoa.push(sigRow(`Palembang, ${printDateOnly}`));
  const sigRoleRow = aoa.length;
  aoa.push(sigRow('Ketua Program Studi D3 Manajemen Informatika,'));
  const sigSpacerRow = aoa.length;
  aoa.push(sigRow(''));
  const sigNameRow = aoa.length;
  aoa.push(sigRow(signerName));
  const sigNipRow = aoa.length;
  if (signerNip) {
    aoa.push(sigRow(`NIP. ${signerNip}`));
  }

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  enforceTextFormatOnExcelColumns(worksheet, tableHeaders, headerRowIndex);

  const merges = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: colCount - 1 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: colCount - 1 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: colCount - 1 } },
    { s: { r: 5, c: 0 }, e: { r: 5, c: colCount - 1 } },
    { s: { r: 6, c: 0 }, e: { r: 6, c: colCount - 1 } },
    { s: { r: sigCityRow, c: signatureStartCol }, e: { r: sigCityRow, c: colCount - 1 } },
    { s: { r: sigRoleRow, c: signatureStartCol }, e: { r: sigRoleRow, c: colCount - 1 } },
    { s: { r: sigNameRow, c: signatureStartCol }, e: { r: sigNameRow, c: colCount - 1 } },
  ];
  if (signerNip) {
    merges.push({ s: { r: sigNipRow, c: signatureStartCol }, e: { r: sigNipRow, c: colCount - 1 } });
  }
  worksheet['!merges'] = merges;

  const colWidths = [5, 18, 26, 11, 18, 46, 24, 18, 22, 26, 26, 26, 26, 26, 16];
  worksheet['!cols'] = colWidths.map((wch) => ({ wch }));

  const rowHeights = new Array(aoa.length).fill(undefined);
  rowHeights[0] = { hpt: 18 };
  rowHeights[1] = { hpt: 22 };
  rowHeights[2] = { hpt: 20 };
  rowHeights[3] = { hpt: 16 };
  rowHeights[5] = { hpt: 24 };
  rowHeights[6] = { hpt: 18 };
  rowHeights[headerRowIndex] = { hpt: 28 };
  rows.forEach((r, idx) => {
    const titleLines = Math.max(1, Math.ceil(String(r.judul || '').length / 44));
    rowHeights[headerRowIndex + 1 + idx] = { hpt: Math.max(26, titleLines * 15 + 10) };
  });
  rowHeights[sigSpacerRow] = { hpt: 38 };
  worksheet['!rows'] = rowHeights;

  worksheet['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: headerRowIndex, c: 0 },
      e: { r: Math.max(headerRowIndex, dataEndRowIndex), c: colCount - 1 },
    }),
  };

  worksheet['!pageSetup'] = {
    orientation: 'landscape',
    paperSize: 9,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Jadwal Sidang TA');
  return workbook;
};

export const exportDefenseSchedulesToFormalExcel = (rows = [], options = {}) => {
  const workbook = buildFormalDefenseScheduleWorkbook(rows, options);
  const fileName = `${buildScheduleExportFilenameBase(options)}.xlsx`;
  XLSX.writeFile(workbook, fileName);
  return fileName;
};

const renderCommitteeListHtml = (items = []) => {
  if (!items || items.length === 0) {
    return '<span class="muted">-</span>';
  }
  return items
    .map(({ label, value }) => {
      const displayVal = value && value !== '-' ? escapeHtml(value) : '<span class="muted">-</span>';
      return `<div class="person-line"><span class="person-role">${escapeHtml(label)}:</span> ${displayVal}</div>`;
    })
    .join('');
};

const resolveStatusPillClass = (statusLabel = '') => {
  const lower = String(statusLabel || '').toLowerCase();
  if (lower.includes('selesai')) return 'status-pill status-selesai';
  if (lower.includes('batal')) return 'status-pill status-batal';
  if (lower.includes('menunggu')) return 'status-pill status-menunggu';
  return 'status-pill status-terjadwal';
};

/**
 * Generates formal UNSRI FASILKOM printable HTML (A4 landscape) for direct
 * Save-to-PDF and WhatsApp sharing.
 */
export const buildFormalDefenseSchedulePdfHtml = (
  rows = [],
  {
    stageFilter = 'all',
    roomFilter = 'all',
    currentUser = null,
    logoUrl = '',
    baseOrigin = '',
    generatedAt = new Date(),
  } = {}
) => {
  const { signerName, signerNip } = resolveSignerDetails(currentUser);
  const stageLabel = stageFilter && stageFilter !== 'all' ? stageFilter : 'Semua Jenis Sidang';
  const roomLabel = roomFilter && roomFilter !== 'all' ? roomFilter : 'Semua Ruangan';
  const printDateOnly = formatExportDateIndonesian(generatedAt);
  const printTimestamp = formatExportTimestampIndonesian(generatedAt);
  const filenameBase = buildScheduleExportFilenameBase({ stageFilter, roomFilter, generatedAt });
  const documentTitle = buildPrintDocumentTitle(filenameBase, 'Jadwal Sidang TA D3 MI');

  const safeOrigin = baseOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const resolvedLogoUrl = logoUrl
    ? (safeOrigin ? new URL(logoUrl, safeOrigin).href : logoUrl)
    : '';

  const rowsHtml = rows
    .map((r) => {
      const examiners = r.examinersList && r.examinersList.length > 0
        ? r.examinersList.map((nama, idx) => ({ label: `Penguji ${idx + 1}`, value: nama }))
        : [{ label: 'Penguji 1', value: r.penguji1 }, { label: 'Penguji 2', value: r.penguji2 }];

      const pengujiHtml = renderCommitteeListHtml([
        { label: 'Ketua', value: r.ketuaSidang },
        ...examiners,
      ]);

      const pembimbingHtml = renderCommitteeListHtml([
        { label: '1', value: r.pembimbing1 },
        { label: '2', value: r.pembimbing2 },
      ]);

      const angkatanLine = r.angkatan && r.angkatan !== '-'
        ? `<div class="sub-line">Angkatan ${escapeHtml(r.angkatan)}</div>`
        : '';

      return `
        <tr>
          <td class="col-center font-bold">${r.no}</td>
          <td class="col-mono nowrap">${escapeHtml(r.nim)}</td>
          <td>
            <div class="student-name">${escapeHtml(r.nama)}</div>
            ${angkatanLine}
          </td>
          <td class="col-center">
            <div class="stage-name">${escapeHtml(r.jenisSidang)}</div>
            <div class="${resolveStatusPillClass(r.status)}">${escapeHtml(r.status)}</div>
          </td>
          <td class="col-title">${escapeHtml(r.judul)}</td>
          <td>${escapeHtml(r.tanggal)}</td>
          <td class="col-center nowrap">${escapeHtml(r.waktu)}</td>
          <td>${escapeHtml(r.ruangan)}</td>
          <td>${pembimbingHtml}</td>
          <td>${pengujiHtml}</td>
        </tr>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  ${safeOrigin ? `<base href="${escapeHtml(safeOrigin)}/">` : ''}
  <title>${escapeHtml(documentTitle)}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm 11mm 13mm 11mm;
      @top-left { content: ""; }
      @top-center { content: ""; }
      @top-right { content: ""; }
      @bottom-left {
        content: "SIMONITA FASILKOM UNSRI — Program Studi D3 Manajemen Informatika";
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 7.5pt;
        color: #475569;
      }
      @bottom-right {
        content: "Halaman " counter(page) " dari " counter(pages);
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 7.5pt;
        font-weight: 600;
        color: #334155;
      }
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: "Segoe UI", Arial, Helvetica, sans-serif;
      font-size: 9pt;
      color: #0f172a;
      background: #f1f5f9;
      margin: 0;
      padding: 16px;
    }
    .toolbar {
      max-width: 297mm;
      margin: 0 auto 12px auto;
      background: #0f172a;
      color: #f8fafc;
      padding: 10px 14px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 9pt;
    }
    .toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .btn {
      border: 0;
      border-radius: 7px;
      padding: 7px 12px;
      font-size: 8.5pt;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-primary {
      background: #4f46e5;
      color: #ffffff;
    }
    .btn-secondary {
      background: #334155;
      color: #e2e8f0;
    }
    .sheet {
      max-width: 297mm;
      margin: 0 auto;
      background: #ffffff;
      padding: 10mm 12mm;
      border-radius: 6px;
      box-shadow: 0 2px 12px rgba(15, 23, 42, 0.08);
    }
    .kop {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .kop-logo-wrap {
      width: 78px;
      flex-shrink: 0;
      text-align: center;
    }
    .kop-logo {
      width: 72px;
      height: 72px;
      object-fit: contain;
    }
    .kop-text {
      flex: 1;
      text-align: center;
      font-family: "Times New Roman", Times, Georgia, serif;
      color: #000000;
      line-height: 1.25;
    }
    .kop-ministry {
      font-size: 10.5pt;
      font-weight: 700;
      letter-spacing: 0.3px;
      text-transform: uppercase;
    }
    .kop-univ {
      font-size: 13pt;
      font-weight: 800;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      margin-top: 1px;
    }
    .kop-faculty {
      font-size: 11.5pt;
      font-weight: 700;
      letter-spacing: 0.4px;
      text-transform: uppercase;
    }
    .kop-prodi {
      font-size: 10.5pt;
      font-weight: 700;
      letter-spacing: 0.3px;
      text-transform: uppercase;
    }
    .kop-address {
      font-size: 8.5pt;
      margin-top: 3px;
      color: #1e293b;
    }
    .kop-rule-thick {
      border-bottom: 2.5px solid #000000;
      margin-top: 8px;
      margin-bottom: 2px;
    }
    .kop-rule-thin {
      border-bottom: 0.75px solid #000000;
      margin-bottom: 12px;
    }
    .doc-title-wrap {
      text-align: center;
      margin-bottom: 10px;
    }
    .doc-title {
      font-size: 11.5pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #0f172a;
      margin: 0;
    }
    .doc-subtitle {
      font-size: 9pt;
      font-weight: 600;
      color: #334155;
      margin: 3px 0 0 0;
    }
    .meta-grid {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      font-size: 8.2pt;
      color: #1e293b;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 6px 10px;
      margin-bottom: 10px;
    }
    .meta-grid p {
      margin: 1.5px 0;
    }
    .meta-label {
      display: inline-block;
      min-width: 96px;
      font-weight: 700;
      color: #0f172a;
    }
    table.schedule-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 7.8pt;
      line-height: 1.35;
    }
    table.schedule-table thead {
      display: table-header-group;
    }
    table.schedule-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    table.schedule-table th {
      background-color: #0f172a;
      color: #ffffff;
      border: 1px solid #1e293b;
      padding: 6px 5px;
      font-size: 7.4pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.2px;
      text-align: center;
      vertical-align: middle;
    }
    table.schedule-table td {
      border: 1px solid #475569;
      padding: 5px 6px;
      vertical-align: top;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }
    table.schedule-table tbody tr:nth-child(even) {
      background-color: #f8fafc;
    }
    .col-center { text-align: center; }
    .col-mono { font-family: Consolas, "Courier New", monospace; font-weight: 700; }
    .nowrap { white-space: nowrap; }
    .font-bold { font-weight: 700; }
    .student-name { font-weight: 700; color: #0f172a; }
    .sub-line { font-size: 7pt; color: #475569; margin-top: 2px; }
    .stage-name { font-weight: 700; color: #0f172a; }
    .status-pill {
      display: inline-block;
      margin-top: 3px;
      padding: 1px 5px;
      border-radius: 3px;
      font-size: 6.8pt;
      font-weight: 700;
      border: 1px solid #cbd5e1;
    }
    .status-terjadwal { background: #eef2ff; color: #3730a3; border-color: #c7d2fe; }
    .status-selesai { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
    .status-menunggu { background: #fffbeb; color: #92400e; border-color: #fde68a; }
    .status-batal { background: #fff1f2; color: #9f1239; border-color: #fecdd3; }
    .col-title { color: #0f172a; }
    .person-line { margin-bottom: 2px; }
    .person-line:last-child { margin-bottom: 0; }
    .person-role { font-weight: 700; color: #334155; }
    .muted { color: #64748b; }
    .footer-sign-wrap {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 24px;
      margin-top: 16px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .doc-note {
      max-width: 58%;
      font-size: 7.6pt;
      color: #475569;
      line-height: 1.45;
    }
    .sign-box {
      min-width: 240px;
      font-size: 8.5pt;
      color: #0f172a;
      line-height: 1.4;
    }
    .sign-space {
      height: 50px;
    }
    .sign-name {
      font-weight: 700;
      text-decoration: underline;
    }
    @media print {
      body {
        background: #ffffff;
        padding: 0;
        margin: 0;
      }
      .no-print {
        display: none !important;
      }
      .sheet {
        max-width: none;
        width: 100%;
        padding: 0;
        border-radius: 0;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <div>
      <strong>Pratinjau Dokumen Resmi PDF (A4 Landscape)</strong> — Pilih <em>Save as PDF</em> pada dialog cetak untuk langsung dibagikan ke WhatsApp.
    </div>
    <div class="toolbar-actions">
      <button type="button" class="btn btn-primary" onclick="window.print()">Simpan PDF / Cetak</button>
      <button type="button" class="btn btn-secondary" onclick="window.close()">Tutup</button>
    </div>
  </div>

  <div class="sheet">
    <div class="kop">
      <div class="kop-logo-wrap">
        ${resolvedLogoUrl ? `<img src="${escapeHtml(resolvedLogoUrl)}" alt="Logo Universitas Sriwijaya" class="kop-logo" onerror="this.style.display='none'" />` : ''}
      </div>
      <div class="kop-text">
        <div class="kop-ministry">Kementerian Pendidikan Tinggi, Sains, dan Teknologi</div>
        <div class="kop-univ">Universitas Sriwijaya</div>
        <div class="kop-faculty">Fakultas Ilmu Komputer</div>
        <div class="kop-prodi">Program Studi D3 Manajemen Informatika</div>
        <div class="kop-address">
          Kampus Unsri, Jalan Srijaya Negara Bukit Besar, Palembang, Kode Pos 30139<br>
          Telepon (+62711) 379249 &bull; Pos-el: humas@ilkom.unsri.ac.id
        </div>
      </div>
      <div class="kop-logo-wrap"></div>
    </div>
    <div class="kop-rule-thick"></div>
    <div class="kop-rule-thin"></div>

    <div class="doc-title-wrap">
      <h1 class="doc-title">${escapeHtml(resolveStageHeadline(stageFilter))}</h1>
      <p class="doc-subtitle">Program Studi D3 Manajemen Informatika &mdash; Fakultas Ilmu Komputer Universitas Sriwijaya</p>
    </div>

    <div class="meta-grid">
      <div>
        <p><span class="meta-label">Program Studi</span>: D3 Manajemen Informatika</p>
        <p><span class="meta-label">Tahap Sidang</span>: ${escapeHtml(stageLabel)}</p>
        <p><span class="meta-label">Lokasi / Ruangan</span>: ${escapeHtml(roomLabel)}</p>
      </div>
      <div style="text-align: right;">
        <p><strong>Total Peserta:</strong> ${rows.length} Mahasiswa</p>
        <p><strong>Tanggal Cetak:</strong> ${escapeHtml(printTimestamp)}</p>
        <p><strong>Dokumen:</strong> SIMONITA FASILKOM UNSRI</p>
      </div>
    </div>

    <table class="schedule-table">
      <thead>
        <tr>
          <th style="width: 3%;">No</th>
          <th style="width: 9%;">NIM</th>
          <th style="width: 11%;">Mahasiswa</th>
          <th style="width: 9%;">Tahap &amp; Status</th>
          <th style="width: 22%;">Judul Tugas Akhir</th>
          <th style="width: 10%;">Hari / Tanggal</th>
          <th style="width: 7%;">Waktu</th>
          <th style="width: 8%;">Ruangan</th>
          <th style="width: 10%;">Pembimbing</th>
          <th style="width: 11%;">Dewan Penguji</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="footer-sign-wrap">
      <div class="doc-note">
        <strong>Catatan:</strong> Mahasiswa dan Dewan Penguji diharapkan hadir tepat waktu (minimal 15 menit sebelum sidang dimulai) serta membawa kelengkapan berkas sesuai ketentuan Program Studi.
      </div>
      <div class="sign-box">
        <div>Palembang, ${escapeHtml(printDateOnly)}</div>
        <div>Ketua Program Studi D3 Manajemen Informatika,</div>
        <div class="sign-space"></div>
        <div class="sign-name">${escapeHtml(signerName)}</div>
        ${signerNip ? `<div>NIP. ${escapeHtml(signerNip)}</div>` : ''}
      </div>
    </div>
  </div>

  <script>
    (function() {
      function triggerPrintOnce() {
        if (window.__simtaPrinted) return;
        window.__simtaPrinted = true;
        window.focus();
        window.print();
      }
      window.addEventListener('load', function() {
        var imgs = Array.prototype.slice.call(document.images || []);
        var pending = imgs.filter(function(img) { return !img.complete; });
        if (pending.length === 0) {
          setTimeout(triggerPrintOnce, 180);
          return;
        }
        var done = 0;
        var finish = function() {
          done += 1;
          if (done >= pending.length) {
            setTimeout(triggerPrintOnce, 180);
          }
        };
        pending.forEach(function(img) {
          img.addEventListener('load', finish);
          img.addEventListener('error', finish);
        });
        setTimeout(triggerPrintOnce, 900);
      });
    })();
  </script>
</body>
</html>`;
};

const printHtmlViaHiddenIframe = (htmlContent, documentTitle) => {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const prevTitle = document.title;
  document.title = documentTitle;

  const cleanup = () => {
    document.title = prevTitle;
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup();
    return false;
  }

  // Strip auto-print script inside the HTML when printing from parent iframe handler.
  const passiveHtml = htmlContent.replace(/<script>[\s\S]*?<\/script>/, '');
  doc.open();
  doc.write(passiveHtml);
  doc.close();

  const win = iframe.contentWindow;
  if ('onafterprint' in win) {
    win.onafterprint = cleanup;
  }
  setTimeout(() => {
    win.focus();
    win.print();
    setTimeout(cleanup, 1500);
  }, 300);

  return true;
};

export const exportDefenseSchedulesToFormalPdf = (rows = [], options = {}) => {
  const htmlContent = buildFormalDefenseSchedulePdfHtml(rows, options);
  const filenameBase = buildScheduleExportFilenameBase(options);
  const documentTitle = buildPrintDocumentTitle(filenameBase, 'Jadwal Sidang TA D3 MI');

  const printWindow = window.open('', '_blank');
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
    return { ok: true, mode: 'popup', documentTitle };
  }

  const iframePrinted = printHtmlViaHiddenIframe(htmlContent, documentTitle);
  if (iframePrinted) {
    return { ok: true, mode: 'iframe', documentTitle };
  }

  return { ok: false, mode: 'blocked', documentTitle };
};

