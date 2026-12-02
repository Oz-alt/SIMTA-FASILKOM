import { isPlaceholderThesisTitle } from './defenseScheduleUtils.js';

/**
 * SIMTA Consultation Utility & Business Rules Engine
 * 
 * Rules:
 * 1. Sesi Bimbingan baru TERHITUNG jika statusnya telah berubah dari 'Menunggu' ke 'Revisi Mayor', 'Revisi Minor', atau 'Diterima'.
 * 2. Status 'Diterima' (ACC Bimbingan) BARU TERSEDIA jika mahasiswa telah menyelesaikan minimal 12 sesi bimbingan dengan pembimbing yang bersangkutan.
 * 3. Kelayakan Sidang tercapai jika minimal 12x bimbingan dengan Pembimbing 1 dan minimal 12x dengan Pembimbing 2 (Total target 24 sesi).
 */

export const DEFAULT_MIN_SESSIONS_PER_ADVISOR = 12;
export const DEFAULT_MIN_TOTAL_SESSIONS_DEFENSE = 24;

let memoryMinPerAdvisor = DEFAULT_MIN_SESSIONS_PER_ADVISOR;
let memoryMinTotal = DEFAULT_MIN_TOTAL_SESSIONS_DEFENSE;

export function getMinSessionsPerAdvisor() {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('simta_min_bimbingan_setting');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Number(parsed?.minPerAdvisor) > 0) {
          return Number(parsed.minPerAdvisor);
        }
      }
    } catch {}
  }
  return memoryMinPerAdvisor;
}

export function getMinTotalSessionsDefense() {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('simta_min_bimbingan_setting');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Number(parsed?.minTotal) > 0) {
          return Number(parsed.minTotal);
        }
        if (Number(parsed?.minPerAdvisor) > 0) {
          return Number(parsed.minPerAdvisor) * 2;
        }
      }
    } catch {}
  }
  return memoryMinTotal;
}

export function setMinSessionsRequirement(perAdvisor, total) {
  const numAdvisor = Number(perAdvisor) > 0 ? Number(perAdvisor) : DEFAULT_MIN_SESSIONS_PER_ADVISOR;
  const numTotal = Number(total) > 0 ? Number(total) : numAdvisor * 2;
  memoryMinPerAdvisor = numAdvisor;
  memoryMinTotal = numTotal;

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem('simta_min_bimbingan_setting', JSON.stringify({
        minPerAdvisor: numAdvisor,
        minTotal: numTotal,
        updated_at: new Date().toISOString()
      }));
      window.dispatchEvent(new CustomEvent('simta_min_bimbingan_updated', {
        detail: { minPerAdvisor: numAdvisor, minTotal: numTotal }
      }));
    } catch {}
  }
  return { minPerAdvisor: numAdvisor, minTotal: numTotal };
}

export const MIN_SESSIONS_PER_ADVISOR = DEFAULT_MIN_SESSIONS_PER_ADVISOR;
export const MIN_TOTAL_SESSIONS_DEFENSE = DEFAULT_MIN_TOTAL_SESSIONS_DEFENSE;

/**
 * Comparator kronologis untuk sesi bimbingan: terlama di atas.
 * Dipakai bersama oleh halaman dosen dan kartu bimbingan mahasiswa supaya
 * nomor "Pertemuan" konsisten dengan urutan tanggal.
 *
 * Urutan prioritas: tanggal (YYYY-MM-DD) -> waktu (HH:MM) -> created_at -> id.
 *
 * @param {Object} a sesi bimbingan
 * @param {Object} b sesi bimbingan
 * @returns {number}
 */
export function compareConsultationChronologically(a, b) {
  const dateA = String(a?.tanggal || '');
  const dateB = String(b?.tanggal || '');
  if (dateA !== dateB) {
    return dateA.localeCompare(dateB);
  }

  const waktuA = String(a?.waktu || '');
  const waktuB = String(b?.waktu || '');
  if (waktuA !== waktuB) {
    return waktuA.localeCompare(waktuB);
  }

  const createdA = a?.created_at ? new Date(a.created_at).getTime() : 0;
  const createdB = b?.created_at ? new Date(b.created_at).getTime() : 0;
  if (createdA !== 0 && createdB !== 0 && createdA !== createdB) {
    return createdA - createdB;
  }

  const numericId = (value) => {
    const match = String(value ?? '').match(/\d+/);
    return match ? Number(match[0]) : 0;
  };
  const numA = numericId(a?.id);
  const numB = numericId(b?.id);
  if (numA !== 0 && numB !== 0 && numA !== numB) {
    return numA - numB;
  }

  return String(a?.id ?? '').localeCompare(String(b?.id ?? ''));
}

