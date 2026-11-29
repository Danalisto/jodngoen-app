import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Sparkles, X } from 'lucide-react';
import { ActiveTab } from '../types/finance';

export interface TourStep {
  id: string;
  targetSelector: string;
  requiredTab?: ActiveTab;
  title: string;
  description: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'safe-to-spend',
    targetSelector: '[data-tour="safe-to-spend"]',
    requiredTab: 'dashboard',
    title: 'ยอดใช้ได้วันนี้',
    description:
      'กันเงินเก็บและบิลประจำออกก่อน แล้วเฉลี่ยยอดที่เหลือให้รู้ทันทีว่าวันนี้ใช้ได้กี่บาท',
  },
  {
    id: 'quick-add',
    targetSelector: '[data-tour="quick-add"]',
    requiredTab: 'dashboard',
    title: 'พิมพ์จดด่วน',
    description:
      'พิมพ์สั้นๆ เช่น "นม 49" หรือ "เงินเดือน +25000" แล้วกดบันทึกได้ทันที',
  },
  {
    id: 'budgets-savings',
    targetSelector: '[data-tour="budgets-savings"]',
    requiredTab: 'dashboard',
    title: 'งบและเงินเก็บ',
    description:
      'ติดตามยอดใช้จ่ายแต่ละหมวดและแจ้งเตือนก่อนใช้เกินแผนที่ตั้งไว้',
  },
  {
    id: 'summary-table',
    targetSelector: '[data-tour="summary-table"]',
    title: 'ตารางและปฏิทิน',
    description:
      'ดูยอดแบบรายวัน รายการละเอียด หรือปฏิทิน พร้อมนำเข้าและส่งออกไฟล์ได้',
  },
  {
    id: 'cfo-modules',
    targetSelector: '[data-tour="cfo-modules"]',
    title: 'บิล บัตร และซิงก์',
    description:
      'จัดการบิลประจำ บัตรเครดิต ผ่อนชำระ และซิงก์ข้อมูลข้ามเครื่องได้จากเมนูนี้',
  },
];

