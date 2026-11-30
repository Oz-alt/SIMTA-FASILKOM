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
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 ${className}`.trim()}>
      {/* Pembimbing 1 */}
      <div className="min-w-0">
        <div className="text-[10px] leading-tight">
          <span className={hasName1 ? 'font-medium text-slate-700' : 'font-normal italic text-slate-400'}>
            {name1}
          </span>{' '}
          <span className="font-normal text-slate-500 whitespace-nowrap">
            ({c1}/{target})
          </span>
        </div>
        <div className="text-[8.5px] text-slate-400 font-normal mt-0.5">
          Pembimbing 1
        </div>
      </div>

      {/* Garis Pemisah Vertikal */}
      <div className="hidden sm:block w-px h-4 bg-slate-300 shrink-0 self-center" />

      {/* Pembimbing 2 */}
      <div className="min-w-0">
        <div className="text-[10px] leading-tight">
          <span className={hasName2 ? 'font-medium text-slate-700' : 'font-normal italic text-slate-400'}>
            {name2}
          </span>{' '}
          <span className="font-normal text-slate-500 whitespace-nowrap">
            ({c2}/{target})
          </span>
        </div>
        <div className="text-[8.5px] text-slate-400 font-normal mt-0.5">
          Pembimbing 2
        </div>
      </div>
    </div>
  );
}