/**
 * Urutkan sesi bimbingan secara kronologis (terlama ke terbaru).
 * @param {Array} consultations
 * @returns {Array}
 */
export function sortConsultationsChronologically(consultations = []) {
  return [...(consultations || [])].sort(compareConsultationChronologically);
}

/**
 * Memeriksa apakah suatu sesi bimbingan telah dievaluasi oleh dosen
 * (berubah dari 'Menunggu' menjadi 'Revisi Mayor', 'Revisi Minor', atau 'Diterima')
 * @param {Object} consultation 
 * @returns {boolean}
 */
export function isConsultationEvaluated(consultation) {
  if (!consultation) return false;

  const status = String(consultation.status || '').toLowerCase().trim();
  const jenis = String(consultation.jenis_revisi || '').toLowerCase().trim();
  const notes = String(consultation.masukan_dosen || '').trim();

  // Jika status masih dalam antrean menunggu tanggapan, sesi BELUM terhitung
  if (
    status === 'menunggu' ||
    status === 'menunggu_tanggapan' ||
    status === 'menunggu_validasi' ||
    status === 'pending' ||
    jenis === 'menunggu'
  ) {
    return false;
  }

  // Jika status sudah berubah ke Mayor, Minor, atau Diterima/Disetujui -> Terhitung SAH
  if (
    status === 'disetujui' ||
    status === 'perlu_revisi' ||
    jenis === 'mayor' ||
    jenis === 'minor' ||
    jenis === 'diterima' ||
    jenis === 'disetujui'
  ) {
    return true;
  }

  // Jika terdapat timestamp review atau catatan masukan dari dosen
  if (consultation.reviewed_at || notes.length > 0) {
    return true;
  }

  return false;
}

/**
 * Memeriksa apakah sesi konsultasi sudah mendapatkan status Disetujui (termasuk data lama berlabel 'Diterima').
 */
export function isConsultationApproved(consultation) {
  if (!consultation) return false;
  const status = String(consultation.status || '').trim().toLowerCase();
  const jenis = String(consultation.jenis_revisi || '').trim().toLowerCase();
  return status === 'disetujui' || status === 'diterima' || jenis === 'diterima' || jenis === 'disetujui';
}

/**
 * Memformat label kategori tanggapan agar konsisten menampilkan 'Disetujui' untuk data lama ('Diterima') maupun baru.
 */
export function formatConsultationDecisionLabel(value, fallbackStatus = '') {
  const raw = String(value || '').trim();
  const lower = raw.toLowerCase();
  if (lower === 'diterima' || lower === 'disetujui' || (!raw && String(fallbackStatus || '').trim().toLowerCase() === 'disetujui')) {
    return 'Disetujui';
  }
  if (lower === 'mayor' || lower === 'revisi mayor') {
    return 'Revisi Mayor';
  }
  if (lower === 'minor' || lower === 'revisi minor') {
    return 'Revisi Minor';
  }
  if (lower === 'menunggu' || lower === 'menunggu tanggapan') {
    return 'Menunggu';
  }
  return raw || 'Menunggu';
}

/**
 * Menghitung lama hari tidak melakukan bimbingan sejak sesi terakhir (atau status belum pernah bimbingan).
 *
 * @param {Array} studentConsultations
 * @param {number} [referenceMs]
 * @returns {{ daysInactive: number|null, lastDate: string|null, lastDateFormatted: string, label: string }}
 */
export function getConsultationInactivity(studentConsultations = [], referenceMs = Date.now()) {
  const list = Array.isArray(studentConsultations) ? studentConsultations : [];
  if (list.length === 0) {
    return {
      daysInactive: null,
      lastDate: null,
      lastDateFormatted: '-',
      label: 'Belum Pernah',
    };
  }

  const sorted = [...list].sort((a, b) => {
    const tA = new Date(a?.tanggal || a?.created_at || '2000-01-01').getTime();
    const tB = new Date(b?.tanggal || b?.created_at || '2000-01-01').getTime();
    return (Number.isFinite(tB) ? tB : 0) - (Number.isFinite(tA) ? tA : 0);
  });

  const latest = sorted[0];
  const lastDate = latest?.tanggal || latest?.created_at || null;
  if (!lastDate) {
    return {
      daysInactive: null,
      lastDate: null,
      lastDateFormatted: '-',
      label: 'Belum Pernah',
    };
  }

  const parsed = new Date(lastDate);
  if (Number.isNaN(parsed.getTime())) {
    return {
      daysInactive: null,
      lastDate: null,
      lastDateFormatted: '-',
      label: 'Belum Pernah',
    };
  }

  const daysInactive = Math.max(0, Math.floor((referenceMs - parsed.getTime()) / (1000 * 60 * 60 * 24)));
  const lastDateFormatted = `${String(parsed.getDate()).padStart(2, '0')}/${String(parsed.getMonth() + 1).padStart(2, '0')}/${parsed.getFullYear()}`;
  const label = daysInactive === 0 ? 'Hari ini' : `${daysInactive} hari`;

  return {
    daysInactive,
    lastDate,
    lastDateFormatted,
    label,
  };
}

