import React, { useState, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Head, Link } from '@inertiajs/react';
import StudentWhatsAppLink from '../../Components/common/StudentWhatsAppLink.jsx';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
import { printDocumentWithTitle, usePrintDocumentTitle } from '../../lib/printUtils.js';
import {
  filterStudentsAssignedToDosen,
  isStudentGraduated,
  getStudentAngkatan,
  getStudentReportUrl
} from '../../lib/consultationUtils.js';
import {
  GraduationCap,
  Search,
  Printer,
  Eye
} from 'lucide-react';

export default function DataLulusanPage() {
  const {
    currentUser,
    studentAdvisors,
    thesisTitles,
    consultations,
    studentAccounts = [],
    masterStudents = [],
    getAllMahasiswaAccounts,
    accountsVersion,
    defenseSchedules = [],
    thesisRepositories = [],
    thesisArchives = []
  } = useAuth();

  const resolvedStudentAccounts = useMemo(() => {
    if (typeof getAllMahasiswaAccounts === 'function') {
      return getAllMahasiswaAccounts();
    }
    return studentAccounts;
  }, [getAllMahasiswaAccounts, studentAccounts, accountsVersion]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterAngkatan, setFilterAngkatan] = useState('all');

  const dosenPrintName = currentUser?.nama || currentUser?.name || '';
  const printDocumentTitle = useMemo(
    () => (dosenPrintName ? `Daftar Mahasiswa Lulus - ${dosenPrintName}` : 'Daftar Mahasiswa Lulus'),
    [dosenPrintName]
  );
  usePrintDocumentTitle(printDocumentTitle, 'Daftar Mahasiswa Lulus');

  // Ambil data mahasiswa yang dibimbing oleh dosen ini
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

  // Filter hanya mahasiswa yang telah dinyatakan LULUS
  const graduatedStudents = useMemo(() => {
    return assignedStudents
      .filter((student) => {
        const studentNim = String(student.student_nim || '').trim();
        const title = thesisTitles.find((t) => String(t.mhs_nim || '').trim() === studentNim);
        return isStudentGraduated(student, title, defenseSchedules, resolvedStudentAccounts, resolvedStudentAccounts);
      })
      .map((student) => {
        const studentNim = String(student.student_nim || '').trim();
        const title = thesisTitles.find((t) => String(t.mhs_nim || '').trim() === studentNim);
        const angkatan = getStudentAngkatan(studentNim, title, resolvedStudentAccounts, resolvedStudentAccounts);
        const realTitle = title?.judul || (!isDummyTitle(student.judul_ta) ? student.judul_ta : '-');
        const studentNama = student.student_nama || title?.mhs_nama || '-';
        const studentConsultations = consultations.filter(
          (c) => String(c.mhs_nim || c.nim || '').trim() === studentNim
        );
        const reportUrl = getStudentReportUrl(
          studentNim,
          studentNama,
          title,
          thesisRepositories,
          thesisArchives
        );

        return {
          ...student,
          studentNim,
          studentNama,
          angkatan,
          thesisTitle: realTitle,
          tanggalLulus: title?.tanggal_lulus || null,
          nilaiSidang: title?.nilai_sidang || null,
          totalConsultations: studentConsultations.length,
          reportUrl
        };
      });
  }, [assignedStudents, thesisTitles, defenseSchedules, resolvedStudentAccounts, consultations, thesisRepositories, thesisArchives]);

  // Daftar angkatan unik untuk dropdown filter
  const availableAngkatan = useMemo(() => {
    const set = new Set();
    graduatedStudents.forEach((s) => {
      if (s.angkatan && s.angkatan !== '-') {
        set.add(String(s.angkatan));
      }
    });
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [graduatedStudents]);

  // Filter berdasarkan search query dan angkatan
  const filteredList = useMemo(() => {
    return graduatedStudents.filter((s) => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        s.studentNim.toLowerCase().includes(q) ||
        s.studentNama.toLowerCase().includes(q) ||
        s.thesisTitle.toLowerCase().includes(q);

      const matchAngkatan = filterAngkatan === 'all' || String(s.angkatan) === String(filterAngkatan);

      return matchSearch && matchAngkatan;
    });
  }, [graduatedStudents, searchQuery, filterAngkatan]);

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
      <Head title="Data Lulusan" />

      {/* Tampilan Layar Web (Disembunyikan saat mencetak dokumen) */}
      <div className="space-y-6 print:hidden">
        {/* Header Banner */}
        <DosenHeaderBanner
          title="Data Lulusan"
          subtitle="SISTEM MONITORING TUGAS AKHIR"
          rightContent={
            <button
              onClick={() => printDocumentWithTitle(printDocumentTitle, 'Daftar Mahasiswa Lulus')}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-all shadow-xs shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-700" />
              <span>Cetak Data Lulusan</span>
            </button>
          }
        />

      {/* Search and Filters */}
      <div className="bg-white border border-slate-200/80 rounded-xl p-3 sm:p-3.5 shadow-xs flex flex-col sm:flex-row gap-3 items-center justify-between print:hidden">
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari NIM, Nama, atau Judul..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-normal"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={filterAngkatan}
            onChange={(e) => setFilterAngkatan(e.target.value)}
            className="flex-1 sm:flex-none sm:w-44 px-3 py-1.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors cursor-pointer"
          >
            <option value="all">Semua Angkatan</option>
            {availableAngkatan.map((ang) => (
              <option key={ang} value={ang}>
                Angkatan {ang}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tabel Data Mahasiswa Lulus (Desktop) & Card List (Mobile) */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredList.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-400">
              <div className="flex flex-col items-center justify-center space-y-2">
                <GraduationCap className="w-9 h-9 text-slate-300 stroke-[1.5]" />
                <p className="text-xs font-medium text-slate-600">
                  Belum ada data mahasiswa bimbingan yang dinyatakan lulus.
                </p>
              </div>
            </div>
          ) : (
            filteredList.map((item) => (
              <div key={item.studentNim} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 text-xs leading-snug break-words">
                      <StudentWhatsAppLink
                        nim={item.studentNim}
                        nama={item.studentNama}
                        className="hover:text-blue-600 transition-colors font-semibold text-xs text-slate-900"
                      >
                        {item.studentNama}
                      </StudentWhatsAppLink>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10.5px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200/70">
                        {item.studentNim}
                      </span>
                      <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px] border border-slate-200/80">
                        {item.angkatan}
                      </span>
                    </div>
                  </div>

                  <a
                    href={item.reportUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white transition-all shadow-2xs border border-blue-200/70 shrink-0 cursor-pointer"
                    title={`Buka Tautan Laporan (${item.studentNama})`}
                  >
                    <Eye className="w-4 h-4" />
                  </a>
                </div>

                <p className="text-[11px] text-slate-700 font-normal leading-relaxed break-words">
                  {item.thesisTitle}
                </p>
                {item.nilaiSidang && (
                  <p className="text-[10.5px] text-slate-500 font-mono">
                    Nilai Sidang: <span className="font-semibold text-slate-700">{item.nilaiSidang}</span>
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[760px] text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-3 text-center w-12">No</th>
                <th className="py-3 px-3 text-center w-36">NIM</th>
                <th className="py-3 px-4">Nama</th>
                <th className="py-3 px-3 text-center w-28">Angkatan</th>
                <th className="py-3 px-4">Judul Tugas Akhir</th>
                <th className="py-3 px-3 text-center w-20">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <GraduationCap className="w-9 h-9 text-slate-300 stroke-[1.5]" />
                      <p className="text-xs font-medium text-slate-600">
                        Belum ada data mahasiswa bimbingan yang dinyatakan lulus.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredList.map((item, idx) => (
                  <tr
                    key={item.studentNim}
                    className="hover:bg-slate-50/70 transition-colors group"
                  >
                    {/* No */}
                    <td className="py-3.5 px-3 text-center text-slate-400 font-mono text-[11px]">
                      {idx + 1}
                    </td>

                    {/* NIM */}
                    <td className="py-3.5 px-3 text-center font-mono text-slate-600 font-medium whitespace-nowrap text-[11px]">
                      {item.studentNim}
                    </td>

                    {/* Nama Mahasiswa */}
                    <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      <StudentWhatsAppLink
                        nim={item.studentNim}
                        nama={item.studentNama}
                        className="hover:text-blue-600 transition-colors font-medium text-xs text-slate-900"
                      >
                        {item.studentNama}
                      </StudentWhatsAppLink>
                    </td>

                    {/* Angkatan */}
                    <td className="py-3.5 px-3 text-center whitespace-nowrap">
                      <span className="inline-block px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px] border border-slate-200/80">
                        {item.angkatan}
                      </span>
                    </td>

                    {/* Judul Tugas Akhir */}
                    <td className="py-3.5 px-4 break-words max-w-md">
                      <p className="text-slate-700 font-normal text-[11px] leading-snug">
                        {item.thesisTitle}
                      </p>
                      {item.nilaiSidang && (
                        <p className="text-[10px] text-slate-400 mt-1 font-mono">
                          Nilai Sidang: <span className="font-semibold text-slate-600">{item.nilaiSidang}</span>
                        </p>
                      )}
                    </td>

                    {/* Aksi: Tautan Laporan */}
                    <td className="py-3.5 px-3 text-center whitespace-nowrap">
                      <a
                        href={item.reportUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white transition-all shadow-2xs border border-blue-200/70 hover:shadow-xs cursor-pointer"
                        title={`Buka Tautan Laporan (${item.studentNama})`}
                      >
                        <Eye className="w-4 h-4" />
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Total Mahasiswa di Bawah Kiri */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
          <p>Total Mahasiswa {filteredList.length}</p>
        </div>
      </div>
      </div>

      {/* ── PRINT-ONLY VIEW (SESUAI STANDAR RESMI PDF AKADEMIK) ── */}
      <div className="hidden print:block print-academic-doc w-full text-black">
        <div className="text-center mb-6 pt-2">
          <h1 className="font-bold text-sm sm:text-base uppercase tracking-wider text-black">
            DAFTAR MAHASISWA LULUS TUGAS AKHIR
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
            {filteredList.length === 0 ? (
              <tr className="border border-black">
                <td colSpan={5} className="border border-black py-4 px-3 text-center text-black">
                  Tidak ada data lulusan.
                </td>
              </tr>
            ) : (
              filteredList.map((item, idx) => (
                <tr key={item.studentNim || idx} className="border border-black">
                  <td className="border border-black py-1.5 px-2 text-center align-middle text-black">
                    {idx + 1}
                  </td>
                  <td className="border border-black py-1.5 px-3 text-center align-middle font-normal text-black">
                    {item.studentNim}
                  </td>
                  <td className="border border-black py-1.5 px-3 text-left align-middle text-black">
                    {formatStudentNameForPrint(item.studentNama)}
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
