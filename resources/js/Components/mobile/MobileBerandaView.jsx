import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  CalendarDays,
  UserCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ChevronDown,
  GraduationCap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { buildPublicSystemInfo } from '../../lib/publicSystemInfo.js';
import diklatImg from '../../assets/photo/diklat.jpg';
import fasilkomImg from '../../assets/photo/fasilkom.jpg';
import rektoratImg from '../../assets/photo/rektorat.jpg';

function buildMobileSlides(systemInfo) {
  return [
    {
      title: 'SIMONITA FASILKOM UNSRI',
      desc: `Monitoring bimbingan (min. ${systemInfo.minPerAdvisor}x/pembimbing), cek kemiripan Trigram, dan jadwal sidang otomatis dalam satu portal.`,
      image: diklatImg,
    },
    {
      title: 'Similarity Check Engine',
      desc: `Analisis kemiripan judul & abstrak dwibahasa secara real-time terhadap ${systemInfo.archiveCount}+ arsip Repositori UNSRI.`,
      image: fasilkomImg,
    },
    {
      title: 'Jadwal & Ruang Sidang Terpadu',
      desc: `Auto-load peserta siap sidang, dewan penguji, undangan email, serta ${systemInfo.roomCount} ruang DIPKOM & Diklat anti-bentrok.`,
      image: rektoratImg,
    },
  ];
}

function buildWorkflowSteps(systemInfo) {
  return [
    {
      num: '01',
      title: 'Similarity Check Judul & Abstrak',
      desc: `Masukkan judul dan abstrak. Engine menghitung kemiripan berbasis Trigram & Stemming Dwibahasa terhadap ${systemInfo.archiveCount}+ arsip historis UNSRI.`,
    },
    {
      num: '02',
      title: 'Bimbingan & Kartu Digital',
      desc: `Catat sesi bimbingan dengan Pembimbing 1 & 2 (minimal ${systemInfo.minPerAdvisor}x per pembimbing / ${systemInfo.minTotalSessions} sesi) hingga mendapat ACC layak sidang.`,
    },
    {
      num: '03',
      title: 'Jadwal Sidang Otomatis & Ruang',
      desc: `Mahasiswa yang di-ACC kedua pembimbing otomatis masuk Jadwal Sidang Kaprodi beserta pengajuan ${systemInfo.roomCount} ruang anti-bentrok DIPKOM & Diklat.`,
    },
    {
      num: '04',
      title: 'Sidang, Lulusan & Arsip TA',
      desc: 'Dewan penguji dan notifikasi email terkirim otomatis, status kelulusan tersinkron ke Data Lulusan Dosen, dan karya dipublikasikan ke Arsip UNSRI.',
    },
  ];
}

function buildFeatureCards(systemInfo) {
  return [
    {
      title: 'Similarity Check Engine',
      icon: ShieldCheck,
      color: 'text-emerald-600 bg-emerald-50 border-emerald-200',
      points: systemInfo.thresholdRules.map((rule) => rule.mobilePoint),
    },
    {
      title: 'Manajemen Ruang Sidang',
      icon: CalendarDays,
      color: 'text-purple-600 bg-purple-50 border-purple-200',
      points: [
        `${systemInfo.roomCount} ruang prioritas DIPKOM & Diklat`,
        'Anti-bentrok jadwal 100% real-time',
        'Terhubung Dewan Penguji & profil TA',
      ],
    },
    {
      title: 'Logbook Bimbingan Digital',
      icon: UserCheck,
      color: 'text-indigo-600 bg-indigo-50 border-indigo-200',
      points: [
        `Target min. ${systemInfo.minPerAdvisor}x P1 & ${systemInfo.minPerAdvisor}x P2 (${systemInfo.minTotalSessions} sesi)`,
        'Catatan revisi mayor/minor & status ACC',
        'Kartu bimbingan digital verifikasi QR',
      ],
    },
    {
      title: 'Auto-Sidang, Lulusan & Arsip',
      icon: GraduationCap,
      color: 'text-blue-600 bg-blue-50 border-blue-200',
      points: [
        'Auto-load siap sidang & email undangan',
        'Sinkronisasi otomatis Data Lulusan Dosen',
        `Arsip ${systemInfo.archiveCount}+ TA, SOP & template`,
      ],
    },
  ];
}

