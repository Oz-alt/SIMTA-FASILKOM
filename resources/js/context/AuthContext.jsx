import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { playNotificationSound } from '../lib/notificationSound.js';
import {
  MOCK_USERS,
  MOCK_THESIS_STAGES,
  MOCK_BOOKINGS,
  MOCK_HISTORICAL_TITLES,
  MOCK_BUILDINGS,
  MOCK_ROOMS,
  MOCK_ROOM_PRIORITIES,
  MOCK_NOTIFICATIONS,
  MOCK_DEPARTMENTS,
  MOCK_THESIS_ARCHIVES,
  MOCK_THESIS_REPOSITORIES,
  MOCK_CONSULTATIONS,
  MOCK_ADVISORS,
  MOCK_STUDENT_ADVISORS,
  MOCK_DEFENSE_SCHEDULES,
  MOCK_BIMBINGAN_REMINDER_LOGS
} from '../services/mockData.js';
import { calculateBimbinganReminder } from '../lib/bimbinganReminder.js';
import { 
  checkStudentDefenseEligibility, 
  getMinSessionsPerAdvisor, 
  getMinTotalSessionsDefense, 
  setMinSessionsRequirement 
} from '../lib/consultationUtils.js';
import { preProcessTitle } from '../services/titleService.js';

const AuthContext = createContext();

// ── Migrasi sekali jalan: bersihkan seluruh data pengujian untuk peluncuran bersih ──
const runCleanDeploymentMigration = () => {
  const FLAG = 'simta_clean_deploy_reset_v2';
  try {
    if (typeof window === 'undefined' || localStorage.getItem(FLAG)) return;

    const keysToClear = [
      'simta_thesis_titles',
      'simta_consultations',
      'simta_notifications',
      'simta_read_notification_ids',
      'simta_defense_schedules',
      'simta_dismissed_auto_schedules',
      'simta_bimbingan_reminders',
      'simta_submission_broadcast_logs',
      'simta_thesis_repositories',
      'simta_bookings',
      'simta_password_reset_requests',
      'simta_password_reset_logs',
      'simta_system_activities',
      'simta_admin_templates',
      'simta_admin_documents',
      'simta_admin_sops',
      'simta_admin_cms',
      'simta_student_credentials_v1',
      'simta_registered_users',
      'simta_advisors',
      'simta_student_advisors'
    ];
    keysToClear.forEach(k => {
      try { localStorage.removeItem(k); } catch {}
    });

    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('simta_read_notif_ids_') || key.startsWith('simta_notif_read_'))) {
          localStorage.removeItem(key);
        }
      }
    } catch {}

    // Putus sesi mahasiswa lama di browser agar metadata akun percobaan tidak ikut tersinkron ulang ke server
    try {
      const activeRaw = localStorage.getItem('simta_active_user');
      if (activeRaw) {
        const parsedUser = JSON.parse(activeRaw);
        if (String(parsedUser?.role || '').toLowerCase() === 'mahasiswa') {
          localStorage.removeItem('simta_active_user');
        }
      }
    } catch {}

    localStorage.setItem(FLAG, '1');
  } catch {}
};

runCleanDeploymentMigration();

import { supabase, isSupabaseConfigured } from '../services/supabase.js';
import { hasActiveWriteMutation } from '../services/laravelClient.js';
import {
  broadcastRealtimeNotification,
  subscribeToRealtimeNotifications,
  shouldTriggerRealtimeEvent,
  buildBimbinganStatusDedupKey
} from '../services/realtimeNotificationBus.js';
import {
  getStudentCredential,
  getCachedStudentCredential,
  saveStudentCredential,
  verifyStudentPassword,
  normalizeNim,
  normalizeStudentAngkatan,
  normalizeStudentAccountStatus,
  sanitizeStudentAvatarUrl,
  hydrateStudentProfileMeta,
  resetCredentialCache
} from '../services/studentCredentials.js';
import { isValidNonDummyPhone } from '../lib/whatsappHelper.js';
import {
  buildStudentDefenseNotification,
  isAssignedDefenseSchedule,
  isPlaceholderThesisTitle,
  normalizeDefenseScheduleRecord,
  normalizeDefenseScheduleStatus,
  getPrimaryStudentDefenseSchedule,
  resolveDefenseScheduleTitle
} from '../lib/defenseScheduleUtils.js';
import {
  normalizeSessionRole,
  getTabSessionOwner,
  setTabSessionOwner,
  clearTabSessionOwner,
  getStoredActiveUser,
  detectTabSessionMismatch
} from '../lib/sessionIsolation.js';

const VALID_SIMTA_ROLES = new Set(['mahasiswa', 'dosen', 'kaprodi', 'admin']);

export const normalizeUserRole = (role) => normalizeSessionRole(role);

const syncServerSimtaSession = async (identifier, password) => {
  if (typeof window === 'undefined' || !window.axios) {
    return null;
  }

  const payload = {
    identifier: String(identifier || '').trim(),
    password: String(password || '').trim(),
  };

  try {
    const res = await window.axios.post('/simta-session/login', payload);
    return res?.data?.user || null;
  } catch (err) {
    if (err?.response?.status === 419) {
      try {
        await window.axios.get('/');
        const retryRes = await window.axios.post('/simta-session/login', payload);
        return retryRes?.data?.user || null;
      } catch (retryErr) {
        console.warn('Retry sync sesi gagal setelah 419:', retryErr);
        return null;
      }
    }
    console.warn('Sync server simta session warning:', err?.response?.data?.message || err?.message);
    return null;
  }
};

const generateRowId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `title-${Date.now()}`;
};

/**
 * Menyeragamkan satu baris tabel `thesis_titles` menjadi bentuk yang dipakai halaman.
 * Tabel asli hanya punya kolom inti, jadi field turunan diisi default yang aman.
 */
const normalizeThesisTitleRecord = (row) => {
  if (!row) return row;
  const score = row.skor_kemiripan_terakhir ?? row.skor_similarity ?? 0;
  const d1Nama = row.pembimbing_1_nama || row.pembimbing_1 || '';
  const d2Nama = row.pembimbing_2_nama || row.pembimbing_2 || '';
  const cred = row.mhs_nim ? getCachedStudentCredential(row.mhs_nim) : null;
  const normalizedKelas = normalizeStudentAngkatan(cred?.kelas || row.angkatan || row.mhs_kelas || '');

  return {
    ...row,
    judul: row.judul || '',
    deskripsi: row.deskripsi || '',
    abstrak: row.abstrak || row.deskripsi || '',
    judul_processed: row.judul_processed || '',
    status: (row.status === 'disetujui' || row.status === 'judul_fix' || row.rekomendasi_dospem_status === 'direkomendasikan') ? 'disetujui' : 'diajukan',
    skor_kemiripan_terakhir: Number(score) || 0,
    mhs_nim: row.mhs_nim || '',
    mhs_nama: cred?.nama || row.mhs_nama || '',
    mhs_kelas: normalizedKelas,
    prodi: cred?.prodi || row.prodi || 'D3 Manajemen Informatika',
    angkatan: normalizedKelas,
    pembimbing_1_nip: row.pembimbing_1_nip || '',
    pembimbing_2_nip: row.pembimbing_2_nip || '',
    pembimbing_1_nama: d1Nama,
    pembimbing_2_nama: d2Nama,
    pembimbing_1: d1Nama,
    pembimbing_2: d2Nama,
    dospem_confirmed: Boolean(row.dospem_confirmed),
    catatan_kaprodi: '',
    catatan_dospem: '',
    rekomendasi_dospem_status: row.rekomendasi_dospem_status === 'direkomendasikan' ? 'direkomendasikan' : 'menunggu_validasi',
    riwayat_revisi: Array.isArray(row.riwayat_revisi) ? row.riwayat_revisi : [],
    status_kelulusan: row.status_kelulusan || 'aktif_proses',
    status_sidang: row.status_sidang || 'bimbingan',
    jadwal_sidang: row.jadwal_sidang || null,
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || row.created_at || new Date().toISOString()
  };
};

/**
 * Melengkapi identitas mahasiswa & dosen dari tabel profiles / student_advisors
 * untuk baris lama yang hanya menyimpan profile_id.
 */
const enrichThesisTitleRecord = (title, profiles = [], advisorRows = []) => {
  if (!title) return title;

  const profile = (profiles || []).find(p =>
    (title.profile_id && String(p.id) === String(title.profile_id)) ||
    (title.mhs_nim && String(p.nim || p.nip || '') === String(title.mhs_nim))
  );
  const advisorRow = (advisorRows || []).find(sa =>
    title.mhs_nim && String(sa.student_nim || '').trim() === String(title.mhs_nim).trim()
  );

  const mhsNim = title.mhs_nim || profile?.nim || profile?.nip || advisorRow?.student_nim || '';
  const cred = mhsNim ? getCachedStudentCredential(mhsNim) : null;
  const mhsNama = cred?.nama || title.mhs_nama || profile?.nama || advisorRow?.student_nama || '';

  if (!mhsNama && !mhsNim) return title;

  const resolvedKelas = normalizeStudentAngkatan(
    cred?.kelas || title.angkatan || title.mhs_kelas || profile?.kelas || advisorRow?.kelas || ''
  );

  const d1Nip = title.pembimbing_1_nip || advisorRow?.dospem1_nip || '';
  const d2Nip = title.pembimbing_2_nip || advisorRow?.dospem2_nip || '';
  const d1Nama = title.pembimbing_1_nama || title.pembimbing_1 || advisorRow?.dospem1_nama || (d1Nip === '198410012009121005' ? 'Dr. Abdiansah, S.Kom., M.Cs.' : '');
  const d2Nama = title.pembimbing_2_nama || title.pembimbing_2 || advisorRow?.dospem2_nama || (d2Nip === '199306042024062006' ? 'Yesinta Florencia, S.Kom., M.Kom.' : '');

  return {
    ...title,
    mhs_nama: mhsNama,
    mhs_nim: mhsNim,
    mhs_kelas: resolvedKelas,
    angkatan: resolvedKelas,
    pembimbing_1_nip: d1Nip,
    pembimbing_1_nama: d1Nama,
    pembimbing_1: d1Nama,
    pembimbing_2_nip: d2Nip,
    pembimbing_2_nama: d2Nama,
    pembimbing_2: d2Nama,
    prodi: cred?.prodi || title.prodi || profile?.prodi || advisorRow?.prodi || 'D3 Manajemen Informatika'
  };
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * profile_id hanya boleh diisi bila memang UUID milik baris public.profiles.
 * Akun hasil login lokal memakai id seperti `user-mhs-...` yang akan melanggar FK.
 */
const toProfileUuid = (value) => (value && UUID_PATTERN.test(String(value)) ? String(value) : null);

/** Kolom inti yang dijamin ada di tabel asli (sebelum migrasi). */
const buildMinimalThesisTitlePayload = (title) => ({
  id: title.id,
  profile_id: toProfileUuid(title.profile_id),
  judul: title.judul || '',
  deskripsi: title.deskripsi || '',
  judul_processed: title.judul_processed || '',
  status: title.status || 'tinjauan',
  skor_kemiripan_terakhir: Number(title.skor_kemiripan_terakhir) || 0,
  updated_at: new Date().toISOString()
});

const isMissingColumnError = (error) => {
  if (!error) return false;
  const code = String(error.code || '');
  const message = String(error.message || '');
  return code === '42703' || code === 'PGRST204' || message.includes('does not exist') || message.includes('Could not find the');
};

/** Payload tulis ke Supabase: hanya kolom yang benar-benar ada di tabel. */
const buildThesisTitlePayload = (title) => ({
  id: title.id,
  profile_id: toProfileUuid(title.profile_id),
  judul: title.judul || '',
  deskripsi: title.deskripsi || '',
  abstrak: title.abstrak || title.deskripsi || '',
  judul_processed: title.judul_processed || '',
  status: title.status || 'tinjauan',
  skor_kemiripan_terakhir: Number(title.skor_kemiripan_terakhir) || 0,
  mhs_nim: title.mhs_nim || null,
  mhs_nama: title.mhs_nama || null,
  mhs_kelas: title.mhs_kelas || null,
  prodi: title.prodi || 'D3 Manajemen Informatika',
  angkatan: title.angkatan || null,
  pembimbing_1_nip: title.pembimbing_1_nip || null,
  pembimbing_1_nama: title.pembimbing_1_nama || title.pembimbing_1 || null,
  pembimbing_2_nip: title.pembimbing_2_nip || null,
  pembimbing_2_nama: title.pembimbing_2_nama || title.pembimbing_2 || null,
  dospem_confirmed: Boolean(title.dospem_confirmed),
  dospem_confirmed_at: title.dospem_confirmed_at || null,
  catatan_kaprodi: title.catatan_kaprodi || '',
  catatan_dospem: title.catatan_dospem || '',
  rekomendasi_dospem_status: title.rekomendasi_dospem_status || null,
  rekomendasi_oleh: title.rekomendasi_oleh || null,
  riwayat_revisi: Array.isArray(title.riwayat_revisi) ? title.riwayat_revisi : [],
  status_kelulusan: title.status_kelulusan || 'aktif_proses',
  status_sidang: title.status_sidang || 'bimbingan',
  nilai_sidang: title.nilai_sidang || null,
  tanggal_lulus: title.tanggal_lulus || null,
  no_sk_lulus: title.no_sk_lulus || null,
  jadwal_sidang: title.jadwal_sidang || null,
  updated_at: new Date().toISOString()
});

// Data Resmi Homebase Dosen D3 Manajemen Informatika (Pendidikan & Jabatan Fungsional)
export const OFFICIAL_DOSEN_HOMEBASE = {
  '198410012009121005': { pendidikan: 'S3', jabatan_fungsional: 'Lektor Kepala' },
  '198810052023212046': { pendidikan: 'S2', jabatan_fungsional: 'Asisten Ahli' },
  '198803052019031010': { pendidikan: 'S2', jabatan_fungsional: 'Lektor' },
  '199012222024062001': { pendidikan: 'S2', jabatan_fungsional: 'Asisten Ahli' },
  '198910142023211013': { pendidikan: 'S2', jabatan_fungsional: 'Asisten Ahli' },
  '198303182023212034': { pendidikan: 'S2', jabatan_fungsional: 'Asisten Ahli' },
  '198906262024212001': { pendidikan: 'S2', jabatan_fungsional: 'Asisten Ahli' },
  '198712032022031006': { pendidikan: 'S3', jabatan_fungsional: 'Asisten Ahli' },
  '199206092019032025': { pendidikan: 'S2', jabatan_fungsional: 'Lektor' },
  '198201022024211001': { pendidikan: 'S2', jabatan_fungsional: 'Asisten Ahli' },
  '198710092024211001': { pendidikan: 'S2', jabatan_fungsional: 'Asisten Ahli' },
  '199306042024062006': { pendidikan: 'S2', jabatan_fungsional: 'Tenaga Pengajar' }
};

/**
 * Helper pembersih gelar akademik dosen untuk perbandingan nama yang akurat
 */
export const stripAcademicTitles = (str) => String(str || '')
  .toLowerCase()
  .replace(/\b(prof|dr|ir|drs|dra|s\s*\.?\s*kom|s\s*\.?\s*t|s\s*\.?\s*si|m\s*\.?\s*kom|m\s*\.?\s*cs|m\s*\.?\s*t|m\s*\.?\s*si|m\s*\.?\s*sc|ph\s*\.?\s*d|mt|st)\b\.?/gi, ' ')
  .replace(/[^a-z0-9]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

export const isGenericDosenPlaceholder = (name) => {
  const s = String(name || '').trim().toLowerCase();
  return !s || s === '-' || s === 'dosen pembimbing' || s === 'dosen pembimbing 1' || s === 'dosen pembimbing 2' || s === 'pembimbing 1' || s === 'pembimbing 2' || s === 'pembimbing';
};

/**
 * Memeriksa apakah user (dosen) yang aktif merupakan target dosen pembimbing
 * yang berhak merespons / memvalidasi sesi bimbingan tertentu.
 */
export const isTargetAdvisorForConsultation = (cons, user, studentAdvisors = [], advisors = [], thesisTitles = []) => {
  if (!cons || !user) return false;
  if (user.role === 'mahasiswa') return false;

  const userNip = String(user.nip || user.nim || '').trim();
  const userCleanNama = stripAcademicTitles(user.nama);

  // 1. Tentukan peran pembimbing tujuan sesi ini (Pembimbing 1 atau Pembimbing 2)
  const isPemb2 = String(cons.pembimbing || '').includes('2');

  // 2. Ambil data alokasi pembimbing 1 & 2 dari studentAdvisors / thesisTitles
  const mhsNim = String(cons.mhs_nim || '').trim();
  let assignedDospem1 = null;
  let assignedDospem2 = null;

  if (mhsNim) {
    const sa = (studentAdvisors || []).find(s => String(s.student_nim || '').trim() === mhsNim);
    const tt = (thesisTitles || []).find(t => String(t.mhs_nim || '').trim() === mhsNim && t.status !== 'ditolak');

    const d1Nip = String(sa?.dospem1_nip || tt?.pembimbing_1_nip || '').trim();
    const d2Nip = String(sa?.dospem2_nip || tt?.pembimbing_2_nip || '').trim();
    const d1Nama = String(sa?.dospem1_nama || tt?.pembimbing_1_nama || tt?.pembimbing_1 || '').trim();
    const d2Nama = String(sa?.dospem2_nama || tt?.pembimbing_2_nama || tt?.pembimbing_2 || '').trim();

    assignedDospem1 = { nip: d1Nip, nama: d1Nama };
    assignedDospem2 = { nip: d2Nip, nama: d2Nama };
  }

  const targetAdvisor = isPemb2 ? assignedDospem2 : assignedDospem1;
  const otherAdvisor = isPemb2 ? assignedDospem1 : assignedDospem2;

  // 3. PENTING: Cek eksklusi terhadap pembimbing LAINNYA.
  // Jika pengguna saat ini cocok dengan pembimbing lawannya, maka mutlak TIDAK BOLEH memvalidasi!
  if (otherAdvisor) {
    const otherNip = String(otherAdvisor.nip || '').trim();
    const otherCleanNama = stripAcademicTitles(otherAdvisor.nama);

    if (userNip && otherNip && userNip === otherNip) {
      return false;
    }
    if (userCleanNama && otherCleanNama && !isGenericDosenPlaceholder(otherAdvisor.nama)) {
      if (userCleanNama === otherCleanNama || userCleanNama.includes(otherCleanNama) || otherCleanNama.includes(userCleanNama)) {
        return false;
      }
    }
  }

  // 4. Cek kecocokan pengguna dengan TARGET pembimbing yang dituju
  // 4a. Dari data alokasi mahasiswa
  if (targetAdvisor) {
    const targetNip = String(targetAdvisor.nip || '').trim();
    const targetCleanNama = stripAcademicTitles(targetAdvisor.nama);

    if (userNip && targetNip && userNip === targetNip) {
      return true;
    }
    if (userCleanNama && targetCleanNama && !isGenericDosenPlaceholder(targetAdvisor.nama)) {
      if (userCleanNama === targetCleanNama || userCleanNama.includes(targetCleanNama) || targetCleanNama.includes(userCleanNama)) {
        return true;
      }
    }
  }

  // 4b. Dari record konsultasi itu sendiri (cons.dosen_nip / cons.dosen_nama)
  const consNip = String(cons.dosen_nip || '').trim();
  const consCleanNama = stripAcademicTitles(cons.dosen_nama);

  if (userNip && consNip && userNip === consNip) {
    return true;
  }
  if (userCleanNama && consCleanNama && !isGenericDosenPlaceholder(cons.dosen_nama)) {
    if (userCleanNama === consCleanNama || userCleanNama.includes(consCleanNama) || consCleanNama.includes(userCleanNama)) {
      return true;
    }
  }

  return false;
};

/**
 * Daftar ID notifikasi yang telah ditandai sudah dibaca atau dihapus pengguna
 * Disimpan di localStorage agar tidak kembali muncul setelah reload / sync Supabase
 */
export const getUserReadNotifKey = (user = null) => {
  let target = user;
  if (!target && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem('simta_active_user');
      if (raw) target = JSON.parse(raw);
    } catch { }
  }
  const uid = target?.id || target?.nim || target?.nip || target?.email || target?.role || 'guest';
  return `simta_read_notif_ids_${String(uid).trim()}`;
};

export const getReadNotificationIds = (user = null) => {
  try {
    const saved = localStorage.getItem(getUserReadNotifKey(user));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch { }
  return new Set();
};

export const addReadNotificationIds = (idsToAdd = [], currentUser = null, options = {}) => {
  try {
    const { syncRemote = true } = options || {};
    const key = getUserReadNotifKey(currentUser);
    const current = getReadNotificationIds(currentUser);
    let hasAdded = false;
    (idsToAdd || []).forEach(id => {
      if (id !== undefined && id !== null) {
        const cleanId = String(id).trim();
        if (cleanId && !current.has(cleanId)) {
          current.add(cleanId);
          hasAdded = true;
        }
      }
    });
    if (!hasAdded) {
      return false;
    }

    const arr = Array.from(current);
    localStorage.setItem(key, JSON.stringify(arr));

    if (syncRemote && isSupabaseConfigured && supabase && key !== 'simta_read_notif_ids_guest') {
      (async () => {
        try {
          await supabase.from('admin_cms').upsert([{
            id: key,
            judul: `Read Notifications (${key})`,
            kategori: 'notification_read_ids',
            isi: JSON.stringify(arr),
            updated_at: new Date().toISOString()
          }], { onConflict: 'id' });
        } catch {}
      })();
    }
    return true;
  } catch { }
  return false;
};

/**
 * Memeriksa apakah suatu notifikasi ditujukan untuk pengguna aktif
 */
export const isNotificationForUser = (n, currentUser, checkUnreadOnly = true) => {
  if (!n || !currentUser) return false;
  if (checkUnreadOnly && n.is_read) return false;

  // Bersihkan notifikasi mock dummy lama & fitur catatan revisi judul dosen yang sudah dihapus
  if (n.id === 'notif-1' || n.id === 'notif-2' || n.is_mock) return false;
  if (
    n.title === 'Judul TA Disetujui!' ||
    n.title === 'Peminjaman Ruangan Disetujui' ||
    n.title === 'Catatan Revisi Judul dari Dosen'
  ) {
    return false;
  }

  if (currentUser.role === 'admin') {
    return (
      n.recipient_role === 'admin' ||
      n.target_role === 'admin' ||
      String(n.profile_id) === String(currentUser.id) ||
      String(n.recipient_id) === String(currentUser.id)
    );
  }

  if (currentUser.role === 'kaprodi') {
    if (n.recipient_role === 'mahasiswa' || n.recipient_role === 'dosen') return false;
    if (String(n.id || '').endsWith('-mhs') || n.title === 'Usulan Judul Disetujui (ACC) Dosen') return false;
    if (n.related_type === 'bimbingan_masuk' || n.related_type === 'bimbingan_status' || n.related_type === 'consultation' || n.related_type === 'bimbingan_reminder') {
      return false;
    }
    return (
      n.recipient_role === 'kaprodi' ||
      n.recipient_role === 'all' ||
      n.related_type === 'thesis_title' ||
      n.related_type === 'thesis_title_revised' ||
      n.related_type === 'thesis_title_cancelled' ||
      n.related_type === 'kaprodi_bimbingan_inactivity_alert' ||
      n.related_type === 'kaprodi_siap_sidang_alert' ||
      n.related_type === 'similarity_warning' ||
      n.related_type === 'kaprodi_monitoring'
    );
  }

  if (currentUser.role === 'mahasiswa') {
    if (n.recipient_role && n.recipient_role !== 'mahasiswa' && n.recipient_role !== 'all') return false;
    if (n.recipient_nim && currentUser.nim) {
      return String(n.recipient_nim).trim() === String(currentUser.nim).trim();
    }
    if (n.profile_id && (String(n.profile_id) === String(currentUser.id) || String(n.profile_id) === String(currentUser.nim))) {
      return true;
    }
    return !n.recipient_role || n.recipient_role === 'mahasiswa';
  }

  if (currentUser.role === 'dosen') {
    if (n.recipient_role === 'mahasiswa' || n.recipient_role === 'kaprodi') return false;
    const cleanNip = String(currentUser.nip || currentUser.nim || '').trim();
    const cleanNama = (currentUser.nama || '').toLowerCase().replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '').trim();

    if (n.recipient_nip && cleanNip && String(n.recipient_nip).trim() === cleanNip) {
      return true;
    }
    if (n.dosen_nama && cleanNama) {
      const cleanNotifNama = n.dosen_nama.toLowerCase().replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '').trim();
      if (cleanNotifNama.includes(cleanNama) || cleanNama.includes(cleanNotifNama)) {
        return true;
      }
    }
    if (n.recipient_role === 'dosen') {
      return !n.recipient_nip || (cleanNip && String(n.recipient_nip).trim() === cleanNip);
    }
    return false;
  }

  return false;
};

export function AuthProvider({ children }) {
  // Helper to sanitize profile names to guarantee full name and correct role are used
  const sanitizeProfile = (user) => {
    if (!user) return null;
    let cleanNama = user.nama;

    // Kaprodi: Dr. Abdiansah, S.Kom., M.Cs. (Login dengan username Koprodi)
    if (user.role === 'kaprodi' || user.id === 'user-kaprodi-abdiansah' || (user.username && user.username.toLowerCase() === 'koprodi')) {
      const { link_wa_group: _removedWa, ...restUser } = user;
      let userPhone = user.no_hp;
      if (!userPhone) {
        try {
          const advs = JSON.parse(localStorage.getItem('simta_advisors') || '[]');
          const matched = advs.find(a => String(a.nip) === '198410012009121005');
          userPhone = matched?.no_hp || '0895-3787-34847';
        } catch {
          userPhone = '0895-3787-34847';
        }
      }
      return {
        ...restUser,
        id: 'user-kaprodi-abdiansah',
        username: 'Koprodi',
        nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
        role: 'kaprodi',
        email: user.email || 'koprodi@unsri.ac.id',
        nip: '198410012009121005',
        nim: '198410012009121005',
        kelas: user.kelas || 'Dosen / Kaprodi',
        jabatan_fungsional: user.jabatan_fungsional || user.kelas || 'Dosen / Kaprodi',
        prodi: user.prodi || 'D3 Manajemen Informatika',
        no_hp: userPhone || user.no_hp || '0895-3787-34847'
      };
    }

    // Dosen Dr. Abdiansah or any NIP 198410012009121005 (Login dengan NIP & Password NIP)
    if (user.role === 'dosen') {
      const isAbdiansah = user.nip === '198410012009121005' || user.nim === '198410012009121005' || (user.email && user.email.toLowerCase() === 'abdiansah@unsri.ac.id') || user.id === 'user-dosen-abdiansah';
      if (isAbdiansah) {
        let waLink = user.link_wa_group;
        let userPhone = user.no_hp;
        let keahlianList = user.keahlian;
        let jfVal = (user.jabatan_fungsional && user.jabatan_fungsional !== 'Dosen Pembimbing') ? user.jabatan_fungsional : null;
        try {
          const advs = JSON.parse(localStorage.getItem('simta_advisors') || '[]');
          const matched = advs.find(a => String(a.nip) === '198410012009121005');
          if (!waLink) waLink = matched?.link_wa_group || 'https://chat.whatsapp.com/E8JElpcoGjPOAwz4cRg6nl';
          if (!userPhone) userPhone = matched?.no_hp || '0895-3787-34847';
          if (!keahlianList && matched?.keahlian) keahlianList = matched.keahlian;
          if (!jfVal && matched?.jabatan_fungsional && matched.jabatan_fungsional !== 'Dosen Pembimbing') {
            jfVal = matched.jabatan_fungsional;
          }
        } catch {
          if (!waLink) waLink = 'https://chat.whatsapp.com/E8JElpcoGjPOAwz4cRg6nl';
          if (!userPhone) userPhone = '0895-3787-34847';
        }
        if (!jfVal) jfVal = 'Lektor Kepala';

        return {
          ...user,
          id: 'user-dosen-abdiansah',
          nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
          role: 'dosen',
          email: 'abdiansah@unsri.ac.id',
          nip: '198410012009121005',
          nim: '198410012009121005',
          kelas: jfVal,
          jabatan_fungsional: jfVal,
          keilmuan: user.keilmuan || (Array.isArray(keahlianList) ? keahlianList.join(', ') : (keahlianList || 'Kecerdasan Buatan, Pemrosesan Bahasa Alami')),
          keahlian: keahlianList || ['Kecerdasan Buatan', 'Pemrosesan Bahasa Alami'],
          prodi: user.prodi || 'D3 Manajemen Informatika',
          no_hp: userPhone || user.no_hp || '0895-3787-34847',
          link_wa_group: waLink || 'https://chat.whatsapp.com/E8JElpcoGjPOAwz4cRg6nl'
        };
      }

      const uNip = user.nip || user.nim;
      let waLink = user.link_wa_group;
      let userPhone = user.no_hp;
      let keahlianList = user.keahlian;
      let jfVal = (user.jabatan_fungsional && user.jabatan_fungsional !== 'Dosen Pembimbing') ? user.jabatan_fungsional : null;
      let matched = null;
      if (uNip) {
        try {
          const advs = JSON.parse(localStorage.getItem('simta_advisors') || '[]');
          matched = advs.find(a => String(a.nip) === String(uNip));
          if (!waLink) waLink = matched?.link_wa_group || '';
          if (!userPhone) userPhone = matched?.no_hp || '';
          if (!keahlianList && matched?.keahlian) keahlianList = matched.keahlian;
          if (!jfVal && matched?.jabatan_fungsional && matched.jabatan_fungsional !== 'Dosen Pembimbing') {
            jfVal = matched.jabatan_fungsional;
          }
        } catch {}
      }
      if (!jfVal) {
        const mockMatch = MOCK_ADVISORS.find(m => String(m.nip) === String(uNip));
        if (mockMatch?.jabatan_fungsional && mockMatch.jabatan_fungsional !== 'Dosen Pembimbing') {
          jfVal = mockMatch.jabatan_fungsional;
        }
      }
      if (!jfVal && user.kelas && user.kelas !== 'Dosen Pembimbing') {
        jfVal = user.kelas;
      }
      if (!jfVal) {
        jfVal = 'Asisten Ahli';
      }

      return {
        ...user,
        nama: cleanNama || matched?.nama || 'Dosen Pembimbing',
        role: 'dosen',
        email: user.email || matched?.email || `${uNip}@unsri.ac.id`,
        nip: uNip,
        nim: uNip,
        kelas: jfVal,
        jabatan_fungsional: jfVal,
        keilmuan: user.keilmuan || (Array.isArray(keahlianList) ? keahlianList.join(', ') : (keahlianList || '')),
        keahlian: keahlianList || (user.keilmuan ? user.keilmuan.split(',').map(s => s.trim()).filter(Boolean) : []),
        no_hp: userPhone || user.no_hp || '',
        link_wa_group: waLink !== undefined ? waLink : ''
      };
    }

    if (user.role === 'admin_sarana' || user.role === 'admin') {
      if (!cleanNama || cleanNama === 'Mahasiswa UNSRI' || cleanNama === 'Pengguna SIMTA' || cleanNama === 'Aulia Azzahra' || /^\d+$/.test(cleanNama)) {
        cleanNama = 'Rina Agustina, S.Kom. (Admin SIMTA)';
      }
      return {
        ...user,
        username: user.username || 'admin',
        nama: cleanNama,
        role: 'admin',
        kelas: user.kelas || 'Admin SIMTA',
        jabatan_fungsional: user.jabatan_fungsional || user.kelas || 'Admin SIMTA'
      };
    }

    // Default for Mahasiswa
    if (!cleanNama || cleanNama === 'Mahasiswa UNSRI' || cleanNama === 'Pengguna SIMTA' || cleanNama === 'Dr. Abdiansah, S.Kom., M.Cs.' || /^\d+$/.test(cleanNama)) {
      cleanNama = 'AULIA AZZAHRA';
    }

    let cleanNim = user.nim || '09010182428002';
            if (cleanNim === '090108148002') {
      cleanNim = '09010182428002';
    }

    let cleanEmail = user.email;
    if (!cleanEmail) {
      cleanEmail = `${cleanNim}@student.unsri.ac.id`;
    }

    const isProfileCompleted = user.is_profile_completed === true;
    const cleanAvatar = sanitizeStudentAvatarUrl(user.avatar_url || user.avatarUrl);

    return {
      ...user,
      nama: cleanNama,
      nim: cleanNim,
      email: cleanEmail,
      avatar_url: cleanAvatar,
      is_profile_completed: isProfileCompleted
    };
  };

  // Student credential helpers are imported from ../services/studentCredentials.js

  // Helper to read all registered user accounts from localStorage
  const getRegisteredUsers = () => {
    try {
      const saved = localStorage.getItem('simta_registered_users');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Filter out old Hendra Kaprodi account completely
          let cleaned = parsed.filter(u =>
            u &&
            u.id !== 'user-kaprodi-hendra' &&
            !String(u.nama || '').includes('Hendra Kusuma') &&
            String(u.nip || '') !== '197805122005011002' &&
            String(u.email || '') !== 'kaprodi.mi@unsri.ac.id'
          );

          // Ensure Kaprodi Dr. Abdiansah is present with username Koprodi and password Koprodi123
          const kaprodiIdx = cleaned.findIndex(u => u.role === 'kaprodi');
          const kaprodiObj = {
            id: 'user-kaprodi-abdiansah',
            username: 'Koprodi',
            nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
            nim: '198410012009121005',
            nip: '198410012009121005',
            email: 'koprodi@unsri.ac.id',
            password: 'Koprodi123',
            role: 'kaprodi',
            kelas: 'Dosen / Kaprodi',
            prodi: 'D3 Manajemen Informatika'
          };
          if (kaprodiIdx >= 0) {
            cleaned[kaprodiIdx] = { ...cleaned[kaprodiIdx], ...kaprodiObj };
          } else {
            cleaned.unshift(kaprodiObj);
          }

          // Ensure Dosen Dr. Abdiansah is present with NIP & password from NIP
          const dosenAbdiansahIdx = cleaned.findIndex(u => u.role === 'dosen' && String(u.nip) === '198410012009121005');
          const dosenAbdiansahObj = {
            id: 'user-dosen-abdiansah',
            nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
            nim: '198410012009121005',
            nip: '198410012009121005',
            email: 'abdiansah@unsri.ac.id',
            password: '198410012009121005',
            role: 'dosen',
            kelas: 'Lektor Kepala',
            jabatan_fungsional: 'Lektor Kepala',
            prodi: 'D3 Manajemen Informatika'
          };
          if (dosenAbdiansahIdx >= 0) {
            cleaned[dosenAbdiansahIdx] = { ...cleaned[dosenAbdiansahIdx], ...dosenAbdiansahObj };
          } else {
            cleaned.push(dosenAbdiansahObj);
          }

          // Bersihkan akun lama yang tidak terpakai (admin_sarana, dll)
          cleaned = cleaned.filter(u => u.role !== 'admin_sarana' && u.id !== 'user-admin-sarana');

          // Ensure Admin accounts have their usernames and updated password set
          const adminSimtaIdx = cleaned.findIndex(u => u.role === 'admin' || u.id === 'user-admin-simta');
          if (adminSimtaIdx >= 0) {
            const currentAdmin = cleaned[adminSimtaIdx];
            const isLegacy = !currentAdmin.password ||
                             currentAdmin.password === 'admin123' ||
                             currentAdmin.password === 'admin' ||
                             currentAdmin.password === '198503152010122001' ||
                             currentAdmin.password_hash === '240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9';

            cleaned[adminSimtaIdx] = {
              ...currentAdmin,
              username: 'admin',
              // If user set a new custom password, keep it; otherwise set default SIMN!Manage_2026#
              password: isLegacy ? 'SIMN!Manage_2026#' : currentAdmin.password,
              password_hash: isLegacy
                ? '1db6767d23d6b98f776a481ae61eb37947016a72bb258c9d779ddd1bc3001973'
                : (currentAdmin.password_hash || currentAdmin.password)
            };
          }

          const sanitizedList = cleaned.map(u => {
            const clean = sanitizeProfile(u);
            if (!clean) return null;
            if (clean.role === 'mahasiswa') {
              const sNim = normalizeNim(clean.nim || clean.nip);
              const cachedCred = sNim ? getCachedStudentCredential(sNim) : null;
              const credPhone = cachedCred?.noHp || cachedCred?.no_hp || '';
              const fallbackAuliaPhone = sNim === '09010182428002' ? '088747905153' : '';
              const resolvedPhone = (clean.no_hp && isValidNonDummyPhone(clean.no_hp))
                ? clean.no_hp
                : ((credPhone && isValidNonDummyPhone(credPhone)) ? credPhone : fallbackAuliaPhone);
              const resolvedAvatar = clean.avatar_url || cachedCred?.avatar_url || cachedCred?.avatarUrl || '';
              const resolvedKelas = normalizeStudentAngkatan(clean.kelas || cachedCred?.kelas) || (sNim === '09010182428002' ? '2024' : clean.kelas);
              return {
                ...clean,
                ...(resolvedPhone ? { no_hp: resolvedPhone, is_profile_completed: true } : {}),
                ...(resolvedAvatar ? { avatar_url: resolvedAvatar } : {}),
                ...(resolvedKelas ? { kelas: resolvedKelas } : {}),
                ...(cachedCred?.isProfileCompleted ? { is_profile_completed: true } : {})
              };
            }
            return clean;
          }).filter(Boolean);

          // Deduplicate entries by unique role + identifier without losing non-empty profile fields
          const uniqueMap = new Map();
          sanitizedList.forEach(u => {
            const key = u.role === 'mahasiswa' ? `mhs-${u.nim || u.nama || u.id}` : (u.id || `${u.role}-${u.nip}`);
            if (!uniqueMap.has(key)) {
              uniqueMap.set(key, u);
            } else {
              const first = uniqueMap.get(key);
              const keepPhone = (first.no_hp && isValidNonDummyPhone(first.no_hp))
                ? first.no_hp
                : ((u.no_hp && isValidNonDummyPhone(u.no_hp)) ? u.no_hp : (first.no_hp || u.no_hp || ''));
              const keepAvatar = first.avatar_url || u.avatar_url || '';
              const keepKelas = u.role === 'mahasiswa'
                ? (normalizeStudentAngkatan(first.kelas) || normalizeStudentAngkatan(u.kelas) || first.kelas || u.kelas)
                : (first.kelas || u.kelas);
              uniqueMap.set(key, {
                ...u,
                ...first,
                no_hp: keepPhone,
                ...(keepAvatar ? { avatar_url: keepAvatar } : {}),
                ...(keepKelas ? { kelas: keepKelas } : {}),
                is_profile_completed: Boolean(first.is_profile_completed || u.is_profile_completed || (u.role === 'mahasiswa' && keepPhone && isValidNonDummyPhone(keepPhone))),
              });
            }
          });

          const deduplicated = Array.from(uniqueMap.values());

          // Jangan pernah menimpa daftar akun dengan hasil kosong: bila seluruh baris
          // terbuang, cache lama justru harus dipertahankan agar kata sandi tidak hilang.
          if (deduplicated.length === 0) {
            return parsed;
          }

          localStorage.setItem('simta_registered_users', JSON.stringify(deduplicated));
          return deduplicated;
        }
      }
    } catch { }

    const defaultRegistered = [
      {
        id: 'user-admin-simta',
        username: 'admin',
        nama: 'Rina Agustina, S.Kom. (Admin SIMTA)',
        nim: '198503152010122001',
        nip: '198503152010122001',
        email: 'admin.simta@unsri.ac.id',
        password_hash: '1db6767d23d6b98f776a481ae61eb37947016a72bb258c9d779ddd1bc3001973', // SHA-256 for SIMN!Manage_2026#
        password: 'SIMN!Manage_2026#',
        role: 'admin',
        kelas: 'Admin SIMTA'
      },
      {
        id: 'user-kaprodi-abdiansah',
        username: 'Koprodi',
        nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
        nim: '198410012009121005',
        nip: '198410012009121005',
        email: 'koprodi@unsri.ac.id',
        password: 'Koprodi123',
        role: 'kaprodi',
        kelas: 'Dosen / Kaprodi',
        prodi: 'D3 Manajemen Informatika'
      },
      {
        id: 'user-dosen-abdiansah',
        nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
        nim: '198410012009121005',
        nip: '198410012009121005',
        email: 'abdiansah@unsri.ac.id',
        password: '198410012009121005',
        role: 'dosen',
        kelas: 'Lektor Kepala',
        jabatan_fungsional: 'Lektor Kepala',
        prodi: 'D3 Manajemen Informatika'
      }
    ];
    try {
      localStorage.setItem('simta_registered_users', JSON.stringify(defaultRegistered));
    } catch { }
    return defaultRegistered;
  };

  // Helper to read initial user from localStorage (NO cross-role or default-user auto-login fallback)
  const getSavedUser = () => {
    try {
      const saved = localStorage.getItem('simta_active_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        // Purge old Hendra Kusuma account if found in localStorage
        if (parsed.id === 'user-kaprodi-hendra' || String(parsed.nama || '').includes('Hendra Kusuma') || String(parsed.nip || '') === '197805122005011002') {
          localStorage.removeItem('simta_active_user');
        } else {
          const clean = sanitizeProfile(parsed);
          const validRole = clean ? normalizeUserRole(clean.role) : '';
          if (clean && validRole) {
            const normalizedUser = { ...clean, role: validRole };
            localStorage.setItem('simta_active_user', JSON.stringify(normalizedUser));
            return normalizedUser;
          }
          localStorage.removeItem('simta_active_user');
        }
      }
    } catch { }

    return null;
  };


  // Helper to store a new registered user in localStorage
  const saveRegisteredUser = (user) => {
    try {
      const users = getRegisteredUsers();
      const existingIdx = users.findIndex(u =>
        u.id === user.id ||
        (u.role === user.role && ((u.username && user.username && u.username.toLowerCase() === user.username.toLowerCase()) || u.email === user.email || (u.nim && u.nim === user.nim)))
      );
      const { _clearAvatar, ...cleanIncoming } = user || {};
      if (existingIdx >= 0) {
        const prev = users[existingIdx] || {};
        const isMhs = (cleanIncoming.role || prev.role) === 'mahasiswa';
        const mergedPhone = (cleanIncoming.no_hp && isValidNonDummyPhone(cleanIncoming.no_hp))
          ? cleanIncoming.no_hp
          : ((prev.no_hp && isValidNonDummyPhone(prev.no_hp)) ? prev.no_hp : (cleanIncoming.no_hp ?? prev.no_hp ?? ''));
        const mergedAvatar = _clearAvatar
          ? ''
          : (cleanIncoming.avatar_url || prev.avatar_url || '');
        const mergedKelas = isMhs
          ? (normalizeStudentAngkatan(cleanIncoming.kelas) || normalizeStudentAngkatan(prev.kelas) || cleanIncoming.kelas || prev.kelas)
          : (cleanIncoming.kelas || prev.kelas);
        const mergedCompleted = isMhs
          ? Boolean(cleanIncoming.is_profile_completed || prev.is_profile_completed || (mergedPhone && isValidNonDummyPhone(mergedPhone)))
          : (cleanIncoming.is_profile_completed ?? prev.is_profile_completed);
        users[existingIdx] = {
          ...prev,
          ...cleanIncoming,
          no_hp: mergedPhone,
          avatar_url: mergedAvatar,
          ...(mergedKelas ? { kelas: mergedKelas } : {}),
          ...(mergedCompleted !== undefined ? { is_profile_completed: mergedCompleted } : {}),
        };
      } else {
        users.unshift(cleanIncoming);
      }
      localStorage.setItem('simta_registered_users', JSON.stringify(users));
      if (mhsAccountsCacheRef?.current) {
        mhsAccountsCacheRef.current = null;
      }
    } catch (e) {
      console.warn('Failed to save registered user locally:', e);
    }
  };

  // Current active user & auth state
  const [currentUser, setCurrentUserState] = useState(getSavedUser);
  const [isAuthenticated, setIsAuthenticated] = useState(() => !!getSavedUser());
  const [sessionConflict, setSessionConflict] = useState(null);
  const [consultationsHydrated, setConsultationsHydrated] = useState(!isSupabaseConfigured || !supabase);

  // Ref to always hold fresh currentUser inside async callbacks / WebSocket listeners
  const currentUserRef = useRef(currentUser);
  const sessionConflictRef = useRef(sessionConflict);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);
  useEffect(() => {
    sessionConflictRef.current = sessionConflict;
  }, [sessionConflict]);

  const clearSessionConflict = () => {
    sessionConflictRef.current = null;
    setSessionConflict(null);
  };

  const reportSessionConflict = (conflict) => {
    if (!conflict) return;
    sessionConflictRef.current = conflict;
    setSessionConflict(conflict);
    setActiveRealtimeAlert(null);
    setLatestRealtimeNotif(null);
  };

  // Setter helper that syncs state with localStorage (without persisting plaintext/hash secrets)
  const setCurrentUser = (user) => {
    if (user) {
      const normalizedRole = normalizeUserRole(user.role);
      if (!normalizedRole) {
        currentUserRef.current = null;
        setCurrentUserState(null);
        localStorage.removeItem('simta_active_user');
        setIsAuthenticated(false);
        return;
      }
      saveRegisteredUser({ ...user, role: normalizedRole });
      const { password: _pw, password_hash: _pwh, ...safeSessionUser } = user;
      const sanitizedUser = { ...safeSessionUser, role: normalizedRole };
      currentUserRef.current = sanitizedUser;
      setCurrentUserState(sanitizedUser);
      localStorage.setItem('simta_active_user', JSON.stringify(sanitizedUser));
      setIsAuthenticated(true);
    } else {
      currentUserRef.current = null;
      setCurrentUserState(null);
      localStorage.removeItem('simta_active_user');
      setIsAuthenticated(false);
    }
  };

  // Reconcile client auth state against authoritative server session props
  const syncSessionWithServerUser = (serverSimtaUser, serverBreezeUser = null) => {
    const tabOwner = getTabSessionOwner();

    if (serverSimtaUser && typeof serverSimtaUser === 'object') {
      const serverRole = normalizeUserRole(serverSimtaUser.role);
      if (!serverRole) {
        setCurrentUser(null);
        return;
      }

      if (tabOwner) {
        const mismatch = detectTabSessionMismatch(tabOwner, { ...serverSimtaUser, role: serverRole });
        if (mismatch) {
          reportSessionConflict(mismatch);
          return;
        }
      } else {
        setTabSessionOwner({ ...serverSimtaUser, role: serverRole });
      }

      const active = currentUserRef.current;
      const activeRole = normalizeUserRole(active?.role);
      const activeIdent = String(active?.nim || active?.nip || active?.email || active?.id || '').trim().toLowerCase();
      const serverIdent = String(serverSimtaUser.nim || serverSimtaUser.nip || serverSimtaUser.email || serverSimtaUser.id || '').trim().toLowerCase();

      if (!active || activeRole !== serverRole || (serverIdent && activeIdent && activeIdent !== serverIdent)) {
        const reconciled = sanitizeProfile({ ...serverSimtaUser, role: serverRole }) || { ...serverSimtaUser, role: serverRole };
        setCurrentUser({ ...reconciled, role: serverRole });
      }
      return;
    }

    if (!serverBreezeUser && currentUserRef.current) {
      if (tabOwner) {
        reportSessionConflict({
          expectedRole: tabOwner.role,
          actualRole: 'guest',
          actualName: '',
        });
        return;
      }
      setCurrentUser(null);
    }
  };

  // Helper for SHA-256 password hashing (Web Crypto API with fallback)
  const sha256 = async (message) => {
    if (typeof crypto !== 'undefined' && crypto?.subtle) {
      try {
        const msgBuffer = new TextEncoder().encode(message);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
      } catch { }
    }
    let hash = 0;
    for (let i = 0; i < message.length; i++) {
      const char = message.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(16);
  };

  // Update active user profile fields and sync locally & with Supabase
  const updateUserProfile = async (updatedFields) => {
    const baseUser = currentUserRef.current || currentUser;
    if (!baseUser) return;
    const toUpdate = { ...updatedFields };
    if (toUpdate.password) {
      toUpdate.status = 'aktif';
      toUpdate.password_changed = true;
      toUpdate.is_activated = true;
      toUpdate.requires_password_change = false;
      toUpdate.is_profile_completed = true;
      try {
        toUpdate.password_hash = await sha256(toUpdate.password);
      } catch (err) {
        console.warn('Failed to compute sha256 for password update:', err);
      }
    }
    if (baseUser.role === 'admin' && toUpdate.nip) {
      toUpdate.nim = toUpdate.nip;
    }
    const merged = { ...baseUser, ...toUpdate };
    setCurrentUser(merged);

    // Invalidate caches to ensure admin tables reflect updated user status immediately
    if (mhsAccountsCacheRef?.current) mhsAccountsCacheRef.current = null;
    if (dosenAccountsCacheRef?.current) dosenAccountsCacheRef.current = null;
    setAccountsVersion(v => v + 1);

    // Sync password directly in registered users list if updating password for any role
    if (toUpdate.password) {
      try {
        const users = getRegisteredUsers();
        const uIdent = String(merged.nip || merged.nim || merged.username || merged.id || '').trim().toLowerCase();
        const uEmail = String(merged.email || '').trim().toLowerCase();
        const uRole = merged.role;

        const idx = users.findIndex(u => {
          if (uRole === 'kaprodi' && (u.role === 'kaprodi' || String(u.username).toLowerCase() === 'koprodi')) return true;
          if (uRole === 'admin' && (u.role === 'admin' || u.id === 'user-admin-simta')) return true;
          const uid = String(u.nip || u.nim || u.username || u.id || '').trim().toLowerCase();
          const uem = String(u.email || '').trim().toLowerCase();
          return (uIdent && uid === uIdent) || (uEmail && uem === uEmail);
        });

        if (idx >= 0) {
          users[idx] = {
            ...users[idx],
            ...toUpdate,
            password: toUpdate.password,
            password_hash: toUpdate.password_hash || await sha256(toUpdate.password)
          };
          localStorage.setItem('simta_registered_users', JSON.stringify(users));
        } else {
          users.unshift({
            ...merged,
            password: toUpdate.password,
            password_hash: toUpdate.password_hash || await sha256(toUpdate.password)
          });
          localStorage.setItem('simta_registered_users', JSON.stringify(users));
        }
      } catch (e) {
        console.warn('Failed to update registered user password:', e);
      }
    }

    // Sync advisor list if updating lecturer profile (hanya untuk akun Dosen Pembimbing)
    const userNip = merged.nip || merged.nim;
    if (userNip && (merged.role === 'dosen' || merged.role === 'kaprodi')) {
      setAdvisors(prev => {
        const updated = prev.map(adv => {
          if (String(adv.nip).trim() === String(userNip).trim()) {
            const advUpdated = { ...adv, ...updatedFields };
            if (updatedFields.keilmuan !== undefined) {
              advUpdated.keahlian = updatedFields.keilmuan
                ? updatedFields.keilmuan.split(',').map(s => s.trim()).filter(Boolean)
                : [];
              advUpdated.keilmuan = updatedFields.keilmuan;
            }
            if (updatedFields.jabatan_fungsional !== undefined) {
              advUpdated.jabatan_fungsional = updatedFields.jabatan_fungsional;
              advUpdated.kelas = updatedFields.jabatan_fungsional;
            }
            return advUpdated;
          }
          return adv;
        });
        try { localStorage.setItem('simta_advisors', JSON.stringify(updated)); } catch { }
        return updated;
      });
    }

    // Sync student registry & profiles if updating student
    if (merged.role === 'mahasiswa') {
      const userNim = String(merged.nim || merged.id || '').trim();
      if (mhsAccountsCacheRef?.current) {
        mhsAccountsCacheRef.current = null;
      }

      setDbProfiles(prev => {
        const exists = prev.some(p =>
          String(p.id) === userNim ||
          String(p.nim) === userNim ||
          String(p.id) === String(merged.id)
        );
        if (exists) {
          return prev.map(p => {
            if (String(p.id) === userNim || String(p.nim) === userNim || String(p.id) === String(merged.id)) {
              return { ...p, ...updatedFields, nim: userNim, role: 'mahasiswa' };
            }
            return p;
          });
        }
        return [
          {
            id: merged.id || `user-mhs-${userNim}`,
            nim: userNim,
            nip: userNim,
            nama: merged.nama || '',
            email: merged.email || `${userNim}@student.unsri.ac.id`,
            no_hp: merged.no_hp || '',
            kelas: merged.kelas || '',
            prodi: merged.prodi || 'D3 Manajemen Informatika',
            role: 'mahasiswa',
            is_profile_completed: merged.is_profile_completed === true,
            ...updatedFields
          },
          ...prev
        ];
      });

      setStudentAdvisors(prev => {
        let changed = false;
        const next = prev.map(sa => {
          if (String(sa.student_nim || '').trim() === userNim) {
            changed = true;
            return {
              ...sa,
              ...(updatedFields.nama ? { student_nama: updatedFields.nama } : {}),
              ...(updatedFields.no_hp !== undefined ? { no_hp: updatedFields.no_hp } : {}),
              ...(updatedFields.kelas !== undefined ? { kelas: updatedFields.kelas } : {})
            };
          }
          return sa;
        });
        if (changed) {
          try { localStorage.setItem('simta_student_advisors', JSON.stringify(next)); } catch {}
          return next;
        }
        return prev;
      });

      // Sinkronkan nama mahasiswa ke tabel student_advisors di Supabase bila berubah
      if (isSupabaseConfigured && supabase && userNim && (updatedFields.nama || merged.nama)) {
        try {
          supabase.from('student_advisors').update({ student_nama: merged.nama }).eq('student_nim', userNim).then(() => {});
        } catch (saErr) {
          console.warn('Gagal sinkronisasi nama mahasiswa ke tabel student_advisors:', saErr);
        }
      }

      const studentNim = normalizeNim(merged.nim || merged.nip);
      if (studentNim) {
        const passwordToStore = typeof updatedFields.password === 'string' ? updatedFields.password.trim() : '';
        const shouldMarkCompleted = updatedFields.is_profile_completed === true || merged.is_profile_completed === true;
        const hasAvatarChange = Object.prototype.hasOwnProperty.call(updatedFields, 'avatar_url');

        if (passwordToStore || shouldMarkCompleted || updatedFields.nama || updatedFields.email || updatedFields.no_hp || updatedFields.kelas || updatedFields.prodi || hasAvatarChange) {
          try {
            const credSaved = await saveStudentCredential({
              nim: studentNim,
              password: passwordToStore || undefined,
              isProfileCompleted: shouldMarkCompleted ? true : undefined,
              nama: merged.nama || undefined,
              email: merged.email || undefined,
              noHp: (merged.no_hp && isValidNonDummyPhone(merged.no_hp)) ? merged.no_hp : undefined,
              kelas: merged.kelas || undefined,
              prodi: merged.prodi || undefined,
              ...(hasAvatarChange ? { avatar_url: updatedFields.avatar_url } : (merged.avatar_url ? { avatar_url: merged.avatar_url } : {}))
            });
            if (!credSaved.success) {
              console.warn('Gagal menyimpan kredensial mahasiswa ke Supabase:', credSaved.message);
            }
          } catch (e) {
            console.warn('Gagal menyimpan kredensial mahasiswa ke Supabase:', e);
          }
        }

        try {
          const users = getRegisteredUsers();
          const sIdx = users.findIndex(u => normalizeNim(u.nim || u.nip) === studentNim);
          if (sIdx >= 0) {
            users[sIdx] = {
              ...users[sIdx],
              ...toUpdate,
              password: passwordToStore || users[sIdx].password,
              is_profile_completed: shouldMarkCompleted ? true : users[sIdx].is_profile_completed
            };
            localStorage.setItem('simta_registered_users', JSON.stringify(users));
          }
        } catch (e) {
          console.warn('Failed to update student registered user locally:', e);
        }

        // Sinkronkan juga perubahan profil mahasiswa (angkatan/kelas, nama, prodi) ke data usulan judul TA
        const normalizedAngkatan = normalizeStudentAngkatan(merged.kelas || updatedFields.kelas || '');
        if (normalizedAngkatan || merged.nama || merged.prodi) {
          let updatedTitleToPersist = null;
          setThesisTitles(prev => {
            let changed = false;
            const next = prev.map(t => {
              if (normalizeNim(t.mhs_nim) === studentNim) {
                changed = true;
                const nextTitle = {
                  ...t,
                  ...(merged.nama ? { mhs_nama: merged.nama } : {}),
                  ...(normalizedAngkatan ? { mhs_kelas: normalizedAngkatan, angkatan: normalizedAngkatan } : {}),
                  ...(merged.prodi ? { prodi: merged.prodi } : {}),
                  updated_at: new Date().toISOString()
                };
                updatedTitleToPersist = nextTitle;
                return nextTitle;
              }
              return t;
            });
            if (changed) {
              try { localStorage.setItem('simta_thesis_titles', JSON.stringify(next)); } catch {}
              return next;
            }
            return prev;
          });
          if (updatedTitleToPersist) {
            try { await persistThesisTitle(updatedTitleToPersist); } catch {}
          }
        }
      }
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const { password, is_profile_completed, keilmuan, jabatan_fungsional, ...safeFields } = updatedFields;

        // 1. Sinkronisasi ke tabel profiles
        const isUuid = currentUser.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentUser.id);
        const profilePayload = {};
        if (safeFields.nama !== undefined) profilePayload.nama = safeFields.nama;
        if (safeFields.email !== undefined && String(safeFields.email).trim()) profilePayload.email = String(safeFields.email).trim();
        if (safeFields.no_hp !== undefined) profilePayload.no_hp = safeFields.no_hp;
        if (safeFields.prodi !== undefined) profilePayload.prodi = safeFields.prodi;
        if (safeFields.link_wa_group !== undefined) profilePayload.link_wa_group = safeFields.link_wa_group;
        if (jabatan_fungsional !== undefined) {
          profilePayload.kelas = jabatan_fungsional;
        } else if (safeFields.kelas !== undefined) {
          profilePayload.kelas = safeFields.kelas;
        }

        if (Object.keys(profilePayload).length > 0) {
          let profQuery = null;
          if (isUuid) {
            profQuery = supabase.from('profiles').update(profilePayload).eq('id', currentUser.id);
          } else if (userNip) {
            profQuery = supabase.from('profiles').update(profilePayload).or(`nip.eq.${userNip},nim.eq.${userNip}`);
          } else if (currentUser.email) {
            profQuery = supabase.from('profiles').update(profilePayload).eq('email', currentUser.email);
          }

          if (profQuery) {
            const { error: profErr } = await profQuery;
            if (profErr) {
              console.warn('Supabase profile update warning:', profErr.message);
            }
          }

          // Coba simpan jabatan_fungsional jika kolomnya sudah ditambahkan di profiles
          if (jabatan_fungsional !== undefined) {
            try {
              let jfQuery = null;
              if (isUuid) {
                jfQuery = supabase.from('profiles').update({ jabatan_fungsional }).eq('id', currentUser.id);
              } else if (userNip) {
                jfQuery = supabase.from('profiles').update({ jabatan_fungsional }).or(`nip.eq.${userNip},nim.eq.${userNip}`);
              } else if (currentUser.email) {
                jfQuery = supabase.from('profiles').update({ jabatan_fungsional }).eq('email', currentUser.email);
              }
              if (jfQuery) await jfQuery;
            } catch {}
          }
        }

        // 2. Sinkronisasi kata sandi ke Laravel backend admin_cms & student_credentials
        if (password) {
          try {
            const passHashVal = toUpdate.password_hash || await sha256(password);
            const userKey = String(merged.nip || merged.nim || merged.username || merged.id || '').trim();
            const credRowsToUpsert = [];

            if (userKey) {
              credRowsToUpsert.push({
                id: `auth-cred-${userKey}`,
                judul: userKey,
                kategori: 'account_credential',
                isi: JSON.stringify({
                  identifier: userKey,
                  role: merged.role,
                  nama: merged.nama || '',
                  password_hash: passHashVal,
                  password_plain: password,
                  password_changed: true,
                  is_activated: true,
                  requires_password_change: false,
                  updated_at: new Date().toISOString()
                }),
                status: 'aktif',
                penulis: 'SIMTA Auth Protocol',
                updated_at: new Date().toISOString()
              });
            }

            if (merged.role === 'kaprodi') {
              credRowsToUpsert.push(
                {
                  id: 'auth-cred-koprodi',
                  judul: 'koprodi',
                  kategori: 'account_credential',
                  isi: JSON.stringify({
                    identifier: 'koprodi',
                    role: 'kaprodi',
                    nama: merged.nama || 'Dr. Abdiansah, S.Kom., M.Cs.',
                    password_hash: passHashVal,
                    password_plain: password,
                    updated_at: new Date().toISOString()
                  }),
                  status: 'aktif',
                  penulis: 'SIMTA Auth Protocol',
                  updated_at: new Date().toISOString()
                },
                {
                  id: 'auth-cred-kaprodi',
                  judul: 'kaprodi',
                  kategori: 'account_credential',
                  isi: JSON.stringify({
                    identifier: 'kaprodi',
                    role: 'kaprodi',
                    nama: merged.nama || 'Dr. Abdiansah, S.Kom., M.Cs.',
                    password_hash: passHashVal,
                    password_plain: password,
                    updated_at: new Date().toISOString()
                  }),
                  status: 'aktif',
                  penulis: 'SIMTA Auth Protocol',
                  updated_at: new Date().toISOString()
                },
                {
                  id: 'auth-cred-198410012009121005',
                  judul: '198410012009121005',
                  kategori: 'account_credential',
                  isi: JSON.stringify({
                    identifier: '198410012009121005',
                    role: 'kaprodi',
                    nama: merged.nama || 'Dr. Abdiansah, S.Kom., M.Cs.',
                    password_hash: passHashVal,
                    password_plain: password,
                    updated_at: new Date().toISOString()
                  }),
                  status: 'aktif',
                  penulis: 'SIMTA Auth Protocol',
                  updated_at: new Date().toISOString()
                }
              );
            }

            if (merged.role === 'admin') {
              credRowsToUpsert.push({
                id: 'auth-cred-admin',
                judul: 'admin',
                kategori: 'account_credential',
                isi: JSON.stringify({
                  identifier: 'admin',
                  role: 'admin',
                  nama: merged.nama || 'Admin SIMTA',
                  password_hash: passHashVal,
                  password_plain: password,
                  updated_at: new Date().toISOString()
                }),
                status: 'aktif',
                penulis: 'SIMTA Auth Protocol',
                updated_at: new Date().toISOString()
              });
            }

            if (credRowsToUpsert.length > 0) {
              const { error: credErr } = await supabase.from('admin_cms').upsert(credRowsToUpsert, { onConflict: 'id' });
              if (credErr) {
                console.warn('Supabase account_credential upsert warning:', credErr.message);
              }
            }

            // Kompatibilitas ganda jika dosen memiliki NIP
            if (merged.role === 'dosen' && merged.nip) {
              try {
                await supabase.rpc('save_student_credential', {
                  p_nim: String(merged.nip).trim(),
                  p_password: password
                });
              } catch {}
            }
          } catch (passSyncErr) {
            console.warn('Failed to sync account credential to Supabase:', passSyncErr);
          }
        }

        // 3. Sinkronisasi ke tabel advisors (khusus Dosen & Kaprodi yang memiliki NIP)
        if (userNip && (merged.role === 'dosen' || merged.role === 'kaprodi')) {
          const advCore = {};
          if (updatedFields.nama !== undefined) advCore.nama = updatedFields.nama;
          if (updatedFields.no_hp !== undefined) advCore.no_hp = updatedFields.no_hp;
          if (updatedFields.link_wa_group !== undefined) advCore.link_wa_group = updatedFields.link_wa_group;
          if (updatedFields.email !== undefined) advCore.email = updatedFields.email;
          if (updatedFields.prodi !== undefined) advCore.prodi = updatedFields.prodi;
          if (keilmuan !== undefined) {
            advCore.keahlian = keilmuan ? keilmuan.split(',').map(s => s.trim()).filter(Boolean) : [];
          }

          if (Object.keys(advCore).length > 0) {
            const { error: advError } = await supabase
              .from('advisors')
              .update(advCore)
              .eq('nip', userNip);
            if (advError) {
              console.warn('Supabase advisor core update warning:', advError.message);
            }
          }

          // Coba simpan jabatan_fungsional jika kolomnya sudah ditambahkan di advisors
          if (jabatan_fungsional !== undefined) {
            try {
              await supabase
                .from('advisors')
                .update({ jabatan_fungsional })
                .eq('nip', userNip);
            } catch {}
          }
        }

        // 4. Simpan juga metadata profil Dosen / Kaprodi / Admin (avatar_url, no_hp, link_wa_group, dll) ke admin_cms
        if (merged.role !== 'mahasiswa') {
          try {
            const identKey = String(merged.nip || merged.nim || merged.username || merged.id || '').trim();
            if (identKey) {
              const profileRowId = `user-profile-${merged.role}-${identKey}`;
              let existingMeta = {};
              try {
                const { data: existRow } = await supabase
                  .from('admin_cms')
                  .select('isi')
                  .eq('id', profileRowId)
                  .maybeSingle();
                if (existRow?.isi) {
                  existingMeta = typeof existRow.isi === 'string' ? JSON.parse(existRow.isi) : existRow.isi;
                }
              } catch {}

              const hasAvatarChange = Object.prototype.hasOwnProperty.call(updatedFields, 'avatar_url');
              const resolvedAvatar = hasAvatarChange
                ? (updatedFields.avatar_url || '')
                : (merged.avatar_url || existingMeta?.avatar_url || '');

              await supabase.from('admin_cms').upsert([{
                id: profileRowId,
                judul: identKey,
                kategori: 'user_profile_meta',
                isi: JSON.stringify({
                  identifier: identKey,
                  role: merged.role,
                  nama: merged.nama || existingMeta?.nama || '',
                  no_hp: merged.no_hp || existingMeta?.no_hp || '',
                  link_wa_group: merged.link_wa_group || existingMeta?.link_wa_group || '',
                  jabatan_fungsional: merged.jabatan_fungsional || existingMeta?.jabatan_fungsional || '',
                  keilmuan: merged.keilmuan || existingMeta?.keilmuan || '',
                  avatar_url: resolvedAvatar,
                  updated_at: new Date().toISOString()
                }),
                status: 'aktif',
                penulis: 'User Profile Sync',
                updated_at: new Date().toISOString()
              }], { onConflict: 'id' });
            }
          } catch (userMetaErr) {
            console.warn('Supabase user_profile_meta upsert warning:', userMetaErr);
          }
        }
      } catch (err) {
        console.warn('Failed to sync profile update to Supabase:', err);
      }
    }

    if (typeof window !== 'undefined' && window.axios) {
      try {
        await window.axios.post('/simta-session/refresh');
      } catch {}
    }
  };


  // Reactive state databases
  // Data judul TA: 100% murni data riil dari Supabase & pengajuan mahasiswa (tanpa dummy/mock)
  const [thesisTitles, setThesisTitles] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_thesis_titles');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Bersihkan data dummy lama (id berawalan title-101 s.d. title-108 atau mock-)
          const realOnly = parsed.filter(item => {
            const idStr = String(item.id || '');
            const isMockId = idStr.startsWith('title-10') || idStr.startsWith('mock-');
            return !isMockId && !item.is_mock;
          }).map(normalizeThesisTitleRecord);
          return realOnly;
        }
      }
    } catch { }
    return [];
  });

  const thesisTitlesRef = useRef(thesisTitles);
  thesisTitlesRef.current = thesisTitles;

  useEffect(() => {
    try {
      localStorage.setItem('simta_thesis_titles', JSON.stringify(thesisTitles));
    } catch { }
  }, [thesisTitles]);

  // ── Persistensi thesis_titles ke Supabase ─────────────────────────────────
  // Semua mutasi memanggil ini agar daftar tinjauan kaprodi berasal dari data riil,
  // bukan dari state lokal saja.
  const persistThesisTitle = async (record) => {
    if (!isSupabaseConfigured || !supabase || !record) return;
    try {
      const { error } = await supabase
        .from('thesis_titles')
        .upsert(buildThesisTitlePayload(record), { onConflict: 'id' });

      // Sebelum migrasi dijalankan, kolom tambahan belum ada: simpan kolom inti saja.
      if (isMissingColumnError(error)) {
        const { error: minimalError } = await supabase
          .from('thesis_titles')
          .upsert(buildMinimalThesisTitlePayload(record), { onConflict: 'id' });
        if (minimalError) {
          console.warn('Gagal menyimpan thesis_titles (mode minimal):', minimalError.message);
        } else {
          console.warn('thesis_titles tersimpan dengan kolom inti saja. Pastikan migrasi database Laravel sudah dijalankan.');
        }
        return;
      }

      if (error) {
        console.warn('Gagal menyimpan thesis_titles ke Supabase:', error.message, error.details || '');
      }
    } catch (err) {
      console.warn('Gagal menyimpan thesis_titles ke Supabase:', err);
    }
  };

  const persistThesisTitles = async (records) => {
    if (!isSupabaseConfigured || !supabase || !Array.isArray(records) || records.length === 0) return;
    try {
      const { error } = await supabase
        .from('thesis_titles')
        .upsert(records.map(buildThesisTitlePayload), { onConflict: 'id' });

      if (isMissingColumnError(error)) {
        const { error: minimalError } = await supabase
          .from('thesis_titles')
          .upsert(records.map(buildMinimalThesisTitlePayload), { onConflict: 'id' });
        if (minimalError) {
          console.warn('Gagal menyimpan thesis_titles (mode minimal):', minimalError.message);
        }
        return;
      }

      if (error) {
        console.warn('Gagal menyimpan thesis_titles ke Supabase:', error.message, error.details || '');
      }
    } catch (err) {
      console.warn('Gagal menyimpan thesis_titles ke Supabase:', err);
    }
  };

  const deleteThesisTitleRecord = async (titleId) => {
    if (!isSupabaseConfigured || !supabase || !titleId) return;
    try {
      const { error } = await supabase.from('thesis_titles').delete().eq('id', titleId);
      if (error) {
        console.warn('Gagal menghapus thesis_titles dari Supabase:', error.message);
      }
    } catch (err) {
      console.warn('Gagal menghapus thesis_titles dari Supabase:', err);
    }
  };
  const [historicalTitles, setHistoricalTitles] = useState(MOCK_HISTORICAL_TITLES);
  const [thesisStages, setThesisStages] = useState(MOCK_THESIS_STAGES);
  const [bookings, setBookings] = useState(MOCK_BOOKINGS);
  const [rooms, setRoomsState] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_rooms');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch { }
    return MOCK_ROOMS;
  });

  const setRooms = (updater) => {
    setRoomsState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        localStorage.setItem('simta_rooms', JSON.stringify(next));
      } catch { }
      return next;
    });
  };
  const [buildings, setBuildings] = useState(MOCK_BUILDINGS);
  const [roomPriorities, setRoomPrioritiesState] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_room_priorities');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch { }
    return MOCK_ROOM_PRIORITIES;
  });

  const setRoomPriorities = (updater) => {
    setRoomPrioritiesState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        localStorage.setItem('simta_room_priorities', JSON.stringify(next));
      } catch { }
      return next;
    });
  };
  // Persistent notifications with local storage synchronization
  const [notifications, setNotifications] = useState(() => {
    try {
      const readIds = getReadNotificationIds();
      const saved = localStorage.getItem('simta_notifications');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(n => n ? ({ ...n, is_read: Boolean(n.is_read || readIds.has(String(n.id))) }) : n).filter(Boolean);
        }
      }
    } catch { }
    return [];
  });
  const notificationsRef = useRef(notifications);
  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);
  // Real-time Bimbingan Response Alert State for Mahasiswa
  const [activeRealtimeAlert, setActiveRealtimeAlert] = useState(null);
  const [realtimeNotifEnabled, setRealtimeNotifEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_realtime_notif_enabled');
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_notif_sound_enabled');
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  const realtimeNotifEnabledRef = useRef(realtimeNotifEnabled);
  const soundEnabledRef = useRef(soundEnabled);
  const seenRealtimeEventsRef = useRef(new Map());

  useEffect(() => {
    realtimeNotifEnabledRef.current = realtimeNotifEnabled;
    try {
      localStorage.setItem('simta_realtime_notif_enabled', JSON.stringify(realtimeNotifEnabled));
    } catch { }
  }, [realtimeNotifEnabled]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem('simta_notif_sound_enabled', JSON.stringify(soundEnabled));
    } catch { }
  }, [soundEnabled]);

  const hasActiveSessionConflict = () => {
    if (sessionConflictRef.current) return true;
    const tabOwner = getTabSessionOwner();
    const storedUser = getStoredActiveUser();
    if (tabOwner && storedUser) {
      const mismatch = detectTabSessionMismatch(tabOwner, storedUser);
      if (mismatch) {
        reportSessionConflict(mismatch);
        return true;
      }
    }
    return false;
  };

  const triggerRealtimeAlert = (alertData, dedupKey = null) => {
    if (!realtimeNotifEnabledRef.current || hasActiveSessionConflict()) return false;
    if (dedupKey && !shouldTriggerRealtimeEvent(seenRealtimeEventsRef.current, dedupKey)) {
      return false;
    }
    setActiveRealtimeAlert(alertData);
    if (soundEnabledRef.current) {
      playNotificationSound();
    }
    return true;
  };

  const dismissRealtimeAlert = () => {
    setActiveRealtimeAlert(null);
  };

  useEffect(() => {
    try {
      localStorage.setItem('simta_notifications', JSON.stringify(notifications));
    } catch { }
  }, [notifications]);

  // Real-time notification popup banner for Kaprodi / Penjadwalan / Judul
  const [latestRealtimeNotif, setLatestRealtimeNotif] = useState(null);
  const dismissRealtimeNotif = () => setLatestRealtimeNotif(null);
  const triggerRealtimeToast = (notifItem, dedupKey = null) => {
    if (!realtimeNotifEnabledRef.current || !notifItem || hasActiveSessionConflict()) return false;
    const effectiveKey = dedupKey || (notifItem.id ? `toast:${notifItem.id}` : null);
    if (effectiveKey && !shouldTriggerRealtimeEvent(seenRealtimeEventsRef.current, effectiveKey)) {
      return false;
    }
    setLatestRealtimeNotif(notifItem);
    if (soundEnabledRef.current) {
      playNotificationSound();
    }
    return true;
  };
  const collectReadKeysForNotif = (targetNotif, fallbackId = null) => {
    const keys = [];
    const resolvedId = targetNotif?.id ?? fallbackId;
    if (resolvedId !== undefined && resolvedId !== null && String(resolvedId).trim()) {
      keys.push(String(resolvedId).trim());
    }
    if (targetNotif) {
      if (targetNotif.consultation_id) {
        keys.push(`consultation_${targetNotif.consultation_id}_${targetNotif.status}`);
        keys.push(`notif-sync-${targetNotif.consultation_id}-${targetNotif.status}`);
        keys.push(String(targetNotif.consultation_id));
      }
      if (targetNotif.related_type === 'bimbingan_reminder') {
        keys.push(`reminder_${targetNotif.profile_id}_${new Date().toISOString().slice(0, 10)}`);
      }
      if (targetNotif.related_type === 'thesis_title' || targetNotif.related_type === 'thesis_title_revised') {
        if (targetNotif.related_id) {
          keys.push(`notif-thesis-sub-${targetNotif.related_id}`);
          keys.push(`notif-thesis-rev-${targetNotif.related_id}`);
          keys.push(`notif-${targetNotif.related_id}`);
        }
      }
    }
    return keys;
  };

  const markNotificationsAsRead = useCallback((notifIds = []) => {
    const idSet = new Set(
      (Array.isArray(notifIds) ? notifIds : [notifIds])
        .filter(id => id !== undefined && id !== null && String(id).trim() !== '')
        .map(id => String(id).trim())
    );
    if (idSet.size === 0) return;

    const currentList = notificationsRef.current || [];
    const readKeys = [];
    idSet.forEach((cleanId) => {
      const matched = currentList.find(n => n && String(n.id) === cleanId);
      readKeys.push(...collectReadKeysForNotif(matched, cleanId));
    });

    addReadNotificationIds(readKeys, currentUserRef.current);

    setNotifications(prev => {
      const hasUnreadTarget = prev.some(n => n && idSet.has(String(n.id)) && !n.is_read);
      if (!hasUnreadTarget) {
        return prev;
      }
      const updated = prev.map(n =>
        n && idSet.has(String(n.id)) && !n.is_read ? { ...n, is_read: true } : n
      );
      notificationsRef.current = updated;
      try { localStorage.setItem('simta_notifications', JSON.stringify(updated)); } catch { }
      return updated;
    });
  }, []);

  const markNotificationAsRead = useCallback((notifId) => {
    if (!notifId) return;
    markNotificationsAsRead([notifId]);
  }, [markNotificationsAsRead]);
  const [bimbinganReminderLogs, setBimbinganReminderLogs] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_bimbingan_reminders');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('simta_bimbingan_reminders', JSON.stringify(bimbinganReminderLogs));
    } catch { }
  }, [bimbinganReminderLogs]);

  // ── Riwayat & Log Pengingat Pengajuan Judul Serentak (Point 23) ─────────
  const [submissionBroadcastLogs, setSubmissionBroadcastLogs] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_submission_broadcast_logs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('simta_submission_broadcast_logs', JSON.stringify(submissionBroadcastLogs));
    } catch { }
  }, [submissionBroadcastLogs]);

  // ── Manajemen Jadwal Sidang (Kaprodi / Dosen / Mahasiswa) ────────────────
  const [adminCmsHydrated, setAdminCmsHydrated] = useState(!isSupabaseConfigured || !supabase);
  const shownDefenseToastIdsRef = useRef(new Set());

  const DISMISSED_AUTO_SCHED_KEY = 'simta_dismissed_auto_schedules';
  const readDismissedAutoScheduleNims = () => {
    try {
      const raw = localStorage.getItem(DISMISSED_AUTO_SCHED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.map(n => String(n || '').trim()).filter(Boolean));
        }
      }
    } catch { }
    return new Set();
  };

  const dismissedAutoScheduleNimsRef = useRef(readDismissedAutoScheduleNims());
  const [dismissedAutoScheduleVersion, setDismissedAutoScheduleVersion] = useState(0);

  const persistDismissedAutoScheduleNims = async (nimSet) => {
    const cleanArr = Array.from(nimSet || []).map(n => String(n || '').trim()).filter(Boolean);
    try { localStorage.setItem(DISMISSED_AUTO_SCHED_KEY, JSON.stringify(cleanArr)); } catch { }
    if (!isSupabaseConfigured || !supabase) return;
    try {
      await supabase.from('admin_cms').upsert([{
        id: 'system_dismissed_auto_schedules',
        judul: 'Daftar NIM Auto-Jadwal Dihapus',
        kategori: 'system_defense_schedules',
        isi: JSON.stringify(cleanArr),
        status: 'Published',
        penulis: currentUserRef.current?.nama || 'Kaprodi',
        updated_at: new Date().toISOString()
      }], { onConflict: 'id' });
    } catch (err) {
      console.warn('Gagal menyimpan dismissed auto schedules ke admin_cms:', err);
    }
  };

  const applyRemoteDismissedAutoNims = (remoteList = []) => {
    if (!Array.isArray(remoteList)) return false;
    const nextSet = new Set(remoteList.map(n => String(n || '').trim()).filter(Boolean));
    const prevSet = dismissedAutoScheduleNimsRef.current || new Set();
    const isSame = nextSet.size === prevSet.size && Array.from(nextSet).every(n => prevSet.has(n));
    if (isSame) return false;
    dismissedAutoScheduleNimsRef.current = nextSet;
    try { localStorage.setItem(DISMISSED_AUTO_SCHED_KEY, JSON.stringify(Array.from(nextSet))); } catch { }
    setDismissedAutoScheduleVersion(v => v + 1);
    return true;
  };

  const [defenseSchedules, setDefenseSchedules] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_defense_schedules');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
            .filter(s => s && s.id !== 'sch-1' && s.id !== 'sch-2')
            .map(normalizeDefenseScheduleRecord)
            .filter(Boolean);
        }
      }
    } catch { }
    return [];
  });

  const defenseSchedulesRef = useRef(defenseSchedules);
  defenseSchedulesRef.current = defenseSchedules;

  const defenseScheduleFingerprint = (list) =>
    (list || [])
      .map((s) => `${s.id}|${s.mhs_nim}|${s.judul || ''}|${s.status}|${s.tanggal || ''}|${s.waktu_mulai || ''}|${s.waktu_selesai || ''}|${s.ruangan || ''}|${s.updated_at || ''}`)
      .sort()
      .join('||');

  const mergeRemoteDefenseSchedules = (prevList = [], remoteList = []) => {
    const nowMs = Date.now();
    const normalizedRemote = (remoteList || [])
      .filter(s => s && s.id !== 'sch-1' && s.id !== 'sch-2')
      .map(normalizeDefenseScheduleRecord)
      .filter(Boolean);

    const remoteIds = new Set(normalizedRemote.map(s => String(s.id)));
    const remoteScheduledNims = new Set(
      normalizedRemote.filter(isAssignedDefenseSchedule).map(s => String(s.mhs_nim || '').trim())
    );

    const merged = normalizedRemote.map(remoteItem => {
      const localMatch = (prevList || []).find(p => String(p.id) === String(remoteItem.id));
      if (localMatch && localMatch._localUpdatedAt && (nowMs - localMatch._localUpdatedAt) < 15000) {
        return { ...remoteItem, ...localMatch };
      }
      return remoteItem;
    });

    (prevList || []).forEach(localItem => {
      if (!localItem || localItem.id === 'sch-1' || localItem.id === 'sch-2') return;
      const localId = String(localItem.id || '');
      const localNim = String(localItem.mhs_nim || '').trim();
      if (remoteIds.has(localId)) return;

      const recentlyEdited = localItem._localUpdatedAt && (nowMs - localItem._localUpdatedAt) < 15000;
      const isDismissedAuto = localId.startsWith('sch-auto-') && localNim && dismissedAutoScheduleNimsRef.current?.has(localNim);
      const isAutoPlaceholder = localId.startsWith('sch-auto-') && !isDismissedAuto && !remoteScheduledNims.has(localNim);
      if (recentlyEdited || isAutoPlaceholder) {
        merged.push(localItem);
      }
    });

    return merged;
  };

  const persistDefenseSchedulesToServer = async (schedulesList) => {
    if (!isSupabaseConfigured || !supabase) return;
    try {
      const cleanList = (schedulesList || [])
        .filter(s => s && s.id !== 'sch-1' && s.id !== 'sch-2')
        .map(({ _localUpdatedAt, ...rest }) => rest);

      await supabase.from('admin_cms').upsert([{
        id: 'system_defense_schedules',
        judul: 'Daftar Jadwal Sidang TA',
        kategori: 'system_defense_schedules',
        isi: JSON.stringify(cleanList),
        status: 'Published',
        penulis: currentUserRef.current?.nama || 'Kaprodi',
        updated_at: new Date().toISOString()
      }], { onConflict: 'id' });
    } catch (err) {
      console.warn('Gagal menyimpan defense_schedules ke admin_cms:', err);
    }
  };

  const syncScheduleToThesisTitle = (schedule, remove = false) => {
    const cleanNim = String(schedule?.mhs_nim || '').trim();
    if (!cleanNim) return;

    const currentTitles = thesisTitlesRef.current || [];
    const targetTitle = currentTitles.find(t => String(t.mhs_nim || '').trim() === cleanNim);
    if (!targetTitle) return;

    const nextJadwal = remove
      ? null
      : {
          id: schedule.id,
          jenis_sidang: schedule.jenis_sidang || 'Sidang Akhir',
          tanggal: schedule.tanggal || '',
          waktu_mulai: schedule.waktu_mulai || '',
          waktu_selesai: schedule.waktu_selesai || '',
          ruangan: schedule.ruangan || '',
          status: schedule.status || 'dijadwalkan',
          ketua_penguji_nama: schedule.ketua_penguji_nama || '',
          pembimbing1_nama: schedule.pembimbing1_nama || schedule.sekretaris_nama || '',
          pembimbing2_nama: schedule.pembimbing2_nama || '',
          sekretaris_nama: schedule.sekretaris_nama || schedule.pembimbing1_nama || '',
          penguji1_nama: schedule.penguji1_nama || '',
          penguji2_nama: schedule.penguji2_nama || '',
          penguji_list: Array.isArray(schedule.penguji_list) ? schedule.penguji_list : [],
          catatan: schedule.catatan || '',
          link_berkas: schedule.link_berkas || '',
          updated_at: schedule.updated_at || new Date().toISOString()
        };

    const updatedTitle = {
      ...targetTitle,
      status_sidang: remove ? 'bimbingan' : (schedule.status === 'selesai' ? 'selesai' : 'dijadwalkan'),
      jadwal_sidang: nextJadwal,
      updated_at: new Date().toISOString()
    };

    setThesisTitles(prev => {
      const next = prev.map(t => (String(t.id) === String(targetTitle.id) ? updatedTitle : t));
      thesisTitlesRef.current = next;
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(next)); } catch { }
      return next;
    });

    persistThesisTitle(updatedTitle);
  };

  const dispatchDefenseScheduleEvents = (schedule, isUpdate = false, isDeleted = false) => {
    const incomingNotifs = [];
    if (!isDeleted && isAssignedDefenseSchedule(schedule)) {
      const mhsNotif = buildStudentDefenseNotification(schedule, isUpdate);
      if (mhsNotif) {
        incomingNotifs.push(mhsNotif);
        setNotifications(prev => {
          if (prev.some(n => String(n.id) === String(mhsNotif.id))) {
            return prev;
          }
          const next = [mhsNotif, ...prev];
          try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch { }
          return next;
        });

        const activeUser = currentUserRef.current;
        if (activeUser?.role === 'mahasiswa' && String(activeUser.nim || '').trim() === String(mhsNotif.recipient_nim || '').trim()) {
          if (!shownDefenseToastIdsRef.current.has(mhsNotif.id)) {
            shownDefenseToastIdsRef.current.add(mhsNotif.id);
            triggerRealtimeToast(mhsNotif, `defense-toast:${mhsNotif.id}`);
          }
        }
      }
    }

    const eventType = isDeleted
      ? 'DEFENSE_SCHEDULE_DELETED'
      : (isUpdate ? 'DEFENSE_SCHEDULE_UPDATED' : 'DEFENSE_SCHEDULE_CREATED');

    broadcastRealtimeNotification(eventType, {
      schedule,
      deletedId: isDeleted ? schedule?.id : null,
      notifs: incomingNotifs,
      isUpdate,
    });
  };

  const addDefenseSchedule = (data) => {
    const nowIso = new Date().toISOString();
    const newSchedule = normalizeDefenseScheduleRecord({
      id: `sch-${Date.now()}`,
      created_at: nowIso,
      updated_at: nowIso,
      _localUpdatedAt: Date.now(),
      ...data,
      status: normalizeDefenseScheduleStatus(data?.status, Boolean(data?.tanggal && data?.ruangan))
    });

    const currentList = Array.isArray(defenseSchedulesRef.current) ? defenseSchedulesRef.current : [];
    const targetNim = String(newSchedule?.mhs_nim || '').trim();
    if (targetNim && dismissedAutoScheduleNimsRef.current?.has(targetNim)) {
      dismissedAutoScheduleNimsRef.current.delete(targetNim);
      setDismissedAutoScheduleVersion(v => v + 1);
      persistDismissedAutoScheduleNims(dismissedAutoScheduleNimsRef.current);
    }
    const updated = [
      newSchedule,
      ...currentList.filter(s => {
        if (!s) return false;
        if (String(s.id) === String(newSchedule.id)) return false;
        // Hapus entri placeholder sch-auto-<nim> bila Kaprodi membuat jadwal resmi lewat form Tambah
        if (targetNim && String(s.id) === `sch-auto-${targetNim}` && s.status === 'diajukan') {
          return false;
        }
        return true;
      })
    ];
    defenseSchedulesRef.current = updated;
    setDefenseSchedules(updated);
    try { localStorage.setItem('simta_defense_schedules', JSON.stringify(updated)); } catch { }

    persistDefenseSchedulesToServer(updated);
    syncScheduleToThesisTitle(newSchedule, false);
    dispatchDefenseScheduleEvents(newSchedule, false, false);
    return newSchedule;
  };

  const updateDefenseSchedule = (id, fields) => {
    const currentList = Array.isArray(defenseSchedulesRef.current) ? defenseSchedulesRef.current : [];
    const existingItem = currentList.find(s => String(s.id) === String(id)) || null;
    if (!existingItem) return null;

    const wasAlreadyAssigned = isAssignedDefenseSchedule(existingItem);
    const mergedRaw = {
      ...existingItem,
      ...fields,
      updated_at: new Date().toISOString(),
      _localUpdatedAt: Date.now()
    };
    const updatedSchedule = normalizeDefenseScheduleRecord({
      ...mergedRaw,
      status: normalizeDefenseScheduleStatus(mergedRaw.status, Boolean(mergedRaw.tanggal && mergedRaw.ruangan))
    });

    const updated = currentList.map(s => (String(s.id) === String(id) ? updatedSchedule : s));
    defenseSchedulesRef.current = updated;
    setDefenseSchedules(updated);
    try { localStorage.setItem('simta_defense_schedules', JSON.stringify(updated)); } catch { }

    persistDefenseSchedulesToServer(updated);
    syncScheduleToThesisTitle(updatedSchedule, updatedSchedule.status === 'dibatalkan');
    dispatchDefenseScheduleEvents(updatedSchedule, wasAlreadyAssigned, false);
    return updatedSchedule;
  };

  const deleteDefenseSchedule = (id) => {
    const currentList = Array.isArray(defenseSchedulesRef.current) ? defenseSchedulesRef.current : [];
    const targetItem = currentList.find(s => String(s.id) === String(id)) || null;
    const targetNim = String(targetItem?.mhs_nim || String(id || '').replace(/^sch-auto-/, '')).trim();

    if (targetNim) {
      const nextDismissed = new Set(dismissedAutoScheduleNimsRef.current || []);
      nextDismissed.add(targetNim);
      dismissedAutoScheduleNimsRef.current = nextDismissed;
      setDismissedAutoScheduleVersion(v => v + 1);
      persistDismissedAutoScheduleNims(nextDismissed);
    }

    const updated = currentList.filter(s => {
      if (!s) return false;
      if (String(s.id) === String(id)) return false;
      if (targetNim && String(s.id) === `sch-auto-${targetNim}`) return false;
      return true;
    });
    defenseSchedulesRef.current = updated;
    setDefenseSchedules(updated);
    try { localStorage.setItem('simta_defense_schedules', JSON.stringify(updated)); } catch { }

    persistDefenseSchedulesToServer(updated);
    if (targetItem) {
      syncScheduleToThesisTitle(targetItem, true);
      dispatchDefenseScheduleEvents(targetItem, false, true);
    }
  };

  // ── Admin SIMTA: Dokumen, CMS, Template ─────────────────────────────────
  // Default bersih 0 item; Supabase/Laravel di-fetch on mount (lihat useEffect)
  const [adminDocuments, setAdminDocuments] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_admin_documents');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { }
    return [];
  });

  const addAdminDocument = async (data) => {
    const doc = {
      id: `doc-${Date.now()}`,
      ...data,
      tanggal_upload: new Date().toISOString().split('T')[0],
      uploader: 'Admin SIMTA',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    setAdminDocuments(prev => {
      const next = [doc, ...prev];
      try { localStorage.setItem('simta_admin_documents', JSON.stringify(next)); } catch { }
      return next;
    });
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_documents').insert([doc]);
      if (error) console.warn('Supabase admin_documents insert warning:', error.message);
    }
    return doc;
  };

  const updateAdminDocument = async (id, fields) => {
    const updated_at = new Date().toISOString();
    setAdminDocuments(prev => {
      const next = prev.map(d => d.id === id ? { ...d, ...fields, updated_at } : d);
      try { localStorage.setItem('simta_admin_documents', JSON.stringify(next)); } catch { }
      return next;
    });
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_documents').update({ ...fields, updated_at }).eq('id', id);
      if (error) console.warn('Supabase admin_documents update warning:', error.message);
    }
  };

  const deleteAdminDocument = async (id) => {
    setAdminDocuments(prev => {
      const next = prev.filter(d => d.id !== id);
      try { localStorage.setItem('simta_admin_documents', JSON.stringify(next)); } catch { }
      return next;
    });
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_documents').delete().eq('id', id);
      if (error) console.warn('Supabase admin_documents delete warning:', error.message);
    }
  };

  const [adminCmsContents, setAdminCmsContents] = useState([]);

  const addAdminCms = async (data) => {
    const item = {
      id: `cms-${Date.now()}`,
      ...data,
      updated_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      penulis: 'Admin SIMTA'
    };
    setAdminCmsContents(prev => [item, ...prev]);
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_cms').insert([item]);
      if (error) console.warn('Supabase admin_cms insert warning:', error.message);
    }
    return item;
  };

  const updateAdminCms = async (id, fields) => {
    const updated_at = new Date().toISOString();
    setAdminCmsContents(prev => prev.map(c => c.id === id ? { ...c, ...fields, updated_at } : c));
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_cms').update({ ...fields, updated_at }).eq('id', id);
      if (error) console.warn('Supabase admin_cms update warning:', error.message);
    }
  };

  const deleteAdminCms = async (id) => {
    setAdminCmsContents(prev => prev.filter(c => c.id !== id));
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_cms').delete().eq('id', id);
      if (error) console.warn('Supabase admin_cms delete warning:', error.message);
    }
  };

  const [adminTemplates, setAdminTemplates] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_admin_templates');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { }
    return [];
  });

  const addAdminTemplate = async (data) => {
    const tpl = {
      id: `tpl-${Date.now()}`,
      ...data,
      updated_at: new Date().toISOString(),
      created_at: new Date().toISOString()
    };
    setAdminTemplates(prev => {
      const next = [tpl, ...prev];
      try { localStorage.setItem('simta_admin_templates', JSON.stringify(next)); } catch { }
      return next;
    });
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_templates').insert([tpl]);
      if (error) console.warn('Supabase admin_templates insert warning:', error.message);
    }
    return tpl;
  };

  const updateAdminTemplate = async (id, fields) => {
    const updated_at = new Date().toISOString();
    setAdminTemplates(prev => {
      const next = prev.map(t => t.id === id ? { ...t, ...fields, updated_at } : t);
      try { localStorage.setItem('simta_admin_templates', JSON.stringify(next)); } catch { }
      return next;
    });
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_templates').update({ ...fields, updated_at }).eq('id', id);
      if (error) console.warn('Supabase admin_templates update warning:', error.message);
    }
  };

  const deleteAdminTemplate = async (id) => {
    setAdminTemplates(prev => {
      const next = prev.filter(t => t.id !== id);
      try { localStorage.setItem('simta_admin_templates', JSON.stringify(next)); } catch { }
      return next;
    });
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('admin_templates').delete().eq('id', id);
      if (error) console.warn('Supabase admin_templates delete warning:', error.message);
    }
  };

  // ── Standar Operasional Prosedur (SOP) Admin ─────────────────────────────
  const [adminSops, setAdminSops] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_admin_sops');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('simta_admin_sops', JSON.stringify(adminSops));
    } catch { }
  }, [adminSops]);

  const addAdminSop = async (data) => {
    const sop = {
      id: `sop-${Date.now()}`,
      ...data,
      updated_at: new Date().toISOString().split('T')[0],
      created_at: new Date().toISOString()
    };
    setAdminSops(prev => [sop, ...prev]);
    return sop;
  };

  const updateAdminSop = async (id, fields) => {
    const updated_at = new Date().toISOString().split('T')[0];
    setAdminSops(prev => prev.map(s => s.id === id ? { ...s, ...fields, updated_at } : s));
  };

  const deleteAdminSop = async (id) => {
    setAdminSops(prev => prev.filter(s => s.id !== id));
  };

  // ── Pengaturan Dinamis Syarat Minimum Bimbingan (Global Settings) ───────────
  const [minSessionsRequirement, setMinSessionsState] = useState(() => ({
    minPerAdvisor: getMinSessionsPerAdvisor(),
    minTotal: getMinTotalSessionsDefense()
  }));

  useEffect(() => {
    const handleSettingUpdated = (e) => {
      if (e?.detail) {
        setMinSessionsState(e.detail);
      } else {
        setMinSessionsState({
          minPerAdvisor: getMinSessionsPerAdvisor(),
          minTotal: getMinTotalSessionsDefense()
        });
      }
    };
    window.addEventListener('simta_min_bimbingan_updated', handleSettingUpdated);
    return () => window.removeEventListener('simta_min_bimbingan_updated', handleSettingUpdated);
  }, []);

  const updateMinSessionsRequirement = async (newPerAdvisor, newTotal) => {
    const setting = setMinSessionsRequirement(newPerAdvisor, newTotal);
    setMinSessionsState(setting);

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('admin_cms').upsert([{
          id: 'settings_min_bimbingan',
          judul: 'Pengaturan Minimum Bimbingan Tugas Akhir',
          kategori: 'system_settings_min_bimbingan',
          isi: JSON.stringify(setting),
          penulis: currentUser?.nama || 'Kaprodi',
          status: 'aktif',
          updated_at: new Date().toISOString()
        }], { onConflict: 'id' });
      } catch (err) {
        console.warn('Gagal menyimpan pengaturan minimum bimbingan ke Supabase:', err);
      }
    }
    return setting;
  };
  // ─────────────────────────────────────────────────────────────────────────

  // Published Thesis Archives (Public Library)
  const [thesisArchives, setThesisArchives] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_thesis_archives_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 300) return parsed;
      }
    } catch { }
    return MOCK_THESIS_ARCHIVES;
  });

  // Student Repository Submissions (Pending Kaprodi & Admin Verification)
  const [thesisRepositories, setThesisRepositories] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_thesis_repositories');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter(r => r && r.id !== 'repo-2026-001' && r.id !== 'repo-2026-002');
        }
      }
    } catch { }
    return [];
  });

  // ── PROTOKOL PERMINTAAN RESET PASSWORD (ROLE ADMIN) ────────────────────────
  // Default data bersih tanpa data dummy/simulasi pengujian development
  const DEFAULT_PASSWORD_RESET_REQUESTS = [];
  const DEFAULT_PASSWORD_RESET_LOGS = [];

  // Helper pemeriksa data dummy lama masa pengembangan
  const isLegacyDummyResetRequest = (r) => {
    if (!r) return true;
    const dummyIds = new Set(['req-rst-101', 'req-rst-102', 'req-rst-103', 'req-rst-104']);
    if (dummyIds.has(r.id)) return true;
    if (r.nama === 'Pengguna Tidak Dikenal' || r.nama === 'MUHAMMAD FATHAN PRATAMA') return true;
    if (r.token === 'token-rst-dosen-abdiansah-2026' || r.token === 'token-rst-done-aulia-103') return true;
    return false;
  };

  const isLegacyDummyResetLog = (l) => {
    if (!l) return true;
    const dummyLogIds = new Set(['log-rst-001', 'log-rst-002', 'log-rst-003', 'log-rst-004', 'log-rst-005']);
    if (dummyLogIds.has(l.id)) return true;
    const dummyReqIds = new Set(['req-rst-101', 'req-rst-102', 'req-rst-103', 'req-rst-104']);
    if (dummyReqIds.has(l.request_id)) return true;
    if (l.user_name === 'Pengguna Tidak Dikenal' || l.user_name === 'MUHAMMAD FATHAN PRATAMA') return true;
    return false;
  };

  const [passwordResetRequests, setPasswordResetRequests] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_password_reset_requests');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Bersihkan seluruh data dummy pengujian masa pengembangan
          const cleaned = parsed.filter(r => !isLegacyDummyResetRequest(r));
          localStorage.setItem('simta_password_reset_requests', JSON.stringify(cleaned));
          return cleaned;
        }
      }
    } catch { }
    try { localStorage.setItem('simta_password_reset_requests', JSON.stringify([])); } catch {}
    return [];
  });

  const [passwordResetLogs, setPasswordResetLogs] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_password_reset_logs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Bersihkan seluruh log dummy pengujian masa pengembangan
          const cleaned = parsed.filter(l => !isLegacyDummyResetLog(l));
          localStorage.setItem('simta_password_reset_logs', JSON.stringify(cleaned));
          return cleaned;
        }
      }
    } catch { }
    try { localStorage.setItem('simta_password_reset_logs', JSON.stringify([])); } catch {}
    return [];
  });

  // Centralized persistent system activity logs (Audit Trail aktual SIMONITA)
  const [systemActivities, setSystemActivities] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_system_activities');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const logSystemActivity = (activity) => {
    const actorUser = currentUserRef.current || currentUser;
    const newAct = {
      id: `sys-act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      action: activity.action || 'Aktivitas Sistem',
      actor: activity.actor || (actorUser?.nama || 'Administrator SIMTA'),
      role: activity.role || (actorUser?.role || 'admin'),
      target: activity.target || '-',
      keterangan: activity.keterangan || '',
      kategori: activity.kategori || 'Sistem',
      status: activity.status || 'sukses',
      created_at: new Date().toISOString()
    };

    setSystemActivities(prev => {
      const filtered = Array.isArray(prev) ? prev.filter(a => a.id !== newAct.id) : [];
      const next = [newAct, ...filtered].slice(0, 100);
      try { localStorage.setItem('simta_system_activities', JSON.stringify(next)); } catch {}
      return next;
    });

    if (isSupabaseConfigured && supabase) {
      try {
        const currentSaved = (() => {
          try {
            const raw = localStorage.getItem('simta_system_activities');
            return raw ? JSON.parse(raw) : [];
          } catch { return []; }
        })();
        const toSave = [newAct, ...currentSaved.filter(a => a.id !== newAct.id)].slice(0, 100);
        supabase.from('admin_cms').upsert([{
          id: 'system-activity-logs',
          judul: 'System Activity Logs',
          kategori: 'system_activity_logs',
          isi: JSON.stringify(toSave),
          status: 'aktif',
          penulis: 'System Auditor',
          updated_at: new Date().toISOString()
        }], { onConflict: 'id' }).then(() => {}).catch(() => {});
      } catch {}
    }

    return newAct;
  };

  // Effect pembersihan otomatis saat pertama kali komponen AuthProvider dimuat
  useEffect(() => {
    try {
      const savedReq = localStorage.getItem('simta_password_reset_requests');
      if (savedReq) {
        const parsed = JSON.parse(savedReq);
        if (Array.isArray(parsed) && parsed.some(r => isLegacyDummyResetRequest(r))) {
          const cleaned = parsed.filter(r => !isLegacyDummyResetRequest(r));
          localStorage.setItem('simta_password_reset_requests', JSON.stringify(cleaned));
          setPasswordResetRequests(cleaned);
        }
      }
      const savedLog = localStorage.getItem('simta_password_reset_logs');
      if (savedLog) {
        const parsed = JSON.parse(savedLog);
        if (Array.isArray(parsed) && parsed.some(l => isLegacyDummyResetLog(l))) {
          const cleaned = parsed.filter(l => !isLegacyDummyResetLog(l));
          localStorage.setItem('simta_password_reset_logs', JSON.stringify(cleaned));
          setPasswordResetLogs(cleaned);
        }
      }
    } catch {}
  }, []);

  // Helper to extract revision type from note or status
  const parseConsultationItem = (c) => {
    let parsedJenis = c.jenis_revisi;
    let normalizedStatus = c.status;
    const note = c.masukan_dosen || '';
    if (note.includes('[Revisi Mayor]') || note.includes('[Mayor]')) {
      parsedJenis = 'Mayor';
      if (normalizedStatus === 'menunggu_tanggapan' || normalizedStatus === 'menunggu') {
        normalizedStatus = 'perlu_revisi';
      }
    } else if (note.includes('[Revisi Minor]') || note.includes('[Minor]')) {
      parsedJenis = 'Minor';
      if (normalizedStatus === 'menunggu_tanggapan' || normalizedStatus === 'menunggu') {
        normalizedStatus = 'perlu_revisi';
      }
    } else if (note.includes('[Diterima]') || note.includes('[Disetujui]')) {
      parsedJenis = 'Disetujui';
      if (normalizedStatus === 'menunggu_tanggapan' || normalizedStatus === 'menunggu') {
        normalizedStatus = 'disetujui';
      }
    } else if (note.includes('[Menunggu]')) {
      parsedJenis = 'Menunggu';
    }

    if (!parsedJenis) {
      parsedJenis = normalizedStatus === 'disetujui' ? 'Disetujui' : normalizedStatus === 'ditolak' ? 'Ditolak' : normalizedStatus === 'perlu_revisi' ? 'Minor' : 'Menunggu';
    }
    return { ...c, status: normalizedStatus, jenis_revisi: parsedJenis };
  };

  // Thesis Consultation Sessions state with local persistence
  const [consultations, setConsultations] = useState(() => {
    if (isSupabaseConfigured) return [];
    try {
      const saved = localStorage.getItem('simta_consultations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(parseConsultationItem);
        }
      }
    } catch { }
    return [];
  });
  const consultationsRef = useRef(consultations);
  consultationsRef.current = consultations;


  // Dosen Pembimbing (Advisors) master dataset with local persistence
  const [advisors, setAdvisors] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_advisors');
      let baseList = [];
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          baseList = parsed;
        }
      }
      if (baseList.length === 0) {
        baseList = MOCK_ADVISORS;
      }
      return baseList.map(adv => {
        let res = { ...adv };
        const official = OFFICIAL_DOSEN_HOMEBASE[String(adv.nip)];
        if (official) {
          res.pendidikan = official.pendidikan;
          res.jabatan_fungsional = official.jabatan_fungsional;
        } else {
          if (!res.pendidikan) {
            const n = adv.nama || '';
            const isDoktor = /\bDr\.\s/i.test(n) || /Ph\.D/i.test(n);
            res.pendidikan = isDoktor ? 'S3' : 'S2';
          }
          if (!res.jabatan_fungsional || res.jabatan_fungsional === 'Dosen Pembimbing') {
            res.jabatan_fungsional = 'Asisten Ahli';
          }
        }
        return res;
      });
    } catch { }
    return MOCK_ADVISORS;
  });

  // Student Advisor Assignments state with local persistence
  const [studentAdvisors, setStudentAdvisors] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_student_advisors');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(item => ({
            ...item,
            judul_ta: (item.judul_ta === 'Judul Tugas Akhir' || item.judul_ta === 'Rancang Bangun Sistem Informasi Manajemen Tugas Akhir & Peminjaman Ruang Sidang') ? '' : (item.judul_ta || '')
          }));
        }
      }
    } catch { }
    return MOCK_STUDENT_ADVISORS;
  });

  // Helper actions for Dosen Pembimbing management
  const addAdvisor = async (advisorData) => {
    const newAdvisor = {
      id: `adv-${Date.now()}`,
      nip: (advisorData.nip || '').trim(),
      nama: (advisorData.nama || '').trim(),
      email: (advisorData.email || '').trim(),
      no_hp: (advisorData.no_hp || '').trim(),
      prodi: advisorData.prodi || 'D3 Manajemen Informatika',
      jabatan_fungsional: advisorData.jabatan_fungsional || 'Asisten Ahli',
      keahlian: Array.isArray(advisorData.keahlian)
        ? advisorData.keahlian
        : (advisorData.keahlian || '').split(',').map(s => s.trim()).filter(Boolean),
      kuota_dospem1: Number(advisorData.kuota_dospem1) || 8,
      kuota_dospem2: Number(advisorData.kuota_dospem2) || 8,
      status: advisorData.status || 'aktif'
    };
    setAdvisors(prev => {
      const updated = [newAdvisor, ...prev];
      try { localStorage.setItem('simta_advisors', JSON.stringify(updated)); } catch { }
      return updated;
    });

    // Auto-sync ke daftar akun terdaftar (simta_registered_users)
    try {
      const regSaved = localStorage.getItem('simta_registered_users');
      let regUsers = regSaved ? JSON.parse(regSaved) : [];
      if (!Array.isArray(regUsers)) regUsers = [];
      const userObj = {
        id: `user-dosen-${newAdvisor.nip || Date.now()}`,
        name: newAdvisor.nama,
        nama: newAdvisor.nama,
        nip: newAdvisor.nip,
        nim: newAdvisor.nip,
        email: newAdvisor.email || `${newAdvisor.nip}@unsri.ac.id`,
        password: newAdvisor.nip,
        role: 'dosen',
        prodi: newAdvisor.prodi,
        kelas: newAdvisor.jabatan_fungsional,
        jabatan_fungsional: newAdvisor.jabatan_fungsional,
        keilmuan: Array.isArray(newAdvisor.keahlian) ? newAdvisor.keahlian.join(', ') : (newAdvisor.keahlian || ''),
        keahlian: newAdvisor.keahlian,
        no_hp: newAdvisor.no_hp
      };
      const exIdx = regUsers.findIndex(u => (newAdvisor.nip && u.nip === newAdvisor.nip) || (newAdvisor.email && u.email === newAdvisor.email));
      if (exIdx >= 0) {
        regUsers[exIdx] = { ...regUsers[exIdx], ...userObj };
      } else {
        regUsers.push(userObj);
      }
      localStorage.setItem('simta_registered_users', JSON.stringify(regUsers));
    } catch { }

    // Sinkronisasi ke Supabase di background
    try {
      if (isSupabaseConfigured && supabase && newAdvisor.nip) {
        await supabase.from('advisors').upsert([{
          nip: newAdvisor.nip,
          nama: newAdvisor.nama,
          email: newAdvisor.email,
          no_hp: newAdvisor.no_hp,
          prodi: newAdvisor.prodi,
          keahlian: newAdvisor.keahlian,
          kuota_dospem1: newAdvisor.kuota_dospem1,
          kuota_dospem2: newAdvisor.kuota_dospem2,
          status: newAdvisor.status
        }], { onConflict: 'nip' });
      }
    } catch (err) {
      console.warn('Sync new advisor to Supabase failed:', err);
    }

    return newAdvisor;
  };

  const updateAdvisor = async (advisorId, updatedFields) => {
    let targetAdv = null;
    setAdvisors(prev => {
      const updated = prev.map(a => {
        if (a.id === advisorId) {
          targetAdv = { ...a, ...updatedFields };
          return targetAdv;
        }
        return a;
      });
      try { localStorage.setItem('simta_advisors', JSON.stringify(updated)); } catch { }
      return updated;
    });

    if (!targetAdv) return;

    // Sinkronisasi jabatan fungsional & data master ke simta_registered_users
    try {
      const regSaved = localStorage.getItem('simta_registered_users');
      if (regSaved) {
        const regUsers = JSON.parse(regSaved);
        if (Array.isArray(regUsers)) {
          const updatedReg = regUsers.map(u => {
            const matchNip = targetAdv.nip && (String(u.nip || u.nim || '').trim() === String(targetAdv.nip).trim());
            const matchEmail = targetAdv.email && (String(u.email || '').trim().toLowerCase() === String(targetAdv.email).trim().toLowerCase());
            if (matchNip || matchEmail) {
              return {
                ...u,
                nama: targetAdv.nama || u.nama,
                email: targetAdv.email || u.email,
                no_hp: targetAdv.no_hp !== undefined ? targetAdv.no_hp : u.no_hp,
                prodi: targetAdv.prodi || u.prodi,
                kelas: targetAdv.jabatan_fungsional || u.kelas,
                jabatan_fungsional: targetAdv.jabatan_fungsional || u.jabatan_fungsional,
                keilmuan: Array.isArray(targetAdv.keahlian) ? targetAdv.keahlian.join(', ') : (targetAdv.keahlian || u.keilmuan),
                keahlian: targetAdv.keahlian || u.keahlian
              };
            }
            return u;
          });
          localStorage.setItem('simta_registered_users', JSON.stringify(updatedReg));
        }
      }
    } catch { }

    // Jika user yang sedang login adalah dosen ini, update currentUser state & session secara langsung
    if (currentUser) {
      const matchNip = targetAdv.nip && (String(currentUser.nip || currentUser.nim || '').trim() === String(targetAdv.nip).trim());
      const matchEmail = targetAdv.email && (String(currentUser.email || '').trim().toLowerCase() === String(targetAdv.email).trim().toLowerCase());
      if (matchNip || matchEmail) {
        setCurrentUserState(prev => {
          const updated = {
            ...prev,
            nama: targetAdv.nama || prev.nama,
            email: targetAdv.email || prev.email,
            no_hp: targetAdv.no_hp !== undefined ? targetAdv.no_hp : prev.no_hp,
            prodi: targetAdv.prodi || prev.prodi,
            kelas: targetAdv.jabatan_fungsional || prev.kelas,
            jabatan_fungsional: targetAdv.jabatan_fungsional || prev.jabatan_fungsional,
            keilmuan: Array.isArray(targetAdv.keahlian) ? targetAdv.keahlian.join(', ') : (targetAdv.keahlian || prev.keilmuan),
            keahlian: targetAdv.keahlian || prev.keahlian
          };
          try { localStorage.setItem('simta_active_user', JSON.stringify(updated)); } catch { }
          return updated;
        });
      }
    }

    // Sinkronisasi ke Supabase di background
    try {
      if (isSupabaseConfigured && supabase) {
        if (targetAdv.nip) {
          const advisorPayload = {
            nama: targetAdv.nama,
            email: targetAdv.email,
            no_hp: targetAdv.no_hp,
            prodi: targetAdv.prodi,
            keahlian: Array.isArray(targetAdv.keahlian) ? targetAdv.keahlian : (targetAdv.keahlian ? [targetAdv.keahlian] : []),
            kuota_dospem1: targetAdv.kuota_dospem1,
            kuota_dospem2: targetAdv.kuota_dospem2,
            status: targetAdv.status
          };
          await supabase.from('advisors').update(advisorPayload).eq('nip', targetAdv.nip);

          const profilePayload = {
            nama: targetAdv.nama,
            email: targetAdv.email,
            no_hp: targetAdv.no_hp,
            prodi: targetAdv.prodi,
            kelas: targetAdv.jabatan_fungsional || 'Asisten Ahli'
          };
          await supabase.from('profiles').update(profilePayload).or(`nip.eq.${targetAdv.nip},nim.eq.${targetAdv.nip}`);
        }
      }
    } catch (err) {
      console.warn('Sync advisor update to Supabase failed:', err);
    }
  };

  const deleteAdvisor = (advisorId) => {
    setAdvisors(prev => {
      const updated = prev.filter(a => a.id !== advisorId);
      try { localStorage.setItem('simta_advisors', JSON.stringify(updated)); } catch { }
      return updated;
    });
  };

  const bulkImportAdvisors = (importedList) => {
    const formatted = importedList.map((item, idx) => ({
      id: `adv-import-${Date.now()}-${idx}`,
      nip: String(item.nip || `1990${idx}123456`).trim(),
      nama: String(item.nama || 'Dosen Pembimbing').trim(),
      email: String(item.email || '').trim(),
      no_hp: String(item.no_hp || '').trim(),
      prodi: item.prodi || 'D3 Manajemen Informatika',
      keahlian: Array.isArray(item.keahlian)
        ? item.keahlian
        : (item.keahlian || 'Umum').split(',').map(s => s.trim()).filter(Boolean),
      kuota_dospem1: Number(item.kuota_dospem1) || 8,
      kuota_dospem2: Number(item.kuota_dospem2) || 8,
      status: 'aktif'
    }));

    setAdvisors(prev => {
      const mapByNip = new Map();
      [...formatted, ...prev].forEach(a => mapByNip.set(a.nip, a));
      const merged = Array.from(mapByNip.values());
      try { localStorage.setItem('simta_advisors', JSON.stringify(merged)); } catch { }
      return merged;
    });
    return formatted.length;
  };

  const assignStudentAdvisors = async (studentNim, dospem1Nip, dospem2Nip, studentNama = '', judulTa = '') => {
    let updatedRecord = null;
    const cleanNim = String(studentNim || '').trim();

    // Resolve names from advisors master
    const d1 = advisors.find(a => a.nip === dospem1Nip);
    const d2 = advisors.find(a => a.nip === dospem2Nip);
    const d1Nama = d1?.nama || '';
    const d2Nama = d2?.nama || '';

    // 1. Update studentAdvisors
    setStudentAdvisors(prev => {
      const existingIdx = prev.findIndex(sa => String(sa.student_nim || '').trim() === cleanNim);
      let statusPembagian = 'belum';
      if (dospem1Nip && dospem2Nip) statusPembagian = 'lengkap';
      else if (dospem1Nip || dospem2Nip) statusPembagian = 'partial';

      const existingJudul = (existingIdx >= 0 && prev[existingIdx].judul_ta && prev[existingIdx].judul_ta !== 'Judul Tugas Akhir' && prev[existingIdx].judul_ta !== 'Rancang Bangun Sistem Informasi Manajemen Tugas Akhir & Peminjaman Ruang Sidang')
        ? prev[existingIdx].judul_ta
        : '';

      updatedRecord = {
        id: existingIdx >= 0 ? prev[existingIdx].id : `std-adv-${Date.now()}`,
        student_nim: cleanNim,
        student_nama: studentNama || (existingIdx >= 0 ? prev[existingIdx].student_nama : 'Mahasiswa'),
        prodi: 'D3 Manajemen Informatika',
        judul_ta: judulTa || existingJudul || '',
        dospem1_nip: dospem1Nip || null,
        dospem2_nip: dospem2Nip || null,
        status_pembagian: statusPembagian,
        updated_at: new Date().toISOString()
      };

      let updatedList;
      if (existingIdx >= 0) {
        updatedList = [...prev];
        updatedList[existingIdx] = updatedRecord;
      } else {
        updatedList = [updatedRecord, ...prev];
      }
      try { localStorage.setItem('simta_student_advisors', JSON.stringify(updatedList)); } catch { }
      return updatedList;
    });

    // 2. Langsung sinkronkan ke thesisTitles (Point 25: Perubahan pembimbing langsung diperbarui)
    let syncedTitle = null;
    setThesisTitles(prev => {
      let matched = false;
      const updated = prev.map(t => {
        if (String(t.mhs_nim || '').trim() === cleanNim) {
          matched = true;
          syncedTitle = {
            ...t,
            pembimbing_1_nip: dospem1Nip || '',
            pembimbing_1_nama: d1Nama,
            pembimbing_1: d1Nama,
            pembimbing_2_nip: dospem2Nip || '',
            pembimbing_2_nama: d2Nama,
            pembimbing_2: d2Nama,
            dospem_confirmed: true, // Langsung aktif & terkonfirmasi
            dospem_confirmed_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          return syncedTitle;
        }
        return t;
      });
      if (matched) {
        try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch { }
      }
      return updated;
    });

    if (syncedTitle) {
      persistThesisTitle(syncedTitle);
    }

    if (isSupabaseConfigured && supabase && updatedRecord) {
      try {
        const payload = {
          student_nim: cleanNim,
          student_nama: updatedRecord.student_nama,
          dospem1_nip: dospem1Nip || null,
          dospem2_nip: dospem2Nip || null,
          status_pembagian: updatedRecord.status_pembagian,
          updated_at: new Date().toISOString()
        };
        await supabase.from('student_advisors').upsert(payload, { onConflict: 'student_nim' });
      } catch (err) {
        console.warn('Failed to persist student advisor assignment to Supabase:', err);
      }
    }
  };

  const bulkAssignStudentAdvisors = async (assignments) => {
    // 1. Update studentAdvisors
    setStudentAdvisors(prev => {
      const map = new Map(prev.map(sa => [String(sa.student_nim || '').trim(), { ...sa }]));
      assignments.forEach(item => {
        const studentNim = String(item.student_nim || '').trim();
        if (!studentNim) return;
        const dospem1Nip = String(item.dospem1_nip || '').trim();
        const dospem2Nip = String(item.dospem2_nip || '').trim();
        let statusPembagian = 'belum';
        if (dospem1Nip && dospem2Nip) statusPembagian = 'lengkap';
        else if (dospem1Nip || dospem2Nip) statusPembagian = 'partial';

        const existing = map.get(studentNim);
        const existingJudul = (existing && existing.judul_ta && existing.judul_ta !== 'Judul Tugas Akhir' && existing.judul_ta !== 'Rancang Bangun Sistem Informasi Manajemen Tugas Akhir & Peminjaman Ruang Sidang')
          ? existing.judul_ta
          : '';

        map.set(studentNim, {
          id: existing ? existing.id : `std-adv-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          student_nim: studentNim,
          student_nama: item.student_nama || (existing ? existing.student_nama : 'Mahasiswa'),
          prodi: existing?.prodi || 'D3 Manajemen Informatika',
          judul_ta: item.judul_ta || existingJudul || '',
          dospem1_nip: dospem1Nip || null,
          dospem2_nip: dospem2Nip || null,
          status_pembagian: statusPembagian,
          updated_at: new Date().toISOString()
        });
      });
      const updatedList = Array.from(map.values());
      try { localStorage.setItem('simta_student_advisors', JSON.stringify(updatedList)); } catch { }
      return updatedList;
    });

    // 2. Langsung sinkronkan ke thesisTitles (Point 25: Perubahan pembimbing langsung diperbarui)
    const bulkSyncedTitles = [];
    setThesisTitles(prev => {
      const assignmentMap = new Map();
      assignments.forEach(a => {
        if (a.student_nim) assignmentMap.set(String(a.student_nim).trim(), a);
      });

      let hasChanges = false;
      const updated = prev.map(t => {
        const cleanNim = String(t.mhs_nim || '').trim();
        const item = assignmentMap.get(cleanNim);
        if (!item) return t;

        hasChanges = true;
        const d1 = advisors.find(adv => adv.nip === item.dospem1_nip);
        const d2 = advisors.find(adv => adv.nip === item.dospem2_nip);
        const d1Nama = d1?.nama || '';
        const d2Nama = d2?.nama || '';

        const synced = {
          ...t,
          pembimbing_1_nip: item.dospem1_nip || '',
          pembimbing_1_nama: d1Nama,
          pembimbing_1: d1Nama,
          pembimbing_2_nip: item.dospem2_nip || '',
          pembimbing_2_nama: d2Nama,
          pembimbing_2: d2Nama,
          dospem_confirmed: true,
          dospem_confirmed_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        bulkSyncedTitles.push(synced);
        return synced;
      });

      if (hasChanges) {
        try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch { }
      }
      return updated;
    });

    if (bulkSyncedTitles.length > 0) {
      persistThesisTitles(bulkSyncedTitles);
    }

    if (isSupabaseConfigured && supabase && assignments.length > 0) {
      try {
        const payload = assignments.map(a => ({
          student_nim: String(a.student_nim).trim(),
          dospem1_nip: a.dospem1_nip ? String(a.dospem1_nip).trim() : null,
          dospem2_nip: a.dospem2_nip ? String(a.dospem2_nip).trim() : null,
          updated_at: new Date().toISOString()
        }));
        await supabase.from('student_advisors').upsert(payload, { onConflict: 'student_nim' });
      } catch (err) {
        console.warn('Failed to bulk upsert student advisors to Supabase:', err);
      }
    }

    return assignments.length;
  };

  const stripAcademicTitles = (str) => String(str || '').toLowerCase()
    .replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '')
    .replace(/[^a-z0-9]/g, ' ')
    .trim();

  const getStudentAdvisors = (studentNim) => {
    if (!studentNim) return { dospem1: null, dospem2: null, record: null };
    const cleanNim = String(studentNim).trim();
    const record = (studentAdvisors || []).find(sa => String(sa.student_nim || '').trim() === cleanNim);
    if (!record) return { dospem1: null, dospem2: null, record: null };

    const d1Nip = String(record.dospem1_nip || '').trim();
    const d2Nip = String(record.dospem2_nip || '').trim();

    let dospem1 = (advisors || []).find(a => String(a.nip || '').trim() === d1Nip) || null;
    let dospem2 = (advisors || []).find(a => String(a.nip || '').trim() === d2Nip) || null;

    if (!dospem1 && d1Nip) {
      dospem1 = {
        nip: d1Nip,
        nama: record.dospem1_nama || (d1Nip === '198410012009121005' ? 'Dr. Abdiansah, S.Kom., M.Cs.' : ''),
        email: d1Nip === '198410012009121005' ? 'abdiansah@unsri.ac.id' : `${d1Nip}@unsri.ac.id`
      };
    }
    if (!dospem2 && d2Nip) {
      dospem2 = {
        nip: d2Nip,
        nama: record.dospem2_nama || (d2Nip === '199306042024062006' ? 'Yesinta Florencia, S.Kom., M.Kom.' : ''),
        email: d2Nip === '199306042024062006' ? 'yesinta@unsri.ac.id' : `${d2Nip}@unsri.ac.id`
      };
    }

    return { dospem1, dospem2, record };
  };

  const isLecturerForThesisTitle = (title, user) => {
    if (!title || !user || user.role !== 'dosen') return false;
    const userNip = String(user.nip || user.nim || '').trim();
    const d1Nip = String(title.pembimbing_1_nip || '').trim();
    const d2Nip = String(title.pembimbing_2_nip || '').trim();

    if (userNip) {
      if (d1Nip && d1Nip === userNip) return true;
      if (d2Nip && d2Nip === userNip) return true;
    }

    const a = stripAcademicTitles(user.nama);
    const d1Nama = stripAcademicTitles(title.pembimbing_1_nama || title.pembimbing_1);
    const d2Nama = stripAcademicTitles(title.pembimbing_2_nama || title.pembimbing_2);

    if (a && d1Nama && (a.includes(d1Nama) || d1Nama.includes(a))) return true;
    if (a && d2Nama && (a.includes(d2Nama) || d2Nama.includes(a))) return true;

    if (a && (d1Nama || d2Nama)) {
      const wordsA = a.split(/\s+/).filter(w => w.length > 2);
      if (d1Nama) {
        const wordsD1 = d1Nama.split(/\s+/).filter(w => w.length > 2);
        if (wordsA.some(w => wordsD1.includes(w))) return true;
      }
      if (d2Nama) {
        const wordsD2 = d2Nama.split(/\s+/).filter(w => w.length > 2);
        if (wordsA.some(w => wordsD2.includes(w))) return true;
      }
    }

    const mhsNim = String(title.mhs_nim || '').trim();
    if (mhsNim && typeof getStudentAdvisors === 'function') {
      const adv = getStudentAdvisors(mhsNim);
      if (adv) {
        if (adv.dospem1) {
          if (userNip && String(adv.dospem1.nip || '').trim() === userNip) return true;
          const cleanName1 = stripAcademicTitles(adv.dospem1.nama);
          if (cleanName1 && a && (cleanName1.includes(a) || a.includes(cleanName1))) return true;
        }
        if (adv.dospem2) {
          if (userNip && String(adv.dospem2.nip || '').trim() === userNip) return true;
          const cleanName2 = stripAcademicTitles(adv.dospem2.nama);
          if (cleanName2 && a && (cleanName2.includes(a) || a.includes(cleanName2))) return true;
        }
      }
    }

    return false;
  };

  const getLecturerRoleForThesisTitle = (title, user) => {
    if (!title || !user) return 'Pembimbing';
    const userNip = String(user.nip || user.nim || '').trim();
    const d1Nip = String(title.pembimbing_1_nip || '').trim();
    const d2Nip = String(title.pembimbing_2_nip || '').trim();

    if (userNip && d1Nip && d1Nip === userNip) return 'Pembimbing 1';
    if (userNip && d2Nip && d2Nip === userNip) return 'Pembimbing 2';

    const a = stripAcademicTitles(user.nama);
    const d1Nama = stripAcademicTitles(title.pembimbing_1_nama || title.pembimbing_1);
    const d2Nama = stripAcademicTitles(title.pembimbing_2_nama || title.pembimbing_2);
    if (a && d1Nama && (a.includes(d1Nama) || d1Nama.includes(a))) return 'Pembimbing 1';
    if (a && d2Nama && (a.includes(d2Nama) || d2Nama.includes(a))) return 'Pembimbing 2';

    const mhsNim = String(title.mhs_nim || '').trim();
    if (mhsNim && typeof getStudentAdvisors === 'function') {
      const adv = getStudentAdvisors(mhsNim);
      if (adv?.dospem1) {
        if (userNip && String(adv.dospem1.nip || '').trim() === userNip) return 'Pembimbing 1';
        const clean1 = stripAcademicTitles(adv.dospem1.nama);
        if (clean1 && a && (clean1.includes(a) || a.includes(clean1))) return 'Pembimbing 1';
      }
      if (adv?.dospem2) {
        if (userNip && String(adv.dospem2.nip || '').trim() === userNip) return 'Pembimbing 2';
        const clean2 = stripAcademicTitles(adv.dospem2.nama);
        if (clean2 && a && (clean2.includes(a) || a.includes(clean2))) return 'Pembimbing 2';
      }
    }
    return 'Pembimbing';
  };

  const getLatestStudentRevision = (title) => {
    if (!Array.isArray(title?.riwayat_revisi) || title.riwayat_revisi.length === 0) return null;
    return title.riwayat_revisi.find(r => r.tipe === 'revisi_mahasiswa') || null;
  };

  // Sinkronkan otomatis alokasi dosen pembimbing ke usulan judul mahasiswa jika belum terisi
  useEffect(() => {
    if (!thesisTitles?.length || !studentAdvisors?.length || !advisors?.length) return;

    let hasChange = false;
    const enriched = thesisTitles.map(t => {
      const cleanNim = String(t.mhs_nim || '').trim();
      if (!cleanNim) return t;

      const adv = getStudentAdvisors(cleanNim);
      if (!adv || (!adv.dospem1 && !adv.dospem2)) return t;

      const currentD1Nama = t.pembimbing_1_nama || t.pembimbing_1;
      const currentD2Nama = t.pembimbing_2_nama || t.pembimbing_2;

      const shouldFillD1 = !currentD1Nama && adv.dospem1?.nama;
      const shouldFillD2 = !currentD2Nama && adv.dospem2?.nama;

      if (shouldFillD1 || shouldFillD2) {
        hasChange = true;
        const d1Nama = currentD1Nama || adv.dospem1?.nama || '';
        const d1Nip = t.pembimbing_1_nip || adv.dospem1?.nip || '';
        const d2Nama = currentD2Nama || adv.dospem2?.nama || '';
        const d2Nip = t.pembimbing_2_nip || adv.dospem2?.nip || '';

        return {
          ...t,
          pembimbing_1_nip: d1Nip,
          pembimbing_1_nama: d1Nama,
          pembimbing_1: d1Nama,
          pembimbing_2_nip: d2Nip,
          pembimbing_2_nama: d2Nama,
          pembimbing_2: d2Nama
        };
      }
      return t;
    });

    if (hasChange) {
      setThesisTitles(enriched);
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(enriched)); } catch { }
    }
  }, [studentAdvisors, advisors, thesisTitles]);

  // Helper pencocokan dosen pembimbing untuk bimbingan
  const isLecturerForConsultation = (cons, user) => {
    if (!user || user.role !== 'dosen' || !cons) return false;
    const userNip = String(user.nip || user.nim || '').trim();
    const consNip = String(cons.dosen_nip || '').trim();
    if (consNip && userNip && consNip === userNip) return true;

    const stripTitles = (str) => String(str || '').toLowerCase()
      .replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '')
      .replace(/[^a-z0-9]/g, ' ')
      .trim();
    const a = stripTitles(user.nama);
    const b = stripTitles(cons.dosen_nama);
    if (a && b && (a.includes(b) || b.includes(a))) return true;

    if (a && b) {
      const wordsA = a.split(/\s+/).filter(w => w.length > 2);
      const wordsB = b.split(/\s+/).filter(w => w.length > 2);
      if (wordsA.some(w => wordsB.includes(w))) return true;
    }

    const mhsNim = String(cons.mhs_nim || '').trim();
    if (mhsNim && typeof getStudentAdvisors === 'function') {
      const adv = getStudentAdvisors(mhsNim);
      if (adv) {
        const isPemb2 = String(cons.pembimbing || '').includes('2');
        const assigned = isPemb2 ? adv.dospem2 : adv.dospem1;
        if (assigned) {
          if (assigned.nip && userNip && String(assigned.nip).trim() === userNip) return true;
          const cleanAssigned = stripTitles(assigned.nama);
          if (cleanAssigned && a && (cleanAssigned.includes(a) || a.includes(cleanAssigned))) return true;
        }
      }
    }
    return false;
  };

  const createConsultationNotificationForDosen = (cons, activeUser) => {
    const notifTitle = 'Pengajuan Bimbingan Baru';
    const notifMessage = `Mahasiswa ${cons.mhs_nama || 'Mahasiswa'} (${cons.mhs_nim || ''}) mengajukan bimbingan baru ke ${cons.pembimbing || 'Dosen Pembimbing'}.`;
    return {
      id: `notif-cons-${cons.id}`,
      profile_id: activeUser.id,
      recipient_role: 'dosen',
      recipient_nip: String(activeUser.nip || activeUser.nim || '').trim(),
      recipient_nama: activeUser.nama,
      related_type: 'bimbingan_masuk',
      consultation_id: cons.id,
      status: 'menunggu_tanggapan',
      pembimbing: cons.pembimbing || 'Pembimbing',
      dosen_nama: cons.dosen_nama || activeUser.nama,
      dosen_nip: cons.dosen_nip || activeUser.nip,
      mhs_nama: cons.mhs_nama,
      mhs_nim: cons.mhs_nim,
      bab_topik: cons.bab_topik || '',
      action_url: `/dosen/validasi?nim=${cons.mhs_nim}`,
      title: notifTitle,
      message: notifMessage,
      is_read: false,
      is_email_sent: true,
      created_at: cons.created_at || new Date().toISOString()
    };
  };

  // Departments (Program Studi) database state with dynamic local persistence
  const [departments, setDepartments] = useState(() => {
    try {
      const saved = localStorage.getItem('simta_departments');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(d => d.code === 'TI' && d.name === 'Teknik Informatika' ? { ...d, name: 'S1 Teknik Informatika' } : d);
        }
      }
    } catch { }
    return MOCK_DEPARTMENTS;
  });

  const addDepartment = (newDept) => {
    const deptObj = {
      id: `dept-${Date.now()}`,
      code: (newDept.code || '').toUpperCase().trim(),
      name: (newDept.name || '').trim()
    };
    setDepartments(prev => {
      const updated = [...prev, deptObj];
      try { localStorage.setItem('simta_departments', JSON.stringify(updated)); } catch { }
      return updated;
    });
    return deptObj;
  };

  // Restore active user strictly from verified local active session (never auto-login fallback)
  useEffect(() => {
    const saved = getSavedUser();
    if (saved && !currentUser) {
      setCurrentUserState(saved);
      setIsAuthenticated(true);
    }

    // 1b. Reconcile active mahasiswa session with Supabase student_credentials
    //     so cross-browser activation or server-side account resets override stale localStorage
    const activeMhs = saved || currentUser;
    if (activeMhs && activeMhs.role === 'mahasiswa') {
      const studentNim = normalizeNim(activeMhs.nim || activeMhs.nip);
      if (studentNim) {
        getStudentCredential(studentNim, { fresh: true }).then(cred => {
          if (!cred || !cred.fromServer) return;
          setCurrentUserState(prev => {
            if (!prev || prev.role !== 'mahasiswa' || normalizeNim(prev.nim || prev.nip) !== studentNim) return prev;
            const phoneVal = (cred.noHp && isValidNonDummyPhone(cred.noHp)) ? cred.noHp : ((cred.no_hp && isValidNonDummyPhone(cred.no_hp)) ? cred.no_hp : (prev.no_hp && isValidNonDummyPhone(prev.no_hp) ? prev.no_hp : ''));
            const avatarVal = cred.avatar_url || cred.avatarUrl || prev.avatar_url || '';
            const isCompleted = cred.isProfileCompleted === true || Boolean(phoneVal) || prev.is_profile_completed === true;
            const nextUser = {
              ...prev,
              is_profile_completed: isCompleted,
              ...(cred.nama ? { nama: cred.nama } : {}),
              ...(phoneVal ? { no_hp: phoneVal } : {}),
              ...(avatarVal ? { avatar_url: avatarVal } : {}),
              ...(cred.kelas ? { kelas: cred.kelas } : {}),
              ...(cred.prodi ? { prodi: cred.prodi } : {}),
              ...(!cred.hasPassword && !prev.password_hash && prev.password === studentNim ? { password: studentNim } : {})
            };
            try {
              localStorage.setItem('simta_active_user', JSON.stringify(nextUser));
              const allReg = getRegisteredUsers();
              const idx = allReg.findIndex(u => normalizeNim(u.nim || u.nip) === studentNim);
              if (idx !== -1) {
                allReg[idx] = { ...allReg[idx], ...nextUser };
                localStorage.setItem('simta_registered_users', JSON.stringify(allReg));
              }
            } catch {}
            return nextUser;
          });
        }).catch(() => {});
      }
    }

    return () => {};
  }, []);

  // 2. Sync with backend API cleanly per authenticated user scope (zero heavy polling on public/login routes)
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      return undefined;
    }

    const activeScopeUser = currentUser || getSavedUser();
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
    const isPublicNoBootstrap =
      !activeScopeUser &&
      (pathname === '/' || pathname === '/login' || pathname === '/documents' || pathname === '/register');

    if (isPublicNoBootstrap) {
      setConsultationsHydrated(true);
      setAdminCmsHydrated(true);
      return undefined;
    }

    const bootstrapTables = !activeScopeUser && pathname.startsWith('/verify/bimbingan')
      ? ['advisors', 'student_advisors']
      : [];
    const shouldLoadTable = (tableName) => bootstrapTables.length === 0 || bootstrapTables.includes(tableName);

    const resolveMountDataset = async (bootstrapPromise, tableName, fallbackFactory) => {
      if (bootstrapPromise) {
        try {
          const bootRes = await bootstrapPromise;
          if (!bootRes?.error && bootRes?.data && Array.isArray(bootRes.data[tableName])) {
            return { data: bootRes.data[tableName], error: null };
          }
        } catch {
          // Fallback ke query per tabel apabila bootstrap belum tersedia
        }
      }
      return fallbackFactory();
    };

    const bootstrapOptions = activeScopeUser
      ? {
          role: String(activeScopeUser.role || '').toLowerCase(),
          nim: normalizeNim(activeScopeUser.nim || activeScopeUser.nip || ''),
        }
      : {};

    const mountBootstrapPromise = typeof supabase.bootstrap === 'function'
      ? supabase.bootstrap(bootstrapTables, bootstrapOptions)
      : null;

    // 2a. Fetch core SIMTA datasets live from backend (single-shot cached bootstrap with per-table fallback)
    const initialProfilesPromise = shouldLoadTable('profiles')
      ? resolveMountDataset(
          mountBootstrapPromise,
          'profiles',
          () => supabase.from('profiles').select('*')
        )
      : Promise.resolve({ data: [], error: null });
    if (shouldLoadTable('profiles')) {
      initialProfilesPromise
        .then(({ data, error }) => {
          if (!error && data && data.length > 0) {
            const cleaned = data.filter(p => {
              const nameLower = String(p.nama || '').toLowerCase();
              const nip = String(p.nip || '');
              const id = String(p.id || '');
              return (
                id !== '5ccb09e6-7a1e-4ada-8b08-5df0d406bd40' &&
                id !== 'user-kaprodi-hendra' &&
                nip !== '197805122005011002' &&
                !nameLower.includes('hendra kusuma') &&
                !nameLower.includes('indra') &&
                !nameLower.includes('budi dosen') &&
                !nameLower.includes('ahmad zaki') &&
                !nameLower.includes('ahmad dahlan')
              );
            });
            setDbProfiles(cleaned);
          }
        });
    }
    if (shouldLoadTable('advisors')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'advisors',
        () => supabase.from('advisors').select('*').order('nama', { ascending: true })
      )
        .then(({ data, error }) => {
          if (!error && data && data.length > 0) {
            const cleanedAdvisors = data.filter(adv => {
              const nameLower = String(adv.nama || '').toLowerCase();
              const nip = String(adv.nip || '');
              const id = String(adv.id || '');
              return (
                id !== '5ccb09e6-7a1e-4ada-8b08-5df0d406bd40' &&
                id !== 'user-kaprodi-hendra' &&
                nip !== '197805122005011002' &&
                !nameLower.includes('hendra kusuma') &&
                !nameLower.includes('indra') &&
                !nameLower.includes('budi dosen') &&
                !nameLower.includes('ahmad zaki') &&
                !nameLower.includes('ahmad dahlan')
              );
            }).map(adv => {
              let wa = adv.link_wa_group;
              if (!wa) {
                try {
                  const localAdvs = JSON.parse(localStorage.getItem('simta_advisors') || '[]');
                  const matched = localAdvs.find(a => String(a.nip) === String(adv.nip));
                  wa = matched?.link_wa_group;
                } catch {}
              }
              if (!wa && String(adv.nip) === '198410012009121005') {
                wa = 'https://chat.whatsapp.com/E8JElpcoGjPOAwz4cRg6nl';
              }
              const official = OFFICIAL_DOSEN_HOMEBASE[String(adv.nip)];
              return {
                ...adv,
                pendidikan: official ? official.pendidikan : (adv.pendidikan || (/\bDr\.\s/i.test(adv.nama || '') || /Ph\.D/i.test(adv.nama || '') ? 'S3' : 'S2')),
                jabatan_fungsional: official ? official.jabatan_fungsional : (adv.jabatan_fungsional || 'Asisten Ahli'),
                no_hp: adv.no_hp || (String(adv.nip) === '198410012009121005' ? '0895-3787-34847' : ''),
                link_wa_group: wa || ''
              };
            });
            setAdvisors(cleanedAdvisors);
            try { localStorage.setItem('simta_advisors', JSON.stringify(cleanedAdvisors)); } catch {}

            // Sinkronkan currentUser jika dosen yang sedang aktif
            if (currentUserRef.current?.role === 'dosen') {
              const myNip = currentUserRef.current.nip || currentUserRef.current.nim;
              const myAdv = cleanedAdvisors.find(a => String(a.nip) === String(myNip));
              if (myAdv) {
                setCurrentUserState(prev => {
                  if (!prev) return prev;
                  const updated = {
                    ...prev,
                    no_hp: myAdv.no_hp || prev.no_hp || '',
                    link_wa_group: myAdv.link_wa_group || prev.link_wa_group || ''
                  };
                  try { localStorage.setItem('simta_active_user', JSON.stringify(updated)); } catch {}
                  return updated;
                });
              }
            }
          }
        });
    }
    const initialStudentAdvisorsPromise = shouldLoadTable('student_advisors')
      ? resolveMountDataset(
          mountBootstrapPromise,
          'student_advisors',
          () => supabase.from('student_advisors').select('*')
        )
      : Promise.resolve({ data: [], error: null });
    if (shouldLoadTable('student_advisors')) {
      initialStudentAdvisorsPromise
        .then(({ data, error }) => {
          if (!error && data && data.length > 0) {
            setStudentAdvisors(prev => {
              const localMap = new Map(prev.map(item => [String(item.student_nim).trim(), item]));
              const merged = data.map(remoteItem => {
                const nim = String(remoteItem.student_nim).trim();
                const local = localMap.get(nim);
                const cachedCred = getCachedStudentCredential(nim);
                const d1 = remoteItem.dospem1_nip || local?.dospem1_nip || null;
                const d2 = remoteItem.dospem2_nip || local?.dospem2_nip || null;
                let st = 'belum';
                if (d1 && d2) st = 'lengkap';
                else if (d1 || d2) st = 'partial';
                const preservedPhone = (remoteItem.no_hp && isValidNonDummyPhone(remoteItem.no_hp))
                  ? remoteItem.no_hp
                  : ((cachedCred?.noHp && isValidNonDummyPhone(cachedCred.noHp))
                      ? cachedCred.noHp
                      : ((local?.no_hp && isValidNonDummyPhone(local.no_hp)) ? local.no_hp : ''));
                const preservedKelas = normalizeStudentAngkatan(remoteItem.kelas || cachedCred?.kelas || local?.kelas) || local?.kelas || '';
                return {
                  ...local,
                  ...remoteItem,
                  dospem1_nip: d1,
                  dospem2_nip: d2,
                  status_pembagian: st,
                  ...(preservedPhone ? { no_hp: preservedPhone } : {}),
                  ...(preservedKelas ? { kelas: preservedKelas } : {}),
                };
              });

              localMap.forEach((localItem, nim) => {
                if (!data.some(r => String(r.student_nim).trim() === nim)) {
                  merged.push(localItem);
                }
              });

              try { localStorage.setItem('simta_student_advisors', JSON.stringify(merged)); } catch { }
              return merged;
            });

            // Sinkronkan juga langsung ke currentUser jika mahasiswa yang login memiliki no_hp di student_advisors
            try {
              const currentMhs = currentUserRef?.current;
              if (currentMhs && currentMhs.role === 'mahasiswa') {
                const sNim = normalizeNim(currentMhs.nim || currentMhs.nip);
                const matchedSa = data.find(r => normalizeNim(r.student_nim) === sNim);
                if (matchedSa && matchedSa.no_hp && isValidNonDummyPhone(matchedSa.no_hp)) {
                  setCurrentUserState(prev => {
                    if (!prev || prev.role !== 'mahasiswa' || normalizeNim(prev.nim || prev.nip) !== sNim) return prev;
                    if (prev.no_hp === matchedSa.no_hp && prev.is_profile_completed) return prev;
                    const next = {
                      ...prev,
                      no_hp: matchedSa.no_hp,
                      is_profile_completed: true,
                      ...(matchedSa.student_nama && (!prev.nama || prev.nama === 'Mahasiswa UNSRI') ? { nama: matchedSa.student_nama } : {}),
                      ...(matchedSa.kelas && (!prev.kelas || prev.kelas === 'MI 2024') ? { kelas: normalizeStudentAngkatan(matchedSa.kelas) } : {})
                    };
                    try {
                      localStorage.setItem('simta_active_user', JSON.stringify(next));
                      const allReg = getRegisteredUsers();
                      const idx = allReg.findIndex(u => normalizeNim(u.nim || u.nip) === sNim);
                      if (idx !== -1) {
                        allReg[idx] = { ...allReg[idx], ...next };
                        localStorage.setItem('simta_registered_users', JSON.stringify(allReg));
                      }
                    } catch {}
                    return next;
                  });
                }
              }
            } catch (syncSaErr) {
              console.warn('Sync student_advisors to currentUser warning:', syncSaErr);
            }
          }
        });
    }
    if (shouldLoadTable('thesis_consultations')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'thesis_consultations',
        () => supabase.from('thesis_consultations').select('*')
      )
        .then(({ data, error }) => {
          if (!error && Array.isArray(data)) {
            if (data.length === 0) {
              setConsultations([]);
              try { localStorage.setItem('simta_consultations', JSON.stringify([])); } catch { }
              setNotifications(currNotifs => {
                const cleaned = currNotifs.filter(n =>
                  n.related_type !== 'bimbingan_masuk' &&
                  n.related_type !== 'bimbingan_status' &&
                  n.related_type !== 'consultation'
                );
                try { localStorage.setItem('simta_notifications', JSON.stringify(cleaned)); } catch { }
                return cleaned;
              });
              setConsultationsHydrated(true);
              return;
            }
            const parsedList = data.map(remoteItem => parseConsultationItem(remoteItem));
            setConsultations(parsedList);
            try { localStorage.setItem('simta_consultations', JSON.stringify(parsedList)); } catch { }

            // Reconcile notifications for responded consultations so they appear in student notification bell
            const activeUser = currentUserRef.current;
            if (activeUser?.role === 'mahasiswa') {
              const cleanNim = String(activeUser.nim || '').trim();
              const respondedForStudent = parsedList.filter(item =>
                (!cleanNim || String(item.mhs_nim).trim() === cleanNim) &&
                item.status && item.status !== 'menunggu_tanggapan'
              );

              if (respondedForStudent.length > 0) {
                const readIds = getReadNotificationIds();
                setNotifications(currNotifs => {
                  let updatedNotifs = [...currNotifs];
                  let changed = false;

                  respondedForStudent.forEach(item => {
                    const notifSyncId = `notif-sync-${item.id}-${item.status}`;
                    const consultKey = `consultation_${item.id}_${item.status}`;

                    // Cek apakah sudah pernah dibaca atau dihapus pengguna
                    if (readIds.has(notifSyncId) || readIds.has(consultKey) || readIds.has(String(item.id))) {
                      return;
                    }

                    const alreadyExists = updatedNotifs.some(n =>
                      (String(n.consultation_id) === String(item.id) && n.status === item.status) ||
                      String(n.id) === notifSyncId
                    );

                    if (!alreadyExists) {
                      const studentNim = String(item.mhs_nim || cleanNim || '').trim();
                      const resolvedJenisRevisi = item.jenis_revisi || (
                        item.status === 'disetujui' ? 'Disetujui' :
                          item.status === 'ditolak' ? 'Ditolak' : 'Minor'
                      );
                      const notifTitle = item.status === 'disetujui'
                        ? 'Bimbingan Disetujui'
                        : `Tanggapan Bimbingan: ${resolvedJenisRevisi === 'Ditolak' ? 'Ditolak' : `Revisi ${resolvedJenisRevisi}`}`;
                      const cleanNote = String(item.masukan_dosen || '').replace(/^\[.*?\]\s*/, '').trim();
                      const notifMessage = `${item.dosen_nama || 'Dosen Pembimbing'} telah memvalidasi sesi bimbingan "${item.bab_topik || 'Tugas Akhir'}": "${cleanNote || 'Silakan cek kartu dan catatan bimbingan Anda.'}"`;

                      const notifItem = {
                        id: `notif-sync-${item.id}-${item.status}`,
                        profile_id: studentNim || 'user-mhs-aulia',
                        recipient_role: 'mahasiswa',
                        recipient_nim: studentNim,
                        recipient_nama: item.mhs_nama || '',
                        related_type: 'bimbingan_status',
                        consultation_id: item.id,
                        status: item.status,
                        jenis_revisi: resolvedJenisRevisi,
                        dosen_nama: item.dosen_nama || 'Dosen Pembimbing',
                        bab_topik: item.bab_topik || '',
                        title: notifTitle,
                        message: notifMessage,
                        is_read: false,
                        created_at: item.reviewed_at || item.created_at || new Date().toISOString()
                      };

                      updatedNotifs.unshift(notifItem);
                      changed = true;
                    }
                  });

                  if (changed) {
                    try { localStorage.setItem('simta_notifications', JSON.stringify(updatedNotifs)); } catch {}
                    return updatedNotifs;
                  }
                  return currNotifs;
                });
              }
            }

            if (activeUser?.role === 'dosen') {
              const pendingForLecturer = parsedList.filter(item =>
                item.status === 'menunggu_tanggapan' && isLecturerForConsultation(item, activeUser)
              );

              if (pendingForLecturer.length > 0) {
                setNotifications(currNotifs => {
                  let updatedNotifs = [...currNotifs];
                  let changed = false;

                  pendingForLecturer.forEach(item => {
                    const alreadyExists = updatedNotifs.some(n =>
                      String(n.consultation_id) === String(item.id) &&
                      n.related_type === 'bimbingan_masuk'
                    );

                    if (!alreadyExists) {
                      const notifItem = createConsultationNotificationForDosen(item, activeUser);
                      updatedNotifs.unshift(notifItem);
                      changed = true;
                    }
                  });

                  if (changed) {
                    try { localStorage.setItem('simta_notifications', JSON.stringify(updatedNotifs)); } catch {}
                    return updatedNotifs;
                  }
                  return currNotifs;
                });
              }
            }
          }
          setConsultationsHydrated(true);
        })
        .catch(() => {
          setConsultationsHydrated(true);
        });
    } else {
      setConsultationsHydrated(true);
    }

    // Sinkronisasi AJAX polling lintas perangkat untuk data real-time (hanya aktif saat user login)
    let cleanupPollingSync = null;

    if (activeScopeUser) {
      try {
        const consultationFingerprint = (list) =>
          (list || [])
            .map((c) => `${c.id}|${c.status}|${c.jenis_revisi}|${c.masukan_dosen}|${c.catatan_mahasiswa}|${c.tanggal}|${c.waktu}|${c.file_revisi_url || ''}`)
            .sort()
            .join('||');

        const titleFingerprint = (list) =>
          (list || [])
            .map((t) => `${t.id}|${t.status}|${t.judul}|${t.rekomendasi_dospem_status}|${t.pembimbing_1_nip}|${t.pembimbing_2_nip}|${t.updated_at || ''}`)
            .sort()
            .join('||');

        const studentAdvisorFingerprint = (list) =>
          (list || [])
            .map((sa) => `${sa.student_nim}|${sa.dospem1_nip}|${sa.dospem2_nip}|${sa.status_pembagian}|${sa.updated_at || ''}`)
            .sort()
            .join('||');

        let pollInFlight = false;
        let lastPollAtMs = Date.now();
        let lastSecondarySyncMs = Date.now();
        let pollBackoffUntilMs = 0;
        let lastTableVersions = null;

        if (mountBootstrapPromise) {
          mountBootstrapPromise
            .then((bootRes) => {
              if (bootRes?.versions && typeof bootRes.versions === 'object') {
                lastTableVersions = { ...bootRes.versions };
              }
            })
            .catch(() => {});
        }

        const syncDatasetsViaPolling = async (forceFull = false, bypassCooldown = false) => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          const activeUser = currentUserRef.current;
          if (!activeUser) return;
          if (pollInFlight || hasActiveWriteMutation()) return;
          const nowAttemptMs = Date.now();
          if (nowAttemptMs < pollBackoffUntilMs) return;
          if (forceFull && !bypassCooldown && (nowAttemptMs - lastPollAtMs) < 45000) return;
          pollInFlight = true;
          lastPollAtMs = nowAttemptMs;

          const isMahasiswa = String(activeUser.role || '').toLowerCase() === 'mahasiswa';
          const mhsNim = isMahasiswa ? normalizeNim(activeUser.nim || activeUser.nip || '') : '';

          try {
            const consQuery = isMahasiswa && mhsNim
              ? supabase.from('thesis_consultations').select('*').eq('mhs_nim', mhsNim)
              : supabase.from('thesis_consultations').select('*');
            const { data: consData, error: consErr } = await consQuery;
            if (consErr) {
              pollBackoffUntilMs = Date.now() + 30000;
              return;
            }
            if (Array.isArray(consData)) {
              const parsedList = consData.map(remoteItem => parseConsultationItem(remoteItem));
              setConsultations(prev => {
                const nowMs = Date.now();
                const remoteMap = new Map(parsedList.map(item => [String(item.id), item]));

                const reconciledRemote = parsedList.map(remoteItem => {
                  const localMatch = prev.find(p => String(p.id) === String(remoteItem.id));
                  if (!localMatch) return remoteItem;
                  const touchedMs = localMatch._localUpdatedAt || (localMatch.reviewed_at ? Date.parse(localMatch.reviewed_at) : 0);
                  if (touchedMs > 0 && (nowMs - touchedMs) < 15000) {
                    return {
                      ...remoteItem,
                      ...localMatch,
                    };
                  }
                  if (localMatch.reviewed_at && remoteItem.status !== 'menunggu_tanggapan') {
                    return { ...remoteItem, reviewed_at: localMatch.reviewed_at };
                  }
                  return remoteItem;
                });

                const recentLocalOnly = prev.filter(item => {
                  if (remoteMap.has(String(item.id))) return false;
                  const createdMs = item._localUpdatedAt || (item.created_at ? Date.parse(item.created_at) : 0);
                  return createdMs > 0 && (nowMs - createdMs) < 15000;
                });

                const merged = [...recentLocalOnly, ...reconciledRemote];
                if (consultationFingerprint(prev) === consultationFingerprint(merged)) {
                  return prev;
                }
                consultationsRef.current = merged;
                try { localStorage.setItem('simta_consultations', JSON.stringify(merged)); } catch { }
                return merged;
              });
            }

            const nowTick = Date.now();
            if (forceFull || (nowTick - lastSecondarySyncMs) >= 180000) {
              lastSecondarySyncMs = nowTick;

              const titlesQuery = isMahasiswa && mhsNim
                ? supabase.from('thesis_titles').select('*').eq('mhs_nim', mhsNim).order('created_at', { ascending: false })
                : supabase.from('thesis_titles').select('*').order('created_at', { ascending: false });
              const saQuery = isMahasiswa
                ? Promise.resolve({ data: null, error: null })
                : supabase.from('student_advisors').select('*');
              const metaQuery = isMahasiswa
                ? Promise.resolve({ data: null, error: null })
                : supabase.from('admin_cms').select('id,judul,kategori,isi,status,updated_at').eq('kategori', 'student_profile_meta');

              const [titlesRes, saRes, schedRes, metaRes] = await Promise.all([
                titlesQuery,
                saQuery,
                supabase.from('admin_cms').select('id,isi,updated_at').in('id', ['system_defense_schedules', 'system_dismissed_auto_schedules']),
                metaQuery,
              ]);

              if (!metaRes.error && Array.isArray(metaRes.data) && metaRes.data.length > 0) {
                const metaChanged = hydrateStudentProfileMeta(metaRes.data);
                if (metaChanged) {
                  if (mhsAccountsCacheRef?.current) {
                    mhsAccountsCacheRef.current = null;
                  }
                  setAccountsVersion(v => v + 1);
                }
              }

              if (!saRes.error && Array.isArray(saRes.data) && saRes.data.length > 0) {
                setStudentAdvisors(prev => {
                  const normalizedSa = saRes.data.map(item => {
                    const d1 = item.dospem1_nip || null;
                    const d2 = item.dospem2_nip || null;
                    let st = 'belum';
                    if (d1 && d2) st = 'lengkap';
                    else if (d1 || d2) st = 'partial';
                    return { ...item, dospem1_nip: d1, dospem2_nip: d2, status_pembagian: st };
                  });
                  if (studentAdvisorFingerprint(prev) === studentAdvisorFingerprint(normalizedSa)) {
                    return prev;
                  }
                  if (mhsAccountsCacheRef?.current) {
                    mhsAccountsCacheRef.current = null;
                  }
                  try { localStorage.setItem('simta_student_advisors', JSON.stringify(normalizedSa)); } catch { }
                  return normalizedSa;
                });
              }

              if (!titlesRes.error && Array.isArray(titlesRes.data)) {
                const normalizedTitles = titlesRes.data.map(normalizeThesisTitleRecord);
                setThesisTitles(prev => {
                  if (isMahasiswa && mhsNim) {
                    const otherTitles = prev.filter(t => String(t.mhs_nim || '').trim() !== mhsNim);
                    const combined = [...normalizedTitles, ...otherTitles];
                    if (titleFingerprint(prev) === titleFingerprint(combined)) {
                      return prev;
                    }
                    thesisTitlesRef.current = combined;
                    try { localStorage.setItem('simta_thesis_titles', JSON.stringify(combined)); } catch { }
                    return combined;
                  }
                  if (titleFingerprint(prev) === titleFingerprint(normalizedTitles)) {
                    return prev;
                  }
                  thesisTitlesRef.current = normalizedTitles;
                  try { localStorage.setItem('simta_thesis_titles', JSON.stringify(normalizedTitles)); } catch { }
                  return normalizedTitles;
                });
              }

              if (!schedRes.error && Array.isArray(schedRes.data)) {
                try {
                  const dismissedRow = schedRes.data.find(r => r && r.id === 'system_dismissed_auto_schedules' && r.isi);
                  if (dismissedRow?.isi) {
                    const parsedDismissed = typeof dismissedRow.isi === 'string' ? JSON.parse(dismissedRow.isi) : dismissedRow.isi;
                    applyRemoteDismissedAutoNims(parsedDismissed);
                  } else {
                    applyRemoteDismissedAutoNims([]);
                  }

                  const schedRow = schedRes.data.find(r => r && r.id === 'system_defense_schedules');
                  const parsedSched = schedRow?.isi
                    ? (typeof schedRow.isi === 'string' ? JSON.parse(schedRow.isi) : schedRow.isi)
                    : [];
                  if (Array.isArray(parsedSched)) {
                    setDefenseSchedules(prev => {
                      const merged = mergeRemoteDefenseSchedules(prev, parsedSched).filter(s => {
                        const sId = String(s?.id || '');
                        const sNim = String(s?.mhs_nim || '').trim();
                        return !(sId.startsWith('sch-auto-') && sNim && dismissedAutoScheduleNimsRef.current?.has(sNim));
                      });
                      if (defenseScheduleFingerprint(prev) === defenseScheduleFingerprint(merged)) {
                        return prev;
                      }
                      defenseSchedulesRef.current = merged;
                      try { localStorage.setItem('simta_defense_schedules', JSON.stringify(merged)); } catch { }
                      return merged;
                    });
                  }
                } catch {}
              }
            }
          } catch {
            // Abaikan kegagalan polling sementara
          } finally {
            pollInFlight = false;
          }
        };

        const handlePollingVisibility = () => {
          if (typeof document === 'undefined' || document.visibilityState === 'visible') {
            syncDatasetsViaPolling(true, false);
          }
        };

        const handleServerVersionsUpdated = (event) => {
          const nextVersions = event?.detail;
          if (!nextVersions || typeof nextVersions !== 'object') return;
          if (lastTableVersions === null) {
            lastTableVersions = { ...nextVersions };
            return;
          }
          const secondaryChanged =
            (nextVersions.thesis_titles ?? 0) !== (lastTableVersions.thesis_titles ?? 0) ||
            (nextVersions.student_advisors ?? 0) !== (lastTableVersions.student_advisors ?? 0) ||
            (nextVersions.admin_cms ?? 0) !== (lastTableVersions.admin_cms ?? 0);
          const consChanged =
            (nextVersions.thesis_consultations ?? 0) !== (lastTableVersions.thesis_consultations ?? 0);
          lastTableVersions = { ...nextVersions };
          if (secondaryChanged) {
            syncDatasetsViaPolling(true, true);
          } else if (consChanged) {
            syncDatasetsViaPolling(false, true);
          }
        };

        const datasetPollTimer = setInterval(() => syncDatasetsViaPolling(false, false), 60000);
        if (typeof window !== 'undefined') {
          window.addEventListener('focus', handlePollingVisibility);
          window.addEventListener('simta_table_versions_updated', handleServerVersionsUpdated);
        }
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', handlePollingVisibility);
        }

        cleanupPollingSync = () => {
          clearInterval(datasetPollTimer);
          if (typeof window !== 'undefined') {
            window.removeEventListener('focus', handlePollingVisibility);
            window.removeEventListener('simta_table_versions_updated', handleServerVersionsUpdated);
          }
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', handlePollingVisibility);
          }
        };
      } catch (pollingErr) {
        console.warn('AJAX polling sync error handled safely:', pollingErr);
      }
    }
    if (shouldLoadTable('thesis_titles')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'thesis_titles',
        () => supabase.from('thesis_titles').select('*').order('created_at', { ascending: false })
      )
        .then(async ({ data, error }) => {
          if (error) {
            console.warn('Gagal memuat thesis_titles dari Supabase:', error.message);
            return;
          }
          const rows = (data || []).map(normalizeThesisTitleRecord);
          if (rows.length === 0) {
            // Jika tabel thesis_titles di Supabase dikosongkan (reset), bersihkan juga state & localStorage
            setThesisTitles([]);
            try { localStorage.setItem('simta_thesis_titles', JSON.stringify([])); } catch {}
            setNotifications(currNotifs => {
              const cleaned = currNotifs.filter(n =>
                n.related_type !== 'thesis_title' &&
                n.related_type !== 'thesis_title_revised' &&
                n.related_type !== 'thesis_title_cancelled'
              );
              try { localStorage.setItem('simta_notifications', JSON.stringify(cleaned)); } catch {}
              return cleaned;
            });
            return;
          }

          // Baris lama hanya menyimpan profile_id; pakai ulang hasil fetch mount untuk hindari query ganda.
          const [{ data: profileRows }, { data: advisorRows }] = await Promise.all([
            initialProfilesPromise,
            initialStudentAdvisorsPromise
          ]);

          const enriched = rows.map(row => enrichThesisTitleRecord(row, profileRows || [], advisorRows || []));
          setThesisTitles(enriched);
          try { localStorage.setItem('simta_thesis_titles', JSON.stringify(enriched)); } catch {}
        });
    }
    if (shouldLoadTable('bookings')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'bookings',
        () => supabase.from('bookings').select('*')
      )
        .then(({ data, error }) => {
          if (!error && Array.isArray(data)) {
            setBookings(data);
          }
        });
    }
    if (shouldLoadTable('admin_documents')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'admin_documents',
        () => supabase.from('admin_documents').select('*').order('tanggal_upload', { ascending: false })
      )
        .then(({ data, error }) => {
          if (!error && Array.isArray(data)) {
            setAdminDocuments(data);
            try { localStorage.setItem('simta_admin_documents', JSON.stringify(data)); } catch {}
          }
        });
    }
    if (shouldLoadTable('admin_cms')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'admin_cms',
        () => supabase.from('admin_cms').select('*').order('updated_at', { ascending: false })
      )
        .then(({ data, error }) => {
          if (!error && data && data.length > 0) {
            // Hidrasi status notifikasi yang sudah dibaca khusus pengguna aktif dari Supabase (terisolasi per akun)
            try {
              const activeUser = currentUserRef.current;
              if (activeUser) {
                const targetKey = getUserReadNotifKey(activeUser);
                const myReadRow = data.find(r => r && r.id === targetKey && r.isi);
                if (myReadRow) {
                  const parsed = typeof myReadRow.isi === 'string' ? JSON.parse(myReadRow.isi) : myReadRow.isi;
                  if (Array.isArray(parsed) && parsed.length > 0) {
                    addReadNotificationIds(parsed, activeUser, { syncRemote: false });
                  }
                }
              }
            } catch {}

            // Hidrasi pengaturan sistem: minimum bimbingan
            try {
              const settingRow = data.find(r => r && (r.id === 'settings_min_bimbingan' || r.kategori === 'system_settings_min_bimbingan'));
              if (settingRow?.isi) {
                const parsed = typeof settingRow.isi === 'string' ? JSON.parse(settingRow.isi) : settingRow.isi;
                if (Number(parsed?.minPerAdvisor) > 0) {
                  const perAdv = Number(parsed.minPerAdvisor);
                  const total = Number(parsed.minTotal) > 0 ? Number(parsed.minTotal) : perAdv * 2;
                  setMinSessionsRequirement(perAdv, total);
                  setMinSessionsState({ minPerAdvisor: perAdv, minTotal: total });
                }
              }
            } catch {}

            // Hidrasi metadata profil mahasiswa terverifikasi (no_hp, kelas/angkatan, nama, prodi, avatar_url)
            hydrateStudentProfileMeta(data);

            // Sinkronkan metadata profil mahasiswa (no_hp, avatar_url, kelas/angkatan, nama) ke state & lakukan Auto-Backfill
            try {
              const profileMetaRows = data.filter(r => r && (r.kategori === 'student_profile_meta' || String(r.id || '').startsWith('student-profile-')) && r.isi);
              const metaMap = new Map();
              profileMetaRows.forEach(row => {
                try {
                  const parsed = typeof row.isi === 'string' ? JSON.parse(row.isi) : row.isi;
                  const nim = normalizeNim(parsed?.nim || row.judul || String(row.id || '').replace('student-profile-', ''));
                  if (nim) {
                    metaMap.set(nim, {
                      nama: parsed.nama,
                      no_hp: parsed.noHp || parsed.no_hp,
                      kelas: normalizeStudentAngkatan(parsed.kelas),
                      prodi: parsed.prodi,
                      avatar_url: sanitizeStudentAvatarUrl(parsed.avatar_url !== undefined ? parsed.avatar_url : parsed.avatarUrl),
                      isProfileCompleted: Boolean(parsed.isProfileCompleted),
                      accountStatus: normalizeStudentAccountStatus(parsed.accountStatus ?? parsed.status)
                    });
                  }
                } catch {}
              });

              if (metaMap.size > 0) {
                setStudentAdvisors(prev => {
                  if (!Array.isArray(prev) || prev.length === 0) return prev;
                  let changed = false;
                  const next = prev.map(sa => {
                    const sNim = normalizeNim(sa.student_nim);
                    const meta = metaMap.get(sNim);
                    if (!meta) return sa;
                    const needsPhoneUpdate = Boolean(meta.no_hp && sa.no_hp !== meta.no_hp);
                    const needsStatusUpdate = Boolean(meta.accountStatus && sa.status !== meta.accountStatus);
                    if (needsPhoneUpdate || needsStatusUpdate) {
                      changed = true;
                      return {
                        ...sa,
                        ...(needsPhoneUpdate ? { no_hp: meta.no_hp } : {}),
                        ...(meta.nama ? { student_nama: meta.nama } : {}),
                        ...(meta.kelas ? { kelas: meta.kelas } : {}),
                        ...(needsStatusUpdate ? { status: meta.accountStatus } : {})
                      };
                    }
                    return sa;
                  });
                  if (changed) {
                    if (mhsAccountsCacheRef?.current) {
                      mhsAccountsCacheRef.current = null;
                    }
                    try { localStorage.setItem('simta_student_advisors', JSON.stringify(next)); } catch {}
                    return next;
                  }
                  return prev;
                });
                if (mhsAccountsCacheRef?.current) {
                  mhsAccountsCacheRef.current = null;
                }
                setAccountsVersion(v => v + 1);

                // Sinkronkan juga langsung ke currentUser aktif bila mahasiswa memiliki metadata di admin_cms
                try {
                  const currentMhs = currentUserRef?.current;
                  if (currentMhs && currentMhs.role === 'mahasiswa') {
                    const sNim = normalizeNim(currentMhs.nim || currentMhs.nip);
                    const meta = metaMap.get(sNim);
                    if (meta) {
                      setCurrentUserState(prev => {
                        if (!prev || prev.role !== 'mahasiswa' || normalizeNim(prev.nim || prev.nip) !== sNim) return prev;
                        const hasValidRemotePhone = Boolean(meta.no_hp && isValidNonDummyPhone(meta.no_hp));
                        const nextPhone = hasValidRemotePhone ? meta.no_hp : prev.no_hp;
                        const nextAvatar = (meta.avatar_url !== undefined && meta.avatar_url !== null && meta.avatar_url !== '')
                          ? meta.avatar_url
                          : prev.avatar_url;
                        const nextKelas = (meta.kelas && (!prev.kelas || prev.kelas === 'MI 2024')) ? meta.kelas : prev.kelas;
                        const nextCompleted = Boolean(meta.isProfileCompleted || hasValidRemotePhone || prev.is_profile_completed);

                        if (
                          prev.no_hp === nextPhone &&
                          prev.avatar_url === nextAvatar &&
                          prev.kelas === nextKelas &&
                          prev.is_profile_completed === nextCompleted
                        ) {
                          return prev;
                        }

                        const next = {
                          ...prev,
                          ...(nextPhone ? { no_hp: nextPhone } : {}),
                          ...(nextAvatar ? { avatar_url: nextAvatar } : {}),
                          ...(nextKelas ? { kelas: nextKelas } : {}),
                          is_profile_completed: nextCompleted,
                          ...(meta.nama && (!prev.nama || prev.nama === 'Mahasiswa UNSRI') ? { nama: meta.nama } : {}),
                          ...(meta.prodi ? { prodi: meta.prodi } : {})
                        };
                        try {
                          localStorage.setItem('simta_active_user', JSON.stringify(next));
                          const allReg = getRegisteredUsers();
                          const idx = allReg.findIndex(u => normalizeNim(u.nim || u.nip) === sNim);
                          if (idx !== -1) {
                            allReg[idx] = { ...allReg[idx], ...next };
                            localStorage.setItem('simta_registered_users', JSON.stringify(allReg));
                          }
                        } catch {}
                        return next;
                      });
                    }
                  }
                } catch (syncUserErr) {
                  console.warn('Sync admin_cms to active user warning:', syncUserErr);
                }
              }

              // AUTO-BACKFILL (Local -> Supabase admin_cms):
              // Jika perangkat lokal ini memiliki no_hp atau avatar_url mahasiswa yang sudah diisi sebelumnya
              // tetapi belum ada di admin_cms server, otomatis unggah ke admin_cms agar tersinkron ke perangkat lain!
              try {
                const localCandidates = new Map();
                const collectLocalStudent = (obj) => {
                  if (!obj) return;
                  const sNim = normalizeNim(obj.nim || obj.nip);
                  if (!sNim || !/^[0-9]{10,18}$/.test(sNim)) return;
                  if (obj.role && obj.role !== 'mahasiswa') return;
                  const existing = localCandidates.get(sNim) || { nim: sNim };
                  const rawPhone = obj.noHp || obj.no_hp || '';
                  if (rawPhone && isValidNonDummyPhone(rawPhone) && !existing.no_hp) {
                    existing.no_hp = String(rawPhone).trim();
                  }
                  const rawAvatar = sanitizeStudentAvatarUrl(obj.avatar_url || obj.avatarUrl || '');
                  if (rawAvatar && !existing.avatar_url) {
                    existing.avatar_url = rawAvatar;
                  }
                  const rawKelas = normalizeStudentAngkatan(obj.kelas);
                  if (rawKelas && !existing.kelas) {
                    existing.kelas = rawKelas;
                  }
                  if (obj.nama && obj.nama !== 'Mahasiswa UNSRI' && obj.nama !== 'Pengguna SIMTA' && !existing.nama) {
                    existing.nama = obj.nama;
                  }
                  if (obj.prodi && !existing.prodi) {
                    existing.prodi = obj.prodi;
                  }
                  if (obj.is_profile_completed || obj.isProfileCompleted) {
                    existing.isProfileCompleted = true;
                  }
                  localCandidates.set(sNim, existing);
                };

                const activeBackfillRole = String(currentUserRef?.current?.role || '').toLowerCase();
                if (activeBackfillRole === 'mahasiswa') {
                  collectLocalStudent(currentUserRef.current);
                } else {
                  const localRegUsers = getRegisteredUsers();
                  if (Array.isArray(localRegUsers)) {
                    localRegUsers.forEach(u => {
                      if (u && u.role === 'mahasiswa') collectLocalStudent(u);
                    });
                  }
                  try {
                    const rawCredMap = localStorage.getItem('simta_student_credentials_v1');
                    if (rawCredMap) {
                      const parsedCredMap = JSON.parse(rawCredMap);
                      if (parsedCredMap && typeof parsedCredMap === 'object') {
                        Object.entries(parsedCredMap).forEach(([k, v]) => {
                          if (v && typeof v === 'object') collectLocalStudent({ ...v, nim: k, role: 'mahasiswa' });
                        });
                      }
                    }
                  } catch {}
                  try {
                    const rawAdv = localStorage.getItem('simta_student_advisors');
                    if (rawAdv) {
                      const parsedAdv = JSON.parse(rawAdv);
                      if (Array.isArray(parsedAdv)) {
                        parsedAdv.forEach(a => {
                          if (a && a.student_nim) {
                            collectLocalStudent({
                              nim: a.student_nim,
                              nama: a.student_nama,
                              no_hp: a.no_hp,
                              kelas: a.kelas,
                              role: 'mahasiswa'
                            });
                          }
                        });
                      }
                    }
                  } catch {}
                }

                const rowsToBackfill = [];
                localCandidates.forEach((loc, sNim) => {
                  const hasLocalPhone = Boolean(loc.no_hp && isValidNonDummyPhone(loc.no_hp));
                  const hasLocalAvatar = Boolean(loc.avatar_url);
                  if (!hasLocalPhone && !hasLocalAvatar) return;

                  const remote = metaMap.get(sNim);
                  const missingRemotePhone = hasLocalPhone && (!remote || !remote.no_hp || !isValidNonDummyPhone(remote.no_hp));
                  const missingRemoteAvatar = hasLocalAvatar && (!remote || !remote.avatar_url);

                  if (missingRemotePhone || missingRemoteAvatar) {
                    const mergedPhone = (remote?.no_hp && isValidNonDummyPhone(remote.no_hp)) ? remote.no_hp : (loc.no_hp || '');
                    const mergedAvatar = remote?.avatar_url || loc.avatar_url || '';
                    const mergedNama = remote?.nama || loc.nama || '';
                    const mergedKelas = remote?.kelas || loc.kelas || '2024';
                    const mergedProdi = remote?.prodi || loc.prodi || 'D3 Manajemen Informatika';

                    rowsToBackfill.push({
                      id: `student-profile-${sNim}`,
                      judul: sNim,
                      kategori: 'student_profile_meta',
                      isi: JSON.stringify({
                        nim: sNim,
                        nama: mergedNama,
                        noHp: mergedPhone,
                        no_hp: mergedPhone,
                        kelas: mergedKelas,
                        prodi: mergedProdi,
                        avatar_url: mergedAvatar,
                        avatarUrl: mergedAvatar,
                        isProfileCompleted: true,
                        updated_at: new Date().toISOString()
                      }),
                      status: 'aktif',
                      penulis: 'Student Profile Auto-Backfill',
                      updated_at: new Date().toISOString()
                    });
                  }
                });

                if (rowsToBackfill.length > 0) {
                  supabase.from('admin_cms').upsert(rowsToBackfill, { onConflict: 'id' }).then(({ data: upserted }) => {
                    if (upserted && upserted.length > 0) {
                      hydrateStudentProfileMeta(upserted);
                    }
                  });
                }
              } catch (backfillErr) {
                console.warn('Auto-backfill student profile warning:', backfillErr);
              }

              // Hidrasi & Auto-Backfill metadata profil Dosen / Kaprodi / Admin (avatar_url, no_hp, link_wa_group)
              try {
                const userProfileRows = data.filter(r => r && (r.kategori === 'user_profile_meta' || String(r.id || '').startsWith('user-profile-')) && r.isi);
                const userMetaMap = new Map();
                userProfileRows.forEach(row => {
                  try {
                    const parsed = typeof row.isi === 'string' ? JSON.parse(row.isi) : row.isi;
                    if (row.id) userMetaMap.set(String(row.id), parsed);
                  } catch {}
                });

                const activeUsr = currentUserRef?.current;
                if (activeUsr && activeUsr.role !== 'mahasiswa') {
                  const identKey = String(activeUsr.nip || activeUsr.nim || activeUsr.username || activeUsr.id || '').trim();
                  const rowId = `user-profile-${activeUsr.role}-${identKey}`;
                  const remoteUserMeta = userMetaMap.get(rowId);
                  if (remoteUserMeta) {
                    setCurrentUserState(prev => {
                      if (!prev || prev.role === 'mahasiswa') return prev;
                      const nextAvatar = remoteUserMeta.avatar_url || prev.avatar_url;
                      const nextPhone = remoteUserMeta.no_hp || prev.no_hp;
                      const nextWa = remoteUserMeta.link_wa_group || prev.link_wa_group;
                      if (prev.avatar_url === nextAvatar && prev.no_hp === nextPhone && prev.link_wa_group === nextWa) {
                        return prev;
                      }
                      const next = {
                        ...prev,
                        ...(nextAvatar ? { avatar_url: nextAvatar } : {}),
                        ...(nextPhone ? { no_hp: nextPhone } : {}),
                        ...(nextWa ? { link_wa_group: nextWa } : {})
                      };
                      try { localStorage.setItem('simta_active_user', JSON.stringify(next)); } catch {}
                      return next;
                    });
                  } else if (identKey && (activeUsr.avatar_url || activeUsr.no_hp || activeUsr.link_wa_group)) {
                    supabase.from('admin_cms').upsert([{
                      id: rowId,
                      judul: identKey,
                      kategori: 'user_profile_meta',
                      isi: JSON.stringify({
                        identifier: identKey,
                        role: activeUsr.role,
                        nama: activeUsr.nama || '',
                        no_hp: activeUsr.no_hp || '',
                        link_wa_group: activeUsr.link_wa_group || '',
                        jabatan_fungsional: activeUsr.jabatan_fungsional || '',
                        keilmuan: activeUsr.keilmuan || '',
                        avatar_url: activeUsr.avatar_url || '',
                        updated_at: new Date().toISOString()
                      }),
                      status: 'aktif',
                      penulis: 'User Profile Auto-Backfill',
                      updated_at: new Date().toISOString()
                    }], { onConflict: 'id' }).then(() => {});
                  }
                }
              } catch {}
            } catch (metaErr) {
              console.warn('Gagal sinkronisasi metadata profil mahasiswa ke state:', metaErr);
            }

            // Sinkronkan kredensial akun Dosen / Kaprodi / Admin dari Supabase ke registry lokal
            try {
              const credRows = data.filter(r => r && (r.kategori === 'account_credential' || String(r.id || '').startsWith('auth-cred-')) && r.isi);
              if (credRows.length > 0) {
                const regUsers = getRegisteredUsers();
                let regChanged = false;
                credRows.forEach(row => {
                  try {
                    const parsed = typeof row.isi === 'string' ? JSON.parse(row.isi) : row.isi;
                    const ident = String(parsed?.identifier || row.judul || '').trim();
                    if (ident && (parsed?.password_hash || parsed?.password_plain)) {
                      const matchedIdx = regUsers.findIndex(u =>
                        String(u.nip || u.nim || u.username || u.id || '').trim().toLowerCase() === ident.toLowerCase()
                      );
                      if (matchedIdx >= 0) {
                        if (parsed.password_hash) regUsers[matchedIdx].password_hash = parsed.password_hash;
                        if (parsed.password_plain) regUsers[matchedIdx].password = parsed.password_plain;
                        regChanged = true;
                      } else {
                        regUsers.push({
                          id: `user-${ident}`,
                          nip: ident,
                          nim: ident,
                          role: parsed.role || 'dosen',
                          nama: parsed.nama || 'Dosen SIMTA',
                          password_hash: parsed.password_hash,
                          password: parsed.password_plain || ident
                        });
                        regChanged = true;
                      }
                    }
                  } catch {}
                });
                if (regChanged) {
                  localStorage.setItem('simta_registered_users', JSON.stringify(regUsers));
                }
              }
            } catch {}

            // Segarkan usulan judul TA agar langsung mengikuti angkatan & nama terbaru dari profil mahasiswa
            setThesisTitles(prev => {
              if (!Array.isArray(prev) || prev.length === 0) return prev;
              const updated = prev.map(row => normalizeThesisTitleRecord(row));
              try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch {}
              return updated;
            });
            mhsAccountsCacheRef.current = null;
            setAccountsVersion(v => v + 1);

            // Hidrasi log aktivitas sistem dari Supabase jika tersedia
            try {
              const actRow = data.find(r => r && (r.id === 'system-activity-logs' || r.kategori === 'system_activity_logs') && r.isi);
              if (actRow && actRow.isi) {
                const parsedActs = typeof actRow.isi === 'string' ? JSON.parse(actRow.isi) : actRow.isi;
                if (Array.isArray(parsedActs) && parsedActs.length > 0) {
                  setSystemActivities(prev => {
                    const seenIds = new Set();
                    const combined = [...prev, ...parsedActs].filter(a => {
                      if (!a || !a.id || seenIds.has(a.id)) return false;
                      seenIds.add(a.id);
                      return true;
                    }).sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()).slice(0, 100);
                    try { localStorage.setItem('simta_system_activities', JSON.stringify(combined)); } catch {}
                    return combined;
                  });
                }
              }
            } catch {}

            // Hidrasi jadwal sidang terpusat + daftar auto-jadwal yang dihapus dari Supabase admin_cms
            try {
              const dismissedRow = data.find(r => r && r.id === 'system_dismissed_auto_schedules' && r.isi);
              if (dismissedRow?.isi) {
                const parsedDismissed = typeof dismissedRow.isi === 'string' ? JSON.parse(dismissedRow.isi) : dismissedRow.isi;
                applyRemoteDismissedAutoNims(parsedDismissed);
              } else {
                applyRemoteDismissedAutoNims([]);
              }

              const schedRow = data.find(r => r && (r.id === 'system_defense_schedules' || (r.kategori === 'system_defense_schedules' && r.id !== 'system_dismissed_auto_schedules')) && r.isi);
              const parsedSched = schedRow?.isi
                ? (typeof schedRow.isi === 'string' ? JSON.parse(schedRow.isi) : schedRow.isi)
                : [];
              if (Array.isArray(parsedSched)) {
                setDefenseSchedules(prev => {
                  const merged = mergeRemoteDefenseSchedules(prev, parsedSched).filter(s => {
                    const sId = String(s?.id || '');
                    const sNim = String(s?.mhs_nim || '').trim();
                    return !(sId.startsWith('sch-auto-') && sNim && dismissedAutoScheduleNimsRef.current?.has(sNim));
                  });
                  if (defenseScheduleFingerprint(prev) === defenseScheduleFingerprint(merged)) {
                    return prev;
                  }
                  defenseSchedulesRef.current = merged;
                  try { localStorage.setItem('simta_defense_schedules', JSON.stringify(merged)); } catch {}
                  return merged;
                });
              }
            } catch {}

            // Filter KETAT konten CMS: Pisahkan total metadata internal sistem & autentikasi
            const internalCategories = [
              'student_profile_meta',
              'user_profile_meta',
              'account_credential',
              'notification_read_ids',
              'system_activity_logs',
              'system_activities',
              'system_defense_schedules',
              'system_settings_min_bimbingan'
            ];
            const cmsItems = data.filter(row => {
              if (!row) return false;
              const kat = String(row.kategori || '').toLowerCase();
              const idStr = String(row.id || '').toLowerCase();
              if (internalCategories.includes(kat)) return false;
              if (
                idStr.startsWith('student-profile-') ||
                idStr.startsWith('user-profile-') ||
                idStr.startsWith('auth-cred-') ||
                idStr.startsWith('simta_read_notif_ids_') ||
                idStr.startsWith('notif-read-') ||
                idStr.startsWith('system-activity-') ||
                idStr === 'system_defense_schedules' ||
                idStr === 'settings_min_bimbingan'
              ) {
                return false;
              }
              return true;
            });
            setAdminCmsContents(cmsItems);
          } else if (!error && Array.isArray(data)) {
            setAdminCmsContents([]);
          }
          setAdminCmsHydrated(true);
        })
        .catch(() => {
          setAdminCmsHydrated(true);
        });
    } else {
      setAdminCmsHydrated(true);
    }
    if (shouldLoadTable('admin_templates')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'admin_templates',
        () => supabase.from('admin_templates').select('*').order('updated_at', { ascending: false })
      )
        .then(({ data, error }) => {
          if (!error && Array.isArray(data)) {
            setAdminTemplates(data);
            try { localStorage.setItem('simta_admin_templates', JSON.stringify(data)); } catch {}
          }
        });
    }
    if (shouldLoadTable('thesis_repositories')) {
      resolveMountDataset(
        mountBootstrapPromise,
        'thesis_repositories',
        () => supabase.from('thesis_repositories').select('*')
      )
        .then(({ data, error }) => {
          if (!error && Array.isArray(data)) {
            if (data.length > 0) {
              setThesisArchives(data);
            }
            setThesisRepositories(data);
            try { localStorage.setItem('simta_thesis_repositories', JSON.stringify(data)); } catch {}
          }
        });
    }

    return () => {
      if (typeof cleanupPollingSync === 'function') {
        try { cleanupPollingSync(); } catch { }
      }
    };
  }, [currentUser?.id, currentUser?.role]);

  // Helper terpusat untuk memproses event bimbingan lintas kanal (Bus & BroadcastChannel) tanpa duplikasi alert/toast
  const handleIncomingBimbinganResponded = ({ consultation, notif }) => {
    if (consultation) {
      setConsultations(prev => {
        const updated = prev.map(c => {
          if (String(c.id) === String(consultation.id)) {
            return parseConsultationItem({ ...c, ...consultation });
          }
          return c;
        });
        try { localStorage.setItem('simta_consultations', JSON.stringify(updated)); } catch {}
        return updated;
      });
    }

    if (notif) {
      setNotifications(prev => {
        if (prev.some(n => String(n.id) === String(notif.id) || (notif.consultation_id && String(n.consultation_id) === String(notif.consultation_id) && n.status === notif.status))) {
          return prev;
        }
        const next = [notif, ...prev];
        try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch {}
        return next;
      });

      const current = currentUserRef.current;
      if (current?.role === 'mahasiswa') {
        const matchNim = !notif.recipient_nim || !current.nim || String(notif.recipient_nim).trim() === String(current.nim).trim();
        if (matchNim) {
          const consId = notif.consultation_id || consultation?.id;
          triggerRealtimeAlert({
            id: `alert-${Date.now()}`,
            title: notif.title,
            message: notif.message,
            dosen_nama: notif.dosen_nama || 'Dosen Pembimbing',
            status: notif.status,
            jenis_revisi: notif.jenis_revisi,
            bab_topik: notif.bab_topik || ''
          }, buildBimbinganStatusDedupKey(consId, notif.status, notif.jenis_revisi, consultation?.masukan_dosen));
        }
      }
    }
  };

  const handleIncomingBimbinganSubmitted = ({ consultation, notif }) => {
    if (consultation) {
      setConsultations(prev => {
        if (prev.some(c => String(c.id) === String(consultation.id))) return prev;
        const next = [parseConsultationItem(consultation), ...prev];
        try { localStorage.setItem('simta_consultations', JSON.stringify(next)); } catch {}
        return next;
      });
    }

    if (notif) {
      setNotifications(prev => {
        if (prev.some(n =>
          String(n.id) === String(notif.id) ||
          (notif.consultation_id && String(n.consultation_id) === String(notif.consultation_id) && n.related_type === 'bimbingan_masuk')
        )) {
          return prev;
        }
        const next = [notif, ...prev];
        try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch {}
        return next;
      });

      const current = currentUserRef.current;
      if (current?.role === 'dosen') {
        const cleanNip = String(current.nip || current.nim || '').trim();
        const matchNip = notif.recipient_nip && cleanNip && String(notif.recipient_nip).trim() === cleanNip;
        const matchName = notif.recipient_nama && current.nama && (
          current.nama.toLowerCase().includes(notif.recipient_nama.toLowerCase()) ||
          notif.recipient_nama.toLowerCase().includes(current.nama.toLowerCase())
        );
        if (matchNip || matchName) {
          const mhsNim = notif.mhs_nim || consultation?.mhs_nim || '';
          const consId = notif.consultation_id || consultation?.id || notif.id;
          triggerRealtimeAlert({
            id: `alert-${Date.now()}`,
            title: notif.title,
            message: notif.message,
            mhs_nama: notif.mhs_nama || consultation?.mhs_nama || 'Mahasiswa',
            mhs_nim: mhsNim,
            pembimbing: notif.pembimbing || consultation?.pembimbing || 'Pembimbing',
            bab_topik: notif.bab_topik || consultation?.bab_topik || '',
            isDosenAlert: true,
            action_url: mhsNim ? `/dosen/validasi?nim=${mhsNim}` : '/dosen/monitoring'
          }, `bimbingan-masuk:${consId}`);
        }
      }
    }
  };

  const handleIncomingDefenseScheduleEvent = ({ schedule, deletedId, notifs, eventType }) => {
    const isDelete = eventType === 'DEFENSE_SCHEDULE_DELETED' || Boolean(deletedId && !schedule);
    if (isDelete && deletedId) {
      setDefenseSchedules(prev => {
        const next = prev.filter(s => String(s.id) !== String(deletedId));
        defenseSchedulesRef.current = next;
        try { localStorage.setItem('simta_defense_schedules', JSON.stringify(next)); } catch {}
        return next;
      });
    } else if (schedule) {
      const normalized = normalizeDefenseScheduleRecord(schedule);
      if (normalized) {
        setDefenseSchedules(prev => {
          const cleanNim = String(normalized.mhs_nim || '').trim();
          const idx = prev.findIndex(s =>
            String(s.id) === String(normalized.id) ||
            (cleanNim && String(s.id) === `sch-auto-${cleanNim}` && isAssignedDefenseSchedule(normalized))
          );
          const next = idx >= 0
            ? prev.map((s, i) => (i === idx ? normalized : s))
            : [normalized, ...prev];
          defenseSchedulesRef.current = next;
          try { localStorage.setItem('simta_defense_schedules', JSON.stringify(next)); } catch {}
          return next;
        });
      }
    }

    if (Array.isArray(notifs) && notifs.length > 0) {
      setNotifications(prev => {
        const next = [...prev];
        let changed = false;
        notifs.forEach(n => {
          if (n && !next.some(x => String(x.id) === String(n.id))) {
            next.unshift(n);
            changed = true;
          }
        });
        if (changed) {
          try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch {}
          return next;
        }
        return prev;
      });

      const activeUser = currentUserRef.current;
      if (activeUser?.role === 'mahasiswa') {
        const activeNim = String(activeUser.nim || '').trim();
        const readIds = getReadNotificationIds(activeUser);
        const matched = notifs.find(n =>
          n &&
          (!n.recipient_role || n.recipient_role === 'mahasiswa') &&
          activeNim &&
          String(n.recipient_nim || n.student_nim || '').trim() === activeNim
        );
        if (matched && !readIds.has(String(matched.id)) && !shownDefenseToastIdsRef.current.has(matched.id)) {
          shownDefenseToastIdsRef.current.add(matched.id);
          triggerRealtimeToast(matched, `defense-toast:${matched.id}`);
        }
      } else if (activeUser?.role === 'dosen') {
        const activeNip = String(activeUser.nip || activeUser.nim || '').trim();
        const activeNama = (activeUser.nama || '').toLowerCase().trim();
        const matched = notifs.find(n => {
          if (!n || (n.recipient_role && n.recipient_role !== 'dosen')) return false;
          const notifNip = String(n.recipient_nip || '').trim();
          const notifNama = (n.dosen_nama || '').toLowerCase().trim();
          return (!notifNip && !notifNama) ||
            (activeNip && notifNip && activeNip === notifNip) ||
            (activeNama && notifNama && (notifNama.includes(activeNama) || activeNama.includes(notifNama)));
        });
        if (matched) {
          triggerRealtimeToast(matched, `defense:${schedule?.id || matched.id}:${eventType}`);
        }
      }
    }
  };

  // Multi-transport Real-time Bus Listener (hanya aktif saat sesi pengguna login)
  useEffect(() => {
    if (!isAuthenticated || !currentUser) {
      return undefined;
    }

    const unsubscribe = subscribeToRealtimeNotifications((envelope) => {
      if (envelope.type === 'THESIS_TITLE_SUBMITTED' || envelope.type === 'THESIS_TITLE_REVISED') {
        const { title, notif, kaprodiNotif, dospem1Notif, dospem2Notif } = envelope.payload || {};
        if (title) {
          setThesisTitles(prev => {
            const idx = prev.findIndex(t => String(t.id) === String(title.id) || (t.mhs_nim && title.mhs_nim && String(t.mhs_nim) === String(title.mhs_nim)));
            let updated;
            if (idx >= 0) {
              updated = [...prev];
              updated[idx] = { ...updated[idx], ...title };
            } else {
              updated = [title, ...prev];
            }
            try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch {}
            return updated;
          });
        }

        const incomingNotifs = [kaprodiNotif || notif, dospem1Notif, dospem2Notif].filter(Boolean);
        if (incomingNotifs.length > 0) {
          const activeUser = currentUserRef.current;
          setNotifications(prev => {
            let updated = [...prev];
            let changed = false;

            incomingNotifs.forEach(inNotif => {
              const exists = updated.some(n =>
                n.id === inNotif.id ||
                (String(n.related_id) === String(inNotif.related_id) &&
                 String(n.recipient_role) === String(inNotif.recipient_role) &&
                 String(n.recipient_nip || '') === String(inNotif.recipient_nip || ''))
              );
              if (!exists) {
                updated.unshift(inNotif);
                changed = true;
              }
            });

            if (changed) {
              try { localStorage.setItem('simta_notifications', JSON.stringify(updated)); } catch {}
              return updated;
            }
            return prev;
          });

          // Trigger popup toast dan suara jika tab aktif adalah penerima notifikasi yang relevan (Hanya RealtimeNotificationToast, tanpa memicu RealtimeBimbinganAlert agar tidak bertumpuk)
          if (activeUser) {
            const matchingNotif = incomingNotifs.find(n => isNotificationForUser(n, activeUser));
            if (matchingNotif) {
              triggerRealtimeToast(
                matchingNotif,
                `thesis-title:${matchingNotif.related_id || title?.id || ''}:${envelope.type === 'THESIS_TITLE_SUBMITTED' ? 'insert' : 'update'}:${matchingNotif.recipient_role || ''}:${matchingNotif.recipient_nip || ''}`
              );
            }
          }
        }
      } else if (envelope.type === 'BIMBINGAN_STATUS_RESPONDED') {
        handleIncomingBimbinganResponded(envelope.payload || {});
      } else if (envelope.type === 'BIMBINGAN_ENTRY_SUBMITTED') {
        handleIncomingBimbinganSubmitted(envelope.payload || {});
      } else if (envelope.type === 'DEFENSE_SCHEDULE_CREATED' || envelope.type === 'DEFENSE_SCHEDULE_UPDATED' || envelope.type === 'DEFENSE_SCHEDULE_DELETED') {
        handleIncomingDefenseScheduleEvent({ ...(envelope.payload || {}), eventType: envelope.type });
      } else if (envelope.type === 'BIMBINGAN_ENTRY_UPDATED' || envelope.type === 'CONSULTATION_UPDATED') {
        const { consultation } = envelope.payload || {};
        if (consultation) {
          setConsultations(prev => {
            const updated = prev.map(c => {
              if (String(c.id) === String(consultation.id)) {
                return parseConsultationItem({ ...c, ...consultation });
              }
              return c;
            });
            try { localStorage.setItem('simta_consultations', JSON.stringify(updated)); } catch {}
            return updated;
          });
        }
      }
    });

    return () => unsubscribe();
  }, [isAuthenticated, currentUser?.id]);

  // Cross-tab broadcast channel for instant multi-tab realtime sync
  const bimbinganBroadcastChannelRef = useRef(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.BroadcastChannel) {
      try {
        const channel = new BroadcastChannel('simta_realtime_bimbingan');
        bimbinganBroadcastChannelRef.current = channel;

        channel.onmessage = (event) => {
          if (event.data?.type === 'BIMBINGAN_STATUS_RESPONDED') {
            handleIncomingBimbinganResponded(event.data || {});
          } else if (event.data?.type === 'CONSULTATION_SUBMITTED') {
            const { consultation, notif } = event.data;
            if (consultation) {
              setConsultations(prev => {
                const exists = prev.some(c => String(c.id) === String(consultation.id));
                if (exists) return prev;
                return [parseConsultationItem(consultation), ...prev];
              });
            }
            if (notif) {
              setNotifications(prev => {
                const exists = prev.some(n =>
                  String(n.id) === String(notif.id) ||
                  (notif.consultation_id && String(n.consultation_id) === String(notif.consultation_id) && n.related_type === 'bimbingan_masuk')
                );
                if (exists) return prev;
                return [notif, ...prev];
              });
            }
          } else if (event.data?.type === 'DEFENSE_SCHEDULE_CREATED' || event.data?.type === 'DEFENSE_SCHEDULE_UPDATED' || event.data?.type === 'DEFENSE_SCHEDULE_DELETED') {
            handleIncomingDefenseScheduleEvent({ ...(event.data || {}), eventType: event.data?.type });
          }

          if (event.data?.type === 'BIMBINGAN_ENTRY_SUBMITTED') {
            handleIncomingBimbinganSubmitted(event.data || {});
          }

          if (event.data?.type === 'BIMBINGAN_ENTRY_UPDATED' || event.data?.type === 'CONSULTATION_UPDATED') {
            const { consultation } = event.data;
            if (consultation) {
              setConsultations(prev => {
                const updated = prev.map(c => {
                  if (String(c.id) === String(consultation.id)) {
                    return parseConsultationItem({ ...c, ...consultation });
                  }
                  return c;
                });
                try { localStorage.setItem('simta_consultations', JSON.stringify(updated)); } catch {}
                return updated;
              });
            }
          }
        };

        return () => {
          channel.close();
        };
      } catch (err) {
        console.warn('BroadcastChannel error:', err);
      }
    }
  }, []);

  const broadcastBimbinganResponse = (consultation, notif) => {
    if (bimbinganBroadcastChannelRef.current) {
      try {
        bimbinganBroadcastChannelRef.current.postMessage({
          type: 'BIMBINGAN_STATUS_RESPONDED',
          consultation,
          notif
        });
      } catch { }
    }
  };

  // Cross-tab synchronization for consultations, notifications, and active session isolation
  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e.key === 'simta_active_user') {
        const tabOwner = getTabSessionOwner();
        if (!tabOwner) return;
        try {
          const parsedUser = e.newValue ? JSON.parse(e.newValue) : null;
          const mismatch = detectTabSessionMismatch(tabOwner, parsedUser);
          if (mismatch) {
            reportSessionConflict(mismatch);
          }
        } catch {}
        return;
      }
      if (e.key === 'simta_consultations' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setConsultations(parsed.map(parseConsultationItem));
          }
        } catch { }
      }
      if (e.key === 'simta_notifications' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            const readIds = getReadNotificationIds();
            setNotifications(parsed.filter(n => !n.is_read && !readIds.has(String(n.id))));
          }
        } catch { }
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // Automatic Bimbingan Reminder Dispatcher for Mahasiswa (Min. 2x/Bulan terhitung dari kartu bimbingan terakhir)
  useEffect(() => {
    if (currentUser?.role === 'mahasiswa' && currentUser?.nim) {
      const reminder = calculateBimbinganReminder(consultations, currentUser.nim, 2);
      if (reminder.isReminderActive && (reminder.severity === 'critical' || reminder.severity === 'warning')) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const reminderKey = `reminder_${currentUser.id}_${todayStr}`;
        const readIds = getReadNotificationIds();

        if (readIds.has(reminderKey)) {
          return;
        }

        setNotifications(prev => {
          const alreadyNotified = prev.some(n => n.related_type === 'bimbingan_reminder' && String(n.profile_id) === String(currentUser.id));
          if (alreadyNotified) return prev;

          const notif = {
            id: `notif-reminder-${Date.now()}`,
            profile_id: currentUser.id,
            related_type: 'bimbingan_reminder',
            title: reminder.severity === 'critical'
              ? 'Peringatan Kritis: Bimbingan Terhenti > 1 Bulan'
              : 'Pengingat: Jadwal Bimbingan Rutin (Min. 2x/Bulan)',
            message: `${reminder.message}. ${reminder.subMessage}`,
            is_read: false,
            created_at: new Date().toISOString()
          };
          return [notif, ...prev];
        });
      }
    }
  }, [currentUser, consultations]);

  // Enrich user with latest Supabase data (advisors + profiles) across all roles
  const enrichUserFromSupabase = async (user) => {
    if (!isSupabaseConfigured || !supabase || !user) return user;
    try {
      const enriched = { ...user };
      const userNip = enriched.nip || enriched.nim;

      // 1. Cek tabel advisors jika dosen / kaprodi
      if ((enriched.role === 'dosen' || enriched.role === 'kaprodi') && userNip) {
        const { data: advData } = await supabase
          .from('advisors')
          .select('no_hp, link_wa_group, nama, email, keahlian')
          .eq('nip', userNip)
          .maybeSingle();
        if (advData) {
          if (advData.no_hp) enriched.no_hp = advData.no_hp;
          if (advData.link_wa_group) enriched.link_wa_group = advData.link_wa_group;
          if (advData.keahlian) {
            enriched.keahlian = advData.keahlian;
            enriched.keilmuan = Array.isArray(advData.keahlian)
              ? advData.keahlian.join(', ')
              : advData.keahlian;
          }
        }

        // Cek juga jika kolom jabatan_fungsional ada di advisors
        try {
          const { data: advJf } = await supabase
            .from('advisors')
            .select('jabatan_fungsional')
            .eq('nip', userNip)
            .maybeSingle();
          if (advJf && advJf.jabatan_fungsional && advJf.jabatan_fungsional !== 'Dosen Pembimbing') {
            enriched.jabatan_fungsional = advJf.jabatan_fungsional;
            enriched.kelas = advJf.jabatan_fungsional;
          }
        } catch {}

        // Fallback ke simta_advisors (Data Master Kaprodi) dan MOCK_ADVISORS
        if (!enriched.jabatan_fungsional || enriched.jabatan_fungsional === 'Dosen Pembimbing') {
          try {
            const localAdvs = JSON.parse(localStorage.getItem('simta_advisors') || '[]');
            const matchedAdv = localAdvs.find(a => String(a.nip) === String(userNip));
            if (matchedAdv?.jabatan_fungsional && matchedAdv.jabatan_fungsional !== 'Dosen Pembimbing') {
              enriched.jabatan_fungsional = matchedAdv.jabatan_fungsional;
              enriched.kelas = matchedAdv.jabatan_fungsional;
            }
          } catch {}
        }
        if (!enriched.jabatan_fungsional || enriched.jabatan_fungsional === 'Dosen Pembimbing') {
          const mockAdv = MOCK_ADVISORS.find(m => String(m.nip) === String(userNip));
          if (mockAdv?.jabatan_fungsional) {
            enriched.jabatan_fungsional = mockAdv.jabatan_fungsional;
            enriched.kelas = mockAdv.jabatan_fungsional;
          }
        }
      }

      // 2. Jika mahasiswa: Periksa student_credentials, admin_cms, dan student_advisors
      if (enriched.role === 'mahasiswa' && userNip) {
        const sNim = normalizeNim(userNip);

        // a. Periksa kredensial mahasiswa / metadata dari studentCredentials
        try {
          const cred = await getStudentCredential(sNim, { fresh: true });
          if (cred) {
            if (cred.nama && (!enriched.nama || enriched.nama === 'Mahasiswa UNSRI' || enriched.nama === 'Pengguna SIMTA')) {
              enriched.nama = cred.nama;
            }
            if (cred.email) {
              enriched.email = cred.email;
            }
            if (cred.noHp || cred.no_hp) {
              const p = cred.noHp || cred.no_hp;
              if (isValidNonDummyPhone(p)) {
                enriched.no_hp = p;
                enriched.is_profile_completed = true;
              }
            }
            if (cred.kelas && (!enriched.kelas || enriched.kelas === 'MI 2024')) {
              enriched.kelas = normalizeStudentAngkatan(cred.kelas);
            }
            if (cred.prodi && !enriched.prodi) enriched.prodi = cred.prodi;
            const credAvatar = cred.avatar_url || cred.avatarUrl;
            if (credAvatar && !enriched.avatar_url) enriched.avatar_url = credAvatar;
            if (cred.isProfileCompleted) enriched.is_profile_completed = true;
          }
        } catch {}

        // b. Periksa admin_cms (metadata student-profile-*)
        try {
          const { data: cmsRow } = await supabase
            .from('admin_cms')
            .select('isi')
            .eq('id', `student-profile-${sNim}`)
            .maybeSingle();
          if (cmsRow?.isi) {
            const parsed = typeof cmsRow.isi === 'string' ? JSON.parse(cmsRow.isi) : cmsRow.isi;
            if (parsed?.nama && (!enriched.nama || enriched.nama === 'Mahasiswa UNSRI' || enriched.nama === 'Pengguna SIMTA')) {
              enriched.nama = parsed.nama;
            }
            if (parsed?.email) {
              enriched.email = parsed.email;
            }
            const phone = parsed?.noHp || parsed?.no_hp;
            if (phone && isValidNonDummyPhone(phone)) {
              enriched.no_hp = phone;
              enriched.is_profile_completed = true;
            }
            if (parsed?.kelas && (!enriched.kelas || enriched.kelas === 'MI 2024')) {
              enriched.kelas = normalizeStudentAngkatan(parsed.kelas);
            }
            if (parsed?.prodi && !enriched.prodi) {
              enriched.prodi = parsed.prodi;
            }
            const cmsAvatar = parsed?.avatar_url || parsed?.avatarUrl;
            if (cmsAvatar && !enriched.avatar_url) {
              enriched.avatar_url = cmsAvatar;
            }
            if (parsed?.isProfileCompleted) {
              enriched.is_profile_completed = true;
            }
          }
        } catch {}

        // c. Periksa student_advisors untuk no_hp mahasiswa
        try {
          const { data: saRow } = await supabase
            .from('student_advisors')
            .select('no_hp, student_nama, kelas')
            .eq('student_nim', sNim)
            .maybeSingle();
          if (saRow) {
            if (saRow.no_hp && isValidNonDummyPhone(saRow.no_hp)) {
              enriched.no_hp = saRow.no_hp;
              enriched.is_profile_completed = true;
            }
            if (saRow.student_nama && (!enriched.nama || enriched.nama === 'Mahasiswa UNSRI')) {
              enriched.nama = saRow.student_nama;
            }
            if (saRow.kelas && (!enriched.kelas || enriched.kelas === 'MI 2024')) {
              enriched.kelas = normalizeStudentAngkatan(saRow.kelas);
            }
          }
        } catch {}
      }

      // 3. Cek tabel profiles untuk semua role
      const isUuid = enriched.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(enriched.id);
      let profileQuery = null;
      if (isUuid) {
        profileQuery = supabase.from('profiles').select('no_hp, link_wa_group, nama, email, kelas').eq('id', enriched.id);
      } else if (userNip) {
        profileQuery = supabase.from('profiles').select('no_hp, link_wa_group, nama, email, kelas').or(`nip.eq.${userNip},nim.eq.${userNip}`);
      } else if (enriched.email) {
        profileQuery = supabase.from('profiles').select('no_hp, link_wa_group, nama, email, kelas').eq('email', enriched.email);
      }

      if (profileQuery) {
        const { data: profData } = await profileQuery.maybeSingle();
        if (profData) {
          if (enriched.role === 'mahasiswa') {
            if (!enriched.no_hp && profData.no_hp && isValidNonDummyPhone(profData.no_hp)) {
              enriched.no_hp = profData.no_hp;
              enriched.is_profile_completed = true;
            }
            if (!enriched.kelas && profData.kelas) {
              enriched.kelas = normalizeStudentAngkatan(profData.kelas);
            }
          } else {
            if (profData.no_hp) enriched.no_hp = profData.no_hp;
            if (profData.link_wa_group) enriched.link_wa_group = profData.link_wa_group;
            if (profData.kelas && profData.kelas !== 'Dosen Pembimbing') {
              enriched.kelas = profData.kelas;
              enriched.jabatan_fungsional = profData.kelas;
            }
          }
        }
      }

      // 4. Cek admin_cms (user_profile_meta) untuk role non-mahasiswa (Dosen, Kaprodi, Admin)
      if (enriched.role !== 'mahasiswa') {
        try {
          const identKey = String(enriched.nip || enriched.nim || enriched.username || enriched.id || '').trim();
          if (identKey) {
            const { data: userMetaRow } = await supabase
              .from('admin_cms')
              .select('isi')
              .eq('id', `user-profile-${enriched.role}-${identKey}`)
              .maybeSingle();
            if (userMetaRow?.isi) {
              const parsedMeta = typeof userMetaRow.isi === 'string' ? JSON.parse(userMetaRow.isi) : userMetaRow.isi;
              if (parsedMeta.avatar_url && !enriched.avatar_url) enriched.avatar_url = parsedMeta.avatar_url;
              if (parsedMeta.no_hp && !enriched.no_hp) enriched.no_hp = parsedMeta.no_hp;
              if (parsedMeta.link_wa_group && !enriched.link_wa_group) enriched.link_wa_group = parsedMeta.link_wa_group;
              if (parsedMeta.jabatan_fungsional && (!enriched.jabatan_fungsional || enriched.jabatan_fungsional === 'Dosen Pembimbing')) {
                enriched.jabatan_fungsional = parsedMeta.jabatan_fungsional;
                enriched.kelas = parsedMeta.jabatan_fungsional;
              }
              if (parsedMeta.keilmuan && !enriched.keilmuan) enriched.keilmuan = parsedMeta.keilmuan;
            }
          }
        } catch {}
      }

      if (enriched.role === 'mahasiswa' && enriched.no_hp && isValidNonDummyPhone(enriched.no_hp)) {
        enriched.is_profile_completed = true;
      }

      return enriched;
    } catch (e) {
      console.warn('Failed to enrich user from Supabase:', e);
      return user;
    }
  };

  // Authenticate user strictly:
  // - Kaprodi & Admin: dapat login menggunakan Username (atau NIP/Email)
  // - Dosen & Mahasiswa: wajib menggunakan NIP atau NIM (atau Email)
  // - Pesan kesalahan aman & standar tanpa membocorkan kata sandi / hint
  const login = async (credential = '', password = '') => {
    const term = String(credential).trim();
    const termLower = term.toLowerCase();
    const inputPass = String(password).trim();
    const passLower = inputPass.toLowerCase();

    if (!term) {
      throw new Error('NIM / NIP atau Username wajib diisi.');
    }
    if (!inputPass) {
      throw new Error('Kata sandi wajib diisi.');
    }

    const passHash = await sha256(inputPass);

    const isEmail = term.includes('@');
    const isNumeric = /^[0-9]+$/.test(term);
    const isUsername = !isEmail && !isNumeric;

    // Validasi password terhadap user object.
    // Mendukung:
    // 1. Password hash SHA-256 (protokol reset password & akun terenkripsi)
    // 2. Password plaintext langsung
    // 3. NIM/NIP hanya berlaku sebagai kata sandi DEFAULT selama pengguna belum mengganti kata sandi.
    const isValidPassword = (user) => {
      if (!inputPass) return false;
      const pass = inputPass;
      const passLower = inputPass.toLowerCase();
      const userPass = String(user.password || '').trim();
      const userHash = String(user.password_hash || '').trim().toLowerCase();
      const userNim = String(user.nim || '').trim().toLowerCase();
      const userNip = String(user.nip || '').trim().toLowerCase();

      // Cocokkan hash SHA-256
      if (userHash && passHash.toLowerCase() === userHash) {
        return true;
      }

      // Cocokkan teks biasa
      if (userPass && (pass === userPass || passLower === userPass.toLowerCase())) {
        return true;
      }

      // Kata sandi masih default bila kosong atau masih sama dengan NIM/NIP.
      const passwordStillDefault = (!userPass && !userHash) || userPass.toLowerCase() === userNim || userPass.toLowerCase() === userNip;
      if (passwordStillDefault && ((userNim && passLower === userNim) || (userNip && passLower === userNip))) {
        return true;
      }

      return false;
    };

    /**
     * Verifikasi kata sandi pengguna (Mahasiswa, Dosen, Kaprodi, Admin) terhadap kredensial di Supabase.
     * Sumber kebenaran:
     * - Mahasiswa: tabel `student_credentials` via RPC verify_student_password (bcrypt) & `admin_cms` (auth-cred-*)
     * - Dosen / Kaprodi / Admin: tabel `admin_cms` (kategori: account_credential, id: auth-cred-*)
     * Nilai kembali:
     * - true: kata sandi cocok dengan Supabase
     * - false: akun ditemukan di Supabase tetapi kata sandi salah
     * - null: akun belum pernah membuat kata sandi kustom di Supabase (gunakan verifikasi default/lokal)
     */
    const checkSupabaseCredential = async (user) => {
      if (!user) return null;

      // 1. Cek kredensial tersimpan di Supabase admin_cms (account_credential: auth-cred-*)
      // Ini mencakup perubahan sandi semua role & protokol reset password oleh Admin.
      let adminCmsMatch = null;
      let adminCmsHasRecord = false;
      let adminCmsIsResetTemp = false;

      if (isSupabaseConfigured && supabase) {
        try {
          const keysToCheck = [];
          const uNip = user.nip ? String(user.nip).trim() : '';
          const uNim = user.nim ? String(user.nim).trim() : '';
          const uUsername = user.username ? String(user.username).toLowerCase().trim() : '';
          const uEmail = user.email ? String(user.email).toLowerCase().trim() : '';

          if (uNip) keysToCheck.push(`auth-cred-${uNip}`);
          if (uNim && uNim !== uNip) keysToCheck.push(`auth-cred-${uNim}`);
          if (uUsername) keysToCheck.push(`auth-cred-${uUsername}`);
          if (uEmail) keysToCheck.push(`auth-cred-${uEmail}`);

          if (user.role === 'kaprodi' || uNip === '198410012009121005') {
            keysToCheck.push('auth-cred-koprodi');
            keysToCheck.push('auth-cred-kaprodi');
            keysToCheck.push('auth-cred-198410012009121005');
          }
          if (user.role === 'admin' || user.id === 'user-admin-simta') {
            keysToCheck.push('auth-cred-admin');
          }

          if (keysToCheck.length > 0) {
            const { data: credRows, error: credErr } = await supabase
              .from('admin_cms')
              .select('*')
              .in('id', keysToCheck)
              .order('updated_at', { ascending: false })
              .limit(1);

            if (!credErr && credRows && credRows.length > 0 && credRows[0].isi) {
              const parsed = typeof credRows[0].isi === 'string' ? JSON.parse(credRows[0].isi) : credRows[0].isi;
              if (parsed?.password_hash) {
                adminCmsHasRecord = true;
                adminCmsIsResetTemp = parsed.requires_password_change === true;
                if (adminCmsIsResetTemp) {
                  user.requires_password_change = true;
                } else if (parsed.password_changed === true) {
                  user.requires_password_change = false;
                  user.password_changed = true;
                }
                adminCmsMatch =
                  (passHash.toLowerCase() === String(parsed.password_hash).toLowerCase()) ||
                  (parsed.password_plain && inputPass === parsed.password_plain) ||
                  (parsed.password && inputPass === parsed.password);
              }
            }
          }
        } catch (err) {
          console.warn('Supabase credential check warning:', err);
        }
      }

      // 2. Untuk Mahasiswa: SELALU cek tabel student_credentials (bcrypt RPC di server) sebelum mengizinkan NIM default
      if (user.role === 'mahasiswa') {
        const nim = normalizeNim(user.nim || user.nip);
        if (!nim) return adminCmsHasRecord ? Boolean(adminCmsMatch) : null;

        // Jika Admin baru saja mereset sandi mahasiswa ke sandi sementara di admin_cms, prioritaskan hasil admin_cms
        if (adminCmsHasRecord && adminCmsIsResetTemp) {
          return Boolean(adminCmsMatch);
        }

        // Cek status kredensial bcrypt di server
        const serverStatus = await getStudentCredential(nim, { fresh: true });
        if (serverStatus && serverStatus.hasPassword === true) {
          // Mahasiswa SUDAH pernah ganti kata sandi -> WAJIB cocok dengan sandi baru (NIM default PASTI DITOLAK)
          const rpcRes = await verifyStudentPassword(nim, inputPass);
          if (rpcRes === true) return true;
          if (adminCmsHasRecord && adminCmsMatch === true) return true;
          if (rpcRes === false) return false;
          return adminCmsHasRecord ? Boolean(adminCmsMatch) : false;
        }

        // Jika tidak ada di student_credentials (atau belum hasPassword), cek apakah ada sandi kustom di admin_cms
        if (adminCmsHasRecord) {
          return Boolean(adminCmsMatch);
        }

        // Jika benar-benar akun baru yang belum pernah ganti sandi di student_credentials maupun admin_cms:
        const res = await verifyStudentPassword(nim, inputPass);
        if (res === true || res === false) return res;
        return null;
      }

      // 3. Untuk Dosen / Kaprodi / Admin: gunakan hasil admin_cms jika ditemukan
      if (adminCmsHasRecord) {
        return Boolean(adminCmsMatch);
      }

      return null;
    };

    const finalizeAuthenticatedLogin = async (resolvedUserObj, rawIdentifier, rawPassword, redirectPath) => {
      let serverUser = null;
      try {
        serverUser = await syncServerSimtaSession(rawIdentifier, rawPassword);
      } catch (syncErr) {
        console.warn('Server session sync error:', syncErr);
      }
      const canonicalRole = normalizeUserRole(serverUser?.role) || normalizeUserRole(resolvedUserObj?.role);
      const mergedUser = serverUser
        ? {
            ...resolvedUserObj,
            ...serverUser,
            role: canonicalRole,
          }
        : {
            ...resolvedUserObj,
            role: canonicalRole,
          };
      setTabSessionOwner(mergedUser);
      clearSessionConflict();
      setCurrentUser(mergedUser);
      return redirectPath;
    };

    // 1. Akun Kaprodi (dapat login dengan username "koprodi" / "kaprodi" atau NIP/Email)
    if (termLower === 'koprodi' || termLower === 'kaprodi') {
      const kaprodiUser = {
        id: 'user-kaprodi-abdiansah',
        username: 'Koprodi',
        nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
        nip: '198410012009121005',
        nim: '198410012009121005',
        email: 'koprodi@unsri.ac.id',
        role: 'kaprodi',
        kelas: 'Dosen / Kaprodi',
        prodi: 'D3 Manajemen Informatika'
      };

      const supabaseCredential = await checkSupabaseCredential(kaprodiUser);
      if (supabaseCredential === false) {
        throw new Error('Kata sandi salah.');
      }

      if (supabaseCredential !== true) {
        const regUsers = getRegisteredUsers();
        const regKaprodi = regUsers.find(u => u.role === 'kaprodi' || String(u.username).toLowerCase() === 'koprodi');
        const customPass = regKaprodi?.password;
        const customHash = regKaprodi?.password_hash;
        if (customHash && passHash.toLowerCase() === customHash.toLowerCase()) {
          // Valid custom hash
        } else if (customPass && inputPass === customPass) {
          // Valid custom pass
        } else if (inputPass === 'Koprodi123' || inputPass === '198410012009121005') {
          // Valid default pass
        } else {
          throw new Error('Kata sandi salah.');
        }
      }

      return await finalizeAuthenticatedLogin(kaprodiUser, term, inputPass, '/kaprodi/dashboard');
    }

    // 2. Akun Admin Utama SIMONITA / SIMTA
    const registeredUsersList = getRegisteredUsers();
    const adminAcc = registeredUsersList.find(u => u.role === 'admin') || {
      id: 'user-admin-simta',
      username: 'admin',
      nama: 'Rina Agustina, S.Kom. (Admin SIMTA)',
      nip: '198503152010122001',
      nim: '198503152010122001',
      email: 'admin.simta@unsri.ac.id',
      role: 'admin',
      kelas: 'Admin SIMTA'
    };
    const adminNipVal = String(adminAcc.nip || '198503152010122001').trim();
    const adminNimVal = String(adminAcc.nim || '198503152010122001').trim();
    const adminEmailVal = String(adminAcc.email || 'admin.simta@unsri.ac.id').toLowerCase().trim();

    if (
      termLower === 'admin' ||
      termLower === 'admin-simta' ||
      termLower === 'admin_simta' ||
      termLower === 'adminsimta' ||
      term === adminNipVal ||
      term === adminNimVal ||
      term === '198503152010122001' ||
      termLower === adminEmailVal ||
      termLower === 'admin.simta@unsri.ac.id' ||
      termLower === 'admin@unsri.ac.id'
    ) {
      const expectedAdminHash = '1db6767d23d6b98f776a481ae61eb37947016a72bb258c9d779ddd1bc3001973'; // SHA-256 for SIMN!Manage_2026#

      let isPasswordValid = false;

      // 1. Kredensial Master Default SIMONITA: SIMN!Manage_2026# (atau SHA-256 hash-nya) SELALU valid
      if (inputPass === 'SIMN!Manage_2026#' || passHash === expectedAdminHash) {
        isPasswordValid = true;
      }

      // 2. Cek kredensial sinkronisasi Supabase admin_cms (auth-cred-admin) jika pernah diubah di cloud
      if (!isPasswordValid) {
        try {
          const supabaseCredential = await checkSupabaseCredential({ ...adminAcc, role: 'admin' });
          if (supabaseCredential === true) {
            isPasswordValid = true;
          }
        } catch {}
      }

      // 3. Cek kata sandi kustom lokal admin jika diubah via profil web
      if (!isPasswordValid && adminAcc.password) {
        if (
          inputPass === adminAcc.password ||
          (Boolean(adminAcc.password_hash) && passHash === adminAcc.password_hash)
        ) {
          isPasswordValid = true;
        }
      }

      if (!isPasswordValid) {
        throw new Error('Kata sandi yang Anda masukkan salah. Silakan periksa kembali kata sandi Anda.');
      }

      const isMasterPass = (inputPass === 'SIMN!Manage_2026#' || passHash === expectedAdminHash);
      const activeAdminUser = {
        ...adminAcc,
        role: 'admin',
        username: 'admin',
        password_hash: isMasterPass ? expectedAdminHash : (adminAcc.password_hash || expectedAdminHash),
        password: isMasterPass ? 'SIMN!Manage_2026#' : (adminAcc.password || 'SIMN!Manage_2026#')
      };
      return await finalizeAuthenticatedLogin(activeAdminUser, term, inputPass, '/admin-simta/dashboard');
    }

    // 3. ATURAN USERNAME: Username HANYA berlaku untuk akun Kaprodi dan Admin.
    // Dosen dan Mahasiswa WAJIB menggunakan NIP atau NIM (atau Email).
    if (isUsername) {
      const registered = getRegisteredUsers();
      const customAdmin = registered.find(u =>
        (u.role === 'admin' || u.role === 'kaprodi') &&
        u.username && String(u.username).toLowerCase() === termLower
      );

      if (customAdmin) {
        if (!isValidPassword(customAdmin)) {
          throw new Error('Kata sandi salah.');
        }
        const enrichedAdmin = await enrichUserFromSupabase(customAdmin);
        const targetRedirect = enrichedAdmin.role === 'kaprodi' ? '/kaprodi/dashboard' : '/admin-simta/dashboard';
        return await finalizeAuthenticatedLogin(enrichedAdmin, term, inputPass, targetRedirect);
      }

      // Jika bukan akun Kaprodi/Admin atau username salah
      throw new Error('Username salah.');
    }

    // 5. Akun Dosen Dr. Abdiansah (login via NIP atau Email)
    if (term === '198410012009121005' || termLower === 'abdiansah@unsri.ac.id') {
      let savedWa = 'https://chat.whatsapp.com/E8JElpcoGjPOAwz4cRg6nl';
      let savedPhone = '0895-3787-34847';

      try {
        const advs = JSON.parse(localStorage.getItem('simta_advisors') || '[]');
        const matchedAdv = advs.find(a => String(a.nip) === '198410012009121005');
        if (matchedAdv?.link_wa_group) savedWa = matchedAdv.link_wa_group;
        if (matchedAdv?.no_hp) savedPhone = matchedAdv.no_hp;
      } catch {}

      try {
        const regUsers = JSON.parse(localStorage.getItem('simta_registered_users') || '[]');
        const regFound = regUsers.find(u => u.nip === '198410012009121005' || u.nim === '198410012009121005');
        if (regFound?.no_hp) savedPhone = regFound.no_hp;
        if (regFound?.link_wa_group) savedWa = regFound.link_wa_group;
      } catch {}

      let dosenUser = {
        id: 'user-dosen-abdiansah',
        nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
        nip: '198410012009121005',
        nim: '198410012009121005',
        email: 'abdiansah@unsri.ac.id',
        role: 'dosen',
        kelas: 'Lektor Kepala',
        jabatan_fungsional: 'Lektor Kepala',
        prodi: 'D3 Manajemen Informatika',
        no_hp: savedPhone,
        link_wa_group: savedWa
      };

      const supabaseCredential = await checkSupabaseCredential(dosenUser);
      if (supabaseCredential === false) {
        throw new Error('Kata sandi salah.');
      }

      if (supabaseCredential !== true) {
        const regUsers = getRegisteredUsers();
        const regDosen = regUsers.find(u => u.nip === '198410012009121005');
        const customPass = regDosen?.password;
        const customHash = regDosen?.password_hash;
        if (customHash && passHash.toLowerCase() === customHash.toLowerCase()) {
          // Valid
        } else if (customPass && inputPass === customPass) {
          // Valid
        } else if (inputPass === '198410012009121005' || inputPass === 'Koprodi123') {
          // Valid default
        } else {
          throw new Error('Kata sandi salah.');
        }
      }

      dosenUser = await enrichUserFromSupabase(dosenUser);
      return await finalizeAuthenticatedLogin(dosenUser, term, inputPass, '/dosen/dashboard');
    }

    // 6. Check local registered users list by NIM, NIP, or Email
    const registered = getRegisteredUsers();
    const localFound = registered.find(u =>
      (u.nim && u.nim.toLowerCase() === termLower) ||
      (u.nip && u.nip.toLowerCase() === termLower) ||
      (u.email && u.email.toLowerCase() === termLower)
    );

    if (localFound) {
      const supabaseCredential = await checkSupabaseCredential(localFound);
      if (supabaseCredential === false) {
        throw new Error('Kata sandi salah.');
      }

      // Validasi kata sandi
      if (supabaseCredential !== true && !isValidPassword(localFound)) {
        throw new Error('Kata sandi salah.');
      }

      // Validasi status akun (Ketentuan #2):
      // Akun yang berstatus nonaktif KARENA BELUM AKTIVASI AWAL diizinkan login dengan password default (NIM/NIP)
      // dan langsung diarahkan ke halaman profil untuk ganti kata sandi.
      // Akun yang dinonaktifkan / disuspend oleh Admin atau berstatus cuti/ditangguhkan tidak diizinkan login.
      const isPendingActivation = (!localFound.password_changed && !localFound.is_activated) ||
        (!localFound.password && !localFound.password_hash) ||
        (localFound.password === localFound.nim || localFound.password === localFound.nip);

      if (localFound.status === 'cuti' || localFound.status === 'ditangguhkan') {
        throw new Error('Akun Anda saat ini berstatus cuti atau ditangguhkan. Silakan hubungi Administrator SIMTA FASILKOM.');
      }
      if (localFound.status === 'nonaktif' && !isPendingActivation) {
        throw new Error('Akun Anda saat ini berstatus nonaktif. Silakan hubungi Administrator SIMTA FASILKOM.');
      }

      if (supabaseCredential === true) {
        try {
          const allReg = getRegisteredUsers();
          const target = allReg.find(u => normalizeNim(u.nim || u.nip) === normalizeNim(localFound.nim || localFound.nip));
          if (target) {
            target.password = inputPass;
            localStorage.setItem('simta_registered_users', JSON.stringify(allReg));
          }
        } catch {}
      }

      // Status verifikasi awal berasal dari Supabase; objek dari localStorage/mock
      // sering tidak membawanya, sehingga tanpa merge ini AppLayout akan memantulkan
      // mahasiswa ke halaman verifikasi berulang kali.
      const localCredential = localFound.role === 'mahasiswa'
        ? await getStudentCredential(normalizeNim(localFound.nim || localFound.nip), { fresh: true })
        : null;
      const localPhone = (localCredential?.noHp && isValidNonDummyPhone(localCredential.noHp)) ? localCredential.noHp : ((localCredential?.no_hp && isValidNonDummyPhone(localCredential.no_hp)) ? localCredential.no_hp : (localFound?.no_hp && isValidNonDummyPhone(localFound.no_hp) ? localFound.no_hp : ''));
      const localAvatar = localCredential?.avatar_url || localCredential?.avatarUrl || localFound?.avatar_url || '';
      let resolvedLocal = localCredential
        ? {
            ...localFound,
            password: inputPass,
            is_profile_completed: localCredential.isProfileCompleted === true,
            ...(localCredential.nama ? { nama: localCredential.nama } : {}),
            ...(localCredential.email ? { email: localCredential.email } : {}),
            ...(localPhone ? { no_hp: localPhone } : {}),
            ...(localAvatar ? { avatar_url: localAvatar } : {}),
            ...(localCredential.kelas ? { kelas: localCredential.kelas } : {}),
            ...(localCredential.prodi ? { prodi: localCredential.prodi } : {})
          }
        : { ...localFound, password: inputPass };

      // Ambil data terbaru dari Supabase (no_hp, link_wa_group, kelas/jabatan_fungsional, keahlian)
      resolvedLocal = await enrichUserFromSupabase(resolvedLocal);

      if (resolvedLocal.no_hp && isValidNonDummyPhone(resolvedLocal.no_hp)) {
        resolvedLocal.is_profile_completed = true;
      }

      if (resolvedLocal.role === 'mahasiswa' && ((resolvedLocal.no_hp && isValidNonDummyPhone(resolvedLocal.no_hp)) || resolvedLocal.avatar_url)) {
        saveStudentCredential({
          nim: normalizeNim(resolvedLocal.nim || resolvedLocal.nip),
          nama: resolvedLocal.nama,
          noHp: resolvedLocal.no_hp,
          kelas: resolvedLocal.kelas,
          prodi: resolvedLocal.prodi,
          avatar_url: resolvedLocal.avatar_url,
          isProfileCompleted: Boolean(resolvedLocal.is_profile_completed),
        }).catch(() => {});
      }

      let localRedirect = '/dashboard';
      if (resolvedLocal.role === 'kaprodi') localRedirect = '/kaprodi/dashboard';
      else if (resolvedLocal.role === 'admin' || resolvedLocal.role === 'admin_sarana') localRedirect = '/admin-simta/dashboard';
      else if (resolvedLocal.role === 'dosen') {
        const needsPasswordChange = resolvedLocal.requires_password_change === true;
        localRedirect = needsPasswordChange ? '/profile?first_login=true&change_password_required=true' : '/dosen/dashboard';
      } else if (resolvedLocal.role === 'mahasiswa') {
        const profileDone = (resolvedLocal.is_profile_completed === true ||
          (localCredential !== null && localCredential.isProfileCompleted === true) ||
          Boolean(resolvedLocal.no_hp && isValidNonDummyPhone(resolvedLocal.no_hp))) &&
          !resolvedLocal.requires_password_change;
        localRedirect = !profileDone ? '/profile?first_login=true' : '/dashboard';
      }
      return await finalizeAuthenticatedLogin(resolvedLocal, term, inputPass, localRedirect);
    }


    // 7. Autentikasi melalui dataset SIMONITA (dbProfiles, student_credentials, advisors, admin_cms & mock fallback)

    // 8. Fallback to Mock Dataset Matching strictly by NIM / NIP / Email (No username/role bypass!)
    let foundUser = MOCK_USERS.find(u =>
      (u.nim && u.nim.toLowerCase() === termLower) ||
      (u.nip && u.nip.toLowerCase() === termLower) ||
      (u.email && u.email.toLowerCase() === termLower)
    );

    // If not found in MOCK_USERS, check dbProfiles for synced accounts
    if (!foundUser && Array.isArray(dbProfiles) && dbProfiles.length > 0) {
      const profMatch = dbProfiles.find(p =>
        (p.nim && String(p.nim).toLowerCase() === termLower) ||
        (p.nip && String(p.nip).toLowerCase() === termLower) ||
        (p.email && String(p.email).toLowerCase() === termLower)
      );
      if (profMatch) {
        const cleanId = profMatch.nim || profMatch.nip;
        foundUser = {
          ...profMatch,
          id: profMatch.id || `user-mhs-${cleanId}`,
          nim: cleanId,
          password: profMatch.password || cleanId,
          role: profMatch.role || 'mahasiswa',
          prodi: profMatch.prodi || 'D3 Manajemen Informatika',
          kelas: profMatch.kelas || 'MI 2024'
        };
      }
    }

    // If not found in MOCK_USERS, check advisors master list for dynamically added Dosen
    if (!foundUser) {
      const advMatch = advisors.find(a =>
        (a.nip && String(a.nip).toLowerCase() === termLower) ||
        (a.email && String(a.email).toLowerCase() === termLower)
      );
      if (advMatch) {
        foundUser = {
          id: `user-dosen-${advMatch.nip}`,
          nim: advMatch.nip,
          nip: advMatch.nip,
          nama: advMatch.nama,
          email: advMatch.email,
          password: advMatch.nip,
          role: 'dosen',
          prodi: advMatch.prodi || 'D3 Manajemen Informatika',
          kelas: advMatch.jabatan_fungsional || 'Asisten Ahli',
          jabatan_fungsional: advMatch.jabatan_fungsional || 'Asisten Ahli',
          keilmuan: Array.isArray(advMatch.keahlian) ? advMatch.keahlian.join(', ') : (advMatch.keahlian || ''),
          keahlian: advMatch.keahlian,
          no_hp: advMatch.no_hp || '',
          link_wa_group: advMatch.link_wa_group || ''
        };
      }
    }

    if (foundUser) {
      const supabaseCredential = await checkSupabaseCredential(foundUser);
      if (supabaseCredential === false) {
        throw new Error('Kata sandi salah.');
      }

      if (supabaseCredential !== true && !isValidPassword(foundUser)) {
        throw new Error('Kata sandi salah.');
      }

      // Validasi status akun (Ketentuan #2)
      const isPendingActivation = (!foundUser.password_changed && !foundUser.is_activated) ||
        (!foundUser.password && !foundUser.password_hash) ||
        (foundUser.password === foundUser.nim || foundUser.password === foundUser.nip);

      if (foundUser.status === 'cuti' || foundUser.status === 'ditangguhkan') {
        throw new Error('Akun Anda saat ini berstatus cuti atau ditangguhkan. Silakan hubungi Administrator SIMTA FASILKOM.');
      }
      if (foundUser.status === 'nonaktif' && !isPendingActivation) {
        throw new Error('Akun Anda saat ini berstatus nonaktif. Silakan hubungi Administrator SIMTA FASILKOM.');
      }

      if (supabaseCredential === true) {
        try {
          const allReg = getRegisteredUsers();
          const target = allReg.find(u => normalizeNim(u.nim || u.nip) === normalizeNim(foundUser.nim || foundUser.nip));
          if (target) {
            target.password = inputPass;
            localStorage.setItem('simta_registered_users', JSON.stringify(allReg));
          }
        } catch {}
      }

      // Samakan dengan jalur registry: status verifikasi dan profil diambil dari Supabase
      // agar mahasiswa yang sudah menyelesaikan verifikasi di perangkat/browser lain
      // tidak dipantulkan kembali ke halaman first_login.
      const foundCredential = foundUser.role === 'mahasiswa'
        ? await getStudentCredential(normalizeNim(foundUser.nim || foundUser.nip), { fresh: true })
        : null;
      const foundPhone = (foundCredential?.noHp && isValidNonDummyPhone(foundCredential.noHp)) ? foundCredential.noHp : ((foundCredential?.no_hp && isValidNonDummyPhone(foundCredential.no_hp)) ? foundCredential.no_hp : (foundUser?.no_hp && isValidNonDummyPhone(foundUser.no_hp) ? foundUser.no_hp : ''));
      const foundAvatar = foundCredential?.avatar_url || foundCredential?.avatarUrl || foundUser?.avatar_url || '';
      const resolvedUser = foundCredential
        ? {
            ...foundUser,
            password: inputPass,
            is_profile_completed: foundCredential.isProfileCompleted === true,
            ...(foundCredential.nama ? { nama: foundCredential.nama } : {}),
            ...(foundCredential.email ? { email: foundCredential.email } : {}),
            ...(foundPhone ? { no_hp: foundPhone } : {}),
            ...(foundAvatar ? { avatar_url: foundAvatar } : {}),
            ...(foundCredential.kelas ? { kelas: foundCredential.kelas } : {}),
            ...(foundCredential.prodi ? { prodi: foundCredential.prodi } : {})
          }
        : { ...foundUser, password: inputPass };

      const finalResolved = await enrichUserFromSupabase(resolvedUser);
      if (finalResolved.no_hp && isValidNonDummyPhone(finalResolved.no_hp)) {
        finalResolved.is_profile_completed = true;
      }
      if (finalResolved.role === 'mahasiswa' && ((finalResolved.no_hp && isValidNonDummyPhone(finalResolved.no_hp)) || finalResolved.avatar_url)) {
        saveStudentCredential({
          nim: normalizeNim(finalResolved.nim || finalResolved.nip),
          nama: finalResolved.nama,
          noHp: finalResolved.no_hp,
          kelas: finalResolved.kelas,
          prodi: finalResolved.prodi,
          avatar_url: finalResolved.avatar_url,
          isProfileCompleted: Boolean(finalResolved.is_profile_completed),
        }).catch(() => {});
      }
      let resolvedRedirect = '/dashboard';
      if (finalResolved.role === 'kaprodi') resolvedRedirect = '/kaprodi/dashboard';
      else if (finalResolved.role === 'admin' || finalResolved.role === 'admin_sarana') resolvedRedirect = '/admin-simta/dashboard';
      else if (finalResolved.role === 'dosen') {
        const needsPasswordChange = finalResolved.requires_password_change === true;
        resolvedRedirect = needsPasswordChange ? '/profile?first_login=true&change_password_required=true' : '/dosen/dashboard';
      } else if (finalResolved.role === 'mahasiswa') {
        const profileDone = (finalResolved.is_profile_completed === true ||
          (foundCredential !== null && foundCredential.isProfileCompleted === true) ||
          Boolean(finalResolved.no_hp && isValidNonDummyPhone(finalResolved.no_hp))) &&
          !finalResolved.requires_password_change;
        resolvedRedirect = !profileDone ? '/profile?first_login=true' : '/dashboard';
      }
      return await finalizeAuthenticatedLogin(finalResolved, term, inputPass, resolvedRedirect);
    }

    // 9. If no match found in registered users, Supabase, or mock users
    if (isEmail) {
      throw new Error('Email tidak terdaftar.');
    }
    throw new Error('NIM / NIP tidak terdaftar.');
  };

  // Register new account (Mahasiswa / Kaprodi)
  const registerStudent = async ({ nama, nim, email, noHp, prodi, kelas, password, role = 'mahasiswa' }) => {
    const cleanEmail = email.toLowerCase().trim();
    if (role === 'mahasiswa' && !cleanEmail.endsWith('@student.unsri.ac.id')) {
      return { success: false, message: 'Email mahasiswa harus menggunakan domain resmi UNSRI (@student.unsri.ac.id).' };
    }
    if (role === 'kaprodi' && !cleanEmail.endsWith('@unsri.ac.id')) {
      return { success: false, message: 'Email Kaprodi harus menggunakan domain resmi UNSRI (@unsri.ac.id).' };
    }

    const redirectPath = role === 'kaprodi' ? '/kaprodi/dashboard' : '/dashboard';

    const newStudentUser = {
      id: `user-${role}-${Date.now()}`,
      nim: nim,
      nip: nim,
      nama: nama,
      email: cleanEmail,
      no_hp: noHp,
      prodi: prodi || 'D3 Manajemen Informatika',
      kelas: kelas || (role === 'kaprodi' ? 'Dosen / Kaprodi' : 'MI 5A'),
      role: role
    };

    saveRegisteredUser(newStudentUser);

    // Sinkronisasi profil mahasiswa baru ke admin_cms dan student_advisors
    if (isSupabaseConfigured && supabase && role === 'mahasiswa' && nim) {
      try {
        const cleanNim = normalizeNim(nim);
        supabase.from('admin_cms').upsert([{
          id: `student-profile-${cleanNim}`,
          judul: cleanNim,
          kategori: 'student_profile_meta',
          isi: JSON.stringify({
            nim: cleanNim,
            nama: nama || '',
            noHp: noHp || '',
            no_hp: noHp || '',
            kelas: kelas || '',
            prodi: prodi || 'D3 Manajemen Informatika',
            isProfileCompleted: true,
            updated_at: new Date().toISOString()
          }),
          status: 'aktif',
          penulis: 'Student Registration Sync',
          updated_at: new Date().toISOString()
        }], { onConflict: 'id' }).then(() => {});

        if (noHp) {
          supabase.from('student_advisors').update({
            no_hp: noHp,
            student_nama: nama || undefined,
            kelas: kelas || undefined
          }).eq('student_nim', cleanNim).then(() => {});
        }

        if (password) {
          saveStudentCredential({
            nim: cleanNim,
            password: password,
            isProfileCompleted: true,
            nama: nama,
            noHp: noHp,
            kelas: kelas,
            prodi: prodi
          }).catch(() => {});
        }
      } catch (regSyncErr) {
        console.warn('Gagal sinkronisasi registrasi mahasiswa ke Supabase:', regSyncErr);
      }
    }

    // Simpan profil pengguna baru langsung ke tabel profiles di backend Laravel MySQL
    if (isSupabaseConfigured && supabase) {
      try {
        const { error: profileError } = await supabase.from('profiles').upsert(newStudentUser, { onConflict: 'id' });
        if (profileError) {
          console.warn('Profile upsert warning:', profileError.message);
        }
      } catch (err) {
        console.warn('Gagal menyimpan profil ke backend:', err);
      }
    }

    if (password) {
      try {
        await syncServerSimtaSession(nim, password);
      } catch {}
    }

    MOCK_USERS.unshift(newStudentUser);
    setTabSessionOwner(newStudentUser);
    clearSessionConflict();
    setCurrentUser(newStudentUser);

    return { success: true, redirectPath };
  };

  const logout = async () => {
    try {
      if (typeof window !== 'undefined' && window.axios) {
        await window.axios.post('/simta-session/logout');
      }
    } catch {}
    resetCredentialCache();
    clearTabSessionOwner();
    clearSessionConflict();
    localStorage.removeItem('simta_active_user');
    currentUserRef.current = null;
    setCurrentUserState(null);
    setIsAuthenticated(false);
  };

  // Add new Title Submission (Mahasiswa proposes title + dospem 1 & 2)
  const addThesisTitle = async (newTitleData) => {
    const studentNim = String(currentUser?.nim || newTitleData.mhs_nim || '').trim();

    // Jika mahasiswa sudah pernah mengajukan usulan judul sebelumnya, alihkan ke updateThesisSubmission
    // agar data tidak terduplikasi dan notifikasi tidak menumpuk di Koprodi dan Dospem
    const existing = thesisTitles.find(t => 
      (studentNim && String(t.mhs_nim || '').trim() === studentNim) ||
      (currentUser?.id && String(t.profile_id) === String(currentUser.id))
    );
    if (existing) {
      return await updateThesisSubmission({
        titleId: existing.id,
        ...newTitleData
      });
    }

    const newId = generateRowId();
    const assigned = (typeof getStudentAdvisors === 'function' && studentNim) ? getStudentAdvisors(studentNim) : null;

    let d1Nip = newTitleData.pembimbing_1_nip || '';
    let d2Nip = newTitleData.pembimbing_2_nip || '';
    if (!d1Nip && assigned?.dospem1?.nip) d1Nip = assigned.dospem1.nip;
    if (!d2Nip && assigned?.dospem2?.nip) d2Nip = assigned.dospem2.nip;

    const d1Obj = advisors.find(a => a.nip === d1Nip) || assigned?.dospem1;
    const d2Obj = advisors.find(a => a.nip === d2Nip) || assigned?.dospem2;

    const d1Nama = newTitleData.pembimbing_1_nama || d1Obj?.nama || newTitleData.pembimbing_1 || (assigned?.dospem1?.nama || '');
    const d2Nama = newTitleData.pembimbing_2_nama || d2Obj?.nama || newTitleData.pembimbing_2 || (assigned?.dospem2?.nama || '');

    const initialRevisionLog = {
      id: `rev-${Date.now()}-init`,
      tanggal: new Date().toISOString(),
      tipe: 'pengajuan_awal',
      judul: newTitleData.judul,
      skor_similarity: newTitleData.skor_kemiripan_terakhir || 0,
      catatan: 'Pengajuan usulan judul tugas akhir. Otomatis masuk ke tahap peninjauan rapat Prodi.',
      oleh: currentUser?.nama || 'Mahasiswa'
    };

    const cred = studentNim ? getCachedStudentCredential(studentNim) : null;
    const resolvedAngkatan = normalizeStudentAngkatan(cred?.kelas || currentUser?.kelas || newTitleData.mhs_kelas || '');

    const createdTitle = {
      ...newTitleData,
      id: newId,
      profile_id: currentUser?.id || 'user-mhs-aulia',
      mhs_nama: cred?.nama || currentUser?.nama || 'Aulia Azzahra',
      mhs_nim: studentNim || currentUser?.nim || '09010182428002',
      mhs_kelas: resolvedAngkatan,
      angkatan: resolvedAngkatan,
      pembimbing_1_nip: d1Nip,
      pembimbing_1_nama: d1Nama,
      pembimbing_2_nip: d2Nip,
      pembimbing_2_nama: d2Nama,
      pembimbing_1: d1Nama,
      pembimbing_2: d2Nama,
      rekomendasi_dospem_status: 'menunggu_validasi', // 'menunggu_validasi' | 'direkomendasikan' | 'perlu_revisi'
      catatan_dospem: '',
      rekomendasi_oleh: '',
      catatan_kaprodi: '',
      status: 'tinjauan', // Pengajuan otomatis masuk tahap tinjauan tanpa perlu ACC satu per satu
      riwayat_revisi: [initialRevisionLog],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    setThesisTitles(prev => {
      const filtered = prev.filter(t => String(t.id) !== String(createdTitle.id) && String(t.mhs_nim || '') !== String(createdTitle.mhs_nim || ''));
      const updated = [createdTitle, ...filtered];
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch {}
      return updated;
    });

    // Simpan ke tabel riil Supabase agar masuk daftar tinjauan Kaprodi
    try {
      await persistThesisTitle(createdTitle);
    } catch (e) {
      console.warn('Persist to Supabase safely handled:', e);
    }

    const newNotifs = [];

    // 1. Push notification to Kaprodi
    const kaprodiUser = MOCK_USERS.find(u => u.role === 'kaprodi');
    const kaprodiId = kaprodiUser?.id || 'user-kaprodi-abdiansah';
    const kaprodiNotif = {
      id: `notif-${createdTitle.id || Date.now()}-kaprodi`,
      profile_id: kaprodiId,
      recipient_role: 'kaprodi',
      related_type: 'thesis_title',
      related_id: createdTitle.id,
      title: 'Pengajuan Judul Baru Masuk Tahap Tinjauan',
      message: `${currentUser?.nama || 'Mahasiswa'} (${currentUser?.nim || ''}) mengajukan judul: "${newTitleData.judul}". Otomatis masuk tahap peninjauan rapat Prodi.`,
      student_name: currentUser?.nama || 'Mahasiswa',
      student_nim: currentUser?.nim || '',
      thesis_title: newTitleData.judul,
      action_url: `/kaprodi/titles/${createdTitle.id}`,
      badge_label: 'Judul TA',
      is_read: false,
      created_at: new Date().toISOString()
    };
    newNotifs.push(kaprodiNotif);
    sendEmailNotification(kaprodiUser?.email || 'koprodi@unsri.ac.id', 'Pengajuan Judul Tugas Akhir Baru', `Mahasiswa ${currentUser?.nama} mengajukan judul: "${newTitleData.judul}".`);

    // 2. Push notification to Dosen Pembimbing 1
    let dospem1Notif = null;
    if (d1Nip || d1Nama) {
      dospem1Notif = {
        id: `notif-${createdTitle.id || Date.now()}-dospem1`,
        profile_id: d1Obj?.id || d1Nip,
        recipient_nip: d1Nip,
        recipient_role: 'dosen',
        dosen_nama: d1Nama,
        student_name: currentUser?.nama || 'Mahasiswa',
        student_nim: studentNim,
        thesis_title: newTitleData.judul,
        related_type: 'thesis_title',
        related_id: createdTitle.id,
        title: 'Pengajuan Judul Mahasiswa',
        message: `Mahasiswa bimbingan Anda, ${currentUser?.nama || 'Mahasiswa'} (${currentUser?.nim || ''}) telah melakukan pengajuan usulan pada judul tugas akhir.`,
        action_url: '/dosen/validasi-judul',
        badge_label: 'Judul TA',
        is_read: false,
        created_at: new Date().toISOString()
      };
      newNotifs.push(dospem1Notif);
      if (d1Obj?.email) {
        sendEmailNotification(d1Obj.email, 'Usulan Judul Baru Mahasiswa Bimbingan', `Mahasiswa ${currentUser?.nama} mengusulkan Anda sebagai Pembimbing 1 untuk judul: "${newTitleData.judul}".`);
      }
    }

    // 3. Push notification to Dosen Pembimbing 2
    let dospem2Notif = null;
    if (d2Nip || d2Nama) {
      dospem2Notif = {
        id: `notif-${createdTitle.id || Date.now()}-dospem2`,
        profile_id: d2Obj?.id || d2Nip,
        recipient_nip: d2Nip,
        recipient_role: 'dosen',
        dosen_nama: d2Nama,
        student_name: currentUser?.nama || 'Mahasiswa',
        student_nim: studentNim,
        thesis_title: newTitleData.judul,
        related_type: 'thesis_title',
        related_id: createdTitle.id,
        title: 'Pengajuan Judul Mahasiswa',
        message: `Mahasiswa bimbingan Anda, ${currentUser?.nama || 'Mahasiswa'} (${currentUser?.nim || ''}) telah melakukan pengajuan usulan pada judul tugas akhir.`,
        action_url: '/dosen/validasi-judul',
        badge_label: 'Judul TA',
        is_read: false,
        created_at: new Date().toISOString()
      };
      newNotifs.push(dospem2Notif);
      if (d2Obj?.email) {
        sendEmailNotification(d2Obj.email, 'Usulan Judul Baru Mahasiswa Bimbingan', `Mahasiswa ${currentUser?.nama} mengusulkan Anda sebagai Pembimbing 2 untuk judul: "${newTitleData.judul}".`);
      }
    }

    if (newNotifs.length > 0) {
      setNotifications(prev => {
        // Hapus notifikasi lama mahasiswa ini agar tidak menumpuk
        const filtered = prev.filter(n => {
          const isSameStudent = (n.related_type === 'thesis_title' || n.related_type === 'thesis_title_revised') &&
            n.student_nim && String(n.student_nim).trim() === studentNim;
          return !isSameStudent;
        });
        const updated = [...newNotifs, ...filtered];
        try { localStorage.setItem('simta_notifications', JSON.stringify(updated)); } catch {}
        return updated;
      });
    }

    // Real-time broadcast to all active sessions (Kaprodi & Dosen) across tabs and devices
    broadcastRealtimeNotification('THESIS_TITLE_SUBMITTED', {
      title: createdTitle,
      notif: kaprodiNotif,
      kaprodiNotif,
      dospem1Notif,
      dospem2Notif,
      sender: {
        name: currentUser?.nama,
        nim: currentUser?.nim,
        role: currentUser?.role
      }
    });

    return createdTitle;
  };

  // Mahasiswa memperbarui usulan tugas akhir yang sudah tersimpan (edit judul / abstrak)
  const updateThesisSubmission = async (updateData) => {
    const {
      titleId,
      judul,
      abstrak,
      deskripsi,
      skor_kemiripan_terakhir = 0,
      catatan = '',
      judul_processed
    } = updateData;

    const newJudul = (judul || '').trim();
    const newAbstrak = (abstrak || deskripsi || '').trim();
    const studentNim = String(currentUser?.nim || updateData.mhs_nim || '').trim();
    const studentNama = currentUser?.nama || updateData.mhs_nama || 'Mahasiswa';
    const nowIso = new Date().toISOString();

    let affectedTitle = null;
    let oldJudul = '';
    let oldAbstrak = '';

    setThesisTitles(prev => {
      const target = prev.find(t => 
        (titleId && String(t.id) === String(titleId)) || 
        (studentNim && String(t.mhs_nim || '').trim() === studentNim)
      );

      if (!target) return prev;

      oldJudul = target.judul || '';
      oldAbstrak = target.deskripsi || target.abstrak || '';

      const isTitleChanged = newJudul && newJudul !== oldJudul;
      const isAbstractChanged = newAbstrak && newAbstrak !== oldAbstrak;

      let changeDesc = 'usulan tugas akhir';
      let changeType = 'perubahan_umum';
      if (isTitleChanged && isAbstractChanged) {
        changeDesc = `judul dari "${oldJudul}" menjadi "${newJudul}" dan memperbarui abstrak`;
        changeType = 'judul_dan_abstrak';
      } else if (isTitleChanged) {
        changeDesc = `judul tugas akhir dari "${oldJudul}" menjadi "${newJudul}"`;
        changeType = 'judul';
      } else if (isAbstractChanged) {
        changeDesc = `abstrak pada judul "${newJudul || oldJudul}"`;
        changeType = 'abstrak';
      }

      const newLog = {
        id: `rev-${Date.now()}`,
        tanggal: nowIso,
        tipe: 'revisi_mahasiswa',
        change_type: changeType,
        judul_lama: oldJudul,
        judul: newJudul || oldJudul,
        abstrak_lama: oldAbstrak,
        abstrak: newAbstrak || oldAbstrak,
        skor_similarity: Number(skor_kemiripan_terakhir) || target.skor_kemiripan_terakhir || 0,
        catatan: catatan.trim() || `Mahasiswa melakukan perubahan pada ${changeDesc}.`,
        oleh: studentNama
      };

      const existingLogs = Array.isArray(target.riwayat_revisi) ? target.riwayat_revisi : [];

      affectedTitle = {
        ...target,
        judul: newJudul || target.judul,
        abstrak: newAbstrak || target.abstrak || target.deskripsi,
        deskripsi: newAbstrak || target.deskripsi || target.abstrak,
        judul_processed: judul_processed || (preProcessTitle ? preProcessTitle(newJudul || target.judul) : (newJudul || target.judul).toLowerCase()),
        skor_kemiripan_terakhir: Number(skor_kemiripan_terakhir) || target.skor_kemiripan_terakhir || 0,
        status: target.status === 'disetujui' || target.status === 'judul_fix' ? target.status : 'tinjauan',
        rekomendasi_dospem_status: target.rekomendasi_dospem_status === 'direkomendasikan' ? 'menunggu_validasi' : (target.rekomendasi_dospem_status || 'menunggu_validasi'),
        riwayat_revisi: [newLog, ...existingLogs],
        updated_at: nowIso
      };

      const filtered = prev.filter(t => String(t.id) !== String(affectedTitle.id) && String(t.mhs_nim || '').trim() !== studentNim);
      const updated = [affectedTitle, ...filtered];
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch {}
      return updated;
    });

    if (!affectedTitle) return null;

    // Persist to Supabase
    try {
      await persistThesisTitle(affectedTitle);
    } catch (e) {
      console.warn('Persist to Supabase safely handled:', e);
    }

    // Resolve pembimbing
    const targetNim = affectedTitle.mhs_nim || studentNim;
    const assigned = (typeof getStudentAdvisors === 'function' && targetNim) ? getStudentAdvisors(targetNim) : null;
    let d1Nip = affectedTitle.pembimbing_1_nip || assigned?.dospem1?.nip || assigned?.record?.dospem1_nip || '';
    let d2Nip = affectedTitle.pembimbing_2_nip || assigned?.dospem2?.nip || assigned?.record?.dospem2_nip || '';

    const d1Obj = (advisors || []).find(a => String(a.nip || '').trim() === String(d1Nip || '').trim()) || assigned?.dospem1;
    const d2Obj = (advisors || []).find(a => String(a.nip || '').trim() === String(d2Nip || '').trim()) || assigned?.dospem2;
    const d1Nama = affectedTitle.pembimbing_1_nama || d1Obj?.nama || affectedTitle.pembimbing_1 || (assigned?.dospem1?.nama || assigned?.record?.dospem1_nama || '');
    const d2Nama = affectedTitle.pembimbing_2_nama || d2Obj?.nama || affectedTitle.pembimbing_2 || (assigned?.dospem2?.nama || assigned?.record?.dospem2_nama || '');

    // Tentukan detail perubahan untuk notifikasi
    const isTitleChanged = affectedTitle.judul !== oldJudul && Boolean(oldJudul);
    const isAbstractChanged = (affectedTitle.deskripsi || affectedTitle.abstrak) !== oldAbstrak && Boolean(oldAbstrak);

    let notifChangeDetail = `memperbarui usulan tugas akhir: "${affectedTitle.judul}"`;
    if (isTitleChanged && isAbstractChanged) {
      notifChangeDetail = `memperbarui judul dari "${oldJudul}" menjadi "${affectedTitle.judul}" serta memperbarui abstrak`;
    } else if (isTitleChanged) {
      notifChangeDetail = `memperbarui judul tugas akhir dari "${oldJudul}" menjadi "${affectedTitle.judul}"`;
    } else if (isAbstractChanged) {
      notifChangeDetail = `memperbarui abstrak usulan tugas akhir pada judul "${affectedTitle.judul}"`;
    }

    const newNotifs = [];

    // 1. Notifikasi untuk Kaprodi
    const kaprodiUser = MOCK_USERS.find(u => u.role === 'kaprodi');
    const kaprodiId = kaprodiUser?.id || 'user-kaprodi-abdiansah';
    const notifKaprodi = {
      id: `notif-${affectedTitle.id}-${Date.now()}-kaprodi-update`,
      profile_id: kaprodiId,
      recipient_role: 'kaprodi',
      related_type: 'thesis_title_revised',
      related_id: affectedTitle.id,
      title: 'Pembaruan Judul Tugas Akhir',
      message: `${studentNama} (${targetNim}) ${notifChangeDetail}. Skor kemiripan: ${affectedTitle.skor_kemiripan_terakhir}%. Usulan masuk tahap peninjauan rapat Prodi.`,
      student_name: studentNama,
      student_nim: targetNim,
      thesis_title: affectedTitle.judul,
      action_url: `/kaprodi/titles/${affectedTitle.id}`,
      badge_label: 'Revisi Judul',
      is_read: false,
      created_at: nowIso
    };
    newNotifs.push(notifKaprodi);
    sendEmailNotification(kaprodiUser?.email || 'koprodi@unsri.ac.id', 'Pembaruan Usulan Judul Tugas Akhir', `Mahasiswa ${studentNama} (${targetNim}) ${notifChangeDetail}.`);

    // 2. Notifikasi untuk Dospem 1
    let notifDospem1 = null;
    if (d1Nip || d1Nama) {
      notifDospem1 = {
        id: `notif-${affectedTitle.id}-${Date.now()}-dospem1-update`,
        profile_id: d1Obj?.id || d1Nip,
        recipient_nip: d1Nip,
        recipient_role: 'dosen',
        dosen_nama: d1Nama,
        student_name: studentNama,
        student_nim: targetNim,
        thesis_title: affectedTitle.judul,
        related_type: 'thesis_title_revised',
        related_id: affectedTitle.id,
        title: 'Pembaruan Judul Mahasiswa',
        message: `Mahasiswa bimbingan Anda, ${studentNama} (${targetNim}) telah melakukan perubahan usulan pada judul tugas akhir.`,
        action_url: '/dosen/validasi-judul',
        badge_label: 'Revisi Judul',
        is_read: false,
        created_at: nowIso
      };
      newNotifs.push(notifDospem1);
      if (d1Obj?.email) {
        sendEmailNotification(d1Obj.email, 'Pembaruan Usulan Judul Mahasiswa Bimbingan', `Mahasiswa ${studentNama} (${targetNim}) ${notifChangeDetail}.`);
      }
    }

    // 3. Notifikasi untuk Dospem 2
    let notifDospem2 = null;
    if (d2Nip || d2Nama) {
      notifDospem2 = {
        id: `notif-${affectedTitle.id}-${Date.now()}-dospem2-update`,
        profile_id: d2Obj?.id || d2Nip,
        recipient_nip: d2Nip,
        recipient_role: 'dosen',
        dosen_nama: d2Nama,
        student_name: studentNama,
        student_nim: targetNim,
        thesis_title: affectedTitle.judul,
        related_type: 'thesis_title_revised',
        related_id: affectedTitle.id,
        title: 'Pembaruan Judul Mahasiswa',
        message: `Mahasiswa bimbingan Anda, ${studentNama} (${targetNim}) telah melakukan perubahan usulan pada judul tugas akhir.`,
        action_url: '/dosen/validasi-judul',
        badge_label: 'Revisi Judul',
        is_read: false,
        created_at: nowIso
      };
      newNotifs.push(notifDospem2);
      if (d2Obj?.email) {
        sendEmailNotification(d2Obj.email, 'Pembaruan Usulan Judul Mahasiswa Bimbingan', `Mahasiswa ${studentNama} (${targetNim}) ${notifChangeDetail}.`);
      }
    }

    // Hapus notifikasi pengajuan lama untuk mahasiswa/judul ini agar tidak terjadi penumpukan!
    setNotifications(prev => {
      const filtered = prev.filter(n => {
        const isSameTitle = n.related_id && String(n.related_id) === String(affectedTitle.id);
        const isSameStudentSubmission = (n.related_type === 'thesis_title' || n.related_type === 'thesis_title_revised') &&
          n.student_nim && String(n.student_nim).trim() === targetNim;
        return !(isSameTitle || isSameStudentSubmission);
      });
      const updated = [...newNotifs, ...filtered];
      try { localStorage.setItem('simta_notifications', JSON.stringify(updated)); } catch {}
      return updated;
    });

    // Real-time broadcast (penerima relevan akan menampilkan toast melalui listener)
    broadcastRealtimeNotification('THESIS_TITLE_REVISED', {
      title: affectedTitle,
      notif: notifKaprodi,
      kaprodiNotif: notifKaprodi,
      dospem1Notif: notifDospem1,
      dospem2Notif: notifDospem2,
      sender: {
        name: studentNama,
        nim: targetNim,
        role: currentUser?.role || 'mahasiswa'
      }
    });

    return affectedTitle;
  };

  // Helper for simulating real email notification dispatch
  const sendEmailNotification = (toEmail, subject, content) => {
    console.info(`[SIMTA EMAIL GATEWAY] 📧 Notifikasi email otomatis berhasil dikirim ke: ${toEmail} | Subjek: "${subject}"`);
  };

  // Broadcast bimbingan submission across browser tabs for real-time updates
  const broadcastBimbinganSubmission = (entry, notif) => {
    try {
      const channel = new BroadcastChannel('simta_realtime_bimbingan');
      channel.postMessage({ type: 'BIMBINGAN_ENTRY_SUBMITTED', consultation: entry, notif });
      channel.postMessage({ type: 'CONSULTATION_SUBMITTED', consultation: entry, notif });
      channel.close();
    } catch { /* BroadcastChannel not supported */ }
    try {
      const legacyChannel = new BroadcastChannel('simta_bimbingan');
      legacyChannel.postMessage({ type: 'BIMBINGAN_SUBMITTED', entry, notif });
      legacyChannel.close();
    } catch { }
  };

  // Broadcast bimbingan edit / update across browser tabs for real-time updates
  const broadcastBimbinganUpdate = (entry) => {
    try {
      const channel = new BroadcastChannel('simta_realtime_bimbingan');
      channel.postMessage({ type: 'BIMBINGAN_ENTRY_UPDATED', consultation: entry });
      channel.postMessage({ type: 'CONSULTATION_UPDATED', consultation: entry });
      channel.close();
    } catch { /* BroadcastChannel not supported */ }
    try {
      const legacyChannel = new BroadcastChannel('simta_bimbingan');
      legacyChannel.postMessage({ type: 'BIMBINGAN_UPDATED', entry });
      legacyChannel.close();
    } catch { }
  };

  // Dosen Review / Rekomendasi (Validasi Akademik Awal dari Dospem, ACC Tetap Kaprodi)
  const validateThesisTitleDosen = (titleId, statusRekomendasi, catatanDosen = '') => {
    let affectedTitle = null;
    setThesisTitles(prev => {
      const updated = prev.map(t => {
        if (t.id === titleId) {
          affectedTitle = {
            ...t,
            status: statusRekomendasi === 'direkomendasikan' ? 'disetujui' : (statusRekomendasi === 'perlu_revisi' ? 'perlu_revisi' : t.status),
            rekomendasi_dospem_status: statusRekomendasi, // 'direkomendasikan' | 'perlu_revisi'
            catatan_dospem: catatanDosen,
            rekomendasi_oleh: currentUser?.nama || 'Dosen Pembimbing',
            rekomendasi_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          return affectedTitle;
        }
        return t;
      });
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch { }
      return updated;
    });

    if (affectedTitle && statusRekomendasi === 'direkomendasikan') {
      persistThesisTitle(affectedTitle);
      // Notifikasi khusus ke Mahasiswa bersangkutan saat judul disetujui Pembimbing 1
      const studentUser = MOCK_USERS.find(u => u.nim === affectedTitle.mhs_nim);
      const studentEmail = studentUser?.email || (affectedTitle.mhs_nim ? `${affectedTitle.mhs_nim}@student.unsri.ac.id` : '');
      const notifTitle = 'Usulan Judul Disetujui Dosen Pembimbing';
      const notifMessage = `${currentUser?.nama || 'Dosen Pembimbing'} telah menyetujui usulan judul tugas akhir Anda.`;

      const notifMhs = {
        id: `notif-${Date.now()}-mhs`,
        profile_id: affectedTitle.profile_id || affectedTitle.mhs_nim,
        recipient_role: 'mahasiswa',
        recipient_nim: affectedTitle.mhs_nim,
        related_type: 'thesis_title',
        title: notifTitle,
        message: notifMessage,
        is_read: false,
        is_email_sent: true,
        email_to: studentEmail,
        email_sent_at: new Date().toISOString(),
        created_at: new Date().toISOString()
      };
      setNotifications(prev => [notifMhs, ...prev]);
      if (studentEmail) {
        sendEmailNotification(studentEmail, notifTitle, notifMessage);
      }
    } else if (affectedTitle) {
      persistThesisTitle(affectedTitle);
    }
  };

  // Catatan Rapat Prodi (Jika ada revisi, misalnya similarity tinggi)
  const addProdiRevisionNote = (titleId, catatan, targetOleh = 'Prodi (Rapat Pembahasan)') => {
    let affectedTitle = null;
    const nowIso = new Date().toISOString();

    setThesisTitles(prev => prev.map(t => {
      if (t.id === titleId) {
        const newLog = {
          id: `rev-${Date.now()}`,
          tanggal: nowIso,
          tipe: 'catatan_prodi',
          judul: t.judul,
          skor_similarity: t.skor_kemiripan_terakhir || 0,
          catatan: catatan.trim(),
          oleh: targetOleh
        };

        const existingLogs = Array.isArray(t.riwayat_revisi) ? t.riwayat_revisi : [];
        affectedTitle = {
          ...t,
          status: 'perlu_revisi', // Status kuning: Perlu Revisi
          catatan_kaprodi: catatan.trim(),
          riwayat_revisi: [newLog, ...existingLogs],
          updated_at: nowIso
        };
        return affectedTitle;
      }
      return t;
    }));

    if (affectedTitle) {
      persistThesisTitle(affectedTitle);
      const studentUser = MOCK_USERS.find(u => u.nim === affectedTitle.mhs_nim);
      const studentEmail = studentUser?.email || (affectedTitle.mhs_nim ? `${affectedTitle.mhs_nim}@student.unsri.ac.id` : '09010182428002@student.unsri.ac.id');
      const notifTitle = 'Catatan Revisi Pengajuan Judul dari Rapat Prodi';
      const notifMessage = `Terdapat catatan hasil rapat pembahasan Prodi untuk judul TA Anda ("${affectedTitle.judul}"): "${catatan.trim()}". Status saat ini adalah "Perlu Revisi". Silakan berkonsultasi dengan Dosen Pembimbing untuk perbaikan judul.`;

      const notifMhs = {
        id: `notif-${Date.now()}-mhs-rev`,
        profile_id: affectedTitle.profile_id,
        related_type: 'thesis_title_revision',
        title: notifTitle,
        message: notifMessage,
        is_read: false,
        is_email_sent: true,
        email_to: studentEmail,
        email_sent_at: nowIso,
        created_at: nowIso
      };
      setNotifications(prev => [notifMhs, ...prev]);
      sendEmailNotification(studentEmail, notifTitle, notifMessage);
    }
  };

  // Mahasiswa merevisi judul bersama dosen pembimbing (sinkron ke Koprodi & Dospem tanpa penumpukan)
  const reviseThesisTitle = async (titleId, newJudul, newDeskripsi, newSimilarityScore, catatanRevisiMhs = '') => {
    return await updateThesisSubmission({
      titleId,
      judul: newJudul,
      deskripsi: newDeskripsi,
      abstrak: newDeskripsi,
      skor_kemiripan_terakhir: newSimilarityScore,
      catatan: catatanRevisiMhs
    });
  };

  // Mahasiswa membatalkan pengajuan tugas akhir
  const cancelThesisTitle = async (titleId) => {
    const targetTitle = thesisTitles.find(t => t.id === titleId);
    setThesisTitles(prev => prev.filter(t => t.id !== titleId));

    await deleteThesisTitleRecord(titleId);

    if (targetTitle) {
      const kaprodiUser = MOCK_USERS.find(u => u.role === 'kaprodi');
      if (kaprodiUser) {
        const notifKaprodi = {
          id: `notif-${Date.now()}-cancel`,
          profile_id: kaprodiUser.id,
          recipient_role: 'kaprodi',
          related_type: 'thesis_title_cancelled',
          title: 'Pengajuan Tugas Akhir Dibatalkan',
          message: `Mahasiswa ${targetTitle.mhs_nama} (${targetTitle.mhs_nim}) telah membatalkan usulan judul: "${targetTitle.judul}".`,
          is_read: false,
          created_at: new Date().toISOString()
        };
        setNotifications(prev => [notifKaprodi, ...prev]);
      }
    }
  };

  // Tetapkan Status Judul Fix (Final) oleh Kaprodi
  const setThesisTitleFix = (titleId, confirmedDospem1Nip, confirmedDospem2Nip, catatanFix = '') => {
    const targetTitle = thesisTitles.find(t => t.id === titleId);
    if (!targetTitle) return;

    const nowIso = new Date().toISOString();
    const d1Nip = confirmedDospem1Nip !== undefined && confirmedDospem1Nip !== null ? confirmedDospem1Nip : targetTitle.pembimbing_1_nip;
    const d2Nip = confirmedDospem2Nip !== undefined && confirmedDospem2Nip !== null ? confirmedDospem2Nip : targetTitle.pembimbing_2_nip;
    const d1 = advisors.find(a => a.nip === d1Nip);
    const d2 = advisors.find(a => a.nip === d2Nip);

    const d1Nama = d1?.nama || targetTitle.pembimbing_1_nama || targetTitle.pembimbing_1 || '';
    const d2Nama = d2?.nama || targetTitle.pembimbing_2_nama || targetTitle.pembimbing_2 || '';

    let updatedTitle = null;

    setThesisTitles(prev => prev.map(t => {
      if (t.id === titleId) {
        const fixLog = {
          id: `rev-${Date.now()}`,
          tanggal: nowIso,
          tipe: 'judul_fix',
          judul: t.judul,
          skor_similarity: t.skor_kemiripan_terakhir || 0,
          catatan: catatanFix.trim() || 'Judul telah disetujui resmi sebagai JUDUL FIX dalam rapat Prodi.',
          oleh: 'Dr. Abdiansah, S.Kom., M.Cs. (Kaprodi)'
        };

        const existingLogs = Array.isArray(t.riwayat_revisi) ? t.riwayat_revisi : [];

        updatedTitle = {
          ...t,
          status: 'disetujui', // Status Judul Fix (disetujui)
          catatan_kaprodi: catatanFix.trim() || 'Judul resmi disetujui FIX oleh Kaprodi.',
          pembimbing_1_nip: d1Nip || '',
          pembimbing_1_nama: d1Nama,
          pembimbing_2_nip: d2Nip || '',
          pembimbing_2_nama: d2Nama,
          pembimbing_1: d1Nama,
          pembimbing_2: d2Nama,
          dospem_confirmed: false,
          riwayat_revisi: [fixLog, ...existingLogs],
          updated_at: nowIso
        };
        return updatedTitle;
      }
      return t;
    }));

    if (updatedTitle) {
      // 0. Simpan status Judul Fix ke tabel riil
      persistThesisTitle(updatedTitle);

      // 1. Auto-assign student advisors in student_advisors record
      assignStudentAdvisors(
        updatedTitle.mhs_nim,
        updatedTitle.pembimbing_1_nip,
        updatedTitle.pembimbing_2_nip,
        updatedTitle.mhs_nama,
        updatedTitle.judul
      );

      // 2. Auto-create Thesis Stages (Sempro, Semhas, Sidang)
      const stages = [
        { id: `stage-prop-${Date.now()}`, thesis_title_id: titleId, stage_type: 'seminar_proposal', status: 'menunggu_jadwal', urutan: 1 },
        { id: `stage-has-${Date.now()}`, thesis_title_id: titleId, stage_type: 'seminar_hasil', status: 'belum_diajukan', urutan: 2 },
        { id: `stage-sdg-${Date.now()}`, thesis_title_id: titleId, stage_type: 'sidang_akhir', status: 'belum_diajukan', urutan: 3 }
      ];
      setThesisStages(prev => [...stages, ...prev]);

      // 3. Tambahkan notifikasi ke mahasiswa dengan integrasi email
      const studentUser = MOCK_USERS.find(u => u.nim === updatedTitle.mhs_nim);
      const studentEmail = studentUser?.email || (updatedTitle.mhs_nim ? `${updatedTitle.mhs_nim}@student.unsri.ac.id` : '09010182428002@student.unsri.ac.id');
      const notifTitle = 'Judul Tugas Akhir Resmi Ditetapkan JUDUL FIX!';
      const notifMessage = `Selamat! Pengajuan judul "${updatedTitle.judul}" telah resmi berstatus JUDUL FIX oleh Kaprodi. Dospem yang diajukan: ${updatedTitle.pembimbing_1_nama || '-'} & ${updatedTitle.pembimbing_2_nama || '-'}. Silakan persiapkan proposal Tugas Akhir Anda.`;

      const notif = {
        id: `notif-${Date.now()}-fix`,
        profile_id: updatedTitle.profile_id,
        recipient_nim: updatedTitle.mhs_nim,
        recipient_name: updatedTitle.mhs_nama,
        recipient_role: 'mahasiswa',
        related_type: 'thesis_title',
        title: notifTitle,
        message: notifMessage,
        is_read: false,
        is_email_sent: true,
        email_to: studentEmail,
        email_sent_at: nowIso,
        created_at: nowIso
      };
      setNotifications(prev => [notif, ...prev]);
      sendEmailNotification(studentEmail, notifTitle, notifMessage);
    }
  };

  // Prodi mengingatkan dosen pembimbing terkait similarity atau bimbingan judul mahasiswa
  const remindAdvisorAboutThesis = ({
    thesisId,
    dospemNip,
    dospemNama,
    studentNama,
    studentNim,
    judul,
    similarity,
    pesan,
    channels = ['simta', 'email']
  }) => {
    const nowIso = new Date().toISOString();
    let affectedTitle = null;

    setThesisTitles(prev => prev.map(t => {
      if (t.id === thesisId) {
        const reminderItem = {
          id: `remind-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tanggal: nowIso,
          dospem_nip: dospemNip,
          dospem_nama: dospemNama,
          pesan: pesan,
          similarity: similarity,
          channels: channels
        };
        const prevReminders = Array.isArray(t.riwayat_pengingat_prodi) ? t.riwayat_pengingat_prodi : [];
        affectedTitle = {
          ...t,
          terakhir_diingatkan_prodi: nowIso,
          jumlah_diingatkan: (t.jumlah_diingatkan || 0) + 1,
          riwayat_pengingat_prodi: [reminderItem, ...prevReminders]
        };
        return affectedTitle;
      }
      return t;
    }));

    // Find advisor profile to attach notification
    const advisorProfile = dbProfiles.find(p => p.nip === dospemNip) || MOCK_USERS.find(u => u.nip === dospemNip);
    const advisorEmail = advisorProfile?.email || (dospemNip ? `${dospemNip}@unsri.ac.id` : 'dosen@unsri.ac.id');
    const notifTitle = `Pengingat Pembimbingan TA: Mahasiswa ${studentNama} (Similarity ${similarity}%)`;
    const notifMessage = pesan || `Yth. Bapak/Ibu ${dospemNama}, judul mahasiswa bimbingan Anda (${studentNama} - ${studentNim}): "${judul}" saat ini memiliki tingkat similarity ${similarity}%. Mohon kesediaan Bapak/Ibu untuk memberikan arahan pembimbingan intensif agar mahasiswa dapat merevisi formulasi judul/studi kasus.`;

    const newNotif = {
      id: `notif-${Date.now()}-remind-adv`,
      profile_id: advisorProfile?.id || `adv-${dospemNip}`,
      related_type: 'thesis_advisor_reminder',
      title: notifTitle,
      message: notifMessage,
      is_read: false,
      is_email_sent: true,
      email_to: advisorEmail,
      email_sent_at: nowIso,
      created_at: nowIso
    };

    setNotifications(prev => [newNotif, ...prev]);
    sendEmailNotification(advisorEmail, notifTitle, notifMessage);

    return affectedTitle;
  };

  // ── Update Status Akademik & Kelulusan Mahasiswa D3 (Kaprodi) ──
  const updateThesisAcademicStatus = (titleId, statusData) => {
    let updatedTitle = null;

    setThesisTitles(prev => prev.map(t => {
      if (t.id === titleId) {
        updatedTitle = {
          ...t,
          ...statusData,
          updated_at: new Date().toISOString()
        };
        return updatedTitle;
      }
      return t;
    }));

    if (updatedTitle) {
      persistThesisTitle(updatedTitle);
    }
  };

  // ── Dispatcher Pengingat Kepatuhan Bimbingan (Min. 2x/Bulan) ke Dospem ──
  const sendBimbinganCadenceReminder = ({
    studentNim,
    target = 'dospem', // Ditujukan khusus ke Dosen Pembimbing
    customMessage = '',
    customSubject = ''
  }) => {
    const title = thesisTitles.find(t => String(t.mhs_nim).trim() === String(studentNim).trim());
    const reminderCadence = calculateBimbinganReminder(consultations, studentNim, 2);
    const studentUser = MOCK_USERS.find(u => u.nim === studentNim);
    const studentEmail = studentUser?.email || `${studentNim}@student.unsri.ac.id`;
    const studentNama = title?.mhs_nama || studentUser?.nama || 'Mahasiswa TA';
    const nowIso = new Date().toISOString();

    const d1Nip = title?.pembimbing_1_nip;
    const d1Nama = title?.pembimbing_1_nama || title?.pembimbing_1 || 'Dosen Pembimbing 1';
    const d1Profile = dbProfiles.find(p => p.nip === d1Nip) || MOCK_USERS.find(u => u.nip === d1Nip);
    const d1Email = d1Profile?.email || (d1Nip ? `${d1Nip}@unsri.ac.id` : 'dospem1@unsri.ac.id');

    const d2Nip = title?.pembimbing_2_nip;
    const d2Nama = title?.pembimbing_2_nama || title?.pembimbing_2 || 'Dosen Pembimbing 2';
    const d2Profile = dbProfiles.find(p => p.nip === d2Nip) || MOCK_USERS.find(u => u.nip === d2Nip);
    const d2Email = d2Profile?.email || (d2Nip ? `${d2Nip}@unsri.ac.id` : 'dospem2@unsri.ac.id');

    const recipientEmails = [];
    if (d1Email) recipientEmails.push(d1Email);
    if (d2Email) recipientEmails.push(d2Email);

    const defaultSubject = reminderCadence.severity === 'critical'
      ? `[Peringatan Kritis Prodi D3 MI] Keterlambatan Bimbingan TA (${studentNama} - ${studentNim})`
      : `[Pengingat Rutin Prodi D3 MI] Kewajiban Bimbingan Minimal 2x/Bulan (${studentNama})`;
    const subject = customSubject || defaultSubject;

    const defaultMessage = customMessage || (
      reminderCadence.daysSinceLast !== null
        ? `Berdasarkan pantauan sistem SIMTA Prodi D3 Manajemen Informatika, mahasiswa ${studentNama} (${studentNim}) belum melakukan bimbingan selama ${reminderCadence.daysSinceLast} hari (terakhir: ${reminderCadence.latestDateFormatted || '-'}). Sesuai ketentuan akademik, mahasiswa diwajibkan bimbingan minimal 2 kali dalam sebulan. Mohon agar mahasiswa dan dosen pembimbing segera menjadwalkan konsultasi.`
        : `Mahasiswa ${studentNama} (${studentNim}) belum memiliki riwayat bimbingan yang tercatat di SIMTA. Mohon agar mahasiswa segera berkonsultasi dengan Dosen Pembimbing untuk memulai proses bimbingan minimal 2 kali sebulan.`
    );

    // Kirim notifikasi Gmail/Email ke Dosen Pembimbing
    recipientEmails.forEach(email => {
      sendEmailNotification(email, subject, defaultMessage);
    });

    // Buat notifikasi internal sistem HANYA untuk Dosen Pembimbing (jangan kirim ke mahasiswa)
    const dospemProfiles = [d1Profile, d2Profile].filter(Boolean);
    const newCadenceNotifs = [];

    dospemProfiles.forEach(prof => {
      const cleanNip = String(prof.nip || '').trim();
      const notifDospem = {
        id: `notif-cadence-${Date.now()}-dospem-${cleanNip || prof.id}`,
        profile_id: prof.id,
        recipient_role: 'dosen',
        recipient_nip: cleanNip,
        recipient_nama: prof.nama,
        related_type: 'bimbingan_cadence_reminder',
        title: subject,
        message: defaultMessage,
        is_read: false,
        is_email_sent: true,
        email_to: prof.email || `${cleanNip}@unsri.ac.id`,
        email_sent_at: nowIso,
        created_at: nowIso
      };
      newCadenceNotifs.push(notifDospem);
    });

    if (newCadenceNotifs.length > 0) {
      setNotifications(prev => {
        const next = [...newCadenceNotifs, ...prev];
        try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch {}
        return next;
      });
    }

    // Catat ke riwayat log resmi sebagai bukti proses (Point 17)
    const logEntry = {
      id: `rem-log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tanggal_kirim: nowIso,
      student_nim: studentNim,
      student_nama: studentNama,
      student_email: studentEmail,
      student_kelas: title?.mhs_kelas || 'MI 5A',
      judul_ta: title?.judul || 'Tugas Akhir D3 Manajemen Informatika',
      dospem_1_nip: d1Nip || '-',
      dospem_1_nama: d1Nama,
      dospem_1_email: d1Email,
      dospem_2_nip: d2Nip || '-',
      dospem_2_nama: d2Nama,
      dospem_2_email: d2Email,
      target_penerima: target,
      recipients_emails: recipientEmails,
      status_kepatuhan: reminderCadence.severity || 'warning',
      hari_sejak_terakhir: reminderCadence.daysSinceLast || 0,
      jumlah_bimbingan_bulan_ini: reminderCadence.consultationsInLastMonth || 0,
      subjek_email: subject,
      isi_pesan: defaultMessage,
      status_pengiriman: 'terkirim',
      channel: 'Gmail & Notifikasi SIMTA',
      pengirim_nama: 'Sistem Otomatis SIMTA (Auto-Scheduler)',
      pengirim_role: 'Engine Pengingat Otomatis Sistem Prodi D3 MI'
    };

    setBimbinganReminderLogs(prev => [logEntry, ...prev]);
    return logEntry;
  };

  // Evaluasi dan pengiriman otomatis langsung oleh sistem ke Dosen Pembimbing
  const triggerSystemAutoReminders = (target = 'dospem') => {
    const sentLogs = [];
    thesisTitles.forEach(t => {
      const rem = calculateBimbinganReminder(consultations, t.mhs_nim, 2);
      if (rem.isReminderActive && (rem.severity === 'critical' || rem.severity === 'warning' || rem.severity === 'empty')) {
        const log = sendBimbinganCadenceReminder({
          studentNim: t.mhs_nim,
          target
        });
        if (log) sentLogs.push(log);
      }
    });
    return sentLogs;
  };

  const sendBatchBimbinganCadenceReminders = triggerSystemAutoReminders;

  // ── Auto-Engine: Sistem Otomatis Mengirimkan Pengingat jika Belum Bimbingan 2x dalam 1 Bulan ──
  useEffect(() => {
    if (!thesisTitles || thesisTitles.length === 0 || !consultations) return;

    thesisTitles.forEach(t => {
      const isActiveThesis = t.status === 'disetujui' || t.status === 'judul_fix';
      if (!isActiveThesis) return;

      const rem = calculateBimbinganReminder(consultations, t.mhs_nim, 2);
      if (rem.isReminderActive && (rem.severity === 'critical' || rem.severity === 'warning' || rem.severity === 'empty')) {
        const key = `simta_auto_rem_sent_${t.mhs_nim}`;
        const lastSentStr = typeof window !== 'undefined' ? localStorage.getItem(key) : null;
        const lastSent = lastSentStr ? Number(lastSentStr) : 0;
        const now = Date.now();
        const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

        if (now - lastSent > SEVEN_DAYS) {
          try {
            if (typeof window !== 'undefined') localStorage.setItem(key, String(now));
          } catch { }
          sendBimbinganCadenceReminder({
            studentNim: t.mhs_nim,
            target: 'dospem'
          });
        }
      }
    });
  }, [thesisTitles?.length, consultations?.length]);

  // ── Dispatcher Pengingat Pengajuan Judul Serentak ke Mahasiswa yang Belum Mengajukan (Point 23) ──
  const sendBroadcastSubmissionReminder = ({
    targetStudents = [],
    customSubject = '',
    customMessage = ''
  }) => {
    if (!targetStudents || targetStudents.length === 0) return null;

    const nowIso = new Date().toISOString();
    const subject = customSubject || '[Pemberitahuan Prodi D3 MI] Pengingat Batas Pengajuan Usulan Judul Tugas Akhir';
    const defaultBody = (nama, nim) => customMessage || `Yth. ${nama} (${nim}),\n\nBerdasarkan pantauan sistem SIMTA Program Studi D3 Manajemen Informatika FASILKOM UNSRI, Anda tercatat belum mengusulkan judul Tugas Akhir untuk semester ini.\n\nSesuai kalender akademik, seluruh mahasiswa tingkat akhir diwajibkan segera mengajukan usulan judul melalui sistem SIMTA untuk peninjauan topik dan penetapan dosen pembimbing. Mohon segera melengkapi judul proposal Anda melalui akun SIMTA.\n\nTerima kasih,\nKetua Program Studi D3 Manajemen Informatika\nFakultas Ilmu Komputer, Universitas Sriwijaya`;

    const newNotifs = [];
    const recipientsSummary = [];

    targetStudents.forEach(std => {
      const stdEmail = std.email || `${std.nim}@student.unsri.ac.id`;
      const msg = defaultBody(std.nama, std.nim);

      recipientsSummary.push({
        nim: std.nim,
        nama: std.nama,
        kelas: std.kelas || 'MI 5A',
        email: stdEmail
      });

      // 1. Notifikasi internal SIMTA
      newNotifs.push({
        id: `notif-broadcast-${Date.now()}-${std.nim}`,
        profile_id: std.id || `user-${std.nim}`,
        recipient_nim: std.nim,
        recipient_name: std.nama,
        recipient_role: 'mahasiswa',
        related_type: 'submission_reminder_broadcast',
        title: subject,
        message: msg,
        is_read: false,
        is_email_sent: true,
        email_to: stdEmail,
        email_sent_at: nowIso,
        created_at: nowIso
      });

      // 2. Dispatch simulated email
      sendEmailNotification(stdEmail, subject, msg);
    });

    if (newNotifs.length > 0) {
      setNotifications(prev => [...newNotifs, ...prev]);
    }

    const broadcastLog = {
      id: `bcast-${Date.now()}`,
      tanggal_kirim: nowIso,
      total_recipients: targetStudents.length,
      recipients: recipientsSummary,
      subjek: subject,
      pesan: customMessage || 'Pengingat serentak pengajuan usulan judul TA D3 Manajemen Informatika',
      pengirim: currentUser?.nama || 'Ketua Program Studi D3 Manajemen Informatika',
      channel: 'Notifikasi SIMTA & Email (@student.unsri.ac.id)'
    };

    setSubmissionBroadcastLogs(prev => [broadcastLog, ...prev]);
    return broadcastLog;
  };

  // Review Title Final ACC / Catatan (Backward compatibility wrapper)
  const reviewThesisTitle = (titleId, status, catatan, confirmedDospem1Nip, confirmedDospem2Nip) => {
    if (status === 'disetujui' || status === 'judul_fix') {
      setThesisTitleFix(titleId, confirmedDospem1Nip, confirmedDospem2Nip, catatan);
    } else {
      addProdiRevisionNote(titleId, catatan || 'Terdapat catatan revisi dari rapat pembahasan Prodi.');
    }
  };

  // Edit Dospem pada halaman Manajemen Tugas Akhir (Point 25: Langsung aktif diperbarui)
  const updateThesisTitleAdvisors = (titleId, d1Nip, d2Nip) => {
    let updatedTitle = null;
    const d1 = advisors.find(a => a.nip === d1Nip);
    const d2 = advisors.find(a => a.nip === d2Nip);
    const d1Nama = d1?.nama || '';
    const d2Nama = d2?.nama || '';

    setThesisTitles(prev => {
      const updated = prev.map(t => {
        if (t.id === titleId) {
          updatedTitle = {
            ...t,
            pembimbing_1_nip: d1Nip || '',
            pembimbing_1_nama: d1Nama,
            pembimbing_2_nip: d2Nip || '',
            pembimbing_2_nama: d2Nama,
            pembimbing_1: d1Nama,
            pembimbing_2: d2Nama,
            dospem_confirmed: true, // Langsung aktif diperbarui (Point 25)
            dospem_confirmed_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          return updatedTitle;
        }
        return t;
      });
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch { }
      return updated;
    });

    if (updatedTitle) {
      persistThesisTitle(updatedTitle);
      assignStudentAdvisors(
        updatedTitle.mhs_nim,
        d1Nip,
        d2Nip,
        updatedTitle.mhs_nama,
        updatedTitle.judul
      );
    }
  };

  // Konfirmasi Dospem (Point 27: Tanpa spamming email berulang, konfirmasi data resmi di sistem)
  const confirmThesisAdvisors = (titleId) => {
    let target = thesisTitles.find(t => t.id === titleId);
    if (!target) return;

    const nowIso = new Date().toISOString();
    target = {
      ...target,
      dospem_confirmed: true,
      dospem_confirmed_at: nowIso
    };

    setThesisTitles(prev => {
      const updated = prev.map(t => (t.id === titleId ? target : t));
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch { }
      return updated;
    });

    persistThesisTitle(target);

    // Notifikasi sistem lokal tanpa spamming email berulang (Point 27)
    const notifMhs = {
      id: `notif-mhs-${Date.now()}`,
      profile_id: target.profile_id,
      recipient_nim: target.mhs_nim,
      recipient_name: target.mhs_nama,
      recipient_role: 'mahasiswa',
      related_type: 'thesis_advisor_confirmed',
      title: 'Penetapan Dosen Pembimbing TA Aktif',
      message: `Dosen Pembimbing Tugas Akhir Anda untuk judul "${target.judul}" telah aktif: Pembimbing 1: ${target.pembimbing_1_nama || target.pembimbing_1 || '-'} | Pembimbing 2: ${target.pembimbing_2_nama || target.pembimbing_2 || '-'}.`,
      is_read: false,
      created_at: nowIso
    };
    setNotifications(prev => [notifMhs, ...prev]);
  };

  // Konfirmasi Semua Dospem Sekaligus (Batch Confirm All)
  const confirmAllThesisAdvisors = (titleIds = []) => {
    if (!titleIds.length) return;
    const idSet = new Set(titleIds);
    const nowIso = new Date().toISOString();
    const confirmedTitles = [];

    setThesisTitles(prev => {
      const updated = prev.map((t, idx) => {
        if (!idSet.has(t.id) || t.dospem_confirmed) return t;
        const next = {
          ...t,
          dospem_confirmed: true,
          dospem_confirmed_at: nowIso
        };
        confirmedTitles.push(next);
        return next;
      });
      try { localStorage.setItem('simta_thesis_titles', JSON.stringify(updated)); } catch { }
      return updated;
    });

    if (confirmedTitles.length > 0) {
      persistThesisTitles(confirmedTitles);
    }
  };

  // Mark all notifications as read & keep in history with is_read: true
  const markAllNotificationsAsRead = useCallback((targetUser = null) => {
    const activeUser = targetUser || currentUserRef.current;
    const currentList = notificationsRef.current || [];
    const readKeys = [];
    let hasUnreadTarget = false;

    currentList.forEach(n => {
      if (!n) return;
      const isBelongToUser = activeUser ? isNotificationForUser(n, activeUser, false) : true;
      if (isBelongToUser) {
        if (!n.is_read) {
          hasUnreadTarget = true;
        }
        readKeys.push(...collectReadKeysForNotif(n));
      }
    });

    addReadNotificationIds(readKeys, activeUser);
    if (!hasUnreadTarget) return;

    setNotifications(prev => {
      let changed = false;
      const updated = prev.map(n => {
        const isBelongToUser = activeUser ? isNotificationForUser(n, activeUser, false) : true;
        if (isBelongToUser && !n.is_read) {
          changed = true;
          return { ...n, is_read: true };
        }
        return n;
      });

      if (!changed) {
        return prev;
      }
      notificationsRef.current = updated;
      try { localStorage.setItem('simta_notifications', JSON.stringify(updated)); } catch { }
      return updated;
    });
  }, []);

  // Bulk Import Historical Titles (Kaprodi)
  const bulkImportHistorical = (newRecords) => {
    const formatted = newRecords.map((rec, idx) => ({
      id: `hist-import-${Date.now()}-${idx}`,
      judul: rec.judul,
      judul_processed: rec.judul.toLowerCase(),
      tahun_angkatan: rec.tahun_angkatan || '2025',
      penulis: rec.penulis || 'Imported Student'
    }));
    setHistoricalTitles(prev => [...formatted, ...prev]);
  };

  // Submit Room Defense Booking
  const addBooking = (bookingData) => {
    const newBooking = {
      id: `book-${Date.now()}`,
      booking_code: `BK-2026-${Math.floor(1000 + Math.random() * 9000)}`,
      status: 'menunggu_persetujuan',
      created_at: new Date().toISOString(),
      ...bookingData
    };
    setBookings(prev => [newBooking, ...prev]);

    // Update Thesis Stage status to 'menunggu_jadwal'
    setThesisStages(prev => prev.map(s => {
      if (s.id === bookingData.thesis_stage_id) {
        return { ...s, status: 'menunggu_jadwal' };
      }
      return s;
    }));

    return newBooking;
  };

  // Approve / Reject Room Booking (Admin Sarana)
  const reviewBooking = (bookingId, status, rejectionReason = '') => {
    let targetBooking = null;
    setBookings(prev => prev.map(b => {
      if (b.id === bookingId) {
        targetBooking = {
          ...b,
          status,
          rejection_reason: rejectionReason,
          approved_by: currentUser?.nama,
          updated_at: new Date().toISOString()
        };
        return targetBooking;
      }
      return b;
    }));

    // Notifikasi Mahasiswa terintegrasi Email
    if (targetBooking) {
      const studentUser = MOCK_USERS.find(u => u.nim === targetBooking.mhs_nim);
      const studentEmail = studentUser?.email || (targetBooking.mhs_nim ? `${targetBooking.mhs_nim}@student.unsri.ac.id` : '09010182428002@student.unsri.ac.id');
      const notifTitle = status === 'disetujui' ? 'Peminjaman Ruang Sidang Disetujui' : 'Peminjaman Ruang Ditolak';
      const notifMessage = status === 'disetujui'
        ? `Peminjaman ruang ${targetBooking.room_name} untuk ${targetBooking.stage_label || 'Sidang'} pada ${targetBooking.booking_date} (${targetBooking.start_time} - ${targetBooking.end_time}) telah disetujui Admin Sarana.`
        : `Peminjaman ruang ${targetBooking.room_name} tidak disetujui. Alasan: ${rejectionReason || 'Jadwal bentrok atau ruang tidak tersedia.'}`;

      const notif = {
        id: `notif-${Date.now()}-booking`,
        profile_id: targetBooking.profile_id || studentUser?.id || 'user-mhs-aulia',
        related_type: 'booking',
        title: notifTitle,
        message: notifMessage,
        is_read: false,
        is_email_sent: true,
        email_to: studentEmail,
        email_sent_at: new Date().toISOString(),
        created_at: new Date().toISOString()
      };
      setNotifications(prev => [notif, ...prev]);
      sendEmailNotification(studentEmail, notifTitle, notifMessage);

      // Audit Log Aktivitas Sistem
      try {
        logSystemActivity({
          actor: currentUser?.nama || 'Admin Sarana',
          action: status === 'disetujui' ? 'SETUJUI_PEMINJAMAN_RUANG' : 'TOLAK_PEMINJAMAN_RUANG',
          category: 'ruangan',
          target: `${targetBooking.room_name} (${targetBooking.mhs_nama || targetBooking.mhs_nim || 'Mahasiswa'})`,
          details: status === 'disetujui'
            ? `Peminjaman ruangan ${targetBooking.room_name} tanggal ${targetBooking.booking_date} (${targetBooking.start_time} - ${targetBooking.end_time}) disetujui.`
            : `Peminjaman ruangan ${targetBooking.room_name} ditolak. Alasan: ${rejectionReason || '-'}`
        });
      } catch {}
    }
  };

  // Add Room (Admin Ruangan)
  const addRoom = (roomData) => {
    const newRoom = {
      id: roomData.id || `room-${Date.now()}`,
      building_id: roomData.building_id || buildings[0]?.id || 'bld-diklat',
      name: roomData.name,
      code: roomData.code,
      capacity: parseInt(roomData.capacity) || 20,
      facilities: roomData.facilities || ['AC', 'Proyektor', 'Whiteboard'],
      status: roomData.status || 'aktif'
    };
    setRooms(prev => {
      const updated = [...prev, newRoom];
      try {
        localStorage.setItem('simta_rooms', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    try {
      logSystemActivity({
        actor: currentUser?.nama || 'Admin SIMTA',
        action: 'TAMBAH_RUANGAN',
        category: 'ruangan',
        target: newRoom.name,
        details: `Menambahkan ruangan baru: ${newRoom.name} (${newRoom.code}), kapasitas ${newRoom.capacity} orang.`
      });
    } catch {}
    return newRoom;
  };

  // Update Room (Admin Ruangan)
  const updateRoom = (roomId, updatedFields) => {
    let updatedRoom = null;
    setRooms(prev => {
      const updated = prev.map(r => {
        if (r.id === roomId) {
          updatedRoom = { ...r, ...updatedFields };
          return updatedRoom;
        }
        return r;
      });
      try {
        localStorage.setItem('simta_rooms', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    if (updatedRoom) {
      try {
        logSystemActivity({
          actor: currentUser?.nama || 'Admin SIMTA',
          action: 'UPDATE_RUANGAN',
          category: 'ruangan',
          target: updatedRoom.name,
          details: `Memperbarui data ruangan ${updatedRoom.name} (${updatedRoom.code}).`
        });
      } catch {}
    }
    return updatedRoom;
  };

  // Delete Room (Admin Ruangan)
  const deleteRoom = (roomId) => {
    let deletedRoom = null;
    setRooms(prev => {
      deletedRoom = prev.find(r => r.id === roomId);
      const updated = prev.filter(r => r.id !== roomId);
      try {
        localStorage.setItem('simta_rooms', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    if (deletedRoom) {
      try {
        logSystemActivity({
          actor: currentUser?.nama || 'Admin SIMTA',
          action: 'HAPUS_RUANGAN',
          category: 'ruangan',
          target: deletedRoom.name,
          details: `Menghapus ruangan ${deletedRoom.name} (${deletedRoom.code}) dari master data.`
        });
      } catch {}
    }
    return true;
  };

  // Upload new Thesis Repository Report (Submitted by Mahasiswa with status 'menunggu_review_kaprodi')
  const uploadThesisRepository = async (repoData) => {
    const newRepoItem = {
      id: `repo-${Date.now()}`,
      judul: repoData.judul,
      abstrak: repoData.abstrak,
      abstrak_en: repoData.abstrak_en || '',
      penulis_nama: currentUser?.nama || 'Aulia Azzahra',
      penulis_nim: currentUser?.nim || '09010182428002',
      prodi: currentUser?.prodi || 'D3 Manajemen Informatika',
      kelas: currentUser?.kelas || 'MI 5A',
      tahun_angkatan: repoData.tahun_angkatan || '2022',
      tahun_lulus: repoData.tahun_lulus || new Date().getFullYear().toString(),
      pembimbing_1: repoData.pembimbing_1,
      pembimbing_2: repoData.pembimbing_2,
      penguji_1: repoData.penguji_1 || 'Dr. Abdiansah, S.Kom., M.Cs.',
      penguji_2: repoData.penguji_2 || 'Anna Dwi Marjusalinah, S.Kom., M.Kom.',
      kata_kunci: Array.isArray(repoData.kata_kunci) ? repoData.kata_kunci : (repoData.kata_kunci || '').split(',').map(k => k.trim()).filter(Boolean),
      file_pdf_url: repoData.file_pdf_url,
      status: 'menunggu_review_kaprodi',
      catatan_kaprodi: '',
      created_at: new Date().toISOString()
    };

    setThesisRepositories(prev => {
      const updated = [newRepoItem, ...prev];
      try { localStorage.setItem('simta_thesis_repositories', JSON.stringify(updated)); } catch { }
      return updated;
    });

    if (isSupabaseConfigured && supabase) {
      try {
        const { error } = await supabase.from('thesis_repositories').insert([newRepoItem]);
        if (error) console.warn('Supabase repository insert warning:', error.message);
      } catch (err) {
        console.warn('Failed to insert repository to Supabase:', err);
      }
    }

    return newRepoItem;
  };

  // Review Repository Submission (Kaprodi ACC or Reject for Revision)
  const reviewRepositoryKaprodi = (repoId, status, catatan) => {
    setThesisRepositories(prev => {
      const updated = prev.map(r => {
        if (r.id === repoId) {
          return {
            ...r,
            status,
            catatan_kaprodi: catatan || r.catatan_kaprodi,
            approved_by_kaprodi: currentUser?.nama || 'Kaprodi',
            updated_at: new Date().toISOString()
          };
        }
        return r;
      });
      try { localStorage.setItem('simta_thesis_repositories', JSON.stringify(updated)); } catch { }
      return updated;
    });
  };

  // Publish Repository Submission to Public Archives (Admin Sarana / Admin Akademik)
  const publishRepositoryAdmin = (repoId) => {
    const repoItem = thesisRepositories.find(r => r.id === repoId);
    if (!repoItem) return;

    const publishedArchiveItem = {
      ...repoItem,
      status: 'dipublikasikan',
      published_by_admin: currentUser?.nama || 'Admin Sarana',
      published_at: new Date().toISOString()
    };

    // Update status in repositories list
    setThesisRepositories(prev => {
      const updated = prev.map(r => r.id === repoId ? publishedArchiveItem : r);
      try { localStorage.setItem('simta_thesis_repositories', JSON.stringify(updated)); } catch { }
      return updated;
    });

    // Push into public thesis Archives list
    setThesisArchives(prev => {
      const exists = prev.some(a => a.id === repoId || a.judul === repoItem.judul);
      if (exists) return prev;
      const updatedArchives = [publishedArchiveItem, ...prev];
      try { localStorage.setItem('simta_thesis_archives_v2', JSON.stringify(updatedArchives)); } catch { }
      return updatedArchives;
    });
  };

  // Add new repository archive document (manual or scraped)
  const addRepositoryArchive = (item) => {
    const newItem = {
      id: item.id || `arc-${Date.now()}`,
      no: item.no || (thesisArchives.length + 1),
      judul: item.judul || '',
      abstrak: item.abstrak || '',
      penulis_nama: item.penulis_nama || '',
      penulis_nim: item.penulis_nim || '',
      dosen_pa: item.dosen_pa || '',
      pembimbing_1: item.pembimbing_1 || '',
      pembimbing_2: item.pembimbing_2 || '',
      penguji_1: item.penguji_1 || '',
      penguji_2: item.penguji_2 || '',
      penguji_3: item.penguji_3 || '',
      prodi: item.prodi || 'D3 Manajemen Informatika',
      tahun_ta: String(item.tahun_ta || item.year || new Date().getFullYear()),
      tahun_lulus: String(item.tahun_lulus || item.tahun_ta || item.year || new Date().getFullYear()),
      tahun_angkatan: String(item.tahun_angkatan || ''),
      link_repo_unsri: item.link_repo_unsri || '',
      file_pdf_url: item.file_pdf_url || item.link_repo_unsri || '',
      keywords: item.keywords || '',
      status: item.status || 'dipublikasikan',
      created_at: item.created_at || new Date().toISOString()
    };
    setThesisArchives(prev => {
      const updated = [newItem, ...prev];
      try { localStorage.setItem('simta_thesis_archives_v2', JSON.stringify(updated)); } catch { }
      return updated;
    });
    return newItem;
  };

  const updateRepositoryArchive = (id, updatedFields) => {
    setThesisArchives(prev => {
      const updated = prev.map(item => item.id === id ? { ...item, ...updatedFields, updated_at: new Date().toISOString() } : item);
      try { localStorage.setItem('simta_thesis_archives_v2', JSON.stringify(updated)); } catch { }
      return updated;
    });
  };

  const deleteRepositoryArchive = (id) => {
    setThesisArchives(prev => {
      const updated = prev.filter(item => item.id !== id);
      try { localStorage.setItem('simta_thesis_archives_v2', JSON.stringify(updated)); } catch { }
      return updated;
    });
  };

  const batchImportRepositoryArchives = (items) => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    let importedCount = 0;
    setThesisArchives(prev => {
      const existingIds = new Set(prev.map(p => p.id));
      const existingLinks = new Set(prev.map(p => p.link_repo_unsri).filter(Boolean));
      const newValidItems = [];

      items.forEach((item, idx) => {
        const itemLink = item.link_repo_unsri || item.url || item.link || '';
        const itemId = item.id || `arc-scraped-${Date.now()}-${idx}`;
        if (item.id && existingIds.has(item.id)) return;
        if (itemLink && existingLinks.has(itemLink)) return;

        newValidItems.push({
          id: itemId,
          no: prev.length + newValidItems.length + 1,
          judul: item.judul || item.title || 'Tanpa Judul',
          abstrak: item.abstrak || item.abstract || '',
          penulis_nama: item.penulis_nama || item.author || item.nama || '',
          penulis_nim: item.penulis_nim || item.nim || '',
          dosen_pa: item.dosen_pa || item.pa || '',
          pembimbing_1: item.pembimbing_1 || item.pembimbing || item.advisor || '',
          pembimbing_2: item.pembimbing_2 || item.advisor_2 || '',
          penguji_1: item.penguji_1 || item.examiner_1 || '',
          penguji_2: item.penguji_2 || item.examiner_2 || '',
          penguji_3: item.penguji_3 || item.examiner_3 || '',
          prodi: item.prodi || item.department || 'D3 Manajemen Informatika',
          tahun_ta: String(item.tahun_ta || item.year || item.tahun || new Date().getFullYear()),
          tahun_lulus: String(item.tahun_lulus || item.tahun_ta || item.year || new Date().getFullYear()),
          tahun_angkatan: String(item.tahun_angkatan || ''),
          link_repo_unsri: itemLink,
          file_pdf_url: item.file_pdf_url || item.pdf_url || itemLink,
          keywords: item.keywords || item.kata_kunci || '',
          status: item.status || 'dipublikasikan',
          created_at: item.created_at || new Date().toISOString()
        });
        importedCount++;
      });

      const merged = [...newValidItems, ...prev];
      try { localStorage.setItem('simta_thesis_archives_v2', JSON.stringify(merged)); } catch { }
      return merged;
    });
    return importedCount;
  };


  const generateUUID = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  // Add new consultation / revision submission (Mahasiswa)
  const addConsultation = async (consData) => {
    // 1. Resolve student data
    const mhsNim = String(currentUser?.nim || consData.mhs_nim || '09010182428002').trim();
    const mhsNama = currentUser?.nama || consData.mhs_nama || 'Aulia Azzahra';
    const isPemb2 = String(consData.pembimbing || '').includes('2');
    const pembTag = isPemb2 ? 'Pembimbing 2' : 'Pembimbing 1';
    const pembimbingLabel = isPemb2 ? 'Dosen Pembimbing 2 (Pendamping)' : 'Dosen Pembimbing 1 (Utama)';

    // 2. Resolve assigned target lecturer for this student
    const assigned = (getStudentAdvisors && mhsNim) ? getStudentAdvisors(mhsNim) : null;
    const targetAdvisor = isPemb2 ? assigned?.dospem2 : assigned?.dospem1;

    let targetNip = consData.dosen_nip || targetAdvisor?.nip || '';
    let targetNama = consData.dosen_nama || targetAdvisor?.nama || '';

    if (!targetNip || !targetNama) {
      const matchAdv = (advisors && advisors.find(a => 
        (targetNama && a.nama === targetNama) || 
        (targetNip && a.nip === targetNip)
      )) || MOCK_ADVISORS.find(m => 
        (targetNama && m.nama === targetNama) || 
        (targetNip && m.nip === targetNip)
      );
      if (matchAdv) {
        if (!targetNip) targetNip = matchAdv.nip;
        if (!targetNama) targetNama = matchAdv.nama;
      }
    }

    if (!targetNama) {
      targetNama = isPemb2 ? 'M. Qurhanul Rizkie, Ph.D' : 'Dr. Abdiansah, S.Kom., M.Cs.';
    }
    if (!targetNip) {
      targetNip = isPemb2 ? '198712032022031006' : '198410012009121005';
    }

    const advisorAccount = (advisors && advisors.find(a => a.nip === targetNip)) ||
                          MOCK_USERS.find(u => u.nip === targetNip || u.nama === targetNama) ||
                          MOCK_ADVISORS.find(m => m.nip === targetNip);

    const targetProfileId = advisorAccount?.id || (targetNip ? `user-dosen-${targetNip}` : 'user-dosen');

    const newEntry = {
      id: generateUUID(),
      mhs_nim: mhsNim,
      mhs_nama: mhsNama,
      pembimbing: pembTag,
      dosen_nama: targetNama,
      dosen_nip: targetNip,
      metode: consData.metode || 'luring',
      tanggal: consData.tanggal || new Date().toISOString().split('T')[0],
      waktu: consData.waktu || '10:00',
      bab_topik: consData.bab_topik,
      catatan_mahasiswa: consData.catatan_mahasiswa,
      masukan_dosen: '',
      file_revisi_url: consData.file_revisi_url || '',
      status: 'menunggu_tanggapan',
      created_at: new Date().toISOString(),
      _localUpdatedAt: Date.now()
    };

    setConsultations(prev => {
      const updated = [newEntry, ...prev];
      consultationsRef.current = updated;
      try { localStorage.setItem('simta_consultations', JSON.stringify(updated)); } catch { }
      return updated;
    });

    // 3. Create real-time notification specifically for the relevant Dosen Pembimbing (Pembimbing 1 or 2)
    const notifTitle = 'Pengajuan Bimbingan Baru';
    const notifMessage = `Mahasiswa ${mhsNama} (${mhsNim}) mengajukan bimbingan baru ke ${pembimbingLabel}.`;

    const notifDosen = {
      id: `notif-entry-${Date.now()}-${newEntry.id}`,
      profile_id: targetProfileId,
      recipient_role: 'dosen',
      recipient_nip: targetNip,
      recipient_nama: targetNama,
      related_type: 'bimbingan_masuk',
      consultation_id: newEntry.id,
      status: 'menunggu_tanggapan',
      pembimbing: pembTag,
      dosen_nama: targetNama,
      dosen_nip: targetNip,
      mhs_nama: mhsNama,
      mhs_nim: mhsNim,
      bab_topik: consData.bab_topik || '',
      action_url: `/dosen/validasi?nim=${mhsNim}`,
      title: notifTitle,
      message: notifMessage,
      is_read: false,
      created_at: new Date().toISOString()
    };

    setNotifications(prev => {
      const next = [notifDosen, ...prev];
      try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch {}
      return next;
    });

    // Tunggu insert Supabase selesai lebih dulu agar saat dosen langsung merespon (termasuk saat spam),
    // baris konsultasi sudah benar-benar tersedia di database untuk di-UPDATE.
    if (isSupabaseConfigured && supabase) {
      const fullPayload = {
        id: newEntry.id,
        mhs_nim: newEntry.mhs_nim,
        mhs_nama: newEntry.mhs_nama,
        pembimbing: newEntry.pembimbing,
        dosen_nama: newEntry.dosen_nama,
        dosen_nip: newEntry.dosen_nip,
        metode: newEntry.metode,
        tanggal: newEntry.tanggal,
        waktu: newEntry.waktu,
        bab_topik: newEntry.bab_topik,
        catatan_mahasiswa: newEntry.catatan_mahasiswa,
        masukan_dosen: newEntry.masukan_dosen,
        file_revisi_url: newEntry.file_revisi_url,
        status: newEntry.status,
        created_at: newEntry.created_at
      };

      let insertErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          let { error } = await supabase.from('thesis_consultations').insert([fullPayload]);
          if (error && (error.code === '42703' || error.code === 'PGRST204' || String(error.message || '').includes('does not exist') || String(error.message || '').includes('Could not find'))) {
            const { dosen_nip, metode, ...minimalPayload } = fullPayload;
            const retry = await supabase.from('thesis_consultations').insert([minimalPayload]);
            error = retry.error;
          }
          insertErr = error;
          if (!insertErr) break;
        } catch (err) {
          insertErr = err;
        }
        if (attempt === 0) {
          await new Promise(r => setTimeout(r, 400));
        }
      }

      if (insertErr) {
        console.warn('Supabase consultation insert error:', insertErr.message || insertErr);
        // Rollback state lokal agar tidak menciptakan entri hantu yang tidak pernah masuk database
        setConsultations(prev => {
          const rolledBack = prev.filter(c => String(c.id) !== String(newEntry.id));
          consultationsRef.current = rolledBack;
          try { localStorage.setItem('simta_consultations', JSON.stringify(rolledBack)); } catch { }
          return rolledBack;
        });
        throw new Error('Gagal menyimpan sesi bimbingan ke server database. Silakan coba lagi.');
      }
    }

    // Broadcast in real-time across tabs and devices SETELAH database tersimpan
    broadcastBimbinganSubmission(newEntry, notifDosen);
    broadcastRealtimeNotification('BIMBINGAN_ENTRY_SUBMITTED', { consultation: newEntry, notif: notifDosen });

    return newEntry;
  };

  // Review consultation / feedback (Dosen / Kaprodi)
  const reviewConsultation = async (consultationId, status, feedbackNotes, jenisRevisi) => {
    const resolvedJenisRevisi = jenisRevisi || (
      status === 'disetujui' ? 'Disetujui' :
        status === 'ditolak' ? 'Ditolak' :
          status === 'perlu_revisi' ? 'Minor' : 'Minor'
    );

    // Format note with category tag so it survives Supabase storage even without a dedicated column
    let noteWithTag = feedbackNotes || '';
    if (resolvedJenisRevisi) {
      const cleanNote = noteWithTag.replace(/^\[(Revisi Mayor|Revisi Minor|Mayor|Minor|Menunggu|Diterima|Disetujui|Ditolak)\]\s*/i, '');
      const tagLabel = resolvedJenisRevisi === 'Mayor' ? 'Revisi Mayor' : resolvedJenisRevisi === 'Minor' ? 'Revisi Minor' : resolvedJenisRevisi;
      noteWithTag = `[${tagLabel}] ${cleanNote}`.trim();
    }

    // Bangun targetCons secara sinkron dari consultationsRef; state UI baru diperbarui
    // setelah database server benar-benar mengonfirmasi penyimpanan agar modal tidak
    // tampak "sudah tersimpan" saat request masih berlangsung atau gagal.
    const existingCons = (consultationsRef.current || []).find(c => String(c.id) === String(consultationId)) || null;
    const reviewedAtIso = new Date().toISOString();
    const touchedAtMs = Date.now();
    const targetCons = existingCons
      ? {
          ...existingCons,
          status: status,
          jenis_revisi: resolvedJenisRevisi,
          masukan_dosen: noteWithTag,
          reviewed_at: reviewedAtIso,
          _localUpdatedAt: touchedAtMs
        }
      : null;

    if (isSupabaseConfigured && supabase) {
      let reviewSyncErr = null;
      const isMissingColError = (errObj) =>
        Boolean(
          errObj &&
          (errObj.code === '42703' ||
            errObj.code === 'PGRST204' ||
            String(errObj.message || '').includes('does not exist') ||
            String(errObj.message || '').includes('Could not find'))
        );

      const fallbackUpsertRow = targetCons
        ? {
            id: targetCons.id,
            mhs_nim: String(targetCons.mhs_nim || ''),
            mhs_nama: targetCons.mhs_nama || '',
            pembimbing: targetCons.pembimbing || 'Pembimbing 1',
            dosen_nama: targetCons.dosen_nama || '',
            dosen_nip: targetCons.dosen_nip || '',
            metode: targetCons.metode || 'luring',
            tanggal: targetCons.tanggal || null,
            waktu: targetCons.waktu || '10:00',
            bab_topik: targetCons.bab_topik || '',
            catatan_mahasiswa: targetCons.catatan_mahasiswa || '',
            masukan_dosen: noteWithTag,
            jenis_revisi: resolvedJenisRevisi,
            file_revisi_url: targetCons.file_revisi_url || '',
            status: status,
            reviewed_at: reviewedAtIso,
            created_at: targetCons.created_at || reviewedAtIso
          }
        : null;

      try {
        let shouldRunLegacyFallback = typeof supabase.reviewConsultationDirect !== 'function';

        if (!shouldRunLegacyFallback) {
          // Prioritaskan endpoint khusus /review dengan payload ringkas agar tidak memicu WAF/retry-burst di /api/simta/query
          const directRes = await supabase.reviewConsultationDirect(consultationId, {
            status,
            jenis_revisi: resolvedJenisRevisi,
            masukan_dosen: noteWithTag,
            reviewed_at: reviewedAtIso,
          });

          if (!directRes?.error && Array.isArray(directRes?.data) && directRes.data.length > 0) {
            reviewSyncErr = null;
          } else if (!directRes?.error && Array.isArray(directRes?.data) && directRes.data.length === 0 && fallbackUpsertRow) {
            const upsertDirectRes = await supabase.reviewConsultationDirect(consultationId, {
              status,
              jenis_revisi: resolvedJenisRevisi,
              masukan_dosen: noteWithTag,
              reviewed_at: reviewedAtIso,
              fallback_row: fallbackUpsertRow,
            });
            if (!upsertDirectRes?.error && Array.isArray(upsertDirectRes?.data) && upsertDirectRes.data.length > 0) {
              reviewSyncErr = null;
            } else {
              reviewSyncErr = upsertDirectRes?.error || new Error('Baris konsultasi tidak ditemukan di database.');
            }
          } else if (directRes?.error?.status === 404 || directRes?.error?.status === 405) {
            shouldRunLegacyFallback = true;
          } else {
            reviewSyncErr = directRes?.error || new Error('Baris konsultasi tidak ditemukan di database.');
          }
        }

        if (shouldRunLegacyFallback) {
          // Fallback hanya dipakai bila endpoint khusus /review belum tersedia (404/405) atau mock client
          const fullUpdatePayload = {
            status: status,
            jenis_revisi: resolvedJenisRevisi,
            masukan_dosen: noteWithTag,
            reviewed_at: reviewedAtIso
          };
          let { data: updatedRows, error } = await supabase
            .from('thesis_consultations')
            .update(fullUpdatePayload)
            .eq('id', consultationId)
            .select('id');

          if (isMissingColError(error)) {
            const retryRes = await supabase
              .from('thesis_consultations')
              .update({ status: status, masukan_dosen: noteWithTag })
              .eq('id', consultationId)
              .select('id');
            updatedRows = retryRes.data;
            error = retryRes.error;
          }

          if (!error && Array.isArray(updatedRows) && updatedRows.length > 0) {
            reviewSyncErr = null;
          } else if (!error && fallbackUpsertRow) {
            let { error: upsertErr } = await supabase
              .from('thesis_consultations')
              .upsert([fallbackUpsertRow], { onConflict: 'id' });
            if (isMissingColError(upsertErr)) {
              const { dosen_nip, metode, jenis_revisi, reviewed_at, ...minimalUpsert } = fallbackUpsertRow;
              const minRes = await supabase.from('thesis_consultations').upsert([minimalUpsert], { onConflict: 'id' });
              upsertErr = minRes.error;
            }
            reviewSyncErr = upsertErr || null;
          } else {
            reviewSyncErr = error || new Error('Baris konsultasi tidak ditemukan di database.');
          }
        }
      } catch (err) {
        reviewSyncErr = err;
      }

      if (reviewSyncErr) {
        console.warn('Failed to review consultation in Supabase:', reviewSyncErr);
        const rawErrDetail = String(reviewSyncErr?.message || reviewSyncErr?.error_description || '').replace(/\s+/g, ' ').trim();
        const errStatusPrefix = reviewSyncErr?.status ? `HTTP ${reviewSyncErr.status}` : '';
        const detailText = [
          errStatusPrefix,
          rawErrDetail && (!errStatusPrefix || !rawErrDetail.startsWith(errStatusPrefix)) ? rawErrDetail : ''
        ]
          .filter(Boolean)
          .join(' - ')
          .slice(0, 140);
        throw new Error(
          detailText
            ? `Gagal menyimpan tanggapan ke database server (${detailText}). Silakan coba klik Simpan Tanggapan lagi.`
            : 'Gagal menyimpan tanggapan ke database server. Silakan coba klik Simpan Tanggapan lagi.'
        );
      }
    }

    setConsultations(prev => {
      const updated = prev.map(c => {
        if (String(c.id) === String(consultationId)) {
          return {
            ...c,
            status: status,
            jenis_revisi: resolvedJenisRevisi,
            masukan_dosen: noteWithTag,
            reviewed_at: reviewedAtIso,
            _localUpdatedAt: touchedAtMs
          };
        }
        return c;
      });
      consultationsRef.current = updated;
      try { localStorage.setItem('simta_consultations', JSON.stringify(updated)); } catch { }
      return updated;
    });

    if (targetCons) {
      const studentNim = String(targetCons.mhs_nim || '').trim();
      const studentUser = MOCK_USERS.find(u => u.nim === studentNim);
      const notifTitle = status === 'disetujui'
        ? 'Bimbingan Disetujui'
        : `Tanggapan Bimbingan: ${resolvedJenisRevisi === 'Ditolak' ? 'Ditolak' : `Revisi ${resolvedJenisRevisi}`}`;
      const cleanFeedback = feedbackNotes ? String(feedbackNotes).replace(/^\[.*?\]\s*/, '').trim() : '';
      const notifMessage = `${currentUser?.nama || targetCons.dosen_nama || 'Dosen Pembimbing'} memberi tanggapan bimbingan "${targetCons.bab_topik || 'Tugas Akhir'}": "${cleanFeedback || 'Silakan periksa catatan dan kartu bimbingan Anda.'}"`;

      const notif = {
        id: `notif-${Date.now()}-cons`,
        profile_id: studentUser?.id || studentNim || 'user-mhs-aulia',
        recipient_role: 'mahasiswa',
        recipient_nim: studentNim,
        recipient_nama: targetCons.mhs_nama || '',
        related_type: 'bimbingan_status',
        consultation_id: targetCons.id,
        status: status,
        jenis_revisi: resolvedJenisRevisi,
        dosen_nama: currentUser?.nama || targetCons.dosen_nama || 'Dosen Pembimbing',
        bab_topik: targetCons.bab_topik || '',
        title: notifTitle,
        message: notifMessage,
        is_read: false,
        created_at: new Date().toISOString()
      };
      setNotifications(prev => {
        const next = [notif, ...prev];
        try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch { }
        return next;
      });

      // Broadcast across tabs and devices (sekarang PASTI terpanggil karena targetCons sinkron)
      broadcastBimbinganResponse(targetCons, notif);
      broadcastRealtimeNotification('BIMBINGAN_STATUS_RESPONDED', { consultation: targetCons, notif });

      // If active user in this session is the student (or testing role in same browser)
      if (currentUser?.role === 'mahasiswa' && (!currentUser.nim || String(currentUser.nim).trim() === studentNim)) {
        triggerRealtimeAlert({
          id: `alert-${Date.now()}`,
          title: notifTitle,
          message: cleanFeedback || notifMessage,
          dosen_nama: currentUser?.nama || targetCons.dosen_nama || 'Dosen Pembimbing',
          status: status,
          jenis_revisi: resolvedJenisRevisi,
          bab_topik: targetCons.bab_topik || ''
        }, buildBimbinganStatusDedupKey(targetCons.id, status, resolvedJenisRevisi, targetCons.masukan_dosen));
      }
    }
  };

  // Update consultation note/details (Mahasiswa / Dosen)
  const updateConsultation = async (consultationId, updatedFields) => {
    const existingItem = (consultationsRef.current || []).find(c => String(c.id) === String(consultationId)) || null;
    const finalItem = existingItem ? { ...existingItem, ...updatedFields } : null;

    setConsultations(prev => {
      const updated = prev.map(c => {
        if (String(c.id) === String(consultationId)) {
          return {
            ...c,
            ...updatedFields
          };
        }
        return c;
      });
      consultationsRef.current = updated;
      try { localStorage.setItem('simta_consultations', JSON.stringify(updated)); } catch { }
      return updated;
    });

    // Broadcast update across tabs and devices in real-time
    if (finalItem) {
      try {
        broadcastBimbinganUpdate(finalItem);
      } catch { }
      try {
        broadcastRealtimeNotification('BIMBINGAN_ENTRY_UPDATED', { consultation: finalItem });
      } catch { }
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const allowedColumns = [
          'pembimbing',
          'dosen_nama',
          'dosen_nip',
          'metode',
          'tanggal',
          'waktu',
          'bab_topik',
          'catatan_mahasiswa',
          'masukan_dosen',
          'file_revisi_url',
          'status'
        ];
        const payload = {};
        for (const col of allowedColumns) {
          if (updatedFields[col] !== undefined) {
            payload[col] = updatedFields[col];
          }
        }

        let { error } = await supabase
          .from('thesis_consultations')
          .update(payload)
          .eq('id', consultationId);

        // Fallback if older schema is missing metode or dosen_nip
        if (error && (error.code === '42703' || error.code === 'PGRST204' || String(error.message || '').includes('does not exist') || String(error.message || '').includes('Could not find'))) {
          const { dosen_nip, metode, ...minimalPayload } = payload;
          const retry = await supabase
            .from('thesis_consultations')
            .update(minimalPayload)
            .eq('id', consultationId);
          error = retry.error;
        }

        if (error) {
          console.warn('Supabase consultation update warning:', error.message);
        }
      } catch (err) {
        console.warn('Failed to update consultation in Supabase:', err);
      }
    }

    return finalItem;
  };


  // Real database profiles from Supabase
  const [dbProfiles, setDbProfiles] = useState([]);
  const [accountsVersion, setAccountsVersion] = useState(0);

  // In-memory caches for heavy account aggregation to ensure ultra-fast dashboard loads
  const mhsAccountsCacheRef = useRef(null);
  const dosenAccountsCacheRef = useRef(null);

  useEffect(() => {
    mhsAccountsCacheRef.current = null;
  }, [studentAdvisors, dbProfiles]);

  useEffect(() => {
    dosenAccountsCacheRef.current = null;
  }, [advisors, dbProfiles]);

  // ── MANAJEMEN AKUN (ADMIN SIMTA) ──────────────────────────────────────────

  const DELETED_STUDENTS_KEY = 'simta_deleted_students';

  const getDeletedStudentKeys = () => {
    try {
      const raw = localStorage.getItem(DELETED_STUDENTS_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return new Set(Array.isArray(parsed) ? parsed.map(v => String(v).trim().toLowerCase()) : []);
    } catch {
      return new Set();
    }
  };

  const isStudentDeleted = (record) => {
    if (!record) return false;
    const deleted = getDeletedStudentKeys();
    if (deleted.size === 0) return false;
    const keys = [record.id, record.nim, record.nip, record.email].filter(Boolean).map(v => String(v).trim().toLowerCase());
    return keys.some(k => deleted.has(k));
  };

  // Get all Mahasiswa accounts combining Supabase profiles, student_advisors, and local registry
  const getAllMahasiswaAccounts = () => {
    if (mhsAccountsCacheRef.current) {
      return mhsAccountsCacheRef.current;
    }
    try {
      const localReg = getRegisteredUsers().filter(u => u && u.role === 'mahasiswa');
      const mockMhs = MOCK_USERS.filter(u => u && u.role === 'mahasiswa');
      const remoteProfiles = Array.isArray(dbProfiles) ? dbProfiles.filter(p => p && p.role === 'mahasiswa') : [];

      const accountMap = new Map();

      // 1. Seed from Supabase student_advisors (223 official student records)
      if (Array.isArray(studentAdvisors)) {
        studentAdvisors.forEach(sa => {
          if (!sa) return;
          const nim = String(sa.student_nim || '').trim();
          if (nim) {
            accountMap.set(nim, {
              id: `mhs-${nim}`,
              nim: nim,
              nip: nim,
              nama: sa.student_nama || 'Mahasiswa SIMTA',
              email: `${nim}@student.unsri.ac.id`,
              no_hp: sa.no_hp || '-',
              prodi: sa.prodi || 'D3 Manajemen Informatika',
              kelas: sa.kelas || 'MI 5A',
              role: 'mahasiswa',
              status: sa.status || 'nonaktif',
              is_activated: Boolean(sa.is_activated),
              password_changed: Boolean(sa.password_changed),
              judul_ta: sa.judul_ta || '',
              created_at: sa.created_at || '2026-09-01T08:00:00.000Z'
            });
          }
        });
      }

      // 2. Merge mock mahasiswa
      mockMhs.forEach(u => {
        if (!u) return;
        const nim = String(u.nim || '').trim();
        if (nim) {
          const existing = accountMap.get(nim);
          accountMap.set(nim, {
            id: u.id || existing?.id || `mhs-${nim}`,
            nim: nim,
            nip: nim,
            nama: u.nama || existing?.nama || 'Mahasiswa',
            email: u.email || existing?.email || `${nim}@student.unsri.ac.id`,
            no_hp: u.no_hp || existing?.no_hp || '-',
            prodi: u.prodi || existing?.prodi || 'D3 Manajemen Informatika',
            kelas: u.kelas || existing?.kelas || 'MI 5A',
            role: 'mahasiswa',
            status: u.status || existing?.status || 'aktif',
            created_at: u.created_at || existing?.created_at || '2026-09-01T08:00:00.000Z'
          });
        }
      });

      // 3. Merge Supabase profiles
      remoteProfiles.forEach(p => {
        if (!p) return;
        const nim = String(p.nim || p.nip || '').trim();
        if (nim) {
          const existing = accountMap.get(nim);
          const profileStatus = normalizeStudentAccountStatus(p.status);
          accountMap.set(nim, {
            id: p.id || existing?.id || `mhs-${nim}`,
            nim: nim,
            nip: nim,
            nama: p.nama || existing?.nama || 'Mahasiswa',
            email: p.email || existing?.email || `${nim}@student.unsri.ac.id`,
            no_hp: p.no_hp || existing?.no_hp || '-',
            prodi: p.prodi || existing?.prodi || 'D3 Manajemen Informatika',
            kelas: p.kelas || existing?.kelas || 'MI 5A',
            role: 'mahasiswa',
            status: profileStatus || existing?.status || 'aktif',
            status_manual: existing?.status_manual === true,
            created_at: p.created_at || existing?.created_at || new Date().toISOString()
          });
        }
      });

      // 4. Merge local storage registered users
      localReg.forEach(u => {
        if (!u) return;
        const nim = String(u.nim || u.nip || '').trim();
        if (nim) {
          const existing = accountMap.get(nim);
          const uStatus = normalizeStudentAccountStatus(u.status);
          accountMap.set(nim, {
            id: u.id || existing?.id || `mhs-${nim}`,
            nim: nim,
            nip: nim,
            nama: u.nama || existing?.nama || 'Mahasiswa',
            email: u.email || existing?.email || `${nim}@student.unsri.ac.id`,
            no_hp: u.no_hp || existing?.no_hp || '-',
            prodi: u.prodi || existing?.prodi || 'D3 Manajemen Informatika',
            kelas: u.kelas || existing?.kelas || 'MI 5A',
            role: 'mahasiswa',
            status: uStatus || existing?.status || 'aktif',
            is_profile_completed: u.is_profile_completed === true || existing?.is_profile_completed === true,
            status_manual: u.status_manual === true || (existing?.status_manual === true && !uStatus),
            created_at: u.created_at || existing?.created_at || new Date().toISOString()
          });
        }
      });

      // 5. Merge verified student credentials from Supabase / local cache (highest priority for no_hp, status & verification)
      accountMap.forEach((existing, nim) => {
        const cred = getCachedStudentCredential(nim);
        const normalizedExistingKelas = normalizeStudentAngkatan(existing.kelas);
        const isCredActivated = Boolean(cred && (cred.hasPassword === true || cred.isProfileCompleted === true));
        const isExplicitlyActivated = Boolean(existing.is_activated === true || existing.password_changed === true);

        const credStatus = normalizeStudentAccountStatus(cred?.accountStatus ?? cred?.status);
        const existingStatus = normalizeStudentAccountStatus(existing.status) || 'nonaktif';

        let finalStatus = existingStatus;
        const finalStatusManual = Boolean(cred?.statusManual ?? existing.status_manual);

        if (cred && cred.statusManual === true && credStatus) {
          finalStatus = credStatus;
        } else if (credStatus === 'lulus') {
          finalStatus = 'lulus';
        } else if (existing.status_manual === true && existingStatus) {
          finalStatus = existingStatus;
        } else if (existingStatus === 'lulus') {
          finalStatus = 'lulus';
        } else if (existingStatus === 'cuti' || existingStatus === 'ditangguhkan' || credStatus === 'cuti' || credStatus === 'ditangguhkan') {
          finalStatus = (credStatus === 'cuti' || credStatus === 'ditangguhkan') ? credStatus : existingStatus;
        } else if (isCredActivated || isExplicitlyActivated || credStatus === 'aktif') {
          finalStatus = 'aktif';
        } else if (credStatus) {
          finalStatus = credStatus;
        } else if (existingStatus === 'nonaktif') {
          finalStatus = 'nonaktif';
        }

        if (cred) {
          const verifiedPhone = (cred.noHp && isValidNonDummyPhone(cred.noHp)) ? cred.noHp : ((cred.no_hp && isValidNonDummyPhone(cred.no_hp)) ? cred.no_hp : '');
          const verifiedKelas = normalizeStudentAngkatan(cred.kelas) || normalizedExistingKelas;
          const candidatePhone = verifiedPhone || (isValidNonDummyPhone(existing.no_hp) ? existing.no_hp : '');
          accountMap.set(nim, {
            ...existing,
            status: finalStatus,
            status_manual: finalStatusManual,
            is_activated: finalStatus === 'aktif' || isCredActivated || isExplicitlyActivated,
            password_changed: isCredActivated || isExplicitlyActivated,
            nama: cred.nama || existing.nama,
            no_hp: candidatePhone || (cred.isProfileCompleted === false ? '-' : existing.no_hp),
            kelas: verifiedKelas,
            prodi: cred.prodi || existing.prodi,
            is_profile_completed: cred.isProfileCompleted === true || Boolean(candidatePhone)
          });
        } else {
          accountMap.set(nim, {
            ...existing,
            status: finalStatus,
            status_manual: finalStatusManual,
            is_activated: finalStatus === 'aktif' || isExplicitlyActivated,
            password_changed: isExplicitlyActivated,
            ...(normalizedExistingKelas !== existing.kelas ? { kelas: normalizedExistingKelas } : {})
          });
        }
      });

      const result = Array.from(accountMap.values()).filter(account => !isStudentDeleted(account));
      mhsAccountsCacheRef.current = result;
      return result;
    } catch (err) {
      console.warn('getAllMahasiswaAccounts fallback:', err);
      return [];
    }
  };

  // Get all Dosen accounts combining Supabase advisors, profiles, and mock dataset
  const getAllDosenAccounts = () => {
    if (dosenAccountsCacheRef.current) {
      return dosenAccountsCacheRef.current;
    }
    try {
      const mockDosen = MOCK_USERS.filter(u => u && (u.role === 'dosen' || u.role === 'kaprodi'));
      const remoteDosenProfiles = Array.isArray(dbProfiles) ? dbProfiles.filter(p => p && (p.role === 'dosen' || p.role === 'kaprodi')) : [];
      const accountMap = new Map();

      // 1. Seed from Supabase advisors (12 active lecturers in DB)
      if (Array.isArray(advisors)) {
        advisors.forEach(adv => {
          if (!adv) return;
          const nip = String(adv.nip || '').trim();
          if (nip) {
            accountMap.set(nip, {
              id: adv.id || `adv-${nip}`,
              nip: nip,
              nim: nip,
              nama: adv.nama || 'Dosen Pembimbing',
              email: adv.email || `${nip}@unsri.ac.id`,
              no_hp: adv.no_hp || '-',
              prodi: adv.prodi || 'D3 Manajemen Informatika',
              jabatan_fungsional: adv.jabatan_fungsional || 'Asisten Ahli',
              keahlian: Array.isArray(adv.keahlian) ? adv.keahlian : (adv.keahlian || '').split(',').map(s => s.trim()).filter(Boolean),
              kuota_dospem1: Number(adv.kuota_dospem1) || 8,
              kuota_dospem2: Number(adv.kuota_dospem2) || 8,
              role: nip === '198410012009121005' ? 'kaprodi' : 'dosen',
              status: adv.status || 'aktif',
              created_at: adv.created_at || '2026-09-01T08:00:00.000Z'
            });
          }
        });
      }

      // 2. Merge mock lecturers
      mockDosen.forEach(u => {
        if (!u) return;
        const nip = String(u.nip || u.nim || '').trim();
        if (nip) {
          const existing = accountMap.get(nip);
          accountMap.set(nip, {
            id: u.id || existing?.id || `adv-${nip}`,
            nip: nip,
            nim: nip,
            nama: u.nama || existing?.nama || 'Dosen',
            email: u.email || existing?.email || `${nip}@unsri.ac.id`,
            no_hp: u.no_hp || existing?.no_hp || '-',
            prodi: u.prodi || existing?.prodi || 'D3 Manajemen Informatika',
            jabatan_fungsional: u.jabatan_fungsional || existing?.jabatan_fungsional || 'Asisten Ahli',
            keahlian: existing?.keahlian || ['Sistem Informasi', 'Rekayasa Perangkat Lunak'],
            kuota_dospem1: existing?.kuota_dospem1 || 8,
            kuota_dospem2: existing?.kuota_dospem2 || 8,
            role: u.role || existing?.role || 'dosen',
            status: u.status || existing?.status || 'aktif',
            created_at: u.created_at || existing?.created_at || '2026-09-01T08:00:00.000Z'
          });
        }
      });

      // 3. Merge Supabase profiles with role dosen / kaprodi
      remoteDosenProfiles.forEach(p => {
        if (!p) return;
        const nip = String(p.nip || p.nim || '').trim();
        if (nip) {
          const existing = accountMap.get(nip);
          accountMap.set(nip, {
            id: p.id || existing?.id || `adv-${nip}`,
            nip: nip,
            nim: nip,
            nama: p.nama || existing?.nama || 'Dosen',
            email: p.email || existing?.email || `${nip}@unsri.ac.id`,
            no_hp: p.no_hp || existing?.no_hp || '-',
            prodi: p.prodi || existing?.prodi || 'D3 Manajemen Informatika',
            jabatan_fungsional: p.jabatan_fungsional || existing?.jabatan_fungsional || 'Asisten Ahli',
            keahlian: existing?.keahlian || ['Sistem Informasi'],
            kuota_dospem1: existing?.kuota_dospem1 || 8,
            kuota_dospem2: existing?.kuota_dospem2 || 8,
            role: p.role || existing?.role || 'dosen',
            status: p.status || existing?.status || 'aktif',
            created_at: p.created_at || existing?.created_at || new Date().toISOString()
          });
        }
      });

      const result = Array.from(accountMap.values()).filter(d => {
        if (!d) return false;
        const nip = String(d.nip || d.nim || '');
        const nama = String(d.nama || '').toLowerCase();
        const id = String(d.id || '');
        return (
          id !== 'user-kaprodi-hendra' &&
          id !== '5ccb09e6-7a1e-4ada-8b08-5df0d406bd40' &&
          nip !== '197805122005011002' &&
          !nama.includes('hendra kusuma') &&
          !nama.includes('indra') &&
          !nama.includes('budi dosen') &&
          !nama.includes('ahmad zaki') &&
          !nama.includes('ahmad dahlan')
        );
      });

      // Strict Deduplication: eliminate any duplicate dosen entries by normalized NIP, email, or name
      const seenNip = new Set();
      const seenEmail = new Set();
      const seenNama = new Set();
      const uniqueDosen = [];

      for (const d of result) {
        const cleanNip = String(d.nip || d.nim || '').replace(/[^0-9]/g, '');
        const cleanEmail = String(d.email || '').trim().toLowerCase();
        const cleanNama = String(d.nama || '')
          .toLowerCase()
          .replace(/^(dr\.|ir\.|prof\.|drs\.)\s*/g, '')
          .replace(/,\s*(s\.kom|m\.cs|m\.kom|ph\.d|m\.t|m\.sc).*$/g, '')
          .replace(/[^a-z0-9]/g, '');

        if (cleanNip && seenNip.has(cleanNip)) continue;
        if (cleanEmail && cleanEmail !== 'dosen@unsri.ac.id' && seenEmail.has(cleanEmail)) continue;
        if (cleanNama && cleanNama.length > 4 && seenNama.has(cleanNama)) continue;

        if (cleanNip) seenNip.add(cleanNip);
        if (cleanEmail && cleanEmail !== 'dosen@unsri.ac.id') seenEmail.add(cleanEmail);
        if (cleanNama && cleanNama.length > 4) seenNama.add(cleanNama);

        uniqueDosen.push(d);
      }

      dosenAccountsCacheRef.current = uniqueDosen;
      return uniqueDosen;
    } catch (err) {
      console.warn('getAllDosenAccounts fallback:', err);
      return [];
    }
  };

  // Add Mahasiswa Account (Admin / Kaprodi SIMTA)
  const addMahasiswaAccount = async (accountData) => {
    const cleanNim = String(accountData.nim || '').trim();
    const cleanEmail = (accountData.email || `${cleanNim}@student.unsri.ac.id`).toLowerCase().trim();
    const hasCustomPassword = Boolean(accountData.password && accountData.password !== cleanNim);
    const explicitStatus = normalizeStudentAccountStatus(accountData.status);
    const initialStatus = explicitStatus || (hasCustomPassword ? 'aktif' : 'nonaktif');
    const passToUse = accountData.password || cleanNim;
    const passHashVal = await sha256(passToUse);

    const newStudent = {
      id: `user-mhs-${cleanNim}`,
      nim: cleanNim,
      nip: cleanNim,
      nama: (accountData.nama || '').trim(),
      email: cleanEmail,
      no_hp: (accountData.no_hp || '').trim(),
      prodi: accountData.prodi || 'D3 Manajemen Informatika',
      kelas: accountData.kelas || 'MI 5A',
      role: 'mahasiswa',
      status: initialStatus,
      status_manual: Boolean(explicitStatus),
      is_activated: hasCustomPassword || initialStatus === 'aktif',
      password_changed: hasCustomPassword,
      requires_password_change: !hasCustomPassword,
      password: passToUse,
      password_hash: passHashVal,
      created_at: new Date().toISOString()
    };

    saveRegisteredUser(newStudent);

    // Update local state
    setDbProfiles(prev => [newStudent, ...prev]);

    if (isSupabaseConfigured && supabase) {
      try {
        const { status, status_manual, password, password_hash, ...supabasePayload } = newStudent;
        await supabase.from('profiles').upsert(supabasePayload, { onConflict: 'id' });
      } catch (e) {
        console.warn('Supabase profile upsert error:', e);
      }
    }

    // Catat kredensial awal & status akun baru di Supabase admin_cms.
    if (cleanNim) {
      if (hasCustomPassword) {
        const saved = await saveStudentCredential({
          nim: cleanNim,
          password: newStudent.password,
          isProfileCompleted: true,
          nama: newStudent.nama,
          email: newStudent.email,
          noHp: newStudent.no_hp,
          kelas: newStudent.kelas,
          prodi: newStudent.prodi,
          accountStatus: initialStatus,
          statusManual: Boolean(explicitStatus)
        });
        if (!saved.success) {
          console.warn('Gagal menyimpan kredensial akun mahasiswa baru:', saved.message);
        }
      } else {
        await saveStudentCredential({
          nim: cleanNim,
          isProfileCompleted: false,
          nama: newStudent.nama,
          email: newStudent.email,
          noHp: newStudent.no_hp,
          kelas: newStudent.kelas,
          prodi: newStudent.prodi,
          accountStatus: initialStatus,
          statusManual: Boolean(explicitStatus)
        });
      }
    }

    logSystemActivity({
      action: 'Tambah Akun Mahasiswa',
      actor: currentUserRef.current?.nama || 'Administrator SIMTA',
      role: 'admin',
      target: `${newStudent.nama} (${cleanNim})`,
      keterangan: `Akun mahasiswa baru berhasil ditambahkan dengan kata sandi awal NIM.`,
      kategori: 'Master Data',
      status: 'sukses'
    });

    if (mhsAccountsCacheRef?.current) {
      mhsAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);
    return newStudent;
  };

  // Batch Import Mahasiswa (Admin SIMTA)
  const batchImportMahasiswa = async (records, options = { handleDuplicates: 'skip' }) => {
    if (!Array.isArray(records) || records.length === 0) {
      return { total: 0, imported: 0, updated: 0, skipped: 0, failed: 0, errors: [] };
    }

    const currentUsers = getRegisteredUsers();
    const existingAccounts = getAllMahasiswaAccounts();
    const existingNims = new Set(existingAccounts.map(m => String(m.nim || '').trim()));
    const seenFileNims = new Set();

    const newUsers = [];
    const updatedUsers = [];
    const errors = [];
    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const cleanNim = String(rec.nim || '').trim();
      const cleanNama = (rec.nama || '').trim();

      if (!cleanNim) {
        errors.push({ row: i + 1, identifier: '-', nama: cleanNama || '-', reason: 'NIM kosong / tidak valid' });
        continue;
      }
      if (!cleanNama) {
        errors.push({ row: i + 1, identifier: cleanNim, nama: '-', reason: 'Nama mahasiswa tidak boleh kosong' });
        continue;
      }

      if (seenFileNims.has(cleanNim)) {
        errors.push({ row: i + 1, identifier: cleanNim, nama: cleanNama, reason: 'NIM duplikat di dalam berkas impor' });
        continue;
      }
      seenFileNims.add(cleanNim);

      const emailToUse = (rec.email || `${cleanNim}@student.unsri.ac.id`).toLowerCase().trim();
      const explicitImportStatus = normalizeStudentAccountStatus(rec.status);
      const importStatus = explicitImportStatus || 'nonaktif';
      const studentObj = {
        id: `user-mhs-${cleanNim}`,
        nim: cleanNim,
        nip: cleanNim,
        nama: cleanNama,
        email: emailToUse,
        no_hp: (rec.no_hp || '-').trim(),
        prodi: rec.prodi || 'D3 Manajemen Informatika',
        kelas: rec.kelas || 'MI 5A',
        role: 'mahasiswa',
        status: importStatus,
        status_manual: Boolean(explicitImportStatus),
        is_activated: importStatus === 'aktif',
        password_changed: false,
        password: rec.password || cleanNim,
        created_at: new Date().toISOString()
      };

      const isExisting = existingNims.has(cleanNim);

      if (isExisting) {
        if (options.handleDuplicates === 'update') {
          updatedUsers.push(studentObj);
          updatedCount++;
        } else {
          skippedCount++;
          errors.push({ row: i + 1, identifier: cleanNim, nama: cleanNama, reason: 'NIM sudah terdaftar di sistem (dilewati)' });
        }
      } else {
        newUsers.push(studentObj);
        existingNims.add(cleanNim);
        importedCount++;
      }

      // Automatically link pembimbing 1 and 2 if specified in import
      const d1Nip = String(rec.dospem1_nip || '').trim();
      const d2Nip = String(rec.dospem2_nip || '').trim();
      if (d1Nip || d2Nip) {
        try {
          assignStudentAdvisors(cleanNim, d1Nip, d2Nip, cleanNama, '');
        } catch (e) {
          console.warn('Failed to assign advisors during batch import:', e);
        }
      }
    }

    // 1. Update localStorage simta_registered_users
    let mergedUsers = [...currentUsers];
    if (updatedUsers.length > 0) {
      const updateMap = new Map(updatedUsers.map(u => [u.nim, u]));
      mergedUsers = mergedUsers.map(u => {
        if (u.nim && updateMap.has(u.nim)) {
          return { ...u, ...updateMap.get(u.nim), updated_at: new Date().toISOString() };
        }
        return u;
      });
    }
    if (newUsers.length > 0) {
      mergedUsers = [...newUsers, ...mergedUsers];
    }
    try {
      localStorage.setItem('simta_registered_users', JSON.stringify(mergedUsers));
    } catch (e) {
      console.warn('Failed to save imported users to localStorage:', e);
    }

    // 2. Update reactive profiles state
    setDbProfiles(prev => {
      const updateMap = new Map([...newUsers, ...updatedUsers].map(u => [u.nim, u]));
      const existing = prev.filter(p => !updateMap.has(p.nim));
      return [...newUsers, ...updatedUsers, ...existing];
    });

    // 3. Sync to Supabase if configured
    if (isSupabaseConfigured && supabase) {
      const allToUpsert = [...newUsers, ...updatedUsers].map(u => {
        const { status, status_manual, password, ...supabasePayload } = u;
        return supabasePayload;
      });
      if (allToUpsert.length > 0) {
        try {
          await supabase.from('profiles').upsert(allToUpsert, { onConflict: 'id' });
        } catch (err) {
          console.warn('Supabase batch upsert student error:', err);
        }
      }

      const metaRows = [...newUsers, ...updatedUsers].map(u => ({
        id: `student-profile-${u.nim}`,
        judul: u.nim,
        kategori: 'student_profile_meta',
        isi: JSON.stringify({
          nim: u.nim,
          nama: u.nama,
          email: u.email,
          noHp: u.no_hp && u.no_hp !== '-' ? u.no_hp : null,
          no_hp: u.no_hp && u.no_hp !== '-' ? u.no_hp : null,
          kelas: u.kelas,
          prodi: u.prodi,
          status: u.status,
          accountStatus: u.status,
          statusManual: Boolean(u.status_manual),
          isProfileCompleted: Boolean(u.no_hp && u.no_hp !== '-'),
          updated_at: new Date().toISOString(),
        }),
        status: u.status || 'aktif',
        penulis: 'Batch Import Sync',
        updated_at: new Date().toISOString(),
      }));
      if (metaRows.length > 0) {
        try {
          hydrateStudentProfileMeta(metaRows);
          await supabase.from('admin_cms').upsert(metaRows, { onConflict: 'id' });
        } catch (metaErr) {
          console.warn('Supabase batch student metadata upsert warning:', metaErr);
        }
      }
    }

    if (mhsAccountsCacheRef?.current) {
      mhsAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);
    return {
      total: records.length,
      imported: importedCount,
      updated: updatedCount,
      skipped: skippedCount,
      failed: errors.filter(e => !e.reason.includes('(dilewati)')).length,
      errors
    };
  };

  // Update Mahasiswa Account (Admin & Kaprodi SIMTA)
  const updateMahasiswaAccount = async (idOrNim, updatedFields = {}) => {
    const cleanKey = String(idOrNim || '').trim();
    const rawNimCandidate = updatedFields?.nim || cleanKey;
    const strippedCandidate = String(rawNimCandidate).replace(/^(?:user-)?mhs-/i, '');
    const targetNim = normalizeNim(strippedCandidate) || strippedCandidate.trim();
    const fieldsToApply = { ...updatedFields };
    if (targetNim && !fieldsToApply.nim) {
      fieldsToApply.nim = targetNim;
    }

    let canonicalStatus = null;
    if (typeof updatedFields.status === 'string') {
      canonicalStatus = normalizeStudentAccountStatus(updatedFields.status) || 'nonaktif';
      fieldsToApply.status = canonicalStatus;
      fieldsToApply.status_manual = true;
      if (canonicalStatus === 'aktif') {
        fieldsToApply.is_activated = true;
        fieldsToApply.password_changed = true;
      } else if (canonicalStatus === 'nonaktif' || canonicalStatus === 'cuti' || canonicalStatus === 'ditangguhkan') {
        fieldsToApply.is_activated = false;
      }
    }

    const matchesStudentRecord = (record) => {
      if (!record) return false;
      if (record.id === cleanKey || record.nim === cleanKey || record.email === cleanKey) return true;
      if (!targetNim) return false;
      return (
        normalizeNim(record.nim) === targetNim ||
        normalizeNim(record.nip) === targetNim ||
        record.id === `mhs-${targetNim}` ||
        record.id === `user-mhs-${targetNim}`
      );
    };

    // 1. Update local storage registry
    try {
      const users = getRegisteredUsers();
      const idx = users.findIndex(matchesStudentRecord);
      if (idx >= 0) {
        users[idx] = {
          ...users[idx],
          role: users[idx].role || 'mahasiswa',
          ...(targetNim ? { nim: targetNim, nip: targetNim } : {}),
          ...fieldsToApply,
          updated_at: new Date().toISOString()
        };
        localStorage.setItem('simta_registered_users', JSON.stringify(users));
      } else {
        const canonicalId = targetNim ? `user-mhs-${targetNim}` : cleanKey;
        users.unshift({
          id: canonicalId,
          nim: targetNim || cleanKey,
          nip: targetNim || cleanKey,
          role: 'mahasiswa',
          ...fieldsToApply,
          updated_at: new Date().toISOString()
        });
        localStorage.setItem('simta_registered_users', JSON.stringify(users));
      }
    } catch (e) { }

    // 2. Update reactive profiles state
    setDbProfiles(prev => {
      const exists = prev.some(matchesStudentRecord);
      if (exists) {
        return prev.map(p => matchesStudentRecord(p) ? { ...p, ...(targetNim ? { nim: targetNim, nip: targetNim } : {}), ...fieldsToApply } : p);
      }
      const canonicalId = targetNim ? `user-mhs-${targetNim}` : cleanKey;
      return [{ id: canonicalId, nim: targetNim || cleanKey, nip: targetNim || cleanKey, role: 'mahasiswa', ...fieldsToApply }, ...prev];
    });

    // 2b. Sync reactive studentAdvisors state (nama, no_hp, kelas, prodi, status)
    if (targetNim) {
      setStudentAdvisors(prev => {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        let hasChange = false;
        const next = prev.map(sa => {
          if (normalizeNim(sa.student_nim) !== targetNim) return sa;
          hasChange = true;
          return {
            ...sa,
            ...(fieldsToApply.nama ? { student_nama: fieldsToApply.nama } : {}),
            ...(fieldsToApply.no_hp ? { no_hp: fieldsToApply.no_hp } : {}),
            ...(fieldsToApply.kelas ? { kelas: fieldsToApply.kelas } : {}),
            ...(fieldsToApply.prodi ? { prodi: fieldsToApply.prodi } : {}),
            ...(canonicalStatus ? { status: canonicalStatus } : {}),
            ...(fieldsToApply.is_activated !== undefined ? { is_activated: fieldsToApply.is_activated } : {}),
          };
        });
        if (hasChange) {
          try { localStorage.setItem('simta_student_advisors', JSON.stringify(next)); } catch {}
          return next;
        }
        return prev;
      });
    }

    // 3. Persist status & profile metadata ke Supabase (admin_cms + profiles + thesis_titles bila perlu)
    if (targetNim) {
      try {
        await saveStudentCredential({
          nim: targetNim,
          nama: fieldsToApply.nama,
          email: fieldsToApply.email,
          noHp: fieldsToApply.no_hp,
          kelas: fieldsToApply.kelas,
          prodi: fieldsToApply.prodi,
          ...(canonicalStatus ? { accountStatus: canonicalStatus, statusManual: true } : {}),
        });
      } catch (credErr) {
        console.warn('Supabase student metadata status sync warning:', credErr);
      }

      if (canonicalStatus) {
        const nextGradStatus = canonicalStatus === 'lulus' ? 'lulus' : 'aktif_proses';
        const currentTitles = Array.isArray(thesisTitlesRef.current) ? thesisTitlesRef.current : [];
        const hasTitle = currentTitles.some(t => normalizeNim(t?.mhs_nim) === targetNim);
        if (hasTitle) {
          const updatedTitlesToPersist = [];
          setThesisTitles(prev => {
            const next = prev.map(t => {
              if (normalizeNim(t?.mhs_nim) === targetNim && t.status_kelulusan !== nextGradStatus) {
                const patched = { ...t, status_kelulusan: nextGradStatus, updated_at: new Date().toISOString() };
                updatedTitlesToPersist.push(patched);
                return patched;
              }
              return t;
            });
            if (updatedTitlesToPersist.length > 0) {
              thesisTitlesRef.current = next;
              try { localStorage.setItem('simta_thesis_titles', JSON.stringify(next)); } catch {}
              return next;
            }
            return prev;
          });
          updatedTitlesToPersist.forEach(t => persistThesisTitle(t));
        }
      }
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const { status, password, status_manual, is_activated, password_changed, ...supabasePayload } = fieldsToApply;
        if (Object.keys(supabasePayload).length > 0) {
          const orFilter = targetNim ? `id.eq.${cleanKey},nim.eq.${targetNim},nip.eq.${targetNim}` : `id.eq.${cleanKey},nim.eq.${cleanKey}`;
          await supabase.from('profiles').update(supabasePayload).or(orFilter);
        }
      } catch (err) {
        console.warn('Supabase update student profile error:', err);
      }
    }

    if (mhsAccountsCacheRef?.current) {
      mhsAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);
  };

  // Delete Mahasiswa Account (Admin SIMTA)
  const deleteMahasiswaAccount = async (idOrNimOrStudent) => {
    let cleanKey = '';
    const studentKeys = new Set();

    if (typeof idOrNimOrStudent === 'object' && idOrNimOrStudent !== null) {
      if (idOrNimOrStudent.id) studentKeys.add(String(idOrNimOrStudent.id).trim());
      if (idOrNimOrStudent.nim) studentKeys.add(String(idOrNimOrStudent.nim).trim());
      if (idOrNimOrStudent.nip) studentKeys.add(String(idOrNimOrStudent.nip).trim());
      if (idOrNimOrStudent.student_nim) studentKeys.add(String(idOrNimOrStudent.student_nim).trim());
      if (idOrNimOrStudent.email) studentKeys.add(String(idOrNimOrStudent.email).trim());
      cleanKey = String(idOrNimOrStudent.id || idOrNimOrStudent.nim || '').trim();
    } else {
      cleanKey = String(idOrNimOrStudent ?? '').trim();
      if (cleanKey) {
        studentKeys.add(cleanKey);
      }
    }

    if (!cleanKey && studentKeys.size === 0) {
      return;
    }

    const registeredUsers = getRegisteredUsers();

    // Id akun memakai awalan role. Lepas awalan itu untuk mendapatkan NIM.
    Array.from(studentKeys).forEach(key => {
      const stripPrefix = key.replace(/^(?:user-)?(?:mhs-|mahasiswa-)/i, '').replace(/^(?:adv-|dosen-|kaprodi-)/i, '').trim();
      if (stripPrefix && stripPrefix !== key) {
        studentKeys.add(stripPrefix);
      }

      // NIM selalu deretan angka panjang; ambil bila id memuatnya.
      const embeddedNim = key.match(/\d{6,}/);
      if (embeddedNim) {
        studentKeys.add(embeddedNim[0]);
      }
    });

    const collectKeys = (record) => {
      if (!record) {
        return false;
      }
      const values = [record.id, record.nim, record.nip, record.student_nim, record.email]
        .map(value => String(value ?? '').trim())
        .filter(Boolean);
      return values.some(value => studentKeys.has(value));
    };

    [...registeredUsers, ...dbProfiles, ...studentAdvisors]
      .filter(collectKeys)
      .forEach(record => {
        [record.id, record.nim, record.nip, record.student_nim, record.email]
          .map(value => String(value ?? '').trim())
          .filter(Boolean)
          .forEach(value => studentKeys.add(value));
      });

    const isSameStudent = (record) => {
      if (!record) {
        return false;
      }
      return [record.id, record.nim, record.nip, record.student_nim, record.email]
        .some(value => studentKeys.has(String(value ?? '').trim()));
    };

    const updatedUsers = registeredUsers.filter(user => !isSameStudent(user));
    try {
      const users = getRegisteredUsers();
      const updated = users.filter(u => u.id !== cleanKey && u.nim !== cleanKey && u.email !== cleanKey);
      localStorage.setItem('simta_registered_users', JSON.stringify(updated));

      const keys = getDeletedStudentKeys();
      keys.add(cleanKey.toLowerCase());
      localStorage.setItem(DELETED_STUDENTS_KEY, JSON.stringify(Array.from(keys)));
    } catch (e) { }

    mhsAccountsCacheRef.current = null;
    setDbProfiles(prev => prev.filter(p => p.id !== cleanKey && p.nim !== cleanKey));

    if (isSupabaseConfigured && supabase) {
      const nimKeys = Array.from(studentKeys).filter(k => /^\d{6,}$/.test(k));
      try {
        if (nimKeys.length > 0) {
          await supabase.from('student_advisors').delete().in('student_nim', nimKeys);
        }
      } catch (err) {
        console.warn('Supabase delete student advisor assignment error:', err);
      }

      try {
        if (nimKeys.length > 0) {
          await supabase.from('profiles').delete().in('nim', nimKeys);
        }
        if (cleanKey) {
          await supabase.from('profiles').delete().eq('id', cleanKey);
        }
      } catch (err) {
        console.warn('Supabase delete student error:', err);
      }
    }

    logSystemActivity({
      action: 'Hapus Akun Mahasiswa',
      actor: currentUserRef.current?.nama || 'Administrator SIMTA',
      role: 'admin',
      target: cleanKey,
      keterangan: `Akun mahasiswa dengan ID/NIM ${cleanKey} berhasil dihapus dari sistem.`,
      kategori: 'Master Data',
      status: 'sukses'
    });

    setAccountsVersion(v => v + 1);
  };

  // Reset Mahasiswa Password (Admin SIMTA)
  const resetMahasiswaPassword = async (idOrNim, newPassword) => {
    const cleanKey = String(idOrNim).trim();
    const finalPass = newPassword || cleanKey;

    try {
      const users = getRegisteredUsers();
      const idx = users.findIndex(u => u.id === cleanKey || u.nim === cleanKey || u.email === cleanKey);
      if (idx >= 0) {
        users[idx].password = finalPass;
        localStorage.setItem('simta_registered_users', JSON.stringify(users));
      } else {
        users.unshift({ id: cleanKey, nim: cleanKey, password: finalPass });
        localStorage.setItem('simta_registered_users', JSON.stringify(users));
      }
    } catch (e) { }

    const targetNim = normalizeNim(idOrNim);
    if (targetNim) {
      try {
        const saved = await saveStudentCredential({ nim: targetNim, password: finalPass });
        if (!saved.success) {
          console.warn('Gagal menyimpan reset kata sandi mahasiswa ke Supabase:', saved.message);
        }
      } catch (e) {
        console.warn('Gagal menyimpan reset kata sandi mahasiswa ke Supabase:', e);
      }
    }

    if (mhsAccountsCacheRef?.current) {
      mhsAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);

    return true;
  };

  // Add Dosen Account (Admin SIMTA)
  const addDosenAccount = async (dosenData) => {
    const cleanNip = String(dosenData.nip || '').trim();
    const cleanEmail = (dosenData.email || `${cleanNip}@unsri.ac.id`).toLowerCase().trim();
    const hasCustomPassword = Boolean(dosenData.password && dosenData.password !== cleanNip);
    const passToUse = dosenData.password || cleanNip;
    const passHashVal = await sha256(passToUse);

    const newAdv = {
      id: `adv-${cleanNip}`,
      nip: cleanNip,
      nim: cleanNip,
      nama: (dosenData.nama || '').trim(),
      email: cleanEmail,
      no_hp: (dosenData.no_hp || '').trim(),
      prodi: dosenData.prodi || 'D3 Manajemen Informatika',
      jabatan_fungsional: dosenData.jabatan_fungsional || 'Asisten Ahli',
      keahlian: Array.isArray(dosenData.keahlian)
        ? dosenData.keahlian
        : (dosenData.keahlian || '').split(',').map(s => s.trim()).filter(Boolean),
      kuota_dospem1: Number(dosenData.kuota_dospem1) || 8,
      kuota_dospem2: Number(dosenData.kuota_dospem2) || 8,
      role: dosenData.role || 'dosen',
      status: dosenData.status || 'aktif',
      is_activated: hasCustomPassword,
      password_changed: hasCustomPassword,
      requires_password_change: !hasCustomPassword,
      password: passToUse,
      password_hash: passHashVal,
      created_at: new Date().toISOString()
    };

    // Save into advisors master
    addAdvisor(newAdv);

    // Save into registered users
    saveRegisteredUser(newAdv);

    // Sync to Supabase
    if (isSupabaseConfigured && supabase) {
      try {
        const { password, password_hash, role, ...advisorPayload } = newAdv;
        await supabase.from('advisors').upsert(advisorPayload, { onConflict: 'nip' });
        const { status, keahlian, kuota_dospem1, kuota_dospem2, jabatan_fungsional, ...profilePayload } = newAdv;
        await supabase.from('profiles').upsert(profilePayload, { onConflict: 'id' });

        // Simpan kredensial dosen ke Supabase admin_cms (auth-cred-${cleanNip})
        await supabase.from('admin_cms').upsert([
          {
            id: `auth-cred-${cleanNip}`,
            judul: cleanNip,
            kategori: 'account_credential',
            isi: JSON.stringify({
              identifier: cleanNip,
              role: 'dosen',
              nama: newAdv.nama,
              password_hash: passHashVal,
              password_plain: passToUse,
              is_activated: hasCustomPassword,
              password_changed: hasCustomPassword,
              requires_password_change: !hasCustomPassword,
              updated_at: new Date().toISOString()
            }),
            status: 'aktif',
            penulis: 'Admin Account Protocol',
            updated_at: new Date().toISOString()
          }
        ], { onConflict: 'id' });
      } catch (err) {
        console.warn('Supabase dosen sync error:', err);
      }
    }

    logSystemActivity({
      action: 'Tambah Akun Dosen',
      actor: currentUserRef.current?.nama || 'Administrator SIMTA',
      role: 'admin',
      target: `${newAdv.nama} (${cleanNip})`,
      keterangan: `Akun dosen baru berhasil ditambahkan dengan kata sandi awal NIP.`,
      kategori: 'Master Data',
      status: 'sukses'
    });

    if (dosenAccountsCacheRef?.current) {
      dosenAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);

    return newAdv;
  };

  // Batch Import Dosen (Admin SIMTA)
  const batchImportDosen = async (records, options = { handleDuplicates: 'skip' }) => {
    if (!Array.isArray(records) || records.length === 0) {
      return { total: 0, imported: 0, updated: 0, skipped: 0, failed: 0, errors: [] };
    }

    const currentUsers = getRegisteredUsers();
    const existingAccounts = getAllDosenAccounts();
    const existingNips = new Set(existingAccounts.map(d => String(d.nip || '').trim()));
    const seenFileNips = new Set();

    const newDosen = [];
    const updatedDosen = [];
    const errors = [];
    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const cleanNip = String(rec.nip || '').trim();
      const cleanNama = (rec.nama || '').trim();

      if (!cleanNip) {
        errors.push({ row: i + 1, identifier: '-', nama: cleanNama || '-', reason: 'NIP kosong / tidak valid' });
        continue;
      }
      if (!cleanNama) {
        errors.push({ row: i + 1, identifier: cleanNip, nama: '-', reason: 'Nama dosen tidak boleh kosong' });
        continue;
      }

      if (seenFileNips.has(cleanNip)) {
        errors.push({ row: i + 1, identifier: cleanNip, nama: cleanNama, reason: 'NIP duplikat di dalam berkas impor' });
        continue;
      }
      seenFileNips.add(cleanNip);

      const cleanEmail = (rec.email || `${cleanNip}@unsri.ac.id`).toLowerCase().trim();
      const keahlianArray = Array.isArray(rec.keahlian)
        ? rec.keahlian
        : (rec.keahlian || 'Sistem Informasi').split(',').map(s => s.trim()).filter(Boolean);

      const dosenObj = {
        id: `adv-${cleanNip}`,
        nip: cleanNip,
        nim: cleanNip,
        nama: cleanNama,
        email: cleanEmail,
        no_hp: (rec.no_hp || '-').trim(),
        prodi: rec.prodi || 'D3 Manajemen Informatika',
        jabatan_fungsional: rec.jabatan_fungsional || 'Asisten Ahli',
        keahlian: keahlianArray,
        kuota_dospem1: Number(rec.kuota_dospem1) || 8,
        kuota_dospem2: Number(rec.kuota_dospem2) || 8,
        role: rec.role || (cleanNip === '198410012009121005' || cleanNip === '197805122005011002' ? 'kaprodi' : 'dosen'),
        status: (rec.status || 'aktif').toLowerCase().trim(),
        password: rec.password || cleanNip,
        created_at: new Date().toISOString()
      };

      const isExisting = existingNips.has(cleanNip);

      if (isExisting) {
        if (options.handleDuplicates === 'update') {
          updatedDosen.push(dosenObj);
          updatedCount++;
        } else {
          skippedCount++;
          errors.push({ row: i + 1, identifier: cleanNip, nama: cleanNama, reason: 'NIP sudah terdaftar di sistem (dilewati)' });
        }
      } else {
        newDosen.push(dosenObj);
        existingNips.add(cleanNip);
        importedCount++;
      }
    }

    // 1. Update advisors master in state and localStorage
    setAdvisors(prev => {
      const updateMap = new Map(updatedDosen.map(d => [d.nip, d]));
      const updatedPrev = prev.map(a => updateMap.has(a.nip) ? { ...a, ...updateMap.get(a.nip) } : a);
      const merged = [...newDosen, ...updatedPrev];
      try { localStorage.setItem('simta_advisors', JSON.stringify(merged)); } catch { }
      return merged;
    });

    // 2. Update simta_registered_users
    let mergedUsers = [...currentUsers];
    if (updatedDosen.length > 0) {
      const updateMap = new Map(updatedDosen.map(u => [u.nip, u]));
      mergedUsers = mergedUsers.map(u => {
        if (u.nip && updateMap.has(u.nip)) {
          return { ...u, ...updateMap.get(u.nip), updated_at: new Date().toISOString() };
        }
        return u;
      });
    }
    if (newDosen.length > 0) {
      mergedUsers = [...newDosen, ...mergedUsers];
    }
    try {
      localStorage.setItem('simta_registered_users', JSON.stringify(mergedUsers));
    } catch { }

    // 3. Update reactive profiles
    setDbProfiles(prev => {
      const updateMap = new Map([...newDosen, ...updatedDosen].map(u => [u.nip, u]));
      const existing = prev.filter(p => !updateMap.has(p.nip));
      return [...newDosen, ...updatedDosen, ...existing];
    });

    // 4. Sync to Supabase
    if (isSupabaseConfigured && supabase) {
      const allAdv = [...newDosen, ...updatedDosen].map(d => {
        const { password, role, ...advisorPayload } = d;
        return advisorPayload;
      });
      const allProfiles = [...newDosen, ...updatedDosen].map(d => {
        const { status, keahlian, kuota_dospem1, kuota_dospem2, jabatan_fungsional, ...profilePayload } = d;
        return profilePayload;
      });
      try {
        if (allAdv.length > 0) await supabase.from('advisors').upsert(allAdv, { onConflict: 'nip' });
        if (allProfiles.length > 0) await supabase.from('profiles').upsert(allProfiles, { onConflict: 'id' });
      } catch (err) {
        console.warn('Supabase batch upsert dosen error:', err);
      }
    }

    if (dosenAccountsCacheRef?.current) {
      dosenAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);

    return {
      total: records.length,
      imported: importedCount,
      updated: updatedCount,
      skipped: skippedCount,
      failed: errors.filter(e => !e.reason.includes('(dilewati)')).length,
      errors
    };
  };

  // Update Dosen Account (Admin SIMTA)
  const updateDosenAccount = async (idOrNip, updatedFields) => {
    const cleanKey = String(idOrNip).trim();

    // 1. Update advisors master state
    const adv = advisors.find(a => a.id === cleanKey || a.nip === cleanKey);
    if (adv) {
      updateAdvisor(adv.id, updatedFields);
    }

    // 2. Update local registered users
    try {
      const users = getRegisteredUsers();
      const idx = users.findIndex(u => u.id === cleanKey || u.nip === cleanKey || u.email === cleanKey);
      if (idx >= 0) {
        users[idx] = { ...users[idx], ...updatedFields };
        localStorage.setItem('simta_registered_users', JSON.stringify(users));
      }
    } catch (e) { }

    // 3. Update Supabase advisors & profiles
    if (isSupabaseConfigured && supabase) {
      try {
        const { password, role, ...advPayload } = updatedFields;
        if (Object.keys(advPayload).length > 0) {
          await supabase.from('advisors').update(advPayload).or(`id.eq.${cleanKey},nip.eq.${cleanKey}`);
        }
      } catch (err) {
        console.warn('Supabase update dosen error:', err);
      }
    }

    if (dosenAccountsCacheRef?.current) {
      dosenAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);
  };

  // Delete Dosen Account (Admin SIMTA)
  const deleteDosenAccount = async (idOrNip) => {
    const cleanKey = String(idOrNip).trim();
    const adv = advisors.find(a => a.id === cleanKey || a.nip === cleanKey);
    if (adv) {
      deleteAdvisor(adv.id);
    }

    try {
      const users = getRegisteredUsers();
      const updated = users.filter(u => u.id !== cleanKey && u.nip !== cleanKey && u.email !== cleanKey);
      localStorage.setItem('simta_registered_users', JSON.stringify(updated));
    } catch (e) { }

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('advisors').delete().or(`id.eq.${cleanKey},nip.eq.${cleanKey}`);
        await supabase.from('profiles').delete().or(`id.eq.${cleanKey},nip.eq.${cleanKey}`);
      } catch (err) {
        console.warn('Supabase delete dosen error:', err);
      }
    }

    logSystemActivity({
      action: 'Hapus Akun Dosen',
      actor: currentUserRef.current?.nama || 'Administrator SIMTA',
      role: 'admin',
      target: cleanKey,
      keterangan: `Akun dosen dengan ID/NIP ${cleanKey} berhasil dihapus dari sistem.`,
      kategori: 'Master Data',
      status: 'sukses'
    });

    if (dosenAccountsCacheRef?.current) {
      dosenAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);
  };

  // Reset Dosen Password (Admin SIMTA)
  const resetDosenPassword = async (idOrNip, newPassword) => {
    const cleanKey = String(idOrNip).trim();
    const finalPass = newPassword || cleanKey;
    let finalHash = '';
    try { finalHash = await sha256(finalPass); } catch {}

    try {
      const users = getRegisteredUsers();
      const idx = users.findIndex(u => u.id === cleanKey || u.nip === cleanKey || u.email === cleanKey);
      if (idx >= 0) {
        users[idx].password = finalPass;
        if (finalHash) users[idx].password_hash = finalHash;
        localStorage.setItem('simta_registered_users', JSON.stringify(users));
      } else {
        users.unshift({ id: cleanKey, nip: cleanKey, password: finalPass, password_hash: finalHash });
        localStorage.setItem('simta_registered_users', JSON.stringify(users));
      }
    } catch (e) { }

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('admin_cms').upsert([
          {
            id: `auth-cred-${cleanKey}`,
            judul: cleanKey,
            kategori: 'account_credential',
            isi: JSON.stringify({
              identifier: cleanKey,
              role: 'dosen',
              password_hash: finalHash,
              password_plain: finalPass,
              updated_at: new Date().toISOString()
            }),
            status: 'aktif',
            penulis: 'Admin Reset Protocol',
            updated_at: new Date().toISOString()
          }
        ], { onConflict: 'id' });

        await supabase.rpc('save_student_credential', {
          p_nim: cleanKey,
          p_password: finalPass
        });
      } catch (err) {
        console.warn('Failed to sync dosen reset password to Supabase:', err);
      }
    }

    if (dosenAccountsCacheRef?.current) {
      dosenAccountsCacheRef.current = null;
    }
    setAccountsVersion(v => v + 1);

    return true;
  };

  // ── PROTOKOL PERMINTAAN RESET PASSWORD (ROLE ADMIN) ────────────────────────

  // Helper untuk menambah entri ke riwayat audit log reset password
  const appendPasswordResetLog = (logData) => {
    const newLog = {
      id: `log-rst-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      request_id: logData.request_id || null,
      action: logData.action || 'diajukan',
      action_label: logData.action_label || 'Aktivitas',
      user_name: logData.user_name || 'Pengguna',
      user_identifier: logData.user_identifier || '-',
      user_role: logData.user_role || 'mahasiswa',
      actor: logData.actor || 'Sistem',
      notes: logData.notes || '',
      created_at: new Date().toISOString()
    };
    setPasswordResetLogs(prev => {
      const next = [newLog, ...prev];
      try { localStorage.setItem('simta_password_reset_logs', JSON.stringify(next)); } catch {}
      return next;
    });
    return newLog;
  };

  // 1. Periksa identitas pengguna terhadap basis data resmi sistem (Ketentuan #3)
  const checkUserIdentityInDatabase = (identifier) => {
    const term = String(identifier || '').trim().toLowerCase();
    if (!term) return { found: false, user: null, status: 'not_found', source: null };

    const allMhs = getAllMahasiswaAccounts ? getAllMahasiswaAccounts() : [];
    const allDsn = getAllDosenAccounts ? getAllDosenAccounts() : [];
    const regUsers = getRegisteredUsers();

    // 1. Cari di akun mahasiswa resmi
    const mhsMatch = allMhs.find(m =>
      String(m.nim || '').toLowerCase() === term ||
      String(m.email || '').toLowerCase() === term
    );
    if (mhsMatch) {
      const isDeleted = isStudentDeleted ? isStudentDeleted(mhsMatch) : false;
      const rawStatus = isDeleted ? 'nonaktif' : (mhsMatch.status || 'aktif');
      const isStatusActive = String(rawStatus).toLowerCase() === 'aktif';
      return {
        found: true,
        source: 'Basis Data Mahasiswa SIMTA',
        status: isStatusActive ? 'valid' : 'inactive',
        user: {
          ...mhsMatch,
          nama: mhsMatch.nama, // Nama Asli Resmi dari Database
          role: 'mahasiswa',
          identifier: mhsMatch.nim,
          nim: mhsMatch.nim,
          nip: '',
          email: mhsMatch.email,
          prodi: mhsMatch.prodi || 'D3 Manajemen Informatika',
          kelas: mhsMatch.kelas || 'MI 5A',
          no_hp: mhsMatch.no_hp || '-',
          status: isStatusActive ? 'Aktif' : 'Non-Aktif'
        }
      };
    }

    // 2. Cari di akun dosen resmi
    const dsnMatch = allDsn.find(d =>
      String(d.nip || '').toLowerCase() === term ||
      String(d.email || '').toLowerCase() === term
    );
    if (dsnMatch) {
      const isDeleted = Boolean(dsnMatch.is_deleted || dsnMatch.deleted_at || String(dsnMatch.status || '').toLowerCase() === 'dihapus');
      const rawStatus = isDeleted ? 'nonaktif' : (dsnMatch.status || 'aktif');
      const isStatusActive = String(rawStatus).toLowerCase() === 'aktif';
      return {
        found: true,
        source: 'Basis Data Dosen SIMTA',
        status: isStatusActive ? 'valid' : 'inactive',
        user: {
          ...dsnMatch,
          nama: dsnMatch.nama, // Nama Asli Resmi dari Database
          role: dsnMatch.role || 'dosen',
          identifier: dsnMatch.nip,
          nip: dsnMatch.nip,
          nim: '',
          email: dsnMatch.email,
          prodi: dsnMatch.prodi || 'D3 Manajemen Informatika',
          jabatan_fungsional: dsnMatch.jabatan_fungsional || 'Dosen Pembimbing',
          no_hp: dsnMatch.no_hp || '-',
          status: isStatusActive ? 'Aktif' : 'Non-Aktif'
        }
      };
    }

    // 3. Cari di pengguna terdaftar sistem
    const regMatch = regUsers.find(u =>
      String(u.nim || '').toLowerCase() === term ||
      String(u.nip || '').toLowerCase() === term ||
      String(u.email || '').toLowerCase() === term ||
      String(u.username || '').toLowerCase() === term
    );
    if (regMatch) {
      const isStatusActive = String(regMatch.status || 'aktif').toLowerCase() === 'aktif';
      return {
        found: true,
        source: 'Basis Data Pengguna Terdaftar SIMTA',
        status: isStatusActive ? 'valid' : 'inactive',
        user: {
          ...regMatch,
          nama: regMatch.nama || regMatch.name || 'Pengguna SIMTA',
          role: regMatch.role || 'pengguna',
          identifier: regMatch.nim || regMatch.nip || regMatch.username || regMatch.email,
          email: regMatch.email,
          status: isStatusActive ? 'Aktif' : 'Non-Aktif'
        }
      };
    }

    // 4. Fallback cari di MOCK_USERS
    const mockMatch = MOCK_USERS.find(u =>
      String(u.nim || '').toLowerCase() === term ||
      String(u.nip || '').toLowerCase() === term ||
      String(u.email || '').toLowerCase() === term
    );
    if (mockMatch) {
      return {
        found: true,
        source: 'Dataset Master SIMTA',
        status: 'valid',
        user: {
          ...mockMatch,
          nama: mockMatch.nama,
          role: mockMatch.role || 'pengguna',
          identifier: mockMatch.nim || mockMatch.nip || mockMatch.email,
          status: 'Aktif'
        }
      };
    }

    return { found: false, user: null, status: 'not_found', source: null };
  };

  // Helper: Kriptografi token acak 64 karakter heksadesimal (standar keamanan SIMONITA)
  const generateSecureResetToken = () => {
    try {
      if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
        const bytes = new Uint8Array(32);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      }
    } catch {}
    let result = '';
    const chars = '0123456789abcdef';
    for (let i = 0; i < 64; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  // Helper: Trigger pengiriman email resmi via Laravel Mail / SMTP backend
  const triggerPasswordResetEmail = async ({ email, name, token, role, identifier, temporaryPassword }) => {
    try {
      const res = await fetch('/api/password-reset/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          email,
          name,
          token,
          role: role || 'Pengguna',
          identifier: identifier || '',
          temporary_password: temporaryPassword || ''
        })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        return {
          success: false,
          status: 'failed',
          message: errJson?.message || `HTTP error ${res.status}: Gagal memicu pengiriman email.`,
          error_detail: errJson?.error_detail || `HTTP ${res.status}`
        };
      }
      return await res.json();
    } catch (err) {
      return {
        success: false,
        status: 'failed',
        message: err.message || 'Koneksi ke backend mailer gagal.',
        error_detail: err.message
      };
    }
  };

  // 2. Ajukan permintaan reset password (oleh Pengguna / Mahasiswa / Dosen)
  const submitPasswordResetRequest = async ({ identifier, email = '', alasan = '' }) => {
    const cleanId = String(identifier || '').trim();
    const cleanSubmittedEmail = String(email || '').trim().toLowerCase();
    if (!cleanId) {
      throw new Error('Masukkan NIM, NIP, atau Email Anda.');
    }
    if (cleanSubmittedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanSubmittedEmail)) {
      throw new Error('Format email yang dimasukkan tidak valid.');
    }

    const verification = checkUserIdentityInDatabase(cleanId);
    if (!verification.found || !verification.user) {
      // Pencegahan Enumerasi Akun (Section G.2): Berikan pesan netral aman jika akun tidak ditemukan
      return {
        success: true,
        status: 'neutral',
        message: 'Jika nomor induk atau identitas tersebut terdaftar dalam sistem SIMONITA, permintaan pemulihan kata sandi telah diproses. Silakan hubungi Administrator SIMTA jika Anda membutuhkan bantuan lebih lanjut.',
        email: cleanSubmittedEmail || cleanId,
        user: null,
        token: null
      };
    }

    if (verification.status === 'inactive') {
      throw new Error('Akun ini terdaftar namun berstatus non-aktif. Silakan hubungi Administrator SIMTA Fakultas Ilmu Komputer.');
    }

    const u = verification.user;
    const userRole = u.role || 'mahasiswa';
    const userNim = u.nim || (userRole === 'mahasiswa' ? cleanId : '');
    const userNip = u.nip || (userRole === 'dosen' ? cleanId : '');
    const userEmail = u.email || `${cleanId}@student.unsri.ac.id`;
    const userNama = u.nama;
    const contactEmail = cleanSubmittedEmail || userEmail;

    // Ketentuan #2: Pemeriksaan Akun yang Belum Diaktivasi
    // Fitur reset password HANYA berlaku untuk akun yang sebelumnya SUDAH PERNAH DIAKTIVASI.
    let isActivated = false;
    if (userRole === 'mahasiswa') {
      const cred = getCachedStudentCredential(userNim);
      isActivated = Boolean(
        u.is_activated === true ||
        u.password_changed === true ||
        u.is_profile_completed === true ||
        cred?.isProfileCompleted === true ||
        cred?.hasPassword === true
      );
    } else {
      isActivated = Boolean(
        u.is_activated === true ||
        u.password_changed === true ||
        (u.password && u.password !== u.nip && u.password !== u.nim) ||
        Boolean(u.password_hash)
      );
    }

    if (!isActivated) {
      throw new Error(
        `Akun ${userNama} (${cleanId}) belum pernah diaktivasi. Fitur lupa kata sandi hanya berlaku untuk akun yang sudah pernah aktif. Silakan login langsung menggunakan ${userRole === 'mahasiswa' ? 'NIM' : 'NIP'} sebagai kata sandi awal untuk melakukan aktivasi profil Anda.`
      );
    }

    // Ketentuan C.4: Pembatalan Token Lama
    // Jika pengguna mengajukan reset baru saat token/pengajuan lama masih aktif, batalkan token lama
    setPasswordResetRequests(prev => {
      const updatedList = prev.map(r => {
        const isTarget = (
          r.identifier === cleanId || 
          (userNim && r.nim === userNim) || 
          (userNip && r.nip === userNip) || 
          (r.email && r.email.toLowerCase() === contactEmail.toLowerCase())
        ) && (r.status === 'menunggu' || r.status === 'disetujui');

        if (isTarget) {
          return {
            ...r,
            status: 'dibatalkan',
            catatan_admin: 'Dibatalkan otomatis karena ada pengajuan reset kata sandi baru.',
            token: null,
            expires_at: 0
          };
        }
        return r;
      });
      return updatedList;
    });

    const newRequest = {
      id: `req-rst-${Date.now()}`,
      identifier: cleanId,
      nim: userNim,
      nip: userNip,
      nama: userNama,
      email: contactEmail,
      email_resmi: userEmail,
      role: userRole,
      prodi: u.prodi || 'D3 Manajemen Informatika',
      kelas: u.kelas || u.jabatan_fungsional || '-',
      no_hp: u.no_hp || '-',
      status: 'menunggu',
      alasan_pengajuan: alasan || 'Lupa kata sandi akun SIMONITA.',
      created_at: new Date().toISOString(),
      processed_at: null,
      processed_by: null,
      catatan_admin: '',
      token: null,
      expires_at: null,
      reset_link: null,
      email_status: 'menunggu_persetujuan',
      email_sent_at: null,
      email_error: null,
      completed_at: null
    };

    setPasswordResetRequests(prev => {
      const next = [newRequest, ...prev];
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });

    appendPasswordResetLog({
      request_id: newRequest.id,
      action: 'diajukan',
      action_label: 'Pengajuan Baru',
      user_name: newRequest.nama,
      user_identifier: cleanId,
      user_role: userRole,
      actor: 'Pengguna (Portal)',
      notes: `Pengajuan pemulihan kata sandi masuk ke antrean verifikasi Admin SIMTA. Email notifikasi: ${contactEmail}.`
    });

    logSystemActivity({
      action: 'Pengajuan Reset Sandi',
      actor: userNama,
      role: userRole,
      target: `${userNama} (${cleanId})`,
      keterangan: `Pengajuan lupa kata sandi diajukan dengan email notifikasi ${contactEmail}. Menunggu verifikasi Admin.`,
      kategori: 'Akun',
      status: 'menunggu'
    });

    return {
      success: true,
      status: 'menunggu',
      request: newRequest,
      token: null,
      email: contactEmail,
      user: u,
      message: 'Permintaan reset kata sandi berhasil dikirimkan ke Admin SIMTA. Silakan tunggu verifikasi identitas oleh Admin.'
    };
  };

  // 3. Admin membuat permintaan reset manual (misal pengguna datang langsung ke admin)
  const adminCreatePasswordResetRequest = async ({ identifier, alasan = '', autoApprove = false, catatanAdmin = '' }) => {
    const cleanId = String(identifier || '').trim();
    if (!cleanId) {
      throw new Error('Pilih atau masukkan pengguna terlebih dahulu.');
    }

    const verification = checkUserIdentityInDatabase(cleanId);
    if (!verification.found || !verification.user) {
      throw new Error('Data pengguna tidak ditemukan dalam database.');
    }

    const u = verification.user;
    const userRole = u.role || 'mahasiswa';
    const userNim = u.nim || (userRole === 'mahasiswa' ? cleanId : '');
    const userNip = u.nip || (userRole === 'dosen' ? cleanId : '');
    const userEmail = u.email || `${cleanId}@student.unsri.ac.id`;
    const userNama = u.nama || 'Pengguna SIMTA';

    const token = autoApprove ? generateSecureResetToken() : null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const reset_link = autoApprove ? `${origin}/reset-password?token=${token}&email=${encodeURIComponent(userEmail)}` : null;
    const expiresAt = autoApprove ? (Date.now() + 24 * 3600 * 1000) : null;

    const newRequest = {
      id: `req-rst-${Date.now()}`,
      identifier: cleanId,
      nim: userNim,
      nip: userNip,
      nama: userNama,
      email: userEmail,
      role: userRole,
      prodi: u.prodi || 'D3 Manajemen Informatika',
      kelas: u.kelas || u.jabatan_fungsional || '-',
      no_hp: u.no_hp || '-',
      status: autoApprove ? 'disetujui' : 'menunggu',
      alasan_pengajuan: alasan || 'Permintaan reset kata sandi diajukan melalui Admin SIMTA.',
      created_at: new Date().toISOString(),
      processed_at: autoApprove ? new Date().toISOString() : null,
      processed_by: autoApprove ? 'Rina Agustina, S.Kom. (Admin SIMTA)' : null,
      catatan_admin: catatanAdmin || (autoApprove ? 'Diverifikasi dan disetujui langsung oleh Admin SIMTA.' : ''),
      token: token,
      expires_at: expiresAt,
      reset_link: reset_link,
      email_status: autoApprove ? 'sending' : 'menunggu_persetujuan',
      email_sent_at: null,
      email_error: null,
      completed_at: null
    };

    setPasswordResetRequests(prev => {
      const next = [newRequest, ...prev];
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });

    appendPasswordResetLog({
      request_id: newRequest.id,
      action: autoApprove ? 'disetujui' : 'diajukan',
      action_label: autoApprove ? 'Disetujui Admin (Langsung)' : 'Dibuat Admin',
      user_name: newRequest.nama,
      user_identifier: cleanId,
      user_role: userRole,
      actor: 'Rina Agustina, S.Kom. (Admin SIMTA)',
      notes: autoApprove
        ? `Permintaan dibuat & langsung disetujui oleh Admin. Tautan reset aman diaktifkan (24 jam).`
        : `Permintaan reset sandi dibuat oleh Admin dan masuk ke antrean verifikasi.`
    });

    if (autoApprove && token) {
      // Picu pengiriman email di background
      triggerPasswordResetEmail({
        email: userEmail,
        name: userNama,
        token: token,
        role: userRole,
        identifier: cleanId
      }).then(res => {
        const isSent = res.status === 'sent' || res.success;
        setPasswordResetRequests(prev => {
          const next = prev.map(r => r.id === newRequest.id ? {
            ...r,
            email_status: isSent ? 'sent' : 'failed',
            email_sent_at: isSent ? (res.sent_at || new Date().toISOString()) : null,
            email_error: isSent ? null : (res.message || 'Gagal mengirim email')
          } : r);
          try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
          return next;
        });
      }).catch(err => {
        setPasswordResetRequests(prev => {
          const next = prev.map(r => r.id === newRequest.id ? {
            ...r,
            email_status: 'failed',
            email_error: err.message
          } : r);
          try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
          return next;
        });
      });
    }

    return newRequest;
  };

  // 4. Tindakan Setujui Permintaan Reset Password (Otomatis picu reset kata sandi & kirim email resmi via SMTP)
  const approvePasswordResetRequest = async (requestId, catatan = '') => {
    let updatedTarget = null;
    const secureToken = generateSecureResetToken();
    const expiresAt = Date.now() + 24 * 3600 * 1000; // Tepat 24 Jam
    const origin = typeof window !== 'undefined' ? window.location.origin : '';

    const currentReq = passwordResetRequests.find(r => r.id === requestId);
    if (!currentReq) return null;

    const verification = checkUserIdentityInDatabase(currentReq.identifier || currentReq.nim || currentReq.nip || currentReq.email);
    const officialUser = verification.user;
    const officialName = (verification.found && officialUser?.nama) ? officialUser.nama : currentReq.nama;
    const targetEmail = currentReq.email || officialUser?.email;
    const targetIdent = String(currentReq.nim || currentReq.nip || currentReq.identifier).trim();
    const isStudent = currentReq.role === 'mahasiswa';
    const tempPassword = targetIdent; // Kata sandi sementara = NIM (Mahasiswa) atau NIP (Dosen)
    const tempHash = await sha256(tempPassword);

    // 1. Reset password pengguna menjadi NIM (Mahasiswa) atau NIP (Dosen)
    try {
      const regUsers = getRegisteredUsers();
      const idx = regUsers.findIndex(u => {
        const uId = String(u.nim || u.nip || u.id || '').trim();
        return uId === targetIdent || (u.email && u.email.toLowerCase() === targetEmail.toLowerCase());
      });
      if (idx >= 0) {
        regUsers[idx].password = tempPassword;
        regUsers[idx].password_hash = tempHash;
        regUsers[idx].password_changed = false;
        regUsers[idx].is_activated = true;
        regUsers[idx].requires_password_change = true;
        localStorage.setItem('simta_registered_users', JSON.stringify(regUsers));
      } else {
        regUsers.unshift({
          id: isStudent ? `user-mhs-${targetIdent}` : `adv-${targetIdent}`,
          nim: targetIdent,
          nip: targetIdent,
          nama: officialName,
          email: targetEmail,
          role: currentReq.role,
          password: tempPassword,
          password_hash: tempHash,
          password_changed: false,
          is_activated: true,
          requires_password_change: true
        });
        localStorage.setItem('simta_registered_users', JSON.stringify(regUsers));
      }
    } catch (e) {
      console.warn('Error resetting user password in registry:', e);
    }

    // Update student credentials di Supabase / lokal jika mahasiswa
    if (isStudent) {
      try {
        await saveStudentCredential({
          nim: targetIdent,
          password: tempPassword,
          isProfileCompleted: true
        });
      } catch (e) {}
    }

    // Sinkronkan auth-cred ke Supabase admin_cms agar login perangkat lain langsung valid
    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('admin_cms').upsert([
          {
            id: `auth-cred-${targetIdent}`,
            judul: targetIdent,
            kategori: 'account_credential',
            isi: JSON.stringify({
              identifier: targetIdent,
              role: currentReq.role,
              nama: officialName,
              password_hash: tempHash,
              password_plain: tempPassword,
              requires_password_change: true,
              password_changed: false,
              is_activated: true,
              updated_at: new Date().toISOString()
            }),
            status: 'aktif',
            penulis: 'Admin Reset Protocol',
            updated_at: new Date().toISOString()
          }
        ], { onConflict: 'id' });
      } catch (err) {}
    }

    const reset_link = `${origin}/login`;

    const initialUpdated = {
      ...currentReq,
      nama: officialName,
      email: targetEmail,
      status: 'disetujui',
      processed_at: new Date().toISOString(),
      processed_by: 'Rina Agustina, S.Kom. (Admin SIMTA)',
      catatan_admin: catatan || `Identitas akun telah diverifikasi resmi oleh Admin SIMTA. Kata sandi diatur sementara menjadi ${targetIdent}.`,
      token: secureToken,
      reset_link: reset_link,
      temporary_password: tempPassword,
      expires_at: expiresAt,
      email_status: 'sending',
      email_sent_at: null,
      email_error: null
    };

    updatedTarget = initialUpdated;

    setPasswordResetRequests(prev => {
      const next = prev.map(req => req.id === requestId ? initialUpdated : req);
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });

    appendPasswordResetLog({
      request_id: requestId,
      action: 'disetujui',
      action_label: 'Disetujui Admin',
      user_name: officialName,
      user_identifier: currentReq.identifier,
      user_role: currentReq.role,
      actor: 'Rina Agustina, S.Kom. (Admin SIMTA)',
      notes: `Permintaan reset sandi disetujui. Kata sandi sementara diatur ke ${targetIdent}. Memproses pengiriman email resmi ke ${targetEmail}.`
    });

    logSystemActivity({
      action: 'Persetujuan Reset Sandi',
      actor: 'Rina Agustina, S.Kom. (Admin SIMTA)',
      role: 'admin',
      target: `${officialName} (${targetIdent})`,
      keterangan: `Permintaan reset sandi disetujui. Kata sandi sementara diatur ke ${targetIdent}. Email pemberitahuan dikirim ke ${targetEmail}.`,
      kategori: 'Akun',
      status: 'disetujui'
    });

    // Kirim email resmi secara otomatis melalui backend Laravel / SMTP
    const mailResult = await triggerPasswordResetEmail({
      email: targetEmail,
      name: officialName,
      token: secureToken,
      role: currentReq.role,
      identifier: targetIdent,
      temporaryPassword: tempPassword
    });

    const isSuccess = mailResult.status === 'sent' || mailResult.success;
    const finalStatus = isSuccess ? 'sent' : 'failed';
    const finalSentAt = isSuccess ? (mailResult.sent_at || new Date().toISOString()) : null;
    const finalError = !isSuccess ? (mailResult.message || mailResult.error_detail || 'Gagal mengirim email') : null;

    const finalizedRequest = {
      ...initialUpdated,
      email_status: finalStatus,
      email_sent_at: finalSentAt,
      email_error: finalError
    };

    setPasswordResetRequests(prev => {
      const next = prev.map(req => req.id === requestId ? finalizedRequest : req);
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });

    appendPasswordResetLog({
      request_id: requestId,
      action: isSuccess ? 'email_terkirim' : 'email_gagal',
      action_label: isSuccess ? 'Email Berhasil Dikirim' : 'Email Gagal Dikirim',
      user_name: officialName,
      user_identifier: currentReq.identifier,
      user_role: currentReq.role,
      actor: 'Sistem SIMONITA (Mailer)',
      notes: isSuccess
        ? `Email pemulihan kata sandi resmi berhasil dikirim ke ${targetEmail}. Kata sandi sementara: ${targetIdent}.`
        : `Gagal mengirim email resmi ke ${targetEmail}: ${finalError}`
    });

    return finalizedRequest;
  };

  // 4b. Tindakan Kirim Ulang Email Reset Password (Resend Email)
  const resendPasswordResetEmail = async (requestId) => {
    const currentReq = passwordResetRequests.find(r => r.id === requestId);
    if (!currentReq || currentReq.status !== 'disetujui') {
      throw new Error('Permintaan tidak ditemukan atau belum disetujui.');
    }

    let tokenToUse = currentReq.token;
    let expiresAtToUse = currentReq.expires_at;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';

    // Jika token kosong atau sudah lewat 24 jam, perbarui token dan perpanjang 24 jam
    if (!tokenToUse || (expiresAtToUse && Date.now() > expiresAtToUse)) {
      tokenToUse = generateSecureResetToken();
      expiresAtToUse = Date.now() + 24 * 3600 * 1000;
    }

    const reset_link = `${origin}/login`;
    const targetIdent = currentReq.temporary_password || currentReq.identifier || currentReq.nim || currentReq.nip;

    setPasswordResetRequests(prev => {
      const next = prev.map(r => r.id === requestId ? {
        ...r,
        token: tokenToUse,
        expires_at: expiresAtToUse,
        reset_link: reset_link,
        email_status: 'sending'
      } : r);
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });

    const mailResult = await triggerPasswordResetEmail({
      email: currentReq.email,
      name: currentReq.nama,
      token: tokenToUse,
      role: currentReq.role,
      identifier: targetIdent,
      temporaryPassword: targetIdent
    });

    const isSuccess = mailResult.status === 'sent' || mailResult.success;
    const finalStatus = isSuccess ? 'sent' : 'failed';
    const finalSentAt = isSuccess ? (mailResult.sent_at || new Date().toISOString()) : null;
    const finalError = !isSuccess ? (mailResult.message || mailResult.error_detail || 'Gagal mengirim email') : null;

    let updated = null;
    setPasswordResetRequests(prev => {
      const next = prev.map(r => {
        if (r.id === requestId) {
          updated = {
            ...r,
            token: tokenToUse,
            expires_at: expiresAtToUse,
            reset_link: reset_link,
            email_status: finalStatus,
            email_sent_at: finalSentAt,
            email_error: finalError
          };
          return updated;
        }
        return r;
      });
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });

    appendPasswordResetLog({
      request_id: requestId,
      action: isSuccess ? 'email_dikirim_ulang' : 'email_gagal',
      action_label: isSuccess ? 'Email Dikirim Ulang' : 'Kirim Ulang Gagal',
      user_name: currentReq.nama,
      user_identifier: currentReq.identifier,
      user_role: currentReq.role,
      actor: 'Rina Agustina, S.Kom. (Admin SIMTA)',
      notes: isSuccess
        ? `Informasi kata sandi sementara dikirim ulang ke ${currentReq.email}.`
        : `Gagal mengirim ulang email ke ${currentReq.email}: ${finalError}`
    });

    return {
      success: isSuccess,
      message: isSuccess ? `Email pemulihan berhasil dikirimkan ke ${currentReq.email}` : `Gagal: ${finalError}`,
      request: updated
    };
  };

  // 5. Tindakan Tolak Permintaan Reset Password
  const rejectPasswordResetRequest = (requestId, alasan = '') => {
    let updatedTarget = null;
    setPasswordResetRequests(prev => {
      const next = prev.map(req => {
        if (req.id === requestId) {
          const updated = {
            ...req,
            status: 'ditolak',
            processed_at: new Date().toISOString(),
            processed_by: 'Rina Agustina, S.Kom. (Admin SIMTA)',
            catatan_admin: alasan || 'Identitas pemohon tidak sesuai atau tidak dapat diverifikasi oleh Admin.'
          };
          updatedTarget = updated;
          return updated;
        }
        return req;
      });
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });

    if (updatedTarget) {
      appendPasswordResetLog({
        request_id: updatedTarget.id,
        action: 'ditolak',
        action_label: 'Ditolak Admin',
        user_name: updatedTarget.nama,
        user_identifier: updatedTarget.identifier,
        user_role: updatedTarget.role,
        actor: 'Rina Agustina, S.Kom. (Admin SIMTA)',
        notes: `Permintaan reset sandi ditolak. Alasan: ${alasan || 'Identitas tidak dapat diverifikasi.'}`
      });

      logSystemActivity({
        action: 'Penolakan Reset Sandi',
        actor: 'Rina Agustina, S.Kom. (Admin SIMTA)',
        role: 'admin',
        target: `${updatedTarget.nama} (${updatedTarget.identifier})`,
        keterangan: `Permintaan reset sandi ditolak. Alasan: ${alasan || 'Identitas tidak dapat diverifikasi.'}`,
        kategori: 'Akun',
        status: 'ditolak'
      });
    }

    return updatedTarget;
  };

  // 6. Verifikasi Token Reset Password & Validasi Masa Berlaku 24 Jam
  const verifyPasswordResetToken = (token, email) => {
    const cleanToken = String(token || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!cleanToken) {
      return { valid: false, error: 'Token reset kata sandi tidak ditemukan atau kosong.' };
    }

    const matched = passwordResetRequests.find(r =>
      r.token === cleanToken &&
      (!cleanEmail || String(r.email).toLowerCase() === cleanEmail || String(r.identifier).toLowerCase() === cleanEmail)
    );

    if (matched) {
      // Token Sekali Pakai (Single Use - Section C.2)
      if (matched.status === 'selesai' || matched.token_used) {
        return { valid: false, error: 'Tautan reset kata sandi ini sudah digunakan (Selesai). Silakan login dengan kata sandi baru Anda.' };
      }
      if (matched.status === 'ditolak') {
        return { valid: false, error: 'Permintaan reset kata sandi ini telah ditolak oleh Admin.' };
      }
      if (matched.status === 'dibatalkan') {
        return { valid: false, error: 'Tautan reset kata sandi sudah tidak berlaku karena telah digantikan oleh pengajuan baru.' };
      }
      if (matched.status === 'menunggu') {
        return { valid: false, error: 'Permintaan pemulihan sandi masih dalam antrean verifikasi Admin SIMTA. Silakan tunggu persetujuan Admin.' };
      }
      if (matched.status !== 'disetujui') {
        return { valid: false, error: 'Tautan reset kata sandi tidak valid atau belum disetujui oleh Admin.' };
      }

      // Validasi Masa Berlaku 24 Jam (Section C.1)
      if (matched.expires_at && Date.now() > matched.expires_at) {
        return { valid: false, error: 'Tautan reset password sudah tidak berlaku atau telah kedaluwarsa (melebihi batas 24 jam). Silakan minta tautan baru.' };
      }

      return { valid: true, request: matched, user: matched };
    }

    // Fallback simta_reset_tokens
    try {
      const activeResets = JSON.parse(localStorage.getItem('simta_reset_tokens') || '[]');
      const legacyFound = activeResets.find(r => r.token === cleanToken);
      if (legacyFound) {
        if (legacyFound.expires_at && Date.now() > legacyFound.expires_at) {
          return { valid: false, error: 'Tautan reset kata sandi telah kedaluwarsa (melebihi 24 jam).' };
        }
        return { valid: true, request: legacyFound, user: legacyFound };
      }
    } catch {}

    return { valid: false, error: 'Tautan reset kata sandi tidak valid atau tidak terdaftar dalam sistem.' };
  };

  // 7. Selesaikan Reset Password (User membuat password baru dengan hashing SHA-256)
  const completePasswordReset = async ({ token, email, newPassword }) => {
    const cleanToken = String(token || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const pass = String(newPassword || '').trim();

    if (!pass || pass.length < 6) {
      throw new Error('Kata sandi baru minimal harus 6 karakter.');
    }

    const verification = verifyPasswordResetToken(cleanToken, cleanEmail);
    if (!verification.valid) {
      throw new Error(verification.error || 'Token reset kata sandi tidak valid.');
    }

    const matchedReq = verification.request;
    const targetIdentifier = matchedReq?.nim || matchedReq?.nip || matchedReq?.identifier || cleanEmail;
    const targetEmail = matchedReq?.email || cleanEmail;

    // Validasi Keamanan (Section B.3): Password baru tidak boleh sama dengan NIM atau NIP pengguna
    const checkNim = String(matchedReq?.nim || targetIdentifier || '').trim().toLowerCase();
    const checkNip = String(matchedReq?.nip || '').trim().toLowerCase();
    const lowerPass = pass.toLowerCase();
    if ((checkNim && lowerPass === checkNim) || (checkNip && lowerPass === checkNip)) {
      throw new Error('Kata sandi baru tidak boleh sama dengan NIM atau NIP akun Anda demi alasan keamanan.');
    }

    // Hitung hash SHA-256 (Ketentuan #6: Password disimpan menggunakan hashing)
    const passwordHash = await sha256(pass);

    // Perbarui data pengguna di registry lokal
    const registered = getRegisteredUsers();
    let updated = false;

    const nextUsers = registered.map(u => {
      const isMatch = (u.email && u.email.toLowerCase() === targetEmail.toLowerCase()) ||
                      (u.nim && String(u.nim).toLowerCase() === String(targetIdentifier).toLowerCase()) ||
                      (u.nip && String(u.nip).toLowerCase() === String(targetIdentifier).toLowerCase()) ||
                      (u.id && String(u.id).toLowerCase() === String(targetIdentifier).toLowerCase());
      if (isMatch) {
        updated = true;
        return {
          ...u,
          password: pass,
          password_hash: passwordHash
        };
      }
      return u;
    });

    if (!updated) {
      nextUsers.unshift({
        id: `user-${targetIdentifier}`,
        nim: matchedReq?.nim || targetIdentifier,
        nip: matchedReq?.nip || targetIdentifier,
        nama: matchedReq?.nama || 'Pengguna SIMTA',
        email: targetEmail,
        role: matchedReq?.role || 'mahasiswa',
        password: pass,
        password_hash: passwordHash
      });
    }

    localStorage.setItem('simta_registered_users', JSON.stringify(nextUsers));

    // Update active user jika user yang sedang login adalah akun yang direset
    if (currentUser && (currentUser.nim === targetIdentifier || currentUser.email === targetEmail)) {
      setCurrentUser({
        ...currentUser,
        password: pass,
        password_hash: passwordHash
      });
    }

    // Perbarui status permintaan menjadi 'selesai' dan hanguskan token (Single-Use Token - Section C.2)
    if (matchedReq?.id) {
      setPasswordResetRequests(prev => {
        const next = prev.map(r => r.id === matchedReq.id ? {
          ...r,
          status: 'selesai',
          token_used: true,
          used_at: new Date().toISOString(),
          expires_at: 0, // Hanguskan segera agar tidak dapat dipakai kembali
          completed_at: new Date().toISOString()
        } : r);
        try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
        return next;
      });

      appendPasswordResetLog({
        request_id: matchedReq.id,
        action: 'selesai',
        action_label: 'Selesai Direset',
        user_name: matchedReq.nama,
        user_identifier: targetIdentifier,
        user_role: matchedReq.role || 'mahasiswa',
        actor: 'Pengguna (Portal)',
        notes: 'Kata sandi baru berhasil dibuat dan disimpan menggunakan enkripsi hashing SHA-256. Token reset dinyatakan hangus.'
      });
    }

    // Sinkronisasi ke backend Laravel / DB lokal jika endpoint tersedia
    try {
      await fetch('/api/password-reset/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          email: targetEmail,
          identifier: targetIdentifier,
          password: pass,
          password_confirmation: pass
        })
      });
    } catch {}

    // Sinkronisasi kredensial backend Laravel jika aktif
    const studentNimToSync = (!matchedReq?.role || matchedReq.role === 'mahasiswa')
      ? normalizeNim(matchedReq?.nim || targetIdentifier)
      : '';
    if (studentNimToSync) {
      try {
        await saveStudentCredential({ nim: studentNimToSync, password: pass });
      } catch {}
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const uRole = matchedReq?.role || 'dosen';
        const cleanIdent = String(targetIdentifier).trim();
        const rowsToSync = [
          {
            id: `auth-cred-${cleanIdent}`,
            judul: cleanIdent,
            kategori: 'account_credential',
            isi: JSON.stringify({
              identifier: cleanIdent,
              role: uRole,
              nama: matchedReq?.nama || '',
              password_hash: passwordHash,
              password_plain: pass,
              updated_at: new Date().toISOString()
            }),
            status: 'aktif',
            penulis: 'Password Reset Portal',
            updated_at: new Date().toISOString()
          }
        ];

        if (uRole === 'kaprodi' || cleanIdent === '198410012009121005') {
          rowsToSync.push({
            id: 'auth-cred-koprodi',
            judul: 'koprodi',
            kategori: 'account_credential',
            isi: JSON.stringify({
              identifier: 'koprodi',
              role: 'kaprodi',
              nama: matchedReq?.nama || 'Dr. Abdiansah, S.Kom., M.Cs.',
              password_hash: passwordHash,
              password_plain: pass,
              updated_at: new Date().toISOString()
            }),
            status: 'aktif',
            penulis: 'Password Reset Portal',
            updated_at: new Date().toISOString()
          });
        }

        await supabase.from('admin_cms').upsert(rowsToSync, { onConflict: 'id' });

        if (uRole === 'dosen') {
          await supabase.rpc('save_student_credential', {
            p_nim: cleanIdent,
            p_password: pass
          });
        }
      } catch (syncErr) {
        console.warn('Failed to sync completed reset password to Supabase:', syncErr);
      }
    }

    return {
      success: true,
      message: 'Kata sandi akun Anda berhasil diperbarui dengan aman. Silakan login menggunakan kata sandi baru Anda.'
    };
  };

  // 8. Hapus permintaan reset password
  const deletePasswordResetRequest = (requestId) => {
    const target = passwordResetRequests.find(r => r.id === requestId);
    setPasswordResetRequests(prev => {
      const next = prev.filter(r => r.id !== requestId);
      try { localStorage.setItem('simta_password_reset_requests', JSON.stringify(next)); } catch {}
      return next;
    });
    if (target) {
      appendPasswordResetLog({
        request_id: target.id,
        action: 'dihapus',
        action_label: 'Dihapus Admin',
        user_name: target.nama,
        user_identifier: target.identifier,
        user_role: target.role,
        actor: 'Rina Agustina, S.Kom. (Admin SIMTA)',
        notes: `Permintaan reset kata sandi dihapus dari antrean Admin.`
      });
    }
  };

  // Backward compatibility bridges
  const requestPasswordReset = async (identifier, contactEmail = '', reason = '') => {
    if (typeof identifier === 'object' && identifier !== null) {
      return submitPasswordResetRequest(identifier);
    }
    return submitPasswordResetRequest({ identifier, email: contactEmail, alasan: reason });
  };

  const confirmPasswordReset = async ({ emailOrToken, newPassword }) => {
    return completePasswordReset({ token: emailOrToken, email: '', newPassword });
  };

  const getAllRegisteredStudents = () => {
    return getAllMahasiswaAccounts();
  };

  const addStudentUser = async (studentData) => {
    return addMahasiswaAccount(studentData);
  };

  const updateStudentUser = async (id, updatedFields) => {
    return updateMahasiswaAccount(id, updatedFields);
  };

  const deleteStudentUser = async (idOrStudent) => {
    return deleteMahasiswaAccount(idOrStudent);
  };

  // ── Auto-Sync Kelayakan Sidang (12x Dospem 1 & 12x Dospem 2 dengan status Diterima) ──
  useEffect(() => {
    if (!adminCmsHydrated || !consultations || !studentAdvisors || !advisors) return;

    const allStudents = typeof getAllMahasiswaAccounts === 'function' ? getAllMahasiswaAccounts() : [];
    if (!Array.isArray(allStudents) || allStudents.length === 0) return;

    setDefenseSchedules(prev => {
      let hasChange = false;
      const currentList = Array.isArray(prev) ? [...prev] : [];
      const currentMap = new Map(currentList.map(s => [String(s.mhs_nim || '').trim(), s]));

      allStudents.forEach(std => {
        const nim = String(std.nim || '').trim();
        if (!nim) return;
        if (String(std.status || '').toLowerCase().trim() === 'lulus') return;
        if (dismissedAutoScheduleNimsRef.current?.has(nim)) return;

        const eligibility = checkStudentDefenseEligibility({
          studentNim: nim,
          consultations,
          thesisTitles,
          studentAdvisors,
          options: { minPerAdvisor: minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor() }
        });

        const existing = currentMap.get(nim);

        // Jika mahasiswa memenuhi syarat dan belum ada di tabel sidang:
        if (eligibility.isEligible && !existing) {
          hasChange = true;
          const assignment = studentAdvisors.find(sa => String(sa.student_nim || '').trim() === nim);
          const adv1 = advisors.find(a => a.nip === assignment?.dospem1_nip);
          const adv2 = advisors.find(a => a.nip === assignment?.dospem2_nip);

          const autoEntry = {
            id: `sch-auto-${nim}`,
            mhs_nim: nim,
            mhs_nama: std.nama,
            prodi: std.prodi || 'D3 Manajemen Informatika',
            judul: eligibility.judul || '',
            jenis_sidang: 'Sidang Akhir',
            tanggal: '', // Kosong menunggu pengaturan dari Kaprodi
            waktu_mulai: '',
            waktu_selesai: '',
            ruangan: '',
            ketua_penguji_nama: '',
            ketua_penguji_nip: '',
            pembimbing1_nama: adv1?.nama || '',
            pembimbing1_nip: adv1?.nip || '',
            pembimbing2_nama: adv2?.nama || '',
            pembimbing2_nip: adv2?.nip || '',
            sekretaris_nama: adv1?.nama || '',
            sekretaris_nip: adv1?.nip || '',
            penguji1_nama: '',
            penguji1_nip: '',
            penguji2_nama: '',
            penguji2_nip: '',
            penguji_list: [],
            status: 'diajukan', // Status awal masuk tabel: "Diajukan"
            catatan: `Mahasiswa otomatis masuk ke jadwal sidang setelah memenuhi syarat minimal ${minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor()}x bimbingan per pembimbing dan disetujui Diterima oleh kedua pembimbing.`,
            link_berkas: '',
            created_at: new Date().toISOString()
          };
          currentList.unshift(autoEntry);
          currentMap.set(nim, autoEntry);
        }
      });

      if (hasChange) {
        defenseSchedulesRef.current = currentList;
        try { localStorage.setItem('simta_defense_schedules', JSON.stringify(currentList)); } catch { }
        return currentList;
      }
      return prev;
    });
  }, [consultations, thesisTitles, studentAdvisors, advisors, minSessionsRequirement, adminCmsHydrated, accountsVersion, dismissedAutoScheduleVersion]);

  // Sinkronkan otomatis judul TA terbaru mahasiswa ke entri jadwal sidang yang masih kosong/placeholder atau belum selesai
  useEffect(() => {
    if ((!Array.isArray(thesisTitles) || thesisTitles.length === 0) && (!Array.isArray(studentAdvisors) || studentAdvisors.length === 0)) {
      return;
    }
    if (!Array.isArray(defenseSchedules) || defenseSchedules.length === 0) {
      return;
    }

    let hasChange = false;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    const updated = defenseSchedules.map(sch => {
      if (!sch || !sch.mhs_nim) return sch;
      const resolvedJudul = resolveDefenseScheduleTitle(sch, thesisTitles, studentAdvisors);
      if (!isPlaceholderThesisTitle(resolvedJudul) && String(sch.judul || '').trim() !== resolvedJudul) {
        hasChange = true;
        return {
          ...sch,
          judul: resolvedJudul,
          updated_at: nowIso,
          _localUpdatedAt: nowMs
        };
      }
      return sch;
    });

    if (!hasChange) return;

    defenseSchedulesRef.current = updated;
    setDefenseSchedules(updated);
    try { localStorage.setItem('simta_defense_schedules', JSON.stringify(updated)); } catch { }

    if (adminCmsHydrated) {
      const role = String(currentUserRef.current?.role || '').toLowerCase();
      if (role === 'kaprodi' || role === 'admin') {
        persistDefenseSchedulesToServer(updated);
      }
    }
  }, [thesisTitles, studentAdvisors, defenseSchedules, adminCmsHydrated]);

  // Auto-reconcile notifications for Thesis Title Submissions & Updates (Dosen)
  useEffect(() => {
    if (!thesisTitles || thesisTitles.length === 0 || !currentUser) return;

    const readIds = getReadNotificationIds();

    if (currentUser.role === 'dosen') {
      const activeTitlesForDosen = thesisTitles.filter(t =>
        t && t.judul && t.judul.trim() && t.judul !== '-' &&
        t.status !== 'ditolak' &&
        isLecturerForThesisTitle(t, currentUser)
      );

      if (activeTitlesForDosen.length > 0) {
        setNotifications(currNotifs => {
          let updatedNotifs = [...currNotifs];
          let changed = false;

          activeTitlesForDosen.forEach(title => {
            const pembRole = getLecturerRoleForThesisTitle(title, currentUser);
            const latestRev = getLatestStudentRevision(title);

            // Jika ada revisi judul/abstrak oleh mahasiswa
            if (latestRev) {
              const revNotifId = `notif-thesis-rev-${title.id}-${latestRev.id || latestRev.tanggal}`;
              if (!readIds.has(revNotifId) && !readIds.has(`notif-thesis-rev-${title.id}`)) {
                const exists = updatedNotifs.some(n =>
                  n.id === revNotifId ||
                  (String(n.related_id) === String(title.id) && n.related_type === 'thesis_title_revised')
                );
                if (!exists) {
                  const notifItem = {
                    id: revNotifId,
                    profile_id: currentUser.id || currentUser.nip,
                    recipient_role: 'dosen',
                    recipient_nip: String(currentUser.nip || currentUser.nim || '').trim(),
                    dosen_nama: currentUser.nama,
                    student_name: title.mhs_nama || 'Mahasiswa',
                    student_nim: String(title.mhs_nim || '').trim(),
                    thesis_title: title.judul,
                    related_type: 'thesis_title_revised',
                    related_id: title.id,
                    title: 'Pembaruan Judul Mahasiswa',
                    message: `Mahasiswa bimbingan Anda, ${title.mhs_nama || 'Mahasiswa'} (${title.mhs_nim || ''}) telah melakukan perubahan usulan pada judul tugas akhir.`,
                    action_url: '/dosen/validasi-judul',
                    badge_label: 'Revisi Judul',
                    is_read: false,
                    is_email_sent: true,
                    created_at: latestRev.tanggal || title.updated_at || new Date().toISOString()
                  };
                  updatedNotifs.unshift(notifItem);
                  changed = true;
                }
              }
            }

            // Notifikasi pengajuan awal (jika belum disetujui Pembimbing 1)
            const subNotifId = `notif-thesis-sub-${title.id}`;
            const isApproved = title.status === 'disetujui' || title.rekomendasi_dospem_status === 'direkomendasikan';
            if (!isApproved && !readIds.has(subNotifId) && !readIds.has(`notif-${title.id}`)) {
              const exists = updatedNotifs.some(n =>
                n.id === subNotifId ||
                (String(n.related_id) === String(title.id) && (n.related_type === 'thesis_title' || n.related_type === 'thesis_title_revised'))
              );
              if (!exists) {
                const notifItem = {
                  id: subNotifId,
                  profile_id: currentUser.id || currentUser.nip,
                  recipient_role: 'dosen',
                  recipient_nip: String(currentUser.nip || currentUser.nim || '').trim(),
                  dosen_nama: currentUser.nama,
                  student_name: title.mhs_nama || 'Mahasiswa',
                  student_nim: String(title.mhs_nim || '').trim(),
                  thesis_title: title.judul,
                  related_type: 'thesis_title',
                  related_id: title.id,
                  title: 'Pengajuan Judul Mahasiswa',
                  message: `Mahasiswa bimbingan Anda, ${title.mhs_nama || 'Mahasiswa'} (${title.mhs_nim || ''}) telah melakukan pengajuan usulan pada judul tugas akhir.`,
                  action_url: '/dosen/validasi-judul',
                  badge_label: 'Judul TA',
                  is_read: false,
                  is_email_sent: true,
                  created_at: title.created_at || new Date().toISOString()
                };
                updatedNotifs.unshift(notifItem);
                changed = true;
              }
            }
          });

          if (changed) {
            try { localStorage.setItem('simta_notifications', JSON.stringify(updatedNotifs)); } catch {}
            return updatedNotifs;
          }
          return currNotifs;
        });
      }
    }
  }, [thesisTitles, currentUser, studentAdvisors, advisors]);

  // Reset per-session defense toast cache when active user switches
  useEffect(() => {
    shownDefenseToastIdsRef.current.clear();
  }, [currentUser?.id, currentUser?.nim, currentUser?.nip, currentUser?.role]);

  // Auto-reconcile student defense schedule notification & popup on login / schedule sync
  useEffect(() => {
    if (!adminCmsHydrated || currentUser?.role !== 'mahasiswa') return;
    const studentNim = String(currentUser.nim || '').trim();
    if (!studentNim) return;

    const studentTitle = (thesisTitles || []).find(t => String(t.mhs_nim || '').trim() === studentNim) || null;
    const { primary, isAssigned } = getPrimaryStudentDefenseSchedule({
      defenseSchedules,
      thesisTitle: studentTitle,
      nim: studentNim,
    });

    if (!isAssigned || !primary || primary.status === 'selesai') return;

    const notifItem = buildStudentDefenseNotification(primary, false);
    if (!notifItem) return;

    const readIds = getReadNotificationIds(currentUser);
    if (readIds.has(String(notifItem.id))) return;

    setNotifications(currNotifs => {
      if (currNotifs.some(n => String(n.id) === String(notifItem.id))) {
        return currNotifs;
      }
      const next = [notifItem, ...currNotifs];
      try { localStorage.setItem('simta_notifications', JSON.stringify(next)); } catch {}
      return next;
    });

    if (!shownDefenseToastIdsRef.current.has(notifItem.id)) {
      shownDefenseToastIdsRef.current.add(notifItem.id);
      triggerRealtimeToast(notifItem, `defense-toast:${notifItem.id}`);
    }
  }, [adminCmsHydrated, currentUser, defenseSchedules, thesisTitles]);

  const studentAccounts = useMemo(() => {
    if (mhsAccountsCacheRef?.current) {
      mhsAccountsCacheRef.current = null;
    }
    return getAllMahasiswaAccounts();
  }, [accountsVersion, dbProfiles, studentAdvisors]);

  return (
    <AuthContext.Provider value={{
      currentUser,
      setCurrentUser,
      syncSessionWithServerUser,
      normalizeUserRole,
      updateUserProfile,
      isAuthenticated,
      login,
      logout,
      registerStudent,
      dbProfiles,
      accountsVersion,
      studentAccounts,
      masterStudents: studentAccounts,
      getAllMahasiswaAccounts,
      getAllDosenAccounts,
      addMahasiswaAccount,
      batchImportMahasiswa,
      updateMahasiswaAccount,
      deleteMahasiswaAccount,
      resetMahasiswaPassword,
      addDosenAccount,
      batchImportDosen,
      updateDosenAccount,
      deleteDosenAccount,
      resetDosenPassword,
      passwordResetRequests,
      passwordResetLogs,
      checkUserIdentityInDatabase,
      submitPasswordResetRequest,
      adminCreatePasswordResetRequest,
      approvePasswordResetRequest,
      resendPasswordResetEmail,
      rejectPasswordResetRequest,
      verifyPasswordResetToken,
      completePasswordReset,
      deletePasswordResetRequest,
      requestPasswordReset,
      confirmPasswordReset,
      getAllRegisteredStudents,
      addStudentUser,
      updateStudentUser,
      deleteStudentUser,
      thesisTitles,
      historicalTitles,
      thesisStages,
      bookings,
      rooms,
      setRooms,
      buildings,
      roomPriorities,
      setRoomPriorities,
      notifications,
      departments,
      addDepartment,
      thesisArchives,
      addRepositoryArchive,
      updateRepositoryArchive,
      deleteRepositoryArchive,
      batchImportRepositoryArchives,
      thesisRepositories,
      uploadThesisRepository,
      reviewRepositoryKaprodi,
      publishRepositoryAdmin,
      consultations,
      addConsultation,
      updateConsultation,
      reviewConsultation,
      advisors,
      studentAdvisors,
      addAdvisor,
      updateAdvisor,
      deleteAdvisor,
      bulkImportAdvisors,
      assignStudentAdvisors,
      bulkAssignStudentAdvisors,
      getStudentAdvisors,
      isTargetAdvisorForConsultation,
      addThesisTitle,
      updateThesisSubmission,
      cancelThesisTitle,
      validateThesisTitleDosen,
      reviewThesisTitle,
      addProdiRevisionNote,
      reviseThesisTitle,
      setThesisTitleFix,
      remindAdvisorAboutThesis,
      updateThesisAcademicStatus,
      updateThesisTitleAdvisors,
      confirmThesisAdvisors,
      confirmAllThesisAdvisors,
      markAllNotificationsAsRead,
      bulkImportHistorical,
      addBooking,
      reviewBooking,
      addRoom,
      updateRoom,
      deleteRoom,
      systemActivities,
      logSystemActivity,
      adminDocuments,
      addAdminDocument,
      updateAdminDocument,
      deleteAdminDocument,
      adminCmsContents,
      addAdminCms,
      updateAdminCms,
      deleteAdminCms,
      adminTemplates,
      addAdminTemplate,
      updateAdminTemplate,
      deleteAdminTemplate,
      adminSops,
      setAdminSops,
      addAdminSop,
      updateAdminSop,
      deleteAdminSop,
      defenseSchedules,
      addDefenseSchedule,
      updateDefenseSchedule,
      deleteDefenseSchedule,
      bimbinganReminderLogs,
      sendBimbinganCadenceReminder,
      sendBatchBimbinganCadenceReminders,
      triggerSystemAutoReminders,
      submissionBroadcastLogs,
      sendBroadcastSubmissionReminder,
      latestRealtimeNotif,
      dismissRealtimeNotif,
      markNotificationsAsRead,
      markNotificationAsRead,
      deleteNotification: markNotificationAsRead,
      triggerRealtimeTestNotif: () => {
        const sample = thesisTitles[0] || {
          id: 'test-' + Date.now(),
          mhs_nama: 'Aulia Azzahra',
          mhs_nim: '09010182428002',
          judul: 'Rancang Bangun Sistem Monitoring Skripsi dan Tugas Akhir Real-Time FASILKOM UNSRI'
        };
        const testNotif = {
          id: `notif-test-${Date.now()}-kaprodi`,
          profile_id: 'user-kaprodi-abdiansah',
          recipient_role: 'kaprodi',
          related_type: 'thesis_title',
          related_id: sample.id,
          title: 'Pengajuan Judul Baru Masuk Tahap Tinjauan',
          message: `${sample.mhs_nama} (${sample.mhs_nim}) mengajukan judul: "${sample.judul}". Otomatis masuk tahap peninjauan rapat Prodi.`,
          student_name: sample.mhs_nama,
          student_nim: sample.mhs_nim,
          thesis_title: sample.judul,
          action_url: `/kaprodi/titles/${sample.id}`,
          is_read: false,
          created_at: new Date().toISOString()
        };
        setNotifications(prev => [testNotif, ...prev]);
        setLatestRealtimeNotif(testNotif);
        playNotificationSound();
        broadcastRealtimeNotification('THESIS_TITLE_SUBMITTED', {
          title: sample,
          notif: testNotif
        });
      },
      activeRealtimeAlert,
      triggerRealtimeAlert,
      dismissRealtimeAlert,
      realtimeNotifEnabled,
      setRealtimeNotifEnabled,
      soundEnabled,
      setSoundEnabled,
      playNotificationSound,
      minSessionsRequirement,
      updateMinSessionsRequirement,
      sessionConflict,
      clearSessionConflict,
      reportSessionConflict,
      consultationsHydrated
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
