/**
 * Complete, production-ready Google Apps Script (Code.gs) for:
 * - State_Chunks sheet (sharded <= 45,000-char JSON state payload)
 * - Audit_Log sheet (append-only distributed event log, pulls latest 200 rows)
 * - Transactions_Mirror sheet (clean human-readable ledger sorted by date)
 * - Google Drive folder "ExpenseTracker_Slips" for UPLOAD_FILE receipt images
 */
export const APPS_SCRIPT_CODE = `/**
 * จดเงิน (Local-First Personal Finance) — Google Sheets + Google Drive Sync Hub
 * รองรับ: PING | PULL | PUSH_STATE | UPLOAD_FILE
 *
 * วิธีติดตั้ง:
 * 1. เปิด Google Sheets -> Extensions -> Apps Script
 * 2. วางโค้ดทั้งหมดนี้แทนที่ไฟล์ Code.gs แล้วกด Save
 * 3. กด Deploy -> New deployment -> เลือก Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    - กด Authorize access เพื่อให้สิทธิ์เขียน Google Sheets และอัปโหลดสลิปเข้า Google Drive
 * 4. คัดลอก Web App URL (.../exec) มาวางในหน้า "ซิงก์และระบบคลาวด์" ของแอป
 */

var SHEET_CHUNKS = 'State_Chunks';
var SHEET_AUDIT = 'Audit_Log';
var SHEET_MIRROR = 'Transactions_Mirror';
var DRIVE_FOLDER_NAME = 'ExpenseTracker_Slips';

var CHUNK_HEADERS = ['chunk_index', 'payload_chunk', 'state_updated_at', 'total_chunks', 'updated_by_device'];
var AUDIT_HEADERS = ['id', 'timestamp', 'device_id', 'device_name', 'action', 'detail', 'rtt_ms'];
var MIRROR_HEADERS = ['id', 'date', 'type', 'category', 'title', 'amount', 'note', 'drive_url', 'updated_at'];

function getSpreadsheetOrThrow() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('ไม่พบไฟล์ Google Sheets ที่ผูกอยู่กับสคริปต์นี้ กรุณาสร้าง Apps Script จากเมนู Extensions -> Apps Script ภายในไฟล์ Google Sheets');
  }
  return ss;
}

function getOrCreateSheet(name, headers) {
  var ss = getSpreadsheetOrThrow();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    var headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setNumberFormat('@');
    headerRange.setValues([headers]);
    sheet.setFrozenRows(1);
    headerRange
      .setFontWeight('bold')
      .setBackground('#F1F5F9')
      .setFontColor('#0F172A');
  } else if (sheet.getLastRow() === 0) {
    var r = sheet.getRange(1, 1, 1, headers.length);
    r.setNumberFormat('@');
    r.setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getOrCreateSlipsFolder() {
  var folders = DriveApp.getFoldersByName(DRIVE_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(DRIVE_FOLDER_NAME);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function readStateChunks(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, CHUNK_HEADERS.length).getValues();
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

function readLatestAuditRows(sheet, maxRows) {
  var limit = Math.min(200, Number(maxRows) || 200);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  var totalDataRows = lastRow - 1;
  var count = Math.min(totalDataRows, limit);
  var startRow = lastRow - count + 1;
  var values = sheet.getRange(startRow, 1, count, AUDIT_HEADERS.length).getValues();
  var list = [];
  for (var i = values.length - 1; i >= 0; i--) {
    var r = values[i];
    if (!r[0]) continue;
    list.push({
      id: String(r[0]),
      timestamp: r[1] instanceof Date ? r[1].toISOString() : String(r[1] || ''),
      deviceId: String(r[2] || ''),
      deviceName: String(r[3] || ''),
      action: String(r[4] || ''),
      detail: String(r[5] || ''),
      rttMs: r[6] !== '' && r[6] !== null ? Number(r[6]) : undefined,
      synced: true
    });
  }
  return list;
}

function writeStateChunks(sheet, chunks, stateUpdatedAt, updatedByDevice) {
  sheet.clearContents();
  var headerRange = sheet.getRange(1, 1, 1, CHUNK_HEADERS.length);
  headerRange.setNumberFormat('@');
  headerRange.setValues([CHUNK_HEADERS]);
  if (!chunks || chunks.length === 0) return;

  var total = chunks.length;
  var rows = [];
  for (var i = 0; i < total; i++) {
    rows.push([String(i), String(chunks[i]), String(stateUpdatedAt || ''), String(total), String(updatedByDevice || '')]);
  }
  var dataRange = sheet.getRange(2, 1, rows.length, CHUNK_HEADERS.length);
  dataRange.setNumberFormat('@');
  dataRange.setValues(rows);
}

function appendAuditEntries(sheet, entries) {
  if (!entries || !entries.length) return;
  var rows = entries.map(function(e) {
    return [
      String(e.id || Utilities.getUuid()),
      String(e.timestamp || new Date().toISOString()),
      String(e.deviceId || ''),
      String(e.deviceName || ''),
      String(e.action || 'EVENT'),
      String(e.detail || ''),
      e.rttMs !== undefined && e.rttMs !== null ? String(Number(e.rttMs)) : ''
    ];
  });
  var startRow = Math.max(2, sheet.getLastRow() + 1);
  var range = sheet.getRange(startRow, 1, rows.length, AUDIT_HEADERS.length);
  range.setNumberFormat('@');
  range.setValues(rows);
}

function writeTransactionsMirror(sheet, mirrorRows) {
  sheet.clearContents();
  var headerRange = sheet.getRange(1, 1, 1, MIRROR_HEADERS.length);
  headerRange.setNumberFormat('@');
  headerRange.setValues([MIRROR_HEADERS]);
  if (!mirrorRows || mirrorRows.length === 0) return;

  var sorted = mirrorRows.slice().sort(function(a, b) {
    return String(b.date || '').localeCompare(String(a.date || ''));
  });

  var rows = sorted.map(function(t) {
    return [
      String(t.id || ''),
      String(t.date || ''),
      String(t.type || ''),
      String(t.category || ''),
      String(t.title || ''),
      Number(t.amount) || 0,
      String(t.note || ''),
      String(t.driveUrl || ''),
      String(t.updatedAt || '')
    ];
  });
  sheet.getRange(2, 1, rows.length, 5).setNumberFormat('@');
  sheet.getRange(2, 7, rows.length, 3).setNumberFormat('@');
  sheet.getRange(2, 1, rows.length, MIRROR_HEADERS.length).setValues(rows);
}

function handleUploadFile(payload) {
  var folder = getOrCreateSlipsFolder();
  var base64Data = String(payload.base64Data || '');
  var mimeType = String(payload.mimeType || 'image/jpeg');
  var fileName = String(payload.fileName || ('slip_' + Date.now() + '.jpg'));

  if (!base64Data) {
    return { ok: false, error: 'Missing base64Data for UPLOAD_FILE' };
  }

  var bytes = Utilities.base64Decode(base64Data);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var file = folder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (permErr) {
    // Some managed Google Workspace domains restrict public sharing; keep private Drive URL
  }

  var fileId = file.getId();
  var fileUrl = 'https://drive.google.com/uc?export=view&id=' + fileId;

  return {
    ok: true,
    driveFileId: fileId,
    driveFileUrl: fileUrl,
    driveFolderName: folder.getName(),
    serverTime: new Date().toISOString()
  };
}

function doGet(e) {
  try {
    var ss = getSpreadsheetOrThrow();
    var chunksSheet = getOrCreateSheet(SHEET_CHUNKS, CHUNK_HEADERS);
    var auditSheet = getOrCreateSheet(SHEET_AUDIT, AUDIT_HEADERS);
    getOrCreateSheet(SHEET_MIRROR, MIRROR_HEADERS);

    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).toUpperCase() : 'PING';
    if (action === 'PULL') {
      return jsonOut({
        ok: true,
        chunks: readStateChunks(chunksSheet),
        auditLog: readLatestAuditRows(auditSheet, 200),
        serverTime: new Date().toISOString()
      });
    }

    return jsonOut({
      ok: true,
      message: 'เชื่อมต่อ Google Sheets + Drive สำเร็จ',
      sheetName: ss.getName(),
      serverTime: new Date().toISOString()
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    lock.waitLock(20000);
    locked = true;
    var ss = getSpreadsheetOrThrow();
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var req = JSON.parse(rawBody);
    var action = String(req.action || '').toUpperCase();
    var payload = req.payload || {};

    var chunksSheet = getOrCreateSheet(SHEET_CHUNKS, CHUNK_HEADERS);
    var auditSheet = getOrCreateSheet(SHEET_AUDIT, AUDIT_HEADERS);
    var mirrorSheet = getOrCreateSheet(SHEET_MIRROR, MIRROR_HEADERS);

    if (action === 'PING') {
      var folder = getOrCreateSlipsFolder();
      return jsonOut({
        ok: true,
        message: 'เชื่อมต่อ Google Sheets + Drive สำเร็จ',
        sheetName: ss.getName(),
        driveFolderName: folder.getName(),
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'PULL') {
      return jsonOut({
        ok: true,
        chunks: readStateChunks(chunksSheet),
        auditLog: readLatestAuditRows(auditSheet, payload.maxAuditRows || 200),
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'PUSH_STATE') {
      var chunks = Array.isArray(payload.chunks) ? payload.chunks : [];
      var updatedBy = String(payload.deviceName || payload.deviceId || 'Unknown');
      writeStateChunks(chunksSheet, chunks, payload.stateUpdatedAt || new Date().toISOString(), updatedBy);

      if (Array.isArray(payload.newAuditEntries) && payload.newAuditEntries.length > 0) {
        appendAuditEntries(auditSheet, payload.newAuditEntries);
      }

      var mirroredCount = 0;
      if (Array.isArray(payload.mirrorRows)) {
        writeTransactionsMirror(mirrorSheet, payload.mirrorRows);
        mirroredCount = payload.mirrorRows.length;
      }

      SpreadsheetApp.flush();

      return jsonOut({
        ok: true,
        chunkCount: chunks.length,
        mirroredRows: mirroredCount,
        serverTime: new Date().toISOString()
      });
    }

    if (action === 'UPLOAD_FILE') {
      return jsonOut(handleUploadFile(payload));
    }

    return jsonOut({ ok: false, error: 'Unsupported action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (flushErr) {}
      lock.releaseLock();
    }
  }
}
`;