export default function MobileBerandaView({ systemInfo: propSystemInfo = null }) {
  const auth = useAuth() || {};
  const systemInfo = propSystemInfo || buildPublicSystemInfo({ auth });
  const slides = useMemo(() => buildMobileSlides(systemInfo), [systemInfo.minPerAdvisor, systemInfo.archiveCount, systemInfo.roomCount]);
  const workflowSteps = useMemo(() => buildWorkflowSteps(systemInfo), [systemInfo.minPerAdvisor, systemInfo.minTotalSessions, systemInfo.archiveCount, systemInfo.roomCount]);
  const featureCards = useMemo(() => buildFeatureCards(systemInfo), [systemInfo.thresholdRules, systemInfo.minPerAdvisor, systemInfo.minTotalSessions, systemInfo.archiveCount, systemInfo.roomCount]);

  const [activeSlide, setActiveSlide] = useState(0);
  const [expandedStep, setExpandedStep] = useState('01');

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % slides.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [slides.length]);

  const currentSlide = slides[activeSlide] || slides[0];

  return (
    <div className="w-full max-w-lg mx-auto px-4 py-4 space-y-5 pb-10">
      {/* App Hero Card */}
      <section className="relative rounded-3xl overflow-hidden shadow-lg bg-blue-950 text-white min-h-[210px] flex flex-col justify-between p-5">
        <div
          className="absolute inset-0 bg-cover bg-center transition-all duration-700"
          style={{ backgroundImage: `url(${currentSlide.image})` }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-blue-950/80 to-blue-900/60" />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <span className="inline-flex items-center whitespace-nowrap gap-1.5 px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[10px] font-bold tracking-wide">
            <GraduationCap className="w-3 h-3 text-amber-300" />
            <span>D3 Manajemen Informatika</span>
          </span>
          <div className="flex items-center gap-1.5">
            {slides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setActiveSlide(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  activeSlide === idx ? 'w-5 bg-white' : 'w-1.5 bg-white/40'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="relative z-10 space-y-2 pt-8">
          <h1 className="text-xl font-extrabold tracking-tight leading-snug">
            {currentSlide.title}
          </h1>
          <p className="text-xs text-slate-200 leading-relaxed">
            {currentSlide.desc}
          </p>
        </div>
      </section>

      {/* Similarity Threshold Quick Legend */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
            Ambang Cek Kemiripan Judul
          </h2>
          <span className="shrink-0 whitespace-nowrap text-[10px] font-bold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full">
            Real-Time
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {systemInfo.thresholdRules.map((rule) => {
            const cardClasses = rule.status === 'aman'
              ? { box: 'bg-emerald-50 border-emerald-200', icon: CheckCircle2, iconColor: 'text-emerald-600', title: 'text-emerald-800', sub: 'text-emerald-700' }
              : rule.status === 'peringatan'
                ? { box: 'bg-amber-50 border-amber-200', icon: AlertTriangle, iconColor: 'text-amber-600', title: 'text-amber-800', sub: 'text-amber-700' }
                : { box: 'bg-rose-50 border-rose-200', icon: XCircle, iconColor: 'text-rose-600', title: 'text-rose-800', sub: 'text-rose-700' };
            const RuleIcon = cardClasses.icon;
            return (
              <div key={rule.status} className={`rounded-xl border p-3 text-center ${cardClasses.box}`}>
                <RuleIcon className={`w-4 h-4 mx-auto mb-1 ${cardClasses.iconColor}`} />
                <div className={`text-xs font-extrabold ${cardClasses.title}`}>{rule.rangeLabel}</div>
                <div className={`text-[11px] font-medium ${cardClasses.sub}`}>{rule.shortLabel}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Vertical Feature Cards */}
      <section className="space-y-2.5">
        <div className="px-0.5">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Fitur Utama Platform
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-2.5">
          {featureCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${card.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 leading-snug">{card.title}</h3>
                </div>
                <ul className="space-y-1.5 pl-12">
                  {card.points.map((pt) => (
                    <li key={pt} className="text-[11px] text-slate-600 flex items-start gap-1.5 leading-snug">
                      <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* Accordion Alur Pelayanan Terpadu */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-blue-600">
            Panduan Ringkas
          </span>
          <h2 className="text-sm font-extrabold text-slate-900 mt-0.5">
            Alur Pelayanan Tugas Akhir
          </h2>
        </div>

        <div className="divide-y divide-slate-100">
          {workflowSteps.map((step) => {
            const open = expandedStep === step.num;
            return (
              <div key={step.num} className="py-3 first:pt-1 last:pb-0">
                <button
                  type="button"
                  onClick={() => setExpandedStep(open ? '' : step.num)}
                  className="w-full flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 h-7 rounded-xl bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      {step.num}
                    </span>
                    <span className="text-xs font-bold text-slate-900 leading-snug">{step.title}</span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      open ? 'rotate-180 text-blue-600' : ''
                    }`}
                  />
                </button>
                {open && (
                  <p className="text-xs text-slate-600 leading-relaxed mt-2 pl-10">
                    {step.desc}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
