import React, { useMemo, useState } from 'react';
import { CalendarDays, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import StudentWhatsAppLink from '../../Components/common/StudentWhatsAppLink.jsx';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
import { getCurrentAcademicSemester } from '../../lib/academicUtils.js';
import { resolveDefenseCommittee } from '../../lib/defenseScheduleUtils.js';

export default function JadwalSidangDosenPage() {
  const { defenseSchedules } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const currentSemesterLabel = useMemo(() => getCurrentAcademicSemester(), []);

  const formatTanggalIndo = (dateStr) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  };

  const jadwalSidang = useMemo(() => {
    if (!defenseSchedules || defenseSchedules.length === 0) return [];
    return [...defenseSchedules]
      .sort((a, b) => {
        const keyA = `${String(a?.tanggal || '9999-99-99')}T${String(a?.waktu_mulai || '99:99')}`;
        const keyB = `${String(b?.tanggal || '9999-99-99')}T${String(b?.waktu_mulai || '99:99')}`;
        return keyA.localeCompare(keyB);
      })
      .map((sch) => {
        const mulai = (sch.waktu_mulai || '08:00').replace(':', '.');
        const selesai = (sch.waktu_selesai || '10:00').replace(':', '.');

        const committee = resolveDefenseCommittee(sch);
        const examinerNames = committee.examiners.map((ex) => ex.nama).filter(Boolean);

        const penguji1 =
          examinerNames[0] ||
          committee.ketua.nama ||
          committee.pembimbing1.nama ||
          'Dr. A. Budi Santoso, S.Kom., M.T.';

        const penguji2 =
          examinerNames.length > 1
            ? examinerNames.slice(1).join(', ')
            : (examinerNames[0] && committee.ketua.nama ? committee.ketua.nama : '') ||
              committee.pembimbing2.nama ||
              'Siti Nurhaliza, S.Kom., M.Cs.';

        return {
          id: sch.id,
          mhs_nama: sch.mhs_nama || '-',
          mhs_nim: sch.mhs_nim || '-',
          tanggal: formatTanggalIndo(sch.tanggal),
          waktu: `${mulai} – ${selesai} WIB`,
          ruangan: sch.ruangan || 'Ruang Sidang A',
          penguji1,
          penguji2
        };
      });
  }, [defenseSchedules]);

  const filteredJadwal = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return jadwalSidang;
    return jadwalSidang.filter((item) =>
      [item.mhs_nama, item.mhs_nim, item.tanggal, item.ruangan, item.penguji1, item.penguji2]
        .some((field) => String(field || '').toLowerCase().includes(q))
    );
  }, [jadwalSidang, searchQuery]);

  return (
    <div className="max-w-7xl mx-auto space-y-6">

      {/* Header Banner */}
      <DosenHeaderBanner
        title="Jadwal Sidang Tugas Akhir"
        subtitle="SISTEM MONITORING TUGAS AKHIR"
      />

      {/* Tabel Jadwal Sidang (Desktop) & Card List (Mobile) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 flex-wrap gap-y-2">
            <CalendarDays className="w-5 h-5 text-indigo-600 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Jadwal Terdekat
            </h2>
            <span className="px-3 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700">
              {currentSemesterLabel}
            </span>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cari NIM, Nama, Tempat, atau Penguji..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-normal"
            />
          </div>
        </div>

        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredJadwal.length === 0 ? (
            <div className="py-10 px-4 text-center text-slate-500 text-xs font-normal">
              {jadwalSidang.length === 0
                ? 'Tidak ada jadwal sidang terdekat.'
                : 'Tidak ada jadwal sidang yang sesuai dengan pencarian.'}
            </div>
          ) : (
            filteredJadwal.map((jadwal, idx) => (
              <div key={jadwal.id || `${jadwal.mhs_nim}-${idx}`} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 text-xs uppercase leading-snug break-words">
                      <StudentWhatsAppLink
                        nim={jadwal.mhs_nim}
                        nama={jadwal.mhs_nama}
                        className="font-semibold text-slate-900 text-xs uppercase hover:text-emerald-700"
                        showIcon={false}
                      >
                        {jadwal.mhs_nama}
                      </StudentWhatsAppLink>
                    </div>
                    <p className="text-[10.5px] font-mono text-slate-500 mt-0.5">
                      {jadwal.mhs_nim}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-mono text-[10px] font-semibold shrink-0">
                    #{idx + 1}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50/80 border border-slate-200/70 rounded-xl p-2.5">
                  <div>
                    <span className="block text-[9.5px] uppercase tracking-wider font-semibold text-slate-400">Tanggal</span>
                    <span className="font-medium text-slate-800">{jadwal.tanggal}</span>
                  </div>
                  <div>
                    <span className="block text-[9.5px] uppercase tracking-wider font-semibold text-slate-400">Jam</span>
                    <span className="font-mono text-[10.5px] font-medium text-slate-700">{jadwal.waktu}</span>
                  </div>
                  <div className="col-span-2 pt-1 border-t border-slate-200/60">
                    <span className="block text-[9.5px] uppercase tracking-wider font-semibold text-slate-400">Tempat / Ruangan</span>
                    <span className="font-medium text-slate-800">{jadwal.ruangan}</span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-700 space-y-1 pt-0.5">
                  <div>
                    <span className="text-slate-400 font-medium">Penguji 1: </span>
                    <span className="font-medium text-slate-800">{jadwal.penguji1}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">Penguji 2: </span>
                    <span className="font-medium text-slate-800">{jadwal.penguji2}</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full min-w-[820px] text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200/80 font-semibold text-slate-500 uppercase text-[10px] tracking-wider">
                <th className="py-3.5 pl-6 pr-2 text-center w-12">No</th>
                <th className="py-3.5 px-4">Mahasiswa</th>
                <th className="py-3.5 px-3 whitespace-nowrap">Tanggal</th>
                <th className="py-3.5 px-3 whitespace-nowrap">Jam</th>
                <th className="py-3.5 px-3">Tempat</th>
                <th className="py-3.5 px-4">Penguji 1</th>
                <th className="py-3.5 px-4 pr-6">Penguji 2</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredJadwal.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 text-xs sm:text-sm font-normal">
                    {jadwalSidang.length === 0
                      ? 'Tidak ada jadwal sidang terdekat.'
                      : 'Tidak ada jadwal sidang yang sesuai dengan pencarian.'}
                  </td>
                </tr>
              ) : (
                filteredJadwal.map((jadwal, idx) => (
                  <tr key={jadwal.id || `${jadwal.mhs_nim}-${idx}`} className="hover:bg-slate-50/70 transition-colors align-middle">
                    <td className="py-3.5 pl-6 pr-2 text-center font-mono text-[11px] text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900 text-xs uppercase leading-snug">
                        <StudentWhatsAppLink
                          nim={jadwal.mhs_nim}
                          nama={jadwal.mhs_nama}
                          className="font-semibold text-slate-900 text-xs uppercase hover:text-emerald-700"
                          showIcon={false}
                        >
                          {jadwal.mhs_nama}
                        </StudentWhatsAppLink>
                      </div>
                      <p className="text-[10.5px] font-mono text-slate-500 mt-0.5">
                        {jadwal.mhs_nim}
                      </p>
                    </td>
                    <td className="py-3.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                      {jadwal.tanggal}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {jadwal.waktu}
                    </td>
                    <td className="py-3.5 px-3 font-medium text-slate-800">
                      {jadwal.ruangan}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      {jadwal.penguji1}
                    </td>
                    <td className="py-3.5 px-4 pr-6 text-slate-700">
                      {jadwal.penguji2}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 sm:px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
          <p>Total Jadwal {filteredJadwal.length}</p>
        </div>
      </div>

    </div>
  );
}
