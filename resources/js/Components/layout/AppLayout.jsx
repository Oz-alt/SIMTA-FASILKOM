import React, { useEffect, useState } from 'react';
import { usePage, router } from '@inertiajs/react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDevice } from '../../context/DeviceContext.jsx';
import Navbar from './Navbar.jsx';
import PublicNavbar from './PublicNavbar.jsx';
import MobilePublicNavbar from './MobilePublicNavbar.jsx';
import Sidebar from './Sidebar.jsx';
import MobileBottomNav from './MobileBottomNav.jsx';
import MobileMenuSheet from './MobileMenuSheet.jsx';
import Footer from './Footer.jsx';
import GlobalPageLoader from '../common/GlobalPageLoader.jsx';
import RealtimeNotificationToast from '../common/RealtimeNotificationToast.jsx';
import RealtimeBimbinganAlert from '../common/RealtimeBimbinganAlert.jsx';
import { WhatsAppNotificationToast } from '../common/StudentWhatsAppLink.jsx';
import {
  clearTabSessionOwner,
  formatRoleLabel,
  getTabSessionOwner,
  detectTabSessionMismatch
} from '../../lib/sessionIsolation.js';

export default function AppLayout({ children }) {
  const { url, props } = usePage();
  const {
    currentUser,
    syncSessionWithServerUser,
    normalizeUserRole,
    sessionConflict,
    clearSessionConflict,
    reportSessionConflict,
    logout
  } = useAuth();
  const { isMobileMode } = useDevice();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const serverSimtaUser = props?.auth?.simtaUser || null;
  const serverBreezeUser = props?.auth?.user || null;

  useEffect(() => {
    syncSessionWithServerUser(serverSimtaUser, serverBreezeUser);
  }, [serverSimtaUser, serverBreezeUser]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [url]);

  // Helper untuk mendeteksi rute publik autentikasi & verifikasi (Guest/Auth)
  const isAuthRoute = (path) => {
    if (!path) return false;
    return (
      path === '/login' ||
      path.startsWith('/login') ||
      path === '/register' ||
      path.startsWith('/register') ||
      path === '/forgot-password' ||
      path.startsWith('/forgot-password') ||
      path === '/reset-password' ||
      path.startsWith('/reset-password') ||
      path.startsWith('/verify')
    );
  };

  const getRoleHomePath = (role) => {
    if (role === 'admin') return '/admin-simta/dashboard';
    if (role === 'kaprodi') return '/kaprodi/dashboard';
    if (role === 'dosen') return '/dosen/dashboard';
    return '/dashboard';
  };

  const rawPath = url || (typeof window !== 'undefined' ? window.location?.pathname : '/') || '/';
  const cleanPath = (rawPath.split('?')[0].split('#')[0].replace(/\/+/g, '/').replace(/\/$/, '') || '/').toLowerCase();
  const isPublicPath = cleanPath === '/' || cleanPath === '/documents' || cleanPath.startsWith('/documents/') || isAuthRoute(cleanPath);
  const isProfileWithBreezeSession = cleanPath === '/profile' && Boolean(serverBreezeUser);

  const effectiveUser = serverSimtaUser || currentUser;
  const role = normalizeUserRole(effectiveUser?.role);
  const isAdminRoute =
    cleanPath === '/admin' ||
    cleanPath.startsWith('/admin/') ||
    cleanPath === '/admin-simta' ||
    cleanPath.startsWith('/admin-simta/') ||
    cleanPath === '/schedule' ||
    cleanPath.startsWith('/schedule/');
  const isKaprodiRoute = cleanPath === '/kaprodi' || cleanPath.startsWith('/kaprodi/');
  const isDosenRoute = cleanPath === '/dosen' || cleanPath.startsWith('/dosen/');
  const isArchiveRoute = cleanPath === '/thesis/archive' || cleanPath.startsWith('/thesis/archive/');
  const isMahasiswaExclusiveRoute =
    cleanPath === '/dashboard' ||
    cleanPath === '/booking' ||
    cleanPath.startsWith('/booking/') ||
    (cleanPath.startsWith('/thesis') && !isArchiveRoute);

  const hasVerifiedServerSession = Boolean(serverSimtaUser) || isProfileWithBreezeSession;
  const isMissingProtectedSession = !isPublicPath && (!hasVerifiedServerSession || (!effectiveUser && !isProfileWithBreezeSession));

  const isUnauthorizedRole = Boolean(
    !isPublicPath &&
    !isMissingProtectedSession &&
    effectiveUser &&
    (
      !role ||
      (isAdminRoute && role !== 'admin') ||
      (isKaprodiRoute && role !== 'kaprodi') ||
      (isDosenRoute && role !== 'dosen') ||
      (isMahasiswaExclusiveRoute && role !== 'mahasiswa') ||
      (isArchiveRoute && !['mahasiswa', 'kaprodi', 'admin'].includes(role))
    )
  );

  const isProfileActivationRequired = Boolean(
    effectiveUser &&
    !isPublicPath &&
    !isMissingProtectedSession &&
    !isUnauthorizedRole &&
    role === 'mahasiswa' &&
    !effectiveUser.is_profile_completed &&
    !cleanPath.startsWith('/profile')
  );

  const isPasswordChangeRequired = Boolean(
    effectiveUser &&
    !isPublicPath &&
    !isMissingProtectedSession &&
    !isUnauthorizedRole &&
    !isProfileActivationRequired &&
    effectiveUser.requires_password_change &&
    !cleanPath.startsWith('/profile')
  );

  useEffect(() => {
    // Abaikan seluruh rute publik (Beranda, Dokumen, Login/Reset/Verify)
    if (isPublicPath) {
      return;
    }

    const tabOwner = getTabSessionOwner();
    const serverMismatch = tabOwner && serverSimtaUser
      ? detectTabSessionMismatch(tabOwner, serverSimtaUser)
      : null;

    if (sessionConflict || serverMismatch) {
      if (serverMismatch && !sessionConflict) {
        reportSessionConflict(serverMismatch);
      }
      return;
    }

    // 1. Wajib login dengan sesi server yang terverifikasi untuk seluruh rute non-publik
    if (isMissingProtectedSession) {
      window.location.href = '/login';
      return;
    }

    // 2. Isolasi ketat rute per Role (cegah akses lintas role via edit URL)
    if (isUnauthorizedRole) {
      router.visit(getRoleHomePath(role), { replace: true });
      return;
    }

    // 3. Kunci aktivasi profil pertama kali login khusus Mahasiswa
    if (isProfileActivationRequired) {
      router.visit('/profile?first_login=true', { replace: true });
      return;
    }

    // 4. Wajib ganti kata sandi sementara (pasca reset password oleh Admin atau akun default)
    if (isPasswordChangeRequired) {
      router.visit('/profile?change_password_required=true', { replace: true });
    }
  }, [currentUser, effectiveUser, role, isPublicPath, isMissingProtectedSession, isUnauthorizedRole, isPasswordChangeRequired, isProfileActivationRequired, cleanPath, sessionConflict, serverSimtaUser]);

  const isHomePage = cleanPath === '/';
  const isDokumenPage = cleanPath === '/documents' || cleanPath.startsWith('/documents/');
  const isAuthPage = isAuthRoute(cleanPath);

  const tabOwnerForRender = typeof window !== 'undefined' && !isPublicPath ? getTabSessionOwner() : null;
  const activeConflict = sessionConflict || (
    tabOwnerForRender && serverSimtaUser
      ? detectTabSessionMismatch(tabOwnerForRender, serverSimtaUser)
      : null
  );

  if (!isPublicPath && activeConflict) {
    const handleResetTabToLogin = async () => {
      clearTabSessionOwner();
      clearSessionConflict();
      try {
        await logout();
      } catch {}
      window.location.href = '/login';
    };

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full bg-white border border-amber-200 rounded-3xl p-6 text-center shadow-lg space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto font-extrabold text-lg">
            !
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-extrabold text-slate-900">Sesi Akun Berubah di Tab Lain</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tab ini aktif sebagai <span className="font-bold text-slate-900">{formatRoleLabel(activeConflict.expectedRole)}</span>, namun sesi browser saat ini berpindah ke <span className="font-bold text-amber-700">{formatRoleLabel(activeConflict.actualRole)}</span>{activeConflict.actualName ? ` (${activeConflict.actualName})` : ''}. Demi keamanan, halaman tidak otomatis dialihkan ke akun lain.
            </p>
            <p className="text-[11px] text-slate-500">
              Gunakan jendela Incognito atau profil browser terpisah jika ingin membuka dua peran secara bersamaan.
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetTabToLogin}
            className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            Kembali ke Halaman Login
          </button>
        </div>
      </div>
    );
  }

  if (isMissingProtectedSession) {
    return <GlobalPageLoader forceVisible label="Mengarahkan ke halaman login..." />;
  }

  // Blokir render halaman secara sinkron sebelum redirect agar halaman role lain tidak pernah bocor/tampil
  if (isUnauthorizedRole) {
    return <GlobalPageLoader forceVisible label="Mengalihkan ke halaman sesuai peran akun..." />;
  }

  if (isProfileActivationRequired || isPasswordChangeRequired) {
    return <GlobalPageLoader forceVisible label="Mengarahkan ke pengaturan profil..." />;
  }

  if (isAuthPage) {
    return (
      <div className="min-h-screen bg-slate-900 font-sans">
        {children}
      </div>
    );
  }

  if (isHomePage) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans overflow-x-hidden">
        {isMobileMode ? <MobilePublicNavbar /> : <PublicNavbar />}
        {/* Full width main container without outer margins for edge-to-edge Hero */}
        <main className="flex-1 w-full overflow-x-hidden">
          {children}
        </main>
        <Footer />
      </div>
    );
  }

  if (isDokumenPage) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans overflow-x-hidden">
        {isMobileMode ? <MobilePublicNavbar /> : <PublicNavbar />}
        <main className={`flex-1 w-full overflow-x-hidden ${isMobileMode ? 'max-w-lg mx-auto px-4 py-4' : ''}`}>
          {children}
        </main>
      </div>
    );
  }

  if (isMobileMode) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col font-sans overflow-x-hidden print:block print:bg-white print:min-h-0 print:overflow-visible">
        <Navbar />
        <RealtimeBimbinganAlert />

        <main className="flex-1 w-full max-w-lg mx-auto px-4 pt-4 pb-24 min-w-0 overflow-x-hidden print:max-w-none print:p-0 print:m-0 print:overflow-visible">
          {children}
        </main>

        <MobileBottomNav isMenuOpen={mobileMenuOpen} onOpenMenu={() => setMobileMenuOpen(true)} />
        <MobileMenuSheet isOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />

        <RealtimeNotificationToast />
        <WhatsAppNotificationToast />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans print:block print:bg-white print:min-h-0">
      <Navbar />
      <RealtimeBimbinganAlert />
      <div className="flex-1 flex w-full print:block">
        <Sidebar />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0 overflow-x-hidden print:p-0 print:m-0 print:overflow-visible">
          {children}
        </main>
      </div>
      <RealtimeNotificationToast />
      <WhatsAppNotificationToast />
    </div>
  );
}
