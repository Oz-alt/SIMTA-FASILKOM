import React, { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Link } from '@inertiajs/react';
import StudentWhatsAppLink from '../../Components/common/StudentWhatsAppLink.jsx';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
import AdvisorProgressCards from '../../Components/common/AdvisorProgressCards.jsx';
import {
  buildAdvisorNameMap,
  calculateBimbinganEligibility,
  filterStudentsAssignedToDosen,
  getDosenRoleForStudent,
  getMinSessionsPerAdvisor,
  getMinTotalSessionsDefense,
  resolveAdvisorDisplayName,
  isStudentGraduated
} from '../../lib/consultationUtils.js';
import { 
  Users, 
  Search 
} from 'lucide-react';

export default function MahasiswaBimbinganPage() {
  const {
    currentUser,
    advisors,
    studentAdvisors,
    thesisTitles,
    consultations,
    minSessionsRequirement,
    defenseSchedules = [],
    masterStudents = [],
    studentAccounts = [],
    getAllMahasiswaAccounts,
    accountsVersion
  } = useAuth();
  const minPerAdvisor = minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor();
  const targetTotal = minSessionsRequirement?.minTotal || getMinTotalSessionsDefense();

  const resolvedStudentAccounts = useMemo(() => {
    if (typeof getAllMahasiswaAccounts === 'function') {
      return getAllMahasiswaAccounts();
    }
    return studentAccounts;
  }, [getAllMahasiswaAccounts, studentAccounts, accountsVersion]);

  const advisorNameMap = useMemo(
    () => buildAdvisorNameMap(advisors, currentUser),
    [advisors, currentUser]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [filterHealth, setFilterHealth] = useState('all'); // 'all' | 'new' | 'active' | 'warning'
  const [sentReminders, setSentReminders] = useState({});

  // Pelacakan pengajuan yang telah dilihat / dibuka dosen
  const [seenStudentMap, setSeenStudentMap] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('simta_seen_student_bimbingan') || '{}');
    } catch {
      return {};
    }
  });

  const [seenConsultationIds, setSeenConsultationIds] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('simta_seen_consultation_ids') || '[]'));
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    const handleSync = () => {
      try {
        setSeenStudentMap(JSON.parse(localStorage.getItem('simta_seen_student_bimbingan') || '{}'));
        setSeenConsultationIds(new Set(JSON.parse(localStorage.getItem('simta_seen_consultation_ids') || '[]')));
      } catch {}
    };
    window.addEventListener('storage', handleSync);
    window.addEventListener('simta_notifications_updated', handleSync);
    return () => {
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('simta_notifications_updated', handleSync);
    };
  }, []);

  const handleOpenStudentLog = (studentNim, pendingList = []) => {
    try {
      const seen = JSON.parse(localStorage.getItem('simta_seen_student_bimbingan') || '{}');
      seen[String(studentNim).trim()] = Date.now();
      localStorage.setItem('simta_seen_student_bimbingan', JSON.stringify(seen));

      const seenIds = new Set(JSON.parse(localStorage.getItem('simta_seen_consultation_ids') || '[]'));
      (pendingList || []).forEach(c => {
        if (c?.id) seenIds.add(String(c.id));
      });
      localStorage.setItem('simta_seen_consultation_ids', JSON.stringify(Array.from(seenIds)));

      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new Event('simta_notifications_updated'));
    } catch {}
  };

  // 1. Filter students assigned to this dosen
  const assignedStudents = useMemo(
    () => filterStudentsAssignedToDosen(studentAdvisors, currentUser, thesisTitles),
    [studentAdvisors, currentUser, thesisTitles]
  );

  const isDummyTitle = (val) => {
    const clean = String(val || '').trim();
    return (
      !clean ||
      clean === '-' ||
      clean === 'Judul Tugas Akhir' ||
      clean === 'Sistem Informasi Tugas Akhir' ||
      clean === 'Rancang Bangun Sistem Informasi Tugas Akhir' ||
      clean === 'Rancang Bangun Sistem Informasi Tugas Akhir Berbasis Web' ||
      clean.includes('Peminjaman Ruang Sidang')
    );
  };

  // 2. Data mahasiswa aktif (mahasiswa yang sudah lulus tidak lagi ditampilkan di halaman kemajuan)
  const enrichedStudents = useMemo(() => {
    return assignedStudents
      .filter((student) => {
        const studentNim = String(student.student_nim || '').trim();
        const title = thesisTitles.find((t) => String(t.mhs_nim || '').trim() === studentNim);
        return !isStudentGraduated(student, title, defenseSchedules, resolvedStudentAccounts, resolvedStudentAccounts);
      })
      .map((student) => {
      const studentNim = String(student.student_nim || '').trim();
      const title = thesisTitles.find(t => String(t.mhs_nim || '').trim() === studentNim);

      // Konsultasi milik mahasiswa ini
      const mhsConsultations = consultations.filter(c => String(c.mhs_nim || c.nim || '').trim() === studentNim);
      const stats = calculateBimbinganEligibility(mhsConsultations, studentNim, {
        minPerAdvisor,
        minTotal: targetTotal,
        studentAdvisor: student,
        thesisTitle: title
      });
      const selfAdvisorRole = getDosenRoleForStudent(student, title, currentUser);

      // Pengajuan bimbingan baru yang belum diperiksa (status menunggu tanggapan)
      const pendingConsultations = mhsConsultations.filter(c =>
        !c.status ||
        c.status === 'menunggu' ||
        c.status === 'menunggu_tanggapan' ||
        c.status === 'menunggu_validasi' ||
        c.status === 'pending' ||
        c.jenis_revisi === 'Menunggu'
      );

      const totalCount = mhsConsultations.length;
      const progressPercent = stats.progressPercent;
      const pendingCount = pendingConsultations.length;

      // Mahasiswa hanya memiliki indikator titik merah jika ada pengajuan bimbingan yang belum pernah dilihat/dibuka dosen
      const lastSeenTime = seenStudentMap[studentNim] ? Number(seenStudentMap[studentNim]) : 0;
      
      const unviewedPendingConsultations = pendingConsultations.filter(c => {
        if (c.id && seenConsultationIds.has(String(c.id))) return false;
        if (lastSeenTime > 0) {
          const cTime = c.created_at || c.tanggal ? new Date(c.created_at || c.tanggal).getTime() : 0;
          if (cTime && lastSeenTime >= cTime) return false;
          if (!cTime) return false;
        }
        return true;
      });

      const hasNewSubmission = unviewedPendingConsultations.length > 0;

      // Ambil waktu pengajuan bimbingan terbaru untuk keperluan pengurutan
      const latestPendingDate = hasNewSubmission 
        ? (unviewedPendingConsultations[0]?.tanggal || unviewedPendingConsultations[0]?.created_at || '2026-10-28')
        : null;

      let lastDate = null;
      let daysInactive = 999;

      if (mhsConsultations.length > 0) {
        const sorted = [...mhsConsultations].sort((a, b) => new Date(b.created_at || b.tanggal) - new Date(a.created_at || a.tanggal));
        lastDate = sorted[0].tanggal || sorted[0].created_at;
        if (lastDate) {
          const diffMs = Date.now() - new Date(lastDate).getTime();
          daysInactive = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
        }
      }

      // Inaktif jika > 21 hari tanpa bimbingan
      const isInactive = daysInactive > 21;

      const dospem1Nip = student.dospem1_nip || title?.pembimbing_1_nip || '';
      const dospem2Nip = student.dospem2_nip || title?.pembimbing_2_nip || '';

      return {
        ...student,
        thesisTitle: title?.judul || (!isDummyTitle(student.judul_ta) ? student.judul_ta : '-'),
        totalConsultations: totalCount,
        approvedConsultations: stats.totalEvaluated,
        countPemb1: stats.countPemb1,
        countPemb2: stats.countPemb2,
        selfAdvisorRole,
        dospem1Nama: resolveAdvisorDisplayName({
          nip: dospem1Nip,
          directName: student.dospem1_nama,
          titleName: title?.pembimbing_1_nama,
          titleFallback: title?.pembimbing_1,
          studentConsultations: mhsConsultations,
          roleSlot: 1,
          advisorNameMap,
        }),
        dospem2Nama: resolveAdvisorDisplayName({
          nip: dospem2Nip,
          directName: student.dospem2_nama,
          titleName: title?.pembimbing_2_nama,
          titleFallback: title?.pembimbing_2,
          studentConsultations: mhsConsultations,
          roleSlot: 2,
          advisorNameMap,
        }),
        pendingCount,
        pendingConsultationsList: pendingConsultations,
        hasNewSubmission,
        latestPendingDate,
        progressPercent,
        daysInactive,
        isInactive,
        isReadyForDefense: stats.isEligibleForDefense
      };
    });
  }, [assignedStudents, advisorNameMap, thesisTitles, consultations, seenStudentMap, seenConsultationIds, currentUser, minPerAdvisor, targetTotal, defenseSchedules, resolvedStudentAccounts]);

  // 3. Filter dan Pengurutan Otomatis:
  // Data mahasiswa yang memiliki pengajuan baru (hasNewSubmission) diprioritaskan di urutan paling atas!
  const filteredStudents = useMemo(() => {
    const list = enrichedStudents.filter(s => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch = !q ||
        s.student_nama.toLowerCase().includes(q) ||
        s.student_nim.toLowerCase().includes(q) ||
        s.thesisTitle.toLowerCase().includes(q);

      const matchHealth = 
        filterHealth === 'all' ||
        (filterHealth === 'active' && s.totalConsultations > 0) ||
        (filterHealth === 'none' && s.totalConsultations === 0);

      return matchSearch && matchHealth;
    });

    // Otomatis prioritaskan pengajuan baru paling atas
    return list.sort((a, b) => {
      // 1. Yang punya pengajuan baru (belum diperiksa) pindah ke urutan teratas
      if (a.hasNewSubmission && !b.hasNewSubmission) return -1;
      if (!a.hasNewSubmission && b.hasNewSubmission) return 1;

      // 2. Jika sama-sama ada pengajuan baru, dahulukan tanggal pengajuan yang paling baru
      if (a.hasNewSubmission && b.hasNewSubmission) {
        const timeA = new Date(a.latestPendingDate || '2026-01-01').getTime();
        const timeB = new Date(b.latestPendingDate || '2026-01-01').getTime();
        return timeB - timeA;
      }

      // 3. Sisanya diurutkan alfabetis nama
      return a.student_nama.localeCompare(b.student_nama);
    });
  }, [enrichedStudents, searchQuery, filterHealth]);

  const handleSendReminder = (studentNim) => {
    setSentReminders(prev => ({ ...prev, [studentNim]: true }));
    setTimeout(() => {
      setSentReminders(prev => ({ ...prev, [studentNim]: false }));
    }, 4000);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      
      {/* ── 1. HEADER BANNER ── */}
      <DosenHeaderBanner
        title="Kemajuan Mahasiswa"
        subtitle="SISTEM MONITORING TUGAS AKHIR"
      />



      {/* ── 3. SEARCH & FILTERS ── */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-3 sm:p-4 shadow-xs flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-80 shrink-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Cari..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-10 pl-10 pr-9 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors"
          />
          {searchQuery && (
            <button 
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
            >
              ✕
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <select
            value={filterHealth}
            onChange={(e) => setFilterHealth(e.target.value)}
            className="w-full md:w-48 h-10 px-3 bg-slate-50/70 hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors cursor-pointer"
          >
            <option value="all">Semua</option>
            <option value="active">Sudah Bimbingan</option>
            <option value="none">Belum Bimbingan</option>
          </select>
        </div>
      </div>

      {/* ── 4. STUDENT CARDS LIST (DENGAN PRIORITAS PENGAJUAN BARU DI ATAS) ── */}
      <div className="space-y-3">
        {filteredStudents.length === 0 ? (
          <div className="bg-white border border-slate-200/80 rounded-2xl p-12 text-center space-y-3 shadow-xs">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-700">Tidak ada data mahasiswa yang sesuai</div>
            <p className="text-xs text-slate-400 max-w-md mx-auto font-normal">
              Silakan sesuaikan kata kunci pencarian atau tombol filter status di atas.
            </p>
          </div>
        ) : (
          filteredStudents.map((student) => (
            <div 
              key={student.id} 
              className="relative bg-white rounded-xl p-3.5 sm:p-4 transition-all shadow-xs hover:shadow-sm border border-slate-200/80 hover:border-slate-300"
            >
              {/* Titik Merah Otomatis di Sudut Kiri Atas Ketika Ada Pengajuan Baru */}
              {student.hasNewSubmission && (
                <span 
                  className="absolute -top-1 -left-1 flex h-2.5 w-2.5 z-10" 
                  title="Ada pengajuan bimbingan baru"
                >
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500 ring-2 ring-white shadow-xs"></span>
                </span>
              )}

              {/* Baris Konten: Nama, Judul & Kartu Pembimbing (Kiri) & Progres Bimbingan di atas Tombol Log (Kanan) */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                
                {/* Kolom Kiri: Nama Mahasiswa, Judul TA di Tengah, dan Kartu Pembimbing 1 & 2 */}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    {/* Nama Mahasiswa (Tautan WhatsApp bersih tanpa ikon) */}
                    <StudentWhatsAppLink
                      student={student}
                      nim={student.student_nim}
                      nama={student.student_nama}
                      className="font-medium text-[11px] text-slate-900 tracking-tight hover:text-emerald-700 leading-tight"
                      showIcon={false}
                    >
                      {student.student_nama}
                    </StudentWhatsAppLink>

                    {/* NIM */}
                    <span className="font-mono text-[9.5px] text-slate-500 bg-slate-100/90 border border-slate-200/60 px-1.5 py-0.5 rounded font-medium leading-none">
                      {student.student_nim}
                    </span>
                  </div>

                  {/* Judul Tugas Akhir di tengah antara Nama Mahasiswa dan Dosen Pembimbing */}
                  <p className="text-[11px] text-slate-600 leading-relaxed font-normal" title={student.thesisTitle}>
                    {student.thesisTitle}
                  </p>

                  {/* Kartu Pembimbing 1 & Pembimbing 2 */}
                  <AdvisorProgressCards
                    dospem1Nama={student.dospem1Nama}
                    dospem2Nama={student.dospem2Nama}
                    countPemb1={student.countPemb1}
                    countPemb2={student.countPemb2}
                    minPerAdvisor={minPerAdvisor}
                    className="pt-0.5"
                  />
                </div>

                {/* Kolom Kanan: Kemajuan Mahasiswa di ATAS Tombol Catatan */}
                <div className="w-full lg:w-72 shrink-0 space-y-2">
                  {/* Kemajuan Mahasiswa Sederhana & Bersih */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center text-[11px] font-medium">
                      <span className="text-slate-500">Kemajuan Mahasiswa</span>
                      <span className={`font-mono font-semibold ${student.isReadyForDefense ? 'text-emerald-600' : 'text-indigo-600'}`}>
                        {student.progressPercent}%
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div 
                        className={`h-full rounded-full transition-all duration-500 ${
                          student.isReadyForDefense ? 'bg-emerald-500' : 'bg-indigo-600'
                        }`}
                        style={{ width: `${student.progressPercent > 0 ? Math.max(student.progressPercent, 4) : 0}%` }}
                      />
                    </div>
                  </div>

                  {/* Tombol Aksi */}
                  <div className="flex items-center space-x-2">
                    <Link
                      href={`/dosen/validasi?nim=${student.student_nim}`}
                      onClick={() => handleOpenStudentLog(student.student_nim, student.pendingConsultationsList)}
                      className="flex-1 inline-flex items-center justify-center px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-all shadow-xs cursor-pointer bg-indigo-600 hover:bg-indigo-700 text-white"
                    >
                      <span>Catatan</span>
                    </Link>

                    {student.isInactive && (
                      <button
                        onClick={() => handleSendReminder(student.student_nim)}
                        disabled={sentReminders[student.student_nim]}
                        className="inline-flex items-center justify-center px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-medium border border-amber-200/90 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
                        title="Kirim pengingat agar mahasiswa aktif bimbingan"
                      >
                        <span>{sentReminders[student.student_nim] ? 'Terkirim' : 'Ingatkan'}</span>
                      </button>
                    )}
                  </div>
                </div>

              </div>

            </div>
          ))
        )}
      </div>

      {/* Total Mahasiswa di Bawah Kiri */}
      <div className="flex items-center justify-between text-xs text-slate-500 px-1 pt-1">
        <p>Total Mahasiswa {filteredStudents.length}</p>
      </div>

    </div>
  );
}
