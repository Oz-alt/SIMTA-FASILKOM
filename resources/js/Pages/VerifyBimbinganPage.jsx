import React, { useMemo, useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Head } from '@inertiajs/react';
import PencilLoader from '../Components/common/PencilLoader.jsx';
import { laravelClient } from '../services/laravelClient.js';
import unsriLogo from '../assets/photo/unsri logo.png';
import ruanganImg from '../assets/photo/ruangan.jpeg';

export default function VerifyBimbinganPage({ nim: propNim }) {
  const { getAllRegisteredStudents, studentAdvisors, advisors, consultations, consultationsHydrated } = useAuth();
  const [directRows, setDirectRows] = useState([]);
  const [directError, setDirectError] = useState(null);
  const [retryToken, setRetryToken] = useState(0);

  // Determine NIM & Log ID from props or URL
  const { nim, logId } = useMemo(() => {
    let resolvedNim = propNim || '';
    let resolvedLog = '';

    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      resolvedLog = urlParams.get('log') || '';

      if (!resolvedNim) {
        const parts = window.location.pathname.split('/');
        const last = parts[parts.length - 1];
        if (last && last !== 'bimbingan') {
          resolvedNim = last;
        }
      }
    }

    return {
      nim: resolvedNim || '',
      logId: resolvedLog
    };
  }, [propNim]);

  const [directStatus, setDirectStatus] = useState(() => (
    typeof window !== 'undefined' && nim ? 'pending' : 'idle'
  ));

  useEffect(() => {
    if (!nim) {
      setDirectStatus('done');
      return;
    }

    let cancelled = false;
    setDirectStatus('pending');
    setDirectError(null);

    laravelClient
      .from('thesis_consultations')
      .select('*')
      .eq('mhs_nim', String(nim).trim())
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setDirectError(error?.message || 'Gagal memuat data bimbingan dari server.');
        } else if (Array.isArray(data)) {
          setDirectRows(data);
        }
        setDirectStatus('done');
      })
      .catch((err) => {
        if (cancelled) return;
        setDirectError(err?.message || 'Gagal memuat data bimbingan dari server.');
        setDirectStatus('done');
      });

    return () => {
      cancelled = true;
    };
  }, [nim, retryToken]);

  const effectiveConsultations = useMemo(() => {
    const merged = new Map();
    (consultations || []).forEach((item) => {
      if (item && item.id !== undefined && item.id !== null) {
        merged.set(String(item.id), item);
      }
    });
    (directRows || []).forEach((item) => {
      if (item && item.id !== undefined && item.id !== null) {
        merged.set(String(item.id), item);
      }
    });
    return Array.from(merged.values());
  }, [consultations, directRows]);

  // Find the student profile dynamically
  const allStudents = getAllRegisteredStudents();
  const student = useMemo(() => {
    if (!nim) return null;
    return allStudents.find(s => String(s.nim).trim() === String(nim).trim()) || {
      nama: 'Mahasiswa',
      nim: nim
    };
  }, [allStudents, nim]);

  // Validasi bahwa sesi bimbingan benar-benar telah ditanggapi/disetujui Dosen Pembimbing (bukan Menunggu / Ditolak)
  const isVerifiedConsultation = (data) => {
    if (!data) return false;
    let jenis = data.jenis_revisi;
    const note = data.masukan_dosen || '';
    if (note.includes('[Revisi Mayor]') || note.includes('[Mayor]')) {
      jenis = 'Mayor';
    } else if (note.includes('[Revisi Minor]') || note.includes('[Minor]')) {
      jenis = 'Minor';
    } else if (note.includes('[Diterima]') || note.includes('[Disetujui]')) {
      jenis = 'Diterima';
    } else if (note.includes('[Menunggu]')) {
      jenis = 'Menunggu';
    }

    if (jenis === 'Menunggu' || jenis === 'Ditolak' || data.status === 'ditolak') return false;
    if ((data.status === 'menunggu_tanggapan' || data.status === 'menunggu' || data.status === 'menunggu_validasi') && (!data.masukan_dosen || data.masukan_dosen.includes('[Menunggu]'))) {
      return false;
    }

    return (
      data.status === 'disetujui' ||
      data.status === 'perlu_revisi' ||
      jenis === 'Diterima' ||
      jenis === 'Disetujui' ||
      jenis === 'Minor' ||
      jenis === 'Mayor'
    );
  };

  // Approved consultations for this student in strict chronological order (oldest to newest: Bimbingan 1, 2, 3...)
  const approvedConsultations = useMemo(() => {
    if (!nim) return [];

    return effectiveConsultations
      .filter(c => String(c.mhs_nim).trim() === String(nim).trim() && isVerifiedConsultation(c))
      .sort((a, b) => {
        // 1. Primary: Compare tanggal (YYYY-MM-DD)
        const dateA = a.tanggal || '';
        const dateB = b.tanggal || '';
        if (dateA !== dateB) {
          return dateA.localeCompare(dateB);
        }

        // 2. Secondary: Waktu input pembuatan (created_at kronologis) - yang diinput lebih dulu tampil di nomor urut lebih awal
        const createdA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const createdB = b.created_at ? new Date(b.created_at).getTime() : 0;
        if (createdA !== 0 && createdB !== 0 && createdA !== createdB) {
          return createdA - createdB;
        }

        // 3. Tertiary: Jika tanggal dan created_at sama/tidak membedakan, Pembimbing 1 (Utama) SELALU didahulukan sebelum Pembimbing 2 (Pendamping)
        const isPemb2A = String(a.pembimbing || '').includes('2');
        const isPemb2B = String(b.pembimbing || '').includes('2');
        if (isPemb2A !== isPemb2B) {
          return isPemb2A ? 1 : -1;
        }

        // 4. Quaternary: Compare waktu sesi (HH:MM)
        const waktuA = a.waktu || '';
        const waktuB = b.waktu || '';
        if (waktuA !== waktuB) {
          return waktuA.localeCompare(waktuB);
        }

        return String(a.id || '').localeCompare(String(b.id || ''));
      });
  }, [effectiveConsultations, nim]);

  // Specific target log session
  const targetLogIndex = useMemo(() => {
    if (!approvedConsultations.length) return -1;
    if (logId) {
      return approvedConsultations.findIndex(c => String(c.id) === String(logId));
    }
    return approvedConsultations.length - 1; // default to latest approved session
  }, [approvedConsultations, logId]);

  const targetLog = targetLogIndex >= 0 ? approvedConsultations[targetLogIndex] : null;
  const bimbinganKe = targetLogIndex >= 0 ? targetLogIndex + 1 : 1;
  const isVerifying = !targetLog && (consultationsHydrated === false || directStatus === 'pending');
  const displayStudentName = student?.nama && student.nama !== 'Mahasiswa'
    ? student.nama
    : (targetLog?.mhs_nama || 'Mahasiswa');

  // Find advisor info dynamically
  const sa = useMemo(() => {
    if (!nim) return null;
    return studentAdvisors.find(s => String(s.student_nim).trim() === String(nim).trim());
  }, [studentAdvisors, nim]);

  let dospemName = targetLog?.dosen_nama || "-";
  let dospemNIP = targetLog?.dosen_nip || "-";

  if (targetLog && targetLog.pembimbing === 'Pembimbing 2' && sa) {
    const dospem2 = advisors.find(a => a.nip === sa.dospem2_nip);
    if (dospem2) {
      dospemName = dospem2.nama;
      dospemNIP = dospem2.nip;
    }
  } else if (sa) {
    const dospem1 = advisors.find(a => a.nip === sa.dospem1_nip);
    if (dospem1) {
      dospemName = dospem1.nama;
      dospemNIP = dospem1.nip;
    }
  }

  return (
    <>
      <Head title={`Verifikasi Bimbingan - ${displayStudentName || nim}`} />
      
      {/* Outer Container with Ruangan.jpeg Background & Overlay */}
      <div 
        className="min-h-screen bg-cover bg-center bg-no-repeat flex items-center justify-center p-4 sm:p-6 select-none font-sans relative"
        style={{ backgroundImage: `url(${ruanganImg})` }}
      >
        {/* Dark Overlay with Subtle Blur */}
        <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs"></div>

        {/* Verification Card Modal Container */}
        <div className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 w-full max-w-md mx-auto relative z-10 overflow-hidden border border-slate-200/90 font-sans">
          
          {/* Top Yellow UNSRI Flower Emblem Logo */}
          <div className="flex flex-col items-center justify-center mb-6">
            <img 
              src={unsriLogo} 
              alt="Logo UNSRI" 
              className="w-24 h-auto drop-shadow-md object-contain"
            />
          </div>

          {targetLog ? (
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs font-sans">
              <table className="w-full text-xs text-left border-collapse font-sans">
                <tbody className="divide-y divide-slate-100 font-sans">
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 w-2/5 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">NIM</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {student.nim}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Nama</td>
                    <td className="py-3 px-4 font-bold text-slate-900 uppercase">
                      {displayStudentName}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Tanggal Bimbingan</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {targetLog.tanggal}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Jam Bimbingan</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {targetLog.waktu || '10:00'} WIB
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Jenis Bimbingan</td>
                    <td className="py-3 px-4 font-bold text-slate-900 capitalize">
                      {targetLog.metode ? (targetLog.metode.toLowerCase() === 'daring' ? 'Daring' : 'Luring') : 'Luring'}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Bimbingan Ke</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {bimbinganKe}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Dosen Pembimbing</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {dospemName}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">NIP Dosen Pembimbing</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {dospemNIP}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Materi Konsultasi</td>
                    <td className="py-3 px-4 font-semibold text-slate-900 leading-relaxed">
                      {targetLog.bab_topik || targetLog.catatan_mahasiswa || '-'}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Catatan Pembimbing</td>
                    <td className="py-3 px-4 font-semibold text-slate-900 leading-relaxed">
                      {targetLog.masukan_dosen ? String(targetLog.masukan_dosen).replace(/^\[(Revisi Mayor|Revisi Minor|Mayor|Minor|Menunggu|Diterima|Disetujui|Ditolak)\]\s*/i, '') : '-'}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 text-slate-500 font-semibold border-r border-slate-100 bg-slate-50/60">Status Respon Dosen</td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {(() => {
                        const j = targetLog.jenis_revisi || (targetLog.status === 'disetujui' ? 'Disetujui' : targetLog.status === 'perlu_revisi' ? 'Minor' : 'Menunggu');
                        if (j === 'Mayor' || j.toLowerCase() === 'revisi mayor') {
                          return <span className="inline-block px-2.5 py-0.5 rounded text-xs font-extrabold bg-rose-100 text-rose-700 border border-rose-300">Revisi Mayor</span>;
                        }
                        if (j === 'Minor' || j.toLowerCase() === 'revisi minor') {
                          return <span className="inline-block px-2.5 py-0.5 rounded text-xs font-extrabold bg-blue-100 text-blue-700 border border-blue-300">Revisi Minor</span>;
                        }
                        if (j === 'Menunggu' || j.toLowerCase() === 'menunggu tanggapan') {
                          return <span className="inline-block px-2.5 py-0.5 rounded text-xs font-extrabold bg-amber-100 text-amber-700 border border-amber-300">Menunggu</span>;
                        }
                        return <span className="inline-block px-2.5 py-0.5 rounded text-xs font-extrabold bg-emerald-100 text-emerald-700 border border-emerald-300">Disetujui</span>;
                      })()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : isVerifying ? (
            <div className="py-8 px-4 flex flex-col items-center justify-center text-center space-y-2 font-sans">
              <PencilLoader size="sm" label="Memverifikasi data bimbingan..." />
              <p className="text-slate-400 text-[11px] max-w-xs leading-relaxed">
                Mohon tunggu sebentar, sistem sedang memeriksa keaslian catatan bimbingan dari server.
              </p>
            </div>
          ) : directError ? (
            <div className="text-center py-8 px-4 space-y-3 font-sans">
              <PencilLoader size="sm" label="Menghubungkan ulang ke server..." />
              <p className="text-slate-500 text-xs">
                Koneksi ke server sedang sibuk saat memeriksa QR Code ini.
              </p>
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="inline-flex items-center px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Coba Muat Ulang
              </button>
            </div>
          ) : (
            <div className="text-center py-10 space-y-2 font-sans">
              <p className="text-rose-600 font-extrabold text-sm">Sesi Bimbingan Tidak Ditemukan</p>
              <p className="text-slate-500 text-xs">QR Code ini tidak terdaftar atau belum disetujui Dosen Pembimbing.</p>
            </div>
          )}

          {/* Official VERIFIED Ribbon Seal Indicator (Hanya tampil jika sesi ditemukan & sudah divalidasi dosen) */}
          {targetLog && (
            <div className="absolute top-0 right-0 w-24 h-24 pointer-events-none overflow-hidden z-20">
              <div className="absolute transform rotate-45 bg-emerald-600 text-white text-[9px] font-extrabold py-1 right-[-35px] top-[24px] w-[150px] text-center shadow-md border-y border-emerald-400 tracking-wider uppercase font-sans">
                OFFICIAL VERIFIED
              </div>
            </div>
          )}
          
        </div>

      </div>
    </>
  );
}

// Standalone layout (No navbar, no sidebar)
VerifyBimbinganPage.layout = (page) => page;
