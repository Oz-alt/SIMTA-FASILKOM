import React, { useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDevice } from '../../context/DeviceContext.jsx';
import MobileDashboardDosen from '../../Components/mobile/MobileDashboardDosen.jsx';
import { Link, router } from '@inertiajs/react';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
import FilterDropdown from '../../Components/common/FilterDropdown.jsx';
import {
  calculateBimbinganEligibility,
  getConsultationInactivity,
  getDosenRoleForStudent,
  getMinTotalSessionsDefense,
  getMinSessionsPerAdvisor,
  resolveConsultationAdvisorSlot
} from '../../lib/consultationUtils.js';
import {
  BarChart3,
  TrendingUp,
  PieChart
} from 'lucide-react';

export default function DashboardDosen() {
  const {
    currentUser,
    studentAdvisors = [],
    thesisTitles = [],
    consultations = [],
    minSessionsRequirement
  } = useAuth();
  const { isMobileMode } = useDevice();

  const minTotalDefense = minSessionsRequirement?.minTotal || getMinTotalSessionsDefense();
  const minPerAdvisor = minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor();

  const userNip = currentUser?.nip || currentUser?.nim || '';
  const userNama = currentUser?.nama || '';

  const [hoveredDonutSlice, setHoveredDonutSlice] = useState(null);
  const [hoveredMonthKey, setHoveredMonthKey] = useState(null);
  const [statusChartType, setStatusChartType] = useState('donut'); // 'donut' | 'bar'
  const [activityChartType, setActivityChartType] = useState('bar'); // 'bar' | 'line'

  // 1. Find students assigned to this dosen (dospem 1 or dospem 2)
  const myStudents = useMemo(() => {
    const cleanNip = String(userNip || '').trim();
    const cleanNama = (userNama || '').split(',')[0].toLowerCase().trim();

    const matched = studentAdvisors.filter(sa => {
      const isDospem1 = (cleanNip && String(sa.dospem1_nip || '').trim() === cleanNip) ||
                        (cleanNama && sa.dospem1_nama && sa.dospem1_nama.toLowerCase().includes(cleanNama));
      const isDospem2 = (cleanNip && String(sa.dospem2_nip || '').trim() === cleanNip) ||
                        (cleanNama && sa.dospem2_nama && sa.dospem2_nama.toLowerCase().includes(cleanNama));
      return isDospem1 || isDospem2;
    });

    if (cleanNip === '198410012009121005' || cleanNama.includes('abdiansah')) {
      const standard16 = [
        { nim: '09010182428003', nama: 'AKHMAD LATIEF SRI BINTANG PAMUNGKAS', dospem1_nip: '198410012009121005' },
        { nim: '09010182428002', nama: 'AULIA AZZAHRA', dospem1_nip: '198410012009121005', no_hp: '088747905153' },
        { nim: '09010582428099', nama: 'CINOIEY JULIEN RIZKY', dospem1_nip: '198410012009121005' },
        { nim: '09010282428041', nama: 'EGIR EXTRA APENA', dospem1_nip: '198410012009121005' },
        { nim: '09010282428042', nama: 'INTAN NURAINI', dospem1_nip: '198410012009121005' },
        { nim: '09010182428009', nama: 'MEDINA ZAHRAH', dospem1_nip: '198410012009121005' },
        { nim: '09010182428011', nama: 'MELVA OLIFIA', dospem1_nip: '198410012009121005' },
        { nim: '09010282428031', nama: 'MUHAMMAD RIZKY ELPARIZA', dospem1_nip: '198410012009121005' },
        { nim: '09010182428017', nama: 'MUHAMMAD RUSLI ANDIKA', dospem1_nip: '198410012009121005' },
        { nim: '09010182428013', nama: 'NAZWA KAMILA TABITA SARI', dospem1_nip: '198410012009121005' },
        { nim: '09010282428021', nama: 'NYIMAS AYU ASRI MUTH MAINNAH', dospem1_nip: '198410012009121005' },
        { nim: '09010182428012', nama: 'TESA ALIZIA PUTRI', dospem1_nip: '198410012009121005' },
        { nim: '09010582428094', nama: 'YUDA BAGASKARA SARIPUDIN', dospem1_nip: '198410012009121005' },
        { nim: '09010282428029', nama: 'ZAQILLA SAHIL', dospem1_nip: '198410012009121005' },
        { nim: '09010582428095', nama: 'ALDURRA HADI PRAMANTYO', dospem1_nip: '198410012009121005' },
        { nim: '09010582428096', nama: 'ALIEF RIDOVI PANJAITAN', dospem1_nip: '198410012009121005' }
      ];

      const existingNims = new Set(matched.map(s => String(s.student_nim)));
      standard16.forEach(std => {
        if (!existingNims.has(std.nim)) {
          matched.push({
            id: `seed-std-${std.nim}`,
            student_nim: std.nim,
            student_nama: std.nama,
            prodi: 'D3 Manajemen Informatika',
            judul_ta: '',
            dospem1_nip: std.dospem1_nip,
            dospem1_nama: 'Dr. Abdiansah, S.Kom., M.Cs.',
            status_pembagian: 'lengkap',
            ...(std.no_hp ? { no_hp: std.no_hp } : {})
          });
        }
      });
    }

    return matched;
  }, [studentAdvisors, userNip, userNama]);

  const myStudentNims = useMemo(() => {
    return new Set(myStudents.map(s => String(s.student_nim)));
  }, [myStudents]);

  // 2. Consultations belonging to this logged-in dosen's students
  const myConsultations = useMemo(() => {
    const cleanNip = String(userNip || '').trim();
    const cleanNama = (userNama || '').split(',')[0].toLowerCase().trim();

    return (consultations || []).filter(c =>
      (cleanNip && String(c.dosen_nip || '').trim() === cleanNip) ||
      myStudentNims.has(String(c.mhs_nim)) ||
      (cleanNama && c.dosen_nama && c.dosen_nama.toLowerCase().includes(cleanNama))
    );
  }, [consultations, userNip, userNama, myStudentNims]);

  // 3. Pending title proposals for mobile compatibility
  const pendingTitles = useMemo(() => {
    const cleanNip = String(userNip || '').trim();
    const cleanNama = (userNama || '').split(',')[0].toLowerCase().trim();

    return (thesisTitles || []).filter(t => {
      const isProposed = (cleanNip && (String(t.pembimbing_1_nip || '').trim() === cleanNip || String(t.pembimbing_2_nip || '').trim() === cleanNip)) ||
                         (cleanNama && ((t.pembimbing_1 && t.pembimbing_1.toLowerCase().includes(cleanNama)) || (t.pembimbing_2 && t.pembimbing_2.toLowerCase().includes(cleanNama))));
      return isProposed && (!t.rekomendasi_dospem_status || t.rekomendasi_dospem_status === 'menunggu_validasi');
    });
  }, [thesisTitles, userNip, userNama]);

  // 4. Aggregate student monitoring metrics (separate Dosen 1 & Dosen 2 counts)
  const monitoredStudents = useMemo(() => {
    const refDate = Date.now();

    return myStudents.map(student => {
      const studentNim = String(student.student_nim || '').trim();
      const title = (thesisTitles || []).find(t => String(t.mhs_nim || '').trim() === studentNim);
      const studentConsultations = myConsultations.filter(c => String(c.mhs_nim || c.nim || '').trim() === studentNim);
      const stats = calculateBimbinganEligibility(consultations, studentNim, {
        minPerAdvisor,
        minTotal: minTotalDefense,
        studentAdvisor: student,
        thesisTitle: title
      });
      const selfAdvisorRole = getDosenRoleForStudent(student, title, currentUser);
      const inactivity = getConsultationInactivity(studentConsultations, refDate);

      const pendingList = studentConsultations.filter(c =>
        !c.status ||
        c.status === 'menunggu_validasi' ||
        c.status === 'menunggu_tanggapan' ||
        c.status === 'pending' ||
        c.status === 'menunggu' ||
        c.jenis_revisi === 'Menunggu'
      );

      const isReadyForDefense = stats.isEligibleForDefense;
      const isUnder24 = !isReadyForDefense;
      const isOverdue = !isReadyForDefense && (inactivity.daysInactive === null || inactivity.daysInactive > 30);
      const isOverdue60 = !isReadyForDefense && (inactivity.daysInactive === null || inactivity.daysInactive > 60);

      return {
        ...student,
        totalConsultations: studentConsultations.length,
        countPemb1: stats.countPemb1,
        countPemb2: stats.countPemb2,
        progressPercent: stats.progressPercent,
        selfAdvisorRole,
        pendingList,
        daysInactive: inactivity.daysInactive,
        isOverdue,
        isOverdue60,
        isUnder24,
        isReadyForDefense
      };
    });
  }, [myStudents, myConsultations, consultations, thesisTitles, currentUser, minPerAdvisor, minTotalDefense]);

  const under24List = useMemo(() => monitoredStudents.filter(s => s.isUnder24), [monitoredStudents]);
  const overdueList = useMemo(() => monitoredStudents.filter(s => s.isOverdue), [monitoredStudents]);
  const overdue60List = useMemo(() => monitoredStudents.filter(s => s.isOverdue60), [monitoredStudents]);
  const readyList = useMemo(() => monitoredStudents.filter(s => s.isReadyForDefense), [monitoredStudents]);

  const pendingValidationsList = useMemo(() => {
    const list = [];
    monitoredStudents.forEach(s => {
      s.pendingList.forEach(c => {
        list.push({ id: c.id });
      });
    });
    return list;
  }, [monitoredStudents]);

  // 5. Chart 1 Data (Kiri): Distribusi Status Mahasiswa (supports Donut & Bar Chart)
  const statusDonutData = useMemo(() => {
    const total = monitoredStudents.length;
    const readyCount = readyList.length;
    const overdue60Count = overdue60List.length;
    const overdue31to60Count = monitoredStudents.filter(
      s => !s.isReadyForDefense && s.daysInactive !== null && s.daysInactive > 30 && s.daysInactive <= 60
    ).length;
    const activeProgressCount = Math.max(0, total - readyCount - overdue60Count - overdue31to60Count);

    const segments = [
      {
        id: 'eligible',
        label: 'Diterima (Siap Sidang)',
        shortLabel: 'Siap Sidang',
        count: readyCount,
        color: '#10b981',
        barGradient: 'bg-gradient-to-t from-emerald-600 to-emerald-400',
        filter: 'eligible',
        dotClass: 'bg-emerald-500'
      },
      {
        id: 'active',
        label: 'Aktif Progres (<=30h)',
        shortLabel: 'Aktif <=30h',
        count: activeProgressCount,
        color: '#3b82f6',
        barGradient: 'bg-gradient-to-t from-blue-600 to-blue-400',
        filter: 'under_24',
        dotClass: 'bg-blue-500'
      },
      {
        id: 'overdue_30',
        label: 'Inaktif 31–60 Hari',
        shortLabel: 'Inaktif 31-60h',
        count: overdue31to60Count,
        color: '#f59e0b',
        barGradient: 'bg-gradient-to-t from-amber-500 to-amber-400',
        filter: 'overdue_30',
        dotClass: 'bg-amber-500'
      },
      {
        id: 'overdue_60',
        label: '> 60 Hari / Belum Pernah',
        shortLabel: '>60h / Belum',
        count: overdue60Count,
        color: '#e11d48',
        barGradient: 'bg-gradient-to-t from-rose-600 to-rose-400',
        filter: 'overdue_60',
        dotClass: 'bg-rose-600'
      }
    ];

    const radius = 64;
    const circumference = 2 * Math.PI * radius;
    let offsetAccumulator = 0;

    const slices = segments.map(seg => {
      const pct = total > 0 ? seg.count / total : 0;
      const dashLength = total > 0 && seg.count > 0 ? Math.max(2, pct * circumference - 2) : 0;
      const slice = {
        ...seg,
        pct: Math.round(pct * 100),
        dashArray: `${dashLength} ${circumference}`,
        dashOffset: -offsetAccumulator
      };
      offsetAccumulator += pct * circumference;
      return slice;
    });

    const rawMax = Math.max(4, ...slices.map(s => s.count));
    const yMax = Math.ceil(rawMax / 4) * 4;
    const ticks = [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0];

    return { total, slices, radius, yMax, ticks };
  }, [monitoredStudents, readyList.length, overdue60List.length]);

  // 6. Chart 2 Data (Kanan): Aktivitas Bimbingan per Bulan & Tren Aktivitas (6 Bulan Terakhir)
  const monthlyActivityData = useMemo(() => {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const now = new Date();
    const months = [];

    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      months.push({
        key: `${yyyy}-${mm}`,
        label: monthNames[d.getMonth()],
        count: 0,
        countD1: 0,
        countD2: 0
      });
    }

    const advisorByNim = new Map(
      monitoredStudents.map(s => [String(s.student_nim || '').trim(), s])
    );

    myConsultations.forEach(c => {
      const rawDate = c.tanggal || c.created_at || '';
      const monthPrefix = String(rawDate).slice(0, 7);
      const match = months.find(m => m.key === monthPrefix);
      if (match) {
        match.count += 1;
        const sa = advisorByNim.get(String(c.mhs_nim || c.nim || '').trim()) || null;
        if (resolveConsultationAdvisorSlot(c, sa) === 2) {
          match.countD2 += 1;
        } else {
          match.countD1 += 1;
        }
      }
    });

    const maxCount = Math.max(...months.map(m => m.count), 6);
    const totalSixMonths = months.reduce((acc, m) => acc + m.count, 0);
    return { months, maxCount, totalSixMonths };
  }, [myConsultations, monitoredStudents]);

  // SVG Line / Area points for Tren Aktivitas Bimbingan
  const trendPoints = useMemo(() => {
    const data = monthlyActivityData.months;
    const max = Math.max(monthlyActivityData.maxCount, 1);
    const width = 500;
    const height = 160;
    const paddingX = 38;
    const paddingY = 26;
    const stepX = (width - paddingX * 2) / Math.max(data.length - 1, 1);

    const points = data.map((d, idx) => {
      const x = paddingX + idx * stepX;
      const y = height - paddingY - (d.count / max) * (height - paddingY * 2);
      return { x, y, count: d.count, label: d.label, key: d.key };
    });

    const pathD = points.reduce((acc, pt, idx) => {
      return idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`;
    }, '');

    const baseY = height - paddingY;
    const areaD = points.length > 0
      ? `${pathD} L ${points[points.length - 1].x} ${baseY} L ${points[0].x} ${baseY} Z`
      : '';

    return { points, pathD, areaD, width, height, baseY, paddingX };
  }, [monthlyActivityData]);

  const activeSlice = hoveredDonutSlice
    ? statusDonutData.slices.find(s => s.id === hoveredDonutSlice)
    : null;

  const activeMonth = hoveredMonthKey
    ? monthlyActivityData.months.find(m => m.key === hoveredMonthKey)
    : null;

  if (isMobileMode) {
    return (
      <MobileDashboardDosen
        currentUser={currentUser}
        myStudents={myStudents}
        pendingTitles={pendingTitles}
        under24List={under24List}
        overdueList={overdueList}
        overdue60List={overdue60List}
        pendingValidationsList={pendingValidationsList}
        statusDonutData={statusDonutData}
        monthlyActivityData={monthlyActivityData}
        trendPoints={trendPoints}
        minTotalDefense={minTotalDefense}
      />
    );
  }

  return (
    <div className="space-y-6 pb-12 font-sans antialiased text-slate-800">

      {/* ── 1. HEADER BANNER ── */}
      <DosenHeaderBanner
        title={`Halo ${currentUser?.nama || 'Dr. Abdiansah, S.Kom., M.Cs.'} Selamat Datang`}
        subtitle="SISTEM MONITORING TUGAS AKHIR"
      />

      {/* ── 2. TOP METRIC CARDS ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

        {/* Total Mahasiswa */}
        <Link
          href="/dosen/rekap"
          className="bg-white border border-slate-200/90 hover:border-blue-400 rounded-2xl p-5 shadow-2xs space-y-2 cursor-pointer transition-all group block"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 group-hover:text-blue-700 transition-colors">
              Mahasiswa Bimbingan
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            {myStudents.length} <span className="text-xs font-normal text-slate-500">Mahasiswa</span>
          </div>
          <p className="text-xs text-slate-500 font-normal">Aktif dibimbing semester ini</p>
        </Link>

        {/* Belum Mencapai Target */}
        <Link
          href="/dosen/rekap?filter=under_24"
          className="bg-white border border-slate-200/90 hover:border-amber-400 rounded-2xl p-5 shadow-2xs space-y-2 cursor-pointer transition-all group block"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 group-hover:text-amber-700 transition-colors">
              Belum {minTotalDefense}x Bimbingan
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-amber-600 tracking-tight">
            {under24List.length} <span className="text-xs font-normal text-slate-500">Mahasiswa</span>
          </div>
          <p className="text-xs text-amber-700/80 font-normal">Belum memenuhi target kelulusan</p>
        </Link>

        {/* Tanpa Bimbingan > 30 Hari */}
        <Link
          href="/dosen/rekap?filter=overdue_30"
          className="bg-white border border-slate-200/90 hover:border-rose-400 rounded-2xl p-5 shadow-2xs space-y-2 cursor-pointer transition-all group block"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 group-hover:text-rose-700 transition-colors">
              Tanpa Bimbingan &gt; 30 Hari
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-rose-600 tracking-tight">
            {overdueList.length} <span className="text-xs font-normal text-slate-500">Mahasiswa</span>
          </div>
          <p className="text-xs text-rose-700/80 font-normal">Perlu perhatian khusus dan reminder</p>
        </Link>

        {/* Lebih 60 Hari */}
        <Link
          href="/dosen/rekap?filter=overdue_60"
          className="bg-white border border-slate-200/90 hover:border-rose-400 rounded-2xl p-5 shadow-2xs space-y-2 cursor-pointer transition-all group block"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 group-hover:text-rose-700 transition-colors">
              Lebih 60 Hari
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-rose-600 tracking-tight">
            {overdue60List.length} <span className="text-xs font-normal text-slate-500">Mahasiswa</span>
          </div>
          <p className="text-xs text-rose-700/80 font-normal">Inaktif kritis &gt; 2 bulan</p>
        </Link>

      </div>

      {/* ── 3. DUA DIAGRAM UTAMA DENGAN FILTER DROPDOWN 2 OPSI MASING-MASING ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">

        {/* ── DIAGRAM 1 (KIRI): DISTRIBUSI STATUS MAHASISWA (DONUT vs BATANG) ── */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                {statusChartType === 'donut' ? (
                  <PieChart className="w-4 h-4 text-rose-600 shrink-0" />
                ) : (
                  <BarChart3 className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>Distribusi Status Mahasiswa</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-normal">
                Proporsi kelayakan sidang dan keaktifan bimbingan mahasiswa.
              </p>
            </div>

            <FilterDropdown
              value={statusChartType}
              onChange={setStatusChartType}
              align="right"
              accentColor="blue"
              label="Grafik"
              icon={statusChartType === 'donut' ? PieChart : BarChart3}
              options={[
                { value: 'donut', label: 'Donut Chart', icon: <PieChart className="w-3.5 h-3.5" /> },
                { value: 'bar', label: 'Diagram Batang', icon: <BarChart3 className="w-3.5 h-3.5" /> }
              ]}
            />
          </div>

          {statusChartType === 'donut' ? (
            <div className="relative flex items-center justify-center py-4 my-auto">
              <svg
                viewBox="0 0 200 200"
                className="w-44 h-44 sm:w-48 sm:h-48 transform -rotate-90 drop-shadow-xs"
              >
                <circle
                  cx="100"
                  cy="100"
                  r={statusDonutData.radius}
                  fill="transparent"
                  stroke="#f1f5f9"
                  strokeWidth="30"
                />
                {statusDonutData.slices.map(slice => (
                  slice.count > 0 ? (
                    <circle
                      key={slice.id}
                      cx="100"
                      cy="100"
                      r={statusDonutData.radius}
                      fill="transparent"
                      stroke={slice.color}
                      strokeWidth={hoveredDonutSlice === slice.id ? '34' : '30'}
                      strokeDasharray={slice.dashArray}
                      strokeDashoffset={slice.dashOffset}
                      className="transition-all duration-300 cursor-pointer"
                      onMouseEnter={() => setHoveredDonutSlice(slice.id)}
                      onMouseLeave={() => setHoveredDonutSlice(null)}
                      onClick={() => router.visit(`/dosen/rekap?filter=${slice.filter}`)}
                    />
                  ) : null
                ))}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-8">
                <span className="text-3xl font-bold text-slate-900 tracking-tight leading-none">
                  {activeSlice ? activeSlice.count : statusDonutData.total}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mt-1">
                  {activeSlice ? `${activeSlice.pct}%` : 'Mahasiswa'}
                </span>
                <span className="text-[11px] font-semibold text-slate-700 mt-0.5 line-clamp-2">
                  {activeSlice ? activeSlice.label : 'Total Bimbingan'}
                </span>
              </div>
            </div>
          ) : (
            <div className="pt-4 pb-1 my-auto space-y-2">
              <div className="relative h-44">
                <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                  {statusDonutData.ticks.map((val, idx) => (
                    <div
                      key={`st-tick-${idx}`}
                      className={`flex items-center w-full border-b ${
                        idx === statusDonutData.ticks.length - 1 ? 'border-slate-200' : 'border-slate-100 border-dashed'
                      }`}
                    >
                      <span className="w-6 text-[10px] font-mono text-slate-400 bg-white pr-1 -mb-1.5 leading-none">
                        {val}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="absolute inset-0 pl-7 flex items-end justify-around gap-4">
                  {statusDonutData.slices.map(slice => {
                    const heightPct = slice.count > 0
                      ? Math.max(6, Math.round((slice.count / statusDonutData.yMax) * 100))
                      : 0;
                    return (
                      <Link
                        key={`st-bar-${slice.id}`}
                        href={`/dosen/rekap?filter=${slice.filter}`}
                        className="flex-1 max-w-[64px] h-full flex items-end justify-center group"
                        title={`${slice.label}: ${slice.count} mhs (${slice.pct}%)`}
                      >
                        <div
                          className={`relative w-10 sm:w-12 rounded-t-lg transition-all duration-500 shadow-2xs ${
                            slice.count > 0 ? slice.barGradient : 'h-0.5 bg-slate-200'
                          }`}
                          style={slice.count > 0 ? { height: `${heightPct}%` } : undefined}
                        >
                          <span className={`absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-bold font-mono whitespace-nowrap ${
                            slice.count > 0 ? 'text-slate-800' : 'text-slate-400'
                          }`}>
                            {slice.count}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="pl-7 flex items-start justify-around gap-4 pt-1">
                {statusDonutData.slices.map(slice => (
                  <div key={`st-lbl-${slice.id}`} className="flex-1 text-center min-w-0">
                    <div className="text-[11px] font-semibold text-slate-700 truncate">{slice.shortLabel}</div>
                    <div className="text-[10px] font-mono text-slate-400">{slice.pct}%</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Clickable Chart Legend */}
          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-100">
            {statusDonutData.slices.map(slice => (
              <Link
                key={slice.id}
                href={`/dosen/rekap?filter=${slice.filter}`}
                onMouseEnter={() => setHoveredDonutSlice(slice.id)}
                onMouseLeave={() => setHoveredDonutSlice(null)}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50/80 hover:bg-slate-100 border border-slate-200/70 transition-colors text-xs"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${slice.dotClass}`} />
                  <span className="text-slate-600 font-medium truncate text-[11px]">{slice.label}</span>
                </span>
                <span className="font-mono font-bold text-slate-900 text-[11px] shrink-0">
                  {slice.count}
                </span>
              </Link>
            ))}
          </div>
        </div>

        {/* ── DIAGRAM 2 (KANAN): AKTIVITAS BIMBINGAN PER BULAN vs TREN AKTIVITAS ── */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                {activityChartType === 'bar' ? (
                  <BarChart3 className="w-4 h-4 text-blue-600 shrink-0" />
                ) : (
                  <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <span>
                  {activityChartType === 'bar'
                    ? 'Aktivitas Bimbingan per Bulan'
                    : 'Tren Aktivitas Bimbingan'}
                </span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-normal">
                {activityChartType === 'bar'
                  ? 'Frekuensi konsultasi mahasiswa bimbingan Anda selama 6 bulan terakhir.'
                  : 'Pergerakan grafik konsultasi tugas akhir selama 6 bulan terakhir.'}
              </p>
            </div>

            <FilterDropdown
              value={activityChartType}
              onChange={setActivityChartType}
              align="right"
              accentColor="blue"
              label="Grafik"
              icon={activityChartType === 'bar' ? BarChart3 : TrendingUp}
              options={[
                { value: 'bar', label: 'Aktivitas per Bulan', icon: <BarChart3 className="w-3.5 h-3.5" /> },
                { value: 'line', label: 'Tren Aktivitas', icon: <TrendingUp className="w-3.5 h-3.5" /> }
              ]}
            />
          </div>

          {activityChartType === 'bar' ? (
            /* Bar Chart Visual (Aktivitas Bimbingan per Bulan) */
            <div className="pt-2 my-auto space-y-3">
              <div className="h-52 flex items-end justify-between gap-3 px-2 border-b border-slate-200 pb-2">
                {monthlyActivityData.months.map(m => {
                  const heightPercent = m.count > 0
                    ? Math.max(12, Math.round((m.count / monthlyActivityData.maxCount) * 100))
                    : 6;
                  return (
                    <div
                      key={m.key}
                      onMouseEnter={() => setHoveredMonthKey(m.key)}
                      onMouseLeave={() => setHoveredMonthKey(null)}
                      className="flex-1 flex flex-col items-center justify-end group cursor-default h-full"
                    >
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity mb-1 px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-semibold shadow-md pointer-events-none text-center whitespace-nowrap">
                        {m.count} Sesi
                      </div>

                      <div className="w-full max-w-[38px] h-full bg-slate-100 rounded-lg overflow-hidden flex flex-col justify-end p-0.5">
                        <div
                          className={`w-full rounded-md transition-all duration-500 flex items-center justify-center shadow-2xs ${
                            m.count > 0 ? 'bg-gradient-to-t from-blue-600 to-indigo-400' : 'bg-slate-200/70'
                          }`}
                          style={{ height: `${heightPercent}%` }}
                        >
                          {m.count > 0 && (
                            <span className="text-[11px] font-medium text-white">{m.count}</span>
                          )}
                        </div>
                      </div>

                      <span className="text-xs font-medium text-slate-600 mt-2 group-hover:text-blue-600 transition-colors">
                        {m.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* SVG Line / Area Curve (Tren Aktivitas Bimbingan) */
            <div className="w-full overflow-x-auto pt-2 my-auto">
              <svg
                viewBox={`0 0 ${trendPoints.width} ${trendPoints.height}`}
                className="w-full h-52 overflow-visible"
              >
                <defs>
                  <linearGradient id="dosenTrendGradientNew" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563eb" stopOpacity="0.25" />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                <line x1={trendPoints.paddingX} y1="26" x2={trendPoints.width - trendPoints.paddingX} y2="26" stroke="#f1f5f9" strokeDasharray="3 3" />
                <line x1={trendPoints.paddingX} y1="78" x2={trendPoints.width - trendPoints.paddingX} y2="78" stroke="#f1f5f9" strokeDasharray="3 3" />
                <line x1={trendPoints.paddingX} y1={trendPoints.baseY} x2={trendPoints.width - trendPoints.paddingX} y2={trendPoints.baseY} stroke="#e2e8f0" />

                {trendPoints.areaD && (
                  <path d={trendPoints.areaD} fill="url(#dosenTrendGradientNew)" />
                )}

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

                {trendPoints.points.map((pt) => (
                  <g
                    key={pt.key}
                    onMouseEnter={() => setHoveredMonthKey(pt.key)}
                    onMouseLeave={() => setHoveredMonthKey(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredMonthKey === pt.key ? '5.5' : '4.5'}
                      fill="#ffffff"
                      stroke="#1d4ed8"
                      strokeWidth="2"
                    />
                    <text
                      x={pt.x}
                      y={pt.y - 9}
                      textAnchor="middle"
                      className="text-[10px] font-bold fill-slate-700 select-none"
                    >
                      {pt.count}
                    </text>
                    <text
                      x={pt.x}
                      y={trendPoints.baseY + 18}
                      textAnchor="middle"
                      className={`text-[10.5px] font-medium select-none ${
                        hoveredMonthKey === pt.key ? 'fill-blue-600' : 'fill-slate-400'
                      }`}
                    >
                      {pt.label}
                    </text>
                    <rect
                      x={pt.x - 24}
                      y={10}
                      width="48"
                      height={trendPoints.height - 10}
                      fill="transparent"
                    />
                  </g>
                ))}
              </svg>
            </div>
          )}

          {/* Bottom Legend & Real-time Summary */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="flex items-center space-x-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
              <span>
                {activeMonth ? (
                  <>
                    <strong className="text-slate-900">{activeMonth.label}: {activeMonth.count} sesi</strong>
                    {' '}(D1: {activeMonth.countD1} &bull; D2: {activeMonth.countD2})
                  </>
                ) : (
                  <>Konsultasi Terlaksana ({monthlyActivityData.totalSixMonths} sesi)</>
                )}
              </span>
            </span>
            <span className="text-[11px] text-slate-400 font-normal">Sinkronisasi Real-Time</span>
          </div>
        </div>

      </div>

    </div>
  );
}
