import { getMinSessionsPerAdvisor, getMinTotalSessionsDefense } from './consultationUtils.js';
import { SIMILARITY_ENGINE_META, SIMILARITY_THRESHOLD_RULES } from '../services/titleService.js';
import { MOCK_ROOMS } from '../services/mockData.js';

const BASELINE_ARCHIVE_COUNT = 388;

/**
 * Derive live, single-source-of-truth metadata for public pages (Beranda, MobileBeranda, Dokumen, Login, Register).
 * Prioritizes authenticated live state when logged in, and server-injected `publicInfo` when browsing publicly.
 */
export function buildPublicSystemInfo({ publicInfoProp = null, auth = null } = {}) {
  const isAuthenticated = Boolean(auth?.currentUser);

  const authMinPerAdvisor = Number(auth?.minSessionsRequirement?.minPerAdvisor) || 0;
  const propMinPerAdvisor = Number(publicInfoProp?.minPerAdvisor) || 0;
  const fallbackMinPerAdvisor = getMinSessionsPerAdvisor();

  const minPerAdvisor = isAuthenticated
    ? (authMinPerAdvisor || propMinPerAdvisor || fallbackMinPerAdvisor)
    : (propMinPerAdvisor || authMinPerAdvisor || fallbackMinPerAdvisor);

  const authMinTotal = Number(auth?.minSessionsRequirement?.minTotal) || 0;
  const propMinTotal = Number(publicInfoProp?.minTotalSessions) || 0;
  const fallbackMinTotal = getMinTotalSessionsDefense();

  const minTotalSessions = isAuthenticated
    ? (authMinTotal || propMinTotal || (minPerAdvisor * 2) || fallbackMinTotal)
    : (propMinTotal || authMinTotal || (minPerAdvisor * 2) || fallbackMinTotal);

  const clientArchiveCount = Array.isArray(auth?.thesisArchives) && auth.thesisArchives.length > 0
    ? auth.thesisArchives.length
    : BASELINE_ARCHIVE_COUNT;
  const serverRepoCount = Number(publicInfoProp?.repositoryCount) || 0;
  const archiveCount = Math.max(clientArchiveCount, serverRepoCount, BASELINE_ARCHIVE_COUNT);

  const roomSource = Array.isArray(auth?.rooms) && auth.rooms.length > 0 ? auth.rooms : MOCK_ROOMS;
  const activeRooms = roomSource.filter(
    (room) => !room?.status || String(room.status).toLowerCase() === 'aktif'
  );

  const serverDocs = Array.isArray(publicInfoProp?.activeDocuments) ? publicInfoProp.activeDocuments : [];
  const clientDocs = Array.isArray(auth?.adminDocuments) ? auth.adminDocuments : [];
  const rawActiveDocs = isAuthenticated && clientDocs.length > 0 ? clientDocs : (serverDocs.length > 0 ? serverDocs : clientDocs);

  const seenDocIds = new Set();
  const activeUploadedDocuments = [];
  for (const doc of rawActiveDocs) {
    if (!doc) continue;
    const status = String(doc.status || '').trim().toLowerCase();
    const url = String(doc.file_url || '').trim();
    if (status !== 'aktif' || !url || url === '#') continue;

    const id = String(doc.id || doc.nama || activeUploadedDocuments.length);
    if (seenDocIds.has(id)) continue;
    seenDocIds.add(id);

    const extMatch = String(doc.file_name || '').match(/\.([a-z0-9]+)$/i);
    const fileType = extMatch ? extMatch[1].toUpperCase() : (url.includes('drive.google.com') ? 'PDF' : 'FILE');

    activeUploadedDocuments.push({
      id: `uploaded-${id}`,
      title: String(doc.nama || 'Dokumen Resmi SIMONITA').toUpperCase(),
      description: String(doc.deskripsi || 'Dokumen administratif resmi yang dipublikasikan melalui portal admin SIMONITA.'),
      category: String(doc.jenis || 'Dokumen Resmi'),
      prodi: 'D3 Manajemen Informatika',
      fileSize: fileType,
      updatedAt: formatPublicDate(doc.tanggal_upload),
      fileType,
      fileName: String(doc.file_name || 'dokumen.pdf'),
      gdriveUrl: url,
      isExternalDrive: url.includes('drive.google.com'),
      isDataDownload: url.startsWith('data:'),
      isUploaded: true,
    });
  }

  return {
    minPerAdvisor,
    minTotalSessions,
    archiveCount,
    roomCount: activeRooms.length || MOCK_ROOMS.length,
    activeRooms,
    thresholdRules: SIMILARITY_THRESHOLD_RULES,
    maxWarningScore: SIMILARITY_THRESHOLD_RULES[1]?.max ?? 50,
    engineMeta: SIMILARITY_ENGINE_META,
    activeUploadedDocuments,
  };
}

function formatPublicDate(rawDate) {
  if (!rawDate) return 'Terbaru';
  try {
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) return String(rawDate);
    return parsed.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(rawDate);
  }
}

