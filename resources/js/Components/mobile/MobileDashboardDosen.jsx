import React from 'react';
import { Link } from '@inertiajs/react';
import {
  Users,
  ClipboardCheck,
  CalendarDays,
  ChevronRight,
  PieChart,
  BarChart3,
  Sparkles,
} from 'lucide-react';

export default function MobileDashboardDosen({
  currentUser,
  myStudents = [],
  pendingTitles = [],
  under24List = [],
  overdueList = [],
  overdue60List = [],
  pendingValidationsList = [],
  statusDonutData = { total: 0, slices: [], radius: 64 },
  advisorEvalChartData = { totalStudents: 0, categories: [], avgP1: '0.0', avgP2: '0.0' },
  minTotalDefense = 24,
  minPerAdvisor = 12,
}) {
  return (
    <div className="space-y-4">
      {/* Compact Lecturer Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-900 text-white p-5 shadow-md space-y-3">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-bold text-indigo-100">
          <Sparkles className="w-3 h-3 text-amber-300" />
          Portal Dosen Pembimbing
        </span>
        <div className="space-y-1">
          <h1 className="text-base font-extrabold leading-snug break-words">
            {currentUser?.nama || currentUser?.name || 'Dosen Pembimbing'}
          </h1>
          <p className="text-xs text-blue-100/85">
            NIP {currentUser?.nip || '-'} &bull; {myStudents.length} Mahasiswa Bimbingan Aktif
          </p>
        </div>

        <div className="pt-1 grid grid-cols-3 gap-2">
          <Link
            href="/dosen/mahasiswa"
            className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-2xl bg-white/10 hover:bg-white/20 text-[10px] font-bold border border-white/10"
          >
            <Users className="w-4 h-4 text-blue-200" />
            <span>Mahasiswa</span>
          </Link>
          <Link
            href="/dosen/rekap"
            className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-2xl bg-white/10 hover:bg-white/20 text-[10px] font-bold border border-white/10"
          >
            <ClipboardCheck className="w-4 h-4 text-emerald-300" />
            <span>Evaluasi</span>
          </Link>
          <Link
            href="/dosen/jadwal-sidang"
            className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-2xl bg-white/10 hover:bg-white/20 text-[10px] font-bold border border-white/10"
          >
            <CalendarDays className="w-4 h-4 text-amber-300" />
            <span>Sidang</span>
          </Link>
        </div>
      </div>

      {/* 2x2 KPI Cards linking directly into filtered Evaluasi */}
      <div className="grid grid-cols-2 gap-2.5">
        <Link href="/dosen/rekap" className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm block">
          <div className="text-[10px] font-bold uppercase text-slate-400">Menunggu Validasi</div>
          <div className="text-2xl font-extrabold text-indigo-600 mt-1">
            {pendingValidationsList.length}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Sesi perlu ditanggapi</div>
        </Link>

        <Link href="/dosen/rekap?filter=under_24" className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm block">
          <div className="text-[10px] font-bold uppercase text-slate-400">Belum {minTotalDefense}x</div>
          <div className="text-2xl font-extrabold text-amber-600 mt-1">{under24List.length}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Belum memenuhi target</div>
        </Link>

        <Link href="/dosen/rekap?filter=overdue_30" className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm block">
          <div className="text-[10px] font-bold uppercase text-slate-400">Inaktif &gt;30 Hari</div>
          <div className="text-2xl font-extrabold text-rose-600 mt-1">{overdueList.length}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {overdue60List.length} kritis &gt;60 hari
          </div>
        </Link>

        <Link href="/dosen/rekap" className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm block">
          <div className="text-[10px] font-bold uppercase text-slate-400">Judul Baru</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">{pendingTitles.length}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Menunggu tinjauan</div>
        </Link>
      </div>

      {/* Chart 1: Donut Distribusi Status */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <PieChart className="w-4 h-4 text-rose-600" />
            <span>Distribusi Status</span>
          </h2>
          <Link href="/dosen/rekap" className="text-[11px] font-bold text-indigo-600">
            Detail →
          </Link>
        </div>

        <div className="relative flex items-center justify-center py-2">
          <svg viewBox="0 0 200 200" className="w-36 h-36 transform -rotate-90">
            <circle
              cx="100"
              cy="100"
              r={statusDonutData.radius}
              fill="transparent"
              stroke="#f1f5f9"
              strokeWidth="28"
            />
            {statusDonutData.slices.map((slice) => (
              slice.count > 0 ? (
                <circle
                  key={slice.id}
                  cx="100"
                  cy="100"
                  r={statusDonutData.radius}
                  fill="transparent"
                  stroke={slice.color}
                  strokeWidth="28"
                  strokeDasharray={slice.dashArray}
                  strokeDashoffset={slice.dashOffset}
                />
              ) : null
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-2xl font-extrabold text-slate-900 leading-none">{statusDonutData.total}</span>
            <span className="text-[10px] font-semibold text-slate-500 mt-1">Mahasiswa</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {statusDonutData.slices.map((slice) => (
            <Link
              key={slice.id}
              href={`/dosen/rekap?filter=${slice.filter}`}
              className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px]"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${slice.dotClass}`} />
                <span className="truncate text-slate-600 font-medium">{slice.label}</span>
              </span>
              <span className="font-mono font-bold text-slate-900 ml-1">{slice.count}</span>
            </Link>
          ))}
        </div>
      </div>

      {/* Chart 2: Ringkasan Evaluasi Dosen 1 vs Dosen 2 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-indigo-600" />
            <span>Evaluasi D1 vs D2 (Target {minPerAdvisor}x)</span>
          </h2>
        </div>

        <div className="space-y-3">
          {advisorEvalChartData.categories.map((cat) => (
            <div key={cat.label} className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-700">{cat.label}</span>
                <span className="font-mono text-[10px] text-slate-500">
                  D1: {cat.p1} • D2: {cat.p2}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${cat.barP1}`}
                    style={{ width: `${cat.p1 > 0 ? Math.max(cat.p1Pct, 6) : 0}%` }}
                  />
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${cat.barP2}`}
                    style={{ width: `${cat.p2 > 0 ? Math.max(cat.p2Pct, 6) : 0}%` }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <Link
          href="/dosen/rekap"
          className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
        >
          <span>Lihat Daftar Lengkap di Evaluasi Bimbingan</span>
          <ChevronRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
