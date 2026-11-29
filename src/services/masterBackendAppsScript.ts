/**
 * Enterprise Multi-Tenant Master Backend Google Apps Script (Code.gs)
 * Owned & deployed exclusively by the App Creator in their private Google Drive.
 *
 * Security & Stateless Serverless Architecture:
 * - Zero direct access from client browsers: only Express BFF (`server.ts` / `api/index.ts`) calls this URL.
 * - HMAC-SHA256 signature verification + timestamp replay window (+/- 5 min) -> 403 UNAUTHORIZED.
 * - Strict LockService + SpreadsheetApp.flush() BEFORE lock.releaseLock().
 * - Full `Users_Registry` persistence (`immutable_user_id`, `username`, `nickname`, `email`, `password_salt`,
 *   `password_hash`, `role`, `email_digest_json`) so Vercel Serverless Cold Starts never lose accounts or sessions.
 * - Free 6-digit Email OTP (`SEND_EMAIL_OTP` / `VERIFY_EMAIL_OTP`) via `MailApp` + `CacheService` (฿0 forever).
 * - Strict 1 Immutable User ID = 1 Isolated Tab (`User_<immutableUserId>`).
 * - `range.setNumberFormat('@')` on all writes to prevent Google Sheets formula/number corruption.
 */
export const MASTER_BACKEND_APPS_SCRIPT_CODE = `/**
 * จดเงิน (JodNgoen) — Master Backend Google Apps Script (Code.gs)
 *
 * วิธีติดตั้งสำหรับเจ้าของระบบ (ทำครั้งเดียว ฟรี ฿0 ตลอดชีพ):
 * 1. สร้างไฟล์ Google Sheet เปล่า 1 ไฟล์ใน Google Drive ส่วนตัวของคุณ
 * 2. เปิดเมนู Extensions -> Apps Script แล้ววางโค้ดนี้ทับในไฟล์ Code.gs ทั้งหมด กด Save
 * 3. ไปที่ Project Settings (ไอคอนฟันเฟืองซ้ายมือ) -> เลื่อนลงไปที่ Script Properties -> กด Add script property:
 *    - Property: HMAC_SECRET
 *    - Value: (ตั้งรหัสลับสุ่มยาว 32+ ตัวอักษร ให้ตรงกับค่า MASTER_APPS_SCRIPT_HMAC_SECRET ใน Vercel)
 * 4. กดปุ่ม Deploy (มุมขวาบน) -> New deployment -> เลือกชนิดเป็น Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    กด Deploy และกด Authorize อนุญาตสิทธิ์ให้เรียบร้อย แล้วคัดลอก Web App URL เก็บไว้
 * 5. นำ Web App URL ไปใส่ใน Environment Variables ของ Vercel ชื่อ MASTER_APPS_SCRIPT_URL (ห้ามขึ้นต้นด้วย VITE_)
 * 6. (ทางเลือกเสริม) หากต้องการส่งอีเมลสรุปอัตโนมัติรายวัน/รายสัปดาห์/รายเดือน ให้เลือกฟังก์ชัน setupAutomatedEmailDigestsTrigger ด้านบนแล้วกด Run 1 ครั้ง
 */

var SHEET_USERS = 'Users_Registry';
var SHEET_SYS_AUDIT = 'System_Audit_Log';
var DRIVE_ROOT_FOLDER = 'JodNgoen_Managed_Slips';
var REPLAY_WINDOW_MS = 5 * 60 * 1000;
var EMAIL_OTP_TTL_SEC = 600; // 10 minutes

var USERS_HEADERS = [
  'immutable_user_id',
  'username',
  'nickname',
  'email',
  'phone',
  'password_salt',
  'password_hash',
  'auth_providers',
  'role',
  'tab_name',
  'chunk_count',
  'payload_chars',
  'tx_count',
  'email_digest_json',
  'digest_snapshot_json',
  'created_at',
  'last_sync_at'
];

var SYS_AUDIT_HEADERS = [
  'id',
  'timestamp',
  'immutable_user_id',
  'action',
  'status',
  'detail',
  'rtt_ms'
];

var USER_CHUNK_HEADERS = [
  'chunk_index',
  'payload_chunk',
  'state_updated_at',
  'total_chunks',
  'updated_by_device'
];

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSpreadsheetOrThrow() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('ACTIVE_SPREADSHEET_NOT_FOUND: กรุณาสร้างสคริปต์จากเมนู Extensions -> Apps Script ในไฟล์ Google Sheet');
  }
  return ss;
}

function getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    var headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setNumberFormat('@');
    headerRange.setValues([headers]);
    sheet.setFrozenRows(1);
    headerRange.setFontWeight('bold').setBackground('#F1F5F9').setFontColor('#0F172A');
  } else if (sheet.getLastRow() === 0) {
    var r = sheet.getRange(1, 1, 1, headers.length);
    r.setNumberFormat('@');
    r.setValues([headers]);
    sheet.setFrozenRows(1);
  } else if (name === SHEET_USERS) {
    // Auto-upgrade legacy 15-column Users_Registry to 17-column schema without losing rows
    var lastCol = sheet.getLastColumn();
    if (lastCol === 15) {
      var existingHeaders = sheet.getRange(1, 1, 1, 15).getValues()[0];
      if (String(existingHeaders[5]) === 'auth_providers') {
        sheet.insertColumnsBefore(6, 2);
        var upgradedHeaderRange = sheet.getRange(1, 1, 1, USERS_HEADERS.length);
        upgradedHeaderRange.setNumberFormat('@');
        upgradedHeaderRange.setValues([USERS_HEADERS]);
      }
    }
  }
  return sheet;
}

function sanitizeUserId(uid) {
  return String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
}

function getUserTabName(uid) {
  var clean = sanitizeUserId(uid);
  if (!clean) throw new Error('INVALID_USER_ID');
  return 'User_' + clean;
}

function computeHmacHex(message, secret) {
  var sigBytes = Utilities.computeHmacSha256Signature(message, secret);
  var hex = '';
  for (var i = 0; i < sigBytes.length; i++) {
    var b = (sigBytes[i] + 256) % 256;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function verifyHmacRequest(req) {
  var secret = PropertiesService.getScriptProperties().getProperty('HMAC_SECRET');
  if (!secret) {
    return { ok: false, code: 403, error: 'UNAUTHORIZED: HMAC_SECRET is not configured in Script Properties' };
  }
  var ts = Number(req.timestamp || 0);
  var sig = String(req.signature || '').toLowerCase();
  if (!ts || !sig) {
    return { ok: false, code: 403, error: 'UNAUTHORIZED: Missing HMAC signature or timestamp' };
  }
  if (Math.abs(Date.now() - ts) > REPLAY_WINDOW_MS) {
    return { ok: false, code: 403, error: 'UNAUTHORIZED: Request timestamp expired' };
  }
  var canonical = String(req.action || '') + '.' + String(req.userId || '') + '.' + String(ts) + '.' + String(req.payloadHash || '');
  var expected = computeHmacHex(canonical, secret);
  if (!constantTimeEquals(expected, sig)) {
    return { ok: false, code: 403, error: 'UNAUTHORIZED: Invalid HMAC signature' };
  }
  return { ok: true };
}

function appendSystemAudit(ss, uid, action, status, detail, rttMs) {
  var sheet = getOrCreateSheet(ss, SHEET_SYS_AUDIT, SYS_AUDIT_HEADERS);
  var startRow = Math.max(2, sheet.getLastRow() + 1);
  var row = [[
    Utilities.getUuid(),
    new Date().toISOString(),
    String(uid || ''),
    String(action || ''),
    String(status || 'OK'),
    String(detail || '').slice(0, 300),
    rttMs !== undefined ? String(rttMs) : ''
  ]];
  var range = sheet.getRange(startRow, 1, 1, SYS_AUDIT_HEADERS.length);
  range.setNumberFormat('@');
  range.setValues(row);
}

function rowToUserRecord(r) {
  return {
    immutableUserId: String(r[0] || ''),
    username: String(r[1] || ''),
    nickname: String(r[2] || ''),
    email: String(r[3] || ''),
    phone: String(r[4] || ''),
    passwordSalt: String(r[5] || ''),
    passwordHash: String(r[6] || ''),
    authProviders: String(r[7] || ''),
    role: String(r[8] || 'user'),
    tabName: String(r[9] || ''),
    chunkCount: Number(r[10]) || 0,
    payloadChars: Number(r[11]) || 0,
    txCount: Number(r[12]) || 0,
    emailDigestJson: String(r[13] || ''),
    digestSnapshotJson: String(r[14] || ''),
    createdAt: String(r[15] || ''),
    lastSyncAt: String(r[16] || '')
  };
}

function readAllUserRows(ss) {
  var sheet = getOrCreateSheet(ss, SHEET_USERS, USERS_HEADERS);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { sheet: sheet, rows: [] };
  var rows = sheet.getRange(2, 1, lastRow - 1, USERS_HEADERS.length).getValues();
  return { sheet: sheet, rows: rows };
}

function findUserRow(ss, query) {
  var data = readAllUserRows(ss);
  var rows = data.rows;
  var qUid = query.uid ? String(query.uid).trim() : '';
  var qUsername = query.username ? String(query.username).trim().toLowerCase() : '';
  var qEmail = query.email ? String(query.email).trim().toLowerCase() : '';
  var qPhone = query.phone ? String(query.phone).trim() : '';

  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (qUid && String(r[0]) === qUid) {
      return { rowIndex: i + 2, row: r, user: rowToUserRecord(r) };
    }
    if (qUsername && String(r[1] || '').trim().toLowerCase() === qUsername) {
      return { rowIndex: i + 2, row: r, user: rowToUserRecord(r) };
    }
    if (qEmail && String(r[3] || '').trim().toLowerCase() === qEmail) {
      return { rowIndex: i + 2, row: r, user: rowToUserRecord(r) };
    }
    if (qPhone && String(r[4] || '').trim() === qPhone) {
      return { rowIndex: i + 2, row: r, user: rowToUserRecord(r) };
    }
  }
  return null;
}

function upsertUserRegistry(ss, userId, meta) {
  var sheet = getOrCreateSheet(ss, SHEET_USERS, USERS_HEADERS);
  var lastRow = sheet.getLastRow();
  var targetRow = -1;
  var existingRow = null;

  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(userId)) {
        targetRow = i + 2;
        existingRow = sheet.getRange(targetRow, 1, 1, USERS_HEADERS.length).getValues()[0];
        break;
      }
    }
  }

  var nowIso = new Date().toISOString();
  var tabName = getUserTabName(userId);
  var rowData = [
    String(userId),
    String(meta.username !== undefined ? meta.username : (existingRow ? existingRow[1] : '')),
    String(meta.nickname !== undefined ? meta.nickname : (existingRow ? existingRow[2] : '')),
    String(meta.email !== undefined ? meta.email : (existingRow ? existingRow[3] : '')),
    String(meta.phone !== undefined ? meta.phone : (existingRow ? existingRow[4] : '')),
    String(meta.passwordSalt !== undefined ? meta.passwordSalt : (existingRow ? existingRow[5] : '')),
    String(meta.passwordHash !== undefined ? meta.passwordHash : (existingRow ? existingRow[6] : '')),
    String(meta.authProviders !== undefined ? meta.authProviders : (existingRow ? existingRow[7] : '')),
    String(meta.role !== undefined ? meta.role : (existingRow ? existingRow[8] : 'user')),
    tabName,
    String(meta.chunkCount !== undefined ? meta.chunkCount : (existingRow ? existingRow[10] : 0)),
    String(meta.payloadChars !== undefined ? meta.payloadChars : (existingRow ? existingRow[11] : 0)),
    String(meta.txCount !== undefined ? meta.txCount : (existingRow ? existingRow[12] : 0)),
    String(meta.emailDigestJson !== undefined ? meta.emailDigestJson : (existingRow ? existingRow[13] : '')),
    String(meta.digestSnapshotJson !== undefined ? meta.digestSnapshotJson : (existingRow ? existingRow[14] : '')),
    String(meta.createdAt || (existingRow && existingRow[15] ? existingRow[15] : nowIso)),
    String(meta.lastSyncAt || (existingRow && existingRow[16] ? existingRow[16] : nowIso))
  ];

  var writeRow = targetRow > 0 ? targetRow : Math.max(2, lastRow + 1);
  var range = sheet.getRange(writeRow, 1, 1, USERS_HEADERS.length);
  range.setNumberFormat('@');
  range.setValues([rowData]);
  return rowToUserRecord(rowData);
}

function readUserChunks(ss, userId) {
  var tabName = getUserTabName(userId);
  var sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, USER_CHUNK_HEADERS.length).getValues();
  var chunks = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (r[1] === '' || r[1] === null || r[1] === undefined) continue;
    chunks.push({
      chunk_index: Number(r[0]) || 0,
      payload_chunk: String(r[1]),
      state_updated_at: String(r[2] || ''),
      total_chunks: Number(r[3]) || 1,
      updated_by_device: String(r[4] || '')
    });
  }
  chunks.sort(function(a, b) { return a.chunk_index - b.chunk_index; });
  return chunks;
}

function writeUserChunks(ss, userId, chunks, stateUpdatedAt, updatedByDevice) {
  var tabName = getUserTabName(userId);
  var sheet = getOrCreateSheet(ss, tabName, USER_CHUNK_HEADERS);
  sheet.clearContents();
  var headerRange = sheet.getRange(1, 1, 1, USER_CHUNK_HEADERS.length);
  headerRange.setNumberFormat('@');
  headerRange.setValues([USER_CHUNK_HEADERS]);
  if (!chunks || !chunks.length) return;

  var total = chunks.length;
  var rows = [];
  for (var i = 0; i < total; i++) {
    rows.push([
      String(i),
      String(chunks[i]),
      String(stateUpdatedAt || ''),
      String(total),
      String(updatedByDevice || '')
    ]);
  }
  var dataRange = sheet.getRange(2, 1, rows.length, USER_CHUNK_HEADERS.length);
  dataRange.setNumberFormat('@');
  dataRange.setValues(rows);
}

function handleUploadUserFile(userId, payload) {
  var rootFolders = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER);
  var root = rootFolders.hasNext() ? rootFolders.next() : DriveApp.createFolder(DRIVE_ROOT_FOLDER);
  var userFolderName = getUserTabName(userId);
  var subFolders = root.getFoldersByName(userFolderName);
  var userFolder = subFolders.hasNext() ? subFolders.next() : root.createFolder(userFolderName);

  var bytes = Utilities.base64Decode(String(payload.base64Data || ''));
  var blob = Utilities.newBlob(bytes, String(payload.mimeType || 'image/jpeg'), String(payload.fileName || ('slip_' + Date.now() + '.jpg')));
  var file = userFolder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {}
  var fileId = file.getId();
  return {
    ok: true,
    driveFileId: fileId,
    driveFileUrl: 'https://drive.google.com/uc?export=view&id=' + fileId,
    serverTime: new Date().toISOString()
  };
}

function buildAdminTelemetry(ss) {
  var usersSheet = getOrCreateSheet(ss, SHEET_USERS, USERS_HEADERS);
  var auditSheet = getOrCreateSheet(ss, SHEET_SYS_AUDIT, SYS_AUDIT_HEADERS);
  var userLast = usersSheet.getLastRow();
  var totalUsers = Math.max(0, userLast - 1);
  var nowMs = Date.now();
  var active24h = 0;
  var active7d = 0;
  var totalChunks = 0;
  var totalPayloadChars = 0;
  var digestsEnabled = 0;
  var userSummaries = [];

  if (userLast > 1) {
    var rows = usersSheet.getRange(2, 1, userLast - 1, USERS_HEADERS.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var lastSyncMs = Date.parse(String(r[16] || ''));
      if (!isNaN(lastSyncMs)) {
        if (nowMs - lastSyncMs <= 24 * 3600 * 1000) active24h++;
        if (nowMs - lastSyncMs <= 7 * 24 * 3600 * 1000) active7d++;
      }
      var chunks = Number(r[10]) || 0;
      var chars = Number(r[11]) || 0;
      var txCount = Number(r[12]) || 0;
      var hasDigest = String(r[13] || '').indexOf('"enabled":true') >= 0;
      totalChunks += chunks;
      totalPayloadChars += chars;
      if (hasDigest) digestsEnabled++;
      userSummaries.push({
        userId: String(r[0]),
        username: String(r[1] || ''),
        nickname: String(r[2] || ''),
        authProviders: String(r[7] || 'username'),
        role: String(r[8] || 'user'),
        chunkCount: chunks,
        txCount: txCount,
        payloadKB: Math.round(chars / 1024),
        emailDigestEnabled: hasDigest,
        createdAt: String(r[15] || ''),
        lastSyncAt: String(r[16] || '')
      });
    }
  }

  var recentEvents = [];
  var auditLast = auditSheet.getLastRow();
  if (auditLast > 1) {
    var take = Math.min(50, auditLast - 1);
    var start = auditLast - take + 1;
    var aRows = auditSheet.getRange(start, 1, take, SYS_AUDIT_HEADERS.length).getValues();
    for (var j = aRows.length - 1; j >= 0; j--) {
      var a = aRows[j];
      recentEvents.push({
        id: String(a[0]),
        timestamp: String(a[1]),
        userId: String(a[2]),
        action: String(a[3]),
        status: String(a[4]),
        detail: String(a[5])
      });
    }
  }

  return {
    ok: true,
    totalUsers: totalUsers,
    activeUsers24h: active24h,
    activeUsers7d: active7d,
    totalChunksStored: totalChunks,
    estimatedStorageKB: Math.round(totalPayloadChars / 1024),
    digestsEnabledCount: digestsEnabled,
    recentEvents: recentEvents,
    users: userSummaries.slice(0, 100),
    serverTime: new Date().toISOString()
  };
}

function escapeHtml(input) {
  return String(input === undefined || input === null ? '' : input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sendEmailOtpMessage(toEmail, otpCode) {
  var cleanCode = escapeHtml(otpCode);
  var htmlBody =
    '<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#F8FAFC;border-radius:16px;color:#0F172A">' +
    '<h2 style="margin:0 0 8px;color:#059669">รหัสยืนยันเข้าสู่ระบบ จดเงิน</h2>' +
    '<p style="margin:0 0 16px;color:#475569">รหัสยืนยัน 6 หลักของคุณคือ (ใช้ได้ภายใน 10 นาที):</p>' +
    '<div style="padding:16px;background:#FFFFFF;border-radius:12px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:6px;color:#0F172A;border:1px solid #E2E8F0">' +
    cleanCode +
    '</div>' +
    '<p style="margin:16px 0 0;font-size:12px;color:#64748B">หากคุณไม่ได้ทำรายการนี้ สามารถเพิกเฉยอีเมลฉบับนี้ได้ทันที</p>' +
    '</div>';

  MailApp.sendEmail({
    to: toEmail,
    subject: 'รหัสยืนยัน ' + cleanCode + ' สำหรับเข้าสู่ระบบ จดเงิน',
    htmlBody: htmlBody
  });
}

function sendHtmlDigestEmail(toEmail, nickname, cadenceLabel, snapshot) {
  var rawName = String(nickname || 'คุณ').replace(/[\\r\\n]+/g, ' ').trim();
  var safeName = escapeHtml(rawName || 'คุณ');
  var safeCadence = escapeHtml(String(cadenceLabel || ''));
  var spent = Number(snapshot.monthExpense || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var income = Number(snapshot.monthIncome || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var safeDaily = Number(snapshot.safeToSpendToday || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  var streak = Number(snapshot.streakDays || 0);

  var htmlBody =
    '<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#F8FAFC;border-radius:16px;color:#0F172A">' +
    '<h2 style="margin:0 0 8px;color:#059669">จดเงิน · สรุปการเงิน' + safeCadence + '</h2>' +
    '<p style="margin:0 0 16px;color:#475569">สวัสดี ' + safeName + ' นี่คือภาพรวมการเงินล่าสุดของคุณ</p>' +
    '<table style="width:100%;border-collapse:collapse;background:#FFFFFF;border-radius:12px;overflow:hidden">' +
    '<tr><td style="padding:12px 16px;border-bottom:1px solid #E2E8F0">รายรับเดือนนี้</td><td style="padding:12px 16px;text-align:right;font-weight:bold;color:#059669;border-bottom:1px solid #E2E8F0">฿' + income + '</td></tr>' +
    '<tr><td style="padding:12px 16px;border-bottom:1px solid #E2E8F0">รายจ่ายเดือนนี้</td><td style="padding:12px 16px;text-align:right;font-weight:bold;color:#E11D48;border-bottom:1px solid #E2E8F0">฿' + spent + '</td></tr>' +
    '<tr><td style="padding:12px 16px;border-bottom:1px solid #E2E8F0">วันนี้ใช้ได้</td><td style="padding:12px 16px;text-align:right;font-weight:bold;color:#0284C7;border-bottom:1px solid #E2E8F0">฿' + safeDaily + ' / วัน</td></tr>' +
    '<tr><td style="padding:12px 16px">บันทึกต่อเนื่อง</td><td style="padding:12px 16px;text-align:right;font-weight:bold;color:#D97706">' + streak + ' วัน</td></tr>' +
    '</table>' +
    '<p style="margin:16px 0 0;font-size:12px;color:#64748B">ส่งอัตโนมัติโดยแอปจดเงิน (ปรับความถี่หรือปิดได้ทุกเมื่อในหน้าตั้งค่า)</p>' +
    '</div>';

  MailApp.sendEmail({
    to: toEmail,
    subject: 'จดเงิน · สรุปการเงิน' + String(cadenceLabel || '') + ' · ' + rawName,
    htmlBody: htmlBody
  });
}

function setupAutomatedEmailDigestsTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'runScheduledEmailDigests') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('runScheduledEmailDigests')
    .timeBased()
    .everyDays(1)
    .atHour(20)
    .create();
}

function runScheduledEmailDigests() {
  var ss = getSpreadsheetOrThrow();
  var sheet = getOrCreateSheet(ss, SHEET_USERS, USERS_HEADERS);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return;
  var now = new Date();
  var isSunday = now.getDay() === 0;
  var isFirstOfMonth = now.getDate() === 1;
  var rows = sheet.getRange(2, 1, lastRow - 1, USERS_HEADERS.length).getValues();

  for (var i = 0; i < rows.length; i++) {
    try {
      var cfgStr = String(rows[i][13] || '');
      if (!cfgStr) continue;
      var cfg = JSON.parse(cfgStr);
      if (!cfg.enabled || !cfg.email) continue;
      var snap = rows[i][14] ? JSON.parse(String(rows[i][14])) : {};
      var freq = cfg.frequency || cfg.cadence || 'weekly';
      var shouldSend =
        freq === 'daily' ||
        (freq === 'weekly' && isSunday) ||
        (freq === 'monthly' && isFirstOfMonth);
      if (!shouldSend) continue;
      var label = freq === 'daily' ? 'รายวัน' : freq === 'weekly' ? 'รายสัปดาห์' : 'รายเดือน';
      sendHtmlDigestEmail(cfg.email, rows[i][2], label, snap);
    } catch (e) {}
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var req = JSON.parse(rawBody);
    var authCheck = verifyHmacRequest(req);
    if (!authCheck.ok) {
      return jsonOut({ ok: false, statusCode: 403, error: authCheck.error });
    }

    lock.waitLock(20000);
    locked = true;
    var ss = getSpreadsheetOrThrow();
    var action = String(req.action || '').toUpperCase();
    var userId = sanitizeUserId(req.userId || '');
    var payload = req.payload || {};

    if (action === 'GET_USER') {
      var found = findUserRow(ss, {
        uid: payload.uid || userId,
        username: payload.username,
        email: payload.email,
        phone: payload.phone
      });
      return jsonOut({
        ok: true,
        found: Boolean(found),
        user: found ? found.user : null,
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'REGISTER_USER') {
      var desiredUsername = String(payload.username || '').trim().toLowerCase();
      if (!desiredUsername) {
        return jsonOut({ ok: false, error: 'Missing username' });
      }
      var existingByUsername = findUserRow(ss, { username: desiredUsername });
      if (existingByUsername && existingByUsername.user.immutableUserId !== userId) {
        return jsonOut({ ok: false, errorCode: 'USERNAME_TAKEN', error: 'ชื่อผู้ใช้ @' + desiredUsername + ' มีคนใช้แล้ว' });
      }
      if (payload.email) {
        var existingByEmail = findUserRow(ss, { email: payload.email });
        if (existingByEmail && existingByEmail.user.immutableUserId !== userId) {
          return jsonOut({ ok: false, errorCode: 'EMAIL_TAKEN', error: 'อีเมลนี้ผูกกับบัญชีอื่นแล้ว' });
        }
      }
      var savedUser = upsertUserRegistry(ss, userId, payload);
      appendSystemAudit(ss, userId, 'REGISTER_USER', 'OK', '@' + desiredUsername);
      SpreadsheetApp.flush();
      return jsonOut({ ok: true, user: savedUser, serverTime: new Date().toISOString() });
    }

    if (action === 'UPDATE_USERNAME') {
      var nextUsername = String(payload.username || '').trim().toLowerCase();
      if (nextUsername.length < 3) {
        return jsonOut({ ok: false, error: 'ชื่อผู้ใช้ใหม่ต้องมีอย่างน้อย 3 ตัวอักษร' });
      }
      var taken = findUserRow(ss, { username: nextUsername });
      if (taken && taken.user.immutableUserId !== userId) {
        return jsonOut({ ok: false, errorCode: 'USERNAME_TAKEN', error: 'ชื่อผู้ใช้ @' + nextUsername + ' ถูกใช้งานแล้ว' });
      }
      var updatedUser = upsertUserRegistry(ss, userId, {
        username: nextUsername,
        nickname: payload.nickname
      });
      appendSystemAudit(ss, userId, 'UPDATE_USERNAME', 'OK', '@' + nextUsername);
      SpreadsheetApp.flush();
      return jsonOut({ ok: true, user: updatedUser, serverTime: new Date().toISOString() });
    }

    if (action === 'SEND_EMAIL_OTP') {
      var otpEmail = String(payload.email || '').trim().toLowerCase();
      var otpCode = String(payload.otpCode || '').trim();
      if (!otpEmail || !otpCode) {
        return jsonOut({ ok: false, error: 'Missing email or OTP code' });
      }
      var cache = CacheService.getScriptCache();
      cache.put('jodngoen_otp_' + otpEmail, JSON.stringify({ code: otpCode, attempts: 0 }), EMAIL_OTP_TTL_SEC);
      sendEmailOtpMessage(otpEmail, otpCode);
      appendSystemAudit(ss, userId || 'otp', 'SEND_EMAIL_OTP', 'OK', otpEmail);
      SpreadsheetApp.flush();
      return jsonOut({ ok: true, serverTime: new Date().toISOString() });
    }

    if (action === 'VERIFY_EMAIL_OTP') {
      var verifyEmail = String(payload.email || '').trim().toLowerCase();
      var submittedCode = String(payload.otpCode || '').trim();
      if (!verifyEmail || !submittedCode) {
        return jsonOut({ ok: false, error: 'กรุณากรอกอีเมลและรหัสยืนยัน 6 หลัก' });
      }
      var otpCache = CacheService.getScriptCache();
      var cacheKey = 'jodngoen_otp_' + verifyEmail;
      var rawCached = otpCache.get(cacheKey);
      if (!rawCached) {
        return jsonOut({ ok: false, errorCode: 'OTP_EXPIRED', error: 'รหัสยืนยันหมดอายุแล้ว กรุณากดขอรหัสใหม่' });
      }
      var parsedOtp = JSON.parse(rawCached);
      var attempts = (Number(parsedOtp.attempts) || 0) + 1;
      if (attempts > 5) {
        otpCache.remove(cacheKey);
        return jsonOut({ ok: false, errorCode: 'OTP_LOCKED', error: 'กรอกรหัสผิดเกินจำนวนครั้ง กรุณากดขอรหัสใหม่' });
      }
      if (!constantTimeEquals(String(parsedOtp.code || ''), submittedCode)) {
        otpCache.put(cacheKey, JSON.stringify({ code: parsedOtp.code, attempts: attempts }), EMAIL_OTP_TTL_SEC);
        return jsonOut({ ok: false, errorCode: 'OTP_INVALID', error: 'รหัสยืนยัน 6 หลักไม่ถูกต้อง' });
      }
      otpCache.remove(cacheKey);
      var matchedByEmail = findUserRow(ss, { email: verifyEmail });
      appendSystemAudit(ss, matchedByEmail ? matchedByEmail.user.immutableUserId : 'otp', 'VERIFY_EMAIL_OTP', 'OK', verifyEmail);
      SpreadsheetApp.flush();
      return jsonOut({
        ok: true,
        verified: true,
        existingUser: matchedByEmail ? matchedByEmail.user : null,
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'PULL') {
      var chunks = readUserChunks(ss, userId);
      appendSystemAudit(ss, userId, 'PULL', 'OK', 'chunks=' + chunks.length);
      SpreadsheetApp.flush();
      return jsonOut({ ok: true, chunks: chunks, serverTime: new Date().toISOString() });
    }

    if (action === 'PUSH_STATE') {
      var incomingChunks = Array.isArray(payload.chunks) ? payload.chunks : [];
      var totalChars = 0;
      for (var i = 0; i < incomingChunks.length; i++) totalChars += String(incomingChunks[i]).length;

      writeUserChunks(ss, userId, incomingChunks, payload.stateUpdatedAt || new Date().toISOString(), payload.deviceName || payload.deviceId || 'Device');
      upsertUserRegistry(ss, userId, {
        username: payload.username,
        nickname: payload.nickname,
        email: payload.email,
        phone: payload.phone,
        authProviders: payload.authProviders,
        role: payload.role,
        chunkCount: incomingChunks.length,
        payloadChars: totalChars,
        txCount: payload.txCount || 0,
        digestSnapshotJson: payload.digestSnapshot ? JSON.stringify(payload.digestSnapshot) : undefined,
        lastSyncAt: new Date().toISOString()
      });
      appendSystemAudit(ss, userId, 'PUSH_STATE', 'OK', 'chunks=' + incomingChunks.length + ' chars=' + totalChars);
      SpreadsheetApp.flush();
      return jsonOut({ ok: true, chunkCount: incomingChunks.length, serverTime: new Date().toISOString() });
    }

    if (action === 'UPLOAD_FILE') {
      var upRes = handleUploadUserFile(userId, payload);
      appendSystemAudit(ss, userId, 'UPLOAD_FILE', upRes.ok ? 'OK' : 'ERR', String(payload.fileName || ''));
      SpreadsheetApp.flush();
      return jsonOut(upRes);
    }

    if (action === 'UPSERT_USER_META') {
      var upserted = upsertUserRegistry(ss, userId, payload);
      SpreadsheetApp.flush();
      return jsonOut({ ok: true, user: upserted, serverTime: new Date().toISOString() });
    }

    if (action === 'SEND_TEST_DIGEST') {
      var toEmail = String(payload.email || '');
      if (!toEmail) return jsonOut({ ok: false, error: 'Missing recipient email' });
      sendHtmlDigestEmail(toEmail, payload.nickname || 'คุณ', 'ตัวอย่างทดสอบ', payload.snapshot || {});
      appendSystemAudit(ss, userId, 'TEST_DIGEST', 'OK', toEmail);
      SpreadsheetApp.flush();
      return jsonOut({ ok: true, message: 'ส่งอีเมลตัวอย่างสำเร็จแล้ว', serverTime: new Date().toISOString() });
    }

    if (action === 'ADMIN_TELEMETRY') {
      var telemetry = buildAdminTelemetry(ss);
      return jsonOut(telemetry);
    }

    return jsonOut({ ok: false, error: 'Unsupported action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (e) {}
      lock.releaseLock();
    }
  }
}
`;
