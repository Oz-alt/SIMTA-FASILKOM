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
  getMinSessionsPerAdvisor,
  resolveConsultationAdvisorSlot
} from '../../lib/consultationUtils.js';
import {
  BarChart3,
  TrendingUp,
  PieChart,
  ArrowRight,
  Layers,
  CheckCircle2
} from 'lucide-react';

export default function DashboardDosen() {
  const {
    currentUser,
    studentAdvisors = [],
    thesisTitles = [],
    thesisStages = [],
    defenseSchedules = [],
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
  const [bottomRightTab, setBottomRightTab] = useState('stages'); // 'stages' | 'validation'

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
        const sempro = stages.find(s => s.stage_type === 'seminar_proposal');
        const semhas = stages.find(s => s.stage_type === 'seminar_hasil');
        const sidang = stages.find(s => s.stage_type === 'sidang_akhir');
        if (sidang?.status === 'disetujui' || sidang?.status === 'selesai') currentStage = 'Sidang Akhir';
        else if (semhas?.status === 'disetujui' || semhas?.status === 'selesai') currentStage = 'Seminar Hasil';
        else if (sempro?.status === 'disetujui' || sempro?.status === 'selesai') currentStage = 'Seminar Proposal';
      }
      const studentSchedules = (defenseSchedules || []).filter(
        sch => String(sch.mhs_nim || '').trim() === studentNim
      );
      if (studentSchedules.some(sch => /sidang/i.test(String(sch.jenis_sidang || '')))) {
        currentStage = 'Sidang Akhir';
      } else if (
        currentStage !== 'Sidang Akhir' &&
        studentSchedules.some(sch => /hasil/i.test(String(sch.jenis_sidang || '')))
      ) {
        currentStage = 'Seminar Hasil';
      } else if (
        currentStage === 'Penyusunan Proposal' &&
        studentSchedules.some(sch => /proposal/i.test(String(sch.jenis_sidang || '')))
      ) {
        currentStage = 'Seminar Proposal';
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
  }, [myStudents, myConsultations, consultations, thesisTitles, thesisStages, defenseSchedules, currentUser, minPerAdvisor, minTotalDefense]);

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

  // 6. Vertical Grouped Column Chart Data: Evaluasi Bimbingan Dosen 1 vs Dosen 2 breakdown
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
        p2Pct: Math.round((p2Complete / total) * 100),
        barP1: 'bg-emerald-500',
        barP2: 'bg-teal-500'
      },
      {
        label: `Tahap Lanjut (${halfThreshold}–${minPerAdvisor - 1} Sesi)`,
        shortLabel: 'Tahap Lanjut',
        subLabel: `${halfThreshold}–${minPerAdvisor - 1} Sesi`,
        p1: p1Mid,
        p2: p2Mid,
        p1Pct: Math.round((p1Mid / total) * 100),
        p2Pct: Math.round((p2Mid / total) * 100),
        barP1: 'bg-blue-600',
        barP2: 'bg-indigo-500'
      },
      {
        label: `Tahap Awal (1–${Math.max(1, halfThreshold - 1)} Sesi)`,
        shortLabel: 'Tahap Awal',
        subLabel: `1–${Math.max(1, halfThreshold - 1)} Sesi`,
        p1: p1Early,
        p2: p2Early,
        p1Pct: Math.round((p1Early / total) * 100),
        p2Pct: Math.round((p2Early / total) * 100),
        barP1: 'bg-sky-500',
        barP2: 'bg-violet-500'
      },
      {
        label: 'Belum Bimbingan (0 Sesi)',
        shortLabel: 'Belum Mulai',
        subLabel: '0 Sesi',
        p1: p1Zero,
        p2: p2Zero,
        p1Pct: Math.round((p1Zero / total) * 100),
        p2Pct: Math.round((p2Zero / total) * 100),
        barP1: 'bg-slate-400',
        barP2: 'bg-slate-300'
      }
    ];

    const rawMax = Math.max(4, ...categories.flatMap(c => [c.p1, c.p2]));
    const yMax = Math.ceil(rawMax / 4) * 4;
    const ticks = [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0];

    return {
      totalStudents: monitoredStudents.length,
      categories,
      yMax,
      ticks,
      avgP1: monitoredStudents.length > 0
        ? (monitoredStudents.reduce((acc, s) => acc + s.countPemb1, 0) / monitoredStudents.length).toFixed(1)
        : '0.0',
      avgP2: monitoredStudents.length > 0
        ? (monitoredStudents.reduce((acc, s) => acc + s.countPemb2, 0) / monitoredStudents.length).toFixed(1)
        : '0.0'
    };
  }, [monitoredStudents, minPerAdvisor]);

  // 7. Combo Monthly Activity + Trend Data (last 6 calendar months)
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
        countD1: 0,
        countD2: 0,
        disetujui: 0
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
        const slot = resolveConsultationAdvisorSlot(c, sa);
        if (slot === 2) {
          match.countD2 += 1;
        } else {
          match.countD1 += 1;
        }
        const statusLower = String(c.status || '').toLowerCase().trim();
        const jenisLower = String(c.jenis_revisi || '').toLowerCase().trim();
        if (statusLower === 'disetujui' || jenisLower === 'diterima') {
          match.disetujui += 1;
        }
      }
    });

    const rawMax = Math.max(...months.map(m => m.count), 4);
    const yMax = Math.ceil(rawMax / 4) * 4;
    const ticks = [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0];
    return { months, maxCount: yMax, ticks };
  }, [myConsultations, monitoredStudents]);

  // 8. Unified Combo SVG Geometry (aligned Bar + Trend Curve in one coordinate space)
  const comboChart = useMemo(() => {
    const data = monthlyData.months;
    const max = Math.max(monthlyData.maxCount, 1);
    const width = 560;
    const height = 215;
    const padTop = 26;
    const padBottom = 32;
    const padLeft = 32;
    const padRight = 14;
    const plotWidth = width - padLeft - padRight;
    const plotHeight = height - padTop - padBottom;
    const slotWidth = plotWidth / Math.max(data.length, 1);
    const barWidth = 34;

    const bars = data.map((d, idx) => {
      const cx = padLeft + slotWidth * idx + slotWidth / 2;
      const ratio = d.count / max;
      const barHeight = d.count > 0 ? Math.max(10, ratio * plotHeight) : 0;
      const y = padTop + plotHeight - barHeight;
      return {
        ...d,
        cx,
        barX: cx - barWidth / 2,
        barWidth,
        y,
        barHeight
      };
    });

    const pathD = bars.reduce((acc, pt, idx) => {
      return idx === 0 ? `M ${pt.cx} ${pt.y}` : `${acc} L ${pt.cx} ${pt.y}`;
    }, '');

    const baseY = padTop + plotHeight;
    const areaD = bars.length > 0
      ? `${pathD} L ${bars[bars.length - 1].cx} ${baseY} L ${bars[0].cx} ${baseY} Z`
      : '';

    const gridLines = monthlyData.ticks.map(val => ({
      val,
      y: padTop + plotHeight - (val / max) * plotHeight
    }));

    return { bars, pathD, areaD, gridLines, width, height, baseY, padLeft, rightEdge: width - padRight };
  }, [monthlyData]);

  // 9. New Metric Chart A: Pipeline Tahapan Tugas Akhir Mahasiswa
  const stageChartData = useMemo(() => {
    const total = monitoredStudents.length || 1;
    const defs = [
      {
        id: 'sidang',
        label: 'Sidang Akhir / Selesai',
        match: 'Sidang Akhir',
        barClass: 'bg-emerald-500',
        pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      },
      {
        id: 'semhas',
        label: 'Seminar Hasil',
        match: 'Seminar Hasil',
        barClass: 'bg-violet-500',
        pillClass: 'bg-violet-50 text-violet-700 border-violet-200'
      },
      {
        id: 'sempro',
        label: 'Seminar Proposal',
        match: 'Seminar Proposal',
        barClass: 'bg-blue-500',
        pillClass: 'bg-blue-50 text-blue-700 border-blue-200'
      },
      {
        id: 'proposal',
        label: 'Penyusunan Proposal',
        match: 'Penyusunan Proposal',
        barClass: 'bg-slate-400',
        pillClass: 'bg-slate-100 text-slate-700 border-slate-200'
      }
    ];

    return defs.map(def => {
      const count = monitoredStudents.filter(s => s.currentStage === def.match).length;
      return {
        ...def,
        count,
        pct: Math.round((count / total) * 100)
      };
    });
  }, [monitoredStudents]);

  // 10. New Metric Chart B: Komposisi Hasil Validasi Bimbingan
  const validationChartData = useMemo(() => {
    let accepted = 0;
    let minor = 0;
    let major = 0;
    let pending = 0;

    myConsultations.forEach(c => {
      const status = String(c.status || '').toLowerCase().trim();
      const jenis = String(c.jenis_revisi || '').toLowerCase().trim();

      if (status === 'disetujui' || jenis === 'diterima') {
        accepted += 1;
      } else if (jenis === 'mayor') {
        major += 1;
      } else if (jenis === 'minor' || (!jenis && status === 'perlu_revisi')) {
        minor += 1;
      } else {
        pending += 1;
      }
    });

    const total = Math.max(myConsultations.length, 1);
    const items = [
      {
        id: 'accepted',
        label: 'Diterima (ACC)',
        count: accepted,
        pct: Math.round((accepted / total) * 100),
        barClass: 'bg-emerald-500',
        pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      },
      {
        id: 'minor',
        label: 'Revisi Minor',
        count: minor,
        pct: Math.round((minor / total) * 100),
        barClass: 'bg-blue-500',
        pillClass: 'bg-blue-50 text-blue-700 border-blue-200'
      },
      {
        id: 'major',
        label: 'Revisi Mayor',
        count: major,
        pct: Math.round((major / total) * 100),
        barClass: 'bg-rose-500',
        pillClass: 'bg-rose-50 text-rose-700 border-rose-200'
      },
      {
        id: 'pending',
        label: 'Menunggu Tanggapan',
        count: pending,
        pct: Math.round((pending / total) * 100),
        barClass: 'bg-amber-500',
        pillClass: 'bg-amber-50 text-amber-700 border-amber-200'
      }
    ];

    return { totalCount: myConsultations.length, items };
  }, [myConsultations]);

  const activeSlice = hoveredDonutSlice
    ? statusDonutData.slices.find(s => s.id === hoveredDonutSlice)
    : null;

  const activeMonth = hoveredMonthKey
    ? monthlyData.months.find(m => m.key === hoveredMonthKey)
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
        monthlyData={monthlyData}
        stageChartData={stageChartData}
        validationChartData={validationChartData}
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

        {/* ── KANAN: VERTICAL GROUPED COLUMN CHART EVALUASI BIMBINGAN (DOSEN 1 vs DOSEN 2) ── */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                <BarChart3 className="w-4 h-4 text-indigo-600" />
                <span>Ringkasan Evaluasi Bimbingan (Dosen 1 &amp; Dosen 2)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-normal">
                Perbandingan jumlah mahasiswa per kategori sesi tervalidasi pada masing-masing pembimbing (target {minPerAdvisor}x).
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

          {/* Vertical Grouped Column Chart with Y-Axis Gridlines */}
          <div className="pt-2 my-auto space-y-2">
            <div className="relative h-44">
              {/* Horizontal Y-Axis Gridlines */}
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

              {/* Plot Area Columns (100% aligns with 0..yMax gridlines) */}
              <div className="absolute inset-0 pl-7 flex items-end justify-around gap-3 sm:gap-5">
                {advisorEvalChartData.categories.map(cat => {
                  const heightP1 = cat.p1 > 0
                    ? Math.max(5, Math.round((cat.p1 / advisorEvalChartData.yMax) * 100))
                    : 0;
                  const heightP2 = cat.p2 > 0
                    ? Math.max(5, Math.round((cat.p2 / advisorEvalChartData.yMax) * 100))
                    : 0;

                  return (
                    <div
                      key={cat.label}
                      className="flex-1 flex items-end justify-center gap-2 sm:gap-2.5 h-full group min-w-[60px]"
                      title={`${cat.label}\n• Dosen 1: ${cat.p1} mhs (${cat.p1Pct}%)\n• Dosen 2: ${cat.p2} mhs (${cat.p2Pct}%)`}
                    >
                      {/* Dosen 1 Vertical Bar */}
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

                      {/* Dosen 2 Vertical Bar */}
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

            {/* X-Axis Category Labels Below Plot Area */}
            <div className="pl-7 flex items-start justify-around gap-3 sm:gap-5 pt-1">
              {advisorEvalChartData.categories.map(cat => (
                <div key={`xlabel-${cat.label}`} className="flex-1 text-center min-w-[60px]">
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

      {/* ── 4. CHARTS BAWAH: COMBO AKTIVITAS & TREN BULANAN + TAHAPAN TA / HASIL VALIDASI ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">

        {/* Kiri (7 Cols): Gabungan Combo Bar + Line Chart Aktivitas & Tren 6 Bulan */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                <TrendingUp className="w-4 h-4 text-blue-600" />
                <span>Aktivitas &amp; Tren Bimbingan (6 Bulan Terakhir)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed font-normal">
                Kombinasi grafik batang volume konsultasi dan garis tren pergerakan bulanan.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600 font-medium shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-500" />
                Volume Sesi
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-emerald-600 rounded-full" />
                Garis Tren
              </span>
            </div>
          </div>

          {/* Unified Combo Bar + Trend SVG */}
          <div className="w-full overflow-x-auto pt-1 my-auto">
            <svg
              viewBox={`0 0 ${comboChart.width} ${comboChart.height}`}
              className="w-full h-52 overflow-visible"
            >
              <defs>
                <linearGradient id="dosenComboBarGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3b82f6" />
                  <stop offset="100%" stopColor="#6366f1" />
                </linearGradient>
                <linearGradient id="dosenComboAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Y-Axis Gridlines & Labels */}
              {comboChart.gridLines.map((gl, idx) => (
                <g key={`combo-grid-${idx}`}>
                  <line
                    x1={comboChart.padLeft}
                    y1={gl.y}
                    x2={comboChart.rightEdge}
                    y2={gl.y}
                    stroke={idx === comboChart.gridLines.length - 1 ? '#e2e8f0' : '#f1f5f9'}
                    strokeDasharray={idx === comboChart.gridLines.length - 1 ? undefined : '3 3'}
                  />
                  <text
                    x={comboChart.padLeft - 6}
                    y={gl.y + 3}
                    textAnchor="end"
                    className="text-[10px] font-mono fill-slate-400 select-none"
                  >
                    {gl.val}
                  </text>
                </g>
              ))}

              {/* Trend Area Shading */}
              {comboChart.areaD && (
                <path d={comboChart.areaD} fill="url(#dosenComboAreaGrad)" />
              )}

              {/* Monthly Bars */}
              {comboChart.bars.map(bar => (
                <g
                  key={bar.key}
                  onMouseEnter={() => setHoveredMonthKey(bar.key)}
                  onMouseLeave={() => setHoveredMonthKey(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={bar.barX}
                    y={26}
                    width={bar.barWidth}
                    height={comboChart.baseY - 26}
                    rx="6"
                    fill={hoveredMonthKey === bar.key ? '#eef2ff' : '#f8fafc'}
                  />
                  {bar.count > 0 && (
                    <rect
                      x={bar.barX}
                      y={bar.y}
                      width={bar.barWidth}
                      height={bar.barHeight}
                      rx="6"
                      fill="url(#dosenComboBarGrad)"
                      opacity={hoveredMonthKey && hoveredMonthKey !== bar.key ? 0.65 : 0.92}
                    />
                  )}
                </g>
              ))}

              {/* Trend Polyline */}
              {comboChart.pathD && (
                <path
                  d={comboChart.pathD}
                  fill="none"
                  stroke="#059669"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Data Nodes & X-Axis Labels */}
              {comboChart.bars.map(bar => (
                <g
                  key={`node-${bar.key}`}
                  onMouseEnter={() => setHoveredMonthKey(bar.key)}
                  onMouseLeave={() => setHoveredMonthKey(null)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={bar.cx}
                    cy={bar.y}
                    r={hoveredMonthKey === bar.key ? '5.5' : '4'}
                    fill="#ffffff"
                    stroke="#059669"
                    strokeWidth="2.2"
                  />
                  <text
                    x={bar.cx}
                    y={bar.y - 9}
                    textAnchor="middle"
                    className={`text-[10px] font-bold select-none ${
                      bar.count > 0 ? 'fill-slate-800' : 'fill-slate-400'
                    }`}
                  >
                    {bar.count}
                  </text>
                  <text
                    x={bar.cx}
                    y={comboChart.baseY + 18}
                    textAnchor="middle"
                    className={`text-[11px] font-semibold select-none ${
                      hoveredMonthKey === bar.key ? 'fill-blue-700' : 'fill-slate-500'
                    }`}
                  >
                    {bar.label}
                  </text>
                  <rect
                    x={bar.barX - 10}
                    y={20}
                    width={bar.barWidth + 20}
                    height={comboChart.baseY + 16}
                    fill="transparent"
                  />
                </g>
              ))}
            </svg>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
            <span>
              {activeMonth ? (
                <>
                  <strong className="text-slate-900">{activeMonth.label}: {activeMonth.count} sesi</strong>
                  {' '} (D1: {activeMonth.countD1} &bull; D2: {activeMonth.countD2} &bull; ACC: {activeMonth.disetujui})
                </>
              ) : (
                <>Total 6 bulan: <strong className="text-slate-900">{monthlyData.months.reduce((a, b) => a + b.count, 0)}</strong> sesi bimbingan</>
              )}
            </span>
            <span className="text-[11px] text-slate-400 font-normal">Arahkan kursor ke bulan untuk rincian</span>
          </div>
        </div>

        {/* Kanan (5 Cols): Chart Metrik Baru — Tahapan Tugas Akhir & Hasil Validasi */}
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 shadow-2xs flex flex-col justify-between space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center space-x-2 tracking-tight">
                {bottomRightTab === 'stages' ? (
                  <Layers className="w-4 h-4 text-emerald-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-indigo-600" />
                )}
                <span>{bottomRightTab === 'stages' ? 'Sebaran Tahapan Tugas Akhir' : 'Hasil Validasi Bimbingan'}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-normal">
                {bottomRightTab === 'stages'
                  ? 'Posisi progres tahapan TA seluruh mahasiswa bimbingan.'
                  : 'Komposisi status tanggapan sesi bimbingan mahasiswa.'}
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200/80 shrink-0">
              <button
                type="button"
                onClick={() => setBottomRightTab('stages')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                  bottomRightTab === 'stages'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Tahapan TA
              </button>
              <button
                type="button"
                onClick={() => setBottomRightTab('validation')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                  bottomRightTab === 'validation'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Validasi
              </button>
            </div>
          </div>

          {bottomRightTab === 'stages' ? (
            <div className="space-y-4 my-auto">
              {/* Multi-segment Horizontal Pipeline Bar */}
              <div className="space-y-1.5">
                <div className="h-3.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                  {stageChartData.map(item => (
                    item.count > 0 ? (
                      <div
                        key={`seg-${item.id}`}
                        className={`${item.barClass} h-full transition-all duration-500`}
                        style={{ width: `${Math.max(4, item.pct)}%` }}
                        title={`${item.label}: ${item.count} mhs (${item.pct}%)`}
                      />
                    ) : null
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {stageChartData.map(item => (
                  <div key={item.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">{item.label}</span>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold ${item.pillClass}`}>
                        {item.count} mhs ({item.pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${item.barClass}`}
                        style={{ width: `${item.count > 0 ? Math.max(item.pct, 4) : 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4 my-auto">
              {/* Segmented Validation Proportion Bar */}
              <div className="h-3.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                {validationChartData.items.map(item => (
                  item.count > 0 ? (
                    <div
                      key={`vseg-${item.id}`}
                      className={`${item.barClass} h-full transition-all duration-500`}
                      style={{ width: `${Math.max(4, item.pct)}%` }}
                      title={`${item.label}: ${item.count} sesi (${item.pct}%)`}
                    />
                  ) : null
                ))}
              </div>

              <div className="space-y-3">
                {validationChartData.items.map(item => (
                  <div key={item.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">{item.label}</span>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold ${item.pillClass}`}>
                        {item.count} sesi ({item.pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${item.barClass}`}
                        style={{ width: `${item.count > 0 ? Math.max(item.pct, 4) : 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              {bottomRightTab === 'stages'
                ? `${myStudents.length} Mahasiswa Bimbingan`
                : `${validationChartData.totalCount} Total Sesi Konsultasi`}
            </span>
            <Link
              href={bottomRightTab === 'stages' ? '/dosen/mahasiswa' : '/dosen/validasi'}
              className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-semibold"
            >
              <span>{bottomRightTab === 'stages' ? 'Progres Mahasiswa' : 'Antrean Validasi'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

      </div>

    </div>
  );
}
