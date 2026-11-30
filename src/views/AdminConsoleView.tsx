import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AdminTelemetrySummary, AuthUserSession } from '../types/sync';
import {
  adminDeleteUserAccount,
  adminRestoreUserAccount,
  fetchAdminTelemetry,
} from '../services/authService';
import { MASTER_BACKEND_APPS_SCRIPT_CODE } from '../services/masterBackendAppsScript';

interface AdminConsoleViewProps {
  authSession: AuthUserSession | null;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function AdminConsoleView({ authSession, onNotify }: AdminConsoleViewProps) {
  const [data, setData] = useState<AdminTelemetrySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMasterCode, setShowMasterCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    userId: string;
    username: string;
  } | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const summary = await fetchAdminTelemetry();
      setData(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลระบบได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authSession?.role === 'admin') {
      void loadTelemetry();
    }
  }, [authSession?.role, loadTelemetry]);

  if (!authSession || authSession.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto p-6 rounded-3xl bg-white dark:bg-[#141418] border border-rose-200 dark:border-rose-900/50 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900 dark:text-zinc-100">
          เฉพาะผู้ดูแลระบบ
        </h1>
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          หน้านี้แสดงเฉพาะสถิติภาพรวมการทำงานของระบบ ไม่เปิดเผยข้อมูลการเงินส่วนตัวของผู้ใช้งาน
        </p>
      </div>
    );
  }

  const handleCopyMasterScript = async () => {
    try {
      await navigator.clipboard.writeText(MASTER_BACKEND_APPS_SCRIPT_CODE);
      setCopied(true);
      onNotify?.('คัดลอกโค้ดสคริปต์หลังบ้านแล้ว', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotify?.('ไม่สามารถคัดลอกได้ กรุณาคัดลอกจากกล่องโค้ดด้านล่าง', 'error');
    }
  };

  const handleDownloadAntigravityZip = () => {
    const a = document.createElement('a');
    a.href = '/api/dev/export-project-zip';
    a.download = 'jodngoen-antigravity-project.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify?.('กำลังดาวน์โหลดซอร์สโค้ดโปรเจกต์ (.zip — ล้าง .env และความลับออกทั้งหมดแล้ว)', 'success');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-10 h-10 rounded-2xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-zinc-100">
              ผู้ดูแลระบบ
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              สถิติภาพรวมการทำงานของระบบ ไม่แสดงยอดเงินส่วนตัวของผู้ใช้
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadAntigravityZip}
            className="h-10 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            ดาวน์โหลดซอร์สโค้ด ZIP
          </button>
          <button
            type="button"
            onClick={() => void loadTelemetry()}
            disabled={loading}
            className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#141418] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรช
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-emerald-500" /> ผู้ใช้ทั้งหมด / 24 ชม.
              </div>
              <div className="text-xl font-extrabold text-slate-900 dark:text-zinc-100 mt-1 tabular-nums">
                {data.totalUsers} <span className="text-xs font-semibold text-emerald-600">({data.activeTodayUsers} วันนี้)</span>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-sky-500" /> ซิงก์สำเร็จ / ผิดพลาด
              </div>
              <div className="text-xl font-extrabold text-slate-900 dark:text-zinc-100 mt-1 tabular-nums">
                {data.totalSyncSuccess}{' '}
                <span className="text-xs font-semibold text-rose-500">/ {data.totalSyncError}</span>
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-violet-500" /> พื้นที่คลาวด์รวม
              </div>
              <div className="text-xl font-extrabold text-slate-900 dark:text-zinc-100 mt-1 tabular-nums">
                {data.totalPayloadKB} KB
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800">
              <div className="text-xs text-slate-500">โหมดหลังบ้านปัจจุบัน</div>
              <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-1.5">
                {data.backendMode === 'master_sheet_hmac'
                  ? 'Google Sheets หลังบ้าน'
                  : 'คลังข้อมูลเซิร์ฟเวอร์'}
              </div>
            </div>
          </div>

          {/* Hourly Flow Chart */}
          <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 mb-3">
              ปริมาณการซิงก์ 12 ชั่วโมงล่าสุด
            </h2>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.hourlyFlow}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="syncSuccess" name="สำเร็จ" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="syncError" name="ผิดพลาด" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* User Registry Metadata Table */}
          <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5 space-y-3 overflow-x-auto">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
              รายชื่อผู้ใช้
            </h2>
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500">
                  <th className="py-2 pr-3">ผู้ใช้</th>
                  <th className="py-2 pr-3">ช่องทาง</th>
                  <th className="py-2 pr-3">สิทธิ์</th>
                  <th className="py-2 pr-3">สถานะบัญชี</th>
                  <th className="py-2 pr-3 text-right">ชุดข้อมูล</th>
                  <th className="py-2 pr-3 text-right">รายการ</th>
                  <th className="py-2 pr-3 text-right">ซิงก์ล่าสุด</th>
                  <th className="py-2 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => {
                  const del = u.accountDeletion;
                  const status = del?.status || 'active';
                  const isSelf = u.immutableUserId === authSession.immutableUserId;
                  const daysLeft =
                    status === 'pending_deletion' && del?.scheduledDeleteAt
                      ? Math.max(
                          0,
                          Math.ceil(
                            (Date.parse(del.scheduledDeleteAt) - Date.now()) /
                              (24 * 60 * 60 * 1000)
                          )
                        )
                      : 0;
                  const isBusy = actionBusyId === u.immutableUserId;

                  return (
                    <tr
                      key={u.immutableUserId}
                      className="border-b border-slate-100 dark:border-zinc-800/60 align-top"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-slate-900 dark:text-zinc-100">
                          @{u.username}
                        </div>
                        {u.displayName && u.displayName !== u.username && (
                          <div className="text-[11px] text-slate-400">{u.displayName}</div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-zinc-300">
                        {u.authProvider}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                            u.role === 'admin'
                              ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {u.role === 'admin' ? 'ผู้ดูแล' : 'ผู้ใช้'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 space-y-1">
                        {status === 'active' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            ปกติ
                          </span>
                        )}
                        {status === 'pending_deletion' && (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                <AlertTriangle className="w-3 h-3" />
                                รอลบ (เหลือ {daysLeft} วัน)
                              </span>
                              {del?.appealedAt && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                                  มีอุทธรณ์
                                </span>
                              )}
                            </div>
                            {del?.appealedAt && del.appealMessage && (
                              <div className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 text-[11px] text-indigo-900 dark:text-indigo-200 max-w-xs">
                                คำร้อง: &ldquo;{del.appealMessage}&rdquo;
                              </div>
                            )}
                          </div>
                        )}
                        {status === 'deleted' && (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                              ถูกลบแล้ว
                            </span>
                            <div className="text-[11px] text-slate-400">
                              {del?.deletedBy === 'self' ? 'ผู้ใช้ลบเอง' : 'แอดมินลบ (พ้น 15 วัน)'}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{u.chunkCount}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{u.txCount}</td>
                      <td className="py-2.5 pr-3 text-right text-slate-500">
                        {u.lastSyncAt ? new Date(u.lastSyncAt).toLocaleString('th-TH') : '-'}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {isSelf ? (
                          <span className="text-[11px] text-slate-400">-</span>
                        ) : status === 'deleted' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setActionBusyId(u.immutableUserId);
                              try {
                                await adminRestoreUserAccount(u.immutableUserId);
                                onNotify?.(`กู้คืนบัญชี @${u.username} เรียบร้อยแล้ว`, 'success');
                                await loadTelemetry();
                              } catch (err) {
                                onNotify?.(
                                  err instanceof Error ? err.message : 'ไม่สามารถกู้คืนบัญชีได้',
                                  'error'
                                );
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            กู้คืนบัญชี
                          </button>
                        ) : status === 'pending_deletion' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setActionBusyId(u.immutableUserId);
                              try {
                                await adminRestoreUserAccount(u.immutableUserId);
                                onNotify?.(`ยกเลิกการลบบัญชี @${u.username} เรียบร้อยแล้ว`, 'success');
                                await loadTelemetry();
                              } catch (err) {
                                onNotify?.(
                                  err instanceof Error ? err.message : 'ไม่สามารถยกเลิกการลบได้',
                                  'error'
                                );
                              } finally {
                                setActionBusyId(null);
                              }
                            }}
                            className="h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            ยกเลิกการลบ
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setDeleteTarget({
                                userId: u.immutableUserId,
                                username: u.username,
                              });
                              setDeleteReason('');
                            }}
                            className="h-7 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            ลบบัญชี
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {deleteTarget && (
              <div className="p-3.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2.5">
                <div className="text-xs font-bold text-rose-800 dark:text-rose-200">
                  กำหนดลบบัญชี @{deleteTarget.username} (แจ้งเตือนหน้าแรก + อุทธรณ์ได้ใน 15 วัน)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder="ระบุเหตุผลที่จะแสดงใน Notice หน้าแรกของผู้ใช้ (ไม่บังคับ)"
                    className="flex-1 h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusyId === deleteTarget.userId}
                      onClick={async () => {
                        setActionBusyId(deleteTarget.userId);
                        try {
                          await adminDeleteUserAccount(
                            deleteTarget.userId,
                            deleteReason.trim() || undefined
                          );
                          onNotify?.(
                            `ส่งแจ้งเตือนกำหนดลบบัญชี @${deleteTarget.username} (มีผลใน 15 วัน) แล้ว`,
                            'success'
                          );
                          setDeleteTarget(null);
                          setDeleteReason('');
                          await loadTelemetry();
                        } catch (err) {
                          onNotify?.(
                            err instanceof Error ? err.message : 'ไม่สามารถดำเนินการได้',
                            'error'
                          );
                        } finally {
                          setActionBusyId(null);
                        }
                      }}
                      className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold"
                    >
                      ยืนยันกำหนดลบ 15 วัน
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(null)}
                      className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    >
                      ยกเลิก
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Creator-Only Master Apps Script Blueprint */}
      <div className="rounded-2xl bg-white dark:bg-[#141418] border border-slate-200/80 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                สคริปต์เชื่อมต่อ Google Sheets หลังบ้าน
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                สำหรับผู้สร้างระบบนำไปติดตั้งบน Google Sheet ส่วนตัว
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMasterCode((v) => !v)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold"
            >
              {showMasterCode ? 'ซ่อนโค้ด' : 'ดูโค้ด'}
            </button>
            <button
              type="button"
              onClick={handleCopyMasterScript}
              className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'คัดลอกแล้ว' : 'คัดลอกโค้ด'}
            </button>
          </div>
        </div>

        {showMasterCode && (
          <pre className="p-3 rounded-xl bg-slate-950 text-emerald-300 text-xs overflow-x-auto max-h-80 leading-relaxed">
            {MASTER_BACKEND_APPS_SCRIPT_CODE}
          </pre>
        )}
      </div>
    </div>
  );
}
