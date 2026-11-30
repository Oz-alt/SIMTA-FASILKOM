import React from 'react';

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
 * Menampilkan ringkasan pembimbing 1 dan pembimbing 2 dengan format teks ringkas dipisah garis vertikal.
 */
export default function AdvisorProgressCards({
  dospem1Nama = '',
  dospem2Nama = '',
  countPemb1 = 0,
  countPemb2 = 0,
  minPerAdvisor = 12,
  className = '',
}) {
  const target = Math.max(1, Number(minPerAdvisor) || 12);

  const { hasName: hasName1, displayName: name1 } = normalizeDisplayName(dospem1Nama);
  const { hasName: hasName2, displayName: name2 } = normalizeDisplayName(dospem2Nama);

  const c1 = Number(countPemb1) || 0;
  const c2 = Number(countPemb2) || 0;

  return (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-2 pt-1.5 ${className}`.trim()}>
      {/* Pembimbing 1 */}
      <div className="min-w-0">
        <div className="text-xs leading-snug">
          <span className={hasName1 ? 'font-bold text-slate-900' : 'font-medium italic text-slate-400'}>
            {name1}
          </span>{' '}
          <span className="font-bold text-slate-900 whitespace-nowrap">
            ({c1}/{target})
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 font-medium mt-0.5">
          Pembimbing 1
        </div>
      </div>

      {/* Garis Pemisah Vertikal */}
      <div className="hidden sm:block w-[1.5px] h-7 bg-slate-900 shrink-0 self-center" />

      {/* Pembimbing 2 */}
      <div className="min-w-0">
        <div className="text-xs leading-snug">
          <span className={hasName2 ? 'font-bold text-slate-900' : 'font-medium italic text-slate-400'}>
            {name2}
          </span>{' '}
          <span className="font-bold text-slate-900 whitespace-nowrap">
            ({c2}/{target})
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 font-medium mt-0.5">
          Pembimbing 2
        </div>
      </div>
    </div>
  );
}

