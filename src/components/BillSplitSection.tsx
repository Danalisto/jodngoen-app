import { useEffect, useState } from 'react';
import {
  Users,
  UserPlus,
  Trash2,
  CheckCircle2,
  Clock,
  Split,
  Equal,
} from 'lucide-react';
import {
  BillSplitInfo,
  BillSplitMethod,
  BillSplitMode,
  BillSplitReceivable,
} from '../types/finance';
import { formatBaht, generateId, roundSatang } from '../utils/format';

export interface SplitDraftParticipant {
  id: string;
  personName: string;
  amount: number;
  paidAmount?: number;
  note?: string;
  settled: boolean;
  settledAt?: string;
}

export interface SplitDraftState {
  enabled: boolean;
  mode: BillSplitMode;
  splitMethod: BillSplitMethod;
  participantCount: number;
  myPercent: number;
  myCustomShare: number;
  participants: SplitDraftParticipant[];
}

export function createEmptySplitDraft(): SplitDraftState {
  return {
    enabled: false,
    mode: 'guest',
    splitMethod: 'equal',
    participantCount: 2,
    myPercent: 50,
    myCustomShare: 0,
    participants: [],
  };
}

export function splitDraftFromBillSplitInfo(
  splitInfo: BillSplitInfo | undefined
): SplitDraftState {
  if (!splitInfo) return createEmptySplitDraft();
  const fullBill = splitInfo.totalBillAmount ?? splitInfo.totalPaidOut;
  const pct =
    fullBill > 0 ? Math.round((splitInfo.myActualShare / fullBill) * 100) : 50;
  return {
    enabled: true,
    mode: splitInfo.mode || (splitInfo.receivables.length > 0 ? 'host' : 'guest'),
    splitMethod: splitInfo.splitMethod || 'custom',
    participantCount:
      splitInfo.participantCount || Math.max(2, splitInfo.receivables.length + 1),
    myPercent: Math.min(100, Math.max(0, pct)),
    myCustomShare: splitInfo.myActualShare,
    participants: splitInfo.receivables.map((r) => ({
      id: r.id,
      personName: r.personName,
      amount: r.amount,
      paidAmount: r.paidAmount,
      note: r.note,
      settled: r.settled,
      settledAt: r.settledAt,
    })),
  };
}

export function computeSplitSummaryFromDraft(
  totalBillAmount: number,
  draft: SplitDraftState
): {
  totalBillAmount: number;
  totalPaidOut: number;
  myActualShare: number;
  totalFriendsShare: number;
  receivables: BillSplitReceivable[];
  splitInfo: BillSplitInfo | undefined;
} {
  if (!draft.enabled || totalBillAmount <= 0) {
    return {
      totalBillAmount,
      totalPaidOut: totalBillAmount,
      myActualShare: totalBillAmount,
      totalFriendsShare: 0,
      receivables: [],
      splitInfo: undefined,
    };
  }

  let myShare = totalBillAmount;
  if (draft.mode === 'guest') {
    if (draft.splitMethod === 'equal') {
      const n = Math.max(2, draft.participantCount || 2);
      myShare = Math.round((totalBillAmount / n) * 100) / 100;
    } else if (draft.splitMethod === 'percent') {
      const pct = Math.min(100, Math.max(0, draft.myPercent));
      myShare = Math.round(((totalBillAmount * pct) / 100) * 100) / 100;
    } else {
      myShare = Math.min(totalBillAmount, Math.max(0, draft.myCustomShare));
    }

    return {
      totalBillAmount,
      totalPaidOut: myShare,
      myActualShare: myShare,
      totalFriendsShare: Math.max(0, totalBillAmount - myShare),
      receivables: [],
      splitInfo: {
        mode: 'guest',
        splitMethod: draft.splitMethod,
        totalBillAmount,
        totalPaidOut: myShare,
        myActualShare: myShare,
        participantCount: draft.participantCount,
        receivables: [],
      },
    };
  }

  // Host mode: user paid totalBillAmount upfront
  const cleanParticipants = draft.participants.filter((p) => p.personName.trim());
  const friendsSum = roundSatang(
    cleanParticipants.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0)
  );
  myShare = roundSatang(Math.max(0, totalBillAmount - friendsSum));

  const receivables: BillSplitReceivable[] = cleanParticipants.map((p) => ({
    id: p.id || generateId('rcv'),
    personName: p.personName.trim(),
    amount: roundSatang(Math.max(0, Number(p.amount) || 0)),
    paidAmount: roundSatang(p.paidAmount ?? (p.settled ? p.amount : 0)),
    note: p.note?.trim() || undefined,
    settled: p.settled,
    settledAt: p.settledAt,
  }));

  return {
    totalBillAmount: roundSatang(totalBillAmount),
    totalPaidOut: roundSatang(totalBillAmount),
    myActualShare: myShare,
    totalFriendsShare: friendsSum,
    receivables,
    splitInfo: {
      mode: 'host',
      splitMethod: draft.splitMethod,
      totalBillAmount: roundSatang(totalBillAmount),
      totalPaidOut: roundSatang(totalBillAmount),
      myActualShare: myShare,
      participantCount: cleanParticipants.length + 1,
      receivables,
    },
  };
}