interface SpotlightTourProps {
  isOpen: boolean;
  activeTab: ActiveTab;
  onSwitchTab: (tab: ActiveTab) => void;
  onFinish: () => void;
}

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function SpotlightTour({
  isOpen,
  activeTab,
  onSwitchTab,
  onFinish,
}: SpotlightTourProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<HighlightRect | null>(null);
  const rafRef = useRef<number | null>(null);

  const currentStep = TOUR_STEPS[stepIdx];

  useEffect(() => {
    if (isOpen) {
      setStepIdx(0);
    }
  }, [isOpen]);

  // Ensure required tab is visible for current step (never alters Sidebar collapsed state)
  useEffect(() => {
    if (!isOpen || !currentStep?.requiredTab) return;
    if (activeTab !== currentStep.requiredTab) {
      onSwitchTab(currentStep.requiredTab);
    }
  }, [isOpen, currentStep, activeTab, onSwitchTab]);

  const findVisibleTarget = useCallback((): HTMLElement | null => {
    if (!isOpen || !currentStep) return null;
    const elements = Array.from(
      document.querySelectorAll<HTMLElement>(currentStep.targetSelector)
    );
    return (
      elements.find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }) ?? null
    );
  }, [isOpen, currentStep]);

  // Pure measurement function — NEVER calls scrollIntoView (prevents scroll hijack)
  const measureTargetRect = useCallback(() => {
    const visibleEl = findVisibleTarget();
    if (!visibleEl) {
      setRect(null);
      return;
    }

    const r = visibleEl.getBoundingClientRect();
    const pad = 6;
    const vw = window.innerWidth;
    setRect({
      top: r.top - pad,
      left: Math.max(6, r.left - pad),
      width: Math.min(vw - 12, r.width + pad * 2),
      height: r.height + pad * 2,
    });
  }, [findVisibleTarget]);

  // Trigger smooth scroll ONCE when stepIdx / activeTab / open changes
  useEffect(() => {
    if (!isOpen) return;
    const scrollTimer = window.setTimeout(() => {
      const visibleEl = findVisibleTarget();
      if (visibleEl) {
        const r = visibleEl.getBoundingClientRect();
        const isAlreadyComfortable = r.top >= 96 && r.bottom <= window.innerHeight - 100;
        if (!isAlreadyComfortable) {
          visibleEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        }
      }
      measureTargetRect();
    }, 80);

    // Follow-up re-measure after smooth scroll settles
    const settleTimer = window.setTimeout(measureTargetRect, 380);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(settleTimer);
    };
  }, [isOpen, stepIdx, activeTab, findVisibleTarget, measureTargetRect]);

  // Passive scroll / resize listeners: ONLY re-measure bounding box
  useEffect(() => {
    if (!isOpen) return;
    const scheduleMeasure = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        measureTargetRect();
      });
    };

    window.addEventListener('resize', scheduleMeasure, { passive: true });
    window.addEventListener('scroll', scheduleMeasure, { capture: true, passive: true });
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [isOpen, measureTargetRect]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onFinish();
      } else if (e.key === 'ArrowRight') {
        if (stepIdx < TOUR_STEPS.length - 1) setStepIdx((i) => i + 1);
        else onFinish();
      } else if (e.key === 'ArrowLeft' && stepIdx > 0) {
        setStepIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, stepIdx, onFinish]);

  if (!isOpen || !currentStep) return null;

  // Smart popover placement: guarantee zero overlap with highlighted element on mobile & desktop
  const popoverStyle: React.CSSProperties = (() => {
    if (!rect || typeof window === 'undefined') {
      return { top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 'min(360px, calc(100vw - 24px))' };
    }
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const isMobile = vw < 768;
    const cardWidth = Math.min(360, vw - 24);
    const estCardHeight = 205;
    const safeBottomMargin = isMobile ? 20 : 18;
    const safeTopMargin = 16;

    const clampedTop = Math.max(0, rect.top);
    const clampedBottom = Math.min(vh, rect.top + rect.height);
    const spaceBelow = vh - clampedBottom - safeBottomMargin;
    const spaceAbove = clampedTop - safeTopMargin;

    const left = Math.min(
      vw - cardWidth - 12,
      Math.max(12, rect.left + rect.width / 2 - cardWidth / 2)
    );

    if (spaceBelow >= estCardHeight) {
      return { top: clampedBottom + 14, left, width: cardWidth };
    }
    if (spaceAbove >= estCardHeight) {
      return { bottom: vh - clampedTop + 14, left, width: cardWidth };
    }
    // Tall card fallback: pick whichever side has more room so it overlaps as little as possible
    if (spaceBelow >= spaceAbove) {
      return { bottom: safeBottomMargin, left, width: cardWidth };
    }
    return { top: safeTopMargin, left, width: cardWidth };
  })();

  const isLast = stepIdx === TOUR_STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[60] pointer-events-auto">
      {/* Transparent click-catcher layer (ONLY dims if no target rect exists) so cutout stays 100% full brightness */}
      <div
        className={`fixed inset-0 transition-opacity duration-200 ${
          rect ? 'bg-transparent' : 'bg-slate-950/75'
        }`}
        onClick={onFinish}
      />

      {/* Full-Brightness Spotlight Cutout with Ambient Shadow & Soft Amber Halo */}
      {rect && (
        <div
          aria-hidden="true"
          className="fixed rounded-2xl pointer-events-none transition-all duration-200 ease-out ring-2 ring-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.35),0_0_0_9999px_rgba(2,6,23,0.75)]"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}

      {/* Floating Apple-Style Coach Mark Card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={currentStep.title}
        style={popoverStyle}
        className="fixed z-[65] rounded-2xl bg-white dark:bg-[#16161A] border border-slate-200/90 dark:border-zinc-700 shadow-2xl p-5 space-y-3.5 transition-all duration-200"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              วิธีใช้งาน · {stepIdx + 1} / {TOUR_STEPS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onFinish}
            aria-label="ปิดทัวร์แนะนำ"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <h3 className="text-[15px] font-bold text-slate-900 dark:text-zinc-50 leading-snug">
            {currentStep.title}
          </h3>
          <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
            {currentStep.description}
          </p>
        </div>

        <div className="pt-1 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onFinish}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors"
          >
            ข้ามทัวร์
          </button>

          <div className="flex items-center gap-1.5">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => i - 1)}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                ก่อนหน้า
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (isLast) onFinish();
                else setStepIdx((i) => i + 1);
              }}
              className="h-9 px-3.5 rounded-xl app-accent-btn text-xs font-semibold inline-flex items-center gap-1"
            >
              {isLast ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  เริ่มใช้งานเลย
                </>
              ) : (
                <>
                  ถัดไป
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
