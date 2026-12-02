import React, { useState, useMemo } from 'react';
import { Head, Link } from '@inertiajs/react';
import { useAuth } from '../../context/AuthContext.jsx';
import { getStudentSemester, AVAILABLE_SEMESTERS } from '../../lib/academicUtils.js';
import { checkClientMultiFieldSimilarity } from '../../lib/similarityEngine.js';
import { getCachedStudentCredential, normalizeStudentAngkatan } from '../../services/studentCredentials.js';
import {
  CheckCircle2,
  Eye,
  FileText,
  Search,
  GraduationCap,
  BookOpen,
  Users
} from 'lucide-react';

export default function TinjauJudulPage() {
  const {
    thesisTitles,
    historicalTitles = [],
    thesisArchives = [],
    getStudentAdvisors,
    getAllMahasiswaAccounts,
    accountsVersion
  } = useAuth();

  // Hitung skor similarity secara sinkron dengan engine halaman Mahasiswa (Judul 50% + Abstrak 50%)
  const liveScoreById = useMemo(() => {
    const map = new Map();
    const combinedTitles = [...(thesisTitles || []), ...(historicalTitles || [])];
    const archivesList = Array.isArray(thesisArchives) ? thesisArchives : [];
    for (const t of thesisTitles || []) {
      const initJudul = String(t?.judul || '').trim();
      const initAbstrak = String(t?.deskripsi || t?.abstrak || '').trim();
      if (initJudul.length < 5) {
        map.set(t.id, Number(t?.skor_kemiripan_terakhir) || 0);
        continue;
      }
      const targetNim = String(t.mhs_nim || '').trim();
      const otherTitles = combinedTitles.filter(
        (o) => String(o.id) !== String(t.id) && (!targetNim || String(o.mhs_nim || '').trim() !== targetNim)
      );
      const otherArchives = archivesList.filter(
        (arc) => !targetNim || String(arc.penulis_nim || '').trim() !== targetNim
      );
      const res = checkClientMultiFieldSimilarity(initJudul, initAbstrak, otherTitles, otherArchives, { limit: 6 });
      map.set(t.id, res.highestScore);
    }
    return map;
  }, [thesisTitles, historicalTitles, thesisArchives]);

  const resolveAngkatanForTitle = (t) => {
    if (!t) return '';
    const nim = String(t.mhs_nim || '').trim();
    const cred = nim ? getCachedStudentCredential(nim) : null;
    if (cred?.kelas) {
      const fromCred = normalizeStudentAngkatan(cred.kelas);
      if (fromCred) return fromCred;
    }
    if (nim && typeof getAllMahasiswaAccounts === 'function') {
      const allMhs = getAllMahasiswaAccounts() || [];
      const matched = allMhs.find(m => String(m.nim || '').trim() === nim);
      if (matched?.kelas) {
        const fromAcc = normalizeStudentAngkatan(matched.kelas);
        if (fromAcc) return fromAcc;
      }
    }
    return normalizeStudentAngkatan(t.angkatan || t.mhs_kelas || '');
  };

  const resolveAdvisorsForTitle = (t) => {
    const assigned = (typeof getStudentAdvisors === 'function' && t?.mhs_nim) ? getStudentAdvisors(t.mhs_nim) : null;
    const pembimbing1Nama = t?.pembimbing_1_nama || t?.pembimbing_1 || assigned?.dospem1?.nama || '';
    const pembimbing1Nip = t?.pembimbing_1_nip || assigned?.dospem1?.nip || '';
    const pembimbing2Nama = t?.pembimbing_2_nama || t?.pembimbing_2 || assigned?.dospem2?.nama || '';
    const pembimbing2Nip = t?.pembimbing_2_nip || assigned?.dospem2?.nip || '';
    return { pembimbing1Nama, pembimbing1Nip, pembimbing2Nama, pembimbing2Nip };
  };

  // Search & Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [semesterFilter, setSemesterFilter] = useState('Semua Semester');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'with_abstract' | 'with_advisors' | 'low_similarity'

  // Stats calculation (Read-only summary for Daftar Tugas Akhir)
  const stats = useMemo(() => {
    const list = thesisTitles || [];
    let withAbstract = 0;
    let withAdvisors = 0;
    let lowSimilarity = 0;

    for (const t of list) {
      if (String(t?.deskripsi || t?.abstrak || '').trim()) {
        withAbstract++;
      }
      const { pembimbing1Nama, pembimbing2Nama } = resolveAdvisorsForTitle(t);
      if (pembimbing1Nama && pembimbing2Nama) {
        withAdvisors++;
      }
      const syncedScore = liveScoreById.has(t.id)
        ? liveScoreById.get(t.id)
        : (Number(t?.skor_kemiripan_terakhir) || 0);
      if (syncedScore <= 30) {
        lowSimilarity++;
      }
    }

    return { total: list.length, withAbstract, withAdvisors, lowSimilarity };
  }, [thesisTitles, liveScoreById, getStudentAdvisors]);

  // Filtered titles
  const filteredTitles = useMemo(() => {
    return (thesisTitles || []).filter(t => {
      const q = searchQuery.toLowerCase().trim();
      const desc = String(t.deskripsi || t.abstrak || '').trim();
      const matchSearch = !q ||
        t.mhs_nama?.toLowerCase().includes(q) ||
        t.mhs_nim?.toLowerCase().includes(q) ||
        t.judul?.toLowerCase().includes(q) ||
        desc.toLowerCase().includes(q) ||
        t.mhs_kelas?.toLowerCase().includes(q);

      const sem = getStudentSemester(t);
      const matchSemester = semesterFilter === 'Semua Semester' || sem === semesterFilter;

      const { pembimbing1Nama, pembimbing2Nama } = resolveAdvisorsForTitle(t);
      const syncedScore = liveScoreById.has(t.id)
        ? liveScoreById.get(t.id)
        : (Number(t?.skor_kemiripan_terakhir) || 0);

      const matchFilter =
        filterMode === 'all' ? true :
        filterMode === 'with_abstract' ? Boolean(desc) :
        filterMode === 'with_advisors' ? Boolean(pembimbing1Nama && pembimbing2Nama) :
        filterMode === 'low_similarity' ? syncedScore <= 30 : true;

      return matchSearch && matchSemester && matchFilter;
    });
  }, [thesisTitles, searchQuery, semesterFilter, filterMode, liveScoreById, getStudentAdvisors]);

  return (
    <div className="space-y-6">
      <Head title="Daftar Tugas Akhir" />

      {/* Header Banner */}
      <div className="relative rounded-3xl bg-gradient-to-r from-blue-900 via-blue-800 to-blue-950 text-white p-6 sm:p-8 overflow-hidden shadow-xl border border-blue-700/40">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="max-w-4xl space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30 text-xs font-bold uppercase tracking-wider">
                <GraduationCap className="w-3.5 h-3.5 text-blue-300" />
                <span>Portal Kaprodi FASILKOM UNSRI</span>
              </div>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Daftar Tugas Akhir
            </h1>
            <p className="text-xs sm:text-sm text-blue-100/90 leading-relaxed font-normal">
              Pantau dan baca seluruh judul serta ringkasan topik tugas akhir mahasiswa yang telah ditetapkan bersama dosen pembimbing.
            </p>
          </div>
        </div>
      </div>

      {/* KPI Stats Cards (Read-only & topic focused) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setFilterMode('all')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            filterMode === 'all'
              ? 'bg-indigo-50/80 border-indigo-300 ring-2 ring-indigo-500/20 shadow-xs'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs font-bold text-slate-600 uppercase flex items-center justify-between">
            <span>Total Tugas Akhir</span>
            <BookOpen className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{stats.total}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">Seluruh judul tugas akhir mahasiswa</p>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('with_abstract')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            filterMode === 'with_abstract'
              ? 'bg-sky-50 border-sky-300 ring-2 ring-sky-500/20 shadow-xs'
              : 'bg-white border-slate-200 hover:border-sky-200'
          }`}
        >
          <div className="text-xs font-bold text-sky-800 uppercase flex items-center justify-between">
            <span>Ringkasan Topik</span>
            <FileText className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-black text-sky-900 mt-1">{stats.withAbstract}</div>
          <p className="text-[11px] text-sky-700/80 mt-0.5">Memiliki deskripsi / abstrak TA</p>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('with_advisors')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            filterMode === 'with_advisors'
              ? 'bg-blue-50 border-blue-300 ring-2 ring-blue-500/20 shadow-xs'
              : 'bg-white border-slate-200 hover:border-blue-200'
          }`}
        >
          <div className="text-xs font-bold text-blue-800 uppercase flex items-center justify-between">
            <span>Pembimbing Lengkap</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black text-blue-900 mt-1">{stats.withAdvisors}</div>
          <p className="text-[11px] text-blue-700/80 mt-0.5">Sudah ditetapkan Pembimbing 1 &amp; 2</p>
        </button>

        <button
          type="button"
          onClick={() => setFilterMode('low_similarity')}
          className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
            filterMode === 'low_similarity'
              ? 'bg-emerald-50 border-emerald-300 ring-2 ring-emerald-500/20 shadow-xs'
              : 'bg-white border-slate-200 hover:border-emerald-200'
          }`}
        >
          <div className="text-xs font-bold text-emerald-800 uppercase flex items-center justify-between">
            <span>Similarity Aman (&le; 30%)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{stats.lowSimilarity}</div>
          <p className="text-[11px] text-emerald-700/80 mt-0.5">Skor kemiripan dalam batas aman</p>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col lg:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="relative w-full lg:w-80">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama mahasiswa, NIM, judul, atau topik TA..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 text-xs sm:text-sm outline-none transition-all"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-end">
          {/* Quick Topic Filters */}
          <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                filterMode === 'all' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({stats.total})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('with_abstract')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                filterMode === 'with_abstract' ? 'bg-white text-sky-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ada Ringkasan ({stats.withAbstract})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('with_advisors')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                filterMode === 'with_advisors' ? 'bg-white text-blue-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pembimbing ({stats.withAdvisors})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('low_similarity')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                filterMode === 'low_similarity' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Aman ({stats.lowSimilarity})
            </button>
          </div>

          {/* Semester Filter */}
          <div className="flex items-center space-x-1.5">
            <GraduationCap className="w-4 h-4 text-indigo-600 shrink-0" />
            <select
              value={semesterFilter}
              onChange={(e) => setSemesterFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none focus:border-indigo-600 cursor-pointer"
            >
              {AVAILABLE_SEMESTERS.map(sem => (
                <option key={sem} value={sem}>{sem}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600 uppercase text-[10px] tracking-wider">
                <th className="py-3 px-3 whitespace-nowrap w-[125px]">NIM</th>
                <th className="py-3 px-3 min-w-[160px]">Nama</th>
                <th className="py-3 px-3 text-center whitespace-nowrap w-[85px]">Angkatan</th>
                <th className="py-3 px-3 text-center whitespace-nowrap w-[95px]">Semester</th>
                <th className="py-3 px-3 min-w-[230px]">Judul Tugas Akhir</th>
                <th className="py-3 px-3 text-center whitespace-nowrap w-[85px]">Similarity</th>
                <th className="py-3 px-3 min-w-[155px]">Pembimbing 1</th>
                <th className="py-3 px-3 min-w-[155px]">Pembimbing 2</th>
                <th className="py-3 px-3 text-center whitespace-nowrap w-[64px]">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTitles.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    Tidak ada data tugas akhir yang sesuai dengan kriteria filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredTitles.map(t => {
                  const studentSem = getStudentSemester(t);
                  const studentAngkatan = resolveAngkatanForTitle(t);
                  const { pembimbing1Nama, pembimbing1Nip, pembimbing2Nama, pembimbing2Nip } = resolveAdvisorsForTitle(t);
                  const abstractPreview = String(t.deskripsi || t.abstrak || '').trim();
                  const syncedScore = liveScoreById.has(t.id)
                    ? liveScoreById.get(t.id)
                    : (Number(t.skor_kemiripan_terakhir) || 0);

                  return (
                    <tr key={t.id} className="hover:bg-slate-50/60 transition-colors">
                      {/* NIM */}
                      <td className="py-3.5 px-3 font-mono font-bold text-slate-700 whitespace-nowrap align-top text-xs">
                        {t.mhs_nim}
                      </td>

                      {/* Nama */}
                      <td className="py-3.5 px-3 font-semibold text-slate-900 align-top">
                        <div className="flex items-center flex-wrap gap-1.5">
                          <span className="font-bold text-slate-900 text-xs leading-snug">{t.mhs_nama}</span>
                          {t.created_at && (Date.now() - new Date(t.created_at).getTime() < 1000 * 60 * 60 * 24) && (
                            <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-extrabold shrink-0 whitespace-nowrap animate-pulse">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              <span>Baru</span>
                            </span>
                          )}
                        </div>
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

                      {/* Semester */}
                      <td className="py-3.5 px-3 text-center align-top whitespace-nowrap">
                        {studentSem ? (
                          <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[11px] border border-slate-200">
                            {studentSem}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      {/* Judul Tugas Akhir */}
                      <td className="py-3.5 px-3 font-medium text-slate-800 align-top">
                        <p className="text-xs font-semibold text-slate-900 leading-relaxed italic line-clamp-2" title={t.judul}>
                          "{t.judul}"
                        </p>
                        {abstractPreview && (
                          <p className="mt-1 text-[11px] text-slate-500 leading-snug line-clamp-2" title={abstractPreview}>
                            {abstractPreview}
                          </p>
                        )}
                      </td>

                      {/* Similarity */}
                      <td className="py-3.5 px-3 text-center align-top whitespace-nowrap">
                        <span className={`inline-block font-mono font-bold px-2 py-0.5 rounded-full text-xs border ${
                          syncedScore > 50
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : syncedScore > 30
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {syncedScore}%
                        </span>
                      </td>

                      {/* Pembimbing 1 */}
                      <td className="py-3.5 px-3 align-top">
                        {pembimbing1Nama ? (
                          <div className="min-w-0">
                            <div className="flex items-start space-x-1.5">
                              <span className="w-4 h-4 rounded bg-indigo-50 text-indigo-700 font-extrabold text-[9px] flex items-center justify-center shrink-0 border border-indigo-100 mt-0.5">
                                1
                              </span>
                              <span className="font-semibold text-slate-800 text-[11px] leading-snug" title={pembimbing1Nama}>
                                {pembimbing1Nama}
                              </span>
                            </div>
                            {pembimbing1Nip && (
                              <span className="block mt-1 pl-5 text-[9px] text-slate-400 font-mono">
                                {pembimbing1Nip}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Belum Ditetapkan</span>
                        )}
                      </td>

                      {/* Pembimbing 2 */}
                      <td className="py-3.5 px-3 align-top">
                        {pembimbing2Nama ? (
                          <div className="min-w-0">
                            <div className="flex items-start space-x-1.5">
                              <span className="w-4 h-4 rounded bg-blue-50 text-blue-700 font-extrabold text-[9px] flex items-center justify-center shrink-0 border border-blue-100 mt-0.5">
                                2
                              </span>
                              <span className="font-semibold text-slate-800 text-[11px] leading-snug" title={pembimbing2Nama}>
                                {pembimbing2Nama}
                              </span>
                            </div>
                            {pembimbing2Nip && (
                              <span className="block mt-1 pl-5 text-[9px] text-slate-400 font-mono">
                                {pembimbing2Nip}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Belum Ditetapkan</span>
                        )}
                      </td>

                      {/* Detail (Icon Mata Saja) */}
                      <td className="py-3.5 px-3 text-center align-top whitespace-nowrap">
                        <div className="flex items-center justify-center">
                          <Link
                            href={`/kaprodi/titles/${t.id}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white transition-all shadow-2xs border border-indigo-200/70 hover:shadow-xs cursor-pointer"
                            title={`Lihat detail tugas akhir ${t.mhs_nama}`}
                            aria-label={`Lihat detail tugas akhir ${t.mhs_nama}`}
                          >
                            <Eye className="w-4 h-4 shrink-0" />
                          </Link>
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
  );
}
