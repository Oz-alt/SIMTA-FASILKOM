import React, { useEffect, useState } from 'react';
import { Link } from '@inertiajs/react';
import { Mail, ArrowRight, X } from 'lucide-react';
import { getCachedStudentCredential, normalizeNim } from '../../services/studentCredentials.js';

const isUnsriStudentEmail = (val) => /@student\.unsri\.ac\.id$/i.test(String(val || '').trim());

const isPersonalEmailFilled = (val) => {
  const clean = String(val || '').trim();
  return Boolean(clean && clean.includes('@') && !isUnsriStudentEmail(clean));
};

export default function EmailReminderBanner({ currentUser, variant = 'desktop', onStartEdit = null }) {
  const role = String(currentUser?.role || '').toLowerCase();
  const nim = normalizeNim(currentUser?.nim || currentUser?.nip);
  const dismissKey = nim ? `simta_dismiss_email_reminder_${nim}` : '';

  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined' || !dismissKey) return false;
    try {
      return localStorage.getItem(dismissKey) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !dismissKey) {
      setDismissed(false);
      return;
    }
    try {
      setDismissed(localStorage.getItem(dismissKey) === '1');
    } catch {
      setDismissed(false);
    }
  }, [dismissKey]);

  if (!currentUser || role !== 'mahasiswa') return null;
  if (!currentUser.is_profile_completed || currentUser.requires_password_change) return null;

  const cred = nim ? getCachedStudentCredential(nim) : null;
  if (isPersonalEmailFilled(currentUser.email) || isPersonalEmailFilled(cred?.email)) {
    return null;
  }

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    if (typeof window !== 'undefined' && dismissKey) {
      try {
        localStorage.setItem(dismissKey, '1');
      } catch {}
    }
  };

  const isMobile = variant === 'mobile';

  return (
    <div
      className={`rounded-2xl bg-sky-50/90 border border-sky-200 text-sky-950 shadow-2xs ${
        isMobile ? 'p-4' : 'p-4 sm:p-5'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`rounded-xl bg-sky-600 text-white shrink-0 flex items-center justify-center shadow-xs ${
            isMobile ? 'w-9 h-9' : 'p-2.5'
          }`}
        >
          <Mail className={isMobile ? 'w-4 h-4' : 'w-5 h-5'} />
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`font-extrabold text-sky-950 ${isMobile ? 'text-xs' : 'text-sm'}`}>
                Lengkapi Email Aktif Anda (Opsional)
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-300">
                Notifikasi Jadwal
              </span>
            </div>

            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Tutup pengingat email"
              className="p-1 rounded-lg text-sky-700/70 hover:text-sky-950 hover:bg-sky-200/60 transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className={`text-sky-900/85 leading-relaxed ${isMobile ? 'text-[11px]' : 'text-xs'}`}>
            Email aktif pribadi Anda belum tercatat di profil (kata sandi dan akun Anda saat ini tetap aktif dan aman). Tambahkan alamat email pribadi agar notifikasi jadwal seminar/sidang dan pemulihan sandi dapat terkirim dengan lancar.
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {typeof onStartEdit === 'function' ? (
              <button
                type="button"
                onClick={onStartEdit}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
              >
                <span>Isi Email Sekarang</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <Link
                href="/profile?focus=email"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition-all"
              >
                <span>Lengkapi Email</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}

            <button
              type="button"
              onClick={handleDismiss}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-sky-800 hover:bg-sky-100 transition-colors cursor-pointer"
            >
              Nanti Saja
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

