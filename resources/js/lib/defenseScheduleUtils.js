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

/**
 * Builds the canonical student notification payload for a scheduled or updated defense.
 */
export const buildStudentDefenseNotification = (schedule, isUpdate = false) => {
  if (!schedule) return null;
  const studentNim = String(schedule.mhs_nim || '').trim();
  if (!studentNim) return null;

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
    ketua_penguji_nama: schedule.ketua_penguji_nama || '',
    sekretaris_nama: schedule.sekretaris_nama || '',
    penguji1_nama: schedule.penguji1_nama || '',
    penguji2_nama: schedule.penguji2_nama || '',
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

