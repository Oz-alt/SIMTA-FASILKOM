import React, { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Link, usePage } from '@inertiajs/react';
import StudentWhatsAppLink from '../../Components/common/StudentWhatsAppLink.jsx';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
import {
  buildAdvisorNameMap,
  calculateBimbinganEligibility,
  filterStudentsAssignedToDosen,
  getAdvisorCountBadgeClass,
  getConsultationInactivity,
  getDosenRoleForStudent,
  getMinSessionsPerAdvisor,
  resolveAdvisorDisplayName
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
    minSessionsRequirement
  } = useAuth();

  const advisorNameMap = useMemo(
    () => buildAdvisorNameMap(advisors, currentUser),
    [advisors, currentUser]
  );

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
    const acc = (studentAccounts || []).find(a => String(a.nim || '').trim() === cleanNim);
    const master = (masterStudents || []).find(m => String(m.nim || '').trim() === cleanNim);
    return (
      (titleObj?.mhs_kelas && titleObj.mhs_kelas !== '-' && titleObj.mhs_kelas !== 'MI 2024' ? titleObj.mhs_kelas : '') ||
      (acc?.kelas && acc.kelas !== '-' ? acc.kelas : '') ||
      (master?.angkatan ? String(master.angkatan) : '') ||
      titleObj?.mhs_kelas ||
      (cleanNim.length >= 9 && /^2[0-9]$/.test(cleanNim.substring(7, 9)) ? `20${cleanNim.substring(7, 9)}` : '-')
    );
  };

  const getSimilarityColor = (score = 0) => {
    const num = Number(score) || 0;
    if (num <= 30) {
      return { textColor: 'text-emerald-700', barColor: 'bg-emerald-500', badgeBg: 'bg-emerald-50 border-emerald-200 text-emerald-700' };
    }
    if (num <= 50) {
      return { textColor: 'text-amber-700', barColor: 'bg-amber-500', badgeBg: 'bg-amber-50 border-amber-200 text-amber-700' };
    }
    return { textColor: 'text-rose-700', barColor: 'bg-rose-500', badgeBg: 'bg-rose-50 border-rose-200 text-rose-700' };
  };

  // Filter students assigned to this dosen
  const assignedStudents = useMemo(
    () => filterStudentsAssignedToDosen(studentAdvisors, currentUser),
    [studentAdvisors, currentUser]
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
    return assignedStudents.map(student => {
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

      // Wajib memenuhi minimal target pada Pembimbing 1 DAN Pembimbing 2 secara terpisah
      const isEligible = stats.countPemb1 >= MIN_BIMBINGAN && stats.countPemb2 >= MIN_BIMBINGAN;
      const isUnder24 = !isEligible;
      const isOverdue30 = !isEligible && (inactivity.daysInactive === null || inactivity.daysInactive > 30);
      const isOverdue60 = !isEligible && (inactivity.daysInactive === null || inactivity.daysInactive > 60);
      const realTitle = title?.judul || (!isDummyTitle(student.judul_ta) ? student.judul_ta : '-');
      const angkatan = getStudentAngkatan(studentNim, title);
      const similarityScore = Number(title?.skor_kemiripan_terakhir) || 0;

      return {
        ...student,
        angkatan,
        similarityScore,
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
        isUnder24,
        isOverdue30,
        isOverdue60,
        isEligible
      };
    });
  }, [assignedStudents, advisorNameMap, thesisTitles, consultations, studentAccounts, masterStudents, currentUser, MIN_BIMBINGAN]);

  const monitoringSummary = useMemo(() => ({
    all: rekapData.length,
    under24: rekapData.filter(s => s.isUnder24).length,
    overdue30: rekapData.filter(s => s.isOverdue30).length,
    overdue60: rekapData.filter(s => s.isOverdue60).length,
    eligible: rekapData.filter(s => s.isEligible).length
  }), [rekapData]);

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

  return (
    <div className="max-w-7xl mx-auto space-y-6">

      {/* Header Banner */}
      <DosenHeaderBanner
        title="Evaluasi Bimbingan Mahasiswa"
        subtitle="SISTEM MONITORING TUGAS AKHIR"
        rightContent={
          <button
            onClick={() => window.print()}
            className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-all shadow-xs shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-700" />
            <span>Cetak Rekap Bimbingan</span>
          </button>
        }
      />

      {/* Quick Monitoring Tabs / Summary Cards (dipindah dari Dashboard agar daftar detail terbaca utuh) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 print:hidden">
        {[
          { key: 'all', label: 'Semua Mahasiswa', count: monitoringSummary.all, activeCls: 'border-slate-900 bg-slate-900 text-white', badgeCls: 'bg-slate-100 text-slate-700' },
          { key: 'under_24', label: `Belum ${MIN_BIMBINGAN * 2}x`, count: monitoringSummary.under24, activeCls: 'border-amber-600 bg-amber-600 text-white', badgeCls: 'bg-amber-50 text-amber-700' },
          { key: 'overdue_30', label: 'Inaktif > 30 Hari', count: monitoringSummary.overdue30, activeCls: 'border-orange-600 bg-orange-600 text-white', badgeCls: 'bg-orange-50 text-orange-700' },
          { key: 'overdue_60', label: 'Kritis > 60 Hari', count: monitoringSummary.overdue60, activeCls: 'border-rose-600 bg-rose-600 text-white', badgeCls: 'bg-rose-50 text-rose-700' },
          { key: 'eligible', label: 'Diterima (Siap)', count: monitoringSummary.eligible, activeCls: 'border-emerald-600 bg-emerald-600 text-white', badgeCls: 'bg-emerald-50 text-emerald-700' }
        ].map(tab => {
          const isActive = filterStatus === tab.key || (tab.key === 'under_24' && filterStatus === 'ineligible');
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterStatus(tab.key)}
              className={`text-left rounded-xl p-3 border transition-all cursor-pointer shadow-2xs ${
                isActive
                  ? tab.activeCls
                  : 'bg-white border-slate-200/90 hover:border-slate-300 text-slate-800'
              }`}
            >
              <div className={`text-[11px] font-semibold ${isActive ? 'text-white/85' : 'text-slate-500'}`}>
                {tab.label}
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-lg font-bold tracking-tight">{tab.count}</span>
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${isActive ? 'bg-white/20 text-white' : tab.badgeCls}`}>
                  Mhs
                </span>
              </div>
            </button>
          );
        })}
      </div>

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
            className="flex-1 sm:flex-none sm:w-40 px-3 py-1.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors cursor-pointer"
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
            className="flex-1 sm:flex-none sm:w-52 px-3 py-1.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors cursor-pointer"
          >
            <option value="all">Semua Status</option>
            <option value="under_24">Belum {MIN_BIMBINGAN * 2}x Bimbingan</option>
            <option value="overdue_30">Tanpa Bimbingan &gt; 30 Hari</option>
            <option value="overdue_60">Inaktif Kritis &gt; 60 Hari</option>
            <option value="eligible">Diterima (Siap Sidang)</option>
            <option value="ineligible">Tidak Diterima</option>
          </select>
        </div>
      </div>

      {/* Table Rekapitulasi */}
      <div className="bg-white border border-slate-200/80 rounded-xl shadow-xs overflow-hidden">
        <div className="w-full">
          <table className="w-full table-fixed text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80 font-semibold text-slate-500 uppercase text-[10px] tracking-wider">
                <th className="py-3 pl-5 pr-4 w-[19%]">Nama Mahasiswa</th>
                <th className="py-3 px-3 w-[12%]">NIM</th>
                <th className="py-3 px-2 text-center w-[8%]">Angkatan</th>
                <th className="py-3 px-3.5 w-[26%]">Judul</th>
                <th className="py-3 px-2 text-center w-[18%]">Jumlah Bimbingan</th>
                <th className="py-3 px-2 text-center w-[10%]">Status</th>
                <th className="py-3 pl-2 pr-5 text-center w-[7%]">Aksi</th>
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
                filteredRekap.map((item) => {
                  const scoreNum = Number(item.similarityScore) || 0;
                  const similarity = getSimilarityColor(scoreNum);

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors align-middle">
                      {/* Nama Mahasiswa & Status Aktivitas Terakhir */}
                      <td className="py-3 pl-5 pr-4 break-words">
                        <div className="font-medium text-slate-800 text-[10.5px] leading-snug">
                          <StudentWhatsAppLink
                            student={item}
                            nim={item.student_nim}
                            nama={item.student_nama}
                            className="text-slate-800 font-medium hover:text-emerald-700 text-[10.5px] leading-snug"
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
                              Terakhir: {item.lastDateFormatted} ({item.inactivityLabel})
                            </span>
                          )}
                        </div>
                      </td>

                      {/* NIM */}
                      <td className="py-3 px-3 font-mono font-medium text-slate-600 text-[10.5px] whitespace-nowrap">
                        {item.student_nim}
                      </td>

                      {/* Angkatan */}
                      <td className="py-3 px-2 text-center whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px] border border-slate-200/80">
                          {item.angkatan}
                        </span>
                      </td>

                      {/* Judul & Similarity */}
                      <td className="py-3 px-3.5 break-words">
                        <div className="space-y-1">
                          <p className="text-slate-700 font-normal text-[11px] leading-snug">
                            {item.thesisTitle}
                          </p>
                          {item.thesisTitle && item.thesisTitle !== '-' && (
                            <div className="flex items-center space-x-2">
                              <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${similarity.barColor}`}
                                  style={{ width: `${Math.min(100, Math.max(6, scoreNum))}%` }}
                                />
                              </div>
                              <span className={`font-mono text-[10px] font-semibold ${similarity.textColor}`}>
                                {scoreNum}%
                              </span>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-2 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col gap-1 items-stretch min-w-[126px]">
                          <span
                            title={item.dospem1Nama ? `Pembimbing 1: ${item.dospem1Nama}` : 'Pembimbing 1'}
                            className={`inline-flex items-center justify-between gap-2 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${getAdvisorCountBadgeClass(item.countPemb1, MIN_BIMBINGAN)} ${item.selfAdvisorRole === 1 ? 'ring-1 ring-blue-300' : ''}`}
                          >
                            <span>{item.selfAdvisorRole === 1 ? 'Dosen 1 (Anda)' : 'Dosen 1'}</span>
                            <span className="font-mono">
                              {item.countPemb1}/{MIN_BIMBINGAN}
                            </span>
                          </span>
                          <span
                            title={item.dospem2Nama ? `Pembimbing 2: ${item.dospem2Nama}` : 'Pembimbing 2'}
                            className={`inline-flex items-center justify-between gap-2 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${getAdvisorCountBadgeClass(item.countPemb2, MIN_BIMBINGAN)} ${item.selfAdvisorRole === 2 ? 'ring-1 ring-blue-300' : ''}`}
                          >
                            <span>{item.selfAdvisorRole === 2 ? 'Dosen 2 (Anda)' : 'Dosen 2'}</span>
                            <span className="font-mono">
                              {item.countPemb2}/{MIN_BIMBINGAN}
                            </span>
                          </span>
                        </div>
                      </td>
                      <td
                        className="py-3 px-2 text-center whitespace-nowrap"
                        title={`Pembimbing 1: ${item.countPemb1}/${MIN_BIMBINGAN} • Pembimbing 2: ${item.countPemb2}/${MIN_BIMBINGAN}`}
                      >
                        <div className="inline-flex flex-col items-center gap-1">
                          {item.isEligible ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 shadow-2xs">
                              <span>Diterima</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                              <span>Belum Diterima</span>
                            </span>
                          )}
                          {!item.isEligible && item.isOverdue60 ? (
                            <span className="text-[9.5px] font-semibold text-rose-600">
                              {item.daysInactive === null ? '> 60 hari' : `${item.daysInactive} hari (>60h)`}
                            </span>
                          ) : !item.isEligible && item.isOverdue30 ? (
                            <span className="text-[9.5px] font-semibold text-orange-600">
                              {item.daysInactive} hari (&gt;30h)
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3 pl-2 pr-5 text-center whitespace-nowrap">
                        <Link
                          href={`/dosen/validasi?nim=${item.student_nim}`}
                          className="inline-flex items-center justify-center text-blue-700 hover:text-blue-900 font-semibold bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition-colors text-[10.5px] whitespace-nowrap"
                        >
                          <span>Log</span>
                        </Link>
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
  );
}
