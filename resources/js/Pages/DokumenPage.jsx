import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Link } from '@inertiajs/react';
import { useAuth } from '../context/AuthContext.jsx';
import { buildPublicSystemInfo } from '../lib/publicSystemInfo.js';
import gsap from 'gsap';
import { 
  FileText, 
  Search, 
  ArrowLeft, 
  ExternalLink, 
  X, 
  Filter
} from 'lucide-react';

export default function DokumenPage({ publicInfo = null }) {
  const auth = useAuth() || {};
  const systemInfo = buildPublicSystemInfo({ publicInfoProp: publicInfo, auth });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('semua');

  const headerRef = useRef(null);
  const cardsGridRef = useRef(null);

  // GSAP Entrance Animation on mount / load
  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      if (headerRef.current) {
        tl.fromTo(
          headerRef.current,
          { opacity: 0, y: 20 },
          { opacity: 1, y: 0, duration: 0.6 }
        );
      }

      if (cardsGridRef.current) {
        tl.fromTo(
          cardsGridRef.current.children,
          { opacity: 0, y: 25 },
          {
            opacity: 1,
            y: 0,
            duration: 0.6,
            stagger: 0.1,
            clearProps: 'transform,opacity'
          },
          '-=0.3'
        );
      }
    });

    return () => ctx.revert();
  }, []);

  const thresholdSummaryText = systemInfo.thresholdRules
    .map((r) => `${r.rangeLabel} (${r.shortLabel})`)
    .join(', ');

  const coreDocuments = useMemo(() => ([
    {
      id: 1,
      title: 'BUKU PANDUAN PENULISAN TUGAS AKHIR PRODI D3 MANAJEMEN INFORMATIKA',
      description: 'Buku pedoman tata cara penyusunan naskah, struktur bab, aturan format tata letak, dan mekanisme sidang Tugas Akhir mahasiswa D3 MI Fasilkom UNSRI.',
      category: 'Panduan TA',
      prodi: 'D3 Manajemen Informatika',
      fileSize: '3.04 MB',
      updatedAt: 'Terverifikasi 2026',
      fileType: 'PDF',
      isExternalDrive: true,
      gdriveUrl: 'https://drive.google.com/drive/folders/1example-panduan-ta-d3mi?usp=sharing'
    },
    {
      id: 2,
      title: 'SOP PEMINJAMAN RUANG SIDANG & SEMINAR KAMPUS BUKIT',
      description: `Prosedur operasional standar reservasi, validasi anti-bentrok, dan penggunaan ${systemInfo.roomCount} ruang sidang di Gedung DIPKOM dan Diklat Fasilkom UNSRI.`,
      category: 'SOP Sidang & Ruangan',
      prodi: 'Semua Prodi',
      fileSize: '1.18 MB',
      updatedAt: 'Terverifikasi 2026',
      fileType: 'PDF',
      isExternalDrive: true,
      gdriveUrl: 'https://drive.google.com/drive/folders/1example-sop-ruang?usp=sharing'
    },
    {
      id: 3,
      title: 'PANDUAN BIMBINGAN DIGITAL & KARTU BIMBINGAN QR SIMONITA',
      description: `Ketentuan pencatatan logbook bimbingan, status revisi Pembimbing 1 & 2 (minimal ${systemInfo.minPerAdvisor}x per pembimbing / ${systemInfo.minTotalSessions} sesi), dan verifikasi QR Kartu Bimbingan.`,
      category: 'Panduan TA',
      prodi: 'D3 Manajemen Informatika',
      fileSize: '1.85 MB',
      updatedAt: 'Terverifikasi 2026',
      fileType: 'PDF',
      isExternalDrive: true,
      gdriveUrl: 'https://drive.google.com/drive/folders/1example-panduan-bimbingan-qr?usp=sharing'
    },
    {
      id: 4,
      title: 'TEMPLATE FORMAT COVER, ABSTRAK DWIBAHASA & LEMBAR PENGESAHAN TA',
      description: 'File template resmi format baku penulisan sampul depan, lembar persetujuan pembimbing, pengesahan dewan penguji, dan abstrak Indonesia/Inggris.',
      category: 'Template Format',
      prodi: 'D3 Manajemen Informatika',
      fileSize: '850 KB',
      updatedAt: 'Terverifikasi 2026',
      fileType: 'DOCX / PDF',
      isExternalDrive: true,
      gdriveUrl: 'https://drive.google.com/drive/folders/1example-template-ta?usp=sharing'
    },
    {
      id: 5,
      title: 'BUKU PANDUAN SIMILARITY CHECK ENGINE & VERIFIKASI KEBARUAN JUDUL',
      description: `Panduan penggunaan Similarity Engine SIMONITA (${systemInfo.engineMeta.methodsSummary}) terhadap ${systemInfo.archiveCount}+ arsip UNSRI dengan ambang: ${thresholdSummaryText}.`,
      category: 'Panduan TA',
      prodi: 'Semua Prodi',
      fileSize: '1.72 MB',
      updatedAt: 'Terverifikasi 2026',
      fileType: 'PDF',
      isExternalDrive: true,
      gdriveUrl: 'https://drive.google.com/drive/folders/1example-similarity?usp=sharing'
    },
    {
      id: 6,
      title: 'PANDUAN PENJADWALAN SIDANG OTOMATIS & UPLOAD REPOSITORI TA',
      description: `Mekanisme auto-load peserta siap sidang (${systemInfo.minPerAdvisor}x P1/P2 + ACC kedua dospem), undangan email, sinkronisasi Data Lulusan, dan unggah Repositori UNSRI.`,
      category: 'SOP Sidang & Ruangan',
      prodi: 'D3 Manajemen Informatika',
      fileSize: '1.25 MB',
      updatedAt: 'Terverifikasi 2026',
      fileType: 'PDF',
      isExternalDrive: true,
      gdriveUrl: 'https://drive.google.com/drive/folders/1example-sidang-repo?usp=sharing'
    }
  ]), [
    systemInfo.roomCount,
    systemInfo.minPerAdvisor,
    systemInfo.minTotalSessions,
    systemInfo.archiveCount,
    systemInfo.engineMeta.methodsSummary,
    thresholdSummaryText
  ]);

  const allDocuments = useMemo(() => {
    return [...systemInfo.activeUploadedDocuments, ...coreDocuments];
  }, [systemInfo.activeUploadedDocuments, coreDocuments]);

  const categoryOptions = useMemo(() => {
    const categories = new Set(['Panduan TA', 'SOP Sidang & Ruangan', 'Template Format']);
    for (const doc of allDocuments) {
      if (doc?.category) {
        categories.add(doc.category);
      }
    }
    return Array.from(categories);
  }, [allDocuments]);

  // Filtered documents
  const filteredDocuments = useMemo(() => {
    return allDocuments.filter(doc => {
      const matchesSearch = 
        doc.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        doc.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        doc.prodi.toLowerCase().includes(searchQuery.toLowerCase()) ||
        doc.category.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCategory = 
        selectedCategory === 'semua' || 
        doc.category === selectedCategory;

      return matchesSearch && matchesCategory;
    });
  }, [allDocuments, searchQuery, selectedCategory]);

  return (
    <div className="w-full bg-slate-50 min-h-screen pb-16 font-sans">
      
      {/* Header Container */}
      <div ref={headerRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-6">
        
        {/* Top Header Row with Title & Back Button */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6">
          <div>
            <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight">
              Dokumen
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Cari dan akses dokumen resmi yang tersedia untuk umum via Google Drive
            </p>
          </div>

          <Link
            href="/"
            className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs sm:text-sm transition-all border border-slate-200 shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-slate-600" />
            <span>Kembali ke Beranda</span>
          </Link>
        </div>

        {/* Search & Category Filter Card Container */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4 mb-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            
            {/* Search Input Box (8 cols) */}
            <div className="md:col-span-8 space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Cari</label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Cari dokumen..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 text-sm text-slate-900 bg-white transition-all outline-none"
                />
                {searchQuery ? (
                  <button 
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : (
                  <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                )}
              </div>
            </div>

            {/* Category Dropdown (4 cols) */}
            <div className="md:col-span-4 space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Kategori</label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 text-sm text-slate-900 bg-white transition-all outline-none cursor-pointer"
              >
                <option value="semua">Semua Kategori</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

          </div>
        </div>

        {/* Counter Info Text */}
        <div className="text-xs text-slate-500 font-medium pb-4">
          Menampilkan 1-{filteredDocuments.length} dari {filteredDocuments.length} dokumen
        </div>

        {/* Documents Cards Grid (2 Columns matching SIMLAB screenshot) */}
        {filteredDocuments.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center space-y-3">
            <FileText className="w-12 h-12 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-800">Tidak ada dokumen ditemukan</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Coba kata kunci lain atau ubah filter kategori untuk menemukan dokumen panduan yang Anda cari.
            </p>
            <button
              onClick={() => { setSearchQuery(''); setSelectedCategory('semua'); }}
              className="px-4 py-2 rounded-xl bg-blue-50 text-blue-700 font-bold text-xs hover:bg-blue-100 transition-colors cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div ref={cardsGridRef} className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {filteredDocuments.map((doc) => (
              <a 
                key={doc.id}
                href={doc.gdriveUrl}
                target={doc.isDataDownload ? undefined : '_blank'}
                rel={doc.isDataDownload ? undefined : 'noopener noreferrer'}
                download={doc.isDataDownload ? doc.fileName : undefined}
                title={doc.isDataDownload ? `Unduh ${doc.title}` : `Buka ${doc.title}`}
                className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs hover:shadow-md hover:border-blue-300 hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between space-y-4 group cursor-pointer block text-left"
              >
                
                {/* Upper Content Row */}
                <div className="flex items-start space-x-4">
                  {/* File Icon Badge (Soft Red background) */}
                  <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex flex-col items-center justify-center shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                    <FileText className="w-5 h-5" />
                    <span className="text-[9px] font-extrabold uppercase mt-0.5 tracking-wider">
                      {String(doc.fileType || 'PDF').split('/')[0].trim()}
                    </span>
                  </div>

                  {/* Title & Description */}
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors leading-snug">
                        {doc.title}
                      </h3>
                      <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-blue-600 shrink-0 opacity-0 group-hover:opacity-100 transition-all transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </div>
                    <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">
                      {doc.description}
                    </p>
                  </div>
                </div>

                {/* Category & File Size Pill */}
                <div className="flex items-center space-x-2 pt-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 px-2.5 py-1 rounded-md border border-blue-200">
                    {doc.category}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {doc.fileSize}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-300">•</span>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {doc.prodi}
                  </span>
                </div>

                {/* Card Footer Action Bar */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                  <span>{doc.updatedAt}</span>

                  <div className="inline-flex items-center space-x-1.5 text-blue-600 group-hover:text-blue-700 font-semibold transition-colors">
                    <span>
                      {doc.isDataDownload
                        ? 'Unduh Berkas'
                        : doc.isExternalDrive
                          ? 'Buka di Google Drive'
                          : 'Buka Dokumen'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                </div>

              </a>
            ))}
          </div>
        )}

      </div>

    </div>
  );
}