/**
 * Mengembalikan kelas badge Tailwind sesuai capaian jumlah bimbingan terhadap target per pembimbing.
 *
 * @param {number} count
 * @param {number} minTarget
 * @returns {string}
 */
export function getAdvisorCountBadgeClass(count = 0, minTarget = DEFAULT_MIN_SESSIONS_PER_ADVISOR) {
  if (Number(count) >= Number(minTarget)) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (Number(count) > 0) {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

const cleanAdvisorText = (value) => {
  const text = String(value || '').trim();
  return text && text !== '-' ? text : '';
};

/**
 * Membangun peta NIP -> nama dosen dari data master pembimbing dan user aktif.
 *
 * @param {Array} advisors
 * @param {Object|null} currentUser
 * @returns {Map<string, string>}
 */
export function buildAdvisorNameMap(advisors = [], currentUser = null) {
  const map = new Map();
  const userNip = cleanAdvisorText(currentUser?.nip || currentUser?.nim);
  const userNama = cleanAdvisorText(currentUser?.nama);
  if (userNip && userNama) {
    map.set(userNip, userNama);
  }

  (advisors || []).forEach((adv) => {
    const nip = cleanAdvisorText(adv?.nip);
    const nama = cleanAdvisorText(adv?.nama);
    if (nip && nama) {
      map.set(nip, nama);
    }
  });

  return map;
}

/**
 * Menyelesaikan nama dosen pembimbing dari master advisors berdasarkan NIP,
 * data record mahasiswa, judul TA, atau riwayat bimbingan mahasiswa terkait.
 *
 * @param {Object} params
 * @returns {string}
 */
export function resolveAdvisorDisplayName({
  nip = '',
  directName = '',
  titleName = '',
  titleFallback = '',
  studentConsultations = [],
  roleSlot = 1,
  advisorNameMap = null,
} = {}) {
  const cleanNip = cleanAdvisorText(nip);
  const fromMaster = cleanNip && advisorNameMap ? cleanAdvisorText(advisorNameMap.get(cleanNip)) : '';
  const slotToken = String(roleSlot) === '2' ? '2' : '1';
  const fromConsultation = cleanAdvisorText(
    (studentConsultations || []).find(
      (c) => String(c?.pembimbing || '').toLowerCase().includes(slotToken) && cleanAdvisorText(c?.dosen_nama)
    )?.dosen_nama
  );

  return (
    fromMaster ||
    cleanAdvisorText(directName) ||
    cleanAdvisorText(titleName) ||
    cleanAdvisorText(titleFallback) ||
    fromConsultation ||
    (cleanNip ? `NIP ${cleanNip}` : '')
  );
}

/**
 * Memfilter daftar alokasi mahasiswa yang dibimbing oleh dosen yang sedang login
 * dengan deduplikasi NIM untuk mencegah baris ganda.
 *
 * @param {Array} studentAdvisors
 * @param {Object|null} currentUser
 * @returns {Array}
 */
export function filterStudentsAssignedToDosen(studentAdvisors = [], currentUser = null, thesisTitles = []) {
  const cleanNip = String(currentUser?.nip || currentUser?.nim || '').trim();
  const cleanNama = String(currentUser?.nama || '').split(',')[0].toLowerCase().trim();
  const seenNims = new Set();
  const result = [];

  // 1. Dari data alokasi pembimbing (studentAdvisors)
  (studentAdvisors || []).forEach((sa) => {
    const nim = String(sa?.student_nim || sa?.nim || '').trim();
    if (!nim || seenNims.has(nim)) {
      return;
    }

    const isDospem1 =
      (cleanNip && String(sa.dospem1_nip || '').trim() === cleanNip) ||
      (cleanNama && sa.dospem1_nama && sa.dospem1_nama.toLowerCase().includes(cleanNama));
    const isDospem2 =
      (cleanNip && String(sa.dospem2_nip || '').trim() === cleanNip) ||
      (cleanNama && sa.dospem2_nama && sa.dospem2_nama.toLowerCase().includes(cleanNama));

    if (isDospem1 || isDospem2) {
      seenNims.add(nim);
      result.push(sa);
    }
  });

  // 2. Dari data judul tugas akhir (thesisTitles) untuk mahasiswa bimbingan yang terdaftar via judul
  (thesisTitles || []).forEach((tt) => {
    const nim = String(tt?.mhs_nim || '').trim();
    if (!nim || seenNims.has(nim)) {
      return;
    }

    const isDospem1 =
      (cleanNip && String(tt.pembimbing_1_nip || '').trim() === cleanNip) ||
      (cleanNama && (tt.pembimbing_1_nama || tt.pembimbing_1) && String(tt.pembimbing_1_nama || tt.pembimbing_1).toLowerCase().includes(cleanNama));
    const isDospem2 =
      (cleanNip && String(tt.pembimbing_2_nip || '').trim() === cleanNip) ||
      (cleanNama && (tt.pembimbing_2_nama || tt.pembimbing_2) && String(tt.pembimbing_2_nama || tt.pembimbing_2).toLowerCase().includes(cleanNama));

    if (isDospem1 || isDospem2) {
      seenNims.add(nim);
      result.push({
        student_nim: nim,
        student_nama: tt.mhs_nama || '',
        prodi: tt.prodi || 'D3 Manajemen Informatika',
        judul_ta: tt.judul || '',
        dospem1_nip: tt.pembimbing_1_nip || '',
        dospem1_nama: tt.pembimbing_1_nama || tt.pembimbing_1 || '',
        dospem2_nip: tt.pembimbing_2_nip || '',
        dospem2_nama: tt.pembimbing_2_nama || tt.pembimbing_2 || '',
        status_kelulusan: tt.status_kelulusan || 'aktif_proses',
        status_sidang: tt.status_sidang || 'bimbingan',
        status_pembagian: 'lengkap',
        updated_at: tt.updated_at || tt.created_at || new Date().toISOString()
      });
    }
  });

  return result;
}

/**
 * Memeriksa apakah mahasiswa telah dinyatakan lulus tugas akhir / sidang.
 *
 * @param {Object} student
 * @param {Object|null} title
 * @param {Array} defenseSchedules
 * @param {Array} masterStudents
 * @param {Array} studentAccounts
 * @returns {boolean}
 */
export function isStudentGraduated(student, title = null, defenseSchedules = [], masterStudents = [], studentAccounts = []) {
  if (!student && !title) return false;

  const cleanNim = String(student?.student_nim || student?.nim || title?.mhs_nim || '').trim();
  const compactStatus = (val) => String(val || '').toLowerCase().trim().replace(/[\s_-]+/g, '');

  // 0. Override manual eksplisit dari Data Master Mahasiswa (Kaprodi/Admin) menjadi sumber kebenaran utama
  if (cleanNim) {
    const acc = (studentAccounts || []).find((a) => String(a?.nim || '').trim() === cleanNim);
    if (acc) {
      const aStatus = compactStatus(acc.status || acc.status_akademik);
      if (aStatus === 'lulus' || aStatus === 'sudahlulus' || aStatus === 'alumni') return true;
      if (acc.status_manual === true && ['aktif', 'nonaktif', 'tidakaktif', 'cuti', 'ditangguhkan'].includes(aStatus)) {
        return false;
      }
    }

    const master = (masterStudents || []).find((m) => String(m?.nim || '').trim() === cleanNim);
    if (master) {
      const mStatus = compactStatus(master.status || master.status_akademik);
      if (mStatus === 'lulus' || mStatus === 'sudahlulus' || mStatus === 'alumni') return true;
      if (master.status_manual === true && ['aktif', 'nonaktif', 'tidakaktif', 'cuti', 'ditangguhkan'].includes(mStatus)) {
        return false;
      }
    }
  }

  // 1. Status langsung pada objek student
  const sStatus = compactStatus(student?.status);
  const sKelulusan = compactStatus(student?.status_kelulusan);
  const sSidang = compactStatus(student?.status_sidang);
  if (
    sStatus === 'lulus' || sStatus === 'alumni' || sStatus.includes('lulus') ||
    sKelulusan === 'lulus' || sSidang === 'selesai' ||
    Boolean(student?.isGraduated) || Boolean(student?.is_graduated)
  ) {
    return true;
  }

  // 2. Status pada judul tugas akhir (thesisTitles)
  if (title) {
    const tKelulusan = compactStatus(title.status_kelulusan);
    const tSidang = compactStatus(title.status_sidang);
    const tStatus = compactStatus(title.status);
    if (tKelulusan === 'lulus' || tSidang === 'selesai' || tStatus === 'lulus' || tStatus.includes('lulus')) {
      return true;
    }
  }

  // 3. Status pada jadwal sidang tugas akhir
  if (cleanNim && Array.isArray(defenseSchedules)) {
    const hasFinished = defenseSchedules.some((sch) => {
      const schNim = String(sch?.mhs_nim || sch?.nim || '').trim();
      const schStatus = compactStatus(sch?.status);
      return schNim === cleanNim && (schStatus === 'selesai' || schStatus === 'lulus');
    });
    if (hasFinished) return true;
  }

  return false;
}

/**
 * Mengambil tahun angkatan mahasiswa secara konsisten.
 *
 * @param {string} nim
 * @param {Object|null} titleObj
 * @param {Array} masterStudents
 * @param {Array} studentAccounts
 * @returns {string}
 */
export function getStudentAngkatan(nim, titleObj = null, masterStudents = [], studentAccounts = []) {
  const cleanNim = String(nim || '').trim();
  if (titleObj?.angkatan) return String(titleObj.angkatan);

  const acc = (studentAccounts || []).find((a) => String(a?.nim || '').trim() === cleanNim);
  if (acc?.tahun_angkatan) return String(acc.tahun_angkatan);
  if (acc?.angkatan) return String(acc.angkatan);

  const master = (masterStudents || []).find((m) => String(m?.nim || '').trim() === cleanNim);
  if (master?.angkatan) return String(master.angkatan);
  if (master?.tahun_angkatan) return String(master.tahun_angkatan);

  if (titleObj?.mhs_kelas && /20\d\d/.test(titleObj.mhs_kelas)) {
    const match = titleObj.mhs_kelas.match(/20\d\d/);
    if (match) return match[0];
  }
  if (acc?.kelas && /20\d\d/.test(acc.kelas)) {
    const match = acc.kelas.match(/20\d\d/);
    if (match) return match[0];
  }

  // Estimasi dari NIM pola tahun (misal: 090311823... -> 2023, 090101824... -> 2024)
  if (cleanNim.length >= 9) {
    const sub = cleanNim.substring(7, 9);
    if (/^2[0-9]$/.test(sub)) {
      return `20${sub}`;
    }
  }

  return '-';
}

/**
 * Mengambil tautan laporan tugas akhir mahasiswa berdasarkan identitas/NIM atau data repositori/arsip.
 * Setiap mahasiswa memiliki tautan laporan masing-masing berdasarkan nama atau identitasnya.
 *
 * @param {string} nim
 * @param {string} [nama]
 * @param {Object|null} [titleObj]
 * @param {Array} [thesisRepositories]
 * @param {Array} [thesisArchives]
 * @returns {string}
 */
export function getStudentReportUrl(nim, nama = '', titleObj = null, thesisRepositories = [], thesisArchives = []) {
  const cleanNim = String(nim || '').trim();
  const cleanNama = String(nama || '').trim().toLowerCase();

  // 1. Cek langsung dari objek judul TA jika tersedia
  if (titleObj?.file_pdf_url) return titleObj.file_pdf_url;
  if (titleObj?.link_repo_unsri) return titleObj.link_repo_unsri;
  if (titleObj?.link_laporan) return titleObj.link_laporan;
  if (titleObj?.file_laporan) return titleObj.file_laporan;

  // 2. Cek dari repositori tugas akhir yang diunggah mahasiswa
  const repo = (thesisRepositories || []).find((r) => {
    const rNim = String(r?.penulis_nim || r?.nim || '').trim();
    const rNama = String(r?.penulis_nama || r?.nama || '').trim().toLowerCase();
    return (cleanNim && rNim === cleanNim) || (cleanNama && rNama === cleanNama);
  });
  if (repo?.file_pdf_url) return repo.file_pdf_url;
  if (repo?.link_repo_unsri) return repo.link_repo_unsri;

  // 3. Cek dari arsip repositori tugas akhir
  const arch = (thesisArchives || []).find((a) => {
    const aNim = String(a?.penulis_nim || a?.nim || '').trim();
    const aNama = String(a?.penulis_nama || a?.nama || '').trim().toLowerCase();
    return (cleanNim && aNim === cleanNim) || (cleanNama && aNama === cleanNama);
  });
  if (arch?.file_pdf_url) return arch.file_pdf_url;
  if (arch?.link_repo_unsri) return arch.link_repo_unsri;

  // 4. Default tautan individual spesifik per mahasiswa di Repositori UNSRI berdasarkan identitas / NIM atau nama
  if (cleanNim) {
    return `http://repository.unsri.ac.id/cgi/search/archive/simple?q=${encodeURIComponent(cleanNim)}`;
  }
  return `http://repository.unsri.ac.id/cgi/search/archive/simple?q=${encodeURIComponent(cleanNama)}`;
}

const stripNameTitles = (value = '') =>
  String(value || '')
    .split(',')[0]
    .replace(/\b(prof|dr|ir|h|hj)\b\.?/gi, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();

/**
 * Menentukan slot pembimbing (1 atau 2) untuk satu sesi bimbingan.
 * Memprioritaskan field `pembimbing`, lalu mencocokkan NIP / nama dosen dengan data pembimbing mahasiswa.
 *
 * @param {Object} consultation
 * @param {Object|null} [studentAdvisor]
 * @param {Object|null} [thesisTitle]
 * @returns {1|2|null}
 */
export function resolveConsultationAdvisorSlot(consultation, studentAdvisor = null, thesisTitle = null) {
  if (!consultation) return null;

  const rawPemb = String(consultation.pembimbing || '').toLowerCase().trim();
  if (rawPemb.includes('2')) return 2;
  if (rawPemb.includes('1')) return 1;

  if (!studentAdvisor && !thesisTitle) {
    return null;
  }

  const consNip = String(consultation.dosen_nip || consultation.id_dosen || '').trim();
  const consNama = stripNameTitles(consultation.dosen_nama);

  const d2Nip = String(studentAdvisor?.dospem2_nip || thesisTitle?.pembimbing_2_nip || '').trim();
  const d1Nip = String(studentAdvisor?.dospem1_nip || thesisTitle?.pembimbing_1_nip || '').trim();
  const d2Nama = stripNameTitles(studentAdvisor?.dospem2_nama || thesisTitle?.pembimbing_2_nama || thesisTitle?.pembimbing_2);
  const d1Nama = stripNameTitles(studentAdvisor?.dospem1_nama || thesisTitle?.pembimbing_1_nama || thesisTitle?.pembimbing_1);

  if (d2Nip && consNip && consNip === d2Nip) return 2;
  if (d1Nip && consNip && consNip === d1Nip) return 1;
  if (d2Nama && consNama && (d2Nama.includes(consNama) || consNama.includes(d2Nama))) return 2;
  if (d1Nama && consNama && (d1Nama.includes(consNama) || consNama.includes(d1Nama))) return 1;

  return 1;
}

/**
 * Menentukan posisi peran dosen yang sedang login (1 = Pembimbing 1, 2 = Pembimbing 2) terhadap mahasiswa tertentu.
 *
 * @param {Object|null} studentAdvisor
 * @param {Object|null} thesisTitle
 * @param {Object|null} currentUser
 * @returns {1|2|null}
 */
export function getDosenRoleForStudent(studentAdvisor = null, thesisTitle = null, currentUser = null) {
  if (!currentUser) return null;

  const cleanNip = String(currentUser.nip || currentUser.nim || '').trim();
  const cleanNama = stripNameTitles(currentUser.nama);

  const d1Nip = String(studentAdvisor?.dospem1_nip || thesisTitle?.pembimbing_1_nip || '').trim();
  const d2Nip = String(studentAdvisor?.dospem2_nip || thesisTitle?.pembimbing_2_nip || '').trim();
  const d1Nama = stripNameTitles(studentAdvisor?.dospem1_nama || thesisTitle?.pembimbing_1_nama || thesisTitle?.pembimbing_1);
  const d2Nama = stripNameTitles(studentAdvisor?.dospem2_nama || thesisTitle?.pembimbing_2_nama || thesisTitle?.pembimbing_2);

  if ((cleanNip && d1Nip === cleanNip) || (cleanNama && d1Nama && (d1Nama.includes(cleanNama) || cleanNama.includes(d1Nama)))) {
    return 1;
  }
  if ((cleanNip && d2Nip === cleanNip) || (cleanNama && d2Nama && (d2Nama.includes(cleanNama) || cleanNama.includes(d2Nama)))) {
    return 2;
  }
  return null;
}

/**
 * Menghitung rekapitulasi progres bimbingan mahasiswa terhadap syarat kelayakan sidang (dinamis: default 24 sesi, 12x per pembimbing)
 * @param {Array} consultations - Seluruh daftar bimbingan atau bimbingan mahasiswa bersangkutan
 * @param {string} studentNim - NIM mahasiswa (opsional jika array sudah difilter)
 * @param {Object} [options] - Opsi konfigurasi syarat bimbingan dinamis
 * @param {number} [options.minPerAdvisor] - Minimal sesi per pembimbing
 * @param {number} [options.minTotal] - Total minimal sesi kelayakan sidang
 * @param {Object|null} [options.studentAdvisor] - Data alokasi pembimbing mahasiswa (opsional)
 * @param {Object|null} [options.thesisTitle] - Data judul TA mahasiswa (opsional)
 */
export function calculateBimbinganEligibility(consultations = [], studentNim = '', options = {}) {
  let list = consultations || [];
  if (studentNim) {
    list = list.filter(c => String(c.mhs_nim || c.nim || '').trim() === String(studentNim).trim());
  }

  const minPerPembimbing = Number(options?.minPerAdvisor) > 0 
    ? Number(options.minPerAdvisor) 
    : getMinSessionsPerAdvisor();
  const minRequired = Number(options?.minTotal) > 0 
    ? Number(options.minTotal) 
    : (Number(options?.minPerAdvisor) > 0 ? Number(options.minPerAdvisor) * 2 : getMinTotalSessionsDefense());

  const studentAdvisor = options?.studentAdvisor || null;
  const thesisTitle = options?.thesisTitle || null;

  const isPemb1 = (c) => resolveConsultationAdvisorSlot(c, studentAdvisor, thesisTitle) === 1;
  const isPemb2 = (c) => resolveConsultationAdvisorSlot(c, studentAdvisor, thesisTitle) === 2;

  // Sesi yang terhitung (status sudah dievaluasi: Mayor, Minor, Diterima)
  const evaluatedSessions = list.filter(isConsultationEvaluated);
  const pendingSessions = list.filter(
    (c) => !isConsultationEvaluated(c) && String(c?.status || '').toLowerCase().trim() !== 'ditolak'
  );

  const countPemb1 = evaluatedSessions.filter(isPemb1).length;
  const countPemb2 = evaluatedSessions.filter(isPemb2).length;
  const pendingPemb1 = pendingSessions.filter(isPemb1).length;
  const pendingPemb2 = pendingSessions.filter(isPemb2).length;
  const totalEvaluated = countPemb1 + countPemb2;

  const approvedPemb1 = Math.min(countPemb1, minPerPembimbing);
  const approvedPemb2 = Math.min(countPemb2, minPerPembimbing);
  const progressPercent = Math.min(100, Math.round(((approvedPemb1 + approvedPemb2) / minRequired) * 100));

  // Cek apakah masing-masing pembimbing sudah pernah memberikan status ACC 'Disetujui'
  const hasAccPemb1 = evaluatedSessions.some(c => isPemb1(c) && isConsultationApproved(c));
  const hasAccPemb2 = evaluatedSessions.some(c => isPemb2(c) && isConsultationApproved(c));

  const isEligibleForDefense =
    countPemb1 >= minPerPembimbing &&
    countPemb2 >= minPerPembimbing &&
    hasAccPemb1 &&
    hasAccPemb2;

  return {
    countPemb1,
    countPemb2,
    pendingPemb1,
    pendingPemb2,
    totalEvaluated,
    totalConsultations: list.length,
    minPerPembimbing,
    minRequired,
    progressPercent,
    isEligibleForDefense,
    hasAccPemb1,
    hasAccPemb2
  };
}

/**
 * Memeriksa apakah opsi status 'Diterima' (ACC Bimbingan) boleh dipilih oleh dosen
 * Aturan: Hanya boleh dipilih jika mahasiswa telah menyelesaikan minimal target sesi bimbingan dengan pembimbing ini
 * @param {Array} studentConsultationsWithAdvisor - Daftar bimbingan mahasiswa bersama dosen pembimbing ini
 * @param {Object} [options] - Opsi konfigurasi syarat
 * @param {number} [options.minPerAdvisor] - Minimal sesi per pembimbing
 * @returns {{ canAccept: boolean, sessionCount: number, minRequired: number, remainingSessions: number }}
 */
export function checkCanAdvisorAccept(studentConsultationsWithAdvisor = [], options = {}) {
  const minRequired = Number(options?.minPerAdvisor) > 0 
    ? Number(options.minPerAdvisor) 
    : getMinSessionsPerAdvisor();
  const validList = (studentConsultationsWithAdvisor || []).filter(
    (c) => String(c?.status || '').toLowerCase().trim() !== 'ditolak'
  );
  const sessionCount = validList.length;
  const canAccept = sessionCount >= minRequired;
  const remainingSessions = Math.max(0, minRequired - sessionCount);

  return {
    canAccept,
    sessionCount,
    minRequired,
    remainingSessions
  };
}

/**
 * Memeriksa kelayakan mahasiswa masuk daftar jadwal sidang tugas akhir.
 *
 * Persyaratan utama kelayakan sidang:
 * 1. Sudah bimbingan minimal target di Pembimbing 1 (countPemb1 >= minPerAdvisor).
 * 2. Sudah bimbingan minimal target di Pembimbing 2 (countPemb2 >= minPerAdvisor).
 * 3. Pembimbing 1 sudah memberikan status 'Disetujui' (ACC) pada sesi bimbingan.
 * 4. Pembimbing 2 sudah memberikan status 'Disetujui' (ACC) pada sesi bimbingan.
 * (Judul TA tetap diselesaikan/dimuat otomatis bila sudah terdaftar di thesisTitles atau studentAdvisors,
 *  namun tidak memblokir mahasiswa yang sudah memenuhi 100% bimbingan & ACC kedua pembimbing).
 *
 * @param {Object} params
 * @param {string} params.studentNim - NIM mahasiswa
 * @param {Array} params.consultations - Daftar seluruh bimbingan
 * @param {Array} params.thesisTitles - Daftar judul TA
 * @param {Array} params.studentAdvisors - Daftar alokasi dospem mahasiswa
 * @param {Object} [params.options] - Opsi konfigurasi syarat
 * @returns {{ isEligible: boolean, hasTitle: boolean, reason: string, judul: string, stats: Object }}
 */
export function checkStudentDefenseEligibility({
  studentNim,
  consultations = [],
  thesisTitles = [],
  studentAdvisors = [],
  options = {}
}) {
  const nim = String(studentNim || '').trim().replace(/^'+/, '');
  if (!nim) {
    return { isEligible: false, hasTitle: false, reason: 'NIM mahasiswa tidak valid.', judul: '', stats: null };
  }

  // Ambil data judul & pembimbing jika sudah tersedia (tidak wajib memblokir jika bimbingan sudah ACC penuh)
  const titleMatches = (thesisTitles || []).filter(
    t => t && String(t.mhs_nim || '').trim().replace(/^'+/, '') === nim && t.status !== 'ditolak' && !isPlaceholderThesisTitle(t.judul)
  );
  const titleObj =
    titleMatches.find(t => t.status === 'disetujui' || t.status === 'judul_fix') ||
    titleMatches[0] ||
    null;
  const advRec = (studentAdvisors || []).find(sa => String(sa.student_nim || '').trim().replace(/^'+/, '') === nim) || null;
  const rawJudul = (titleObj?.judul || (!isPlaceholderThesisTitle(advRec?.judul_ta) ? advRec?.judul_ta : '') || '').trim();

  const isPlaceholderJudul = !rawJudul ||
    isPlaceholderThesisTitle(rawJudul) ||
    (rawJudul === 'Rancang Bangun Sistem Informasi Manajemen Tugas Akhir & Peminjaman Ruang Sidang FASILKOM UNSRI' && !titleObj);
  const judul = isPlaceholderJudul ? '' : rawJudul;

  // Syarat 1: Bimbingan minimal di masing-masing dospem (sertakan context studentAdvisor & thesisTitle)
  const effectiveOptions = {
    ...options,
    studentAdvisor: options?.studentAdvisor || advRec,
    thesisTitle: options?.thesisTitle || titleObj,
  };
  const stats = calculateBimbinganEligibility(consultations, nim, effectiveOptions);
  const { countPemb1, countPemb2, hasAccPemb1, hasAccPemb2, minPerPembimbing } = stats;

  const passedCount1 = countPemb1 >= minPerPembimbing;
  const passedCount2 = countPemb2 >= minPerPembimbing;

  if (!passedCount1 || !passedCount2) {
    return {
      isEligible: false,
      hasTitle: Boolean(judul),
      reason: `Jumlah bimbingan belum memenuhi target (Pembimbing 1: ${countPemb1}/${minPerPembimbing}, Pembimbing 2: ${countPemb2}/${minPerPembimbing}).`,
      judul,
      stats
    };
  }

  // Syarat 2: Kedua dospem sudah memberikan konfirmasi status 'Disetujui'
  if (!hasAccPemb1 || !hasAccPemb2) {
    const unaccepted = [];
    if (!hasAccPemb1) unaccepted.push('Pembimbing 1');
    if (!hasAccPemb2) unaccepted.push('Pembimbing 2');
    return {
      isEligible: false,
      hasTitle: Boolean(judul),
      reason: `Belum mendapatkan konfirmasi status 'Disetujui' dari ${unaccepted.join(' dan ')}.`,
      judul,
      stats
    };
  }

  return {
    isEligible: true,
    hasTitle: Boolean(judul),
    reason: judul
      ? 'Memenuhi seluruh persyaratan bimbingan dan judul Tugas Akhir.'
      : 'Memenuhi syarat minimal bimbingan & disetujui kedua pembimbing (judul TA dapat dilengkapi pada formulir).',
    judul,
    stats
  };
}
