import React, { useState, useEffect, useRef } from 'react';
import { Link } from '@inertiajs/react';
import { useAuth } from '../context/AuthContext.jsx';
import { useDevice } from '../context/DeviceContext.jsx';
import MobileBerandaView from '../Components/mobile/MobileBerandaView.jsx';
import { buildPublicSystemInfo } from '../lib/publicSystemInfo.js';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

// Photo assets
import diklatImg from '../assets/photo/diklat.jpg';
import fasilkomImg from '../assets/photo/fasilkom.jpg';
import rektoratImg from '../assets/photo/rektorat.jpg';

import {
  GraduationCap,
  ShieldCheck,
  Building2,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  BookOpen,
  FileText,
  Briefcase,
  UserCheck,
  Clock
} from 'lucide-react';

export default function BerandaPage({ publicInfo = null }) {
  const auth = useAuth() || {};
  const { isMobileMode } = useDevice();
  const [activeSlide, setActiveSlide] = useState(0);
  const systemInfo = buildPublicSystemInfo({ publicInfoProp: publicInfo, auth });

  // GSAP Refs
  const heroBgRef = useRef(null);
  const titleTextRef = useRef(null);
  const heroSectionRef = useRef(null);
  const workflowGridRef = useRef(null);
  const featureCardsRef = useRef(null);

  const slides = [
    {
      title: 'SIMONITA FASILKOM UNSRI',
      image: diklatImg
    },
    {
      title: 'Real-Time Similarity Check Engine',
      image: fasilkomImg
    },
    {
      title: 'Peminjaman Ruang Sidang Terpadu',
      image: rektoratImg
    }
  ];

  // GSAP ScrollTrigger Animations
  useEffect(() => {
    const ctx = gsap.context(() => {
      // 1. Hero Section loads immediately on top
      if (heroSectionRef.current) {
        gsap.fromTo(
          heroSectionRef.current,
          { opacity: 0, y: 20, scale: 0.98 },
          { opacity: 1, y: 0, scale: 1, duration: 0.8, ease: 'power3.out' }
        );
      }

      // 2. Workflow Grid Section (animates smoothly on scroll into view)
      if (workflowGridRef.current) {
        gsap.fromTo(
          workflowGridRef.current.children,
          { opacity: 0, y: 25 },
          {
            opacity: 1,
            y: 0,
            duration: 0.7,
            stagger: 0.12,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: workflowGridRef.current,
              start: 'top 88%',
              toggleActions: 'play none none none'
            }
          }
        );
      }

      // 3. Feature Cards Section (animates smoothly on scroll into view)
      if (featureCardsRef.current) {
        gsap.fromTo(
          featureCardsRef.current.children,
          { opacity: 0, y: 25 },
          {
            opacity: 1,
            y: 0,
            duration: 0.7,
            stagger: 0.12,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: featureCardsRef.current,
              start: 'top 88%',
              toggleActions: 'play none none none'
            }
          }
        );
      }
    });

    return () => ctx.revert();
  }, []);

  // Auto carousel slide timer (resets 6s timer whenever activeSlide changes, including manual user clicks!)
  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide(prev => (prev + 1) % slides.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [activeSlide, slides.length]);

  const handleDotClick = (idx) => {
    if (idx !== activeSlide) {
      setActiveSlide(idx);
    }
  };

  if (isMobileMode) {
    return <MobileBerandaView systemInfo={systemInfo} />;
  }

  return (
    <div className="w-full space-y-12 pb-16">

      {/* 100% Full-Width Edge-to-Edge Hero Banner Section */}
      <section ref={heroSectionRef} className="w-full relative h-[420px] sm:h-[480px] flex flex-col items-center justify-center text-center text-white overflow-hidden shadow-md select-none bg-blue-950">

        {/* Multi-layer Unified Slides (Foto + Overlay + Tulisan 1 Paket SIMLAB Style) */}
        {slides.map((slide, idx) => (
          <div
            key={idx}
            className="absolute inset-0 flex flex-col items-center justify-center text-center text-white"
            style={{
              opacity: activeSlide === idx ? 1 : 0,
              zIndex: activeSlide === idx ? 10 : 0,
              transition: 'opacity 1000ms cubic-bezier(0.4, 0, 0.2, 1)',
              pointerEvents: activeSlide === idx ? 'auto' : 'none'
            }}
          >
            {/* Background Image */}
            <div
              className="absolute inset-0 bg-cover bg-center bg-no-repeat"
              style={{ backgroundImage: `url(${slide.image})` }}
            />

            {/* Semi-transparent Blue Theme Overlay */}
            <div className="absolute inset-0 bg-blue-950/75 backdrop-blur-[2px]"></div>

            {/* Centered Title Text (Satu paket dengan foto) */}
            <div className="relative z-10 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto flex flex-col items-center justify-center min-h-[90px] sm:min-h-[110px] pb-10">
              <h1 className="text-2xl sm:text-4xl lg:text-[46px] font-bold tracking-tight text-white max-w-5xl leading-snug drop-shadow-md whitespace-pre-line">
                {slide.title}
              </h1>
            </div>
          </div>
        ))}

        {/* SIMLAB Carousel Dots Indicator (Fixed at Bottom Layer) */}
        <div className="absolute bottom-6 left-0 right-0 z-30 flex items-center justify-center space-x-2.5">
          {slides.map((_, idx) => (
            <button
              key={idx}
              onClick={() => handleDotClick(idx)}
              aria-label={`Lihat slide ${idx + 1}`}
              className={`h-2.5 rounded-full transition-all duration-500 cursor-pointer ${
                activeSlide === idx ? 'w-8 bg-white' : 'w-2.5 bg-white/40 hover:bg-white/70'
              }`}
            />
          ))}
        </div>
      </section>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">

        {/* Workflow Steps Section */}
        <section className="bg-white border border-blue-100 rounded-3xl p-8 sm:p-10 shadow-xs space-y-8">
          <div className="flex flex-col items-center text-center max-w-2xl mx-auto space-y-3">
            <span className="inline-flex items-center text-xs font-bold text-blue-700 uppercase tracking-widest bg-blue-50 px-3.5 py-1 rounded-full border border-blue-200 shadow-2xs">
              Alur Pelayanan Terpadu
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 pt-1">
              Bagaimana SIMONITA Membantu Perjalanan TA Mahasiswa?
            </h2>
            <p className="text-xs text-slate-500">
              4 langkah terintegrasi mulai dari verifikasi judul hingga pelaksanaan sidang tanpa penginputan data ulang.
            </p>
          </div>

          <div ref={workflowGridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-2">

            <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3 text-center relative group hover:border-blue-300 hover:bg-blue-50/30 transition-colors duration-200 flex flex-col items-center hover:-translate-y-1">
              <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white font-bold text-base flex items-center justify-center shadow-md shadow-blue-600/20">
                01
              </div>
              <h3 className="text-sm font-bold text-slate-900">Similarity Check Judul &amp; Abstrak</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Mahasiswa menginput judul dan abstrak. Engine otomatis menganalisis kemiripan real-time terhadap {systemInfo.archiveCount}+ arsip Repositori UNSRI.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3 text-center relative group hover:border-blue-300 hover:bg-blue-50/30 transition-colors duration-200 flex flex-col items-center hover:-translate-y-1">
              <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white font-bold text-base flex items-center justify-center shadow-md shadow-blue-600/20">
                02
              </div>
              <h3 className="text-sm font-bold text-slate-900">Bimbingan &amp; Kartu Digital</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Logbook bimbingan dipantau Pembimbing 1 &amp; 2 (minimal {systemInfo.minPerAdvisor}x per pembimbing / {systemInfo.minTotalSessions} total sesi) hingga ACC layak sidang.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3 text-center relative group hover:border-blue-300 hover:bg-blue-50/30 transition-colors duration-200 flex flex-col items-center hover:-translate-y-1">
              <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white font-bold text-base flex items-center justify-center shadow-md shadow-blue-600/20">
                03
              </div>
              <h3 className="text-sm font-bold text-slate-900">Jadwal Sidang &amp; Ruangan</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Mahasiswa berstatus siap sidang otomatis dimuat ke jadwal Kaprodi bersama pengajuan {systemInfo.roomCount} ruang sidang DIPKOM &amp; Diklat.
              </p>
            </div>

            <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3 text-center relative group hover:border-blue-300 hover:bg-blue-50/30 transition-colors duration-200 flex flex-col items-center hover:-translate-y-1">
              <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white font-bold text-base flex items-center justify-center shadow-md shadow-blue-600/20">
                04
              </div>
              <h3 className="text-sm font-bold text-slate-900">Sidang, Lulusan &amp; Arsip</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Dewan penguji &amp; undangan email terkirim otomatis, kelulusan tersinkron ke Data Lulusan Dosen, dan karya TA dipublikasikan ke Arsip UNSRI.
              </p>
            </div>

          </div>
        </section>

        {/* Feature Highlights Static Cards Grid */}
        <section id="fitur" className="space-y-6">
          <div className="flex flex-col items-center text-center max-w-2xl mx-auto space-y-3">
            <span className="inline-flex items-center text-xs font-bold text-blue-700 uppercase tracking-widest bg-blue-50 px-3.5 py-1 rounded-full border border-blue-200 shadow-2xs">
              Modul & Kapabilitas Platform
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 pt-1">
              Fitur Utama Sistem Monitoring Tugas Akhir (SIMONITA)
            </h2>
            <p className="text-xs text-slate-500">
              Seluruh modul terintegrasi untuk mendukung pengajuan topik, bimbingan, penjadwalan sidang, hingga publikasi Tugas Akhir mahasiswa D3 MI.
            </p>
          </div>

          <div ref={featureCardsRef} className="grid grid-cols-1 md:grid-cols-2 gap-6">

            {/* Card 1: Similarity Engine */}
            <div className="bg-white border border-blue-100 rounded-3xl p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Similarity Check Engine Real-Time</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Mendeteksi kemiripan judul ({systemInfo.engineMeta.titleWeightPercent}%) dan abstrak ({systemInfo.engineMeta.abstractWeightPercent}%) secara real-time terhadap {systemInfo.archiveCount}+ arsip Repositori UNSRI menggunakan {systemInfo.engineMeta.methodsSummary}.
              </p>

              <div className="space-y-2.5 pt-1 text-xs font-medium text-slate-700">
                {systemInfo.thresholdRules.map((rule) => {
                  const Icon = rule.status === 'aman'
                    ? CheckCircle2
                    : rule.status === 'peringatan'
                      ? AlertTriangle
                      : XCircle;
                  const iconColor = rule.status === 'aman'
                    ? 'text-emerald-600'
                    : rule.status === 'peringatan'
                      ? 'text-amber-600'
                      : 'text-rose-600';

                  return (
                    <div key={rule.status} className="flex items-center space-x-2">
                      <Icon className={`w-4 h-4 ${iconColor} shrink-0`} />
                      <span>Threshold {rule.rangeLabel}: {rule.desktopLabel}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Card 2: Room Scheduling */}
            <div className="bg-white border border-blue-100 rounded-3xl p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-11 h-11 rounded-2xl bg-purple-50 border border-purple-200 text-purple-600 flex items-center justify-center">
                <CalendarDays className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Manajemen Ruangan &amp; Jadwal Sidang</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Menampilkan ketersediaan {systemInfo.roomCount} ruang sidang di Gedung DIPKOM &amp; Diklat secara real-time dengan rekomendasi ruangan prioritas Program Studi D3 Manajemen Informatika.
              </p>

              <div className="space-y-2.5 pt-1 text-xs font-medium text-slate-700">
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0" />
                  <span>Rekomendasi Ruangan Otomatis Berbasis Prioritas Prodi</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0" />
                  <span>Validasi Anti-Bentrok Jadwal Ruang 100% Real-Time</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0" />
                  <span>Terintegrasi Dewan Penguji &amp; Data Profil TA Mahasiswa</span>
                </div>
              </div>
            </div>

            {/* Card 3: Auto Jadwal Sidang & Sinkronisasi Lulusan */}
            <div className="bg-white border border-blue-100 rounded-3xl p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
                <GraduationCap className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Auto-Jadwal Sidang &amp; Data Lulusan</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Mahasiswa yang memenuhi syarat minimal bimbingan dan ACC kedua pembimbing otomatis termuat di daftar siap sidang Kaprodi, lengkap dengan notifikasi email dan sinkronisasi data lulusan.
              </p>

              <div className="space-y-2.5 pt-1 text-xs font-medium text-slate-700">
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Auto-Load Siap Sidang ({systemInfo.minPerAdvisor}x P1/P2 + ACC Dospem)</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Undangan Sidang &amp; Dewan Penguji via Notifikasi Email</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Sinkronisasi Status Lulusan &amp; Arsip {systemInfo.archiveCount}+ TA</span>
                </div>
              </div>
            </div>

            {/* Card 4: Manajemen & Logbook Bimbingan Digital */}
            <div className="bg-white border border-blue-100 rounded-3xl p-6 sm:p-7 shadow-xs space-y-4">
              <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center">
                <UserCheck className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Logbook &amp; Kartu Bimbingan Digital</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Pencatatan progres konsultasi mahasiswa dengan Dosen Pembimbing 1 &amp; 2 secara terstruktur, evaluasi status revisi hingga ACC, serta pencetakan Kartu Bimbingan ber-QR verifikasi.
              </p>

              <div className="space-y-2.5 pt-1 text-xs font-medium text-slate-700">
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>Target Terukur: Min. {systemInfo.minPerAdvisor}x P1 &amp; {systemInfo.minPerAdvisor}x P2 ({systemInfo.minTotalSessions} Sesi)</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>Logbook Catatan Revisi Mayor/Minor &amp; Status ACC Resmi</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>Kartu Bimbingan Digital dengan Verifikasi QR Publik</span>
                </div>
              </div>
            </div>

          </div>
        </section>

      </div>

    </div>
  );
}


