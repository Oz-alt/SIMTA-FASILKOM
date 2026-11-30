import React, { useState, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Link } from '@inertiajs/react';
import StudentWhatsAppLink from '../../Components/common/StudentWhatsAppLink.jsx';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
import {
  filterStudentsAssignedToDosen,
  isStudentGraduated,
  getStudentAngkatan
} from '../../lib/consultationUtils.js';
import {
  GraduationCap,
  Search,
  Printer,
  CheckCircle2,
  FileText
} from 'lucide-react';

export default function DataLulusanPage() {
  const {
    currentUser,
    studentAdvisors,
    thesisTitles,
    consultations,
    studentAccounts = [],
    masterStudents = [],
    defenseSchedules = []
  } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterAngkatan, setFilterAngkatan] = useState('all');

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
        return isStudentGraduated(student, title, defenseSchedules, masterStudents, studentAccounts);
      })
      .map((student) => {
        const studentNim = String(student.student_nim || '').trim();
        const title = thesisTitles.find((t) => String(t.mhs_nim || '').trim() === studentNim);
        const angkatan = getStudentAngkatan(studentNim, title, masterStudents, studentAccounts);
        const realTitle = title?.judul || (!isDummyTitle(student.judul_ta) ? student.judul_ta : '-');
        const studentConsultations = consultations.filter(
          (c) => String(c.mhs_nim || c.nim || '').trim() === studentNim
        );

        return {
          ...student,
          studentNim,
          studentNama: student.student_nama || title?.mhs_nama || '-',
          angkatan,
          thesisTitle: realTitle,
          tanggalLulus: title?.tanggal_lulus || null,
          nilaiSidang: title?.nilai_sidang || null,
          totalConsultations: studentConsultations.length
        };
      });
  }, [assignedStudents, thesisTitles, defenseSchedules, masterStudents, studentAccounts, consultations]);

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

  return (
    <div className="max-w-7xl mx-auto space-y-6">

      {/* Header Banner */}
      <DosenHeaderBanner
        title="Data Lulusan"
        subtitle="SISTEM MONITORING TUGAS AKHIR"
        rightContent={
          <button
            onClick={() => window.print()}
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

      {/* Tabel Data Mahasiswa Lulus */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-3 text-center w-12">No</th>
                <th className="py-3 px-3 text-center w-36">NIM</th>
                <th className="py-3 px-4">Nama</th>
                <th className="py-3 px-3 text-center w-28">Angkatan</th>
                <th className="py-3 px-4">Judul Tugas Akhir</th>
                <th className="py-3 px-3 text-center w-28">Status</th>
                <th className="py-3 px-2 pr-6 text-center w-24">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <GraduationCap className="w-9 h-9 text-slate-300 stroke-[1.5]" />
                      <p className="text-xs font-medium text-slate-600">
                        Belum ada data mahasiswa bimbingan yang dinyatakan lulus.
                      </p>
                      <p className="text-[11px] text-slate-400 max-w-sm">
                        Mahasiswa yang telah lulus ujian sidang akhir akan otomatis dipindahkan dan ditampilkan di halaman ini.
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

                    {/* Status */}
                    <td className="py-3.5 px-3 text-center whitespace-nowrap">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80 shadow-2xs">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600 mr-1" />
                        <span>Lulus</span>
                      </span>
                    </td>

                    {/* Aksi */}
                    <td className="py-3.5 px-2 pr-6 text-center whitespace-nowrap">
                      <Link
                        href={`/dosen/validasi?nim=${item.studentNim}`}
                        className="inline-flex items-center justify-center text-blue-700 hover:text-blue-900 font-semibold bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition-colors text-[10.5px] whitespace-nowrap shadow-2xs gap-1"
                        title="Lihat riwayat catatan bimbingan"
                      >
                        <FileText className="w-3 h-3 text-blue-600" />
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
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
          <p>Total Mahasiswa {filteredList.length}</p>
        </div>
      </div>

    </div>
  );
}
