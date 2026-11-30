import React from 'react';
import { CheckCircle2 } from 'lucide-react';

const normalizeDisplayName = (rawName) => {
  const cleanName = String(rawName || '').trim();
  const hasName = Boolean(
    cleanName &&
    cleanName !== '-' &&
    cleanName.toLowerCase() !== 'belum ditetapkan'
  );
  return {
    hasName,
    displayName: hasName ? cleanName : 'Belum ditetapkan',
  };
};

/**
 * Menampilkan kartu ringkasan progres bimbingan untuk Pembimbing 1 dan Pembimbing 2.
 */
export default function AdvisorProgressCards({
  dospem1Nama = '',
  dospem2Nama = '',
  countPemb1 = 0,
  countPemb2 = 0,
  minPerAdvisor = 12,
  showRemaining = true,
  compact = false,
  className = '',
}) {
  const target = Math.max(1, Number(minPerAdvisor) || 12);
  const items = [
    {
      roleLabel: 'Pembimbing 1',
      rawName: dospem1Nama,
      count: Number(countPemb1) || 0,
      dotClass: 'bg-indigo-500',
      countClass: 'text-indigo-700',
    },
    {
      roleLabel: 'Pembimbing 2',
      rawName: dospem2Nama,
      count: Number(countPemb2) || 0,
      dotClass: 'bg-purple-500',
      countClass: 'text-purple-700',
    },
  ];

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${className}`.trim()}>
      {items.map((advisor) => {
        const { hasName, displayName } = normalizeDisplayName(advisor.rawName);
        const isComplete = advisor.count >= target;

        return (
          <div
            key={advisor.roleLabel}
            className={`bg-white border border-slate-200 rounded-xl px-3 ${compact ? 'py-2' : 'py-2.5'} flex items-center justify-between gap-2.5 min-w-0`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${advisor.dotClass}`} />
              <div className="min-w-0 leading-tight">
                <span
                  title={displayName}
                  className={`block text-xs leading-snug ${
                    hasName ? 'font-bold text-slate-800' : 'font-medium italic text-slate-400'
                  }`}
                >
                  {displayName}
                </span>
                <span className="text-[10px] text-slate-400 font-medium block mt-0.5">
                  {advisor.roleLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
              <span className={`font-extrabold text-xs ${advisor.countClass}`}>
                {advisor.count}/{target}
              </span>
              {isComplete ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                showRemaining && (
                  <span className="text-[11px] text-amber-600 font-semibold">
                    (Kurang {target - advisor.count})
                  </span>
                )
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

