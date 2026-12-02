import React, { useState, useMemo, useRef } from 'react';
import { Head } from '@inertiajs/react';
import { useAuth } from '../../context/AuthContext.jsx';
import { getMinSessionsPerAdvisor, checkStudentDefenseEligibility } from '../../lib/consultationUtils.js';
import { getStudentCredential } from '../../services/studentCredentials.js';
import { exportToExcel, parseExcelFile } from '../../lib/excelUtils.js';
import { printDocumentWithTitle, usePrintDocumentTitle } from '../../lib/printUtils.js';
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
  Trash2,
  FileText,
  Printer,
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

export default function JadwalSidangSection({ showHeaderBanner = true }) {
  const {
    currentUser,
    defenseSchedules,
    addDefenseSchedule,
    updateDefenseSchedule,
    deleteDefenseSchedule,
    advisors,
    studentAdvisors,
    getAllRegisteredStudents,
    thesisTitles,
    consultations,
    rooms
  } = useAuth();

  // View Mode: 'list' (tabel & ringkasan) | 'form' (halaman penuh formulir) | 'detail' (halaman cetak undangan)
  const [viewMode, setViewMode] = useState('list');

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [roomFilter, setRoomFilter] = useState('all');

  // Form & Detail State
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [selectedSchedule, setSelectedSchedule] = useState(null);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState('success');
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  // Import Excel State
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState([]);
  const [importError, setImportError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const importFileRef = useRef(null);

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
    ketua_penguji_nama: '',
    ketua_penguji_nip: '',
    sekretaris_nama: '',
    sekretaris_nip: '',
    penguji1_nama: '',
    penguji1_nip: '',
    penguji2_nama: '',
    penguji2_nip: '',
    status: 'terjadwal',
    catatan: '',
    link_berkas: ''
  };

  const [formData, setFormData] = useState(initialFormState);
  const [isCustomRoom, setIsCustomRoom] = useState(false);
  const CUSTOM_ROOM_VALUE = '__lainnya__';

  // Student list for autocomplete dropdown
  const registeredStudents = useMemo(() => {
    return getAllRegisteredStudents ? getAllRegisteredStudents() : [];
  }, [getAllRegisteredStudents]);

  // Hanya mahasiswa yang siap sidang (judul sah, bimbingan cukup, di-ACC kedua pembimbing)
  const eligibleStudents = useMemo(() => {
    return registeredStudents.filter(s => {
      const nim = String(s.nim || '').trim();
      if (!nim) return false;
      return checkStudentDefenseEligibility({
        studentNim: nim,
        consultations,
        thesisTitles,
        studentAdvisors
      }).isEligible;
    });
  }, [registeredStudents, consultations, thesisTitles, studentAdvisors]);

  // Handle Toast
  const showToast = (msg, type = 'success') => {
    setToastType(type);
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), type === 'warning' ? 8000 : 4000);
  };

  // Buka Halaman Form Tambah
  const handleOpenAdd = () => {
    setEditingSchedule(null);
    setFormData(initialFormState);
    setIsCustomRoom(false);
    setViewMode('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Buka Halaman Form Edit / Atur Jadwal
  const handleOpenEdit = (sch) => {
    setEditingSchedule(sch);
    setIsCustomRoom(Boolean(sch.ruangan) && !availableRooms.includes(sch.ruangan));
    // Jika status awalnya 'diajukan', form otomatis mengarahkan ke 'dijadwalkan' setelah Kaprodi menentukan tanggal & ruangan
    const nextStatus = (sch.status === 'diajukan' || !sch.tanggal) ? 'dijadwalkan' : (sch.status || 'dijadwalkan');
    const std = registeredStudents.find(s => String(s.nim || '').trim() === String(sch.mhs_nim || '').trim());
    const resolvedEmail = pickActiveEmail(sch.mhs_email, std?.email);

    setFormData({
      mhs_nim: sch.mhs_nim || '',
      mhs_nama: sch.mhs_nama || '',
      mhs_email: resolvedEmail,
      prodi: sch.prodi || 'D3 Manajemen Informatika',
      judul: sch.judul || '',
      jenis_sidang: sch.jenis_sidang || 'Sidang Akhir',
      tanggal: sch.tanggal || new Date().toISOString().split('T')[0],
      waktu_mulai: sch.waktu_mulai || '09:00',
      waktu_selesai: sch.waktu_selesai || '10:30',
      ruangan: sch.ruangan || 'Ruang Sidang MI',
      ketua_penguji_nama: sch.ketua_penguji_nama || '',
      ketua_penguji_nip: sch.ketua_penguji_nip || '',
      sekretaris_nama: sch.sekretaris_nama || '',
      sekretaris_nip: sch.sekretaris_nip || '',
      penguji1_nama: sch.penguji1_nama || '',
      penguji1_nip: sch.penguji1_nip || '',
      penguji2_nama: sch.penguji2_nama || '',
      penguji2_nip: sch.penguji2_nip || '',
      status: nextStatus,
      catatan: sch.catatan || '',
      link_berkas: sch.link_berkas || ''
    });
    setViewMode('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Buka Halaman Detail / Cetak
  const handleOpenDetail = (sch) => {
    setSelectedSchedule(sch);
    setViewMode('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Handle Auto-fill when Student is selected
  const handleStudentSelect = (nim) => {
    if (!nim) return;
    const cleanNim = String(nim).trim();
    const std = registeredStudents.find(s => String(s.nim || '').trim() === cleanNim);
    if (!std) return;

    // Cari dospem 1 & 2 milik mahasiswa (NIP, lalu fallback nama pembimbing)
    const assignment = (studentAdvisors || []).find(sa => String(sa.student_nim || '').trim() === cleanNim);
    const resolveAdvisor = (nip, nama) => {
      const cleanNip = String(nip || '').trim();
      const cleanNama = String(nama || '').trim().toLowerCase();
      return (advisors || []).find(a => cleanNip && String(a.nip || '').trim() === cleanNip)
        || (advisors || []).find(a => cleanNama && String(a.nama || '').trim().toLowerCase() === cleanNama)
        || null;
    };
    const adv1 = resolveAdvisor(
      assignment?.dospem1_nip || std.pembimbing_1_nip,
      assignment?.dospem1_nama || std.pembimbing_1_nama || std.pembimbing_1
    );
    const adv2 = resolveAdvisor(
      assignment?.dospem2_nip || std.pembimbing_2_nip,
      assignment?.dospem2_nama || std.pembimbing_2_nama || std.pembimbing_2
    );

    // Find student's approved thesis title
    const titleObj = (thesisTitles || []).find(t => String(t.mhs_nim || '').trim() === cleanNim || t.profile_id === std.id);
    const initialEmail = pickActiveEmail(std.email);

    setFormData(prev => ({
      ...prev,
      mhs_nim: std.nim,
      mhs_nama: std.nama,
      mhs_email: initialEmail,
      prodi: std.prodi || 'D3 Manajemen Informatika',
      judul: titleObj?.judul || prev.judul || 'Judul Tugas Akhir Belum Terdaftar',
      sekretaris_nama: adv1 ? adv1.nama : '',
      sekretaris_nip: adv1 ? adv1.nip : '',
      penguji1_nama: adv2 ? adv2.nama : '',
      penguji1_nip: adv2 ? adv2.nip : ''
    }));

    // Ambil email aktif terbaru mahasiswa dari Supabase (hasil verifikasi profil mahasiswa)
    getStudentCredential(std.nim, { fresh: true }).then((cred) => {
      const freshEmail = pickActiveEmail(cred?.email);
      if (freshEmail) {
        setFormData(prev => (prev.mhs_nim === std.nim ? { ...prev, mhs_email: freshEmail } : prev));
      }
    }).catch(() => {});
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
          judul: schedulePayload.judul,
          jenis_sidang: schedulePayload.jenis_sidang,
          tanggal: schedulePayload.tanggal,
          waktu_mulai: schedulePayload.waktu_mulai,
          waktu_selesai: schedulePayload.waktu_selesai,
          ruangan: schedulePayload.ruangan,
          ketua_penguji_nama: schedulePayload.ketua_penguji_nama,
          sekretaris_nama: schedulePayload.sekretaris_nama,
          penguji1_nama: schedulePayload.penguji1_nama,
          penguji2_nama: schedulePayload.penguji2_nama,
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
      alert('Mohon masukkan NIM dan Nama Mahasiswa.');
      return;
    }

    const trimmedEmail = String(formData.mhs_email || '').trim();
    if (!trimmedEmail) {
      alert('Mohon isi Email Aktif Mahasiswa tujuan pengiriman undangan jadwal sidang.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      alert('Format Email Aktif Mahasiswa tidak valid.');
      return;
    }
    if (isUnsriStudentEmail(trimmedEmail)) {
      alert('Email @student.unsri.ac.id tidak dapat menerima notifikasi sistem. Gunakan email aktif pribadi mahasiswa (misal Gmail).');
      return;
    }

    if (!formData.tanggal || !formData.waktu_mulai || !formData.waktu_selesai) {
      alert('Mohon tentukan tanggal dan rentang waktu sidang.');
      return;
    }

    const startMinutes = timeStrToMinutes(formData.waktu_mulai);
    const endMinutes = timeStrToMinutes(formData.waktu_selesai);
    if (endMinutes <= startMinutes) {
      alert('Rentang waktu tidak valid: Waktu Selesai sidang harus lebih besar dari Waktu Mulai sidang.');
      return;
    }

    if (!formData.ketua_penguji_nama) {
      alert('Mohon pilih Ketua Penguji sidang.');
      return;
    }

    // Validasi duplikasi dosen dalam susunan dewan penguji pada satu sesi sidang
    const committeeList = [
      { role: 'Ketua Penguji', key: (formData.ketua_penguji_nip || formData.ketua_penguji_nama || '').trim().toLowerCase(), label: formData.ketua_penguji_nama },
      { role: 'Sekretaris', key: (formData.sekretaris_nip || formData.sekretaris_nama || '').trim().toLowerCase(), label: formData.sekretaris_nama },
      { role: 'Penguji 1', key: (formData.penguji1_nip || formData.penguji1_nama || '').trim().toLowerCase(), label: formData.penguji1_nama },
      { role: 'Penguji 2', key: (formData.penguji2_nip || formData.penguji2_nama || '').trim().toLowerCase(), label: formData.penguji2_nama },
    ].filter((item) => Boolean(item.key));

    const seenExaminers = new Map();
    for (const member of committeeList) {
      if (seenExaminers.has(member.key)) {
        alert(`Dosen penguji tidak boleh rangkap dalam satu sesi sidang: ${member.label} terpilih pada posisi ${seenExaminers.get(member.key)} sekaligus ${member.role}.`);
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
      alert(
        `Jadwal ruangan bentrok! Ruangan "${formData.ruangan}" sudah terjadwal pada tanggal ${formData.tanggal} pukul ${conflictingSchedule.waktu_mulai} - ${conflictingSchedule.waktu_selesai} untuk mahasiswa ${conflictingSchedule.mhs_nama}.`
      );
      return;
    }

    // Status otomatis berubah jadi 'dijadwalkan' setelah jadwal dan ruangan diatur
    const targetStatus = (formData.status === 'diajukan' || !formData.status) ? 'dijadwalkan' : formData.status;

    const payload = {
      ...formData,
      mhs_email: trimmedEmail,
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
      alert(`Sidang belum dapat diselesaikan. Tanggal pelaksanaan sidang adalah ${sch.tanggal}, sedangkan hari ini adalah ${todayStr}.`);
      return;
    }

    if (window.confirm(`Apakah Anda yakin ingin menyelesaikan sidang Tugas Akhir untuk ${sch.mhs_nama}? Status akan diubah menjadi 'Selesai'.`)) {
      updateDefenseSchedule(sch.id, { status: 'selesai' });
      showToast(`Sidang Tugas Akhir untuk ${sch.mhs_nama} berhasil diselesaikan.`);
    }
  };

  // Handle Delete Schedule
  const handleDelete = (sch) => {
    if (window.confirm(`Apakah Anda yakin ingin menghapus jadwal sidang untuk ${sch.mhs_nama}?`)) {
      deleteDefenseSchedule(sch.id);
      showToast(`Jadwal sidang ${sch.mhs_nama} telah dihapus.`);
    }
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
          const titleObj = (thesisTitles || []).find(t => String(t.mhs_nim || '').trim() === nim || (std && t.profile_id === std.id));

          const mhs_nama = rawNama || std?.nama || '';
          const prodi = String(r['prodi'] || r['program_studi'] || std?.prodi || 'D3 Manajemen Informatika').trim();
          const rawEmail = String(r['email_aktif'] || r['email'] || r['mhs_email'] || r['email_mahasiswa'] || '').trim();
          const mhs_email = pickActiveEmail(rawEmail, std?.email);
          const judul = String(r['judul_tugas_akhir'] || r['judul'] || r['judul_ta'] || titleObj?.judul || '').trim() || 'Judul Tugas Akhir Belum Terdaftar';
          const jenis_sidang = normalizeJenisSidang(r['jenis_sidang'] || r['tahapan'] || r['tahapan_jenis_sidang'] || r['jenis']);
          const tanggal = normalizeImportDate(r['tanggal'] || r['tanggal_sidang'] || r['tgl'] || r['tgl_sidang']);
          const waktu_mulai = normalizeImportTime(r['jam_mulai'] || r['waktu_mulai'] || r['mulai']);
          const waktu_selesai = normalizeImportTime(r['jam_selesai'] || r['waktu_selesai'] || r['selesai']);
          const ruangan = String(r['ruangan'] || r['ruang'] || r['ruangan_sidang'] || r['ruang_sidang'] || '').trim();
          const link_berkas = String(r['link_berkas'] || r['link'] || r['berkas'] || r['link_berkas_draft_skripsi'] || '').trim();

          const ketua = resolveAdvisorInput(r['ketua_penguji'] || r['ketua'] || r['ketua_penguji_nama'] || r['ketua_penguji_nip']);

          const rawSekr = r['sekretaris_dospem_1'] || r['sekretaris'] || r['sekretaris_penguji'] || r['dospem_1'] || r['pembimbing_1'] || '';
          const sekrFromExcel = resolveAdvisorInput(rawSekr);
          const sekrFallback = resolveAdvisorInput(assignment?.dospem1_nip || std?.pembimbing_1_nip || assignment?.dospem1_nama || std?.pembimbing_1_nama || std?.pembimbing_1);
          const sekretaris = sekrFromExcel.nama ? sekrFromExcel : sekrFallback;

          const rawP1 = r['penguji_1_dospem_2'] || r['penguji_1'] || r['anggota_penguji_1'] || r['dospem_2'] || r['pembimbing_2'] || '';
          const p1FromExcel = resolveAdvisorInput(rawP1);
          const p1Fallback = resolveAdvisorInput(assignment?.dospem2_nip || std?.pembimbing_2_nip || assignment?.dospem2_nama || std?.pembimbing_2_nama || std?.pembimbing_2);
          const penguji1 = p1FromExcel.nama ? p1FromExcel : p1Fallback;

          const rawP2 = r['penguji_2_tamu'] || r['penguji_2'] || r['anggota_penguji_2'] || r['penguji_tamu'] || '';
          const penguji2 = resolveAdvisorInput(rawP2);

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
            { role: 'Sekretaris', key: (sekretaris.nip || sekretaris.nama || '').trim().toLowerCase() },
            { role: 'Penguji 1', key: (penguji1.nip || penguji1.nama || '').trim().toLowerCase() },
            { role: 'Penguji 2', key: (penguji2.nip || penguji2.nama || '').trim().toLowerCase() }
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
            ketua_penguji_nama: ketua.nama,
            ketua_penguji_nip: ketua.nip,
            sekretaris_nama: sekretaris.nama,
            sekretaris_nip: sekretaris.nip,
            penguji1_nama: penguji1.nama,
            penguji1_nip: penguji1.nip,
            penguji2_nama: penguji2.nama,
            penguji2_nip: penguji2.nip,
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
      const matchText = (
        (sch.mhs_nama || '') + ' ' +
        (sch.mhs_nim || '') + ' ' +
        (sch.judul || '') + ' ' +
        (sch.ketua_penguji_nama || '') + ' ' +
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
  }, [defenseSchedules, searchTerm, stageFilter, statusFilter, roomFilter]);

  // Statistics
  const stats = useMemo(() => {
    const list = defenseSchedules || [];
    const total = list.length;
    const diajukan = list.filter(s => s.status === 'diajukan').length;
    const dijadwalkan = list.filter(s => s.status === 'dijadwalkan' || s.status === 'terjadwal').length;
    const selesai = list.filter(s => s.status === 'selesai').length;
    return { total, diajukan, dijadwalkan, selesai };
  }, [defenseSchedules]);

  const printDocumentTitle = useMemo(() => {
    if (viewMode === 'detail' && selectedSchedule) {
      const jenis = selectedSchedule.jenis_sidang || 'Sidang Tugas Akhir';
      const mhsNama = selectedSchedule.mhs_nama || 'Mahasiswa';
      const nimSuffix = selectedSchedule.mhs_nim ? ` (${selectedSchedule.mhs_nim})` : '';
      return `Undangan ${jenis} - ${mhsNama}${nimSuffix}`;
    }
    return 'Daftar Jadwal Sidang Tugas Akhir';
  }, [viewMode, selectedSchedule]);

  usePrintDocumentTitle(printDocumentTitle, 'Undangan Sidang Tugas Akhir');

  return (
    <div className="space-y-6">
      <Head
        title={viewMode === 'detail' && selectedSchedule ? printDocumentTitle : 'Manajemen Jadwal Sidang'}
      />
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-20 right-6 z-50 max-w-md px-5 py-3.5 rounded-2xl shadow-2xl flex items-start space-x-3 text-xs sm:text-sm font-semibold border animate-in fade-in slide-in-from-top-4 ${
            toastType === 'warning'
              ? 'bg-amber-950 text-amber-100 border-amber-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toastType === 'warning' ? (
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          )}
          <span>{toastMessage}</span>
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
                {editingSchedule && (
                  <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Identitas Mahasiswa Terkunci (Tetap)</span>
                  </span>
                )}
              </div>

              {/* Pilih Mahasiswa Otomatis */}
              {!editingSchedule && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Pilih Mahasiswa Siap Sidang (Auto-fill data mahasiswa, judul &amp; pembimbing)
                  </label>
                  <select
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
                    Hanya mahasiswa dengan judul sah, minimal {getMinSessionsPerAdvisor()}x bimbingan per pembimbing, dan di-ACC kedua dospem.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>NIM Mahasiswa <span className="text-rose-500">*</span></span>
                    {editingSchedule && <span className="text-[10px] text-slate-400 font-normal">Terkunci</span>}
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={!!editingSchedule}
                    tabIndex={editingSchedule ? -1 : 0}
                    value={formData.mhs_nim}
                    onChange={(e) => !editingSchedule && setFormData({ ...formData, mhs_nim: e.target.value.replace(/\D/g, '') })}
                    placeholder="Contoh: 09031182328001"
                    className={`w-full px-4 py-2.5 rounded-xl border font-mono font-semibold text-xs outline-none transition-all ${
                      editingSchedule
                        ? 'bg-slate-100/80 border-slate-200 text-slate-600 cursor-not-allowed select-none'
                        : 'border-slate-300 focus:border-indigo-600 text-slate-900 bg-white'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span>Nama Mahasiswa <span className="text-rose-500">*</span></span>
                    {editingSchedule && <span className="text-[10px] text-slate-400 font-normal">Terkunci</span>}
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={!!editingSchedule}
                    tabIndex={editingSchedule ? -1 : 0}
                    value={formData.mhs_nama}
                    onChange={(e) => !editingSchedule && setFormData({ ...formData, mhs_nama: e.target.value })}
                    placeholder="Nama lengkap mahasiswa"
                    className={`w-full px-4 py-2.5 rounded-xl border font-medium text-xs outline-none transition-all ${
                      editingSchedule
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
                    <span>Email Aktif Mahasiswa (Tujuan Notifikasi Jadwal Sidang) <span className="text-rose-500">*</span></span>
                  </span>
                </label>
                <input
                  type="email"
                  required
                  value={formData.mhs_email}
                  onChange={(e) => setFormData({ ...formData, mhs_email: e.target.value })}
                  placeholder="Contoh: mahasiswa@gmail.com (otomatis terisi jika mahasiswa sudah verifikasi email)"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 text-slate-900 bg-white font-medium text-xs outline-none transition-all"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Undangan jadwal sidang akan otomatis dikirim ke email ini saat disimpan. Hindari domain <span className="font-semibold text-amber-700">@student.unsri.ac.id</span>.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                  <span>Judul Tugas Akhir <span className="text-rose-500">*</span></span>
                  {editingSchedule && <span className="text-[10px] text-slate-400 font-normal">Terkunci</span>}
                </label>
                <textarea
                  rows={2}
                  required
                  readOnly={!!editingSchedule}
                  tabIndex={editingSchedule ? -1 : 0}
                  value={formData.judul}
                  onChange={(e) => !editingSchedule && setFormData({ ...formData, judul: e.target.value })}
                  placeholder="Masukkan judul tugas akhir lengkap..."
                  className={`w-full px-4 py-2.5 rounded-xl border font-medium text-xs outline-none transition-all leading-relaxed ${
                    editingSchedule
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
            <div className="bg-white p-6 sm:p-7 rounded-3xl border border-slate-200 shadow-2xs space-y-4">
              <div className="flex items-center space-x-2 text-slate-900 font-bold text-sm border-b border-slate-100 pb-3">
                <UserCheck className="w-5 h-5 text-indigo-600" />
                <span>3. Susunan Tim Dewan Penguji</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Ketua Penguji */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Ketua Penguji <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formData.ketua_penguji_nip}
                    onChange={(e) => {
                      const adv = (advisors || []).find(a => a.nip === e.target.value);
                      setFormData({
                        ...formData,
                        ketua_penguji_nip: e.target.value,
                        ketua_penguji_nama: adv ? adv.nama : ''
                      });
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                  >
                    <option value="">-- Pilih Ketua Penguji --</option>
                    {(advisors || []).map(a => (
                      <option key={a.id} value={a.nip}>
                        {a.nama}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Sekretaris Penguji (Dospem 1) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Sekretaris Penguji (Dospem 1)
                  </label>
                  <select
                    value={formData.sekretaris_nip}
                    onChange={(e) => {
                      const adv = (advisors || []).find(a => a.nip === e.target.value);
                      setFormData({
                        ...formData,
                        sekretaris_nip: e.target.value,
                        sekretaris_nama: adv ? adv.nama : ''
                      });
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                  >
                    <option value="">-- Pilih Sekretaris (Dospem 1) --</option>
                    {(advisors || []).map(a => (
                      <option key={a.id} value={a.nip}>
                        {a.nama}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Penguji 1 (Dospem 2) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Anggota Penguji 1 (Dospem 2)
                  </label>
                  <select
                    value={formData.penguji1_nip}
                    onChange={(e) => {
                      const adv = (advisors || []).find(a => a.nip === e.target.value);
                      setFormData({
                        ...formData,
                        penguji1_nip: e.target.value,
                        penguji1_nama: adv ? adv.nama : ''
                      });
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                  >
                    <option value="">-- Pilih Penguji 1 --</option>
                    {(advisors || []).map(a => (
                      <option key={a.id} value={a.nip}>
                        {a.nama}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Penguji 2 */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Anggota Penguji 2 / Tamu
                  </label>
                  <select
                    value={formData.penguji2_nip}
                    onChange={(e) => {
                      const adv = (advisors || []).find(a => a.nip === e.target.value);
                      setFormData({
                        ...formData,
                        penguji2_nip: e.target.value,
                        penguji2_nama: adv ? adv.nama : ''
                      });
                    }}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 bg-white font-medium text-xs outline-none transition-all cursor-pointer"
                  >
                    <option value="">-- Pilih Penguji 2 --</option>
                    {(advisors || []).map(a => (
                      <option key={a.id} value={a.nip}>
                        {a.nama}
                      </option>
                    ))}
                  </select>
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
      {/* TAMPILAN 2: HALAMAN DETAIL & CETAK UNDANGAN SIDANG (FULL PAGE VIEW) */}
      {/* ========================================================================= */}
      {viewMode === 'detail' && selectedSchedule && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Header Action Bar */}
          <div className="flex items-center justify-between bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-2xs print:hidden">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className="p-2.5 rounded-2xl border border-slate-200 hover:bg-slate-100 text-slate-700 transition-all flex items-center space-x-2 text-xs font-bold cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Daftar Jadwal</span>
            </button>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => printDocumentWithTitle(printDocumentTitle, 'Undangan Sidang Tugas Akhir')}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/30 transition-all flex items-center space-x-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Undangan Sidang</span>
              </button>
            </div>
          </div>

          {/* Lembar Surat Resmi (Printable Paper) */}
          <div className="bg-white rounded-3xl max-w-3xl mx-auto p-8 sm:p-12 shadow-md border border-slate-200 space-y-6 print:p-0 print:border-none print:shadow-none">
            {/* Header Surat */}
            <div className="text-center border-b-2 border-slate-900 pb-4 space-y-1">
              <div className="text-xs font-extrabold uppercase tracking-widest text-slate-700">
                KEMENTERIAN PENDIDIKAN TINGGI, SAINS, DAN TEKNOLOGI
              </div>
              <div className="text-base font-black uppercase tracking-wider text-slate-900">
                UNIVERSITAS SRIWIJAYA - FAKULTAS ILMU KOMPUTER
              </div>
              <div className="text-xs font-bold text-slate-800">
                PROGRAM STUDI D3 MANAJEMEN INFORMATIKA
              </div>
              <p className="text-[11px] text-slate-500 font-serif italic">
                Jl. Raya Palembang-Prabumulih Km. 32 Indralaya, Ogan Ilir, Sumatera Selatan
              </p>
            </div>

            {/* Judul Dokumen */}
            <div className="text-center space-y-1 pt-2">
              <h3 className="text-sm font-extrabold uppercase underline tracking-wide text-slate-900">
                UNDANGAN SIDANG / SEMINAR TUGAS AKHIR
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                Nomor: 042/UN9.1.8/TA-DIPKOM/{new Date().getFullYear()}
              </p>
            </div>

            {/* Isi Surat */}
            <div className="space-y-4 text-xs text-slate-800 leading-relaxed pt-2">
              <p>
                Bersama ini diundang kepada Bapak/Ibu Dewan Penguji untuk menghadiri dan menguji pelaksanaan 
                <strong> {selectedSchedule.jenis_sidang} </strong> mahasiswa Tugas Akhir yang akan dilaksanakan pada:
              </p>

              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500 font-medium">Hari, Tanggal</span>
                  <span className="col-span-2 font-bold text-slate-900">
                    : {new Date(selectedSchedule.tanggal).toLocaleDateString('id-ID', {
                      weekday: 'long',
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric'
                    })}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500 font-medium">Waktu Sidang</span>
                  <span className="col-span-2 font-bold text-slate-900">
                    : {selectedSchedule.waktu_mulai} - {selectedSchedule.waktu_selesai} WIB
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <span className="text-slate-500 font-medium">Tempat / Ruangan</span>
                  <span className="col-span-2 font-bold text-slate-900">: {selectedSchedule.ruangan}</span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="font-bold text-slate-900">Mahasiswa yang diuji:</div>
                <div className="pl-4 space-y-1 text-xs">
                  <div><strong>Nama:</strong> {selectedSchedule.mhs_nama}</div>
                  <div><strong>NIM:</strong> {selectedSchedule.mhs_nim}</div>
                  <div><strong>Program Studi:</strong> {selectedSchedule.prodi}</div>
                  <div><strong>Judul Tugas Akhir:</strong> <em>"{selectedSchedule.judul}"</em></div>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="font-bold text-slate-900">Susunan Tim Dewan Penguji:</div>
                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4">Jabatan Tim Penguji</th>
                        <th className="py-2.5 px-4">Nama Lengkap Dosen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      <tr>
                        <td className="py-2.5 px-4 font-semibold text-slate-600">Ketua Penguji</td>
                        <td className="py-2.5 px-4 font-bold text-slate-900">{selectedSchedule.ketua_penguji_nama || '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 font-semibold text-slate-600">Sekretaris Penguji (Dospem 1)</td>
                        <td className="py-2.5 px-4 text-slate-800">{selectedSchedule.sekretaris_nama || '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 font-semibold text-slate-600">Anggota Penguji 1 (Dospem 2)</td>
                        <td className="py-2.5 px-4 text-slate-800">{selectedSchedule.penguji1_nama || '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 font-semibold text-slate-600">Anggota Penguji 2</td>
                        <td className="py-2.5 px-4 text-slate-800">{selectedSchedule.penguji2_nama || '-'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedSchedule.catatan && (
                <div className="p-3.5 bg-amber-50 rounded-2xl border border-amber-200 text-amber-900 text-xs">
                  <strong>Catatan:</strong> {selectedSchedule.catatan}
                </div>
              )}
            </div>

            {/* Tanda Tangan Kaprodi */}
            <div className="pt-8 flex justify-end text-xs">
              <div className="text-center space-y-14">
                <div>
                  Indralaya, {new Date().toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' })}<br />
                  Koordinator Program Studi,
                </div>
                <div>
                  <strong className="underline block text-sm">Dr. Deris Stiawan, M.T., Ph.D.</strong>
                  <span className="text-[11px] text-slate-500">NIP. 197805122003121001</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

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
                  Manajemen Jadwal Sidang Tugas Akhir
                </h1>
                <p className="text-xs sm:text-sm text-blue-100/90 leading-relaxed font-normal">
                  Penetapan jadwal Seminar Proposal, Seminar Hasil, dan Sidang Komprehensif / Akhir, alokasi ruangan, serta susunan lengkap tim dewan penguji.
                </p>
              </div>
            </div>
          )}

          {/* Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[11px] font-bold uppercase tracking-wider">Total Jadwal</span>
                <div className="p-2 rounded-xl bg-slate-100 text-slate-600">
                  <CalendarDays className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-extrabold text-slate-900">{stats.total}</div>
              <p className="text-[10px] text-slate-500">Semua usulan &amp; jadwal sidang</p>
            </div>
          </div>

          {/* Filter and Action Header */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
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

          {/* Table: Daftar Jadwal Sidang (Compact - Tanpa scroll horizontal) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <table className="w-full text-left border-collapse table-auto">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                  <th className="py-3 px-3 w-10 text-center">No</th>
                  <th className="py-3 px-3 w-1/5">Mahasiswa &amp; NIM</th>
                  <th className="py-3 px-3 w-1/4">Judul Tugas Akhir</th>
                  <th className="py-3 px-3 w-1/6">Jenis &amp; Ruangan</th>
                  <th className="py-3 px-3 w-1/6">Waktu Sidang</th>
                  <th className="py-3 px-3 w-1/5">Dewan Penguji</th>
                  <th className="py-3 px-3 text-center w-36">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                {filteredSchedules.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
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
                    const isSelesai = normStatus === 'selesai';
                    const isDijadwalkan = normStatus === 'dijadwalkan' || normStatus === 'terjadwal';

                    const todayStr = new Date().toLocaleDateString('en-CA'); // 'YYYY-MM-DD'
                    const isDateReached = Boolean(sch.tanggal && todayStr >= sch.tanggal);

                    const stageColor =
                      sch.jenis_sidang === 'Sidang Akhir'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                        : sch.jenis_sidang === 'Seminar Hasil'
                        ? 'bg-blue-100 text-blue-800 border-blue-200'
                        : 'bg-amber-100 text-amber-800 border-amber-200';

                    return (
                      <tr key={sch.id} className="hover:bg-slate-50/70 transition-colors">
                        {/* No */}
                        <td className="py-3 px-2 text-center text-[11px] text-slate-400 font-semibold align-top">
                          {index + 1}
                        </td>

                        {/* Mahasiswa */}
                        <td className="py-3 px-3 align-top">
                          <div className="font-bold text-slate-900 leading-snug">{sch.mhs_nama}</div>
                          <div className="text-[10px] text-indigo-700 font-mono font-bold">NIM. {sch.mhs_nim}</div>
                          <div className="text-[10px] text-slate-500">{sch.prodi}</div>
                        </td>

                        {/* Judul TA */}
                        <td className="py-3 px-3 align-top">
                          <p className="text-[11px] text-slate-800 font-medium leading-relaxed italic line-clamp-2" title={sch.judul}>
                            "{sch.judul}"
                          </p>
                        </td>

                        {/* Jenis & Ruangan */}
                        <td className="py-3 px-3 align-top">
                          <div className="space-y-1">
                            <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${stageColor}`}>
                              {sch.jenis_sidang || 'Sidang Akhir'}
                            </span>
                            {sch.ruangan ? (
                              <div className="flex items-center space-x-1 text-[11px] text-slate-600">
                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate max-w-[150px]" title={sch.ruangan}>{sch.ruangan}</span>
                              </div>
                            ) : (
                              <div className="flex items-center space-x-1 text-[10px] text-amber-700 italic">
                                <MapPin className="w-3 h-3 text-amber-500 shrink-0" />
                                <span>Belum dialokasikan</span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Waktu Sidang */}
                        <td className="py-3 px-3 align-top">
                          {sch.tanggal ? (
                            <div className="space-y-0.5">
                              <div className="font-semibold text-slate-900 text-[11px]">
                                {new Date(sch.tanggal).toLocaleDateString('id-ID', {
                                  weekday: 'short',
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric'
                                })}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono flex items-center space-x-1">
                                <Clock className="w-3 h-3 text-slate-400" />
                                <span>{sch.waktu_mulai || '09:00'} - {sch.waktu_selesai || '10:30'} WIB</span>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <div className="font-bold text-amber-700 text-[11px] flex items-center space-x-1">
                                <Clock className="w-3 h-3 text-amber-600" />
                                <span>Menunggu Jadwal</span>
                              </div>
                              <div className="text-[10px] text-slate-400">Belum ditentukan</div>
                            </div>
                          )}
                        </td>

                        {/* Dewan Penguji */}
                        <td className="py-3 px-3 align-top">
                          {isDiajukan && !sch.ketua_penguji_nama ? (
                            <div className="space-y-0.5 text-[11px]">
                              <div className="text-amber-700 font-bold text-[10px] uppercase tracking-wide">
                                Perlu Atur Penguji
                              </div>
                              {sch.sekretaris_nama && (
                                <div className="text-slate-500 text-[10px] truncate max-w-[180px]">
                                  <span className="font-bold text-slate-400">Dospem 1: </span>{sch.sekretaris_nama}
                                </div>
                              )}
                              {sch.penguji1_nama && (
                                <div className="text-slate-500 text-[10px] truncate max-w-[180px]">
                                  <span className="font-bold text-slate-400">Dospem 2: </span>{sch.penguji1_nama}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-0.5 text-[11px]">
                              <div className="text-slate-800">
                                <span className="font-bold text-slate-500 text-[10px]">Ketua: </span>
                                <span className="font-medium">{sch.ketua_penguji_nama || '-'}</span>
                              </div>
                              <div className="text-slate-600 text-[10.5px]">
                                <span className="font-bold text-slate-400 text-[10px]">Sekr: </span>
                                <span>{sch.sekretaris_nama || '-'}</span>
                              </div>
                              {sch.penguji1_nama && (
                                <div className="text-slate-500 text-[10px] truncate max-w-[180px]" title={sch.penguji1_nama}>
                                  <span className="font-bold text-slate-400">P1: </span>{sch.penguji1_nama}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Aksi */}
                        <td className="py-3 px-3 text-center align-top">
                          {isDiajukan ? (
                            <div className="flex items-center justify-center space-x-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(sch)}
                                className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                                title="Atur tanggal, ruangan, dan dewan penguji sidang"
                              >
                                <CalendarDays className="w-3.5 h-3.5" />
                                <span>Atur Jadwal</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(sch)}
                                title="Hapus Pengajuan"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : isSelesai ? (
                            <div className="flex items-center justify-center space-x-1">
                              <button
                                type="button"
                                onClick={() => handleOpenDetail(sch)}
                                title="Cetak Berkas Undangan / Berita Acara"
                                className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(sch)}
                                title="Edit Detail"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-center space-x-1">
                              <button
                                type="button"
                                onClick={() => handleOpenDetail(sch)}
                                title="Cetak Undangan Sidang"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(sch)}
                                title="Edit Jadwal"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(sch)}
                                title="Hapus Jadwal"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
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
                                <div><span className="font-bold text-slate-500">Ketua:</span> {row.ketua_penguji_nama || '-'}</div>
                                {row.sekretaris_nama && (
                                  <div><span className="font-bold text-slate-500">Sekr:</span> {row.sekretaris_nama}</div>
                                )}
                                {row.penguji1_nama && (
                                  <div><span className="font-bold text-slate-500">P1:</span> {row.penguji1_nama}</div>
                                )}
                                {row.penguji2_nama && (
                                  <div><span className="font-bold text-slate-500">P2:</span> {row.penguji2_nama}</div>
                                )}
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
