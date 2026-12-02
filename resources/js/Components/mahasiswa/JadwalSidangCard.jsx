import React, { useMemo } from 'react';
import { CalendarDays, Clock, MapPin, Users, ExternalLink } from 'lucide-react';
import {
  formatDefenseScheduleDate,
  formatDefenseTimeRange,
  getPrimaryStudentDefenseSchedule,
  resolveDefenseCommittee,
} from '../../lib/defenseScheduleUtils.js';

/**
 * Displays the student's scheduled defense information (date, time, and room)
 * assigned by Kaprodi.
 */
export default function JadwalSidangCard({
  defenseSchedules = [],
  thesisTitle = null,
  nim = '',
  variant = 'desktop',
}) {
  const { primary, isAssigned, isPending } = useMemo(
    () =>
      getPrimaryStudentDefenseSchedule({
        defenseSchedules,
        thesisTitle,
        nim,
      }),
    [defenseSchedules, thesisTitle, nim]
  );

  const isMobile = variant === 'mobile';
  const containerClass = isMobile
    ? 'bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3'
    : 'bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3';

  const statusBadge = isAssigned
    ? primary?.status === 'selesai'
      ? { label: 'Selesai', cls: 'bg-blue-100 text-blue-800 border-blue-300' }
      : { label: 'Terjadwal', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' }
    : isPending
      ? { label: 'Menunggu Penjadwalan', cls: 'bg-amber-100 text-amber-800 border-amber-300' }
      : { label: 'Belum Dijadwalkan', cls: 'bg-slate-100 text-slate-600 border-slate-200' };

  const committee = useMemo(() => resolveDefenseCommittee(primary), [primary]);

  const committeeMembers = [
    committee.pembimbing1.nama ? { role: 'Pembimbing 1', nama: committee.pembimbing1.nama } : null,
    committee.pembimbing2.nama ? { role: 'Pembimbing 2', nama: committee.pembimbing2.nama } : null,
    committee.ketua.nama ? { role: 'Ketua Penguji', nama: committee.ketua.nama } : null,
    ...committee.examiners.map((ex, idx, arr) =>
      ex.nama ? { role: arr.length > 1 ? `Penguji ${idx + 1}` : 'Penguji', nama: ex.nama } : null
    ),
  ].filter(Boolean);

  return (
    <div className={containerClass}>
      <div className={`flex items-center justify-between gap-2 ${isMobile ? '' : 'border-b border-slate-100 pb-3'}`}>
        {isMobile ? (
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <CalendarDays className="w-4 h-4 text-indigo-600" />
            <span>Jadwal Sidang</span>
          </h2>
        ) : (
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Jadwal Sidang</span>
        )}
        <span className={`shrink-0 whitespace-nowrap text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusBadge.cls}`}>
          {statusBadge.label}
        </span>
      </div>

      {isAssigned && primary ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
              {primary.jenis_sidang || 'Sidang Tugas Akhir'}
            </span>
          </div>

          <div className={`p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/80 text-xs ${
            isMobile ? 'space-y-2.5' : 'grid grid-cols-1 sm:grid-cols-3 gap-3'
          }`}>
            <div className="flex items-start gap-2.5">
              <CalendarDays className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">Tanggal</span>
                <span className="font-bold text-slate-900 leading-snug block">{formatDefenseScheduleDate(primary.tanggal)}</span>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">Waktu</span>
                <span className="font-bold text-slate-900 leading-snug block">
                  {formatDefenseTimeRange(primary.waktu_mulai, primary.waktu_selesai)}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">Ruangan</span>
                <span className="font-bold text-slate-900 leading-snug block">{primary.ruangan || '-'}</span>
              </div>
            </div>
          </div>

          {committeeMembers.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Users className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>Dewan Penguji</span>
              </div>
              <div className={isMobile ? 'space-y-1.5' : 'grid grid-cols-1 sm:grid-cols-2 gap-2'}>
                {committeeMembers.map((member, idx) => (
                  <div
                    key={`${member.role}-${idx}`}
                    className="px-3 py-2 rounded-lg bg-slate-50/80 border border-slate-200/70 min-w-0"
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 block">
                      {member.role}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 block leading-snug mt-0.5">
                      {member.nama}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {primary.catatan && (
            <p className="text-[11px] text-slate-500 leading-relaxed bg-amber-50/60 border border-amber-200/60 rounded-lg px-3 py-2">
              {primary.catatan}
            </p>
          )}

          {primary.link_berkas && (
            <a
              href={primary.link_berkas}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              <span>Buka Berkas Sidang</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      ) : isPending ? (
        <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900 leading-relaxed">
          Syarat bimbingan Anda sudah terpenuhi dan masuk daftar antrean. Tanggal, waktu, dan ruangan sidang akan tampil di sini setelah ditetapkan Kaprodi.
        </div>
      ) : (
        <div className={isMobile ? 'text-xs text-slate-500 leading-relaxed space-y-1' : 'text-center py-6 space-y-1'}>
          <p className={isMobile ? 'font-medium text-slate-600' : 'text-xs font-medium text-slate-500'}>
            Jadwal sidang belum ditetapkan oleh Kaprodi.
          </p>
          <p className="text-[11px] text-slate-400">
            Tanggal, waktu, dan ruangan sidang akan muncul di sini setelah ditetapkan.
          </p>
        </div>
      )}
    </div>
  );
}

