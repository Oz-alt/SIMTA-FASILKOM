import React, { useState } from 'react';
import { Link, router } from '@inertiajs/react';
import FilterDropdown from '../common/FilterDropdown.jsx';
import {
  Users,
  ClipboardCheck,
  CalendarDays,
  ChevronRight,
  PieChart,
  BarChart3,
  TrendingUp,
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
  statusDonutData = { total: 0, slices: [], radius: 64, ticks: [4, 3, 2, 1, 0], yMax: 4 },
  monthlyActivityData = { months: [], maxCount: 6, totalSixMonths: 0 },
  trendPoints = { points: [], pathD: '', areaD: '', width: 500, height: 160, baseY: 134, paddingX: 38 },
  minTotalDefense = 24,
}) {
  const [statusChartType, setStatusChartType] = useState('donut');
  const [activityChartType, setActivityChartType] = useState('bar');

  const statusYMax = Math.max(statusDonutData.yMax || 4, 1);
  const statusTicks = statusDonutData.ticks || [statusYMax, Math.round(statusYMax * 0.5), 0];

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

        <Link href="/dosen/rekap?filter=ineligible" className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm block">
          <div className="text-[10px] font-bold uppercase text-slate-400">Belum Memenuhi</div>
          <div className="text-2xl font-extrabold text-amber-600 mt-1">{under24List.length}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Belum memenuhi target</div>
        </Link>

        <Link href="/dosen/rekap?filter=overdue_30" className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm block">
          <div className="text-[10px] font-bold uppercase text-slate-400">Belum Bimbingan 30 Hari</div>
          <div className="text-2xl font-extrabold text-rose-600 mt-1">{overdueList.length}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {overdue60List.length} belum bimbingan 60 hari
          </div>
        </Link>

        <Link href="/dosen/rekap" className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm block">
          <div className="text-[10px] font-bold uppercase text-slate-400">Judul Baru</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">{pendingTitles.length}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Menunggu tinjauan</div>
        </Link>
      </div>

      {/* Diagram 1: Distribusi Status (Donut Chart) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <PieChart className="w-4 h-4 text-rose-600" />
            <span>Distribusi Status</span>
          </h2>
        </div>

        <div className="relative flex items-center justify-center py-2">
          <svg viewBox="0 0 200 200" className="w-36 h-36 transform -rotate-90">
            <circle
              cx="100"
              cy="100"
              r={statusDonutData.radius}
              fill="transparent"
              stroke="#f1f5f9"
              strokeWidth="26"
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
                  strokeWidth="26"
                  strokeDasharray={slice.dashArray}
                  strokeDashoffset={slice.dashOffset}
                  onClick={() => router.visit(`/dosen/rekap?filter=${slice.filter}`)}
                />
              ) : null
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none">
            <span className="text-xl font-bold text-slate-900 leading-none">{statusDonutData.total}</span>
            <span className="text-[9.5px] font-medium text-slate-500 mt-1">Mahasiswa</span>
          </div>
        </div>
      </div>

      {/* Diagram 2: Aktivitas Bimbingan per Bulan vs Tren Aktivitas */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            {activityChartType === 'bar' ? (
              <BarChart3 className="w-4 h-4 text-blue-600" />
            ) : (
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            )}
            <span>{activityChartType === 'bar' ? 'Aktivitas per Bulan' : 'Tren Aktivitas'}</span>
          </h2>
          <FilterDropdown
            value={activityChartType}
            onChange={setActivityChartType}
            align="right"
            accentColor="blue"
            buttonClassName="!py-1 !px-2.5 !text-[11px]"
            options={[
              { value: 'bar', label: 'Diagram Batang', icon: <BarChart3 className="w-3.5 h-3.5" /> },
              { value: 'line', label: 'Diagram Garis', icon: <TrendingUp className="w-3.5 h-3.5" /> }
            ]}
          />
        </div>

        {activityChartType === 'bar' ? (
          <div className="space-y-1.5 pt-1">
            <div className="h-32 flex items-end justify-between gap-2 px-1 border-b border-slate-200 pb-1.5">
              {(monthlyActivityData.months || []).map((m) => {
                const heightPercent = m.count > 0
                  ? Math.max(14, Math.round((m.count / Math.max(monthlyActivityData.maxCount || 6, 1)) * 100))
                  : 6;
                return (
                  <div key={m.key} className="flex-1 flex flex-col items-center justify-end h-full">
                    <div className="w-full max-w-[28px] h-full bg-slate-100 rounded-md overflow-hidden flex flex-col justify-end p-0.5">
                      <div
                        className={`w-full rounded-sm flex items-center justify-center ${
                          m.count > 0 ? 'bg-gradient-to-t from-blue-600 to-indigo-400' : 'bg-slate-200/70'
                        }`}
                        style={{ height: `${heightPercent}%` }}
                      >
                        {m.count > 0 && <span className="text-[9px] font-bold text-white">{m.count}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 px-1">
              {(monthlyActivityData.months || []).map((m) => (
                <span key={`mlbl-${m.key}`} className="flex-1 text-center text-[10px] font-medium text-slate-500">
                  {m.label}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="w-full overflow-x-auto pt-1">
            <svg
              viewBox={`0 0 ${trendPoints.width} ${trendPoints.height}`}
              className="w-full h-36 overflow-visible"
            >
              <defs>
                <linearGradient id="mobileDosenTrendGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <line x1={trendPoints.paddingX} y1="26" x2={trendPoints.width - trendPoints.paddingX} y2="26" stroke="#f1f5f9" strokeDasharray="3 3" />
              <line x1={trendPoints.paddingX} y1="78" x2={trendPoints.width - trendPoints.paddingX} y2="78" stroke="#f1f5f9" strokeDasharray="3 3" />
              <line x1={trendPoints.paddingX} y1={trendPoints.baseY} x2={trendPoints.width - trendPoints.paddingX} y2={trendPoints.baseY} stroke="#e2e8f0" />
              {trendPoints.areaD && <path d={trendPoints.areaD} fill="url(#mobileDosenTrendGradient)" />}
              {trendPoints.pathD && (
                <path
                  d={trendPoints.pathD}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {(trendPoints.points || []).map((pt) => (
                <g key={`mpt-${pt.key}`}>
                  <circle cx={pt.x} cy={pt.y} r="4.5" fill="#fff" stroke="#1d4ed8" strokeWidth="2" />
                  <text x={pt.x} y={pt.y - 9} textAnchor="middle" className="text-[10px] font-bold fill-slate-700">
                    {pt.count}
                  </text>
                  <text x={pt.x} y={trendPoints.baseY + 18} textAnchor="middle" className="text-[10px] font-medium fill-slate-400">
                    {pt.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        )}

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
