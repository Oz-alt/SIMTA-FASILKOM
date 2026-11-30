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
  advisorEvalChartData = {
    totalStudents: 0,
    categories: [],
    ticks: [4, 3, 2, 1, 0],
    yMax: 4,
    lineChart: { svgWidth: 520, svgHeight: 205, padLeft: 32, rightEdge: 496, baseY: 169, points: [], p1Path: '', p2Path: '', p1Area: '', p2Area: '', gridLines: [] },
    avgP1: '0.0',
    avgP2: '0.0'
  },
  minTotalDefense = 24,
  minPerAdvisor = 12,
}) {
  const [statusChartType, setStatusChartType] = useState('donut');
  const [evalChartType, setEvalChartType] = useState('bar');

  const statusYMax = Math.max(statusDonutData.yMax || 4, 1);
  const statusTicks = statusDonutData.ticks || [statusYMax, Math.round(statusYMax * 0.5), 0];
  const evalYMax = Math.max(advisorEvalChartData.yMax || 4, 1);
  const evalTicks = advisorEvalChartData.ticks || [evalYMax, Math.round(evalYMax * 0.5), 0];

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

      {/* Diagram 1: Distribusi Status (Donut vs Diagram Batang) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            {statusChartType === 'donut' ? (
              <PieChart className="w-4 h-4 text-rose-600" />
            ) : (
              <BarChart3 className="w-4 h-4 text-rose-600" />
            )}
            <span>Distribusi Status</span>
          </h2>
          <FilterDropdown
            value={statusChartType}
            onChange={setStatusChartType}
            align="right"
            accentColor="blue"
            buttonClassName="!py-1 !px-2.5 !text-[11px]"
            options={[
              { value: 'donut', label: 'Donut Chart', icon: PieChart },
              { value: 'bar', label: 'Diagram Batang', icon: BarChart3 }
            ]}
          />
        </div>

        {statusChartType === 'donut' ? (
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
                    onClick={() => router.visit(`/dosen/rekap?filter=${slice.filter}`)}
                  />
                ) : null
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-2xl font-extrabold text-slate-900 leading-none">{statusDonutData.total}</span>
              <span className="text-[10px] font-semibold text-slate-500 mt-1">Mahasiswa</span>
            </div>
          </div>
        ) : (
          <div className="pt-2 space-y-1.5">
            <div className="relative h-32">
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                {statusTicks.map((val, idx) => (
                  <div
                    key={`ms-tick-${idx}`}
                    className={`flex items-center w-full border-b ${
                      idx === statusTicks.length - 1 ? 'border-slate-200' : 'border-slate-100 border-dashed'
                    }`}
                  >
                    <span className="w-5 text-[9px] font-mono text-slate-400 bg-white pr-1 -mb-1 leading-none">
                      {val}
                    </span>
                  </div>
                ))}
              </div>

              <div className="absolute inset-0 pl-5 flex items-end justify-around gap-2">
                {statusDonutData.slices.map((slice) => {
                  const pct = slice.count > 0 ? Math.max(7, Math.round((slice.count / statusYMax) * 100)) : 0;
                  return (
                    <Link
                      key={`ms-bar-${slice.id}`}
                      href={`/dosen/rekap?filter=${slice.filter}`}
                      className="flex-1 h-full flex items-end justify-center"
                    >
                      <div
                        className={`relative w-8 rounded-t-md ${slice.count > 0 ? slice.barGradient : 'h-0.5 bg-slate-200'}`}
                        style={slice.count > 0 ? { height: `${pct}%` } : undefined}
                      >
                        <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 text-[9px] font-bold font-mono text-slate-800">
                          {slice.count}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="pl-5 flex items-start justify-around gap-2 pt-0.5">
              {statusDonutData.slices.map((slice) => (
                <div key={`ms-lbl-${slice.id}`} className="flex-1 text-center text-[9.5px] font-semibold text-slate-600 truncate">
                  {slice.shortLabel || slice.label}
                </div>
              ))}
            </div>
          </div>
        )}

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

      {/* Diagram 2: Evaluasi D1 vs D2 (Batang Vertikal vs Grafik Garis Tren) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            {evalChartType === 'bar' ? (
              <BarChart3 className="w-4 h-4 text-indigo-600" />
            ) : (
              <TrendingUp className="w-4 h-4 text-indigo-600" />
            )}
            <span>Evaluasi D1 vs D2 ({minPerAdvisor}x)</span>
          </h2>
          <FilterDropdown
            value={evalChartType}
            onChange={setEvalChartType}
            align="right"
            accentColor="indigo"
            buttonClassName="!py-1 !px-2.5 !text-[11px]"
            options={[
              { value: 'bar', label: 'Batang Vertikal', icon: BarChart3 },
              { value: 'line', label: 'Grafik Garis Tren', icon: TrendingUp }
            ]}
          />
        </div>

        <div className="flex items-center gap-3 text-[10px] font-bold">
          <span className="inline-flex items-center gap-1 text-blue-700">
            <span className="w-2 h-2 rounded-xs bg-blue-600" /> Dosen 1 (P1)
          </span>
          <span className="inline-flex items-center gap-1 text-violet-700">
            <span className="w-2 h-2 rounded-xs bg-violet-500" /> Dosen 2 (P2)
          </span>
        </div>

        {evalChartType === 'bar' ? (
          <div className="pt-2 space-y-1.5">
            <div className="relative h-32">
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                {evalTicks.map((val, idx) => (
                  <div
                    key={`m-tick-${idx}`}
                    className={`flex items-center w-full border-b ${
                      idx === evalTicks.length - 1 ? 'border-slate-200' : 'border-slate-100 border-dashed'
                    }`}
                  >
                    <span className="w-5 text-[9px] font-mono text-slate-400 bg-white pr-1 -mb-1 leading-none">
                      {val}
                    </span>
                  </div>
                ))}
              </div>

              <div className="absolute inset-0 pl-5 flex items-end justify-around gap-2">
                {advisorEvalChartData.categories.map((cat) => {
                  const h1 = cat.p1 > 0 ? Math.max(7, Math.round((cat.p1 / evalYMax) * 100)) : 0;
                  const h2 = cat.p2 > 0 ? Math.max(7, Math.round((cat.p2 / evalYMax) * 100)) : 0;
                  return (
                    <div key={cat.label} className="flex-1 flex items-end justify-center gap-1.5 h-full">
                      <div className="relative w-4 h-full flex items-end justify-center">
                        <div
                          className={`relative w-full rounded-t-sm ${cat.p1 > 0 ? 'bg-blue-600' : 'h-0.5 bg-slate-200'}`}
                          style={cat.p1 > 0 ? { height: `${h1}%` } : undefined}
                        >
                          <span className={`absolute -top-3.5 left-1/2 -translate-x-1/2 text-[9px] font-bold font-mono ${cat.p1 > 0 ? 'text-blue-700' : 'text-slate-400'}`}>
                            {cat.p1}
                          </span>
                        </div>
                      </div>
                      <div className="relative w-4 h-full flex items-end justify-center">
                        <div
                          className={`relative w-full rounded-t-sm ${cat.p2 > 0 ? 'bg-violet-500' : 'h-0.5 bg-slate-200'}`}
                          style={cat.p2 > 0 ? { height: `${h2}%` } : undefined}
                        >
                          <span className={`absolute -top-3.5 left-1/2 -translate-x-1/2 text-[9px] font-bold font-mono ${cat.p2 > 0 ? 'text-violet-700' : 'text-slate-400'}`}>
                            {cat.p2}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pl-5 flex items-start justify-around gap-2 pt-0.5">
              {advisorEvalChartData.categories.map((cat) => (
                <div key={`m-lbl-${cat.label}`} className="flex-1 text-center min-w-0">
                  <div className="text-[10px] font-semibold text-slate-700 truncate">
                    {cat.shortLabel || cat.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="w-full overflow-x-auto pt-1">
            <svg
              viewBox={`0 0 ${advisorEvalChartData.lineChart.svgWidth} ${advisorEvalChartData.lineChart.svgHeight}`}
              className="w-full h-40 overflow-visible"
            >
              {advisorEvalChartData.lineChart.gridLines.map((gl, idx) => (
                <g key={`mlgrid-${idx}`}>
                  <line
                    x1={advisorEvalChartData.lineChart.padLeft}
                    y1={gl.y}
                    x2={advisorEvalChartData.lineChart.rightEdge}
                    y2={gl.y}
                    stroke={idx === advisorEvalChartData.lineChart.gridLines.length - 1 ? '#e2e8f0' : '#f1f5f9'}
                    strokeDasharray={idx === advisorEvalChartData.lineChart.gridLines.length - 1 ? undefined : '3 3'}
                  />
                  <text
                    x={advisorEvalChartData.lineChart.padLeft - 6}
                    y={gl.y + 3}
                    textAnchor="end"
                    className="text-[10px] font-mono fill-slate-400"
                  >
                    {gl.val}
                  </text>
                </g>
              ))}
              {advisorEvalChartData.lineChart.p2Path && (
                <path
                  d={advisorEvalChartData.lineChart.p2Path}
                  fill="none"
                  stroke="#8b5cf6"
                  strokeWidth="2.5"
                  strokeDasharray="5 3"
                  strokeLinecap="round"
                />
              )}
              {advisorEvalChartData.lineChart.p1Path && (
                <path
                  d={advisorEvalChartData.lineChart.p1Path}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              )}
              {advisorEvalChartData.lineChart.points.map(pt => {
                const isNear = Math.abs(pt.y1 - pt.y2) < 16;
                return (
                  <g key={`mlpt-${pt.shortLabel}`}>
                    <circle cx={pt.cx} cy={pt.y2} r="4" fill="#fff" stroke="#8b5cf6" strokeWidth="2" />
                    <circle cx={pt.cx} cy={pt.y1} r="4" fill="#fff" stroke="#2563eb" strokeWidth="2" />
                    <text x={isNear ? pt.cx - 10 : pt.cx} y={pt.y1 - 8} textAnchor="middle" className="text-[10px] font-bold font-mono fill-blue-700">
                      {pt.p1}
                    </text>
                    <text x={isNear ? pt.cx + 10 : pt.cx} y={pt.y2 - 8} textAnchor="middle" className="text-[10px] font-bold font-mono fill-violet-700">
                      {pt.p2}
                    </text>
                    <text x={pt.cx} y={advisorEvalChartData.lineChart.baseY + 16} textAnchor="middle" className="text-[10px] font-semibold fill-slate-700">
                      {pt.shortLabel}
                    </text>
                  </g>
                );
              })}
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
