import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Cloud,
  RefreshCw,
  Check,
  Copy,
  Link2,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  Trash2,
  RotateCcw,
  FileJson,
  Code2,
  Laptop,
  Smartphone,
  Tablet,
  Database,
  ShieldCheck,
  Activity,
  Image as ImageIcon,
  Timer,
  Sparkles,
  HelpCircle,
  UserCircle2,
  QrCode,
  Lock,
  Unlock,
  KeyRound,
  Eye,
  EyeOff,
  ExternalLink,
  Share2,
  Upload,
  ChevronDown,
  ChevronUp,
  LogOut,
  X,
  Shield,
  Zap,
  Mail,
  FileDown,
  Heart,
  Fingerprint,
  UserCheck,
} from 'lucide-react';
import { EmailDigestConfig, EmailDigestFrequency, LifeStage, Transaction, UserProfile } from '../types/finance';
import {
  AuditLogEntry,
  AuthUserSession,
  ConnectedDeviceRecord,
  DevicePlatform,
  DevicePreferences,
  GoogleWorkspaceSession,
  MediaOutboxItem,
  PinLockScope,
  SyncProviderMode,
  SyncTelemetry,
} from '../types/sync';
import {
  claimInitialAdminRole,
  deleteSelfAccount,
  isPopupGoogleOAuthAvailable,
  linkEmailOtpToCurrentAccount,
  logoutManagedAccount,
  sendEmailOtpCode,
  sendTestEmailDigest,
  updateManagedUsername,
} from '../services/authService';
import { APPS_SCRIPT_CODE } from '../services/appsScriptCode';
import {
  isValidAppsScriptUrl,
  MAX_CHUNK_CHARS,
  resolveActiveSyncTransport,
} from '../services/syncEngine';
import { getMediaLruStats } from '../services/idbStorage';
import {
  buildMagicPairingUrl,
  encodePairingCode,
  generateStrongPassphrase,
} from '../services/cryptoVault';
import {
  getConfiguredGoogleClientId,
  READABLE_SHEET_TITLE,
  SLIPS_FOLDER_NAME,
  VAULT_FILE_NAME,
} from '../services/googleWorkspaceSync';
import { formatBaht, formatRelativeThaiTime } from '../utils/format';
import { ThemePickerBar, formatThaiGreetingName } from './ThemePickerBar';

interface SettingsSyncViewProps {
  userProfile: UserProfile;
  devicePrefs: DevicePreferences;
  telemetry: SyncTelemetry;
  transactions: Transaction[];
  connectedDevices: ConnectedDeviceRecord[];
  auditLog: AuditLogEntry[];
  mediaOutboxItems: MediaOutboxItem[];
  googleSession: GoogleWorkspaceSession;
  isGoogleConnecting: boolean;
  e2eePassphrase: string | null;
  authSession?: AuthUserSession | null;
  canClaimInitialAdmin?: boolean;
  hasDemoData: boolean;
  yearMonth: string;
  onReopenOnboarding: () => void;
  onStartTour: () => void;
  onOpenAuthModal?: () => void;
  onAuthSessionChanged?: (session: AuthUserSession | null) => void;
  onConfigurePinLock?: (pin: string, scope: PinLockScope, autoMaskAmounts: boolean) => Promise<boolean>;
  onDisablePinLock?: () => void;
  onUpdateEmailDigest?: (config: EmailDigestConfig) => Promise<boolean>;
  onOpenExportModal?: () => void;
  onOpenWhyBest?: () => void;
  onUpdateDevicePrefs: (patch: Partial<DevicePreferences>) => void;
  onTestConnection: (urlOverride?: string) => Promise<{ ok: boolean; message: string }>;
  onForceSync: () => Promise<boolean>;
  onConnectGoogleWorkspace: () => Promise<{ ok: boolean; message: string }>;
  onDisconnectGoogleWorkspace: () => Promise<void>;
  onConfigureE2EE: (
    enabled: boolean,
    passphrase: string,
    mirrorPlaintextSheet?: boolean
  ) => boolean;
  onUnlockE2EE: (passphrase: string) => Promise<boolean>;
  onLockE2EE: () => void;
  onImportPairingCode: (rawInput: string) => boolean;
  onExportVaultFile: (useE2EE: boolean, overridePassphrase?: string) => Promise<boolean>;
  onImportVaultFile: (
    rawText: string,
    passphrase?: string
  ) => Promise<{ ok: boolean; needsPassphrase?: boolean; message: string }>;
  onClearDemoData: () => void;
  onLoadDemoData: (yearMonth: string) => void;
  onClearAllLocalData: () => void;
  onNotify: (msg: string) => void;
  isPrivacyBlurred?: boolean;
}

type SyncCenterTab = 'managed' | 'google' | 'qr_e2ee' | 'apps_script';

type WorkspaceConfirmAction =
  | null
  | {
      kind: 'connect_google' | 'manual_sync' | 'disconnect_google';
      title: string;
      description: string;
      affectedItems: string[];
      confirmLabel: string;
      tone?: 'primary' | 'danger';
    };

const LIFE_STAGE_LABELS: Record<LifeStage, string> = {
  student: 'นักศึกษา',
  salaried: 'พนักงานประจำ',
  freelance: 'ฟรีแลนซ์',
  business_owner: 'เจ้าของกิจการ / บอส',
};

const HEARTBEAT_OPTIONS = [
  { value: 30, label: 'ทุก 30 วินาที' },
  { value: 60, label: 'ทุก 1 นาที' },
  { value: 120, label: 'ทุก 2 นาที (แนะนำ)' },
  { value: 300, label: 'ทุก 5 นาที' },
];

const PLATFORM_OPTIONS: DevicePlatform[] = ['iPhone', 'iPad', 'MacBook', 'Web'];

