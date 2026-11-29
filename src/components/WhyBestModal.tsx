import { motion } from 'motion/react';
import {
  Flame,
  Heart,
  Lock,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';

interface WhyBestModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PILLARS = [
  {
    icon: Flame,
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-300',
    title: 'จดง่ายทุกวัน ไม่กดดัน',
    desc: 'บันทึกได้ในไม่กี่วินาที พร้อมปุ่มเช็กอินวันไม่ใช้เงินและโล่กู้วันเมื่อลืมจด เพื่อให้การดูแลเงินเป็นเรื่องสบายใจ',
  },
  {
    icon: Wallet,
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300',
    title: 'กันเงินเก็บและบิลไว้ก่อนใช้',
    desc: 'ใส่รายรับ บิลประจำ และเป้าออม แล้วดูตัวเลขเดียวที่เข้าใจทันทีว่า "วันนี้ใช้ได้กี่บาท" โดยไม่ต้องมานั่งตั้งงบทุกหมวด',
  },
  {
    icon: ShieldCheck,
    color: 'text-sky-600 bg-sky-50 dark:bg-sky-500/15 dark:text-sky-300',
    title: 'คำนวณแม่น ไม่นับยอดซ้ำ',
    desc: 'แยกเงินที่สำรองจ่ายให้เพื่อนกับรายจ่ายส่วนตัวชัดเจน เพื่อนโอนคืนไม่เด้งเป็นรายรับปลอม และจ่ายบิลบัตรไม่นับรายจ่ายซ้ำ',
  },
  {
    icon: Lock,
    color: 'text-violet-600 bg-violet-50 dark:bg-violet-500/15 dark:text-violet-300',
    title: 'เป็นส่วนตัวและใช้ได้แม้ไม่มีเน็ต',
    desc: 'จดได้ทันทีแม้ตอนออฟไลน์ ข้อมูลอยู่ในเครื่องของคุณก่อนเสมอ พร้อมรหัส PIN โหมดซ่อนตัวเลข และซิงก์ข้ามเครื่องเมื่อพร้อม',
  },
];

export function WhyBestModal({ isOpen, onClose }: WhyBestModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.97 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-rose-50 dark:bg-rose-500/15 text-rose-500 flex items-center justify-center">
              <Heart className="w-4 h-4 fill-current" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                เกี่ยวกับจดเงิน
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                ออกแบบให้จดง่ายและออมได้จริงทุกวัน
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="p-4 rounded-2xl border border-slate-100 dark:border-zinc-800/80 bg-slate-50/70 dark:bg-zinc-900/50 flex items-start gap-3.5"
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <span className="text-xs text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
            จดเงินทุกวัน ออมได้จริง
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"
          >
            เข้าใจแล้ว
          </button>
        </div>
      </motion.div>
    </div>
  );
}
