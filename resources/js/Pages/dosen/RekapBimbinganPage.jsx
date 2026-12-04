import React, { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Head, Link, usePage } from '@inertiajs/react';
import StudentWhatsAppLink from '../../Components/common/StudentWhatsAppLink.jsx';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
import { printDocumentWithTitle, usePrintDocumentTitle } from '../../lib/printUtils.js';
import {
  buildAdvisorNameMap,
  calculateBimbinganEligibility,
  filterStudentsAssignedToDosen,
  getConsultationInactivity,
  getDosenRoleForStudent,
  getMinSessionsPerAdvisor,
  resolveAdvisorDisplayName,
  isStudentGraduated
} from '../../lib/consultationUtils.js';
import {
  Printer,
  Search
} from 'lucide-react';

export default function RekapBimbinganPage() {
  const { url } = usePage();
  const {
    currentUser,
    advisors = [],
    studentAdvisors,
    thesisTitles,
    consultations,
    studentAccounts = [],
    masterStudents = [],
    getAllMahasiswaAccounts,
    accountsVersion,
    minSessionsRequirement,
    defenseSchedules = []
  } = useAuth();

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

  const dosenPrintName = currentUser?.nama || currentUser?.name || '';
  const printDocumentTitle = useMemo(
    () => (dosenPrintName ? `Daftar Mahasiswa Bimbingan - ${dosenPrintName}` : 'Daftar Mahasiswa Bimbingan'),
    [dosenPrintName]
  );
  usePrintDocumentTitle(printDocumentTitle, 'Daftar Mahasiswa Bimbingan');

  const readFilterFromUrl = (rawUrl) => {
    const queryStr = typeof rawUrl === 'string' && rawUrl.includes('?')
      ? rawUrl.split('?')[1]
      : (typeof window !== 'undefined' ? window.location.search.replace(/^\?/, '') : '');
    const param = new URLSearchParams(queryStr).get('filter') || 'all';
    const allowed = new Set(['all', 'eligible', 'ineligible', 'under_24', 'overdue_30', 'overdue_60']);
    return allowed.has(param) ? param : 'all';
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [filterAngkatan, setFilterAngkatan] = useState('all');
  const [filterStatus, setFilterStatus] = useState(() => readFilterFromUrl(url)); // 'all' | 'under_24' | 'overdue_30' | 'overdue_60' | 'eligible' | 'ineligible'

  useEffect(() => {
    setFilterStatus(readFilterFromUrl(url));
  }, [url]);

  const MIN_BIMBINGAN = minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor(); // Minimal bimbingan untuk kelayakan ujian (Status: Diterima)

  const getStudentAngkatan = (nim, titleObj) => {
    const cleanNim = String(nim || '').trim();
    const acc = (resolvedStudentAccounts || []).find(a => String(a.nim || '').trim() === cleanNim);
    const master = (masterStudents || []).find(m => String(m.nim || '').trim() === cleanNim);
    return (
      (titleObj?.mhs_kelas && titleObj.mhs_kelas !== '-' && titleObj.mhs_kelas !== 'MI 2024' ? titleObj.mhs_kelas : '') ||
      (acc?.kelas && acc.kelas !== '-' ? acc.kelas : '') ||
      (master?.angkatan ? String(master.angkatan) : '') ||
      titleObj?.mhs_kelas ||
      (cleanNim.length >= 9 && /^2[0-9]$/.test(cleanNim.substring(7, 9)) ? `20${cleanNim.substring(7, 9)}` : '-')
    );
  };

  // Filter students assigned to this dosen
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

  const rekapData = useMemo(() => {
    const refMs = Date.now();
    return assignedStudents
      .filter((student) => {
        const studentNim = String(student.student_nim || '').trim();
        const title = thesisTitles.find((t) => String(t.mhs_nim || '').trim() === studentNim);
        return !isStudentGraduated(student, title, defenseSchedules, resolvedStudentAccounts, resolvedStudentAccounts);
      })
      .map((student) => {
      const studentNim = String(student.student_nim || '').trim();
      const title = thesisTitles.find(t => String(t.mhs_nim || '').trim() === studentNim);
      const studentConsultations = consultations.filter(
        c => String(c.mhs_nim || c.nim || '').trim() === studentNim
      );
      const stats = calculateBimbinganEligibility(studentConsultations, studentNim, {
        minPerAdvisor: MIN_BIMBINGAN,
        minTotal: MIN_BIMBINGAN * 2,
        studentAdvisor: student,
        thesisTitle: title
      });
      const selfAdvisorRole = getDosenRoleForStudent(student, title, currentUser);
      const inactivity = getConsultationInactivity(studentConsultations, refMs);

      // Wajib memenuhi minimal target pada Pembimbing 1 DAN Pembimbing 2 DAN ACC 'Diterima' keduanya
      const isEligible = stats.isEligibleForDefense;
      const isUnder24 = !isEligible;
      const isOverdue30 = !isEligible && (inactivity.daysInactive === null || inactivity.daysInactive > 30);
      const isOverdue60 = !isEligible && (inactivity.daysInactive === null || inactivity.daysInactive > 60);
      const realTitle = title?.judul || (!isDummyTitle(student.judul_ta) ? student.judul_ta : '-');
      const angkatan = getStudentAngkatan(studentNim, title);

      return {
        ...student,
        angkatan,
        thesisTitle: realTitle,
        totalConsultations: stats.totalConsultations,
        approvedCount: stats.totalEvaluated,
        countPemb1: stats.countPemb1,
        countPemb2: stats.countPemb2,
        pendingPemb1: stats.pendingPemb1,
        pendingPemb2: stats.pendingPemb2,
        selfAdvisorRole,
        dospem1Nama: resolveAdvisorDisplayName({
          nip: student.dospem1_nip || title?.pembimbing_1_nip,
          directName: student.dospem1_nama,
          titleName: title?.pembimbing_1_nama,
          titleFallback: title?.pembimbing_1,
          studentConsultations,
          roleSlot: 1,
          advisorNameMap,
        }),
        dospem2Nama: resolveAdvisorDisplayName({
          nip: student.dospem2_nip || title?.pembimbing_2_nip,
          directName: student.dospem2_nama,
          titleName: title?.pembimbing_2_nama,
          titleFallback: title?.pembimbing_2,
          studentConsultations,
          roleSlot: 2,
          advisorNameMap,
        }),
        daysInactive: inactivity.daysInactive,
        lastDateFormatted: inactivity.lastDateFormatted,
        inactivityLabel: inactivity.label,
        progressPercent: stats.progressPercent,
        isUnder24,
        isOverdue30,
        isOverdue60,
        isEligible
      };
    });
  }, [assignedStudents, advisorNameMap, thesisTitles, consultations, resolvedStudentAccounts, masterStudents, currentUser, MIN_BIMBINGAN, defenseSchedules]);

  const availableAngkatan = useMemo(() => {
    const set = new Set(['2025', '2024', '2023', '2022']);
    rekapData.forEach(s => {
      if (s.angkatan && s.angkatan !== '-') {
        set.add(String(s.angkatan));
      }
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [rekapData]);

  const filteredRekap = useMemo(() => {
    return rekapData.filter(s => {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        s.student_nama.toLowerCase().includes(q) ||
        s.student_nim.toLowerCase().includes(q) ||
        String(s.angkatan || '').toLowerCase().includes(q) ||
        s.thesisTitle.toLowerCase().includes(q);

      const matchAngkatan =
        filterAngkatan === 'all' ||
        String(s.angkatan || '').includes(filterAngkatan);

      const matchStatus =
        filterStatus === 'all' ||
        (filterStatus === 'eligible' && s.isEligible) ||
        (filterStatus === 'ineligible' && !s.isEligible) ||
        (filterStatus === 'under_24' && s.isUnder24) ||
        (filterStatus === 'overdue_30' && s.isOverdue30) ||
        (filterStatus === 'overdue_60' && s.isOverdue60);

      return matchSearch && matchAngkatan && matchStatus;
    });
  }, [rekapData, searchQuery, filterAngkatan, filterStatus]);

  const formatStudentNameForPrint = (name) => {
    if (!name) return '-';
    const str = String(name).trim();
    if (str === str.toUpperCase()) {
      return str.replace(/\b\w+/g, (txt) => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
    }
    return str;
  };

  const formatJudulForPrint = (judul) => {
    if (!judul || judul === '-' || isDummyTitle(judul)) return '-';
    const str = String(judul).trim();
    if (str.length === 0) return '-';
    return str.charAt(0).toUpperCase() + str.slice(1);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 print:max-w-none print:w-full print:m-0 print:p-0 print:space-y-0">
      <Head title="Evaluasi Bimbingan Mahasiswa" />

      {/* Tampilan Layar Web (Disembunyikan saat mencetak dokumen) */}
      <div className="space-y-6 print:hidden">
        {/* Header Banner */}
        <DosenHeaderBanner
          title="Evaluasi Bimbingan Mahasiswa"
          subtitle="SISTEM MONITORING TUGAS AKHIR"
          rightContent={
            <button
              onClick={() => printDocumentWithTitle(printDocumentTitle, 'Daftar Mahasiswa Bimbingan')}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-all shadow-xs shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-700" />
              <span>Cetak Rekap Bimbingan</span>
            </button>
          }
        />

      {/* Search and Filters */}
      <div className="bg-white border border-slate-200/80 rounded-xl p-3 sm:p-3.5 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between print:hidden">
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-normal"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
          <select
            value={filterAngkatan}
            onChange={(e) => setFilterAngkatan(e.target.value)}
            className="flex-1 min-w-0 sm:flex-none sm:w-40 px-3 py-1.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors cursor-pointer"
          >
            <option value="all">Semua Angkatan</option>
            {availableAngkatan.map(ang => (
              <option key={ang} value={ang}>
                Angkatan {ang}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="flex-1 min-w-0 sm:flex-none sm:w-52 px-3 py-1.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors cursor-pointer"
          >
            <option value="all">Semua Status</option>
            <option value="eligible">Disetujui</option>
            <option value="ineligible">Belum Memenuhi</option>
            <option value="overdue_30">Belum Bimbingan 30 Hari</option>
            <option value="overdue_60">Belum Bimbingan 60 Hari</option>
          </select>
        </div>
      </div>

      {/* Table Rekapitulasi (Desktop) & Card List (Mobile) */}
      <div className="bg-white border border-slate-200/80 rounded-xl shadow-xs overflow-hidden">
        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredRekap.length === 0 ? (
            <div className="py-10 px-4 text-center text-slate-500 text-xs">
              Tidak ada data yang sesuai.
            </div>
          ) : (
            filteredRekap.map((item) => (
              <div key={item.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 text-xs leading-snug break-words">
                      <StudentWhatsAppLink
                        student={item}
                        nim={item.student_nim}
                        nama={item.student_nama}
                        className="text-slate-900 font-semibold hover:text-emerald-700 text-xs leading-snug"
                        showIcon={false}
                      >
                        {item.student_nama}
                      </StudentWhatsAppLink>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10.5px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200/70">
                        {item.student_nim}
                      </span>
                      <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px] border border-slate-200/80">
                        {item.angkatan}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {item.isEligible ? (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 whitespace-nowrap">
                        Disetujui
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 whitespace-nowrap">
                        Belum Memenuhi
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed break-words">
                  {item.thesisTitle}
                </p>

                <div className="text-[10.5px]">
                  {item.daysInactive === null ? (
                    <span className="text-rose-600 font-medium">
                      Belum pernah bimbingan
                    </span>
                  ) : (
                    <span className="text-slate-500 font-normal">
                      Terakhir: {item.lastDateFormatted} ({item.inactivityLabel})
                    </span>
                  )}
                </div>

                <div className="pt-1 flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0 flex items-center gap-2">
                    <div className="flex-1 max-w-[140px] h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          item.progressPercent >= 100 || item.isEligible
                            ? 'bg-emerald-500'
                            : item.progressPercent > 0
                              ? 'bg-indigo-600'
                              : 'bg-slate-200'
                        }`}
                        style={{ width: `${item.progressPercent > 0 ? Math.min(100, Math.max(4, item.progressPercent)) : 0}%` }}
                      />
                    </div>
                    <span className={`font-mono text-[10.5px] font-semibold shrink-0 ${
                      item.progressPercent >= 100 || item.isEligible
                        ? 'text-emerald-700'
                        : item.progressPercent > 0
                          ? 'text-indigo-700'
                          : 'text-slate-500'
                    }`}>
                      {item.progressPercent}%
                    </span>
                  </div>

                  <Link
                    href={`/dosen/validasi?nim=${item.student_nim}`}
                    className="inline-flex items-center justify-center text-blue-700 hover:text-blue-900 font-semibold bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition-colors text-[11px] whitespace-nowrap shadow-2xs shrink-0"
                  >
                    Catatan
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full min-w-[880px] table-fixed text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80 font-semibold text-slate-500 uppercase text-[10px] tracking-wider">
                <th className="py-3.5 pl-6 pr-3 w-[15%]">NIM</th>
                <th className="py-3.5 px-4 w-[22%]">Nama Mahasiswa</th>
                <th className="py-3.5 px-3 text-center w-[10%]">Angkatan</th>
                <th className="py-3.5 px-4 w-[21%]">Judul</th>
                <th className="py-3.5 px-3 w-[13%]">Kemajuan</th>
                <th className="py-3.5 px-3 text-center w-[11%]">Status</th>
                <th className="py-3.5 px-2 pr-6 text-center w-[8%]">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRekap.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 text-xs">
                    Tidak ada data yang sesuai.
                  </td>
                </tr>
              ) : (
                filteredRekap.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors align-middle">
                      {/* NIM */}
                      <td className="py-3.5 pl-6 pr-3 font-mono font-medium text-slate-700 text-[10.5px] whitespace-nowrap">
                        {item.student_nim}
                      </td>

                      {/* Nama Mahasiswa & Aktivitas Terakhir */}
                      <td className="py-3.5 px-4 break-words">
                        <div className="font-medium text-slate-800 text-[11px] leading-snug">
                          <StudentWhatsAppLink
                            student={item}
                            nim={item.student_nim}
                            nama={item.student_nama}
                            className="text-slate-800 font-medium hover:text-emerald-700 text-[11px] leading-snug"
                            showIcon={false}
                          >
                            {item.student_nama}
                          </StudentWhatsAppLink>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                          {item.daysInactive === null ? (
                            <span className="text-rose-600 font-medium">
                              Belum pernah bimbingan
                            </span>
                          ) : (
                            <span className="text-slate-500 font-normal">
                              {item.lastDateFormatted} ({item.inactivityLabel})
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Angkatan */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        <span className="inline-block px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px] border border-slate-200/80">
                          {item.angkatan}
                        </span>
                      </td>

                      {/* Judul */}
                      <td className="py-3.5 px-4 break-words">
                        <p className="text-slate-700 font-normal text-[11px] leading-snug">
                          {item.thesisTitle}
                        </p>
                      </td>

                      {/* Kemajuan */}
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden shrink-0">
                            <div
                              className={`h-full rounded-full transition-all ${
                                item.progressPercent >= 100 || item.isEligible
                                  ? 'bg-emerald-500'
                                  : item.progressPercent > 0
                                    ? 'bg-indigo-600'
                                    : 'bg-slate-200'
                              }`}
                              style={{ width: `${item.progressPercent > 0 ? Math.min(100, Math.max(4, item.progressPercent)) : 0}%` }}
                            />
                          </div>
                          <span className={`font-mono text-[10.5px] font-semibold ${
                            item.progressPercent >= 100 || item.isEligible
                              ? 'text-emerald-700'
                              : item.progressPercent > 0
                                ? 'text-indigo-700'
                                : 'text-slate-500'
                          }`}>
                            {item.progressPercent}%
                          </span>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center">
                          {item.isEligible ? (
                            <span className="inline-flex items-center px-3 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 shadow-2xs">
                              <span>Disetujui</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-3 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                              <span>Belum Memenuhi</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Aksi */}
                      <td className="py-3.5 px-2 pr-6 text-center whitespace-nowrap">
                        <Link
                          href={`/dosen/validasi?nim=${item.student_nim}`}
                          className="inline-flex items-center justify-center text-blue-700 hover:text-blue-900 font-semibold bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition-colors text-[10.5px] whitespace-nowrap shadow-2xs"
                        >
                          <span>Catatan</span>
                        </Link>
                      </td>
                    </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Total Mahasiswa di Bawah Kiri */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
          <p>Total Mahasiswa {filteredRekap.length}</p>
        </div>
      </div>
      </div>

      {/* ── PRINT-ONLY VIEW (SESUAI STANDAR RESMI PDF AKADEMIK) ── */}
      <div className="hidden print:block print-academic-doc w-full text-black">
        <div className="text-center mb-6 pt-2">
          <h1 className="font-bold text-sm sm:text-base uppercase tracking-wider text-black">
            DAFTAR MAHASISWA BIMBINGAN TUGAS AKHIR
          </h1>
        </div>

        <table className="w-full border-collapse border border-black text-xs text-black">
          <thead>
            <tr className="border border-black">
              <th className="border border-black py-2 px-2 text-center font-bold w-[6%] text-black">No.</th>
              <th className="border border-black py-2 px-3 text-center font-bold w-[18%] text-black">NIM</th>
              <th className="border border-black py-2 px-3 text-center font-bold w-[30%] text-black">Nama Mahasiswa</th>
              <th className="border border-black py-2 px-2 text-center font-bold w-[14%] text-black">Angkatan</th>
              <th className="border border-black py-2 px-3 text-center font-bold w-[32%] text-black">Judul</th>
            </tr>
          </thead>
          <tbody>
            {filteredRekap.length === 0 ? (
              <tr className="border border-black">
                <td colSpan={5} className="border border-black py-4 px-3 text-center text-black">
                  Tidak ada data bimbingan.
                </td>
              </tr>
            ) : (
              filteredRekap.map((item, idx) => (
                <tr key={item.id || item.student_nim || idx} className="border border-black">
                  <td className="border border-black py-1.5 px-2 text-center align-middle text-black">
                    {idx + 1}
                  </td>
                  <td className="border border-black py-1.5 px-3 text-center align-middle font-normal text-black">
                    {item.student_nim}
                  </td>
                  <td className="border border-black py-1.5 px-3 text-left align-middle text-black">
                    {formatStudentNameForPrint(item.student_nama)}
                  </td>
                  <td className="border border-black py-1.5 px-2 text-center align-middle text-black">
                    {item.angkatan || '-'}
                  </td>
                  <td className="border border-black py-1.5 px-3 text-left align-middle text-black">
                    {formatJudulForPrint(item.thesisTitle)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

    </div>
  );
}
