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
  getMinSessionsPerAdvisor
} from '../../lib/consultationUtils.js';
import {
  BarChart3,
  TrendingUp,
  PieChart,
  ArrowRight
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
  const [statusChartType, setStatusChartType] = useState('donut'); // 'donut' | 'bar'
  const [evalChartType, setEvalChartType] = useState('bar'); // 'bar' | 'line'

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

  // 6. Chart 2 Data (Kanan): Ringkasan Evaluasi D1 & D2 (supports Grouped Column & Dual Trend Line)
  const advisorEvalChartData = useMemo(() => {
    const total = monitoredStudents.length || 1;
    const halfThreshold = Math.max(1, Math.floor(minPerAdvisor / 2));

    const p1Complete = monitoredStudents.filter(s => s.countPemb1 >= minPerAdvisor).length;
    const p2Complete = monitoredStudents.filter(s => s.countPemb2 >= minPerAdvisor).length;

    const p1Mid = monitoredStudents.filter(s => s.countPemb1 >= halfThreshold && s.countPemb1 < minPerAdvisor).length;
    const p2Mid = monitoredStudents.filter(s => s.countPemb2 >= halfThreshold && s.countPemb2 < minPerAdvisor).length;

    const p1Early = monitoredStudents.filter(s => s.countPemb1 > 0 && s.countPemb1 < halfThreshold).length;
    const p2Early = monitoredStudents.filter(s => s.countPemb2 > 0 && s.countPemb2 < halfThreshold).length;

    const p1Zero = monitoredStudents.filter(s => s.countPemb1 === 0).length;
    const p2Zero = monitoredStudents.filter(s => s.countPemb2 === 0).length;

    const categories = [
      {
        label: `Memenuhi Target (${minPerAdvisor}+ Sesi)`,
        shortLabel: `Target ${minPerAdvisor}+`,
        subLabel: `${minPerAdvisor}+ Sesi`,
        p1: p1Complete,
        p2: p2Complete,
        p1Pct: Math.round((p1Complete / total) * 100),
        p2Pct: Math.round((p2Complete / total) * 100)
      },
      {
        label: `Tahap Lanjut (${halfThreshold}–${minPerAdvisor - 1} Sesi)`,
        shortLabel: 'Tahap Lanjut',
        subLabel: `${halfThreshold}–${minPerAdvisor - 1} Sesi`,
        p1: p1Mid,
        p2: p2Mid,
        p1Pct: Math.round((p1Mid / total) * 100),
        p2Pct: Math.round((p2Mid / total) * 100)
      },
      {
        label: `Tahap Awal (1–${Math.max(1, halfThreshold - 1)} Sesi)`,
        shortLabel: 'Tahap Awal',
        subLabel: `1–${Math.max(1, halfThreshold - 1)} Sesi`,
        p1: p1Early,
        p2: p2Early,
        p1Pct: Math.round((p1Early / total) * 100),
        p2Pct: Math.round((p2Early / total) * 100)
      },
      {
        label: 'Belum Bimbingan (0 Sesi)',
        shortLabel: 'Belum Mulai',
        subLabel: '0 Sesi',
        p1: p1Zero,
        p2: p2Zero,
        p1Pct: Math.round((p1Zero / total) * 100),
        p2Pct: Math.round((p2Zero / total) * 100)
      }
    ];

    const rawMax = Math.max(4, ...categories.flatMap(c => [c.p1, c.p2]));
    const yMax = Math.ceil(rawMax / 4) * 4;
    const ticks = [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0];

    // SVG Geometry for Dual Line Trend Option
    const svgWidth = 520;
    const svgHeight = 205;
    const padTop = 24;
    const padBottom = 36;
    const padLeft = 32;
    const padRight = 24;
    const plotWidth = svgWidth - padLeft - padRight;
    const plotHeight = svgHeight - padTop - padBottom;
    const slotWidth = plotWidth / categories.length;

    const linePoints = categories.map((cat, idx) => {
      const cx = padLeft + slotWidth * idx + slotWidth / 2;
      const y1 = padTop + plotHeight - (cat.p1 / yMax) * plotHeight;
      const y2 = padTop + plotHeight - (cat.p2 / yMax) * plotHeight;
      return { ...cat, cx, y1, y2 };
    });

    const p1Path = linePoints.reduce((acc, pt, idx) => (idx === 0 ? `M ${pt.cx} ${pt.y1}` : `${acc} L ${pt.cx} ${pt.y1}`), '');
    const p2Path = linePoints.reduce((acc, pt, idx) => (idx === 0 ? `M ${pt.cx} ${pt.y2}` : `${acc} L ${pt.cx} ${pt.y2}`), '');
    const baseY = padTop + plotHeight;
    const p1Area = linePoints.length > 0 ? `${p1Path} L ${linePoints[linePoints.length - 1].cx} ${baseY} L ${linePoints[0].cx} ${baseY} Z` : '';
    const p2Area = linePoints.length > 0 ? `${p2Path} L ${linePoints[linePoints.length - 1].cx} ${baseY} L ${linePoints[0].cx} ${baseY} Z` : '';
    const gridLines = ticks.map(val => ({
      val,
      y: padTop + plotHeight - (val / yMax) * plotHeight
    }));

    return {
      totalStudents: monitoredStudents.length,
      categories,
      yMax,
      ticks,
      lineChart: {
        svgWidth,
        svgHeight,
        padLeft,
        rightEdge: svgWidth - padRight,
        baseY,
        points: linePoints,
        p1Path,
        p2Path,
        p1Area,
        p2Area,
        gridLines
      },
      avgP1: monitoredStudents.length > 0
        ? (monitoredStudents.reduce((acc, s) => acc + s.countPemb1, 0) / monitoredStudents.length).toFixed(1)
        : '0.0',
      avgP2: monitoredStudents.length > 0
        ? (monitoredStudents.reduce((acc, s) => acc + s.countPemb2, 0) / monitoredStudents.length).toFixed(1)
        : '0.0'
    };
  }, [monitoredStudents, minPerAdvisor]);

  const activeSlice = hoveredDonutSlice
    ? statusDonutData.slices.find(s => s.id === hoveredDonutSlice)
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
        advisorEvalChartData={advisorEvalChartData}
        minTotalDefense={minTotalDefense}
        minPerAdvisor={minPerAdvisor}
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
                { value: 'donut', label: 'Donut Chart', icon: PieChart },
                { value: 'bar', label: 'Diagram Batang', icon: BarChart3 }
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

        {/* ── DIAGRAM 2 (KANAN): RINGKASAN EVALUASI D1 & D2 (BATANG VERTIKAL vs GARIS TREN) ── */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                {evalChartType === 'bar' ? (
                  <BarChart3 className="w-4 h-4 text-indigo-600 shrink-0" />
                ) : (
                  <TrendingUp className="w-4 h-4 text-indigo-600 shrink-0" />
                )}
                <span>Ringkasan Evaluasi Bimbingan (D1 &amp; D2)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-normal">
                Perbandingan mahasiswa tiap kategori sesi tervalidasi (target {minPerAdvisor}x per dosen).
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <FilterDropdown
                value={evalChartType}
                onChange={setEvalChartType}
                align="right"
                accentColor="indigo"
                label="Grafik"
                icon={evalChartType === 'bar' ? BarChart3 : TrendingUp}
                options={[
                  { value: 'bar', label: 'Batang Vertikal', icon: BarChart3 },
                  { value: 'line', label: 'Grafik Garis Tren', icon: TrendingUp }
                ]}
              />
              <Link
                href="/dosen/rekap"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors"
                title="Lihat detail di Evaluasi Bimbingan"
              >
                <span>Detail</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Legend & Y-Axis Unit */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 text-[11px]">
                <span className="w-3 h-3 rounded-xs bg-blue-600 shadow-2xs" />
                Dosen 1 (P1)
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 text-[11px]">
                <span className="w-3 h-3 rounded-xs bg-violet-500 shadow-2xs" />
                Dosen 2 (P2)
              </span>
            </div>
            <span className="text-[11px] text-slate-400 font-medium">
              Sumbu Y: Mahasiswa (Total {advisorEvalChartData.totalStudents})
            </span>
          </div>

          {evalChartType === 'bar' ? (
            <div className="pt-2 my-auto space-y-2">
              <div className="relative h-44">
                <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                  {advisorEvalChartData.ticks.map((val, idx) => (
                    <div
                      key={`eval-tick-${idx}`}
                      className={`flex items-center w-full border-b ${
                        idx === advisorEvalChartData.ticks.length - 1 ? 'border-slate-200' : 'border-slate-100 border-dashed'
                      }`}
                    >
                      <span className="w-6 text-[10px] font-mono text-slate-400 bg-white pr-1 -mb-1.5 leading-none">
                        {val}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="absolute inset-0 pl-7 flex items-end justify-around gap-3 sm:gap-4">
                  {advisorEvalChartData.categories.map(cat => {
                    const heightP1 = cat.p1 > 0
                      ? Math.max(6, Math.round((cat.p1 / advisorEvalChartData.yMax) * 100))
                      : 0;
                    const heightP2 = cat.p2 > 0
                      ? Math.max(6, Math.round((cat.p2 / advisorEvalChartData.yMax) * 100))
                      : 0;

                    return (
                      <div
                        key={cat.label}
                        className="flex-1 flex items-end justify-center gap-2 h-full group min-w-[54px]"
                        title={`${cat.label}\n• Dosen 1: ${cat.p1} mhs (${cat.p1Pct}%)\n• Dosen 2: ${cat.p2} mhs (${cat.p2Pct}%)`}
                      >
                        <div className="relative w-6 sm:w-7 h-full flex items-end justify-center">
                          <div
                            className={`relative w-full rounded-t-md transition-all duration-500 shadow-2xs ${
                              cat.p1 > 0
                                ? 'bg-gradient-to-t from-blue-600 to-blue-400 group-hover:from-blue-700 group-hover:to-blue-500'
                                : 'h-0.5 bg-slate-200'
                            }`}
                            style={cat.p1 > 0 ? { height: `${heightP1}%` } : undefined}
                          >
                            <span className={`absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-bold font-mono whitespace-nowrap ${cat.p1 > 0 ? 'text-blue-700' : 'text-slate-400'}`}>
                              {cat.p1}
                            </span>
                          </div>
                        </div>

                        <div className="relative w-6 sm:w-7 h-full flex items-end justify-center">
                          <div
                            className={`relative w-full rounded-t-md transition-all duration-500 shadow-2xs ${
                              cat.p2 > 0
                                ? 'bg-gradient-to-t from-violet-600 to-violet-400 group-hover:from-violet-700 group-hover:to-violet-500'
                                : 'h-0.5 bg-slate-200'
                            }`}
                            style={cat.p2 > 0 ? { height: `${heightP2}%` } : undefined}
                          >
                            <span className={`absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-bold font-mono whitespace-nowrap ${cat.p2 > 0 ? 'text-violet-700' : 'text-slate-400'}`}>
                              {cat.p2}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pl-7 flex items-start justify-around gap-3 sm:gap-4 pt-1">
                {advisorEvalChartData.categories.map(cat => (
                  <div key={`xlabel-${cat.label}`} className="flex-1 text-center min-w-[54px]">
                    <div className="text-[11px] font-semibold text-slate-800 leading-tight truncate">
                      {cat.shortLabel}
                    </div>
                    <div className="text-[10px] text-slate-400 leading-tight truncate">
                      {cat.subLabel}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="w-full overflow-x-auto pt-1 my-auto">
              <svg
                viewBox={`0 0 ${advisorEvalChartData.lineChart.svgWidth} ${advisorEvalChartData.lineChart.svgHeight}`}
                className="w-full h-52 overflow-visible"
              >
                <defs>
                  <linearGradient id="evalP1Area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563eb" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                  </linearGradient>
                  <linearGradient id="evalP2Area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {advisorEvalChartData.lineChart.gridLines.map((gl, idx) => (
                  <g key={`lgrid-${idx}`}>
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
                      className="text-[10px] font-mono fill-slate-400 select-none"
                    >
                      {gl.val}
                    </text>
                  </g>
                ))}

                {advisorEvalChartData.lineChart.p2Area && (
                  <path d={advisorEvalChartData.lineChart.p2Area} fill="url(#evalP2Area)" />
                )}
                {advisorEvalChartData.lineChart.p1Area && (
                  <path d={advisorEvalChartData.lineChart.p1Area} fill="url(#evalP1Area)" />
                )}

                {advisorEvalChartData.lineChart.p2Path && (
                  <path
                    d={advisorEvalChartData.lineChart.p2Path}
                    fill="none"
                    stroke="#8b5cf6"
                    strokeWidth="2.5"
                    strokeDasharray="5 3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {advisorEvalChartData.lineChart.p1Path && (
                  <path
                    d={advisorEvalChartData.lineChart.p1Path}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {advisorEvalChartData.lineChart.points.map(pt => {
                  const isNear = Math.abs(pt.y1 - pt.y2) < 16;
                  return (
                    <g key={`lpt-${pt.shortLabel}`}>
                      <circle cx={pt.cx} cy={pt.y2} r="4.5" fill="#ffffff" stroke="#8b5cf6" strokeWidth="2.2" />
                      <circle cx={pt.cx} cy={pt.y1} r="4.5" fill="#ffffff" stroke="#2563eb" strokeWidth="2.2" />

                      <text
                        x={isNear ? pt.cx - 11 : pt.cx}
                        y={pt.y1 - 9}
                        textAnchor="middle"
                        className="text-[10px] font-bold font-mono fill-blue-700 select-none"
                      >
                        {pt.p1}
                      </text>
                      <text
                        x={isNear ? pt.cx + 11 : pt.cx}
                        y={pt.y2 - 9}
                        textAnchor="middle"
                        className="text-[10px] font-bold font-mono fill-violet-700 select-none"
                      >
                        {pt.p2}
                      </text>

                      <text
                        x={pt.cx}
                        y={advisorEvalChartData.lineChart.baseY + 17}
                        textAnchor="middle"
                        className="text-[11px] font-semibold fill-slate-700 select-none"
                      >
                        {pt.shortLabel}
                      </text>
                      <text
                        x={pt.cx}
                        y={advisorEvalChartData.lineChart.baseY + 30}
                        textAnchor="middle"
                        className="text-[9.5px] fill-slate-400 select-none"
                      >
                        {pt.subLabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Bottom Chart Legend & Average Summary */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex items-center gap-4">
              <span>Rata-rata Dosen 1: <strong className="text-slate-900">{advisorEvalChartData.avgP1}</strong> sesi</span>
              <span>Rata-rata Dosen 2: <strong className="text-slate-900">{advisorEvalChartData.avgP2}</strong> sesi</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {readyList.length} dari {myStudents.length} memenuhi kedua pembimbing
            </span>
          </div>
        </div>

      </div>

    </div>
  );
}
