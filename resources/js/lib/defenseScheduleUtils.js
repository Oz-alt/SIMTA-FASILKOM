/**
 * Shared helpers for normalizing, matching, formatting, and notifying
 * student defense schedules across desktop, mobile, and real-time toasts.
 */

export const normalizeDefenseScheduleStatus = (status = '', hasDate = false) => {
  const raw = String(status || '').toLowerCase().trim();
  if (!raw || raw === 'terjadwal') {
    return hasDate ? 'dijadwalkan' : 'diajukan';
  }
  return raw;
};

export const normalizeDefenseScheduleRecord = (record) => {
  if (!record || typeof record !== 'object') return null;
  const hasScheduleSlot = Boolean(String(record.tanggal || '').trim() && String(record.ruangan || '').trim());
  return {
    ...record,
    mhs_nim: String(record.mhs_nim || '').trim(),
    status: normalizeDefenseScheduleStatus(record.status, hasScheduleSlot),
  };
};

export const isAssignedDefenseSchedule = (record) => {
  if (!record) return false;
  const status = normalizeDefenseScheduleStatus(record.status, Boolean(record.tanggal));
  return Boolean(
    String(record.tanggal || '').trim() &&
    String(record.ruangan || '').trim() &&
    (status === 'dijadwalkan' || status === 'terjadwal' || status === 'selesai')
  );
};

export const formatDefenseScheduleDate = (dateStr = '') => {
  const clean = String(dateStr || '').trim();
  if (!clean) return '-';

  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const parsed = isoMatch
    ? new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
    : new Date(clean);

  if (Number.isNaN(parsed.getTime())) {
    return clean;
  }

  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return clean;
  }
};

export const formatDefenseTimeRange = (start = '', end = '') => {
  const cleanStart = String(start || '').trim();
  const cleanEnd = String(end || '').trim();
  if (cleanStart && cleanEnd) {
    return `${cleanStart} – ${cleanEnd} WIB`;
  }
  if (cleanStart) {
    return `${cleanStart} WIB`;
  }
  return '-';
};

const statusPriority = (sch) => {
  const status = normalizeDefenseScheduleStatus(sch?.status, Boolean(sch?.tanggal));
  if (status === 'dijadwalkan' && isAssignedDefenseSchedule(sch)) return 4;
  if (status === 'selesai' && isAssignedDefenseSchedule(sch)) return 3;
  if (status === 'diajukan') return 2;
  if (status === 'dibatalkan') return 0;
  return 1;
};

/**
 * Resolves the student's relevant defense schedules from `defenseSchedules`
 * and `thesisTitle.jadwal_sidang` fallback.
 */
export const getStudentDefenseSchedules = ({ defenseSchedules = [], thesisTitle = null, nim = '' } = {}) => {
  const cleanNim = String(nim || '').trim();
  if (!cleanNim) return [];

  const matched = (defenseSchedules || [])
    .filter((sch) => sch && String(sch.mhs_nim || '').trim() === cleanNim && sch.id !== 'sch-1' && sch.id !== 'sch-2')
    .map(normalizeDefenseScheduleRecord)
    .filter(Boolean);

  if (matched.length === 0 && thesisTitle?.jadwal_sidang && typeof thesisTitle.jadwal_sidang === 'object') {
    const fromTitle = normalizeDefenseScheduleRecord({
      id: thesisTitle.jadwal_sidang.id || `sch-title-${cleanNim}`,
      mhs_nim: cleanNim,
      mhs_nama: thesisTitle.mhs_nama || 'Mahasiswa',
      prodi: thesisTitle.prodi || 'D3 Manajemen Informatika',
      judul: thesisTitle.judul || '',
      ...thesisTitle.jadwal_sidang,
    });
    if (fromTitle) {
      matched.push(fromTitle);
    }
  }

  return matched.sort((a, b) => {
    const prioDiff = statusPriority(b) - statusPriority(a);
    if (prioDiff !== 0) return prioDiff;
    const tA = new Date(a.updated_at || a.created_at || a.tanggal || 0).getTime() || 0;
    const tB = new Date(b.updated_at || b.created_at || b.tanggal || 0).getTime() || 0;
    return tB - tA;
  });
};

export const getPrimaryStudentDefenseSchedule = (params = {}) => {
  const all = getStudentDefenseSchedules(params);
  const nonCancelled = all.filter((s) => s.status !== 'dibatalkan');
  const active = nonCancelled.find(isAssignedDefenseSchedule) || null;
  const pending = !active ? nonCancelled.find((s) => s.status === 'diajukan') || null : null;
  return {
    primary: active || pending || null,
    isAssigned: Boolean(active),
    isPending: Boolean(pending),
    all: nonCancelled,
  };
};

export const buildDefenseScheduleSignature = (schedule = {}) => {
  const status = normalizeDefenseScheduleStatus(schedule.status, Boolean(schedule.tanggal));
  return [
    String(schedule.tanggal || '').trim(),
    String(schedule.waktu_mulai || '').trim(),
    String(schedule.waktu_selesai || '').trim(),
    String(schedule.ruangan || '').trim(),
    String(schedule.jenis_sidang || '').trim(),
    status,
  ].join('|');
};

