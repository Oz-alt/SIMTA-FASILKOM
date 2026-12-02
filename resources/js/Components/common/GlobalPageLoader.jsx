import React, { useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import SimonitaLoader from './SimonitaLoader.jsx';

const GLOBAL_LOADING_EVENT = 'simta:global-loading';

export function startGlobalLoading(label = 'Memuat halaman...') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(GLOBAL_LOADING_EVENT, {
    detail: { active: true, label },
  }));
}

export function stopGlobalLoading() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(GLOBAL_LOADING_EVENT, {
    detail: { active: false },
  }));
}

export default function GlobalPageLoader({
  forceVisible = false,
  label: forcedLabel = 'Memuat halaman...',
}) {
  const [navPending, setNavPending] = useState(false);
  const [manualState, setManualState] = useState({ active: false, label: forcedLabel });
  const [overlayVisible, setOverlayVisible] = useState(Boolean(forceVisible));

  const showDelayRef = useRef(null);
  const failsafeRef = useRef(null);
  const activeVisitCountRef = useRef(0);

  const isLoading = Boolean(forceVisible || navPending || manualState.active);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const clearFailsafe = () => {
      if (failsafeRef.current) {
        clearTimeout(failsafeRef.current);
        failsafeRef.current = null;
      }
    };

    const scheduleFailsafe = () => {
      clearFailsafe();
      failsafeRef.current = setTimeout(() => {
        activeVisitCountRef.current = 0;
        setNavPending(false);
        setManualState((prev) => (prev.active ? { ...prev, active: false } : prev));
      }, 15000);
    };

    const handleStart = (event) => {
      if (event?.detail?.visit?.prefetch) {
        return;
      }
      activeVisitCountRef.current += 1;
      setNavPending(true);
      scheduleFailsafe();
    };

    const handleStop = (event) => {
      if (event?.detail?.visit?.prefetch) {
        return;
      }
      activeVisitCountRef.current = Math.max(0, activeVisitCountRef.current - 1);
      if (activeVisitCountRef.current === 0) {
        clearFailsafe();
        setNavPending(false);
      }
    };

    const handleResetAll = () => {
      activeVisitCountRef.current = 0;
      clearFailsafe();
      setNavPending(false);
      setManualState((prev) => (prev.active ? { ...prev, active: false } : prev));
    };

    const handleCustomLoading = (event) => {
      const active = Boolean(event?.detail?.active);
      const nextLabel = event?.detail?.label || forcedLabel;
      if (active) {
        scheduleFailsafe();
      } else if (activeVisitCountRef.current === 0) {
        clearFailsafe();
      }
      setManualState({ active, label: nextLabel });
    };

    const unsubStart = router.on('start', handleStart);
    const unsubFinish = router.on('finish', handleStop);
    const unsubNavigate = router.on('navigate', handleResetAll);
    const unsubError = router.on('error', handleResetAll);
    const unsubInvalid = router.on('invalid', handleResetAll);
    const unsubException = router.on('exception', handleResetAll);

    window.addEventListener(GLOBAL_LOADING_EVENT, handleCustomLoading);

    return () => {
      unsubStart?.();
      unsubFinish?.();
      unsubNavigate?.();
      unsubError?.();
      unsubInvalid?.();
      unsubException?.();
      window.removeEventListener(GLOBAL_LOADING_EVENT, handleCustomLoading);
      clearFailsafe();
    };
  }, [forcedLabel]);

  useEffect(() => {
    if (showDelayRef.current) {
      clearTimeout(showDelayRef.current);
      showDelayRef.current = null;
    }

    if (forceVisible) {
      setOverlayVisible(true);
      return;
    }

    if (!isLoading) {
      setOverlayVisible(false);
      return;
    }

    showDelayRef.current = setTimeout(() => {
      setOverlayVisible(true);
    }, 100);

    return () => {
      if (showDelayRef.current) {
        clearTimeout(showDelayRef.current);
        showDelayRef.current = null;
      }
    };
  }, [isLoading, forceVisible]);

  if (!isLoading) return null;

  const activeLabel = manualState.active
    ? manualState.label
    : (forcedLabel || 'Memuat halaman...');

  return (
    <div
      className={`simta-global-loader fixed inset-0 z-[9998] flex items-center justify-center transition-opacity duration-150 ${
        overlayVisible
          ? 'bg-slate-900/25 backdrop-blur-xs opacity-100'
          : 'bg-transparent opacity-0'
      }`}
      aria-busy="true"
    >
      {overlayVisible && (
        <div className="bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-3xl px-6 sm:px-9 py-6 shadow-2xl flex flex-col items-center max-w-[calc(100vw-2rem)]">
          <SimonitaLoader size="md" label={activeLabel} />
        </div>
      )}
    </div>
  );
}
