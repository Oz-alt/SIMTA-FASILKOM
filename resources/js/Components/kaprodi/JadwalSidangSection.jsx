import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Head } from '@inertiajs/react';
import { useAuth } from '../../context/AuthContext.jsx';
import { getMinSessionsPerAdvisor, checkStudentDefenseEligibility } from '../../lib/consultationUtils.js';
import { getStudentAngkatan } from '../../lib/academicUtils.js';
import { getStudentCredential, getCachedStudentCredential, normalizeStudentAngkatan } from '../../services/studentCredentials.js';
import { exportToExcel, parseExcelFile } from '../../lib/excelUtils.js';
import {
  buildFormalScheduleExportRows,
  exportDefenseSchedulesToFormalExcel,
  exportDefenseSchedulesToFormalPdf
} from '../../lib/defenseScheduleExport.js';
import unsriLogo from '../../assets/photo/unsri logo.png';
import {
  DEFAULT_UNREGISTERED_THESIS_TITLE,
  formatDefenseScheduleDate,
  formatDefenseTimeRange,
  isPlaceholderThesisTitle,
  resolveDefenseCommittee,
  resolveDefenseScheduleTitle,
  resolveStudentThesisTitle
} from '../../lib/defenseScheduleUtils.js';
import {
  CalendarDays,
  Clock,
  MapPin,
  Users,
  UserCheck,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  Edit2,
  Eye,
  Trash2,
  FileText,
  X,
  Sparkles,
  Building2,
  ChevronDown,
  ExternalLink,
  BookOpen,
  GraduationCap,
  ArrowLeft,
  Lock,
  Mail,
  Send,
  Upload,
  Download,
  FileSpreadsheet,
  Check
} from 'lucide-react';