export const normalizeDefenseCommitteeList = (list = []) => {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      if (typeof item === 'string') {
        const cleanNama = item.trim();
        return cleanNama ? { nip: '', nama: cleanNama } : null;
      }
      if (!item || typeof item !== 'object') return null;
      const nip = String(item.nip || '').trim();
      const nama = String(item.nama || item.name || '').trim();
      if (!nip && !nama) return null;
      return { nip, nama };
    })
    .filter(Boolean);
};

/**
 * Resolves canonical defense committee roles across both legacy schedules
 * (sekretaris = Dospem 1, penguji1 = Dospem 2, penguji2 = extra examiner)
 * and structured schedules (pembimbing1, pembimbing2, ketua, penguji_list).
 */
export const resolveDefenseCommittee = (schedule = null, fallbackAdvisors = {}) => {
  const s = schedule && typeof schedule === 'object' ? schedule : {};
  const fb1 = fallbackAdvisors?.dospem1 || {};
  const fb2 = fallbackAdvisors?.dospem2 || {};

  const usesStructuredFormat =
    Array.isArray(s.penguji_list) ||
    Boolean(String(s.pembimbing1_nama || '').trim()) ||
    Boolean(String(s.pembimbing2_nama || '').trim());

  const pembimbing1Nama =
    String(s.pembimbing1_nama || fb1.nama || s.sekretaris_nama || '').trim();
  const pembimbing1Nip =
    String(s.pembimbing1_nip || fb1.nip || s.sekretaris_nip || '').trim();

  const pembimbing2Nama = usesStructuredFormat
    ? String(s.pembimbing2_nama || fb2.nama || '').trim()
    : String(fb2.nama || s.penguji1_nama || '').trim();
  const pembimbing2Nip = usesStructuredFormat
    ? String(s.pembimbing2_nip || fb2.nip || '').trim()
    : String(fb2.nip || s.penguji1_nip || '').trim();

  const ketuaNama = String(s.ketua_penguji_nama || '').trim();
  const ketuaNip = String(s.ketua_penguji_nip || '').trim();

  let examiners = normalizeDefenseCommitteeList(s.penguji_list);
  if (examiners.length === 0) {
    if (usesStructuredFormat) {
      if (s.penguji1_nama || s.penguji1_nip) {
        examiners.push({
          nip: String(s.penguji1_nip || '').trim(),
          nama: String(s.penguji1_nama || '').trim(),
        });
      }
      if (s.penguji2_nama || s.penguji2_nip) {
        examiners.push({
          nip: String(s.penguji2_nip || '').trim(),
          nama: String(s.penguji2_nama || '').trim(),
        });
      }
    } else {
      // Legacy schema stored Dospem 2 inside penguji1_* unless it was distinct from pembimbing2.
      const p1Nama = String(s.penguji1_nama || '').trim();
      const p1Nip = String(s.penguji1_nip || '').trim();
      const p1MatchesDospem2 =
        Boolean(pembimbing2Nama) &&
        ((p1Nip && pembimbing2Nip && p1Nip === pembimbing2Nip) ||
          (p1Nama && p1Nama.toLowerCase() === pembimbing2Nama.toLowerCase()));
      if ((p1Nama || p1Nip) && !p1MatchesDospem2) {
        examiners.push({ nip: p1Nip, nama: p1Nama });
      }
      if (s.penguji2_nama || s.penguji2_nip) {
        examiners.push({
          nip: String(s.penguji2_nip || '').trim(),
          nama: String(s.penguji2_nama || '').trim(),
        });
      }
    }
  }

  return {
    pembimbing1: { nip: pembimbing1Nip, nama: pembimbing1Nama },
    pembimbing2: { nip: pembimbing2Nip, nama: pembimbing2Nama },
    ketua: { nip: ketuaNip, nama: ketuaNama },
    examiners: examiners.filter((ex) => Boolean(ex.nama || ex.nip)),
  };
};

/**
 * Builds the canonical student notification payload for a scheduled or updated defense.
 */
