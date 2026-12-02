import React, { useEffect, useState } from 'react';
import { router } from '@inertiajs/react';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatDefenseScheduleDate, formatDefenseTimeRange } from '../../lib/defenseScheduleUtils.js';
import {
  normalizeSessionRole,
  sanitizeUrlForRole,
  getTabSessionOwner,
  getStoredActiveUser,
  detectTabSessionMismatch
} from '../../lib/sessionIsolation.js';
import { 
  BellRing, 
  GraduationCap, 
  ArrowRight, 
  X, 
  Sparkles, 
  CheckCircle2, 
  Clock,
  BookOpen,
  CalendarDays,
  MessageSquare,
  MapPin
} from 'lucide-react';

export default function RealtimeNotificationToast() {
  const { 
    currentUser, 
    latestRealtimeNotif, 
    activeRealtimeAlert,
    dismissRealtimeNotif, 
    markNotificationAsRead,
    reportSessionConflict
  } = useAuth();

  const [progress, setProgress] = useState(100);
  const [isPaused, setIsPaused] = useState(false);

  // Auto-dismiss countdown timer (10 seconds)
  useEffect(() => {
    if (!latestRealtimeNotif) {
      setProgress(100);
      return;
    }

    setProgress(100);
    const duration = 10000; // 10s
    const stepTime = 100;
    const decrement = (stepTime / duration) * 100;

    const timer = setInterval(() => {
      if (!isPaused) {
        setProgress(prev => {
          if (prev <= decrement) {
            clearInterval(timer);
            dismissRealtimeNotif();
            return 0;
          }
          return prev - decrement;
        });
      }
    }, stepTime);

    return () => clearInterval(timer);
  }, [latestRealtimeNotif, isPaused, dismissRealtimeNotif]);

  // Only show if there is an active realtime notification and no bimbingan alert is occupying the slot
  if (!latestRealtimeNotif || activeRealtimeAlert) return null;

  const notif = latestRealtimeNotif;
  const userRole = normalizeSessionRole(currentUser?.role);
  if (!userRole) return null;

  // Check relevance to active user
  const isMahasiswa = userRole === 'mahasiswa';
  const isDosen = userRole === 'dosen';
  const isKaprodi = userRole === 'kaprodi';
  const isAdmin = userRole === 'admin';

  if (!isMahasiswa && !isDosen && !isKaprodi && !isAdmin) return null;

  // Filter out mismatched roles and ensure user-specific targeting
  if (isMahasiswa) {
    if (notif.recipient_role && notif.recipient_role !== 'mahasiswa') return null;
    const myNim = String(currentUser?.nim || '').trim();
    const targetNim = String(notif.recipient_nim || notif.student_nim || notif.mhs_nim || '').trim();
    if (!myNim || !targetNim || myNim !== targetNim) return null;
  }
  if (isDosen) {
    if (notif.recipient_role && notif.recipient_role !== 'dosen') return null;
    const cleanNip = String(currentUser?.nip || currentUser?.nim || '').trim();
    const cleanNama = (currentUser?.nama || '').toLowerCase().replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '').trim();
    const notifNip = String(notif.recipient_nip || '').trim();
    const notifNama = (notif.dosen_nama || notif.recipient_nama || '').toLowerCase().replace(/dr\.|ir\.|prof\.|s\.kom\.|m\.cs\.|m\.t\.|m\.kom\.|ph\.d\.|st\.|s\.t\./gi, '').trim();

    if (notifNip && cleanNip && notifNip !== cleanNip) return null;
    if (!notifNip && notifNama && cleanNama && !notifNama.includes(cleanNama) && !cleanNama.includes(notifNama)) return null;
    if (!notif.recipient_role && !notifNip && !notifNama) return null;
  }
  if (isKaprodi && notif.recipient_role && notif.recipient_role !== 'kaprodi' && notif.recipient_role !== 'all') return null;
  if (isAdmin && notif.recipient_role && notif.recipient_role !== 'admin' && notif.recipient_role !== 'all') return null;

  // Determine notification type
  const isBimbingan =
    notif.related_type === 'consultation' ||
    notif.related_type === 'bimbingan_status' ||
    notif.related_type === 'bimbingan_masuk';
  const isDefense = notif.related_type === 'defense_schedule' || notif.related_type === 'defense';
  if (isKaprodi && isBimbingan) return null;
  const isThesisTitleForDosen = !isBimbingan && !isDefense && isDosen;

  // Target navigation URL (dikunci sesuai peran pengguna aktif)
  let rawTargetUrl = notif.action_url;
  let fallbackUrl = '/';
  if (isBimbingan) {
    const nim = notif.mhs_nim || notif.recipient_nim || notif.student_nim || '';
    fallbackUrl = isMahasiswa ? '/thesis/consultations' : (nim ? `/dosen/validasi?nim=${nim}` : '/dosen/validasi');
  } else if (isDefense) {
    fallbackUrl = isMahasiswa ? '/dashboard' : (isDosen ? '/dosen/jadwal-sidang' : '/kaprodi/defense-schedules');
  } else if (isThesisTitleForDosen) {
    fallbackUrl = '/dosen/rekap';
  } else {
    fallbackUrl = isKaprodi ? (notif.related_id ? `/kaprodi/titles/${notif.related_id}` : '/kaprodi/titles') : undefined;
  }
  const targetUrl = sanitizeUrlForRole(rawTargetUrl || fallbackUrl, userRole, fallbackUrl);

  const handleReviewNow = () => {
    const tabOwner = getTabSessionOwner();
    const storedUser = getStoredActiveUser();
    const mismatch = detectTabSessionMismatch(tabOwner, storedUser);
    if (mismatch) {
      dismissRealtimeNotif();
      reportSessionConflict?.(mismatch);
      return;
    }
    if (notif.id) {
      markNotificationAsRead(notif.id);
    }
    dismissRealtimeNotif();
    router.visit(targetUrl);
  };

  const handleDismiss = () => {
    if (notif.id) {
      markNotificationAsRead(notif.id);
    }
    dismissRealtimeNotif();
  };

  // Visual metadata
  let bannerHeader = isThesisTitleForDosen ? 'Real-Time Notifikasi Dosen Pembimbing' : 'Real-Time Notifikasi Kaprodi';
  let bannerSub = isThesisTitleForDosen
    ? (notif.related_type === 'thesis_title_revised' ? 'Pembaruan Judul Mahasiswa' : 'Pengajuan Judul Mahasiswa')
    : 'Judul TA Baru Disimpan';
  let studentName = notif.student_name || notif.mhs_nama || 'Mahasiswa';
  let studentNim = notif.student_nim || notif.mhs_nim || '';
  let statusBadge = isThesisTitleForDosen ? 'Mahasiswa Bimbingan Anda' : 'Masuk Tahap Tinjauan Rapat Prodi';
  let actionButtonText = isThesisTitleForDosen ? 'Lihat Judul' : 'Tinjau Judul';
  let IconComponent = GraduationCap;
  let gradientColors = 'from-blue-600 to-indigo-700';

  if (isBimbingan) {
    bannerHeader = 'Real-Time Notifikasi Bimbingan Dosen';
    bannerSub = 'Pengajuan Bimbingan Baru';
    statusBadge = 'Menunggu Validasi Dosen Pembimbing';
    actionButtonText = 'Validasi Bimbingan';
    IconComponent = BookOpen;
    gradientColors = 'from-amber-600 to-orange-700';
  } else if (isDefense) {
    bannerHeader = isMahasiswa ? 'Jadwal Sidang Anda Ditetapkan' : 'Real-Time Penugasan Sidang TA';
    bannerSub = notif.jenis_sidang || 'Penugasan Jadwal Sidang';
    statusBadge = 'Ditetapkan oleh Kaprodi';
    actionButtonText = isMahasiswa ? 'Lihat Jadwal Sidang' : 'Buka Jadwal Sidang';
    IconComponent = CalendarDays;
    gradientColors = 'from-indigo-600 to-violet-700';
  }

  const hasDefenseDetails = isDefense && (notif.tanggal || notif.ruangan || notif.waktu_mulai);

  return (
    <aside
      aria-label="Notifikasi Real-Time"
      className="fixed top-20 left-4 right-4 sm:left-auto sm:right-6 z-50 sm:max-w-md sm:w-full animate-in fade-in slide-in-from-top-4 duration-300 pointer-events-auto shadow-2xl print:hidden"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className="relative rounded-3xl bg-white/95 backdrop-blur-xl border border-slate-200 shadow-[0_20px_50px_rgba(30,58,138,0.2)] overflow-hidden ring-4 ring-indigo-500/10">
        
        {/* Top Header Pill Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-blue-950 px-5 py-3 text-white flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span className="text-[11px] font-extrabold tracking-wider uppercase text-blue-200">
              {bannerHeader}
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <span className="text-[10px] text-blue-200/80 flex items-center space-x-1">
              <Clock className="w-3 h-3 text-blue-300" />
              <span>Baru saja</span>
            </span>
            <button
              onClick={handleDismiss}
              className="p-1 rounded-lg text-blue-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Tutup Notifikasi"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-3.5">
          <div className="flex items-start space-x-3">
            <div className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${gradientColors} text-white flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/20`}>
              <IconComponent className="w-6 h-6" />
            </div>
            
            <div className="min-w-0 flex-1">
              <div className="flex items-center space-x-1.5">
                <span className="text-xs font-bold text-indigo-700 uppercase tracking-wide">
                  {bannerSub}
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
              </div>
              <h4 className="text-sm font-extrabold text-slate-900 truncate">
                {studentName}
              </h4>
              <p className="text-[11px] text-slate-500 font-mono">
                {studentNim ? `NIM: ${studentNim}` : 'Mahasiswa FASILKOM UNSRI'}
              </p>
            </div>
          </div>

          {/* Message / Title Box */}
          {hasDefenseDetails ? (
            <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 text-xs text-slate-800 space-y-1.5">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="text-slate-500">Tanggal:</span>
                <span className="font-bold text-slate-900">{formatDefenseScheduleDate(notif.tanggal)}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="text-slate-500">Waktu:</span>
                <span className="font-bold text-slate-900">{formatDefenseTimeRange(notif.waktu_mulai, notif.waktu_selesai)}</span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="text-slate-500">Ruangan:</span>
                <span className="font-bold text-slate-900">{notif.ruangan || '-'}</span>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-800 leading-relaxed font-medium">
              <p className="italic text-slate-700 line-clamp-3">
                "{notif.message || notif.thesis_title || notif.title}"
              </p>
            </div>
          )}

          {/* Status Note */}
          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
            <div className="flex items-center space-x-1 text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{statusBadge}</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            >
              Nanti Saja
            </button>
            <button
              type="button"
              onClick={handleReviewNow}
              className="w-full px-3.5 py-2 text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl shadow-md shadow-blue-500/20 flex items-center justify-center space-x-1.5 transition-all cursor-pointer group"
            >
              <span>{actionButtonText}</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>
        </div>

        {/* Bottom Auto-Dismiss Progress Bar */}
        <div className="w-full bg-slate-100 h-1">
          <div 
            className="h-1 bg-gradient-to-r from-blue-600 to-indigo-600 transition-all duration-100 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>

      </div>
    </aside>
  );
}
