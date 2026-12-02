/**
 * academicUtils.js
 * Utility functions for student semester determination and academic formatting.
 */

export const getStudentSemester = (std) => {
  if (!std) return 'Semester 5';

  // 1. Explicit semester property
  if (std.semester) {
    const s = String(std.semester).trim();
    if (s.toLowerCase().startsWith('semester')) return s;
    return `Semester ${s}`;
  }

  // 2. Derive from kelas name, e.g. "MI 5A", "MI 5B", "MI 6A", "5A", "Kelas 6B"
  const kelasStr = String(std.kelas || '').trim();
  const kelasMatch = kelasStr.match(/(?:MI\s*|Kelas\s*)?([1-8])[A-Za-z]?\b/);
  if (kelasMatch && kelasMatch[1]) {
    return `Semester ${kelasMatch[1]}`;
  }

  // 3. Derive from tahun_angkatan (assuming current academic year 2026/2027)
  const angkatanStr = String(std.tahun_angkatan || '').trim();
  if (angkatanStr === '2024' || angkatanStr === '24') {
    return 'Semester 5';
  }
  if (angkatanStr === '2023' || angkatanStr === '23') {
    return 'Semester 7';
  }
  if (angkatanStr === '2025' || angkatanStr === '25') {
    return 'Semester 3';
  }
  if (angkatanStr && Number(angkatanStr) <= 2022) {
    return 'Semester 8+';
  }

  // 4. Derive from UNSRI NIM digits (e.g. 09010182428019 -> '24' at index 7-8 or regex)
  const nimStr = String(std.nim || '').trim();
  const nimMatch = nimStr.match(/\d{6}(2[0-9])\d+/);
  if (nimMatch && nimMatch[1]) {
    const y = nimMatch[1];
    if (y === '24') return 'Semester 5';
    if (y === '23') return 'Semester 7';
    if (y === '25') return 'Semester 3';
    if (Number(y) <= 22) return 'Semester 8+';
  }

  // Default fallback for D3 MI tingkat akhir
  return 'Semester 5';
};

export const AVAILABLE_SEMESTERS = [
  'Semua Semester',
  'Semester 5',
  'Semester 6',
  'Semester 7',
  'Semester 8+'
];

export const AVAILABLE_ANGKATAN = [
  'Semua Angkatan',
  '2026',
  '2025',
  '2024',
  '2023',
  '2022'
];

export const getStudentAngkatan = (std) => {
  if (!std) return '2024';

  // 1. Explicit angkatan or tahun_angkatan
  if (std.angkatan) {
    const a = String(std.angkatan).trim();
    if (a.length === 4 && /^\d{4}$/.test(a)) return a;
    if (a.length === 2 && /^\d{2}$/.test(a)) return `20${a}`;
  }
  if (std.tahun_angkatan) {
    const a = String(std.tahun_angkatan).trim();
    if (a.length === 4 && /^\d{4}$/.test(a)) return a;
    if (a.length === 2 && /^\d{2}$/.test(a)) return `20${a}`;
  }

  // 2. Derive from kelas name if it contains 4-digit year (e.g. "MI 2024", "MI 2025")
  const kelasMatch = String(std.kelas || '').match(/\b(20\d{2})\b/);
  if (kelasMatch) {
    return kelasMatch[1];
  }

  // 3. Derive from UNSRI NIM format (e.g. 09010182428019 or 09031182428001 -> '24' -> '2024')
  const nim = String(std.nim || '').trim();
  if (nim.length >= 9) {
    const yrCode = nim.substring(7, 9);
    const yrNum = parseInt(yrCode, 10);
    if (!isNaN(yrNum) && yrNum >= 15 && yrNum <= 35) {
      return `20${yrCode}`;
    }
  }

  const nimMatch = nim.match(/\d{6,7}(2[0-9])\d+/);
  if (nimMatch && nimMatch[1]) {
    return `20${nimMatch[1]}`;
  }

  return '2024';
};

export const getCurrentAcademicSemester = (date = new Date()) => {
  const refDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const month = refDate.getMonth() + 1;
  const year = refDate.getFullYear();

  if (month >= 8) {
    return `Semester Ganjil ${year}/${year + 1}`;
  }
  if (month === 1) {
    return `Semester Ganjil ${year - 1}/${year}`;
  }
  return `Semester Genap ${year - 1}/${year}`;
};