export const buildStudentDefenseNotification = (schedule, isUpdate = false) => {
  if (!schedule) return null;
  const studentNim = String(schedule.mhs_nim || '').trim();
  if (!studentNim) return null;

  const committee = resolveDefenseCommittee(schedule);
  const signature = buildDefenseScheduleSignature(schedule);
  const notifId = `notif-defense-mhs-${schedule.id || studentNim}-${signature}`;
  const dateLabel = formatDefenseScheduleDate(schedule.tanggal);
  const timeLabel = formatDefenseTimeRange(schedule.waktu_mulai, schedule.waktu_selesai);
  const roomLabel = String(schedule.ruangan || '-').trim();
  const stageLabel = String(schedule.jenis_sidang || 'Sidang Tugas Akhir').trim();

  return {
    id: notifId,
    profile_id: studentNim,
    recipient_role: 'mahasiswa',
    recipient_nim: studentNim,
    student_nim: studentNim,
    student_name: schedule.mhs_nama || 'Mahasiswa',
    related_type: 'defense_schedule',
    related_id: schedule.id || `sch-${studentNim}`,
    schedule_id: schedule.id || `sch-${studentNim}`,
    jenis_sidang: stageLabel,
    tanggal: String(schedule.tanggal || '').trim(),
    waktu_mulai: String(schedule.waktu_mulai || '').trim(),
    waktu_selesai: String(schedule.waktu_selesai || '').trim(),
    ruangan: roomLabel,
    pembimbing1_nama: committee.pembimbing1.nama,
    pembimbing2_nama: committee.pembimbing2.nama,
    ketua_penguji_nama: committee.ketua.nama,
    sekretaris_nama: committee.pembimbing1.nama || schedule.sekretaris_nama || '',
    penguji1_nama: committee.examiners[0]?.nama || schedule.penguji1_nama || '',
    penguji2_nama: committee.examiners[1]?.nama || schedule.penguji2_nama || '',
    penguji_list: committee.examiners,
    catatan: schedule.catatan || '',
    title: isUpdate ? 'Pembaruan Jadwal Sidang TA' : 'Jadwal Sidang TA Ditetapkan!',
    message: `${stageLabel} Anda dijadwalkan pada ${dateLabel} pukul ${timeLabel} di ${roomLabel}.`,
    action_url: '/dashboard',
    badge_label: 'Jadwal Sidang',
    icon_type: 'calendar',
    is_read: false,
    is_email_sent: true,
    created_at: schedule.updated_at || schedule.created_at || new Date().toISOString(),
  };
};

const normalizeScheduleNim = (val = '') => String(val || '').trim().replace(/^'+/, '');

export const DEFAULT_UNREGISTERED_THESIS_TITLE = 'Judul Tugas Akhir Belum Terdaftar';

export const isPlaceholderThesisTitle = (rawJudul = '') => {
  const clean = String(rawJudul || '').trim();
  if (!clean || clean === '-' || clean === '--') return true;
  const lower = clean.toLowerCase();
  return (
    lower === 'judul tugas akhir' ||
    lower === 'judul tugas akhir belum terdaftar' ||
    lower === 'belum ada judul' ||
    lower === 'belum terdaftar'
  );
};

/**
 * Resolves a student's canonical active thesis title from `thesisTitles`
 * with fallback to `studentAdvisors.judul_ta`, skipping empty/rejected/placeholder entries.
 */
export const resolveStudentThesisTitle = ({
  nim = '',
  profileId = '',
  thesisTitles = [],
  studentAdvisors = [],
} = {}) => {
  const cleanNim = normalizeScheduleNim(nim);
  const cleanProfileId = String(profileId || '').trim();

  const matches = (thesisTitles || []).filter((t) => {
    if (!t || t.status === 'ditolak' || isPlaceholderThesisTitle(t.judul)) return false;
    const tNim = normalizeScheduleNim(t.mhs_nim);
    const tProf = String(t.profile_id || '').trim();
    return Boolean(
      (cleanNim && tNim === cleanNim) ||
      (cleanProfileId && tProf && tProf === cleanProfileId)
    );
  });

  const preferred =
    matches.find((t) => t.status === 'disetujui' || t.status === 'judul_fix') ||
    matches[0] ||
    null;
  if (preferred && !isPlaceholderThesisTitle(preferred.judul)) {
    return String(preferred.judul).trim();
  }

  if (cleanNim) {
    const advRec = (studentAdvisors || []).find(
      (sa) => sa && normalizeScheduleNim(sa.student_nim) === cleanNim
    );
    if (advRec && !isPlaceholderThesisTitle(advRec.judul_ta)) {
      return String(advRec.judul_ta).trim();
    }
  }

  return '';
};

/**
 * Resolves the display/payload thesis title for a defense schedule record,
 * preferring live student title data whenever the schedule title is empty, placeholder,
 * or not yet completed (`status !== 'selesai'`).
 */
export const resolveDefenseScheduleTitle = (
  schedule = null,
  thesisTitles = [],
  studentAdvisors = [],
  profileId = ''
) => {
  const s = schedule && typeof schedule === 'object' ? schedule : {};
  const existing = String(s.judul || '').trim();
  const isFinished = String(s.status || '').toLowerCase().trim() === 'selesai';

  if (isFinished && !isPlaceholderThesisTitle(existing)) {
    return existing;
  }

  const liveTitle = resolveStudentThesisTitle({
    nim: s.mhs_nim || '',
    profileId: profileId || s.profile_id || '',
    thesisTitles,
    studentAdvisors,
  });

  if (liveTitle) {
    return liveTitle;
  }

  if (!isPlaceholderThesisTitle(existing)) {
    return existing;
  }

  return DEFAULT_UNREGISTERED_THESIS_TITLE;
};