export default function JadwalSidangSection({ showHeaderBanner = true, initialScheduleId = null }) {
  const {
    currentUser,
    defenseSchedules,
    addDefenseSchedule,
    updateDefenseSchedule,
    deleteDefenseSchedule,
    advisors,
    studentAdvisors,
    getAllRegisteredStudents,
    accountsVersion,
    minSessionsRequirement,
    thesisTitles,
    consultations,
    rooms
  } = useAuth();

  // View Mode: 'list' (tabel & ringkasan) | 'form' (halaman penuh formulir) | 'detail' (halaman khusus detail & dewan penguji)
  const [viewMode, setViewMode] = useState(initialScheduleId ? 'detail' : 'list');

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [roomFilter, setRoomFilter] = useState('all');

  // Form & Detail State
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [selectedSchedule, setSelectedSchedule] = useState(initialScheduleId ? { id: initialScheduleId } : null);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState('success');
  const [confirmAction, setConfirmAction] = useState(null);
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  // Import Excel State
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState([]);
  const [importError, setImportError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const importFileRef = useRef(null);

  // Export Dropdown State
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const exportMenuRef = useRef(null);

  useEffect(() => {
    if (!isExportMenuOpen) return;
    const handleOutsideClick = (event) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target)) {
        setIsExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isExportMenuOpen]);

  const isUnsriStudentEmail = (val) => /@student\.unsri\.ac\.id$/i.test(String(val || '').trim());
  const pickActiveEmail = (...candidates) => {
    for (const c of candidates) {
      const clean = String(c || '').trim();
      if (clean && clean.includes('@') && !isUnsriStudentEmail(clean)) return clean;
    }
    return '';
  };

  // Form Initial State
  const initialFormState = {
    mhs_nim: '',
    mhs_nama: '',
    mhs_email: '',
    prodi: 'D3 Manajemen Informatika',
    judul: '',
    jenis_sidang: 'Seminar Proposal',
    tanggal: new Date().toISOString().split('T')[0],
    waktu_mulai: '09:00',
    waktu_selesai: '10:30',
    ruangan: 'Ruang Sidang MI',
    pembimbing1_nama: '',
    pembimbing1_nip: '',
    pembimbing2_nama: '',
    pembimbing2_nip: '',
    ketua_penguji_nama: '',
    ketua_penguji_nip: '',
    sekretaris_nama: '',
    sekretaris_nip: '',
    penguji1_nama: '',
    penguji1_nip: '',
    penguji2_nama: '',
    penguji2_nip: '',
    penguji_list: [{ nip: '', nama: '' }],
    status: 'terjadwal',
    catatan: '',
    link_berkas: ''
  };

  const [formData, setFormData] = useState(initialFormState);
  const [selectedStudentNim, setSelectedStudentNim] = useState('');
  const [loadedLocks, setLoadedLocks] = useState({
    email: false,
    judul: false,
    pembimbing1: false,
    pembimbing2: false
  });
  const [isCustomRoom, setIsCustomRoom] = useState(false);
  const CUSTOM_ROOM_VALUE = '__lainnya__';

  const isStudentIdentityLocked = Boolean(editingSchedule || selectedStudentNim);
  const isEmailLocked = Boolean(isStudentIdentityLocked && loadedLocks.email);
  const isJudulLocked = Boolean(isStudentIdentityLocked && loadedLocks.judul);
  const isPembimbing1Locked = Boolean(isStudentIdentityLocked && loadedLocks.pembimbing1);
  const isPembimbing2Locked = Boolean(isStudentIdentityLocked && loadedLocks.pembimbing2);

  // Student list for autocomplete dropdown
  const registeredStudents = useMemo(() => {
    return getAllRegisteredStudents ? getAllRegisteredStudents() : [];
  }, [getAllRegisteredStudents, accountsVersion]);

  // Hanya mahasiswa yang siap sidang (minimal bimbingan per pembimbing terpenuhi & di-ACC kedua pembimbing)
  const eligibleStudents = useMemo(() => {
    const minPerAdvisor = minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor();
    return registeredStudents.filter(s => {
      const nim = String(s.nim || '').trim();
      if (!nim) return false;
      if (String(s.status || '').toLowerCase().trim() === 'lulus') return false;
      return checkStudentDefenseEligibility({
        studentNim: nim,
        consultations,
        thesisTitles,
        studentAdvisors,
        options: { minPerAdvisor }
      }).isEligible;
    });
  }, [registeredStudents, consultations, thesisTitles, studentAdvisors, minSessionsRequirement]);

  const resolveStudentAdvisors = (nim, stdRecord = null) => {
    const cleanNim = String(nim || '').trim();
    const std = stdRecord || registeredStudents.find(s => String(s.nim || '').trim() === cleanNim) || {};
    const assignment = (studentAdvisors || []).find(sa => String(sa.student_nim || '').trim() === cleanNim);

    const resolveOne = (nip, nama) => {
      const cleanNip = String(nip || '').trim();
      const cleanNama = String(nama || '').trim();
      const lowerNama = cleanNama.toLowerCase();
      const matched =
        (advisors || []).find(a => cleanNip && String(a.nip || '').trim() === cleanNip) ||
        (advisors || []).find(a => lowerNama && String(a.nama || '').trim().toLowerCase() === lowerNama);
      if (matched) return { nip: matched.nip || cleanNip, nama: matched.nama };
      if (cleanNama || cleanNip) return { nip: cleanNip, nama: cleanNama || `NIP. ${cleanNip}` };
      return null;
    };

    const adv1 = resolveOne(
      assignment?.dospem1_nip || std.pembimbing_1_nip,
      assignment?.dospem1_nama || std.pembimbing_1_nama || std.pembimbing_1
    );
    const adv2 = resolveOne(
      assignment?.dospem2_nip || std.pembimbing_2_nip,
      assignment?.dospem2_nama || std.pembimbing_2_nama || std.pembimbing_2
    );

    return { std, adv1, adv2 };
  };

  const resolveAngkatanForSchedule = (sch) => {
    const cleanNim = String(sch?.mhs_nim || '').trim().replace(/^'+/, '');
    const cred = cleanNim ? getCachedStudentCredential(cleanNim) : null;
    if (cred?.kelas) {
      const fromCred = normalizeStudentAngkatan(cred.kelas);
      if (fromCred) return fromCred;
    }
    const std = registeredStudents.find(s => String(s.nim || '').trim().replace(/^'+/, '') === cleanNim);
    const titleRec = (thesisTitles || []).find(t => String(t.mhs_nim || '').trim().replace(/^'+/, '') === cleanNim);
    return getStudentAngkatan({
      nim: cleanNim,
      angkatan: sch?.angkatan || titleRec?.angkatan || std?.angkatan,
      tahun_angkatan: std?.tahun_angkatan,
      kelas: std?.kelas || titleRec?.mhs_kelas || sch?.mhs_kelas || '',
    });
  };

  const formatScheduleDateShort = (dateStr) => {
    const clean = String(dateStr || '').trim();
    if (!clean) return '';
    const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(clean);
    if (Number.isNaN(d.getTime())) return clean;
    return d.toLocaleDateString('id-ID', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  // Handle Toast
  const showToast = (msg, type = 'success') => {
    setToastType(type);
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), type === 'warning' ? 8000 : 4000);
  };

  // Buka Halaman Form Tambah
  const handleOpenAdd = () => {
    setSelectedSchedule(null);
    setEditingSchedule(null);
    setSelectedStudentNim('');
    setLoadedLocks({ email: false, judul: false, pembimbing1: false, pembimbing2: false });
    setFormData(initialFormState);
    setIsCustomRoom(false);
    setViewMode('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Buka Halaman Form Edit / Atur Jadwal
  const handleOpenEdit = (sch) => {
    setEditingSchedule(sch);
    setSelectedStudentNim(String(sch.mhs_nim || '').trim());
    setIsCustomRoom(Boolean(sch.ruangan) && !availableRooms.includes(sch.ruangan));
    // Jika status awalnya 'diajukan', form otomatis mengarahkan ke 'dijadwalkan' setelah Kaprodi menentukan tanggal & ruangan
    const nextStatus = (sch.status === 'diajukan' || !sch.tanggal) ? 'dijadwalkan' : (sch.status || 'dijadwalkan');
    const { std, adv1, adv2 } = resolveStudentAdvisors(sch.mhs_nim);
    const committee = resolveDefenseCommittee(sch, { dospem1: adv1, dospem2: adv2 });
    const resolvedEmail = pickActiveEmail(sch.mhs_email, std?.email);
    const resolvedJudul = resolveDefenseScheduleTitle(sch, thesisTitles, studentAdvisors, std?.id);
    const hasRegisteredJudul = !isPlaceholderThesisTitle(resolvedJudul);
    const examinerSlots = committee.examiners.length > 0
      ? committee.examiners.map(ex => ({ nip: ex.nip || '', nama: ex.nama || '' }))
      : [{ nip: '', nama: '' }];

    setLoadedLocks({
      email: Boolean(resolvedEmail),
      judul: hasRegisteredJudul,
      pembimbing1: Boolean(committee.pembimbing1.nama),
      pembimbing2: Boolean(committee.pembimbing2.nama)
    });

    setFormData({
      mhs_nim: sch.mhs_nim || '',
      mhs_nama: sch.mhs_nama || '',
      mhs_email: resolvedEmail,
      prodi: sch.prodi || 'D3 Manajemen Informatika',
      judul: hasRegisteredJudul ? resolvedJudul : '',
      jenis_sidang: sch.jenis_sidang || 'Sidang Akhir',
      tanggal: sch.tanggal || new Date().toISOString().split('T')[0],
      waktu_mulai: sch.waktu_mulai || '09:00',
      waktu_selesai: sch.waktu_selesai || '10:30',
      ruangan: sch.ruangan || 'Ruang Sidang MI',
      pembimbing1_nama: committee.pembimbing1.nama,
      pembimbing1_nip: committee.pembimbing1.nip,
      pembimbing2_nama: committee.pembimbing2.nama,
      pembimbing2_nip: committee.pembimbing2.nip,
      ketua_penguji_nama: committee.ketua.nama,
      ketua_penguji_nip: committee.ketua.nip,
      sekretaris_nama: committee.pembimbing1.nama,
      sekretaris_nip: committee.pembimbing1.nip,
      penguji1_nama: examinerSlots[0]?.nama || '',
      penguji1_nip: examinerSlots[0]?.nip || '',
      penguji2_nama: examinerSlots[1]?.nama || '',
      penguji2_nip: examinerSlots[1]?.nip || '',
      penguji_list: examinerSlots,
      status: nextStatus,
      catatan: sch.catatan || '',
      link_berkas: sch.link_berkas || ''
    });

    if (!resolvedEmail && sch.mhs_nim) {
      getStudentCredential(sch.mhs_nim, { fresh: true }).then((cred) => {
        const freshEmail = pickActiveEmail(cred?.email);
        if (freshEmail) {
          setFormData(prev => (
            prev.mhs_nim === sch.mhs_nim && !String(prev.mhs_email || '').trim()
              ? { ...prev, mhs_email: freshEmail }
              : prev
          ));
          setLoadedLocks(prev => ({ ...prev, email: true }));
        }
      }).catch(() => {});
    }

    setViewMode('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Buka Halaman Khusus Detail Jadwal & Dewan Penguji
  const handleOpenDetail = (sch) => {
    setSelectedSchedule(sch);
    setViewMode('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Handle Auto-fill when Student is selected
  const handleStudentSelect = (nim) => {
    const cleanNim = String(nim || '').trim();
    if (!cleanNim) {
      setSelectedStudentNim('');
      setLoadedLocks({ email: false, judul: false, pembimbing1: false, pembimbing2: false });
      setFormData(prev => ({
        ...prev,
        mhs_nim: '',
        mhs_nama: '',
        mhs_email: '',
        prodi: 'D3 Manajemen Informatika',
        judul: '',
        pembimbing1_nama: '',
        pembimbing1_nip: '',
        pembimbing2_nama: '',
        pembimbing2_nip: '',
        sekretaris_nama: '',
        sekretaris_nip: ''
      }));
      return;
    }

    const std = registeredStudents.find(s => String(s.nim || '').trim() === cleanNim);
    if (!std) return;

    const { adv1, adv2 } = resolveStudentAdvisors(cleanNim, std);

    // Find student's active registered thesis title
    const resolvedJudul = resolveStudentThesisTitle({
      nim: std.nim,
      profileId: std.id,
      thesisTitles,
      studentAdvisors
    });
    const initialEmail = pickActiveEmail(std.email);

    setSelectedStudentNim(std.nim);
    setLoadedLocks({
      email: Boolean(initialEmail),
      judul: Boolean(resolvedJudul),
      pembimbing1: Boolean(adv1?.nama),
      pembimbing2: Boolean(adv2?.nama)
    });

    setFormData(prev => ({
      ...prev,
      mhs_nim: std.nim,
      mhs_nama: std.nama,
      mhs_email: initialEmail,
      prodi: std.prodi || 'D3 Manajemen Informatika',
      judul: resolvedJudul,
      pembimbing1_nama: adv1 ? adv1.nama : '',
      pembimbing1_nip: adv1 ? adv1.nip : '',
      pembimbing2_nama: adv2 ? adv2.nama : '',
      pembimbing2_nip: adv2 ? adv2.nip : '',
      sekretaris_nama: adv1 ? adv1.nama : '',
      sekretaris_nip: adv1 ? adv1.nip : ''
    }));

    // Ambil email aktif terbaru mahasiswa dari backend (hasil verifikasi profil mahasiswa)
    getStudentCredential(std.nim, { fresh: true }).then((cred) => {
      const freshEmail = pickActiveEmail(cred?.email);
      if (freshEmail) {
        setFormData(prev => (prev.mhs_nim === std.nim ? { ...prev, mhs_email: freshEmail } : prev));
        setLoadedLocks(prev => ({ ...prev, email: true }));
      }
    }).catch(() => {});
  };

  const handleExaminerChange = (index, selectedNip) => {
    const adv = (advisors || []).find(a => String(a.nip || '').trim() === String(selectedNip || '').trim());
    setFormData(prev => {
      const nextList = Array.isArray(prev.penguji_list) && prev.penguji_list.length > 0
        ? [...prev.penguji_list]
        : [{ nip: '', nama: '' }];
      nextList[index] = {
        nip: selectedNip || '',
        nama: adv ? adv.nama : ''
      };
      return {
        ...prev,
        penguji_list: nextList,
        penguji1_nama: nextList[0]?.nama || '',
        penguji1_nip: nextList[0]?.nip || '',
        penguji2_nama: nextList[1]?.nama || '',
        penguji2_nip: nextList[1]?.nip || ''
      };
    });
  };

  const handleAddExaminer = () => {
    setFormData(prev => {
      const currentList = Array.isArray(prev.penguji_list) && prev.penguji_list.length > 0
        ? prev.penguji_list
        : [{ nip: '', nama: '' }];
      return {
        ...prev,
        penguji_list: [...currentList, { nip: '', nama: '' }]
      };
    });
  };

  const handleRemoveExaminer = (index) => {
    setFormData(prev => {
      const currentList = Array.isArray(prev.penguji_list) ? [...prev.penguji_list] : [{ nip: '', nama: '' }];
      if (currentList.length <= 1) {
        return {
          ...prev,
          penguji_list: [{ nip: '', nama: '' }],
          penguji1_nama: '',
          penguji1_nip: '',
          penguji2_nama: '',
          penguji2_nip: ''
        };
      }
      const nextList = currentList.filter((_, idx) => idx !== index);
      return {
        ...prev,
        penguji_list: nextList,
        penguji1_nama: nextList[0]?.nama || '',
        penguji1_nip: nextList[0]?.nip || '',
        penguji2_nama: nextList[1]?.nama || '',
        penguji2_nip: nextList[1]?.nip || ''
      };
    });
  };

  const sendDefenseScheduleEmail = async (schedulePayload, isUpdate = false) => {
    const targetEmail = String(schedulePayload.mhs_email || '').trim();
    if (!targetEmail) {
      return { success: false, message: 'Email aktif mahasiswa belum diisi.' };
    }
    if (isUnsriStudentEmail(targetEmail)) {
      return { success: false, message: 'Email @student.unsri.ac.id tidak dapat menerima notifikasi. Gunakan email aktif mahasiswa.' };
    }

    try {
      setIsSendingEmail(true);
      const csrfToken = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
      const committee = resolveDefenseCommittee(schedulePayload);
      const resolvedEmailJudul = resolveDefenseScheduleTitle(schedulePayload, thesisTitles, studentAdvisors);
      const response = await fetch('/api/defense-schedules/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {}),
        },
        body: JSON.stringify({
          email: targetEmail,
          mhs_nama: schedulePayload.mhs_nama,
          mhs_nim: schedulePayload.mhs_nim,
          prodi: schedulePayload.prodi,
          judul: resolvedEmailJudul,
          jenis_sidang: schedulePayload.jenis_sidang,
          tanggal: schedulePayload.tanggal,
          waktu_mulai: schedulePayload.waktu_mulai,
          waktu_selesai: schedulePayload.waktu_selesai,
          ruangan: schedulePayload.ruangan,
          pembimbing1_nama: committee.pembimbing1.nama,
          pembimbing2_nama: committee.pembimbing2.nama,
          ketua_penguji_nama: committee.ketua.nama,
          sekretaris_nama: committee.pembimbing1.nama,
          penguji1_nama: committee.examiners[0]?.nama || '',
          penguji2_nama: committee.examiners[1]?.nama || '',
          penguji_list: committee.examiners.map(e => e.nama).filter(Boolean),
          catatan: schedulePayload.catatan,
          link_berkas: schedulePayload.link_berkas,
          is_update: isUpdate,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.success) {
        return { success: true, message: result.message || `Email jadwal sidang terkirim ke ${targetEmail}.` };
      }
      return { success: false, message: result.message || 'Gagal mengirim email jadwal sidang.' };
    } catch (err) {
      return { success: false, message: err?.message || 'Gagal menghubungi server email.' };
    } finally {
      setIsSendingEmail(false);
    }
  };

  const timeStrToMinutes = (val) => {
    if (!val) return 0;
    const [h, m] = String(val).replace('.', ':').trim().split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  // Handle Form Submit (Kaprodi Atur Jadwal & Ruangan + Kirim Email ke Mahasiswa)
  const handleFormSubmit = async (e) => {
    e.preventDefault();

    if (!formData.mhs_nim || !formData.mhs_nama) {
      showToast('Mohon masukkan NIM dan Nama Mahasiswa.', 'error');
      return;
    }

    const trimmedEmail = String(formData.mhs_email || '').trim();
    if (!trimmedEmail) {
      showToast('Mohon isi Email Aktif Mahasiswa tujuan pengiriman undangan jadwal sidang.', 'error');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      showToast('Format Email Aktif Mahasiswa tidak valid.', 'error');
      return;
    }
    if (isUnsriStudentEmail(trimmedEmail)) {
      showToast('Email @student.unsri.ac.id tidak dapat menerima notifikasi sistem. Gunakan email aktif pribadi mahasiswa (misal Gmail).', 'error');
      return;
    }

    if (!formData.tanggal || !formData.waktu_mulai || !formData.waktu_selesai) {
      showToast('Mohon tentukan tanggal dan rentang waktu sidang.', 'error');
      return;
    }

    const startMinutes = timeStrToMinutes(formData.waktu_mulai);
    const endMinutes = timeStrToMinutes(formData.waktu_selesai);
    if (endMinutes <= startMinutes) {
      showToast('Rentang waktu tidak valid: Waktu Selesai sidang harus lebih besar dari Waktu Mulai sidang.', 'error');
      return;
    }

    if (!formData.ketua_penguji_nama) {
      showToast('Mohon pilih Ketua Penguji sidang.', 'error');
      return;
    }

    const activeExaminers = (formData.penguji_list || [])
      .map((ex) => ({
        nip: String(ex?.nip || '').trim(),
        nama: String(ex?.nama || '').trim()
      }))
      .filter((ex) => Boolean(ex.nip || ex.nama));

    // Validasi duplikasi dosen dalam susunan dewan penguji pada satu sesi sidang
    const committeeList = [
      {
        role: 'Dosen Pembimbing 1',
        key: (formData.pembimbing1_nip || formData.pembimbing1_nama || formData.sekretaris_nip || formData.sekretaris_nama || '').trim().toLowerCase(),
        label: formData.pembimbing1_nama || formData.sekretaris_nama
      },
      {
        role: 'Dosen Pembimbing 2',
        key: (formData.pembimbing2_nip || formData.pembimbing2_nama || '').trim().toLowerCase(),
        label: formData.pembimbing2_nama
      },
      {
        role: 'Ketua Penguji',
        key: (formData.ketua_penguji_nip || formData.ketua_penguji_nama || '').trim().toLowerCase(),
        label: formData.ketua_penguji_nama
      },
      ...activeExaminers.map((ex, idx) => ({
        role: activeExaminers.length > 1 ? `Penguji ${idx + 1}` : 'Penguji',
        key: (ex.nip || ex.nama || '').trim().toLowerCase(),
        label: ex.nama
      }))
    ].filter((item) => Boolean(item.key));

    const seenExaminers = new Map();
    for (const member of committeeList) {
      if (seenExaminers.has(member.key)) {
        showToast(`Dosen penguji tidak boleh rangkap dalam satu sesi sidang: ${member.label} terpilih pada posisi ${seenExaminers.get(member.key)} sekaligus ${member.role}.`, 'error');
        return;
      }
      seenExaminers.set(member.key, member.role);
    }

    // Validasi bentrok jadwal ruangan & waktu dengan jadwal sidang lain yang aktif pada tanggal yang sama
    const targetRoom = String(formData.ruangan || '').trim().toLowerCase();
    const conflictingSchedule = (defenseSchedules || []).find((sch) => {
      if (!sch || (editingSchedule && String(sch.id) === String(editingSchedule.id))) return false;
      if (sch.status === 'dibatalkan' || sch.status === 'diajukan') return false;
      if (sch.tanggal !== formData.tanggal) return false;
      if (!targetRoom || String(sch.ruangan || '').trim().toLowerCase() !== targetRoom) return false;

      const schStart = timeStrToMinutes(sch.waktu_mulai);
      const schEnd = timeStrToMinutes(sch.waktu_selesai);
      return startMinutes < schEnd && endMinutes > schStart;
    });

    if (conflictingSchedule) {
      showToast(
        `Jadwal ruangan bentrok! Ruangan "${formData.ruangan}" sudah terjadwal pada tanggal ${formData.tanggal} pukul ${conflictingSchedule.waktu_mulai} - ${conflictingSchedule.waktu_selesai} untuk mahasiswa ${conflictingSchedule.mhs_nama}.`,
        'error'
      );
      return;
    }

    // Status otomatis berubah jadi 'dijadwalkan' setelah jadwal dan ruangan diatur
    const targetStatus = (formData.status === 'diajukan' || !formData.status) ? 'dijadwalkan' : formData.status;
    const resolvedSubmitJudul = !isPlaceholderThesisTitle(formData.judul)
      ? String(formData.judul || '').trim()
      : resolveDefenseScheduleTitle(formData, thesisTitles, studentAdvisors);

    const payload = {
      ...formData,
      judul: resolvedSubmitJudul,
      mhs_email: trimmedEmail,
      pembimbing1_nama: formData.pembimbing1_nama || formData.sekretaris_nama || '',
      pembimbing1_nip: formData.pembimbing1_nip || formData.sekretaris_nip || '',
      pembimbing2_nama: formData.pembimbing2_nama || '',
      pembimbing2_nip: formData.pembimbing2_nip || '',
      sekretaris_nama: formData.pembimbing1_nama || formData.sekretaris_nama || '',
      sekretaris_nip: formData.pembimbing1_nip || formData.sekretaris_nip || '',
      penguji_list: activeExaminers,
      penguji1_nama: activeExaminers[0]?.nama || '',
      penguji1_nip: activeExaminers[0]?.nip || '',
      penguji2_nama: activeExaminers[1]?.nama || '',
      penguji2_nip: activeExaminers[1]?.nip || '',
      status: targetStatus
    };

    const isUpdateAction = Boolean(editingSchedule);
    if (editingSchedule) {
      updateDefenseSchedule(editingSchedule.id, payload);
    } else {
      addDefenseSchedule(payload);
    }

    const emailRes = await sendDefenseScheduleEmail(payload, isUpdateAction);
    if (emailRes.success) {
      showToast(`Jadwal sidang ${formData.mhs_nama} tersimpan & undangan email terkirim ke ${trimmedEmail}.`, 'success');
    } else {
      showToast(`Jadwal sidang ${formData.mhs_nama} tersimpan, namun email GAGAL dikirim: ${emailRes.message}`, 'warning');
    }

    setViewMode('list');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Handle Mark Completed (Ubah Status ke 'Selesai' hanya jika sudah mencapai tanggal sidang)
  const handleMarkCompleted = (sch) => {
    const todayStr = new Date().toLocaleDateString('en-CA'); // 'YYYY-MM-DD'
    if (!sch.tanggal || todayStr < sch.tanggal) {
      showToast(`Sidang belum dapat diselesaikan. Tanggal pelaksanaan sidang adalah ${sch.tanggal || '-'}, sedangkan hari ini adalah ${todayStr}.`, 'warning');
      return;
    }

    setConfirmAction({
      type: 'complete',
      schedule: sch,
      title: 'Selesaikan Sidang Tugas Akhir?',
      description: `Status sidang untuk ${sch.mhs_nama} (${sch.mhs_nim}) akan diubah menjadi 'Selesai'.`,
      confirmLabel: 'Ya, Selesaikan',
    });
  };

  // Handle Delete Schedule (buka toast/dialog konfirmasi SIMONITA)
  const handleDelete = (sch) => {
    setConfirmAction({
      type: 'delete',
      schedule: sch,
      title: 'Hapus Jadwal Sidang?',
      description: `Jadwal sidang untuk ${sch.mhs_nama} (${sch.mhs_nim}) akan dihapus dari daftar.`,
      confirmLabel: 'Ya, Hapus',
    });
  };

  const handleConfirmActionProceed = () => {
    if (!confirmAction?.schedule) {
      setConfirmAction(null);
      return;
    }
    const { type, schedule: sch } = confirmAction;
    if (type === 'delete') {
      deleteDefenseSchedule(sch.id);
      if (selectedSchedule && String(selectedSchedule.id) === String(sch.id)) {
        setSelectedSchedule(null);
        if (viewMode === 'detail') setViewMode('list');
      }
      showToast(`Jadwal sidang ${sch.mhs_nama} telah dihapus.`);
    } else if (type === 'complete') {
      updateDefenseSchedule(sch.id, { status: 'selesai' });
      showToast(`Sidang Tugas Akhir untuk ${sch.mhs_nama} berhasil diselesaikan.`);
    }
    setConfirmAction(null);
  };

  // --- Import Jadwal Sidang dari Excel (.xlsx / .xls / .csv) ---
  const normalizeImportDate = (raw) => {
    const val = String(raw || '').trim();
    if (!val) return '';
    // YYYY-MM-DD
    const iso = val.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (iso) {
      return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
    }
    // DD/MM/YYYY atau DD-MM-YYYY
    const dmy = val.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
    if (dmy) {
      let a = parseInt(dmy[1], 10);
      let b = parseInt(dmy[2], 10);
      let y = parseInt(dmy[3], 10);
      if (y < 100) y += 2000;
      // Jika bagian kedua > 12, berarti MM/DD/YYYY (format default Excel US)
      const [day, month] = b > 12 ? [b, a] : [a, b];
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().split('T')[0];
    }
    return '';
  };

  const normalizeImportTime = (raw) => {
    const val = String(raw || '').trim().toUpperCase();
    if (!val) return '';
    const m = val.match(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*(AM|PM)?$/);
    if (!m) return '';
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const meridiem = m[3];
    if (meridiem === 'PM' && h < 12) h += 12;
    if (meridiem === 'AM' && h === 12) h = 0;
    if (h < 0 || h > 23 || min < 0 || min > 59) return '';
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };

  const normalizeJenisSidang = (raw) => {
    const lower = String(raw || '').trim().toLowerCase();
    if (!lower) return 'Sidang Akhir';
    if (lower.includes('proposal') || lower.includes('sempro')) return 'Seminar Proposal';
    if (lower.includes('hasil') || lower.includes('semhas')) return 'Seminar Hasil';
    return 'Sidang Akhir';
  };

  const resolveAdvisorInput = (rawInput) => {
    const val = String(rawInput || '').trim().replace(/^'/, '');
    if (!val) return { nip: '', nama: '' };
    const byNip = (advisors || []).find(a => String(a.nip || '').trim() === val);
    if (byNip) return { nip: byNip.nip, nama: byNip.nama };
    const lower = val.toLowerCase();
    const byExactName = (advisors || []).find(a => String(a.nama || '').trim().toLowerCase() === lower);
    if (byExactName) return { nip: byExactName.nip, nama: byExactName.nama };
    const byPartialName = (advisors || []).find(a => a.nama && a.nama.toLowerCase().includes(lower));
    if (byPartialName) return { nip: byPartialName.nip, nama: byPartialName.nama };
    if (/^\d{8,}$/.test(val)) return { nip: val, nama: `NIP. ${val}` };
    return { nip: '', nama: val };
  };

  const handleDownloadTemplate = () => {
    const headers = [
      'NIM',
      'Nama Mahasiswa',
      'Email Aktif',
      'Judul Tugas Akhir',
      'Jenis Sidang',
      'Tanggal',
      'Jam Mulai',
      'Jam Selesai',
      'Ruangan',
      'Ketua Penguji',
      'Sekretaris (Dospem 1)',
      'Penguji 1 (Dospem 2)',
      'Penguji 2 / Tamu',
      'Link Berkas'
    ];

    const sampleAdv1 = advisors?.[0]?.nama || 'Dr. Abdiansah, S.Kom., M.Cs.';
    const sampleAdv2 = advisors?.[1]?.nama || 'Bayu Wijaya Putra, S.Kom., M.Kom.';
    const sampleAdv3 = advisors?.[2]?.nama || 'Dewi Sartika, S.Kom., M.Kom.';
    const sampleAdv4 = advisors?.[3]?.nama || 'Iin Seprina, M.Kom.';
    const sampleDate = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

    const sampleRows = [
      [
        '09010182428002',
        'AULIA AZZAHRA',
        'aulia.azzahra@gmail.com',
        'Sistem Informasi Manajemen Tugas Akhir Berbasis Web pada Prodi D3 MI',
        'Seminar Proposal',
        sampleDate,
        '09:00',
        '10:30',
        'Ruang Sidang MI',
        sampleAdv1,
        sampleAdv2,
        sampleAdv3,
        sampleAdv4,
        'https://drive.google.com/file/d/contoh-berkas-1'
      ],
      [
        '09010582428067',
        'SASKIA AMELIA PUTRI',
        'saskia.amelia@gmail.com',
        'Aplikasi Monitoring Progres Bimbingan Tugas Akhir Mahasiswa',
        'Sidang Akhir',
        sampleDate,
        '11:00',
        '12:30',
        'Ruang Sidang KA',
        sampleAdv4,
        sampleAdv2,
        sampleAdv3,
        '',
        ''
      ]
    ];

    const colWidths = [18, 26, 26, 42, 20, 14, 12, 12, 24, 28, 28, 28, 26, 32];
    exportToExcel(
      [headers, ...sampleRows],
      'template_import_jadwal_sidang.xlsx',
      'Template Jadwal Sidang',
      colWidths
    );
    showToast('Template Excel (.xlsx) jadwal sidang berhasil diunduh.');
  };

  const handleImportFile = async (file) => {
    setImportError('');
    setImportPreview([]);
    if (!file) return;

    try {
      const rawRows = await parseExcelFile(file);
      if (!rawRows || rawRows.length === 0) {
        setImportError('File kosong atau tidak ada data yang bisa dibaca.');
        return;
      }

      const parsedRows = rawRows
        .map((row, idx) => {
          const r = {};
          Object.keys(row).forEach(k => {
            const normKey = k.toLowerCase().trim().replace(/[()/]+/g, ' ').replace(/[\s-]+/g, '_').replace(/^_+|_+$/g, '');
            r[normKey] = row[k];
          });

          const nim = String(r['nim'] || r['mhs_nim'] || r['nim_mahasiswa'] || r['student_nim'] || '').trim().replace(/^'/, '');
          const rawNama = String(r['nama_mahasiswa'] || r['nama'] || r['mhs_nama'] || r['nama_lengkap'] || '').trim();
          if (!nim && !rawNama) return null;

          const std = registeredStudents.find(s => String(s.nim || '').trim() === nim);
          const assignment = (studentAdvisors || []).find(sa => String(sa.student_nim || '').trim() === nim);
          const liveStudentJudul = resolveStudentThesisTitle({
            nim,
            profileId: std?.id,
            thesisTitles,
            studentAdvisors
          });
          const excelRawJudul = String(r['judul_tugas_akhir'] || r['judul'] || r['judul_ta'] || '').trim();

          const mhs_nama = rawNama || std?.nama || '';
          const prodi = String(r['prodi'] || r['program_studi'] || std?.prodi || 'D3 Manajemen Informatika').trim();
          const rawEmail = String(r['email_aktif'] || r['email'] || r['mhs_email'] || r['email_mahasiswa'] || '').trim();
          const mhs_email = pickActiveEmail(rawEmail, std?.email);
          const judul = liveStudentJudul || (!isPlaceholderThesisTitle(excelRawJudul) ? excelRawJudul : '') || DEFAULT_UNREGISTERED_THESIS_TITLE;
          const jenis_sidang = normalizeJenisSidang(r['jenis_sidang'] || r['tahapan'] || r['tahapan_jenis_sidang'] || r['jenis']);
          const tanggal = normalizeImportDate(r['tanggal'] || r['tanggal_sidang'] || r['tgl'] || r['tgl_sidang']);
          const waktu_mulai = normalizeImportTime(r['jam_mulai'] || r['waktu_mulai'] || r['mulai']);
          const waktu_selesai = normalizeImportTime(r['jam_selesai'] || r['waktu_selesai'] || r['selesai']);
          const ruangan = String(r['ruangan'] || r['ruang'] || r['ruangan_sidang'] || r['ruang_sidang'] || '').trim();
          const link_berkas = String(r['link_berkas'] || r['link'] || r['berkas'] || r['link_berkas_draft_skripsi'] || '').trim();

          const ketua = resolveAdvisorInput(r['ketua_penguji'] || r['ketua'] || r['ketua_penguji_nama'] || r['ketua_penguji_nip']);

          const rawSekr = r['dosen_pembimbing_1'] || r['pembimbing_1'] || r['dospem_1'] || r['sekretaris_dospem_1'] || r['sekretaris'] || r['sekretaris_penguji'] || '';
          const sekrFromExcel = resolveAdvisorInput(rawSekr);
          const sekrFallback = resolveAdvisorInput(assignment?.dospem1_nip || std?.pembimbing_1_nip || assignment?.dospem1_nama || std?.pembimbing_1_nama || std?.pembimbing_1);
          const pembimbing1 = sekrFromExcel.nama ? sekrFromExcel : sekrFallback;

          const rawDospem2 = r['dosen_pembimbing_2'] || r['pembimbing_2'] || r['dospem_2'] || r['penguji_1_dospem_2'] || '';
          const dospem2FromExcel = resolveAdvisorInput(rawDospem2);
          const dospem2Fallback = resolveAdvisorInput(assignment?.dospem2_nip || std?.pembimbing_2_nip || assignment?.dospem2_nama || std?.pembimbing_2_nama || std?.pembimbing_2);
          const pembimbing2 = dospem2FromExcel.nama ? dospem2FromExcel : dospem2Fallback;

          const examinerCandidates = [
            resolveAdvisorInput(r['penguji'] || r['penguji_1'] || r['anggota_penguji_1'] || ''),
            resolveAdvisorInput(r['penguji_2_tamu'] || r['penguji_2'] || r['anggota_penguji_2'] || r['penguji_tamu'] || ''),
            resolveAdvisorInput(r['penguji_3'] || r['anggota_penguji_3'] || '')
          ].filter(ex => Boolean(ex.nama));

          // Cek apakah sudah ada jadwal diajukan / jenis sidang sama untuk mahasiswa ini
          const existingSchedule = (defenseSchedules || []).find(sch => {
            if (!sch) return false;
            const sameNim = String(sch.mhs_nim || '').trim() === nim;
            if (!sameNim) return false;
            const isUnscheduled = String(sch.status || '').toLowerCase() === 'diajukan' || !sch.tanggal;
            return isUnscheduled || sch.jenis_sidang === jenis_sidang;
          });

          const errors = [];
          if (!nim) errors.push('NIM kosong');
          if (!mhs_nama) errors.push('Nama mahasiswa kosong');
          if (!tanggal) errors.push('Tanggal tidak valid (gunakan YYYY-MM-DD)');
          if (!waktu_mulai || !waktu_selesai) {
            errors.push('Jam mulai/selesai tidak valid (gunakan HH:MM)');
          } else if (timeStrToMinutes(waktu_selesai) <= timeStrToMinutes(waktu_mulai)) {
            errors.push('Jam selesai harus lebih besar dari jam mulai');
          }
          if (!ruangan) errors.push('Ruangan kosong');
          if (!ketua.nama) errors.push('Ketua Penguji kosong');

          // Validasi dosen rangkap dalam satu sesi
          const committee = [
            { role: 'Ketua', key: (ketua.nip || ketua.nama || '').trim().toLowerCase() },
            { role: 'Dospem 1', key: (pembimbing1.nip || pembimbing1.nama || '').trim().toLowerCase() },
            { role: 'Dospem 2', key: (pembimbing2.nip || pembimbing2.nama || '').trim().toLowerCase() },
            ...examinerCandidates.map((ex, i) => ({
              role: `Penguji ${i + 1}`,
              key: (ex.nip || ex.nama || '').trim().toLowerCase()
            }))
          ].filter(item => Boolean(item.key));
          const seen = new Set();
          for (const member of committee) {
            if (seen.has(member.key)) {
              errors.push('Dosen penguji rangkap dalam satu sesi');
              break;
            }
            seen.add(member.key);
          }

          // Cek bentrok dengan jadwal sidang existing
          if (tanggal && waktu_mulai && waktu_selesai && ruangan && timeStrToMinutes(waktu_selesai) > timeStrToMinutes(waktu_mulai)) {
            const sStart = timeStrToMinutes(waktu_mulai);
            const sEnd = timeStrToMinutes(waktu_selesai);
            const targetRoom = ruangan.toLowerCase();
            const conflictExisting = (defenseSchedules || []).find(sch => {
              if (!sch || (existingSchedule && String(sch.id) === String(existingSchedule.id))) return false;
              if (sch.status === 'dibatalkan' || sch.status === 'diajukan') return false;
              if (sch.tanggal !== tanggal) return false;
              if (String(sch.ruangan || '').trim().toLowerCase() !== targetRoom) return false;
              return sStart < timeStrToMinutes(sch.waktu_selesai) && sEnd > timeStrToMinutes(sch.waktu_mulai);
            });
            if (conflictExisting) {
              errors.push(`Bentrok ruangan dengan ${conflictExisting.mhs_nama} (${conflictExisting.waktu_mulai}-${conflictExisting.waktu_selesai})`);
            }
          }

          return {
            _rowNum: idx + 2,
            _existingId: existingSchedule ? existingSchedule.id : null,
            _errors: errors,
            mhs_nim: nim,
            mhs_nama,
            mhs_email,
            prodi,
            judul,
            jenis_sidang,
            tanggal,
            waktu_mulai,
            waktu_selesai,
            ruangan,
            pembimbing1_nama: pembimbing1.nama,
            pembimbing1_nip: pembimbing1.nip,
            pembimbing2_nama: pembimbing2.nama,
            pembimbing2_nip: pembimbing2.nip,
            ketua_penguji_nama: ketua.nama,
            ketua_penguji_nip: ketua.nip,
            sekretaris_nama: pembimbing1.nama,
            sekretaris_nip: pembimbing1.nip,
            penguji1_nama: examinerCandidates[0]?.nama || '',
            penguji1_nip: examinerCandidates[0]?.nip || '',
            penguji2_nama: examinerCandidates[1]?.nama || '',
            penguji2_nip: examinerCandidates[1]?.nip || '',
            penguji_list: examinerCandidates,
            status: 'dijadwalkan',
            catatan: '',
            link_berkas
          };
        })
        .filter(Boolean);

      // Cek bentrok antar baris dalam file Excel yang sama
      for (let i = 0; i < parsedRows.length; i++) {
        const a = parsedRows[i];
        if (!a.tanggal || !a.waktu_mulai || !a.waktu_selesai || !a.ruangan) continue;
        const aStart = timeStrToMinutes(a.waktu_mulai);
        const aEnd = timeStrToMinutes(a.waktu_selesai);
        if (aEnd <= aStart) continue;
        for (let j = 0; j < i; j++) {
          const b = parsedRows[j];
          if (!b.tanggal || !b.waktu_mulai || !b.waktu_selesai || !b.ruangan) continue;
          if (a.tanggal !== b.tanggal) continue;
          if (a.ruangan.toLowerCase() !== b.ruangan.toLowerCase()) continue;
          const bStart = timeStrToMinutes(b.waktu_mulai);
          const bEnd = timeStrToMinutes(b.waktu_selesai);
          if (aStart < bEnd && aEnd > bStart) {
            a._errors.push(`Bentrok dengan baris ${b._rowNum} (${b.mhs_nama})`);
            break;
          }
        }
      }

      if (parsedRows.length === 0) {
        setImportError('Tidak ada baris data yang valid. Pastikan kolom NIM, Nama Mahasiswa, Tanggal, Jam, Ruangan, dan Ketua Penguji terisi.');
        return;
      }

      setImportPreview(parsedRows);
    } catch (err) {
      console.error('Import jadwal sidang error:', err);
      setImportError('Gagal membaca file. Pastikan format file Excel (.xlsx / .xls) atau .CSV yang valid.');
    }
  };

  const handleConfirmImport = () => {
    const validRows = importPreview.filter(row => row._errors.length === 0);
    if (validRows.length === 0) {
      setImportError('Tidak ada baris valid yang dapat diimpor. Perbaiki error pada file Excel Anda.');
      return;
    }

    let added = 0;
    let updated = 0;
    const baseTs = Date.now();

    validRows.forEach((row, idx) => {
      const { _rowNum, _existingId, _errors, ...payload } = row;
      if (_existingId) {
        updateDefenseSchedule(_existingId, payload);
        updated++;
      } else {
        addDefenseSchedule({
          ...payload,
          id: `sch-imp-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`
        });
        added++;
      }
    });

    const summaryParts = [];
    if (added > 0) summaryParts.push(`${added} jadwal baru ditambahkan`);
    if (updated > 0) summaryParts.push(`${updated} jadwal diperbarui`);
    showToast(`Import jadwal sidang berhasil: ${summaryParts.join(', ')}.`, 'success');

    setIsImportOpen(false);
    setImportPreview([]);
    setImportError('');
    if (importFileRef.current) importFileRef.current.value = '';
  };

  // --- Export Jadwal Sidang Formal (Excel & PDF siap share WA) ---
  const getPreparedExportRows = () => {
    if (!filteredSchedules || filteredSchedules.length === 0) {
      showToast('Tidak ada data jadwal sidang yang sesuai filter untuk diekspor.', 'error');
      return null;
    }
    return buildFormalScheduleExportRows(filteredSchedules, {
      thesisTitles,
      studentAdvisors,
      resolveAngkatan: resolveAngkatanForSchedule,
      resolveAdvisors: (nim) => resolveStudentAdvisors(nim)
    });
  };

  const handleExportExcelFormal = () => {
    setIsExportMenuOpen(false);
    const rows = getPreparedExportRows();
    if (!rows) return;

    const fileName = exportDefenseSchedulesToFormalExcel(rows, {
      stageFilter,
      roomFilter,
      currentUser
    });
    showToast(`Jadwal sidang formal (${rows.length} data) berhasil diunduh: ${fileName}`);
  };

  const handleExportPdfFormal = () => {
    setIsExportMenuOpen(false);
    const rows = getPreparedExportRows();
    if (!rows) return;

    const result = exportDefenseSchedulesToFormalPdf(rows, {
      stageFilter,
      roomFilter,
      currentUser,
      logoUrl: unsriLogo
    });

    if (result?.ok) {
      showToast('Pratinjau dokumen PDF formal siap disimpan (Save as PDF) untuk dibagikan via WhatsApp.');
    } else {
      showToast('Browser memblokir jendela cetak PDF. Izinkan popup lalu coba lagi.', 'error');
    }
  };

  // Available room names (Sesuai 4 Ruang Sidang Resmi)
  const availableRooms = useMemo(() => {
    const list = rooms && rooms.length > 0 ? rooms.map(r => r.name) : [];
    const defaults = [
      'Ruang Sidang MI',
      'Ruang Sidang KA',
      'Ruang Sidang TK',
      'Ruang Sidang Lantai 3 di Gedung Diklat'
    ];
    return Array.from(new Set([...list, ...defaults]));
  }, [rooms]);

  // Filtered schedules
  const filteredSchedules = useMemo(() => {
    return (defenseSchedules || []).filter(sch => {
      const committee = resolveDefenseCommittee(sch);
      const examinerText = committee.examiners.map(e => e.nama).join(' ');
      const displayJudul = resolveDefenseScheduleTitle(sch, thesisTitles, studentAdvisors);
      const matchText = (
        (sch.mhs_nama || '') + ' ' +
        (sch.mhs_nim || '') + ' ' +
        resolveAngkatanForSchedule(sch) + ' ' +
        displayJudul + ' ' +
        committee.pembimbing1.nama + ' ' +
        committee.pembimbing2.nama + ' ' +
        committee.ketua.nama + ' ' +
        examinerText + ' ' +
        (sch.ruangan || '')
      ).toLowerCase();

      const matchesSearch = matchText.includes(searchTerm.toLowerCase());
      const matchesStage = stageFilter === 'all' || sch.jenis_sidang === stageFilter;

      const normStatus = String(sch.status || '').toLowerCase().trim();
      const matchesStatus =
        statusFilter === 'all' ? true :
        statusFilter === 'diajukan' ? (normStatus === 'diajukan') :
        statusFilter === 'dijadwalkan' ? (normStatus === 'dijadwalkan' || normStatus === 'terjadwal') :
        statusFilter === 'selesai' ? (normStatus === 'selesai') :
        statusFilter === 'dibatalkan' ? (normStatus === 'dibatalkan') :
        normStatus === statusFilter;

      const matchesRoom = roomFilter === 'all' || sch.ruangan === roomFilter;

      return matchesSearch && matchesStage && matchesStatus && matchesRoom;
    });
  }, [defenseSchedules, thesisTitles, studentAdvisors, searchTerm, stageFilter, statusFilter, roomFilter]);

  const activeDetailSchedule = useMemo(() => {
    if (!selectedSchedule) return null;
    return (defenseSchedules || []).find(s => String(s.id) === String(selectedSchedule.id)) || selectedSchedule;
  }, [selectedSchedule, defenseSchedules]);

  return (
    <div className="space-y-6">
      <Head
        title={
          viewMode === 'detail' && activeDetailSchedule?.mhs_nama
            ? `Detail Jadwal Sidang - ${activeDetailSchedule.mhs_nama}`
            : 'Jadwal Sidang'
        }
      />
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-20 right-6 z-50 max-w-md px-5 py-3.5 rounded-2xl shadow-2xl flex items-start space-x-3 text-xs sm:text-sm font-semibold border animate-in fade-in slide-in-from-top-4 ${
            toastType === 'error'
              ? 'bg-rose-950 text-rose-100 border-rose-700'
              : toastType === 'warning'
              ? 'bg-amber-950 text-amber-100 border-amber-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toastType === 'error' ? (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          ) : toastType === 'warning' ? (
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          )}
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Custom In-App Confirmation Toast / Dialog (menggantikan browser confirm popup) */}
      {confirmAction && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="simonita-confirm-title"
          className="fixed top-20 right-6 left-6 sm:left-auto z-50 sm:w-[400px] bg-slate-900 text-white border border-slate-700 rounded-2xl shadow-2xl p-4 sm:p-5 animate-in fade-in slide-in-from-top-4"
        >
          <div className="flex items-start gap-3">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              confirmAction.type === 'delete'
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            }`}>
              {confirmAction.type === 'delete' ? (
                <Trash2 className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h4 id="simonita-confirm-title" className="text-sm font-extrabold text-white leading-snug">
                {confirmAction.title}
              </h4>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                {confirmAction.description}
              </p>
              <div className="flex items-center justify-end gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleConfirmActionProceed}
                  className={`px-4 py-1.5 rounded-xl text-white text-xs font-bold shadow-xs transition-colors cursor-pointer ${
                    confirmAction.type === 'delete'
                      ? 'bg-rose-600 hover:bg-rose-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
                >
                  {confirmAction.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAMPILAN 1: HALAMAN FORM PENJADWALAN SIDANG (DEDICATED FULL PAGE VIEW) */}
      {/* ========================================================================= */}
      {viewMode === 'form' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Header & Back Button */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-2xs">
            <div className="flex items-center space-x-4">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className="p-2.5 rounded-2xl border border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-900 transition-all flex items-center space-x-2 text-xs font-bold cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali ke Daftar</span>
              </button>
              <div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                  {editingSchedule ? 'Edit Jadwal Sidang Tugas Akhir' : 'Form Penjadwalan Sidang Tugas Akhir'}
                </h2>
                <p className="text-xs text-slate-500">
                  Lengkapi data mahasiswa, tahapan sidang, ruangan, serta tim dewan penguji.
                </p>
              </div>
            </div>
          </div>

          {/* Form Body - Halaman Penuh */}
          <form id="form-jadwal-sidang" onSubmit={handleFormSubmit} className="space-y-6">
            
            {/* Bagian 1: Data Mahasiswa & Judul */}
            <div className="bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-3">
                <div className="flex items-center space-x-2">
                  <Users className="w-5 h-5 text-indigo-600" />
                  <span>1. Identitas Mahasiswa &amp; Tugas Akhir</span>
                </div>
                {isStudentIdentityLocked && (
                  <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Data Mahasiswa Terkunci (Read-Only)</span>
                  </span>
                )}
              </div>

              {/* Pilih Mahasiswa Otomatis */}
              {!editingSchedule && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Pilih Mahasiswa Siap Sidang
                  </label>
                  <select
                    value={selectedStudentNim}
                    onChange={(e) => handleStudentSelect(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                  >
                    <option value="">
                      {eligibleStudents.length > 0
                        ? '-- Pilih Mahasiswa Siap Sidang --'
                        : '-- Belum ada mahasiswa yang siap sidang --'}
                    </option>
                    {eligibleStudents.map(s => (
                      <option key={s.id} value={s.nim}>
                        {s.nama} ({s.nim}) - {s.prodi || 'D3 MI'}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Mahasiswa dengan minimal {minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor()}x bimbingan per pembimbing dan di-ACC kedua dospem otomatis dimuat (judul terisi otomatis bila sudah diajukan).
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>NIM Mahasiswa <span className="text-rose-500">*</span></span>
                    {isStudentIdentityLocked && <span className="text-[10px] text-slate-400 font-normal">Read-Only</span>}
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={isStudentIdentityLocked}
                    tabIndex={isStudentIdentityLocked ? -1 : 0}
                    value={formData.mhs_nim}
                    onChange={(e) => !isStudentIdentityLocked && setFormData({ ...formData, mhs_nim: e.target.value.replace(/\D/g, '') })}
                    placeholder="Contoh: 09031182328001"
                    className={`w-full px-4 py-2.5 rounded-xl border font-mono font-semibold text-xs outline-none transition-all ${
                      isStudentIdentityLocked
                        ? 'bg-slate-100/80 border-slate-200 text-slate-600 cursor-not-allowed select-none'
                        : 'border-slate-300 focus:border-indigo-600 text-slate-900 bg-white'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>Nama Mahasiswa <span className="text-rose-500">*</span></span>
                    {isStudentIdentityLocked && <span className="text-[10px] text-slate-400 font-normal">Read-Only</span>}
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={isStudentIdentityLocked}
                    tabIndex={isStudentIdentityLocked ? -1 : 0}
                    value={formData.mhs_nama}
                    onChange={(e) => !isStudentIdentityLocked && setFormData({ ...formData, mhs_nama: e.target.value })}
                    placeholder="Nama lengkap mahasiswa"
                    className={`w-full px-4 py-2.5 rounded-xl border font-medium text-xs outline-none transition-all ${
                      isStudentIdentityLocked
                        ? 'bg-slate-100/80 border-slate-200 text-slate-600 cursor-not-allowed select-none'
                        : 'border-slate-300 focus:border-indigo-600 text-slate-900 bg-white'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Email Aktif Mahasiswa <span className="text-rose-500">*</span></span>
                  </span>
                  {isEmailLocked && <span className="text-[10px] text-slate-400 font-normal">Read-Only</span>}
                </label>
                <input
                  type="email"
                  required
                  readOnly={isEmailLocked}
                  tabIndex={isEmailLocked ? -1 : 0}
                  value={formData.mhs_email}
                  onChange={(e) => !isEmailLocked && setFormData({ ...formData, mhs_email: e.target.value })}
                  placeholder="Contoh: mahasiswa@gmail.com (otomatis terisi jika mahasiswa sudah verifikasi email)"
                  className={`w-full px-4 py-2.5 rounded-xl border font-medium text-xs outline-none transition-all ${
                    isEmailLocked
                      ? 'bg-slate-100/80 border-slate-200 text-slate-600 cursor-not-allowed select-none'
                      : 'border-slate-300 focus:border-indigo-600 text-slate-900 bg-white'
                  }`}
                />
                {isStudentIdentityLocked && !isEmailLocked && (
                  <p className="text-[11px] text-amber-700 mt-1">
                    Email aktif mahasiswa belum terdaftar di sistem. Isi email aktif mahasiswa agar dapat disimpan.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                  <span>Judul Tugas Akhir <span className="text-rose-500">*</span></span>
                  {isJudulLocked && <span className="text-[10px] text-slate-400 font-normal">Read-Only</span>}
                </label>
                <textarea
                  rows={2}
                  required
                  readOnly={isJudulLocked}
                  tabIndex={isJudulLocked ? -1 : 0}
                  value={formData.judul}
                  onChange={(e) => !isJudulLocked && setFormData({ ...formData, judul: e.target.value })}
                  placeholder="Masukkan judul tugas akhir lengkap..."
                  className={`w-full px-4 py-2.5 rounded-xl border font-medium text-xs outline-none transition-all leading-relaxed ${
                    isJudulLocked
                      ? 'bg-slate-100/80 border-slate-200 text-slate-600 cursor-not-allowed select-none resize-none'
                      : 'border-slate-300 focus:border-indigo-600 text-slate-900 bg-white'
                  }`}
                />
              </div>
            </div>

            {/* Bagian 2: Waktu, Jenis & Ruangan */}
            <div className="bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-2xs space-y-4">
              <div className="flex items-center space-x-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-3">
                <Clock className="w-5 h-5 text-indigo-600" />
                <span>2. Pelaksanaan Sidang &amp; Ruangan</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Tahapan / Jenis Sidang <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formData.jenis_sidang}
                    onChange={(e) => setFormData({ ...formData, jenis_sidang: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-semibold text-xs outline-none transition-all cursor-pointer"
                  >
                    <option value="Seminar Proposal">Seminar Proposal (Sempro)</option>
                    <option value="Seminar Hasil">Seminar Hasil (Semhas)</option>
                    <option value="Sidang Akhir">Sidang Komprehensif / Akhir</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Ruangan Sidang <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={isCustomRoom ? CUSTOM_ROOM_VALUE : formData.ruangan}
                    onChange={(e) => {
                      if (e.target.value === CUSTOM_ROOM_VALUE) {
                        setIsCustomRoom(true);
                        setFormData({ ...formData, ruangan: '' });
                      } else {
                        setIsCustomRoom(false);
                        setFormData({ ...formData, ruangan: e.target.value });
                      }
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                  >
                    {availableRooms.map((r, i) => (
                      <option key={i} value={r}>{r}</option>
                    ))}
                    <option value={CUSTOM_ROOM_VALUE}>Lainnya (isi sendiri)...</option>
                  </select>
                  {isCustomRoom && (
                    <input
                      type="text"
                      required
                      autoFocus
                      value={formData.ruangan}
                      onChange={(e) => setFormData({ ...formData, ruangan: e.target.value })}
                      placeholder="Tulis nama ruangan, contoh: Ruang Rapat Dekanat"
                      className="mt-2 w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Tanggal Sidang <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.tanggal}
                    onChange={(e) => setFormData({ ...formData, tanggal: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 font-medium text-xs outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Jam Mulai <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={formData.waktu_mulai}
                    onChange={(e) => setFormData({ ...formData, waktu_mulai: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 font-medium text-xs outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Jam Selesai <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="time"
                    required
                    value={formData.waktu_selesai}
                    onChange={(e) => setFormData({ ...formData, waktu_selesai: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 font-medium text-xs outline-none transition-all"
                  />
                </div>
              </div>
            </div>

            {/* Bagian 3: Susunan Tim Dewan Penguji */}
            <div className="bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-2xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-3">
                <div className="flex items-center space-x-2">
                  <UserCheck className="w-5 h-5 text-indigo-600" />
                  <span>3. Susunan Tim Dewan Penguji</span>
                </div>
                {(isPembimbing1Locked || isPembimbing2Locked) && (
                  <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Pembimbing Auto-load &amp; Terkunci</span>
                  </span>
                )}
              </div>

              {/* Dosen Pembimbing 1 & 2 (Urutan pertama, auto-load dari mahasiswa) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>Dosen Pembimbing 1</span>
                    {isPembimbing1Locked && <span className="text-[10px] text-slate-400 font-normal">Read-Only</span>}
                  </label>
                  {isPembimbing1Locked ? (
                    <input
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={formData.pembimbing1_nama || '-'}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-100/80 border-slate-200 text-slate-600 font-medium text-xs cursor-not-allowed select-none outline-none"
                    />
                  ) : (
                    <select
                      value={formData.pembimbing1_nip}
                      onChange={(e) => {
                        const adv = (advisors || []).find(a => String(a.nip || '').trim() === String(e.target.value || '').trim());
                        setFormData({
                          ...formData,
                          pembimbing1_nip: e.target.value,
                          pembimbing1_nama: adv ? adv.nama : '',
                          sekretaris_nip: e.target.value,
                          sekretaris_nama: adv ? adv.nama : ''
                        });
                      }}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                    >
                      <option value="">-- Pilih Dosen Pembimbing 1 --</option>
                      {(advisors || []).map(a => (
                        <option key={a.id} value={a.nip}>
                          {a.nama}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>Dosen Pembimbing 2</span>
                    {isPembimbing2Locked && <span className="text-[10px] text-slate-400 font-normal">Read-Only</span>}
                  </label>
                  {isPembimbing2Locked ? (
                    <input
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={formData.pembimbing2_nama || '-'}
                      className="w-full px-4 py-2.5 rounded-xl border bg-slate-100/80 border-slate-200 text-slate-600 font-medium text-xs cursor-not-allowed select-none outline-none"
                    />
                  ) : (
                    <select
                      value={formData.pembimbing2_nip}
                      onChange={(e) => {
                        const adv = (advisors || []).find(a => String(a.nip || '').trim() === String(e.target.value || '').trim());
                        setFormData({
                          ...formData,
                          pembimbing2_nip: e.target.value,
                          pembimbing2_nama: adv ? adv.nama : ''
                        });
                      }}
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                    >
                      <option value="">-- Pilih Dosen Pembimbing 2 --</option>
                      {(advisors || []).map(a => (
                        <option key={a.id} value={a.nip}>
                          {a.nama}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Ketua Penguji */}
              <div className="pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Ketua Penguji <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formData.ketua_penguji_nip}
                  onChange={(e) => {
                    const adv = (advisors || []).find(a => String(a.nip || '').trim() === String(e.target.value || '').trim());
                    setFormData({
                      ...formData,
                      ketua_penguji_nip: e.target.value,
                      ketua_penguji_nama: adv ? adv.nama : ''
                    });
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                >
                  <option value="">-- Pilih Ketua Penguji --</option>
                  {formData.ketua_penguji_nama &&
                    !(advisors || []).some(a => String(a.nip || '').trim() === String(formData.ketua_penguji_nip || '').trim()) && (
                      <option value={formData.ketua_penguji_nip || formData.ketua_penguji_nama}>
                        {formData.ketua_penguji_nama}
                      </option>
                    )}
                  {(advisors || []).map(a => (
                    <option key={a.id} value={a.nip}>
                      {a.nama}
                    </option>
                  ))}
                </select>
              </div>

              {/* Daftar Penguji (Dinamis: bisa 1 atau lebih dengan tombol + Tambah Penguji) */}
              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-slate-800">Penguji</span>
                    <p className="text-[11px] text-slate-500">
                      Tambahkan penguji jika pada jadwal sidang terdapat lebih dari satu penguji.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddExaminer}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Penguji</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {(Array.isArray(formData.penguji_list) && formData.penguji_list.length > 0
                    ? formData.penguji_list
                    : [{ nip: '', nama: '' }]
                  ).map((examiner, idx, arr) => {
                    const selectedVal = examiner.nip || '';
                    const missingInList = Boolean(
                      examiner.nama &&
                        !(advisors || []).some(a => String(a.nip || '').trim() === String(selectedVal).trim())
                    );
                    const slotLabel = arr.length > 1 ? `Penguji ${idx + 1}` : 'Penguji';

                    return (
                      <div key={idx} className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="block text-xs font-bold text-slate-700">
                            {slotLabel}
                          </label>
                          {arr.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveExaminer(idx)}
                              title={`Hapus ${slotLabel}`}
                              className="inline-flex items-center space-x-1 text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          )}
                        </div>
                        <select
                          value={missingInList ? (examiner.nip || examiner.nama) : selectedVal}
                          onChange={(e) => handleExaminerChange(idx, e.target.value)}
                          className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                        >
                          <option value="">-- Pilih {slotLabel} --</option>
                          {missingInList && (
                            <option value={examiner.nip || examiner.nama}>
                              {examiner.nama}
                            </option>
                          )}
                          {(advisors || []).map(a => (
                            <option key={a.id} value={a.nip}>
                              {a.nama}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Bagian 4: Status, Berkas & Catatan */}
            <div className="bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-2xs space-y-4">
              <div className="flex items-center space-x-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-3">
                <FileText className="w-5 h-5 text-indigo-600" />
                <span>4. Link Berkas</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Link Berkas / Draft Skripsi (Opsional)
                </label>
                <input
                  type="url"
                  value={formData.link_berkas}
                  onChange={(e) => setFormData({ ...formData, link_berkas: e.target.value })}
                  placeholder="https://drive.google.com/..."
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 font-medium text-xs outline-none transition-all"
                />
              </div>
            </div>

            {/* Bottom Form Actions */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs flex items-center justify-end space-x-3">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSendingEmail}
                className="px-7 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold shadow-md shadow-indigo-600/30 transition-all cursor-pointer flex items-center space-x-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSendingEmail ? 'Mengirim Email...' : (editingSchedule ? 'Simpan Perubahan' : 'Simpan & Jadwalkan')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAMPILAN 2: HALAMAN KHUSUS DETAIL JADWAL SIDANG & DEWAN PENGUJI */}
      {/* ========================================================================= */}
      {viewMode === 'detail' && activeDetailSchedule && (() => {
        const detailJudul = resolveDefenseScheduleTitle(activeDetailSchedule, thesisTitles, studentAdvisors);
        const isMissingDetailJudul = isPlaceholderThesisTitle(detailJudul);
        const detailAngkatan = resolveAngkatanForSchedule(activeDetailSchedule);
        const { adv1, adv2 } = resolveStudentAdvisors(activeDetailSchedule.mhs_nim);
        const detailCommittee = resolveDefenseCommittee(activeDetailSchedule, { dospem1: adv1, dospem2: adv2 });
        const normDetailStatus = String(activeDetailSchedule.status || '').toLowerCase().trim();
        const statusBadge =
          normDetailStatus === 'selesai'
            ? { label: 'Selesai', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
            : normDetailStatus === 'diajukan' || !activeDetailSchedule.tanggal
            ? { label: 'Menunggu Jadwal', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
            : normDetailStatus === 'dibatalkan'
            ? { label: 'Dibatalkan', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
            : { label: 'Terjadwal', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
        const stageBadge =
          activeDetailSchedule.jenis_sidang === 'Sidang Akhir'
            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
            : activeDetailSchedule.jenis_sidang === 'Seminar Hasil'
            ? 'bg-blue-100 text-blue-800 border-blue-200'
            : 'bg-amber-100 text-amber-800 border-amber-200';
        const examinerRows = detailCommittee.examiners.length > 0 ? detailCommittee.examiners : [];
        const committeeRows = [
          {
            role: 'Dosen Pembimbing 1',
            badgeCls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
            person: detailCommittee.pembimbing1,
            emptyText: 'Belum ditetapkan'
          },
          {
            role: 'Dosen Pembimbing 2',
            badgeCls: 'bg-blue-50 text-blue-700 border-blue-200',
            person: detailCommittee.pembimbing2,
            emptyText: 'Belum ditetapkan'
          },
          {
            role: 'Ketua Penguji',
            badgeCls: 'bg-violet-50 text-violet-700 border-violet-200',
            person: detailCommittee.ketua,
            emptyText: 'Belum ditentukan'
          },
          ...(examinerRows.length > 0
            ? examinerRows.map((ex, idx) => ({
                role: examinerRows.length > 1 ? `Penguji ${idx + 1}` : 'Penguji',
                badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
                person: ex,
                emptyText: 'Belum ditentukan'
              }))
            : [{
                role: 'Penguji',
                badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
                person: { nama: '', nip: '' },
                emptyText: 'Belum ditentukan'
              }])
        ];

        return (
          <div className="space-y-6 pb-8 animate-in fade-in duration-200">
            {/* Navigation Top Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div className="flex items-center space-x-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSchedule(null);
                    setViewMode('list');
                  }}
                  className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-indigo-600 bg-white border border-slate-200 hover:border-indigo-300 px-3.5 py-2 rounded-xl transition-all shadow-2xs hover:shadow-sm cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Kembali ke Daftar Jadwal</span>
                </button>
                <span className="text-slate-300 text-sm">/</span>
                <span className="text-xs font-bold text-slate-500">Detail Jadwal Sidang</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-1 rounded-lg border text-xs font-extrabold uppercase ${stageBadge}`}>
                  {activeDetailSchedule.jenis_sidang || 'Sidang Akhir'}
                </span>
                <span className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${statusBadge.cls}`}>
                  {statusBadge.label}
                </span>
                <button
                  type="button"
                  onClick={() => handleOpenEdit(activeDetailSchedule)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Jadwal</span>
                </button>
              </div>
            </div>

            {/* Header Profile Banner */}
            <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-blue-700/40 relative overflow-hidden">
              <div className="relative z-10 space-y-4">
                <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30 text-xs font-bold uppercase tracking-wider backdrop-blur-sm">
                  <GraduationCap className="w-3.5 h-3.5 text-blue-300" />
                  <span>Sidang Tugas Akhir &bull; {activeDetailSchedule.prodi || 'D3 Manajemen Informatika'}</span>
                </div>

                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                    {activeDetailSchedule.mhs_nama || '-'}
                  </h1>
                  <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-blue-200 font-medium">
                    <span className="font-mono bg-blue-950/60 px-2.5 py-0.5 rounded border border-blue-800">
                      NIM: {activeDetailSchedule.mhs_nim || '-'}
                    </span>
                    {detailAngkatan && (
                      <>
                        <span>&bull;</span>
                        <span className="bg-blue-950/60 px-2.5 py-0.5 rounded border border-blue-800">
                          Angkatan: {detailAngkatan}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Main Content Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left Column: Jadwal & Ruangan */}
              <div className="lg:col-span-1 space-y-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
                    <CalendarDays className="w-4 h-4 text-indigo-600" />
                    <span>Waktu &amp; Tempat Sidang</span>
                  </h3>

                  <div className="space-y-3 text-xs">
                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Tanggal Sidang</span>
                      </div>
                      <div className="font-bold text-slate-900 mt-1 text-sm">
                        {activeDetailSchedule.tanggal ? formatDefenseScheduleDate(activeDetailSchedule.tanggal) : 'Menunggu Jadwal'}
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Waktu Sidang</span>
                      </div>
                      <div className="font-mono font-bold text-slate-900 mt-1 text-sm">
                        {activeDetailSchedule.tanggal
                          ? formatDefenseTimeRange(activeDetailSchedule.waktu_mulai || '09:00', activeDetailSchedule.waktu_selesai || '10:30')
                          : '-'}
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Ruangan</span>
                      </div>
                      <div className="font-bold text-slate-900 mt-1 text-sm">
                        {activeDetailSchedule.ruangan || 'Belum dialokasikan'}
                      </div>
                    </div>
                  </div>

                  {activeDetailSchedule.link_berkas && (
                    <div className="pt-2 border-t border-slate-100">
                      <a
                        href={activeDetailSchedule.link_berkas}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Link Berkas / Draft TA</span>
                      </a>
                    </div>
                  )}

                  {activeDetailSchedule.catatan && (
                    <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900">
                      <div className="font-bold mb-0.5">Catatan:</div>
                      <div>{activeDetailSchedule.catatan}</div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Judul Tugas Akhir & Dewan Penguji */}
              <div className="lg:col-span-2 space-y-6">
                {/* Judul Tugas Akhir */}
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
                    <BookOpen className="w-4 h-4 text-indigo-600" />
                    <span>Judul Tugas Akhir</span>
                  </h3>
                  <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200">
                    <p className={`text-sm sm:text-base italic leading-relaxed ${isMissingDetailJudul ? 'text-slate-400 font-normal' : 'text-slate-900 font-semibold'}`}>
                      "{detailJudul}"
                    </p>
                  </div>
                </div>

                {/* Susunan Tim Dewan Penguji */}
                <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
                    <UserCheck className="w-4 h-4 text-indigo-600" />
                    <span>Susunan Dewan Penguji</span>
                  </h3>

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 text-[10px] uppercase tracking-wider">
                        <tr>
                          <th className="py-3 px-4 w-52">Jabatan Tim</th>
                          <th className="py-3 px-4">Nama Lengkap Dosen &amp; NIP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {committeeRows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                            <td className="py-3.5 px-4 align-top">
                              <span className={`inline-block px-2.5 py-1 rounded-lg text-[11px] font-bold border ${row.badgeCls}`}>
                                {row.role}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 align-top">
                              {row.person?.nama ? (
                                <div>
                                  <div className="font-bold text-slate-900 text-xs sm:text-sm">
                                    {row.person.nama}
                                  </div>
                                  {row.person.nip && (
                                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                      NIP. {row.person.nip}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs italic text-amber-700">{row.emptyText}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAMPILAN 3: DAFTAR JADWAL SIDANG (LIST VIEW) */}
      {/* ========================================================================= */}
      {viewMode === 'list' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Optional Header Banner */}
          {showHeaderBanner && (
            <div className="relative rounded-3xl bg-gradient-to-r from-blue-900 via-blue-800 to-blue-950 text-white p-6 sm:p-8 overflow-hidden shadow-xl border border-blue-700/40">
              <div className="relative z-10 max-w-3xl space-y-3">
                <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30 text-xs font-bold uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>Portal Kaprodi FASILKOM UNSRI</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  Jadwal Sidang Tugas Akhir
                </h1>
                <p className="text-xs sm:text-sm text-blue-100/90 leading-relaxed font-normal">
                  Penetapan jadwal Seminar Proposal, Seminar Hasil, dan Sidang Komprehensif / Akhir, alokasi ruangan, serta susunan lengkap tim dewan penguji.
                </p>
              </div>
            </div>
          )}

          {/* Filter and Action Header */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-56 xl:w-64">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari mahasiswa, NIM, judul, penguji..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-700 focus:border-indigo-600 outline-none transition-all placeholder:text-slate-400 font-medium"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none focus:border-indigo-600 cursor-pointer"
              >
                <option value="all">Semua Jenis Sidang</option>
                <option value="Seminar Proposal">Seminar Proposal</option>
                <option value="Seminar Hasil">Seminar Hasil</option>
                <option value="Sidang Akhir">Sidang Akhir</option>
              </select>

              <select
                value={roomFilter}
                onChange={(e) => setRoomFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none focus:border-indigo-600 cursor-pointer max-w-[170px] truncate"
              >
                <option value="all">Semua Ruangan</option>
                {availableRooms.map((r, i) => (
                  <option key={i} value={r}>{r}</option>
                ))}
              </select>

              <div className="relative" ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsExportMenuOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={isExportMenuOpen}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold shadow-2xs transition-all flex items-center space-x-1.5 cursor-pointer"
                  title="Ekspor jadwal sidang formal ke Excel atau PDF untuk dibagikan"
                >
                  <Download className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Export</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isExportMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {isExportMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-white border border-slate-200 shadow-xl shadow-slate-900/10 py-1.5 z-40"
                  >
                    <div className="px-3.5 py-2 border-b border-slate-100">
                      <p className="text-[11px] font-bold text-slate-800">Ekspor Jadwal Formal</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {filteredSchedules.length} jadwal sesuai filter &bull; Siap share via WhatsApp
                      </p>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportExcelFormal}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-emerald-50/70 transition-colors flex items-start space-x-2.5 cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200/70 flex items-center justify-center shrink-0 mt-0.5">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800">Export Excel (.xlsx)</p>
                        <p className="text-[10px] text-slate-500 leading-snug">
                          Tabel formal lengkap dengan Kop UNSRI &amp; susunan penguji
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportPdfFormal}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-rose-50/70 transition-colors flex items-start space-x-2.5 cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200/70 flex items-center justify-center shrink-0 mt-0.5">
                        <FileText className="w-4 h-4 text-rose-600" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800">Export PDF Formal</p>
                        <p className="text-[10px] text-slate-500 leading-snug">
                          Dokumen resmi A4 Landscape berkop UNSRI &amp; tanda tangan Kaprodi
                        </p>
                      </div>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setImportPreview([]);
                  setImportError('');
                  setIsImportOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-xs transition-all flex items-center space-x-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-emerald-400" />
                <span>Import Jadwal</span>
              </button>

              <button
                type="button"
                onClick={handleOpenAdd}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/30 transition-all flex items-center space-x-1.5 cursor-pointer ml-auto sm:ml-0"
              >
                <Plus className="w-4 h-4" />
                <span>Jadwalkan Sidang Baru</span>
              </button>
            </div>
          </div>

          {/* Table: Daftar Jadwal Sidang */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <th className="py-3 px-3 w-11 text-center">No</th>
                    <th className="py-3 px-3 whitespace-nowrap w-[125px]">NIM</th>
                    <th className="py-3 px-3 min-w-[165px]">Nama Mahasiswa</th>
                    <th className="py-3 px-3 text-center whitespace-nowrap w-[85px]">Angkatan</th>
                    <th className="py-3 px-3 min-w-[210px]">Judul Tugas Akhir</th>
                    <th className="py-3 px-3 whitespace-nowrap w-[135px]">Tanggal Sidang</th>
                    <th className="py-3 px-3 whitespace-nowrap w-[125px]">Waktu Sidang</th>
                    <th className="py-3 px-3 min-w-[140px]">Ruangan</th>
                    <th className="py-3 px-3 text-center whitespace-nowrap w-[112px]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                  {filteredSchedules.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        <div className="max-w-xs mx-auto space-y-2">
                          <CalendarDays className="w-8 h-8 text-slate-300 mx-auto" />
                          <p className="text-xs font-semibold text-slate-600">Belum ada jadwal sidang yang sesuai.</p>
                          <p className="text-[11px] text-slate-400">Mahasiswa yang menyelesaikan minimal {getMinSessionsPerAdvisor()}x bimbingan tiap pembimbing dan di-ACC kedua dospem akan otomatis muncul di sini.</p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredSchedules.map((sch, index) => {
                      const normStatus = String(sch.status || '').toLowerCase().trim();
                      const isDiajukan = normStatus === 'diajukan';
                      const studentAngkatan = resolveAngkatanForSchedule(sch);
                      const displayJudul = resolveDefenseScheduleTitle(sch, thesisTitles, studentAdvisors);
                      const isMissingJudul = isPlaceholderThesisTitle(displayJudul);

                      return (
                        <tr key={sch.id} className="hover:bg-slate-50/70 transition-colors">
                          {/* No */}
                          <td className="py-3.5 px-3 text-center text-[11px] text-slate-400 font-semibold align-top">
                            {index + 1}
                          </td>

                          {/* NIM */}
                          <td className="py-3.5 px-3 font-mono font-bold text-slate-700 whitespace-nowrap align-top text-xs">
                            {sch.mhs_nim}
                          </td>

                          {/* Nama Mahasiswa */}
                          <td className="py-3.5 px-3 font-bold text-slate-900 align-top">
                            <span className="text-xs leading-snug">{sch.mhs_nama}</span>
                          </td>

                          {/* Angkatan */}
                          <td className="py-3.5 px-3 text-center align-top whitespace-nowrap">
                            {studentAngkatan ? (
                              <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold text-[11px] border border-indigo-200/60">
                                {studentAngkatan}
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>

                          {/* Judul Tugas Akhir */}
                          <td className="py-3.5 px-3 align-top">
                            <p
                              className={`text-[11px] leading-relaxed italic line-clamp-2 ${
                                isMissingJudul ? 'text-slate-400 font-normal' : 'text-slate-800 font-medium'
                              }`}
                              title={displayJudul}
                            >
                              "{displayJudul}"
                            </p>
                          </td>

                          {/* Tanggal Sidang */}
                          <td className="py-3.5 px-3 align-top whitespace-nowrap">
                            {sch.tanggal ? (
                              <span className="font-semibold text-slate-900 text-[11px]">
                                {formatScheduleDateShort(sch.tanggal)}
                              </span>
                            ) : (
                              <span className="font-semibold text-amber-700 text-[11px]">
                                Menunggu Jadwal
                              </span>
                            )}
                          </td>

                          {/* Waktu Sidang */}
                          <td className="py-3.5 px-3 align-top whitespace-nowrap">
                            {sch.tanggal ? (
                              <span className="inline-flex items-center space-x-1 text-[11px] text-slate-600 font-mono">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{sch.waktu_mulai || '09:00'} - {sch.waktu_selesai || '10:30'} WIB</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">-</span>
                            )}
                          </td>

                          {/* Ruangan */}
                          <td className="py-3.5 px-3 align-top">
                            {sch.ruangan ? (
                              <div className="inline-flex items-center space-x-1 text-[11px] text-slate-700">
                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{sch.ruangan}</span>
                              </div>
                            ) : (
                              <span className="text-[11px] text-amber-700 italic">Belum dialokasikan</span>
                            )}
                          </td>

                          {/* Aksi: Lihat Detail (Mata), Edit, Hapus */}
                          <td className="py-3.5 px-3 text-center align-top whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenDetail(sch)}
                                title="Lihat detail jadwal & dewan penguji"
                                aria-label={`Lihat detail jadwal & dewan penguji ${sch.mhs_nama}`}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white border border-indigo-200/70 transition-all shadow-2xs cursor-pointer"
                              >
                                <Eye className="w-4 h-4 shrink-0" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(sch)}
                                title={isDiajukan ? 'Atur / Edit Jadwal Sidang' : 'Edit Jadwal Sidang'}
                                aria-label={`Edit jadwal sidang ${sch.mhs_nama}`}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-amber-50 text-amber-600 hover:bg-amber-500 hover:text-white border border-amber-200/70 transition-all shadow-2xs cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5 shrink-0" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(sch)}
                                title="Hapus Jadwal Sidang"
                                aria-label={`Hapus jadwal sidang ${sch.mhs_nama}`}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-600 hover:text-white border border-rose-200/70 transition-all shadow-2xs cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Import Jadwal Sidang dari Excel */}
      {isImportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 animate-in zoom-in-95">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 shrink-0">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Import Jadwal Sidang (Excel)</h3>
                  <p className="text-[11px] text-slate-500">Unggah file Excel (.xlsx / .xls) atau .CSV untuk menjadwalkan sidang secara massal.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsImportOpen(false);
                  setImportPreview([]);
                  setImportError('');
                  if (importFileRef.current) importFileRef.current.value = '';
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto flex-1 px-6 py-5 space-y-4">
              {/* Download Template Banner */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3">
                <div className="flex items-start sm:items-center space-x-2">
                  <Download className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5 sm:mt-0" />
                  <span className="text-xs font-semibold text-indigo-900">
                    Belum memiliki file? Unduh format template Excel (.xlsx) untuk import jadwal sidang.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="text-xs font-bold text-indigo-700 hover:text-indigo-900 underline cursor-pointer shrink-0 self-end sm:self-auto"
                >
                  Download Template
                </button>
              </div>

              {/* Drag & Drop Zone */}
              <div
                className={`relative border-2 border-dashed rounded-xl p-7 text-center transition-all cursor-pointer ${
                  isDragOver
                    ? 'border-emerald-400 bg-emerald-50'
                    : 'border-slate-300 hover:border-emerald-400 hover:bg-emerald-50/40 bg-slate-50'
                }`}
                onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                  const file = e.dataTransfer.files[0];
                  if (file) handleImportFile(file);
                }}
                onClick={() => importFileRef.current?.click()}
              >
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files[0]) handleImportFile(e.target.files[0]);
                  }}
                />
                <Upload className={`w-9 h-9 mx-auto mb-2.5 ${isDragOver ? 'text-emerald-500' : 'text-slate-400'}`} />
                <p className="text-sm font-bold text-slate-700">
                  {isDragOver ? 'Lepaskan file di sini' : 'Drag & drop file Excel, atau klik untuk pilih'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Mendukung format: Excel (.XLSX, .XLS) atau .CSV &bull; Data judul &amp; dospem otomatis terisi jika NIM terdaftar
                </p>
              </div>

              {/* Error Message */}
              {importError && (
                <div className="flex items-start space-x-2 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-xs font-semibold text-rose-700">{importError}</p>
                </div>
              )}

              {/* Preview Table */}
              {importPreview.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-800">
                      Preview Data ({importPreview.length} baris terbaca):
                    </p>
                    <div className="flex items-center space-x-3 text-[11px] font-semibold">
                      <span className="text-emerald-700">
                        {importPreview.filter(r => r._errors.length === 0).length} valid siap diimpor
                      </span>
                      {importPreview.some(r => r._errors.length > 0) && (
                        <span className="text-rose-600">
                          {importPreview.filter(r => r._errors.length > 0).length} bermasalah (dilewati)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                        <tr className="text-slate-600 font-extrabold uppercase text-[10px]">
                          <th className="py-2.5 px-3">Baris</th>
                          <th className="py-2.5 px-3">Mahasiswa &amp; NIM</th>
                          <th className="py-2.5 px-3">Jenis &amp; Ruangan</th>
                          <th className="py-2.5 px-3">Waktu</th>
                          <th className="py-2.5 px-3">Dewan Penguji</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {importPreview.map((row, idx) => {
                          const hasErr = row._errors.length > 0;
                          return (
                            <tr key={idx} className={hasErr ? 'bg-rose-50/70' : row._existingId ? 'bg-amber-50/40' : 'hover:bg-slate-50'}>
                              <td className="py-2 px-3 align-top whitespace-nowrap">
                                {hasErr ? (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700">
                                    Error (#{row._rowNum})
                                  </span>
                                ) : row._existingId ? (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                    Update
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                    Baru
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 align-top">
                                <div className="font-bold text-slate-900">{row.mhs_nama || '-'}</div>
                                <div className="font-mono text-[10px] text-indigo-700">{row.mhs_nim || '-'}</div>
                                {hasErr && (
                                  <div className="mt-1 text-[10px] font-semibold text-rose-600">
                                    {row._errors.join(' • ')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 align-top">
                                <div className="font-semibold text-slate-800">{row.jenis_sidang}</div>
                                <div className="text-[10px] text-slate-500">{row.ruangan || '-'}</div>
                              </td>
                              <td className="py-2 px-3 align-top whitespace-nowrap">
                                <div className="font-semibold text-slate-800">{row.tanggal || '-'}</div>
                                <div className="font-mono text-[10px] text-slate-500">
                                  {row.waktu_mulai || '--:--'} - {row.waktu_selesai || '--:--'}
                                </div>
                              </td>
                              <td className="py-2 px-3 align-top text-[10.5px] text-slate-700 space-y-0.5">
                                {row.pembimbing1_nama && (
                                  <div><span className="font-bold text-slate-500">Dospem 1:</span> {row.pembimbing1_nama}</div>
                                )}
                                {row.pembimbing2_nama && (
                                  <div><span className="font-bold text-slate-500">Dospem 2:</span> {row.pembimbing2_nama}</div>
                                )}
                                <div><span className="font-bold text-slate-500">Ketua:</span> {row.ketua_penguji_nama || '-'}</div>
                                {(row.penguji_list || []).map((ex, exIdx) => (
                                  <div key={exIdx}>
                                    <span className="font-bold text-slate-500">
                                      {(row.penguji_list || []).length > 1 ? `Penguji ${exIdx + 1}:` : 'Penguji:'}
                                    </span>{' '}
                                    {ex.nama}
                                  </div>
                                ))}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end space-x-2 border-t border-slate-100 px-6 py-4 shrink-0 bg-slate-50 rounded-b-2xl">
              <button
                type="button"
                onClick={() => {
                  setIsImportOpen(false);
                  setImportPreview([]);
                  setImportError('');
                  if (importFileRef.current) importFileRef.current.value = '';
                }}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-200 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importPreview.filter(r => r._errors.length === 0).length === 0}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer flex items-center space-x-1.5"
              >
                <Check className="w-4 h-4" />
                <span>
                  Konfirmasi Import ({importPreview.filter(r => r._errors.length === 0).length} Jadwal)
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
