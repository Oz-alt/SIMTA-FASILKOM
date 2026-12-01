export const TAB_SESSION_OWNER_KEY = 'simta_tab_session_owner';

const VALID_ROLES = new Set(['mahasiswa', 'dosen', 'kaprodi', 'admin']);

export const normalizeSessionRole = (role) => {
  const raw = String(role || '').toLowerCase().trim();
  const normalized = raw === 'admin_sarana' ? 'admin' : raw;
  return VALID_ROLES.has(normalized) ? normalized : '';
};

export const getSessionIdentity = (user) => {
  if (!user || typeof user !== 'object') return '';
  return String(
    user.nip ||
      user.nim ||
      user.username ||
      user.email ||
      user.id ||
      ''
  )
    .trim()
    .toLowerCase();
};

export const getTabSessionOwner = () => {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(TAB_SESSION_OWNER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const role = normalizeSessionRole(parsed?.role);
    if (!role) return null;
    return {
      role,
      ident: String(parsed?.ident || '').trim().toLowerCase(),
      updatedAt: Number(parsed?.updatedAt || 0),
    };
  } catch {
    return null;
  }
};

export const setTabSessionOwner = (user) => {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  const role = normalizeSessionRole(user?.role);
  if (!role) {
    clearTabSessionOwner();
    return null;
  }
  const owner = {
    role,
    ident: getSessionIdentity(user),
    updatedAt: Date.now(),
  };
  try {
    window.sessionStorage.setItem(TAB_SESSION_OWNER_KEY, JSON.stringify(owner));
  } catch {}
  return owner;
};

export const clearTabSessionOwner = () => {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(TAB_SESSION_OWNER_KEY);
  } catch {}
};

export const getStoredActiveUser = () => {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem('simta_active_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const role = normalizeSessionRole(parsed?.role);
    if (!role) return null;
    return { ...parsed, role };
  } catch {
    return null;
  }
};

export const detectTabSessionMismatch = (tabOwner, candidateUser) => {
  const ownerRole = normalizeSessionRole(tabOwner?.role);
  if (!ownerRole) return null;

  if (!candidateUser || typeof candidateUser !== 'object') {
    return {
      expectedRole: ownerRole,
      actualRole: 'guest',
      actualName: '',
    };
  }

  const candidateRole = normalizeSessionRole(candidateUser.role);
  if (!candidateRole) {
    return {
      expectedRole: ownerRole,
      actualRole: 'guest',
      actualName: '',
    };
  }

  if (ownerRole !== candidateRole) {
    return {
      expectedRole: ownerRole,
      actualRole: candidateRole,
      actualName: candidateUser.nama || '',
    };
  }

  const ownerIdent = String(tabOwner?.ident || '').trim().toLowerCase();
  const candidateIdent = getSessionIdentity(candidateUser);
  if (ownerIdent && candidateIdent && ownerIdent !== candidateIdent) {
    return {
      expectedRole: ownerRole,
      actualRole: candidateRole,
      actualName: candidateUser.nama || '',
    };
  }

  return null;
};

export const getDefaultDashboardForRole = (role) => {
  switch (normalizeSessionRole(role)) {
    case 'admin':
      return '/admin-simta/dashboard';
    case 'kaprodi':
      return '/kaprodi/dashboard';
    case 'dosen':
      return '/dosen/dashboard';
    case 'mahasiswa':
      return '/dashboard';
    default:
      return '/login';
  }
};

export const formatRoleLabel = (role) => {
  switch (normalizeSessionRole(role)) {
    case 'admin':
      return 'Admin SIMTA';
    case 'kaprodi':
      return 'Kaprodi';
    case 'dosen':
      return 'Dosen Pembimbing';
    case 'mahasiswa':
      return 'Mahasiswa';
    default:
      return 'Tamu / Keluar';
  }
};

export const sanitizeUrlForRole = (rawUrl, role, fallbackUrl = null) => {
  const normalizedRole = normalizeSessionRole(role);
  const safeFallback = fallbackUrl || getDefaultDashboardForRole(normalizedRole);
  if (!normalizedRole) return '/login';

  const cleanInput = String(rawUrl || '').trim();
  if (!cleanInput || !cleanInput.startsWith('/')) {
    return safeFallback;
  }

  const pathOnly = (cleanInput.split('?')[0].split('#')[0].replace(/\/+/g, '/').replace(/\/$/, '') || '/').toLowerCase();

  if (pathOnly === '/profile') {
    return cleanInput;
  }

  if (normalizedRole === 'dosen') {
    return pathOnly === '/dosen' || pathOnly.startsWith('/dosen/')
      ? cleanInput
      : safeFallback;
  }

  if (normalizedRole === 'kaprodi') {
    return pathOnly === '/kaprodi' ||
      pathOnly.startsWith('/kaprodi/') ||
      pathOnly === '/thesis/archive' ||
      pathOnly.startsWith('/thesis/archive/')
      ? cleanInput
      : safeFallback;
  }

  if (normalizedRole === 'admin') {
    return pathOnly === '/admin' ||
      pathOnly.startsWith('/admin/') ||
      pathOnly === '/admin-simta' ||
      pathOnly.startsWith('/admin-simta/') ||
      pathOnly === '/schedule' ||
      pathOnly.startsWith('/schedule/') ||
      pathOnly === '/thesis/archive' ||
      pathOnly.startsWith('/thesis/archive/')
      ? cleanInput
      : safeFallback;
  }

  if (normalizedRole === 'mahasiswa') {
    return pathOnly === '/dashboard' ||
      pathOnly === '/booking' ||
      pathOnly.startsWith('/booking/') ||
      pathOnly === '/thesis' ||
      pathOnly.startsWith('/thesis/')
      ? cleanInput
      : safeFallback;
  }

  return safeFallback;
};