export function SettingsSyncView({
  userProfile,
  devicePrefs,
  telemetry,
  transactions,
  connectedDevices,
  auditLog,
  mediaOutboxItems,
  googleSession,
  isGoogleConnecting,
  e2eePassphrase,
  authSession = null,
  canClaimInitialAdmin = false,
  hasDemoData,
  yearMonth,
  onReopenOnboarding,
  onStartTour,
  onOpenAuthModal,
  onAuthSessionChanged,
  onConfigurePinLock,
  onDisablePinLock,
  onUpdateEmailDigest,
  onOpenExportModal,
  onOpenWhyBest,
  onUpdateDevicePrefs,
  onTestConnection,
  onForceSync,
  onConnectGoogleWorkspace,
  onDisconnectGoogleWorkspace,
  onConfigureE2EE,
  onUnlockE2EE,
  onLockE2EE,
  onImportPairingCode,
  onExportVaultFile,
  onImportVaultFile,
  onClearDemoData,
  onLoadDemoData,
  onClearAllLocalData,
  onNotify,
  isPrivacyBlurred = false,
}: SettingsSyncViewProps) {
  const fmt = (n: number) => (isPrivacyBlurred ? '฿ •••' : formatBaht(n));
  const [activeModeTab, setActiveModeTab] = useState<SyncCenterTab>(() =>
    devicePrefs.syncMode === 'apps_script'
      ? 'apps_script'
      : devicePrefs.syncMode === 'google_drive'
        ? 'google'
        : 'managed'
  );
  const [showAdvancedSync, setShowAdvancedSync] = useState(
    () => devicePrefs.syncMode === 'google_drive' || devicePrefs.syncMode === 'apps_script'
  );
  const [urlDraft, setUrlDraft] = useState(devicePrefs.scriptUrl);
  const [deviceNameDraft, setDeviceNameDraft] = useState(devicePrefs.deviceName);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showFullCode, setShowFullCode] = useState(false);
  const [showSelfHostGuide, setShowSelfHostGuide] = useState(false);
  const [showTelemetryDetails, setShowTelemetryDetails] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Managed Account & Changeable Username states (Phase 12)
  const [editingUsername, setEditingUsername] = useState(false);
  const [newUsernameDraft, setNewUsernameDraft] = useState(authSession?.username ?? '');
  const [accountBusy, setAccountBusy] = useState(false);
  const [linkingEmailOpen, setLinkingEmailOpen] = useState(false);
  const [linkEmailInput, setLinkEmailInput] = useState('');
  const [linkOtpSent, setLinkOtpSent] = useState(false);
  const [linkOtpCode, setLinkOtpCode] = useState('');
  const [linkOtpChallenge, setLinkOtpChallenge] = useState<string | undefined>(undefined);
  const [linkDevCode, setLinkDevCode] = useState<string | null>(null);

  // Self-Delete Account states
  const [selfDeleteOpen, setSelfDeleteOpen] = useState(false);
  const [selfDeletePassword, setSelfDeletePassword] = useState('');
  const [selfDeleteReason, setSelfDeleteReason] = useState('');
  const [selfDeleteError, setSelfDeleteError] = useState<string | null>(null);
  const [selfDeleteBusy, setSelfDeleteBusy] = useState(false);

  // PIN Lock & Privacy Blur states (Phase 12)
  const [pinDraft, setPinDraft] = useState('');
  const [pinScopeDraft, setPinScopeDraft] = useState<PinLockScope>(
    devicePrefs.pinScope ?? 'sensitive_only'
  );

  // Automated Email Digest states (Phase 12)
  const [digestEnabled, setDigestEnabled] = useState(
    Boolean(userProfile.emailDigest?.enabled)
  );
  const [digestEmail, setDigestEmail] = useState(
    userProfile.emailDigest?.email || authSession?.email || ''
  );
  const [digestFrequency, setDigestFrequency] = useState<EmailDigestFrequency>(
    userProfile.emailDigest?.frequency ?? 'weekly'
  );
  const [digestPreferredHour, setDigestPreferredHour] = useState<number>(
    userProfile.emailDigest?.preferredHourLocal ?? 21
  );
  const [digestBusy, setDigestBusy] = useState(false);

  // E2EE form states
  const [passphraseInput, setPassphraseInput] = useState(e2eePassphrase ?? '');
  const [unlockInput, setUnlockInput] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [includeE2EEInQr, setIncludeE2EEInQr] = useState(true);

  // Magic QR Pairing state (stable timestamp prevents infinite QR re-render loop)
  const [qrCreatedAt, setQrCreatedAt] = useState<string>(() => new Date().toISOString());
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedPairCode, setCopiedPairCode] = useState(false);
  const [pairingInput, setPairingInput] = useState('');

  // Vault .cfo.json Import/Export state
  const vaultFileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingVaultFileText, setPendingVaultFileText] = useState<string | null>(null);
  const [pendingVaultFileName, setPendingVaultFileName] = useState<string>('');
  const [vaultDecryptPass, setVaultDecryptPass] = useState('');
  const [vaultExportEncrypt, setVaultExportEncrypt] = useState(devicePrefs.e2eeEnabled);
  const [vaultExportPass, setVaultExportPass] = useState(e2eePassphrase ?? '');

  // Explicit Workspace Confirmation Dialog (mandatory before mutating Google Drive/Sheets data)
  const [confirmAction, setConfirmAction] = useState<WorkspaceConfirmAction>(null);

  const isBusy = telemetry.isSyncInFlight || isGoogleConnecting;
  const hasValidUrl = isValidAppsScriptUrl(urlDraft);
  const activeTransport = resolveActiveSyncTransport(
    devicePrefs,
    Boolean(authSession?.authenticated)
  );
  const lruStats = getMediaLruStats();
  const configuredClientId = getConfiguredGoogleClientId();

  useEffect(() => {
    setNewUsernameDraft(authSession?.username ?? '');
    if (!digestEmail && authSession?.email) {
      setDigestEmail(authSession.email);
    }
  }, [authSession?.username, authSession?.email]);

  useEffect(() => {
    setUrlDraft(devicePrefs.scriptUrl);
  }, [devicePrefs.scriptUrl]);

  useEffect(() => {
    if (e2eePassphrase) {
      setPassphraseInput(e2eePassphrase);
      setVaultExportPass(e2eePassphrase);
    }
  }, [e2eePassphrase]);

  // Refresh QR timestamp only when entering QR tab or when pairing credentials change
  useEffect(() => {
    if (activeModeTab === 'qr_e2ee') {
      setQrCreatedAt(new Date().toISOString());
    }
  }, [
    activeModeTab,
    devicePrefs.syncMode,
    devicePrefs.e2eeEnabled,
    devicePrefs.e2eeMirrorPlaintextSheet,
    includeE2EEInQr,
    e2eePassphrase,
    urlDraft,
  ]);

  // Generate Magic Pairing Payload + Offline Scannable QR Code (memoized, zero render loop)
  const pairingPayload = useMemo(
    () => ({
      v: 1 as const,
      syncMode: (
        devicePrefs.syncMode === 'local_only' && isValidAppsScriptUrl(urlDraft)
          ? 'apps_script'
          : devicePrefs.syncMode === 'local_only'
            ? 'google_drive'
            : devicePrefs.syncMode
      ) as SyncProviderMode,
      scriptUrl: isValidAppsScriptUrl(urlDraft) ? urlDraft.trim() : undefined,
      e2eeEnabled: devicePrefs.e2eeEnabled,
      e2eeKey:
        devicePrefs.e2eeEnabled && includeE2EEInQr && e2eePassphrase
          ? e2eePassphrase
          : undefined,
      e2eeMirrorPlaintextSheet: devicePrefs.e2eeMirrorPlaintextSheet,
      autoSyncEnabled: devicePrefs.autoSyncEnabled,
      heartbeatSec: devicePrefs.heartbeatSec,
      sourceDeviceName: devicePrefs.deviceName,
      createdAt: qrCreatedAt,
    }),
    [
      devicePrefs.syncMode,
      devicePrefs.e2eeEnabled,
      devicePrefs.e2eeMirrorPlaintextSheet,
      devicePrefs.autoSyncEnabled,
      devicePrefs.heartbeatSec,
      devicePrefs.deviceName,
      urlDraft,
      includeE2EEInQr,
      e2eePassphrase,
      qrCreatedAt,
    ]
  );

  const pairingCodeString = useMemo(() => encodePairingCode(pairingPayload), [pairingPayload]);
  const pairingFullUrl = useMemo(() => buildMagicPairingUrl(pairingPayload), [pairingPayload]);

  useEffect(() => {
    if (activeModeTab !== 'qr_e2ee') return;
    let cancelled = false;
    void QRCode.toDataURL(pairingFullUrl, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeModeTab, pairingFullUrl]);

  const handleSavePrefs = () => {
    const cleanUrl = urlDraft.trim();
    onUpdateDevicePrefs({
      scriptUrl: cleanUrl,
      syncMode: isValidAppsScriptUrl(cleanUrl) ? 'apps_script' : devicePrefs.syncMode,
      deviceName: deviceNameDraft.trim() || devicePrefs.deviceName,
    });
    setTestResult(null);
    onNotify('บันทึกการตั้งค่าเฉพาะอุปกรณ์นี้แล้ว');
  };

  const handleTest = async () => {
    const clean = urlDraft.trim();
    if (clean !== devicePrefs.scriptUrl || devicePrefs.syncMode !== 'apps_script') {
      onUpdateDevicePrefs({ scriptUrl: clean, syncMode: 'apps_script' });
    }
    const res = await onTestConnection(clean);
    setTestResult(res);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
      setCopiedCode(true);
      onNotify('คัดลอกโค้ด Code.gs เรียบร้อยแล้ว');
      window.setTimeout(() => setCopiedCode(false), 2400);
    } catch {
      onNotify('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาเลือกข้อความแล้วคัดลอก');
    }
  };

  const handleCopyPairing = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPairCode(true);
      onNotify(`คัดลอก${label}เรียบร้อยแล้ว`);
      window.setTimeout(() => setCopiedPairCode(false), 2200);
    } catch {
      onNotify('ไม่สามารถคัดลอกอัตโนมัติได้');
    }
  };

  const handleVaultFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = await onImportVaultFile(text);
      if (res.needsPassphrase) {
        setPendingVaultFileText(text);
        setPendingVaultFileName(file.name);
        setVaultDecryptPass('');
      }
    } catch {
      onNotify('ไม่สามารถอ่านไฟล์ที่เลือกได้');
    }
  };

  const handleDecryptPendingVault = async () => {
    if (!pendingVaultFileText) return;
    const res = await onImportVaultFile(pendingVaultFileText, vaultDecryptPass);
    if (res.ok) {
      setPendingVaultFileText(null);
      setPendingVaultFileName('');
      setVaultDecryptPass('');
    }
  };

  const requestConnectGoogle = () => {
    setConfirmAction({
      kind: 'connect_google',
      title: 'ยืนยันการเชื่อมต่อ Google Drive & Sheets',
      description:
        'แอปจะเชื่อมต่อโดยตรงจากเบราว์เซอร์ไปยังบัญชี Google ของคุณ เพื่อค้นหาหรือสร้างไฟล์สำรองส่วนตัวดังนี้:',
      affectedItems: [
        `ไฟล์สำรองส่วนตัว "${VAULT_FILE_NAME}" ในพื้นที่ส่วนตัวของ Google Drive`,
        `สเปรดชีต "${READABLE_SHEET_TITLE}" ใน Google Sheets สำหรับเปิดดูข้อมูลได้ทุกเมื่อ`,
        `โฟลเดอร์ "${SLIPS_FOLDER_NAME}" สำหรับเก็บรูปสลิปใบเสร็จ (เฉพาะไฟล์ที่แอปสร้าง)`,
      ],
      confirmLabel: 'ยืนยันและเชื่อมต่อ Google',
      tone: 'primary',
    });
  };

  const requestManualSync = () => {
    if (activeTransport === 'google_drive') {
      setConfirmAction({
        kind: 'manual_sync',
        title: 'ยืนยันการซิงก์ข้อมูลบน Google Drive & Sheets',
        description:
          'ระบบจะดึงข้อมูลล่าสุดมาผสานโดยไม่ทับรายการจากเครื่องอื่น แล้วอัปเดตไฟล์ส่วนตัวของคุณ:',
        affectedItems: [
          `อัปเดต "${VAULT_FILE_NAME}" (${devicePrefs.e2eeEnabled ? 'เข้ารหัสส่วนตัว' : 'ไฟล์สำรอง'})`,
          `อัปเดตตารางใน "${READABLE_SHEET_TITLE}" (${transactions.length} รายการ)`,
          ...(mediaOutboxItems.length > 0
            ? [`อัปโหลดรูปสลิปที่ค้างอยู่ ${mediaOutboxItems.length} ไฟล์`]
            : []),
        ],
        confirmLabel: 'ซิงก์ตอนนี้',
        tone: 'primary',
      });
      return;
    }
    void onForceSync();
  };

  const requestDisconnectGoogle = () => {
    setConfirmAction({
      kind: 'disconnect_google',
      title: 'ยกเลิกการเชื่อมต่อบัญชี Google บนเครื่องนี้?',
      description:
        'ข้อมูลในเครื่องนี้และไฟล์ใน Google Drive ของคุณจะไม่ถูกลบ เพียงแต่เครื่องนี้จะหยุดซิงก์ชั่วคราว',
      affectedItems: [
        'ล้างสิทธิ์การเชื่อมต่อชั่วคราวบนเครื่องนี้',
        'ข้อมูลบัญชีทั้งหมดในเครื่องยังใช้งานแบบออฟไลน์ได้ตามปกติ',
      ],
      confirmLabel: 'ยืนยันยกเลิกการเชื่อมต่อ',
      tone: 'danger',
    });
  };

  const executeConfirmedAction = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    if (action.kind === 'connect_google') {
      await onConnectGoogleWorkspace();
    } else if (action.kind === 'manual_sync') {
      await onForceSync();
    } else if (action.kind === 'disconnect_google') {
      await onDisconnectGoogleWorkspace();
    }
  };

  const renderPlatformIcon = (platform: DevicePlatform) => {
    if (platform === 'iPhone')
      return <Smartphone className="w-4 h-4 text-slate-500 dark:text-zinc-400" />;
    if (platform === 'iPad')
      return <Tablet className="w-4 h-4 text-slate-500 dark:text-zinc-400" />;
    return <Laptop className="w-4 h-4 text-slate-500 dark:text-zinc-400" />;
  };

  const chunkUtilizationPct = Math.min(
    100,
    Math.round(
      (telemetry.lastPayloadChars / (Math.max(1, telemetry.lastChunkCount) * MAX_CHUNK_CHARS)) * 100
    )
  );

  const activeModeLabel =
    activeTransport === 'managed_cloud'
      ? 'คลาวด์อัตโนมัติ'
      : activeTransport === 'google_drive'
        ? 'Google Drive ส่วนตัว'
        : activeTransport === 'apps_script'
          ? 'Google Apps Script'
          : 'เก็บในเครื่องนี้';

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Section 0: Profile & Quick Help */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 flex items-center justify-center shrink-0">
            <UserCircle2 className="w-6 h-6 text-slate-700 dark:text-zinc-200" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 truncate">
              {formatThaiGreetingName(userProfile.name) || 'โปรไฟล์ของคุณ'} · {LIFE_STAGE_LABELS[userProfile.lifeStage]}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              รายรับตั้งต้น {fmt(userProfile.primaryMonthlyIncome)}/เดือน · เป้าออม{' '}
              {fmt(userProfile.monthlySavingsTarget)}/เดือน
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onStartTour}
            className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <HelpCircle className="w-4 h-4 text-slate-500" />
            วิธีใช้งาน
          </button>
          <button
            type="button"
            onClick={onReopenOnboarding}
            className="h-10 px-4 rounded-xl app-accent-btn text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            ตั้งค่าเริ่มต้นใหม่
          </button>
        </div>
      </section>

      {/* Section 0.5: Theme Studio + Instant Capture Preference */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-5">
        <ThemePickerBar
          variant="studio"
          themeId={devicePrefs.themeId}
          darkMode={devicePrefs.darkMode}
          onSelectTheme={(themeId) => onUpdateDevicePrefs({ themeId })}
          onToggleDarkMode={() => onUpdateDevicePrefs({ darkMode: !devicePrefs.darkMode })}
        />

        <div className="pt-4 border-t border-slate-100 dark:border-zinc-800/80 flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl app-accent-soft flex items-center justify-center shrink-0 mt-0.5">
              <Zap className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                เปิดช่องจดด่วนทันทีเมื่อเปิดแอป
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                เปิดช่องพิมพ์สั้นทันทีเพื่อให้จดรายจ่ายเสร็จภายในไม่กี่วินาที
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={devicePrefs.instantCaptureOnOpen !== false}
            aria-label="เปิดช่องจดด่วนทันทีเมื่อเปิดแอป"
            onClick={() =>
              onUpdateDevicePrefs({
                instantCaptureOnOpen: devicePrefs.instantCaptureOnOpen === false,
              })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              devicePrefs.instantCaptureOnOpen !== false
                ? 'bg-emerald-500'
                : 'bg-slate-200 dark:bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                devicePrefs.instantCaptureOnOpen !== false ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* E2EE Unlock Banner */}
      {devicePrefs.e2eeEnabled && !e2eePassphrase && (
        <section className="p-4 sm:p-5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                ปลดล็อกรหัสลับคลาวด์
              </h3>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/80 mt-0.5">
                กรอกรหัสผ่านเพื่อถอดรหัสและซิงก์ข้อมูลในรอบนี้
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="password"
              value={unlockInput}
              onChange={(e) => setUnlockInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && unlockInput.trim().length >= 4) {
                  void onUnlockE2EE(unlockInput).then((ok) => {
                    if (ok) setUnlockInput('');
                  });
                }
              }}
              placeholder="กรอกรหัสผ่านลับ"
              className="h-10 px-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-950 text-base sm:text-sm text-slate-900 dark:text-zinc-100 w-44 sm:w-52"
            />
            <button
              type="button"
              onClick={() =>
                void onUnlockE2EE(unlockInput).then((ok) => {
                  if (ok) setUnlockInput('');
                })
              }
              className="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Unlock className="w-3.5 h-3.5" />
              ปลดล็อก
            </button>
          </div>
        </section>
      )}

      {/* Section 1: Cloud Sync & Backup */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                <Cloud className="w-4 h-4 text-emerald-500" />
                ซิงก์และสำรองข้อมูล
              </h2>
              {devicePrefs.e2eeEnabled && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                  <Lock className="w-3 h-3" />
                  เข้ารหัสส่วนตัว
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-1.5">
              {telemetry.phase === 'offline' ? (
                <WifiOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : telemetry.phase === 'error' ? (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              ) : telemetry.phase === 'waiting_idle_gate' ? (
                <Timer className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              ) : telemetry.lastSyncedAt ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <Shield className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span>
                {telemetry.phase === 'offline'
                  ? 'ออฟไลน์ · บันทึกไว้ในเครื่องแล้ว รอซิงก์เมื่อต่อเน็ต'
                  : telemetry.phase === 'error'
                    ? telemetry.errorMessage || 'ซิงก์ไม่สำเร็จ'
                    : telemetry.phase === 'waiting_idle_gate'
                      ? `รอซิงก์ในอีก ${telemetry.idleGateCountdownSec} วิ`
                      : telemetry.lastSyncedAt
                        ? `${activeModeLabel} · ซิงก์ล่าสุด${formatRelativeThaiTime(telemetry.lastSyncedAt)}`
                        : `${activeModeLabel} · ข้อมูลส่วนตัวของคุณ`}
              </span>
            </p>
          </div>

          <button
            type="button"
            disabled={isBusy || activeTransport === 'none'}
            onClick={requestManualSync}
            className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 dark:bg-zinc-100 dark:hover:bg-white dark:disabled:bg-zinc-800 text-white disabled:text-slate-400 dark:text-zinc-950 dark:disabled:text-zinc-600 text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            ซิงก์ตอนนี้
          </button>
        </div>

        {/* Primary Managed Cloud Account Card (Always Visible) */}
        <div className="space-y-4">
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-emerald-50/75 via-white to-slate-50/80 dark:from-emerald-950/20 dark:via-zinc-900/70 dark:to-zinc-900/90 border border-emerald-200/70 dark:border-emerald-900/50 space-y-4">
              {authSession ? (
                <>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                          {authSession.displayName || authSession.username}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold">
                          @{authSession.username}
                        </span>
                        {authSession.role === 'admin' && (
                          <span className="px-2 py-0.5 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                            ผู้ดูแลระบบ
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        ซิงก์ข้อมูลส่วนตัวข้ามอุปกรณ์อัตโนมัติ
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateDevicePrefs({ syncMode: 'managed_cloud' });
                          onNotify('เปิดใช้งานซิงก์คลาวด์อัตโนมัติแล้ว');
                          void onForceSync();
                        }}
                        className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        ซิงก์ตอนนี้
                      </button>
                      <button
                        type="button"
                        disabled={accountBusy}
                        onClick={async () => {
                          setAccountBusy(true);
                          try {
                            await logoutManagedAccount();
                            onAuthSessionChanged?.(null);
                            if (devicePrefs.syncMode === 'managed_cloud') {
                              onUpdateDevicePrefs({ syncMode: 'local_only' });
                            }
                            onNotify('ออกจากระบบเรียบร้อยแล้ว (ข้อมูลในเครื่องยังอยู่ครบ)');
                          } finally {
                            setAccountBusy(false);
                          }
                        }}
                        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-600 dark:text-zinc-300 inline-flex items-center gap-1.5"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        ออกจากระบบ
                      </button>
                    </div>
                  </div>

                  {/* Changeable @username, Gmail Linking & Admin Claim */}
                  <div className="pt-3 border-t border-slate-200/70 dark:border-zinc-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        {!editingUsername ? (
                          <button
                            type="button"
                            onClick={() => setEditingUsername(true)}
                            className="text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:underline"
                          >
                            เปลี่ยนชื่อผู้ใช้
                          </button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={newUsernameDraft}
                              onChange={(e) => setNewUsernameDraft(e.target.value)}
                              placeholder="พิมพ์ชื่อผู้ใช้ใหม่"
                              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-base sm:text-sm"
                            />
                            <button
                              type="button"
                              disabled={accountBusy}
                              onClick={async () => {
                                setAccountBusy(true);
                                try {
                                  const updated = await updateManagedUsername({
                                    username: newUsernameDraft.trim(),
                                  });
                                  onAuthSessionChanged?.(updated);
                                  setEditingUsername(false);
                                  onNotify(`เปลี่ยนชื่อผู้ใช้เป็น @${updated.username} เรียบร้อยแล้ว`);
                                } catch (err) {
                                  onNotify(
                                    err instanceof Error ? err.message : 'ไม่สามารถเปลี่ยนชื่อผู้ใช้ได้'
                                  );
                                } finally {
                                  setAccountBusy(false);
                                }
                              }}
                              className="h-9 px-3 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold"
                            >
                              บันทึก
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUsername(false);
                                setNewUsernameDraft(authSession.username);
                              }}
                              className="h-9 px-2.5 text-xs text-slate-500"
                            >
                              ยกเลิก
                            </button>
                          </div>
                        )}

                        {authSession.email ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
                            <Mail className="w-3.5 h-3.5" />
                            {authSession.email}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setLinkingEmailOpen((v) => !v)}
                            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            เชื่อมอีเมล Google / Gmail
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setSelfDeleteOpen((v) => !v);
                            setSelfDeleteError(null);
                            setSelfDeletePassword('');
                          }}
                          className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          ลบบัญชีผู้ใช้
                        </button>
                      </div>

                      {canClaimInitialAdmin && authSession.role !== 'admin' && (
                        <button
                          type="button"
                          disabled={accountBusy}
                          onClick={async () => {
                            setAccountBusy(true);
                            try {
                              const upgraded = await claimInitialAdminRole();
                              onAuthSessionChanged?.(upgraded);
                              onNotify('รับสิทธิ์ผู้ดูแลระบบเรียบร้อยแล้ว');
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : 'ไม่สามารถรับสิทธิ์ผู้ดูแลได้'
                              );
                            } finally {
                              setAccountBusy(false);
                            }
                          }}
                          className="h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          รับสิทธิ์ผู้ดูแลระบบ
                        </button>
                      )}
                    </div>

                    {linkingEmailOpen && !authSession.email && (
                      <div className="p-3 rounded-xl bg-white/90 dark:bg-zinc-900/90 border border-emerald-200/80 dark:border-emerald-900/50 space-y-2.5">
                        {!linkOtpSent ? (
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="email"
                              value={linkEmailInput}
                              onChange={(e) => setLinkEmailInput(e.target.value)}
                              placeholder="กรอกอีเมล Gmail ของคุณ เช่น yourname@gmail.com"
                              className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-base sm:text-xs"
                            />
                            <button
                              type="button"
                              disabled={accountBusy || !linkEmailInput.includes('@')}
                              onClick={async () => {
                                setAccountBusy(true);
                                try {
                                  const res = await sendEmailOtpCode(linkEmailInput.trim());
                                  setLinkOtpSent(true);
                                  setLinkOtpChallenge(res.otpChallenge);
                                  setLinkDevCode(res.devPreviewCode ?? null);
                                  onNotify(res.message);
                                } catch (err) {
                                  onNotify(
                                    err instanceof Error ? err.message : 'ส่งรหัสยืนยันไม่สำเร็จ'
                                  );
                                } finally {
                                  setAccountBusy(false);
                                }
                              }}
                              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                            >
                              ส่งรหัส 6 หลักเข้า Gmail
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {linkDevCode && (
                              <button
                                type="button"
                                onClick={() => setLinkOtpCode(linkDevCode)}
                                className="text-xs font-semibold text-amber-700 dark:text-amber-300 underline"
                              >
                                รหัสทดสอบ: {linkDevCode} (แตะเพื่อกรอก)
                              </button>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={linkOtpCode}
                                onChange={(e) =>
                                  setLinkOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                                }
                                placeholder="รหัส 6 หลักจากอีเมล"
                                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-base sm:text-xs tracking-widest font-bold w-44"
                              />
                              <button
                                type="button"
                                disabled={accountBusy || linkOtpCode.length < 6}
                                onClick={async () => {
                                  setAccountBusy(true);
                                  try {
                                    const updated = await linkEmailOtpToCurrentAccount({
                                      email: linkEmailInput.trim(),
                                      otpCode: linkOtpCode.trim(),
                                      otpChallenge: linkOtpChallenge,
                                    });
                                    onAuthSessionChanged?.(updated);
                                    setLinkingEmailOpen(false);
                                    setLinkOtpSent(false);
                                    setLinkOtpCode('');
                                    onNotify(`เชื่อมอีเมล ${updated.email} เข้ากับบัญชีเรียบร้อยแล้ว`);
                                  } catch (err) {
                                    onNotify(
                                      err instanceof Error ? err.message : 'รหัสยืนยันไม่ถูกต้อง'
                                    );
                                  } finally {
                                    setAccountBusy(false);
                                  }
                                }}
                                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                              >
                                ยืนยันเชื่อมอีเมล
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setLinkOtpSent(false);
                                  setLinkOtpCode('');
                                }}
                                className="h-9 px-2 text-xs text-slate-500"
                              >
                                เปลี่ยนอีเมล
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {selfDeleteOpen && (
                      <div className="p-3.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-rose-800 dark:text-rose-200">
                              ยืนยันการลบบัญชีผู้ใช้ด้วยตนเอง (@{authSession.username})
                            </div>
                            <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                              เมื่อลบแล้วคุณจะออกจากระบบและไม่สามารถเข้าสู่ระบบด้วยบัญชีนี้ได้
                              หากเป็นการลบด้วยความไม่ตั้งใจ ผู้ดูแลระบบสามารถกู้คืนบัญชีให้คุณได้ในภายหลัง
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelfDeleteOpen(false)}
                            className="p-1 rounded-lg text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/40"
                            aria-label="ปิด"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {selfDeleteError && (
                          <div className="p-2 rounded-lg bg-rose-100 dark:bg-rose-900/40 text-xs text-rose-700 dark:text-rose-200 font-medium">
                            {selfDeleteError}
                          </div>
                        )}

                        <div className="space-y-2">
                          {authSession.hasPassword !== false ? (
                            <input
                              type="password"
                              value={selfDeletePassword}
                              onChange={(e) => setSelfDeletePassword(e.target.value)}
                              placeholder="กรอกรหัสผ่านของคุณเพื่อยืนยัน"
                              className="w-full h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                          ) : (
                            <input
                              type="text"
                              value={selfDeletePassword}
                              onChange={(e) => setSelfDeletePassword(e.target.value)}
                              placeholder={`พิมพ์ DELETE หรือ @${authSession.username} เพื่อยืนยัน`}
                              className="w-full h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                            />
                          )}
                          <input
                            type="text"
                            value={selfDeleteReason}
                            onChange={(e) => setSelfDeleteReason(e.target.value)}
                            placeholder="เหตุผลในการลบบัญชี (ไม่บังคับ)"
                            className="w-full h-9 px-3 rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-white dark:bg-zinc-900 text-base sm:text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={selfDeleteBusy || !selfDeletePassword.trim()}
                            onClick={async () => {
                              setSelfDeleteBusy(true);
                              setSelfDeleteError(null);
                              try {
                                await deleteSelfAccount(
                                  authSession.hasPassword !== false
                                    ? {
                                        password: selfDeletePassword,
                                        reason: selfDeleteReason.trim() || undefined,
                                      }
                                    : {
                                        confirmText: selfDeletePassword.trim(),
                                        reason: selfDeleteReason.trim() || undefined,
                                      }
                                );
                                setSelfDeleteOpen(false);
                                setSelfDeletePassword('');
                                setSelfDeleteReason('');
                                onAuthSessionChanged?.(null);
                                if (devicePrefs.syncMode === 'managed_cloud') {
                                  onUpdateDevicePrefs({ syncMode: 'local_only' });
                                }
                                onNotify(
                                  'ลบบัญชีผู้ใช้เรียบร้อยแล้ว (หากลบโดยไม่ตั้งใจ สามารถติดต่อผู้ดูแลระบบเพื่อกู้คืนได้)'
                                );
                              } catch (err) {
                                setSelfDeleteError(
                                  err instanceof Error ? err.message : 'ไม่สามารถลบบัญชีได้'
                                );
                              } finally {
                                setSelfDeleteBusy(false);
                              }
                            }}
                            className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {selfDeleteBusy ? 'กำลังลบ...' : 'ยืนยันลบบัญชี'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelfDeleteOpen(false)}
                            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-slate-600 dark:text-zinc-300"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 max-w-xl">
                    <div className="text-sm font-bold text-slate-900 dark:text-zinc-100">
                      เข้าสู่ระบบเพื่อซิงก์ข้ามเครื่องอัตโนมัติ
                    </div>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                      เข้าด้วยชื่อผู้ใช้ รหัสยืนยันทางอีเมล หรือ Google — ซิงก์ข้ามเครื่องได้ทันที
                    </p>
                  </div>
                  {onOpenAuthModal && (
                    <button
                      type="button"
                      onClick={onOpenAuthModal}
                      className="h-11 px-5 rounded-xl app-accent-btn text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
                    >
                      <UserCheck className="w-4 h-4" />
                      เข้าสู่ระบบ
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

        {/* Collapsible Advanced Sync Options Accordion */}
        <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
          <button
            type="button"
            onClick={() => {
              setShowAdvancedSync((prev) => {
                const next = !prev;
                if (next && activeModeTab === 'managed') {
                  setActiveModeTab('google');
                }
                return next;
              });
            }}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-900/60 transition-colors"
          >
            <span className="flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5 text-slate-400" />
              ตัวเลือกการซิงก์ขั้นสูง
            </span>
            {showAdvancedSync ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showAdvancedSync && (
            <div className="p-4 border-t border-slate-100 dark:border-zinc-800/80 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setActiveModeTab('google')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    activeModeTab === 'google'
                      ? 'border-slate-900 dark:border-zinc-100 bg-slate-900/[0.03] dark:bg-zinc-100/[0.06] ring-1 ring-slate-900 dark:ring-zinc-100'
                      : 'border-slate-200/80 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-900/60'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    Google Drive ส่วนตัว
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    ซิงก์ตรงเข้า Drive และ Sheet ของคุณ
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModeTab('qr_e2ee')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    activeModeTab === 'qr_e2ee'
                      ? 'border-slate-900 dark:border-zinc-100 bg-slate-900/[0.03] dark:bg-zinc-100/[0.06] ring-1 ring-slate-900 dark:ring-zinc-100'
                      : 'border-slate-200/80 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-900/60'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-indigo-500" />
                    สแกน QR & เข้ารหัส
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    จับคู่ข้ามเครื่องและไฟล์ .cfo.json
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModeTab('apps_script')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    activeModeTab === 'apps_script'
                      ? 'border-slate-900 dark:border-zinc-100 bg-slate-900/[0.03] dark:bg-zinc-100/[0.06] ring-1 ring-slate-900 dark:ring-zinc-100'
                      : 'border-slate-200/80 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-900/60'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5 text-slate-500" />
                    สคริปต์ส่วนตัว
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    เชื่อมต่อด้วยลิงก์สคริปต์เอง
                  </p>
                </button>
              </div>

              {/* MODE 1: Google Drive & Auto-Sheet Sync */}
              {activeModeTab === 'google' && (
                <div className="pt-1 space-y-4">
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    {googleSession.hasAccessToken
                      ? `เชื่อมต่อบัญชี Google แล้ว (${googleSession.email || devicePrefs.googleUserEmail})`
                      : googleSession.signedIn || devicePrefs.googleUserEmail
                        ? `พบการเชื่อมต่อเดิม (${googleSession.email || devicePrefs.googleUserEmail}) — กดยืนยันสิทธิ์เพื่อซิงก์ต่อ`
                        : 'ซิงก์ตรงเข้าบัญชี Google ส่วนตัวของคุณ'}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed max-w-2xl">
                    เชื่อมต่อโดยตรงจากเบราว์เซอร์ไปยัง{' '}
                    <strong className="text-slate-700 dark:text-zinc-200">
                      Google Drive ส่วนตัว
                    </strong>{' '}
                    และสร้างสเปรดชีต{' '}
                    <strong className="text-slate-700 dark:text-zinc-200">
                      “{READABLE_SHEET_TITLE}”
                    </strong>{' '}
                    ให้อัตโนมัติ เมื่อล็อกอินเครื่องอื่นจะพบข้อมูลเดิมทันทีโดยไม่ต้องคัดลอกลิงก์
                  </p>
                </div>

                {/* Official Google Sign-In Styled Button */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!googleSession.hasAccessToken ? (
                    isPopupGoogleOAuthAvailable() ? (
                      <button
                        type="button"
                        disabled={isGoogleConnecting}
                        onClick={requestConnectGoogle}
                        className="h-11 px-4 rounded-xl bg-white hover:bg-slate-50 dark:bg-zinc-950 dark:hover:bg-zinc-900 border border-slate-300 dark:border-zinc-700 text-slate-800 dark:text-zinc-100 text-xs font-semibold inline-flex items-center gap-2.5 shadow-xs transition-all active:scale-[0.99] disabled:opacity-60 whitespace-nowrap"
                      >
                        <svg
                          className="w-4 h-4 shrink-0"
                          viewBox="0 0 48 48"
                          aria-hidden="true"
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                        {isGoogleConnecting
                          ? 'กำลังเชื่อมต่อ Google...'
                          : googleSession.signedIn || devicePrefs.googleUserEmail
                            ? 'เชื่อมต่อ Google ต่อในเซสชันนี้'
                            : 'เชื่อมต่อ Google Drive ส่วนตัว'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (authSession) {
                            onUpdateDevicePrefs({ syncMode: 'managed_cloud' });
                            onNotify('บัญชีของคุณซิงก์เข้า Google Sheet แม่ให้อัตโนมัติอยู่แล้ว');
                            void onForceSync();
                          } else {
                            onOpenAuthModal?.();
                          }
                        }}
                        className="h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-xs whitespace-nowrap"
                      >
                        <Mail className="w-4 h-4 shrink-0" />
                        {authSession ? 'ซิงก์ด้วยบัญชีจดเงิน (เชื่อมแล้ว)' : 'เข้าสู่ระบบด้วยอีเมล Google'}
                      </button>
                    )
                  ) : (
                    <>
                      {devicePrefs.googleSpreadsheetUrl?.startsWith('https://') && (
                        <a
                          href={devicePrefs.googleSpreadsheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          เปิด Google Sheet ของฉัน
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={requestDisconnectGoogle}
                        className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-600 dark:text-zinc-300 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        ออกจากระบบ
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Connected Vault & Sheet Auto-Discovery Status Row */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200/70 dark:border-zinc-800/80 text-xs">
                <div className="flex items-start gap-2">
                  <ShieldCheck
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      devicePrefs.googleVaultFileId
                        ? 'text-emerald-500'
                        : 'text-slate-400 dark:text-zinc-500'
                    }`}
                  />
                  <div>
                    <div className="font-medium text-slate-800 dark:text-zinc-200">
                      ไฟล์สำรองส่วนตัว
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      {devicePrefs.googleVaultFileId
                        ? `เชื่อมต่อแล้ว (${VAULT_FILE_NAME})`
                        : 'สร้างและค้นหาอัตโนมัติในพื้นที่ส่วนตัว'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Database
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      devicePrefs.googleSpreadsheetId
                        ? 'text-emerald-500'
                        : 'text-slate-400 dark:text-zinc-500'
                    }`}
                  />
                  <div>
                    <div className="font-medium text-slate-800 dark:text-zinc-200">
                      ตาราง Google Sheet
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      {devicePrefs.googleSpreadsheetId
                        ? 'พร้อมเปิดดู/ดาวน์โหลดใน Google Drive'
                        : 'สร้างตารางรายรับ-รายจ่ายให้อัตโนมัติ'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Lock className="w-4 h-4 mt-0.5 text-indigo-500 shrink-0" />
                  <div>
                    <div className="font-medium text-slate-800 dark:text-zinc-200">
                      เชื่อมต่อตรงจากเบราว์เซอร์
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      เก็บสิทธิ์เชื่อมต่อไว้ชั่วคราวในหน่วยความจำเท่านั้น
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Expandable Self-Host Guide */}
            <div className="rounded-xl border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowSelfHostGuide((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-900/60 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                  คำแนะนำสำหรับติดตั้งบนโดเมนส่วนตัว
                </span>
                {showSelfHostGuide ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </button>
              {showSelfHostGuide && (
                <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-zinc-800/80 text-xs text-slate-600 dark:text-zinc-400 space-y-2 leading-relaxed">
                  <p>
                    สภาพแวดล้อมนี้ตั้งค่าเชื่อมต่อ Google Drive & Sheets ให้พร้อมแล้ว
                    {configuredClientId && (
                      <span className="ml-1 font-mono-code text-xs text-emerald-600 dark:text-emerald-400">
                        (พร้อมใช้งาน)
                      </span>
                    )}
                  </p>
                  <p>
                    หากนำไปติดตั้งบนโดเมนส่วนตัว ให้ตั้งค่า{' '}
                    <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-900 font-mono-code text-slate-800 dark:text-zinc-200">
                      VITE_GOOGLE_CLIENT_ID
                    </code>{' '}
                    ในไฟล์ <code className="font-mono-code">.env</code> และเพิ่มโดเมนใน Google Cloud Console
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODE 2: QR Pairing + Passphrase Encryption + Portable .cfo.json */}
        {activeModeTab === 'qr_e2ee' && (
          <div className="pt-1 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: QR Pairing Card */}
              <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 space-y-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-indigo-500" />
                    สแกน QR จับคู่ข้ามเครื่อง
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    ใช้กล้องมือถือสแกน QR นี้เพื่อย้ายการตั้งค่าซิงก์
                    {devicePrefs.e2eeEnabled ? ' และรหัสลับ' : ''} ข้ามเครื่องได้ทันที
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="p-2.5 rounded-2xl bg-white border border-slate-200 shadow-xs shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt="Magic Device Pairing QR Code"
                        className="w-40 h-40 block"
                      />
                    ) : (
                      <div className="w-40 h-40 flex items-center justify-center text-xs text-slate-400">
                        กำลังสร้าง QR...
                      </div>
                    )}
                  </div>

                  <div className="flex-1 w-full space-y-2.5">
                    {devicePrefs.e2eeEnabled && (
                      <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={includeE2EEInQr}
                          onChange={(e) => setIncludeE2EEInQr(e.target.checked)}
                          className="mt-0.5 rounded accent-slate-900 dark:accent-zinc-100"
                        />
                        <span>
                          แนบรหัสผ่านคลาวด์ใน QR นี้ด้วย (ปลดล็อกเครื่องใหม่ได้ทันทีโดยไม่ต้องพิมพ์รหัส)
                        </span>
                      </label>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyPairing(pairingCodeString, 'รหัสจับคู่')}
                        className="h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                      >
                        {copiedPairCode ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        คัดลอกรหัสจับคู่
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyPairing(pairingFullUrl, 'ลิงก์จับคู่ #pair')}
                        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        คัดลอกลิงก์
                      </button>
                    </div>
                  </div>
                </div>

                {/* Paste Pairing Code from another device */}
                <div className="pt-3 border-t border-slate-200/70 dark:border-zinc-800 space-y-2">
                  <label
                    htmlFor="pairing-code-input"
                    className="text-xs font-medium text-slate-700 dark:text-zinc-300 block"
                  >
                    หรือวางรหัสจับคู่ (`CFO-PAIR-...`) จากเครื่องอื่นที่นี่
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="pairing-code-input"
                      type="text"
                      value={pairingInput}
                      onChange={(e) => setPairingInput(e.target.value)}
                      placeholder="วางลิงก์ #pair=... หรือ CFO-PAIR-..."
                      className="flex-1 h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-base sm:text-xs font-mono-code text-slate-900 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      disabled={!pairingInput.trim()}
                      onClick={() => {
                        if (onImportPairingCode(pairingInput)) {
                          setPairingInput('');
                        }
                      }}
                      className="h-10 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      จับคู่เลย
                    </button>
                  </div>
                </div>
              </div>

              {/* Right: Passphrase Encryption Card */}
              <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                      <Lock className="w-4 h-4 text-emerald-500" />
                      เข้ารหัสลับก่อนขึ้นคลาวด์
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                      เข้ารหัสข้อมูลทั้งหมดในเครื่องก่อนส่งขึ้นคลาวด์ มีเพียงคุณที่รู้รหัสผ่านเท่านั้นที่เปิดอ่านได้
                    </p>
                  </div>
                  <span
                    className={`px-2 py-1 rounded-lg text-xs font-semibold shrink-0 ${
                      devicePrefs.e2eeEnabled
                        ? e2eePassphrase
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    {devicePrefs.e2eeEnabled
                      ? e2eePassphrase
                        ? 'เปิด & ปลดล็อกอยู่'
                        : 'เปิด (ล็อกอยู่)'
                      : 'ปิดอยู่'}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="e2ee-passphrase-input"
                      className="text-xs font-medium text-slate-700 dark:text-zinc-300"
                    >
                      รหัสผ่านลับสำหรับเข้ารหัส
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPassphraseInput(generateStrongPassphrase());
                        setShowPassphrase(true);
                      }}
                      className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      สุ่มรหัสปลอดภัย
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="e2ee-passphrase-input"
                      type={showPassphrase ? 'text' : 'password'}
                      value={passphraseInput}
                      onChange={(e) => setPassphraseInput(e.target.value)}
                      placeholder="ตั้งรหัสผ่านอย่างน้อย 4 ตัวอักษร..."
                      className="w-full h-10 pl-3 pr-10 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-base sm:text-xs font-mono-code text-slate-900 dark:text-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassphrase((v) => !v)}
                      aria-label={showPassphrase ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                    >
                      {showPassphrase ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-zinc-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={devicePrefs.e2eeMirrorPlaintextSheet}
                      onChange={(e) =>
                        onUpdateDevicePrefs({ e2eeMirrorPlaintextSheet: e.target.checked })
                      }
                      className="mt-0.5 rounded accent-slate-900 dark:accent-zinc-100"
                    />
                    <span>
                      ยังคงสะท้อนตารางอ่านได้ใน Google Sheet (หากไม่ติ๊ก Sheet จะเก็บเฉพาะข้อความแจ้งว่าเข้ารหัสแล้วเพื่อความเป็นส่วนตัวสูงสุด)
                    </span>
                  </label>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        onConfigureE2EE(
                          true,
                          passphraseInput,
                          devicePrefs.e2eeMirrorPlaintextSheet
                        )
                      }
                      className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      {devicePrefs.e2eeEnabled ? 'อัปเดตรหัสผ่านคลาวด์' : 'เปิดเข้ารหัสข้อมูล'}
                    </button>

                    {devicePrefs.e2eeEnabled && e2eePassphrase && (
                      <button
                        type="button"
                        onClick={onLockE2EE}
                        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-300"
                      >
                        ล็อกชั่วคราว
                      </button>
                    )}

                    {devicePrefs.e2eeEnabled && (
                      <button
                        type="button"
                        onClick={() => onConfigureE2EE(false, '')}
                        className="h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-medium"
                      >
                        ปิดการเข้ารหัส
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Portable Backup File (.cfo.json) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-200/70 dark:border-zinc-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    <FileJson className="w-4 h-4 text-sky-500" />
                    ไฟล์สำรองข้อมูลส่วนตัว
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    ส่งออกและนำเข้าแบบผสานข้อมูลอัตโนมัติ ไม่ทับรายการเดิม
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void onExportVaultFile(
                        vaultExportEncrypt,
                        vaultExportEncrypt ? vaultExportPass : undefined
                      )
                    }
                    className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    ส่งออก .cfo.json
                  </button>

                  <input
                    ref={vaultFileInputRef}
                    type="file"
                    accept=".json,.cfo.json,application/json"
                    onChange={(e) => void handleVaultFilePicked(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => vaultFileInputRef.current?.click()}
                    className="h-10 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-800 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    นำเข้า .cfo.json
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={vaultExportEncrypt}
                    onChange={(e) => setVaultExportEncrypt(e.target.checked)}
                    className="rounded accent-slate-900 dark:accent-zinc-100"
                  />
                  <span>เข้ารหัสไฟล์สำรองด้วยรหัสผ่าน</span>
                </label>

                {vaultExportEncrypt && (
                  <input
                    type="password"
                    value={vaultExportPass}
                    onChange={(e) => setVaultExportPass(e.target.value)}
                    placeholder="รหัสผ่านสำหรับไฟล์สำรอง"
                    className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-base sm:text-sm w-56 text-slate-900 dark:text-zinc-100"
                  />
                )}
              </div>

              {pendingVaultFileText && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-xs text-amber-900 dark:text-amber-200">
                    ไฟล์ <strong>{pendingVaultFileName}</strong> ถูกเข้ารหัสไว้ กรุณากรอกรหัสผ่านเพื่อเปิดอ่านและผสานข้อมูล
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={vaultDecryptPass}
                      onChange={(e) => setVaultDecryptPass(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleDecryptPendingVault();
                      }}
                      placeholder="รหัสผ่านไฟล์"
                      className="h-9 px-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-zinc-950 text-base sm:text-xs w-40"
                    />
                    <button
                      type="button"
                      onClick={() => void handleDecryptPendingVault()}
                      className="h-9 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                    >
                      ถอดรหัส & ผสาน
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingVaultFileText(null)}
                      aria-label="ยกเลิก"
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-white/60 dark:hover:bg-zinc-800"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* MODE 3: One-Paste Google Apps Script Web App Mode */}
        {activeModeTab === 'apps_script' && (
          <div className="pt-2 space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="apps-script-url"
                className="text-xs font-medium text-slate-700 dark:text-zinc-300 flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                ลิงก์สคริปต์ส่วนตัวของคุณ
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="apps-script-url"
                  type="url"
                  value={urlDraft}
                  onChange={(e) => {
                    setUrlDraft(e.target.value);
                    setTestResult(null);
                  }}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="flex-1 h-11 px-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs font-mono-code text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-zinc-100/20"
                />
                <button
                  type="button"
                  onClick={handleSavePrefs}
                  className="h-11 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-800 dark:text-zinc-100 transition-colors whitespace-nowrap"
                >
                  บันทึกและใช้โหมดนี้
                </button>
                <button
                  type="button"
                  disabled={isBusy || !hasValidUrl}
                  onClick={() => void handleTest()}
                  className="h-11 px-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/80 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-45 text-xs font-medium text-slate-800 dark:text-zinc-200 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ทดสอบการเชื่อมต่อ
                </button>
              </div>
              {testResult && (
                <p
                  className={`text-xs font-medium ${
                    testResult.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {testResult.message}
                </p>
              )}
            </div>

            {/* 4-Step Guide & Copyable Code.gs */}
            <div className="pt-2 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    ติดตั้ง Code.gs ใน 4 ขั้นตอน
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    สร้างชีตเก็บข้อมูลและโฟลเดอร์เก็บรูปสลิปให้อัตโนมัติ
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
                      คัดลอกโค้ดแล้ว
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      คัดลอกโค้ด Code.gs
                    </>
                  )}
                </button>
              </div>

              <ol className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <li className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    01. สร้าง Google Sheet ใหม่
                  </div>
                  <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
                    เปิด Google Sheets สร้างไฟล์ใหม่ แล้วไปที่เมนู{' '}
                    <strong className="text-slate-800 dark:text-zinc-200">
                      Extensions → Apps Script
                    </strong>
                  </p>
                </li>
                <li className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    02. วางโค้ด Code.gs
                  </div>
                  <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
                    ลบโค้ดเดิมในไฟล์ <code className="font-mono-code">Code.gs</code> ออกแล้ววางโค้ดที่คัดลอก กด Save
                  </p>
                </li>
                <li className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    03. Deploy เป็น Web App
                  </div>
                  <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
                    กด <strong className="text-slate-800 dark:text-zinc-200">Deploy → New deployment → Web app</strong>{' '}
                    เลือก Execute as: <strong>Me</strong>, Who has access: <strong>Anyone</strong>
                  </p>
                </li>
                <li className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-zinc-100">
                    04. วาง URL ด้านบน
                  </div>
                  <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
                    วางลิงก์ที่คัดลอกไว้ด้านบนแล้วกดบันทึก หรือสแกน QR เพื่อย้ายไปเครื่องอื่น
                  </p>
                </li>
              </ol>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-slate-950 text-slate-100">
                <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs">
                  <span className="font-mono-code text-slate-300">Code.gs</span>
                  <button
                    type="button"
                    onClick={() => setShowFullCode((v) => !v)}
                    className="text-slate-400 hover:text-white transition-colors whitespace-nowrap"
                  >
                    {showFullCode ? 'ย่อโค้ด' : 'แสดงโค้ดทั้งหมด'}
                  </button>
                </div>
                <pre
                  className={`p-4 text-xs font-mono-code leading-relaxed overflow-x-auto text-slate-200 ${
                    showFullCode ? 'max-h-[520px]' : 'max-h-44'
                  } overflow-y-auto`}
                >
                  <code>{APPS_SCRIPT_CODE}</code>
                </pre>
              </div>
            </div>
          </div>
        )}
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Device-Local Preferences */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              ตั้งค่าเฉพาะเครื่องนี้
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              เก็บแยกเฉพาะอุปกรณ์นี้ ไม่ทับค่าของเครื่องอื่น
            </p>
          </div>
          <span className="text-xs font-mono-code text-slate-400 dark:text-zinc-500">
            ID: {devicePrefs.deviceId.slice(0, 14)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1.5">
            <label
              htmlFor="device-name-input"
              className="text-xs font-medium text-slate-600 dark:text-zinc-400"
            >
              ชื่ออุปกรณ์นี้
            </label>
            <input
              id="device-name-input"
              type="text"
              value={deviceNameDraft}
              onChange={(e) => setDeviceNameDraft(e.target.value)}
              onBlur={() => {
                if (deviceNameDraft.trim() && deviceNameDraft.trim() !== devicePrefs.deviceName) {
                  onUpdateDevicePrefs({ deviceName: deviceNameDraft.trim() });
                }
              }}
              placeholder="เช่น iPhone 16 Pro, MacBook Air"
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs text-slate-900 dark:text-zinc-100"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="device-platform-select"
              className="text-xs font-medium text-slate-600 dark:text-zinc-400"
            >
              ประเภทอุปกรณ์
            </label>
            <select
              id="device-platform-select"
              value={devicePrefs.platform}
              onChange={(e) =>
                onUpdateDevicePrefs({ platform: e.target.value as DevicePlatform })
              }
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs text-slate-900 dark:text-zinc-100"
            >
              {PLATFORM_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="heartbeat-select"
              className="text-xs font-medium text-slate-600 dark:text-zinc-400"
            >
              รอบเช็กข้อมูลอัตโนมัติ
            </label>
            <select
              id="heartbeat-select"
              value={devicePrefs.heartbeatSec}
              onChange={(e) =>
                onUpdateDevicePrefs({ heartbeatSec: Number(e.target.value) })
              }
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm text-slate-900 dark:text-zinc-100"
            >
              {HEARTBEAT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400 block">
              ซิงก์อัตโนมัติ
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateDevicePrefs({ autoSyncEnabled: !devicePrefs.autoSyncEnabled })
              }
              className={`w-full h-10 px-3 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
                devicePrefs.autoSyncEnabled
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400'
              }`}
            >
              <span>{devicePrefs.autoSyncEnabled ? 'เปิดใช้งานอยู่' : 'ปิดไว้ชั่วคราว'}</span>
              <span
                className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
                  devicePrefs.autoSyncEnabled
                    ? 'bg-emerald-500 justify-end'
                    : 'bg-slate-300 dark:bg-zinc-700 justify-start'
                }`}
              >
                <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Section 3: Collapsible Developer & Sync Details */}
      <section className="rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTelemetryDetails((v) => !v)}
          className="w-full p-5 sm:p-6 flex items-center justify-between gap-4 text-left hover:bg-slate-50/60 dark:hover:bg-zinc-900/40 transition-colors"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-500" />
              ข้อมูลเทคนิคสำหรับนักพัฒนา
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
              {connectedDevices.length} อุปกรณ์ · คิวสลิป {mediaOutboxItems.length} ไฟล์ · ประวัติการทำงาน {auditLog.length} รายการ
            </p>
          </div>
          <span className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-600 dark:text-zinc-300 inline-flex items-center gap-1.5 shrink-0">
            {showTelemetryDetails ? 'ซ่อน' : 'ดูเพิ่ม'}
            {showTelemetryDetails ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {showTelemetryDetails && (
          <div className="px-5 sm:px-6 pb-6 pt-1 border-t border-slate-100 dark:border-zinc-800/80 space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3">
              <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80">
                <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5" />
                  ขนาดข้อมูลซิงก์
                </div>
                <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                  {telemetry.lastChunkCount} ส่วน
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                  ใช้งาน {chunkUtilizationPct}%
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80">
                <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  ประวัติการลบ
                </div>
                <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                  {telemetry.tombstoneCount} รายการ
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  ป้องกันข้อมูลซ้ำเมื่อซิงก์
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80">
                <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5" />
                  คิวรูปสลิป
                </div>
                <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                  ค้างส่ง {mediaOutboxItems.length} ไฟล์
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                  เก็บในเครื่อง {lruStats.entries}/{lruStats.capacity} รูป
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-zinc-900/70 border border-slate-100 dark:border-zinc-800/80">
                <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5" />
                  ความเร็วเชื่อมต่อ
                </div>
                <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                  {telemetry.lastRttMs !== null ? `${telemetry.lastRttMs} ms` : '—'}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                  รอส่ง {telemetry.pendingAuditCount} รายการ
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 rounded-xl border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-zinc-900/80 border-b border-slate-200/80 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-300 flex items-center justify-between">
                  <span>อุปกรณ์ที่เชื่อมต่อ ({connectedDevices.length})</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 max-h-60 overflow-y-auto">
                  {connectedDevices.map((dev) => {
                    const isThisDevice = dev.deviceId === devicePrefs.deviceId;
                    return (
                      <div
                        key={dev.deviceId}
                        className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {renderPlatformIcon(dev.platform)}
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {dev.deviceName}
                              {isThisDevice && (
                                <span className="ml-1.5 text-xs font-normal text-emerald-600 dark:text-emerald-400">
                                  (เครื่องนี้)
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-400 dark:text-zinc-500">
                              {dev.platform} · ล่าสุด{formatRelativeThaiTime(dev.lastSeenAt)}
                            </div>
                          </div>
                        </div>
                        <span className="tabular-nums font-mono-code text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                          {dev.lastRttMs ? `${dev.lastRttMs}ms` : 'ในเครื่อง'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-7 rounded-xl border border-slate-200/80 dark:border-zinc-800 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-zinc-900/80 border-b border-slate-200/80 dark:border-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-300 flex items-center justify-between">
                  <span>ประวัติการทำงานล่าสุด ({auditLog.length}/200)</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 max-h-60 overflow-y-auto">
                  {auditLog.slice(0, 40).map((entry) => (
                    <div
                      key={entry.id}
                      className="px-4 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-code text-xs font-semibold text-slate-800 dark:text-zinc-200">
                            {entry.action}
                          </span>
                          <span className="text-slate-500 dark:text-zinc-400 truncate">
                            {entry.detail}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
                          {entry.deviceName} · {formatRelativeThaiTime(entry.timestamp)}
                          {entry.rttMs ? ` · ${entry.rttMs}ms` : ''}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          entry.synced
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {entry.synced ? 'ซิงก์แล้ว' : 'รอส่ง'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Section 3.5: PIN Lock & Privacy Blur + Automated Email Digest */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* PIN Lock & Privacy Blur Card */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                <Fingerprint className="w-4 h-4 text-indigo-500" />
                รหัส PIN & ซ่อนตัวเลข
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                ตั้งรหัส PIN เพื่อป้องกันคนแอบดูยอดเงินหรือส่งออกข้อมูล
              </p>
            </div>
            {devicePrefs.pinEnabled && (
              <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold shrink-0">
                เปิดใช้งานอยู่
              </span>
            )}
          </div>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/80 dark:bg-zinc-900/60 border border-slate-200/70 dark:border-zinc-800 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                ซ่อนตัวเลขเงินอัตโนมัติเวลาเปิดแอป (฿ •••)
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                แตะปุ่มดวงตาเพื่อดูตัวเลขได้ทุกเมื่อ
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(devicePrefs.autoMaskAmounts)}
              onClick={() =>
                onUpdateDevicePrefs({ autoMaskAmounts: !devicePrefs.autoMaskAmounts })
              }
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                devicePrefs.autoMaskAmounts
                  ? 'bg-emerald-500 justify-end'
                  : 'bg-slate-300 dark:bg-zinc-700 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </button>
          </label>

          {onConfigurePinLock && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ตั้งรหัส PIN (4 หรือ 6 หลัก)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="เช่น 1234 หรือ 123456"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-sm tracking-widest"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                    ระดับการป้องกัน
                  </label>
                  <select
                    value={pinScopeDraft}
                    onChange={(e) => setPinScopeDraft(e.target.value as PinLockScope)}
                    className="w-full h-10 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs"
                  >
                    <option value="sensitive_only">ถามเฉพาะตอนส่งออกไฟล์ / เปิดดูตัวเลข</option>
                    <option value="app_launch_and_sensitive">ล็อกตั้งแต่เปิดแอป & เมื่อพักหน้าจอ 5 นาที</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={pinDraft.length !== 4 && pinDraft.length !== 6}
                  onClick={async () => {
                    const ok = await onConfigurePinLock(
                      pinDraft,
                      pinScopeDraft,
                      Boolean(devicePrefs.autoMaskAmounts)
                    );
                    if (ok) setPinDraft('');
                  }}
                  className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 dark:bg-zinc-100 dark:text-zinc-950 text-white text-xs font-semibold"
                >
                  {devicePrefs.pinEnabled ? 'เปลี่ยนรหัส PIN' : 'เปิดล็อกรหัส PIN'}
                </button>
                {devicePrefs.pinEnabled && onDisablePinLock && (
                  <button
                    type="button"
                    onClick={onDisablePinLock}
                    className="h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 text-xs font-medium"
                  >
                    ปิดล็อก PIN
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Automated Email Expense Digest Card */}
        <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                <Mail className="w-4 h-4 text-emerald-500" />
                สรุปรายจ่ายทางอีเมล
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                รับรายงานสรุปยอดใช้จ่าย เงินออม และสถิติต่อเนื่องตามรอบที่เลือก
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={digestEnabled}
              aria-label="เปิดรับอีเมลสรุปรายจ่าย"
              onClick={() => setDigestEnabled((v) => !v)}
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                digestEnabled
                  ? 'bg-emerald-500 justify-end'
                  : 'bg-slate-300 dark:bg-zinc-700 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                อีเมลปลายทาง
              </label>
              <input
                type="email"
                value={digestEmail}
                onChange={(e) => setDigestEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                ความถี่การส่ง
              </label>
              <select
                value={digestFrequency}
                onChange={(e) =>
                  setDigestFrequency(e.target.value as EmailDigestFrequency)
                }
                className="w-full h-10 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs"
              >
                <option value="daily">ทุกวัน</option>
                <option value="weekly">ทุกสัปดาห์ (คืนวันอาทิตย์)</option>
                <option value="monthly">ทุกสิ้นเดือน (สรุปปิดงบเดือน)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-zinc-300">
            <label className="inline-flex items-center gap-2">
              <span>เวลาที่ต้องการรับอีเมล:</span>
              <select
                value={digestPreferredHour}
                onChange={(e) => setDigestPreferredHour(Number(e.target.value))}
                className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900 text-base sm:text-xs"
              >
                <option value={8}>08:00 น. (เช้า)</option>
                <option value={12}>12:00 น. (เที่ยง)</option>
                <option value={20}>20:00 น. (หัวค่ำ)</option>
                <option value={21}>21:00 น. (ก่อนนอน · แนะนำ)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onUpdateEmailDigest && (
              <button
                type="button"
                disabled={digestBusy}
                onClick={async () => {
                  setDigestBusy(true);
                  try {
                    await onUpdateEmailDigest({
                      enabled: digestEnabled,
                      email: digestEmail.trim(),
                      frequency: digestFrequency,
                      frequencies: [digestFrequency],
                      preferredHourLocal: digestPreferredHour,
                    });
                  } finally {
                    setDigestBusy(false);
                  }
                }}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                บันทึกการตั้งค่าอีเมล
              </button>
            )}
            <button
              type="button"
              disabled={digestBusy || !digestEmail.trim() || !authSession}
              onClick={async () => {
                setDigestBusy(true);
                try {
                  const monthTxs = transactions.filter((t) => t.date.startsWith(yearMonth));
                  const monthIncome = monthTxs
                    .filter((t) => t.type === 'income')
                    .reduce((s, t) => s + t.amount, 0);
                  const monthExpense = monthTxs
                    .filter((t) => t.type === 'expense')
                    .reduce((s, t) => s + (t.myShareAmount ?? t.amount), 0);
                  const res = await sendTestEmailDigest({
                    email: digestEmail.trim(),
                    snapshot: {
                      monthIncome,
                      monthExpense,
                      safeToSpendToday: Math.max(0, Math.round((monthIncome - monthExpense) / 10)),
                      streakDays: 1,
                    },
                  });
                  onNotify(res.message || 'ส่งอีเมลทดสอบเรียบร้อยแล้ว');
                } catch (err) {
                  onNotify(
                    err instanceof Error ? err.message : 'กรุณาเข้าสู่ระบบก่อนส่งอีเมลทดสอบ'
                  );
                } finally {
                  setDigestBusy(false);
                }
              }}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-45"
            >
              ส่งอีเมลทดสอบ
            </button>
          </div>
        </section>
      </div>

      {/* Section 4: Local Data, Export Suite & Demo Management */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#121215] border border-slate-200/80 dark:border-zinc-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              ส่งออกรายงาน & จัดการข้อมูล
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              มีข้อมูลทั้งหมด {transactions.length} รายการในเครื่องนี้
            </p>
          </div>
          {onOpenWhyBest && (
            <button
              type="button"
              onClick={onOpenWhyBest}
              className="h-9 px-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Heart className="w-3.5 h-3.5" />
              เกี่ยวกับแอป
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenExportModal && (
            <button
              type="button"
              onClick={onOpenExportModal}
              className="h-10 px-4 rounded-xl app-accent-btn text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              ส่งออกรายงาน PDF / Excel / ZIP
            </button>
          )}

          <button
            type="button"
            onClick={() => void onExportVaultFile(false)}
            className="h-10 px-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <FileJson className="w-4 h-4" />
            สำรองไฟล์ .cfo.json
          </button>

          {hasDemoData ? (
            <button
              type="button"
              onClick={onClearDemoData}
              className="h-10 px-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/70 text-xs font-medium text-amber-800 dark:text-amber-300 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              ล้างข้อมูลตัวอย่าง
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onLoadDemoData(yearMonth)}
              className="h-10 px-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              โหลดข้อมูลตัวอย่างเดือนนี้
            </button>
          )}

          {!confirmClearAll ? (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="h-10 px-4 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              ล้างข้อมูลทั้งหมดในเครื่อง
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 p-1 pl-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-xs">
              <span className="font-medium text-rose-700 dark:text-rose-300">
                ยืนยันลบทั้งหมด?
              </span>
              <button
                type="button"
                onClick={() => {
                  onClearAllLocalData();
                  setConfirmClearAll(false);
                }}
                className="h-8 px-3 rounded-lg bg-rose-600 text-white font-medium"
              >
                ลบเลย
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="h-8 px-2.5 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-800"
              >
                ยกเลิก
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Mandatory Explicit Confirmation Modal for Google Workspace Actions */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setConfirmAction(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={confirmAction.title}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131316] border border-slate-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
          >
            <div className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                  {confirmAction.title}
                </h3>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  aria-label="ปิด"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                {confirmAction.description}
              </p>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-900/80 p-3.5 rounded-xl border border-slate-100 dark:border-zinc-800">
                {confirmAction.affectedItems.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-zinc-900/50 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="h-10 px-4 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800 transition-colors"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedAction()}
                className={`h-10 px-4 rounded-xl text-xs font-semibold transition-colors ${
                  confirmAction.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-slate-900 hover:bg-slate-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950'
                }`}
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