interface BillSplitSectionProps {
  totalBillAmount: number;
  draft: SplitDraftState;
  savedFriends: string[];
  onChange: (next: SplitDraftState) => void;
  onAddSavedFriend?: (name: string) => void;
  /** Hide settled toggle on recurring rule templates */
  isTemplate?: boolean;
}

export function BillSplitSection({
  totalBillAmount,
  draft,
  savedFriends,
  onChange,
  onAddSavedFriend,
  isTemplate = false,
}: BillSplitSectionProps) {
  const [newFriendInput, setNewFriendInput] = useState('');
  const [expandedNoteIds, setExpandedNoteIds] = useState<Record<string, boolean>>({});

  const summary = computeSplitSummaryFromDraft(totalBillAmount, draft);

  const redistributeHostEqually = (participants: SplitDraftParticipant[]) => {
    if (participants.length === 0 || totalBillAmount <= 0) return participants;
    const totalPeople = participants.length + 1; // friends + user
    const perPerson = roundSatang(totalBillAmount / totalPeople);
    return participants.map((p) => ({
      ...p,
      amount: perPerson,
    }));
  };

  // Auto-recalculate Host equal split whenever totalBillAmount changes
  useEffect(() => {
    if (
      !draft.enabled ||
      draft.mode !== 'host' ||
      draft.splitMethod !== 'equal' ||
      draft.participants.length === 0 ||
      totalBillAmount <= 0
    ) {
      return;
    }
    const perPerson = roundSatang(totalBillAmount / (draft.participants.length + 1));
    const needsUpdate = draft.participants.some(
      (p) => Math.abs((Number(p.amount) || 0) - perPerson) > 0.005
    );
    if (needsUpdate) {
      onChange({
        ...draft,
        participants: draft.participants.map((p) => ({ ...p, amount: perPerson })),
      });
    }
  }, [totalBillAmount, draft.enabled, draft.mode, draft.splitMethod, draft.participants.length]);

  const handleToggleEnabled = () => {
    if (!draft.enabled) {
      const defaultShare =
        totalBillAmount > 0 ? Math.round((totalBillAmount / 2) * 100) / 100 : 0;
      onChange({
        ...draft,
        enabled: true,
        myCustomShare: draft.myCustomShare > 0 ? draft.myCustomShare : defaultShare,
      });
    } else {
      onChange({ ...draft, enabled: false });
    }
  };

  const handleAddParticipant = (rawName: string) => {
    const name = rawName.trim();
    if (!name) return;
    if (draft.participants.some((p) => p.personName.trim().toLowerCase() === name.toLowerCase())) {
      return;
    }

    const nextList: SplitDraftParticipant[] = [
      ...draft.participants,
      {
        id: generateId('rcv'),
        personName: name,
        amount: 0,
        paidAmount: 0,
        settled: false,
      },
    ];

    const updatedList =
      draft.splitMethod === 'equal'
        ? redistributeHostEqually(nextList)
        : nextList;

    onChange({
      ...draft,
      participants: updatedList,
      participantCount: updatedList.length + 1,
    });
    if (onAddSavedFriend && !savedFriends.includes(name)) {
      onAddSavedFriend(name);
    }
    setNewFriendInput('');
  };

  const handleRemoveParticipant = (id: string) => {
    const filtered = draft.participants.filter((p) => p.id !== id);
    const updatedList =
      draft.splitMethod === 'equal'
        ? redistributeHostEqually(filtered)
        : filtered;
    onChange({
      ...draft,
      participants: updatedList,
      participantCount: Math.max(2, updatedList.length + 1),
    });
  };

  const handleUpdateParticipant = (
    id: string,
    patch: Partial<SplitDraftParticipant>
  ) => {
    onChange({
      ...draft,
      splitMethod: patch.amount !== undefined ? 'custom' : draft.splitMethod,
      participants: draft.participants.map((p) =>
        p.id === id ? { ...p, ...patch } : p
      ),
    });
  };

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50 overflow-hidden">
      {/* Header Toggle Row */}
      <button
        type="button"
        onClick={handleToggleEnabled}
        className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-100/70 dark:hover:bg-zinc-800/40 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
              draft.enabled
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-200/75 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
            }`}
          >
            <Users className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              หารบิลกับเพื่อน
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {draft.enabled
                ? draft.mode === 'host'
                  ? `เราออกให้ก่อน · ส่วนเรา ${formatBaht(summary.myActualShare)}`
                  : `จ่ายเฉพาะส่วนเรา · ${formatBaht(summary.myActualShare)}`
                : 'แยกยอดส่วนเราและติดตามเงินคืน'}
            </div>
          </div>
        </div>

        <span
          className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
            draft.enabled
              ? 'bg-indigo-600 justify-end'
              : 'bg-slate-300 dark:bg-zinc-700 justify-start'
          }`}
        >
          <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs" />
        </span>
      </button>

      {draft.enabled && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200/80 dark:border-zinc-800 space-y-3">
          {/* Mode Selector */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => onChange({ ...draft, mode: 'guest' })}
              className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all text-center ${
                draft.mode === 'guest'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
              }`}
            >
              จ่ายเฉพาะส่วนเรา
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...draft, mode: 'host' })}
              className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all text-center ${
                draft.mode === 'host'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
              }`}
            >
              เราออกให้ก่อน
            </button>
          </div>

          {draft.mode === 'guest' ? (
            <div className="space-y-3">
              {/* Split Method Tabs */}
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'equal', label: 'หารเท่ากัน' },
                    { id: 'percent', label: 'แบ่งตาม %' },
                    { id: 'custom', label: 'ระบุบาทเอง' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChange({ ...draft, splitMethod: m.id })}
                    className={`flex-1 h-8 rounded-lg text-xs font-medium border transition-colors ${
                      draft.splitMethod === m.id
                        ? 'border-slate-900 dark:border-zinc-200 bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {draft.splitMethod === 'equal' && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
                  <span className="text-xs text-slate-600 dark:text-zinc-300">
                    จำนวนคนหารทั้งหมด (รวมเรา)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => onChange({ ...draft, participantCount: n })}
                        className={`w-8 h-8 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                          draft.participantCount === n
                            ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                            : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                    <input
                      type="number"
                      min="2"
                      max="50"
                      value={draft.participantCount || ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          onChange({ ...draft, participantCount: 0 });
                          return;
                        }
                        const parsed = parseInt(raw, 10);
                        if (!Number.isNaN(parsed)) {
                          onChange({
                            ...draft,
                            participantCount: Math.min(50, Math.max(0, parsed)),
                          });
                        }
                      }}
                      onBlur={() =>
                        onChange({
                          ...draft,
                          participantCount: Math.min(50, Math.max(2, draft.participantCount || 2)),
                        })
                      }
                      aria-label="จำนวนคนหาร"
                      className="w-14 h-9 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-center text-base sm:text-xs font-semibold tabular-nums"
                    />
                  </div>
                </div>
              )}

              {draft.splitMethod === 'percent' && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
                  <span className="text-xs text-slate-600 dark:text-zinc-300">
                    สัดส่วนของเรา (%)
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="5"
                      max="95"
                      step="5"
                      value={draft.myPercent}
                      onChange={(e) =>
                        onChange({ ...draft, myPercent: Number(e.target.value) })
                      }
                      className="w-28 accent-indigo-600"
                    />
                    <span className="w-12 text-right text-xs font-bold tabular-nums text-slate-900 dark:text-zinc-100">
                      {draft.myPercent}%
                    </span>
                  </div>
                </div>
              )}

              {draft.splitMethod === 'custom' && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800">
                  <span className="text-xs text-slate-600 dark:text-zinc-300">
                    ยอดส่วนของเราเอง (บาท)
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={draft.myCustomShare || ''}
                    onChange={(e) =>
                      onChange({
                        ...draft,
                        myCustomShare: Math.max(0, parseFloat(e.target.value) || 0),
                      })
                    }
                    placeholder="0"
                    className="w-28 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-right text-base sm:text-sm font-semibold tabular-nums"
                  />
                </div>
              )}
            </div>
          ) : (
            /* Host Mode: Participant Breakdown List */
            <div className="space-y-3">
              {/* Frequent Friend Chips */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                  <span>เพื่อนที่หารบ่อย</span>
                  {draft.participants.length > 0 && totalBillAmount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...draft,
                          splitMethod: 'equal',
                          participants: redistributeHostEqually(draft.participants),
                        })
                      }
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <Equal className="w-3 h-3" />
                      หารเท่ากัน {draft.participants.length + 1} คน
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {savedFriends.map((friend) => {
                    const alreadyAdded = draft.participants.some(
                      (p) => p.personName.trim().toLowerCase() === friend.toLowerCase()
                    );
                    return (
                      <button
                        key={friend}
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => handleAddParticipant(friend)}
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                          alreadyAdded
                            ? 'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-500 opacity-60 cursor-default'
                            : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:border-indigo-400'
                        }`}
                      >
                        {alreadyAdded ? `✓ ${friend}` : `+ ${friend}`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Add Custom Friend Input */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newFriendInput}
                  onChange={(e) => setNewFriendInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddParticipant(newFriendInput);
                    }
                  }}
                  placeholder="พิมพ์ชื่อเพื่อน เช่น นัท, มิน"
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-base sm:text-xs text-slate-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => handleAddParticipant(newFriendInput)}
                  className="h-9 px-3 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  เพิ่ม
                </button>
              </div>

              {/* Participants List */}
              {draft.participants.length > 0 ? (
                <div className="space-y-2">
                  {draft.participants.map((p) => {
                    const showNote = Boolean(expandedNoteIds[p.id] || p.note);
                    return (
                      <div
                        key={p.id}
                        className="p-2.5 rounded-xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 space-y-2"
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={p.personName}
                            onChange={(e) =>
                              handleUpdateParticipant(p.id, { personName: e.target.value })
                            }
                            aria-label="ชื่อเพื่อน"
                            className="w-24 sm:w-28 h-9 px-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-base sm:text-xs font-semibold text-slate-900 dark:text-zinc-100 shrink-0"
                          />
                          <div className="relative flex-1 min-w-[96px]">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                              ฿
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={p.amount || ''}
                              onChange={(e) =>
                                handleUpdateParticipant(p.id, {
                                  amount: Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              aria-label={`ยอดของ ${p.personName}`}
                              className="w-full h-9 pl-6 pr-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-right text-base sm:text-xs font-bold tabular-nums text-slate-900 dark:text-zinc-100"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveParticipant(p.id)}
                            aria-label={`ลบ ${p.personName}`}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          {!showNote ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedNoteIds((prev) => ({ ...prev, [p.id]: true }))
                              }
                              className="text-xs text-slate-500 hover:text-slate-700 dark:text-zinc-400"
                            >
                              + โน้ต
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">โน้ตเพิ่มเติม</span>
                          )}

                          {!isTemplate && (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateParticipant(p.id, {
                                  settled: !p.settled,
                                  paidAmount: !p.settled ? p.amount : 0,
                                  settledAt: !p.settled ? new Date().toISOString() : undefined,
                                })
                              }
                              className={`h-7 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                                p.settled
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60'
                                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60'
                              }`}
                            >
                              {p.settled ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  คืนแล้ว
                                </>
                              ) : (
                                <>
                                  <Clock className="w-3 h-3" />
                                  รอเก็บ
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {showNote && (
                          <input
                            type="text"
                            value={p.note ?? ''}
                            onChange={(e) =>
                              handleUpdateParticipant(p.id, { note: e.target.value })
                            }
                            placeholder="เช่น สั่งเพิ่ม, ค่าส่ง..."
                            className="w-full h-9 px-2.5 rounded-lg border border-slate-100 dark:border-zinc-800/80 bg-slate-50/60 dark:bg-zinc-900/50 text-base sm:text-xs text-slate-600 dark:text-zinc-300 placeholder:text-slate-400"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 text-center text-xs text-slate-500 dark:text-zinc-400">
                  แตะชื่อเพื่อนด้านบนเพื่อระบุยอดที่ต้องคืน
                </div>
              )}
            </div>
          )}

          {/* Live Summary */}
          <div className="p-3 rounded-xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 grid grid-cols-3 gap-2 text-center tabular-nums">
            <div>
              <div className="text-xs text-slate-400 dark:text-zinc-500">จ่ายจริง</div>
              <div className="mt-0.5 text-xs font-bold text-slate-900 dark:text-zinc-100">
                {formatBaht(summary.totalPaidOut)}
              </div>
            </div>
            <div className="border-x border-slate-100 dark:border-zinc-800">
              <div className="text-xs text-slate-400 dark:text-zinc-500">ส่วนของเรา</div>
              <div className="mt-0.5 text-xs font-bold text-amber-600 dark:text-amber-400">
                {formatBaht(summary.myActualShare)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400 dark:text-zinc-500 flex items-center justify-center gap-0.5">
                <Split className="w-3 h-3" />
                {draft.mode === 'host' ? 'รอคืน' : 'ส่วนเพื่อน'}
              </div>
              <div className="mt-0.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                {formatBaht(summary.totalFriendsShare)}
              </div>
            </div>
          </div>

          {draft.mode === 'host' && summary.totalFriendsShare > totalBillAmount + 0.005 && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              ยอดรวมที่เพื่อนต้องคืน ({formatBaht(summary.totalFriendsShare)}) เกินยอดบิลเต็ม ({formatBaht(totalBillAmount)})
            </p>
          )}
          {draft.mode === 'host' && summary.receivables.length === 0 && (
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
              กรุณาเพิ่มชื่อเพื่อนอย่างน้อย 1 คนก่อนบันทึก
            </p>
          )}
        </div>
      )}
    </div>
  );
}
