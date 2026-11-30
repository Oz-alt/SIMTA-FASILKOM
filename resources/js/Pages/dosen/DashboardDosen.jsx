import React, { useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDevice } from '../../context/DeviceContext.jsx';
import MobileDashboardDosen from '../../Components/mobile/MobileDashboardDosen.jsx';
import { Link, router } from '@inertiajs/react';
import DosenHeaderBanner from '../../Components/common/DosenHeaderBanner.jsx';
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
  const { currentUser, studentAdvisors = [], thesisTitles = [], thesisStages = [], consultations = [], minSessionsRequirement } = useAuth();
  const { isMobileMode } = useDevice();

  const minTotalDefense = minSessionsRequirement?.minTotal || getMinTotalSessionsDefense();
  const minPerAdvisor = minSessionsRequirement?.minPerAdvisor || getMinSessionsPerAdvisor();

  const userNip = currentUser?.nip || currentUser?.nim || '';
  const userNama = currentUser?.nama || '';

  const [hoveredDonutSlice, setHoveredDonutSlice] = useState(null);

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

      let currentStage = 'Penyusunan Proposal';
      if (title?.status === 'disetujui') currentStage = 'Seminar Proposal';
      const stages = (thesisStages || []).filter(s => s.thesis_title_id === title?.id);
      if (stages.length > 0) {
        const semhas = stages.find(s => s.stage_type === 'seminar_hasil');
        const sidang = stages.find(s => s.stage_type === 'sidang_akhir');
        if (sidang?.status === 'disetujui' || sidang?.status === 'selesai') currentStage = 'Sidang Akhir';
        else if (semhas?.status === 'disetujui' || semhas?.status === 'selesai') currentStage = 'Seminar Hasil';
      }

      return {
        ...student,
        thesisTitle: title?.judul || (student.judul_ta && student.judul_ta !== 'Judul Tugas Akhir' && student.judul_ta !== 'Sistem Informasi Tugas Akhir' && !student.judul_ta.includes('Rancang Bangun Sistem Informasi Tugas Akhir') && !student.judul_ta.includes('Peminjaman Ruang') ? student.judul_ta : '-'),
        totalConsultations: studentConsultations.length,
        countPemb1: stats.countPemb1,
        countPemb2: stats.countPemb2,
        progressPercent: stats.progressPercent,
        selfAdvisorRole,
        pendingCount: pendingList.length,
        isPending: pendingList.length > 0,
        pendingList,
        lastDate: inactivity.lastDate,
        lastDateFormatted: inactivity.lastDateFormatted,
        daysInactive: inactivity.daysInactive,
        inactivityLabel: inactivity.label,
        isOverdue,
        isOverdue60,
        isUnder24,
        isReadyForDefense,
        currentStage
      };
    });
  }, [myStudents, myConsultations, consultations, thesisTitles, thesisStages, currentUser, minPerAdvisor, minTotalDefense]);

  const under24List = useMemo(() => monitoredStudents.filter(s => s.isUnder24), [monitoredStudents]);
  const overdueList = useMemo(() => monitoredStudents.filter(s => s.isOverdue), [monitoredStudents]);
  const overdue60List = useMemo(() => monitoredStudents.filter(s => s.isOverdue60), [monitoredStudents]);
  const readyList = useMemo(() => monitoredStudents.filter(s => s.isReadyForDefense), [monitoredStudents]);

  const pendingValidationsList = useMemo(() => {
    const list = [];
    monitoredStudents.forEach(s => {
      s.pendingList.forEach(c => {
        let dateFormatted = '-';
        if (c.tanggal) {
          const parts = c.tanggal.split('-');
          if (parts.length === 3) {
            dateFormatted = `${parts[2]}/${parts[1]}/${parts[0]}`;
          }
        }
        list.push({
          id: c.id,
          studentNim: s.student_nim,
          studentNama: s.student_nama,
          dateFormatted,
          rawDate: c.tanggal || c.created_at || '',
          topic: c.bab_topik || 'Bimbingan Tugas Akhir'
        });
      });
    });
    list.sort((a, b) => new Date(b.rawDate).getTime() - new Date(a.rawDate).getTime());
    return list;
  }, [monitoredStudents]);

  // 5. Donut Chart Data: Mutually exclusive status distribution across all students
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
        count: readyCount,
        color: '#10b981',
        filter: 'eligible',
        dotClass: 'bg-emerald-500'
      },
      {
        id: 'active',
        label: 'Aktif Progres (<=30h)',
        count: activeProgressCount,
        color: '#3b82f6',
        filter: 'under_24',
        dotClass: 'bg-blue-500'
      },
      {
        id: 'overdue_30',
        label: 'Inaktif 31–60 Hari',
        count: overdue31to60Count,
        color: '#f59e0b',
        filter: 'overdue_30',
        dotClass: 'bg-amber-500'
      },
      {
        id: 'overdue_60',
        label: '> 60 Hari / Belum Pernah',
        count: overdue60Count,
        color: '#e11d48',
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

    return { total, slices, radius };
  }, [monitoredStudents, readyList.length, overdue60List.length]);

  // 6. Grouped Bar Chart Data: Evaluasi Bimbingan Dosen 1 vs Dosen 2 breakdown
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
        p1: p1Complete,
        p2: p2Complete,
        p1Pct: Math.round((p1Complete / total) * 100),
        p2Pct: Math.round((p2Complete / total) * 100),
        barP1: 'bg-emerald-500',
        barP2: 'bg-teal-500'
      },
      {
        label: `Tahap Lanjut (${halfThreshold}–${minPerAdvisor - 1} Sesi)`,
        p1: p1Mid,
        p2: p2Mid,
        p1Pct: Math.round((p1Mid / total) * 100),
        p2Pct: Math.round((p2Mid / total) * 100),
        barP1: 'bg-blue-600',
        barP2: 'bg-indigo-500'
      },
      {
        label: `Tahap Awal (1–${Math.max(1, halfThreshold - 1)} Sesi)`,
        p1: p1Early,
        p2: p2Early,
        p1Pct: Math.round((p1Early / total) * 100),
        p2Pct: Math.round((p2Early / total) * 100),
        barP1: 'bg-sky-500',
        barP2: 'bg-violet-500'
      },
      {
        label: 'Belum Bimbingan (0 Sesi)',
        p1: p1Zero,
        p2: p2Zero,
        p1Pct: Math.round((p1Zero / total) * 100),
        p2Pct: Math.round((p2Zero / total) * 100),
        barP1: 'bg-slate-400',
        barP2: 'bg-slate-300'
      }
    ];

    return {
      totalStudents: monitoredStudents.length,
      categories,
      avgP1: monitoredStudents.length > 0
        ? (monitoredStudents.reduce((acc, s) => acc + s.countPemb1, 0) / monitoredStudents.length).toFixed(1)
        : '0.0',
      avgP2: monitoredStudents.length > 0
        ? (monitoredStudents.reduce((acc, s) => acc + s.countPemb2, 0) / monitoredStudents.length).toFixed(1)
        : '0.0'
    };
  }, [monitoredStudents, minPerAdvisor]);

  // 7. Dynamic Monthly Activity Bar Chart Data (last 6 calendar months)
  const monthlyData = useMemo(() => {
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
        disetujui: 0
      });
    }

    myConsultations.forEach(c => {
      const rawDate = c.tanggal || c.created_at || '';
      const monthPrefix = String(rawDate).slice(0, 7);
      const match = months.find(m => m.key === monthPrefix);
      if (match) {
        match.count += 1;
        if (c.status === 'disetujui') match.disetujui += 1;
      }
    });

    const maxCount = Math.max(...months.map(m => m.count), 6);
    return { months, maxCount };
  }, [myConsultations]);

  // 8. Trend points for continuous line curve
  const trendPoints = useMemo(() => {
    const data = monthlyData.months;
    const max = Math.max(monthlyData.maxCount, 1);
    const width = 500;
    const height = 140;
    const paddingX = 40;
    const paddingY = 25;
    const stepX = (width - paddingX * 2) / (data.length - 1);

    const points = data.map((d, idx) => {
      const x = paddingX + idx * stepX;
      const y = height - paddingY - (d.count / max) * (height - paddingY * 2);
      return { x, y, count: d.count, label: d.label };
    });

    const pathD = points.reduce((acc, pt, idx) => {
      return idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`;
    }, '');

    const areaD = points.length > 0
      ? `${pathD} L ${points[points.length - 1].x} ${height - paddingY} L ${points[0].x} ${height - paddingY} Z`
      : '';

    return { points, pathD, areaD, width, height };
  }, [monthlyData]);

  const activeSlice = hoveredDonutSlice
    ? statusDonutData.slices.find(s => s.id === hoveredDonutSlice)
    : null;

  if (isMobileMode) {
    return (
      <MobileDashboardDosen
        currentUser={currentUser}
        myStudents={myStudents}
        monitoredStudents={monitoredStudents}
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

      {/* ── 3. CHARTS OVERVIEW (DISTRIBUSI STATUS & REKAP EVALUASI DOSEN 1 vs DOSEN 2) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">

        {/* ── KIRI: DONUT CHART DISTRIBUSI STATUS ── */}
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                <PieChart className="w-4 h-4 text-rose-600" />
                <span>Distribusi Status Mahasiswa</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-normal">
                Proporsi kelayakan sidang dan keaktifan bimbingan.
              </p>
            </div>
          </div>

          <div className="relative flex items-center justify-center py-5 my-auto">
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

        {/* ── KANAN: CHART EVALUASI BIMBINGAN (DOSEN 1 vs DOSEN 2) ── */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                <BarChart3 className="w-4 h-4 text-indigo-600" />
                <span>Ringkasan Evaluasi Bimbingan (Dosen 1 &amp; Dosen 2)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-normal">
                Sebaran jumlah sesi tervalidasi mahasiswa pada masing-masing pembimbing (target {minPerAdvisor}x per dosen).
              </p>
            </div>
            <Link
              href="/dosen/rekap"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors shrink-0"
            >
              <span>Detail Evaluasi</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Grouped Horizontal Bar Chart */}
          <div className="space-y-4 my-auto">
            {advisorEvalChartData.categories.map(cat => (
              <div key={cat.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">{cat.label}</span>
                  <span className="text-[11px] font-mono text-slate-500">
                    D1: <strong className="text-slate-800">{cat.p1}</strong> mhs ({cat.p1Pct}%) &bull; D2: <strong className="text-slate-800">{cat.p2}</strong> mhs ({cat.p2Pct}%)
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-12 text-[10px] font-semibold text-slate-500 shrink-0">Dosen 1</span>
                    <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${cat.barP1}`}
                        style={{ width: `${cat.p1 > 0 ? Math.max(cat.p1Pct, 4) : 0}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-12 text-[10px] font-semibold text-slate-500 shrink-0">Dosen 2</span>
                    <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${cat.barP2}`}
                        style={{ width: `${cat.p2 > 0 ? Math.max(cat.p2Pct, 4) : 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Chart Legend & Average Summary */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600" />
                <span>Rata-rata Dosen 1: <strong className="text-slate-900">{advisorEvalChartData.avgP1}</strong> sesi</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500" />
                <span>Rata-rata Dosen 2: <strong className="text-slate-900">{advisorEvalChartData.avgP2}</strong> sesi</span>
              </span>
            </div>
            <span className="text-[11px] text-slate-400">
              {readyList.length} dari {myStudents.length} memenuhi kedua pembimbing
            </span>
          </div>
        </div>

      </div>

      {/* ── 4. CHARTS: AKTIVITAS BIMBINGAN BULANAN & TREN WAKTU ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">

        {/* Aktivitas Bimbingan per Bulan (7 Cols) */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                <BarChart3 className="w-4 h-4 text-blue-600" />
                <span>Aktivitas Bimbingan per Bulan</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed font-normal">
                Frekuensi konsultasi mahasiswa bimbingan Anda selama 6 bulan terakhir.
              </p>
            </div>
          </div>

          {/* Bar Chart Visual */}
          <div className="pt-2 space-y-3">
            <div className="h-44 flex items-end justify-between gap-3 px-2 border-b border-slate-200 pb-2">
              {monthlyData.months.map(m => {
                const heightPercent = m.count > 0 ? Math.max(12, Math.round((m.count / monthlyData.maxCount) * 100)) : 6;
                return (
                  <div key={m.key} className="flex-1 flex flex-col items-center justify-end group cursor-default h-full">
                    <div className="opacity-0 group-hover:opacity-100 transition-opacity mb-1 px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-semibold shadow-md pointer-events-none text-center">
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
            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <span className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded bg-blue-600" />
                <span>Konsultasi Terlaksana</span>
              </span>
              <span className="text-xs text-slate-400 font-normal">Sinkronisasi Real-Time</span>
            </div>
          </div>
        </div>

        {/* Tren Aktivitas Bimbingan Line Chart (5 Cols) */}
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
              <TrendingUp className="w-4 h-4 text-emerald-600" />
              <span>Tren Aktivitas Bimbingan</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed font-normal">
              Pergerakan grafik konsultasi tugas akhir.
            </p>
          </div>

          {/* SVG Line / Area Curve */}
          <div className="w-full overflow-x-auto pt-2">
            <svg
              viewBox={`0 0 ${trendPoints.width} ${trendPoints.height}`}
              className="w-full h-36 max-h-40 overflow-visible"
            >
              <defs>
                <linearGradient id="dosenTrendGradientNew" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563eb" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              <line x1="40" y1="25" x2="460" y2="25" stroke="#f1f5f9" strokeDasharray="3 3" />
              <line x1="40" y1="65" x2="460" y2="65" stroke="#f1f5f9" strokeDasharray="3 3" />
              <line x1="40" y1="115" x2="460" y2="115" stroke="#e2e8f0" />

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

              {trendPoints.points.map((pt, i) => (
                <g key={i}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="4.5"
                    fill="#ffffff"
                    stroke="#1d4ed8"
                    strokeWidth="2"
                  />
                  <text
                    x={pt.x}
                    y={pt.y - 8}
                    textAnchor="middle"
                    className="text-[10px] font-bold fill-slate-700 select-none"
                  >
                    {pt.count}
                  </text>
                  <text
                    x={pt.x}
                    y="132"
                    textAnchor="middle"
                    className="text-[10px] font-medium fill-slate-400 select-none"
                  >
                    {pt.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>

      </div>

    </div>
  );
}
