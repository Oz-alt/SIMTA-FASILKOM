import React, { useState, useMemo } from 'react';
import { Link } from '@inertiajs/react';
import { useAuth } from '../../context/AuthContext.jsx';
import { 
  BookOpen, 
  PlusCircle, 
  CheckCircle2, 
  AlertCircle, 
  Clock, 
  FileText, 
  Download, 
  UserCheck, 
  GraduationCap, 
  FileCheck, 
  MessageSquare, 
  Calendar,
  Edit3,
  Link2,
  ExternalLink,
  Printer,
  Building2,
  Video,
  X,
  AlertTriangle
} from 'lucide-react';
import ModalAjukanBimbingan from '../../Components/common/ModalAjukanBimbingan.jsx';
import ModalEditBimbingan from '../../Components/common/ModalEditBimbingan.jsx';
import BimbinganReminderBanner from '../../Components/common/BimbinganReminderBanner.jsx';
import { calculateBimbinganReminder } from '../../lib/bimbinganReminder.js';
import {
  calculateBimbinganEligibility,
  formatConsultationDecisionLabel,
  isConsultationApproved,
  isConsultationEvaluated
} from '../../lib/consultationUtils.js';

export default function BimbinganTAPage() {
  const { currentUser, consultations, reviewConsultation, minSessionsRequirement } = useAuth();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingConsultation, setEditingConsultation] = useState(null);
  const [toastMsg, setToastMsg] = useState('');
  const [feedbackInput, setFeedbackInput] = useState({});

  const isStudentRole = currentUser?.role === 'mahasiswa';

  // Automatic 2x/month reminder calculation
  const reminderStatus = useMemo(() => {
    return calculateBimbinganReminder(consultations, currentUser?.nim, 2);
  }, [consultations, currentUser?.nim]);

  // Filter consultations based on logged-in user role
  const studentConsultations = useMemo(() => {
    if (!currentUser) return [];

    if (isStudentRole) {
      return consultations
        .filter(c => String(c.mhs_nim).trim() === String(currentUser.nim || '').trim())
        .sort((a, b) => {
          const dateDiff = (b.tanggal || '').localeCompare(a.tanggal || '');
          if (dateDiff !== 0) return dateDiff;

          const createdA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const createdB = b.created_at ? new Date(b.created_at).getTime() : 0;
          if (createdA !== 0 && createdB !== 0 && createdA !== createdB) {
            return createdB - createdA;
          }

          return (b.waktu || '').localeCompare(a.waktu || '');
        });
    }

    // Dosen & Kaprodi: Only see consultations directed to THEM
    const cleanUserNama = (currentUser.nama || '').toLowerCase().replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '').trim();
    const userNip = String(currentUser.nip || '').trim();

    return consultations.filter(c => {
      if (c.dosen_nip && userNip && String(c.dosen_nip).trim() === userNip) {
        return true;
      }
      if (c.dosen_nama && cleanUserNama) {
        const cleanConsNama = c.dosen_nama.toLowerCase().replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '').trim();
        if (cleanConsNama.includes(cleanUserNama) || cleanUserNama.includes(cleanConsNama)) {
          return true;
        }
      }
      return false;
    });
  }, [consultations, currentUser, isStudentRole]);

  // Recap stats: Sesi bimbingan terhitung jika status telah dievaluasi (Revisi Mayor, Minor, atau Diterima).
  // Status 'Menunggu' belum terhitung.
  const bimbinganStats = useMemo(() => {
    return calculateBimbinganEligibility(
      studentConsultations,
      isStudentRole ? (currentUser?.nim || '') : '',
      {
        minPerAdvisor: minSessionsRequirement?.minPerAdvisor,
        minTotal: minSessionsRequirement?.minTotal
      }
    );
  }, [studentConsultations, isStudentRole, currentUser?.nim, minSessionsRequirement]);

  const {
    countPemb1,
    countPemb2,
    totalEvaluated,
    minPerPembimbing: minRequiredPerPembimbing,
    minRequired,
    progressPercent,
    isEligibleForDefense
  } = bimbinganStats;

  const handleFeedbackSubmit = (consId, newStatus) => {
    const notes = feedbackInput[consId] || 'Telah diverifikasi pembimbing.';
    reviewConsultation(consId, newStatus, notes);
    setFeedbackInput(prev => ({ ...prev, [consId]: '' }));
  };

  // Cek sesi bimbingan yang masih berstatus menunggu tanggapan per pembimbing
  const pendingPemb1 = useMemo(() => {
    if (!isStudentRole) return null;
    return studentConsultations.find(c => {
      const isPemb1 = !String(c.pembimbing || '').includes('2');
      const isPendingStatus = c.status === 'menunggu_tanggapan' || c.status === 'menunggu' || c.status === 'menunggu_validasi';
      const hasFeedback = Boolean(c.masukan_dosen && c.masukan_dosen.trim() && !c.masukan_dosen.includes('[Menunggu]'));
      return isPemb1 && isPendingStatus && !hasFeedback;
    });
  }, [studentConsultations, isStudentRole]);

  const pendingPemb2 = useMemo(() => {
    if (!isStudentRole) return null;
    return studentConsultations.find(c => {
      const isPemb2 = String(c.pembimbing || '').includes('2');
      const isPendingStatus = c.status === 'menunggu_tanggapan' || c.status === 'menunggu' || c.status === 'menunggu_validasi';
      const hasFeedback = Boolean(c.masukan_dosen && c.masukan_dosen.trim() && !c.masukan_dosen.includes('[Menunggu]'));
      return isPemb2 && isPendingStatus && !hasFeedback;
    });
  }, [studentConsultations, isStudentRole]);

  // Terkunci total HANYA jika KEDUA pembimbing masih menunggu tanggapan
  const isBothPending = Boolean(pendingPemb1 && pendingPemb2);
  const isAnyPending = Boolean(pendingPemb1 || pendingPemb2);

  return (
    <div className="max-w-7xl mx-auto space-y-6 select-none">
      
      {/* Modal Ajukan Bimbingan (Mahasiswa Only) */}
      {isStudentRole && (
        <ModalAjukanBimbingan 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
        />
      )}

      {/* Modal Edit Catatan Bimbingan (Mahasiswa Only) */}
      {isStudentRole && (
        <ModalEditBimbingan
          isOpen={Boolean(editingConsultation)}
          onClose={() => setEditingConsultation(null)}
          consultation={editingConsultation}
          onSaved={(msg) => {
            setToastMsg(msg);
            setTimeout(() => setToastMsg(''), 4000);
          }}
        />
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-20 right-6 z-50 bg-emerald-600 text-white px-5 py-3 rounded-xl shadow-xl flex items-center space-x-3 animate-bounce">
          <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
          <span className="text-sm font-semibold">{toastMsg}</span>
        </div>
      )}

      {/* Top Banner Header */}
      <div className="bg-gradient-to-r from-blue-950 via-indigo-900 to-slate-900 rounded-2xl p-5 sm:p-8 text-white shadow-lg relative overflow-hidden">
        <div className="relative z-10 max-w-3xl space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center whitespace-nowrap space-x-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold border border-blue-400/30 backdrop-blur-md">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Form Bimbingan &amp; Konsultasi TA Terpadu</span>
            </div>
          </div>
          <h1 className="text-xl sm:text-4xl font-extrabold tracking-tight text-white leading-snug">
            Form Bimbingan Tugas Akhir
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-normal">
            {isStudentRole 
              ? 'Catat riwayat pertemuan konsultasi, unggah berkas draf revisi, dapatkan masukan dosen pembimbing secara real-time, dan pantau kelayakan pendaftaran sidang TA.'
              : 'Tinjau dan validasi catatan konsultasi bimbingan yang diajukan oleh mahasiswa bimbingan Anda.'
            }
          </p>

          {isStudentRole && (
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                href="/thesis/consultations/card"
                className="w-full sm:w-auto justify-center px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/20 backdrop-blur-md transition-all flex items-center space-x-2"
              >
                <Printer className="w-4 h-4 text-blue-300 shrink-0" />
                <span>Kartu Bimbingan Digital</span>
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Rekapitulasi Quick Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 text-xs font-semibold">
        
        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-1">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block leading-snug">Total Terevaluasi</span>
          <div className="text-xl sm:text-2xl font-extrabold text-blue-700">{totalEvaluated} Sesi</div>
          <span className="text-[11px] text-slate-500 block leading-snug">Target {minRequired} sesi (Mayor, Minor, ACC)</span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-1">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block leading-snug">Pembimbing 1</span>
          <div className="text-xl sm:text-2xl font-extrabold text-indigo-700">{countPemb1} / {minRequiredPerPembimbing}</div>
          <span className="text-[11px] text-slate-500 block leading-snug">{countPemb1 >= minRequiredPerPembimbing ? `✓ Target ${minRequiredPerPembimbing}x Terpenuhi` : `Kurang ${minRequiredPerPembimbing - countPemb1} sesi`}</span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-1">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block leading-snug">Pembimbing 2</span>
          <div className="text-xl sm:text-2xl font-extrabold text-purple-700">{countPemb2} / {minRequiredPerPembimbing}</div>
          <span className="text-[11px] text-slate-500 block leading-snug">{countPemb2 >= minRequiredPerPembimbing ? `✓ Target ${minRequiredPerPembimbing}x Terpenuhi` : `Kurang ${minRequiredPerPembimbing - countPemb2} sesi`}</span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider leading-snug">Kelayakan</span>
            <span className="text-[11px] font-bold text-slate-700 shrink-0">{progressPercent}%</span>
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${progressPercent}%` }}></div>
          </div>
          <span className={`text-[10px] font-bold block leading-snug ${isEligibleForDefense ? 'text-emerald-700' : 'text-amber-600'}`}>
            {isEligibleForDefense ? '✓ Layak Daftar Sidang' : `Min. ${minRequired} Sesi (${minRequiredPerPembimbing}x/Dospem)`}
          </span>
        </div>

      </div>

      {/* LOG & RIWAYAT BIMBINGAN SECTION */}
      <div className="space-y-4">
        
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900">
            {isStudentRole ? 'Riwayat Pertemuan Konsultasi' : 'Daftar Pengajuan Bimbingan Mahasiswa'}
          </h2>
          {isStudentRole && (
            isBothPending ? (
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <span className="hidden sm:inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 text-[11px] font-semibold border border-amber-200">
                  <Clock className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                  <span>Sesi Pembimbing 1 &amp; 2 menunggu tanggapan</span>
                </span>
                <button
                  type="button"
                  disabled
                  title="Entry bimbingan dinonaktifkan sementara karena kedua pembimbing (Pembimbing 1 dan 2) masih memiliki sesi yang menunggu respon."
                  className="w-full sm:w-auto justify-center px-4 py-2.5 sm:py-1.5 rounded-xl sm:rounded-lg bg-slate-100 text-slate-400 font-bold text-xs border border-slate-200 cursor-not-allowed flex items-center space-x-1.5 shadow-none select-none"
                >
                  <PlusCircle className="w-4 h-4 text-slate-400" />
                  <span>Tambah Catatan Bimbingan</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                {pendingPemb1 && (
                  <span className="hidden sm:inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-semibold border border-indigo-200" title={`Sesi Pembimbing 1 (${pendingPemb1.dosen_nama}) sedang menunggu tanggapan`}>
                    <Clock className="w-3 h-3 text-indigo-500 animate-pulse" />
                    <span>Pembimbing 1 Menunggu</span>
                  </span>
                )}
                {pendingPemb2 && (
                  <span className="hidden sm:inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 text-[11px] font-semibold border border-purple-200" title={`Sesi Pembimbing 2 (${pendingPemb2.dosen_nama}) sedang menunggu tanggapan`}>
                    <Clock className="w-3 h-3 text-purple-500 animate-pulse" />
                    <span>Pembimbing 2 Menunggu</span>
                  </span>
                )}
                <button
                  onClick={() => setIsModalOpen(true)}
                  className="w-full sm:w-auto justify-center px-4 py-2.5 sm:py-1.5 rounded-xl sm:rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-all flex items-center space-x-1.5 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Tambah Catatan Bimbingan</span>
                </button>
              </div>
            )
          )}
        </div>

        {/* Notifikasi jika ada sesi yang masih berstatus menunggu tanggapan */}
        {isStudentRole && isBothPending && (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50/40 border border-amber-200/90 text-amber-900 text-xs flex items-start space-x-3 shadow-sm animate-in fade-in">
            <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 animate-pulse" />
            <div className="space-y-1.5 leading-relaxed min-w-0">
              <div className="font-bold text-amber-950 flex flex-wrap items-center gap-2">
                <span>Entry Bimbingan Selanjutnya Dinonaktifkan</span>
                <span className="inline-flex items-center whitespace-nowrap text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-900 border border-amber-300">
                  Kedua Pembimbing Menunggu
                </span>
              </div>
              <p className="text-amber-800 text-[11px]">
                Sesi bimbingan untuk <strong>Pembimbing 1 ({pendingPemb1?.dosen_nama})</strong> dan <strong>Pembimbing 2 ({pendingPemb2?.dosen_nama})</strong> masih menunggu respon dosen. Tombol <em>Tambah Catatan Bimbingan</em> akan aktif kembali otomatis setelah salah satu dosen memberikan tanggapan atau evaluasi.
              </p>
            </div>
          </div>
        )}

        {isStudentRole && !isBothPending && (pendingPemb1 || pendingPemb2) && (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-blue-50 to-indigo-50/40 border border-blue-200/80 text-blue-950 text-xs flex items-start space-x-3 shadow-sm animate-in fade-in">
            <Clock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5 animate-pulse" />
            <div className="space-y-1.5 leading-relaxed min-w-0">
              <div className="font-bold text-blue-950 flex flex-wrap items-center gap-2">
                <span>Info: Sesi {pendingPemb1 ? 'Pembimbing 1' : 'Pembimbing 2'} Menunggu Respon</span>
                <span className="inline-flex items-center whitespace-nowrap text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-blue-200/80 text-blue-900 border border-blue-300">
                  {pendingPemb1 ? 'Opsi Pembimbing 2 Tersedia' : 'Opsi Pembimbing 1 Tersedia'}
                </span>
              </div>
              <p className="text-blue-800 text-[11px]">
                {pendingPemb1 ? (
                  <>Sesi bimbingan ke <strong>Pembimbing 1 ({pendingPemb1.dosen_nama})</strong> masih menunggu tanggapan. Anda <strong>tetap dapat mencatat sesi bimbingan untuk Pembimbing 2</strong>.</>
                ) : (
                  <>Sesi bimbingan ke <strong>Pembimbing 2 ({pendingPemb2.dosen_nama})</strong> masih menunggu tanggapan. Anda <strong>tetap dapat mencatat sesi bimbingan untuk Pembimbing 1</strong>.</>
                )}
              </p>
            </div>
          </div>
        )}

        {studentConsultations.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
            <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-800">
              {isStudentRole ? 'Belum Ada Sesi Bimbingan Dicatat' : 'Belum Ada Bimbingan Masuk'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {isStudentRole 
                ? 'Klik tombol "Tambah Catatan Bimbingan" di atas untuk mulai mencatat riwayat konsultasi dan mengunggah berkas revisi Anda.'
                : 'Belum ada catatan konsultasi yang diajukan oleh mahasiswa bimbingan Anda.'
              }
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {studentConsultations.map((item) => (
              <div 
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-3.5 hover:border-blue-200 transition-all"
              >
                {/* Item Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center whitespace-nowrap text-[11px] font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
                        item.pembimbing === 'Pembimbing 1' ? 'bg-indigo-50 text-indigo-800 border-indigo-200' : 'bg-purple-50 text-purple-800 border-purple-200'
                      }`}>
                        {item.pembimbing}
                      </span>
                      <span className={`inline-flex items-center whitespace-nowrap text-[10px] font-bold px-2.5 py-0.5 rounded-full border gap-1 shrink-0 ${
                        item.metode === 'daring'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}>
                        {item.metode === 'daring' ? (
                          <>
                            <Video className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>Daring</span>
                          </>
                        ) : (
                          <>
                            <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>Luring</span>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isStudentRole && item.mhs_nama && (
                        <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                          {item.mhs_nama} ({item.mhs_nim})
                        </span>
                      )}
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">{item.dosen_nama}</h3>
                    </div>
                  </div>

                  <div className="flex flex-col sm:items-end gap-2 text-xs">
                    <span className="text-slate-500 font-medium inline-flex items-center gap-1.5 whitespace-nowrap">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{item.tanggal} &bull; {item.waktu}</span>
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Jenis Revisi Badge */}
                      {item.jenis_revisi && (
                        <span className={`px-2.5 py-0.5 rounded-full font-extrabold text-[10px] inline-flex items-center whitespace-nowrap gap-1 border shrink-0 ${
                          isConsultationApproved(item) ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
                          item.jenis_revisi === 'Minor' ? 'bg-blue-100 text-blue-800 border-blue-300' :
                          item.jenis_revisi === 'Mayor' ? 'bg-rose-100 text-rose-800 border-rose-300' :
                          item.jenis_revisi === 'Menunggu' ? 'bg-amber-100 text-amber-800 border-amber-300' :
                          'bg-rose-100 text-rose-800 border-rose-300'
                        }`}>
                          {isConsultationApproved(item) && <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />}
                          {item.jenis_revisi === 'Minor' && <AlertCircle className="w-3 h-3 text-blue-600 shrink-0" />}
                          {item.jenis_revisi === 'Mayor' && <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />}
                          {item.jenis_revisi === 'Menunggu' && <Clock className="w-3 h-3 text-amber-600 shrink-0" />}
                          {item.jenis_revisi === 'Ditolak' && <X className="w-3 h-3 text-rose-600 shrink-0" />}
                          <span>{isConsultationApproved(item) ? 'Disetujui' : `Revisi: ${item.jenis_revisi}`}</span>
                        </span>
                      )}

                      {/* Status Badge */}
                      {item.status === 'disetujui' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[10px] inline-flex items-center whitespace-nowrap gap-1 shrink-0">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                          <span>Disetujui</span>
                        </span>
                      )}
                      {item.status === 'perlu_revisi' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px] inline-flex items-center whitespace-nowrap gap-1 shrink-0">
                          <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                          <span>Perlu Revisi</span>
                        </span>
                      )}
                      {item.status === 'ditolak' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 font-bold text-[10px] inline-flex items-center whitespace-nowrap gap-1 shrink-0">
                          <X className="w-3 h-3 text-rose-600 shrink-0" />
                          <span>Ditolak</span>
                        </span>
                      )}
                      {item.status === 'menunggu_tanggapan' && (
                        <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[10px] inline-flex items-center whitespace-nowrap gap-1 shrink-0">
                          <Clock className="w-3 h-3 text-blue-600 shrink-0" />
                          <span>Menunggu Tanggapan</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bab & Catatan Mahasiswa */}
                <div className="space-y-2 text-xs">
                    {item.bab_topik && item.bab_topik !== item.catatan_mahasiswa && (
                      <div className="font-bold text-slate-900 text-sm flex items-start gap-2">
                        <BookOpen className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <span className="leading-snug">{item.bab_topik}</span>
                      </div>
                    )}

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-slate-700 leading-relaxed">
                      <span className="font-bold text-slate-900 block mb-1">Catatan Konsultasi &amp; Poin Progres:</span>
                      <p className="break-words">{item.catatan_mahasiswa || item.bab_topik}</p>
                    </div>
                  </div>

                  {/* Masukan Dosen Pembimbing */}
                  {item.masukan_dosen && (
                    <div className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                      isConsultationApproved(item) ? 'bg-emerald-50/70 border-emerald-200' :
                      item.jenis_revisi === 'Minor' ? 'bg-blue-50/70 border-blue-200' :
                      item.jenis_revisi === 'Mayor' ? 'bg-rose-50/70 border-rose-200' :
                      item.jenis_revisi === 'Menunggu' ? 'bg-amber-50/70 border-amber-200' :
                      item.jenis_revisi === 'Ditolak' ? 'bg-rose-50/70 border-rose-200' :
                      'bg-indigo-50/60 border-indigo-100'
                    }`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 flex items-center gap-1.5">
                          <MessageSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                          <span>Masukan / Catatan Dosen Pembimbing:</span>
                        </span>
                        {item.jenis_revisi && (
                          <span className="shrink-0 whitespace-nowrap text-[10px] font-extrabold text-slate-700 bg-white/90 px-2.5 py-0.5 rounded-md border border-slate-200 shadow-sm">
                            Kategori: {formatConsultationDecisionLabel(item.jenis_revisi, item.status)}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-800 leading-relaxed pl-0 sm:pl-5 font-medium break-words">{String(item.masukan_dosen).replace(/^\[(Revisi Mayor|Revisi Minor|Mayor|Minor|Menunggu|Diterima|Disetujui|Ditolak)\]\s*/i, '')}</p>
                    </div>
                  )}

                {/* Link Dokumen Drive & Action Buttons */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
                  <div className="flex items-start sm:items-center gap-2 text-slate-600 min-w-0 flex-1">
                    <Link2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5 sm:mt-0" />
                    <div className="min-w-0 flex-1 leading-snug">
                      <span className="font-semibold text-slate-800 mr-1.5">Tautan Dokumen / Drive:</span>
                      {item.file_revisi_url ? (
                        <a
                          href={item.file_revisi_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:text-blue-800 font-medium underline break-all"
                        >
                          {item.file_revisi_url}
                        </a>
                      ) : (
                        <span className="text-slate-400 italic">Belum ada tautan</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto shrink-0">
                    {/* Tombol Edit Catatan (Khusus Mahasiswa Pemilik Log) */}
                    {isStudentRole && (
                      <button
                        type="button"
                        onClick={() => setEditingConsultation(item)}
                        className="px-3.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-[11px] transition-all flex items-center space-x-1.5 shadow-sm cursor-pointer"
                        title="Ubah Catatan &amp; Tautan Bimbingan"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Catatan</span>
                      </button>
                    )}

                    {/* Tombol Buka Link Drive */}
                    {item.file_revisi_url && (
                      <a
                        href={item.file_revisi_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] transition-all flex items-center space-x-1.5 shadow-sm"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Link Drive</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* PANEL RESPONS DOSEN (Tampil jika Login Sebagai Dosen/Kaprodi dan Status Menunggu Tanggapan) */}
                {!isStudentRole && item.status === 'menunggu_tanggapan' && (
                  <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <span className="font-bold text-slate-800 text-xs block">Form Validasi / Masukan Dosen Pembimbing:</span>
                    <input
                      type="text"
                      placeholder="Tuliskan masukan / catatan revisi dosen di sini..."
                      value={feedbackInput[item.id] || ''}
                      onChange={(e) => setFeedbackInput(prev => ({ ...prev, [item.id]: e.target.value }))}
                      className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white outline-none focus:border-blue-600"
                    />

                    <div className="flex items-center justify-end space-x-2">
                      <button
                        type="button"
                        onClick={() => handleFeedbackSubmit(item.id, 'perlu_revisi')}
                        className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 font-bold text-xs transition-all cursor-pointer"
                      >
                        Minta Revisi
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFeedbackSubmit(item.id, 'disetujui')}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-2xs transition-all cursor-pointer"
                      >
                        Setujui Bimbingan
                      </button>
                    </div>
                  </div>
                )}

              </div>
            ))}
          </div>
        )}

      </div>

    </div>
  );
}
