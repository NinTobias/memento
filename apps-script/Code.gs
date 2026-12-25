/**
 * Memento backend for Google Apps Script, bound to a Google Sheet.
 * See README.md for the setup.
 */

const SHEET_NAME = 'Graeber';

// Compares with the script property SECRET. Without that property, all requests are rejected.
function isAuthorized(secret) {
    const expected = PropertiesService.getScriptProperties().getProperty('SECRET');
    return Boolean(expected) && secret === expected;
}

const COLUMNS = [
    'id',
    'anrede',
    'vorname',
    'nachname',
    'spitzname',
    'geboren',
    'gestorben',
    'beitritt',
    'friedhof',
    'abteil',
    'feld',
    'reihe',
    'nummer',
    'vita',
    'bildData',
    'latitude',
    'longitude',
    'aufgeloest', // 'ja' if the grave no longer exists, otherwise empty
    'updatedAt'
];

const COL_ID = 0;
const COL_BILD = COLUMNS.indexOf('bildData');

const IMAGE_FOLDER_NAME = 'Gräberverzeichnis Bilder';

function doGet(e) {
    if (!e || !e.parameter || !isAuthorized(e.parameter.secret)) {
        return jsonResponse({ error: 'unauthorized' });
    }
    const sheet = getSheet();
    if (sheet.getLastRow() < 2) return jsonResponse([]);

    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, COLUMNS.length).getValues();
    const rows = data
        .filter(row => row[COL_ID] !== '' && row[COL_ID] !== null)
        .map(row => {
            const obj = {};
            COLUMNS.forEach((col, i) => { obj[col] = row[i]; });
            return obj;
        });
    return jsonResponse(rows);
}

function doPost(e) {
    const lock = LockService.getScriptLock();
    try {
        let body;
        try {
            body = JSON.parse(e.postData.contents);
        } catch (err) {
            return jsonResponse({ error: 'invalid_request' });
        }
        if (!isAuthorized(body.secret)) {
            return jsonResponse({ error: 'unauthorized' });
        }

        lock.waitLock(30000); // serialize concurrent writes
        const sheet = getSheet();

        if (body.action === 'upsert') {
            const g = body.grave || {};
            const rowIndex = findRowById(sheet, g.id);

            // Take the existing image from the sheet, not from the client
            let bild = '';
            if (rowIndex > 0) {
                bild = String(sheet.getRange(rowIndex, COL_BILD + 1).getValue() || '');
            }

            if (body.image) {
                const fileId = saveImageToDrive(body.image, g.id);
                trashImageByUrl(bild);
                bild = driveImageUrl(fileId);
            }
            g.bildData = bild;

            g.updatedAt = new Date().toISOString();

            const rowValues = COLUMNS.map(col => (g[col] !== undefined && g[col] !== null) ? g[col] : '');
            if (rowIndex > 0) {
                sheet.getRange(rowIndex, 1, 1, COLUMNS.length).setValues([rowValues]);
            } else {
                sheet.appendRow(rowValues);
            }
            return jsonResponse({ ok: true });
        }

        if (body.action === 'delete') {
            const rowIndex = findRowById(sheet, body.id);
            if (rowIndex > 0) {
                trashImageByUrl(String(sheet.getRange(rowIndex, COL_BILD + 1).getValue() || ''));
                sheet.deleteRow(rowIndex);
            }
            return jsonResponse({ ok: true });
        }

        return jsonResponse({ error: 'unknown_action' });

    } catch (err) {
        return jsonResponse({ error: err.toString() });
    } finally {
        try { lock.releaseLock(); } catch (e2) { }
    }
}

// Reads only the ID column to avoid loading the whole sheet
function findRowById(sheet, id) {
    const last = sheet.getLastRow();
    if (last < 2) return -1;
    const ids = sheet.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === String(id)) return i + 2;
    }
    return -1;
}

// ===== Images in Google Drive =====

function getImageFolder() {
    const folders = DriveApp.getFoldersByName(IMAGE_FOLDER_NAME);
    if (folders.hasNext()) return folders.next();
    return DriveApp.createFolder(IMAGE_FOLDER_NAME);
}

function saveImageToDrive(dataUrl, id) {
    const m = /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(String(dataUrl));
    if (!m) throw new Error('Ungültiges Bildformat');
    const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], id + '-' + Date.now() + '.jpg');
    const file = getImageFolder().createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getId();
}

function driveImageUrl(fileId) {
    return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w800';
}

function trashImageByUrl(url) {
    const m = /[?&]id=([\w-]+)/.exec(String(url || ''));
    if (!m) return;
    try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (e) { /* file no longer exists */ }
}

function getSheet() {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
        sheet = ss.insertSheet(SHEET_NAME);
        sheet.appendRow(COLUMNS);
        // Format all columns as text so that Google Sheets does not convert dates
        sheet.getRange(1, 1, sheet.getMaxRows(), COLUMNS.length).setNumberFormat('@');
    }
    return sheet;
}

function jsonResponse(obj) {
    return ContentService
        .createTextOutput(JSON.stringify(obj))
        .setMimeType(ContentService.MimeType.JSON);
}

// ===== Backup =====
// Run createDailyBackupTrigger() once to enable daily backups. Each backup is a standalone
// copy of the data. All copies from the last DAILY_KEEP_DAYS days are kept, then the
// newest one per month for up to MONTHLY_KEEP_DAYS days.

const BACKUP_FOLDER_NAME = 'Gräberverzeichnis Backups';
const DAILY_KEEP_DAYS = 14;
const MONTHLY_KEEP_DAYS = 365;

function getOrCreateBackupFolder() {
    const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
    if (folders.hasNext()) return folders.next();
    return DriveApp.createFolder(BACKUP_FOLDER_NAME);
}

function backupSheet() {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const folder = getOrCreateBackupFolder();
    const timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HH-mm');

    // A new spreadsheet, because copying the file would also copy the bound script
    const backup = SpreadsheetApp.create(`Backup ${timestamp} – ${ss.getName()}`);
    const defaultSheet = backup.getSheets()[0];
    ss.getSheets().forEach(sh => sh.copyTo(backup).setName(sh.getName()));
    backup.deleteSheet(defaultSheet);
    SpreadsheetApp.flush();

    DriveApp.getFileById(backup.getId()).moveTo(folder);
    cleanupOldBackups(folder);
}

// Takes a list of { date, ref } and returns the refs to delete
function selectBackupsToTrash(items, now) {
    const DAY = 24 * 60 * 60 * 1000;
    const sorted = items.slice().sort((a, b) => b.date - a.date); // newest first
    const monthsKept = {};
    const trash = [];
    sorted.forEach(item => {
        const ageDays = (now - item.date) / DAY;
        const monthKey = item.date.getFullYear() + '-' + item.date.getMonth();
        if (ageDays <= DAILY_KEEP_DAYS) {
            monthsKept[monthKey] = true;
        } else if (ageDays <= MONTHLY_KEEP_DAYS && !monthsKept[monthKey]) {
            monthsKept[monthKey] = true;
        } else {
            trash.push(item.ref);
        }
    });
    return trash;
}

function cleanupOldBackups(folder) {
    const items = [];
    const files = folder.getFiles();
    while (files.hasNext()) {
        const f = files.next();
        items.push({ date: f.getDateCreated(), ref: f });
    }
    selectBackupsToTrash(items, new Date()).forEach(f => f.setTrashed(true));
}

function createDailyBackupTrigger() {
    ScriptApp.getProjectTriggers().forEach(t => {
        if (t.getHandlerFunction() === 'backupSheet') ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger('backupSheet')
        .timeBased()
        .everyDays(1)
        .atHour(3)
        .create();
    backupSheet();
}
