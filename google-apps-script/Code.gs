/**
 * Church Music Sign-Up — Google Apps Script backend
 *
 * Bound to a single Google Sheet. Paste this file into Extensions → Apps Script,
 * then Deploy → New deployment → Web app:
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * TEAM AND ADMIN PASSCODES
 *   Change TEAM_PASSCODE and ADMIN_PASSCODE below before you deploy, or set
 *   Script Properties named TEAM_PASSCODE and ADMIN_PASSCODE
 *   (Project Settings → Script Properties). A Script Property wins over the
 *   constant, so you can rotate a passcode later without editing this file.
 *   After rotating, phones will be asked to enter the new passcode.
 *   Use two different passcodes. The admin passcode unlocks Song of the Month
 *   edits, adding or removing special dates, removing any sign-up,
 *   posting or clearing a Sunday setlist (pasted text or PDF), and
 *   viewing submitted song suggestions. Team members can still submit a
 *   suggestion, but state responses omit the suggestion list for them.
 *
 * ROLE CAPACITY PER SUNDAY
 *   Piano 1, Guitar 1, Bass 1, Drums 1, Singing 2.
 *   Capacity is checked inside LockService.getScriptLock() so two phones
 *   cannot double-book a full slot.
 *   Legacy Soundboard rows on the Signups tab are ignored.
 *
 * Tabs created automatically if missing:
 *   Signups         — date, role, name, updatedAt
 *   Dates           — special services and one-off practices
 *                     columns: date, label, note, type, time
 *                     type is "service" or "practice"
 *   Roster          — team names remembered from sign-ups
 *   SongSuggestions — id, song, note, suggestedBy, createdAt, url
 *                     url is optional. Older sheets without this column
 *                     are migrated automatically; existing rows keep a blank url.
 *   Settings        — key, title, url, note, updatedAt
 *                     the songOfTheMonth row holds the current Song of the Month
 *   Setlists        — date, text, pdfUrl, pdfFileId, pdfName, updatedAt
 *                     pasted setlist text and the Google Drive PDF for that Sunday
 *
 * Uploaded setlist PDFs are stored in a Drive folder named
 * "Church Music Setlists". Running setup() or deploying the Web App asks
 * once for Google Drive permission so this script can create that folder
 * and share each PDF as anyone-with-the-link can view.
 *
 * Optional: paste a spreadsheet ID below if this script is not bound to the sheet.
 */
var SPREADSHEET_ID = '';

// Fallback passcodes. Prefer Script Properties in production.
const TEAM_PASSCODE = 'CHANGE_ME';
const ADMIN_PASSCODE = 'CHANGE_ADMIN';

var SIGNUP_ROLES = ['Piano', 'Guitar', 'Bass', 'Drums', 'Singing'];
var ROLE_CAPACITY = { Piano: 1, Guitar: 1, Bass: 1, Drums: 1, Singing: 2 };
var SIGNUPS_HEADERS = ['date', 'role', 'name', 'updatedAt'];
var DATES_HEADERS = ['date', 'label', 'note', 'type', 'time'];
var ROSTER_HEADERS = ['name', 'updatedAt'];
var SONG_SUGGESTIONS_HEADERS = ['id', 'song', 'note', 'suggestedBy', 'createdAt', 'url'];
var SETTINGS_HEADERS = ['key', 'title', 'url', 'note', 'updatedAt'];
var SETLISTS_HEADERS = ['date', 'text', 'pdfUrl', 'pdfFileId', 'pdfName', 'updatedAt'];
var SONG_OF_THE_MONTH_KEY = 'songOfTheMonth';
var SETLIST_FOLDER_NAME = 'Church Music Setlists';
var MAX_SETLIST_TEXT = 20000;
var MAX_PDF_BYTES = 10 * 1024 * 1024;

function doGet(e) {
  return handleRequest_(e, 'GET');
}

function doPost(e) {
  return handleRequest_(e, 'POST');
}

function setup() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureSheets_();
    getSetlistFolder_();
  } finally {
    lock.releaseLock();
  }
}

function handleRequest_(e, method) {
  var callback = e && e.parameter && e.parameter.callback;
  try {
    var payload = {};
    if (method === 'POST') {
      payload = parseBody_(e);
    } else if (e && e.parameter) {
      payload = e.parameter;
    }

    var access = passcodeRole_(payload.passcode);
    if (!access) {
      return output_({ ok: false, error: 'unauthorized' }, callback);
    }
    var isAdmin = access === 'admin';

    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      ensureSheets_();

      var action = String(payload.action || 'state').trim();
      var result;
      if (action === 'state' || action === 'getRoster' || action === '') {
        result = getState_(isAdmin);
      } else if (action === 'toggle') {
        result = toggleSignup_(payload);
      } else if (action === 'addDate') {
        result = isAdmin ? addDate_(payload) : adminRequired_();
      } else if (action === 'removeDate') {
        result = isAdmin ? removeDate_(payload) : adminRequired_();
      } else if (action === 'upsertRoster') {
        result = upsertRosterAction_(payload);
      } else if (action === 'suggestSong') {
        result = suggestSong_(payload);
      } else if (action === 'setSongOfTheMonth') {
        result = isAdmin ? setSongOfTheMonth_(payload) : adminRequired_();
      } else if (action === 'removeSignup') {
        result = isAdmin ? removeSignup_(payload) : adminRequired_();
      } else if (action === 'saveSetlistText') {
        result = isAdmin ? saveSetlistText_(payload) : adminRequired_();
      } else if (action === 'uploadSetlistPdf') {
        result = isAdmin ? uploadSetlistPdf_(payload) : adminRequired_();
      } else if (action === 'removeSetlistPdf') {
        result = isAdmin ? removeSetlistPdf_(payload) : adminRequired_();
      } else {
        result = { ok: false, error: 'Unknown action: ' + action };
      }

      if (result && action !== 'state' && action !== 'getRoster' && (result.ok !== false || result.error === 'slot_taken')) {
        var state = getState_(isAdmin);
        result.signups = state.signups;
        result.dates = state.dates;
        result.roster = state.roster;
        result.songOfTheMonth = state.songOfTheMonth;
        result.songSuggestions = state.songSuggestions;
        result.setlists = state.setlists;
        result.isAdmin = isAdmin;
        result.roles = state.roles;
        result.capacities = state.capacities;
      } else if (result && result.ok !== false) {
        result.isAdmin = isAdmin;
      }
      return output_(result, callback);
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return output_({ ok: false, error: String(err && err.message ? err.message : err) }, callback);
  }
}

function readPasscodeProperty_(name, fallback) {
  var stored = '';
  try {
    stored = PropertiesService.getScriptProperties().getProperty(name) || '';
  } catch (err) {
    stored = '';
  }
  stored = String(stored).trim();
  if (stored) return stored;
  return String(fallback || '').trim();
}

function getTeamPasscode_() {
  return readPasscodeProperty_('TEAM_PASSCODE', TEAM_PASSCODE);
}

function getAdminPasscode_() {
  return readPasscodeProperty_('ADMIN_PASSCODE', ADMIN_PASSCODE);
}

function constantTimeEqual_(received, expected) {
  received = String(received || '');
  expected = String(expected || '');
  if (!expected) return false;
  if (received.length !== expected.length) return false;
  var mismatch = 0;
  for (var i = 0; i < expected.length; i++) {
    mismatch |= received.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return mismatch === 0;
}

function passcodeRole_(given) {
  var adminOk = constantTimeEqual_(given, getAdminPasscode_());
  var teamOk = constantTimeEqual_(given, getTeamPasscode_());
  if (adminOk) return 'admin';
  if (teamOk) return 'team';
  return '';
}

function adminRequired_() {
  return { ok: false, error: 'Admin passcode required for that action.' };
}

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  var raw = String(e.postData.contents || '').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error('Request body must be JSON.');
  }
}

function getSpreadsheet_() {
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('No spreadsheet found. Open this script from the Google Sheet (Extensions → Apps Script), or paste the spreadsheet ID into SPREADSHEET_ID.');
  }
  return ss;
}

function ensureSheets_() {
  var ss = getSpreadsheet_();
  ensureSheet_(ss, 'Signups', SIGNUPS_HEADERS);
  ensureSheet_(ss, 'Dates', DATES_HEADERS);
  ensureSheet_(ss, 'Roster', ROSTER_HEADERS);
  ensureSheet_(ss, 'SongSuggestions', SONG_SUGGESTIONS_HEADERS);
  ensureSheet_(ss, 'Settings', SETTINGS_HEADERS);
  ensureSheet_(ss, 'Setlists', SETLISTS_HEADERS);
  migrateDatesHeaders_();
  migrateSettingsHeaders_();
  migrateSetlistsHeaders_();
  migrateSongSuggestionsHeaders_();
  ensureSongOfTheMonthRow_();
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  var lastCol = Math.max(sheet.getLastColumn(), headers.length);
  var first = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var empty = first.every(function (cell) { return String(cell || '').trim() === ''; });
  if (empty) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function getSheet_(name) {
  return getSpreadsheet_().getSheetByName(name);
}

function migrateDatesHeaders_() {
  var sheet = getSheet_('Dates');
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  if (headers[0] !== 'date') return;
  for (var i = 0; i < DATES_HEADERS.length; i++) {
    if (headers[i] !== DATES_HEADERS[i]) {
      sheet.getRange(1, i + 1).setValue(DATES_HEADERS[i]).setFontWeight('bold');
    }
  }
}

function migrateSettingsHeaders_() {
  var sheet = getSheet_('Settings');
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  if (headers[0] !== 'key' && headers[0] !== 'title') return;
  for (var i = 0; i < SETTINGS_HEADERS.length; i++) {
    if (headers[i] !== SETTINGS_HEADERS[i]) {
      sheet.getRange(1, i + 1).setValue(SETTINGS_HEADERS[i]).setFontWeight('bold');
    }
  }
}

function migrateSetlistsHeaders_() {
  var sheet = getSheet_('Setlists');
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  if (headers[0] !== 'date') return;
  for (var i = 0; i < SETLISTS_HEADERS.length; i++) {
    if (headers[i] !== SETLISTS_HEADERS[i].toLowerCase()) {
      sheet.getRange(1, i + 1).setValue(SETLISTS_HEADERS[i]).setFontWeight('bold');
    }
  }
}

function migrateSongSuggestionsHeaders_() {
  var sheet = getSheet_('SongSuggestions');
  if (!sheet) return;
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  if (headers[0] !== 'id') return;
  var hasUrl = false;
  for (var i = 0; i < headers.length; i++) {
    if (headers[i] === 'url') hasUrl = true;
  }
  if (hasUrl) return;
  var col = headers.length;
  while (col > 0 && headers[col - 1] === '') col--;
  sheet.getRange(1, col + 1).setValue('url').setFontWeight('bold');
}

function songSuggestionColumns_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), SONG_SUGGESTIONS_HEADERS.length);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim().toLowerCase();
  });
  var map = { id: 0, song: 1, note: 2, suggestedBy: 3, createdAt: 4, url: -1 };
  for (var i = 0; i < headers.length; i++) {
    if (headers[i] === 'id') map.id = i;
    else if (headers[i] === 'song') map.song = i;
    else if (headers[i] === 'note') map.note = i;
    else if (headers[i] === 'suggestedby') map.suggestedBy = i;
    else if (headers[i] === 'createdat') map.createdAt = i;
    else if (headers[i] === 'url') map.url = i;
  }
  return map;
}

function ensureSongOfTheMonthRow_() {
  var sheet = getSheet_('Settings');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0] || '').trim() === SONG_OF_THE_MONTH_KEY) return;
  }
  sheet.appendRow([SONG_OF_THE_MONTH_KEY, '', '', '', '']);
}

function getState_(isAdmin) {
  return {
    ok: true,
    isAdmin: !!isAdmin,
    roles: SIGNUP_ROLES.slice(),
    capacities: ROLE_CAPACITY,
    signups: readSignups_(),
    dates: readDates_(),
    roster: readRoster_(),
    songOfTheMonth: readSongOfTheMonth_(),
    songSuggestions: isAdmin ? readSongSuggestions_() : [],
    setlists: readSetlists_()
  };
}

function readSignups_() {
  var sheet = getSheet_('Signups');
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var date = formatDate_(values[i][0]);
    var role = normalizeRole_(values[i][1]);
    var name = String(values[i][2] || '').trim();
    // Skip incomplete rows and retired roles such as Soundboard.
    if (!date || !role || !name) continue;
    out.push({
      date: date,
      role: role,
      name: name,
      updatedAt: formatTimestamp_(values[i][3])
    });
  }
  return out;
}

function readDates_() {
  var sheet = getSheet_('Dates');
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var date = formatDate_(values[i][0]);
    if (!date) continue;
    var type = String(values[i][3] || '').trim().toLowerCase();
    if (type !== 'practice') type = 'service';
    out.push({
      date: date,
      label: String(values[i][1] || '').trim(),
      note: String(values[i][2] || '').trim(),
      type: type,
      time: String(values[i][4] || '').trim()
    });
  }
  return out;
}

function readRoster_() {
  var sheet = getSheet_('Roster');
  var values = sheet.getDataRange().getValues();
  var seen = {};
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var name = String(values[i][0] || '').trim();
    if (!name) continue;
    var key = normalizeName_(name);
    if (seen[key]) continue;
    seen[key] = true;
    out.push({
      name: name,
      updatedAt: formatTimestamp_(values[i][1])
    });
  }
  var signups = readSignups_();
  for (var s = 0; s < signups.length; s++) {
    var sKey = normalizeName_(signups[s].name);
    if (seen[sKey]) continue;
    seen[sKey] = true;
    out.push({ name: signups[s].name, updatedAt: signups[s].updatedAt || '' });
  }
  out.sort(function (a, b) { return a.name.localeCompare(b.name); });
  return out;
}

function toggleSignup_(payload) {
  var date = normalizeDate_(payload.date);
  var name = String(payload.name || '').trim();
  var role = normalizeRole_(payload.role);
  if (!date) throw new Error('A valid service date is required.');
  if (!name) throw new Error('A name is required to sign up.');
  if (!role) throw new Error('Role must be Piano, Guitar, Bass, Drums, or Singing.');

  var sheet = getSheet_('Signups');
  var values = sheet.getDataRange().getValues();
  var nameKey = normalizeName_(name);
  var foundRow = -1;
  var taken = [];
  for (var i = 1; i < values.length; i++) {
    if (formatDate_(values[i][0]) !== date || normalizeRole_(values[i][1]) !== role) continue;
    var rowName = String(values[i][2] || '').trim();
    if (!rowName) continue;
    taken.push(rowName);
    if (normalizeName_(rowName) === nameKey) foundRow = i + 1;
  }

  if (foundRow > 0) {
    sheet.deleteRow(foundRow);
    upsertRoster_(name);
    return { ok: true, signedUp: false, date: date, role: role, name: name };
  }

  var capacity = ROLE_CAPACITY[role] || 0;
  if (taken.length >= capacity) {
    return {
      ok: false,
      error: 'slot_taken',
      takenBy: taken.join(', '),
      date: date,
      role: role,
      capacity: capacity
    };
  }

  sheet.appendRow([date, role, name, new Date()]);
  upsertRoster_(name);
  return { ok: true, signedUp: true, date: date, role: role, name: name };
}

function removeSignup_(payload) {
  var date = normalizeDate_(payload.date);
  var name = String(payload.name || '').trim();
  var role = normalizeRole_(payload.role);
  if (!date) throw new Error('A valid service date is required.');
  if (!name) throw new Error('A name is required.');
  if (!role) throw new Error('Role must be Piano, Guitar, Bass, Drums, or Singing.');

  var sheet = getSheet_('Signups');
  var values = sheet.getDataRange().getValues();
  var nameKey = normalizeName_(name);
  for (var i = values.length - 1; i >= 1; i--) {
    if (
      formatDate_(values[i][0]) === date &&
      normalizeRole_(values[i][1]) === role &&
      normalizeName_(values[i][2]) === nameKey
    ) {
      sheet.deleteRow(i + 1);
    }
  }
  return { ok: true, date: date, role: role, name: name };
}

function addDate_(payload) {
  var date = normalizeDate_(payload.date);
  var label = String(payload.label || '').trim();
  var note = String(payload.note || '').trim();
  var type = String(payload.type || 'service').trim().toLowerCase();
  var time = String(payload.time || '').trim();
  if (type !== 'practice') type = 'service';
  if (!date) throw new Error('A valid date is required.');
  if (!label) label = type === 'practice' ? 'Rehearsal' : 'Special service';

  var sheet = getSheet_('Dates');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (formatDate_(values[i][0]) === date) {
      sheet.getRange(i + 1, 1, 1, 5).setValues([[date, label, note, type, time]]);
      return { ok: true, date: date, label: label, note: note, type: type, time: time, updated: true };
    }
  }
  sheet.appendRow([date, label, note, type, time]);
  return { ok: true, date: date, label: label, note: note, type: type, time: time, updated: false };
}

function removeDate_(payload) {
  var date = normalizeDate_(payload.date);
  if (!date) throw new Error('A valid service date is required.');
  var sheet = getSheet_('Dates');
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (formatDate_(values[i][0]) === date) sheet.deleteRow(i + 1);
  }
  return { ok: true, date: date };
}

function upsertRosterAction_(payload) {
  var name = String(payload.name || '').trim();
  if (!name) throw new Error('A name is required.');
  upsertRoster_(name);
  return { ok: true, name: name };
}

function readSongOfTheMonth_() {
  var sheet = getSheet_('Settings');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0] || '').trim() !== SONG_OF_THE_MONTH_KEY) continue;
    return {
      title: String(values[i][1] || '').trim(),
      url: String(values[i][2] || '').trim(),
      note: String(values[i][3] || '').trim(),
      updatedAt: formatTimestamp_(values[i][4])
    };
  }
  return { title: '', url: '', note: '', updatedAt: '' };
}

function readSongSuggestions_() {
  var sheet = getSheet_('SongSuggestions');
  var values = sheet.getDataRange().getValues();
  var cols = songSuggestionColumns_(sheet);
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var song = String(values[i][cols.song] || '').trim();
    if (!song) continue;
    var url = cols.url >= 0 ? safeStoredHttpUrl_(values[i][cols.url]) : '';
    out.push({
      id: String(values[i][cols.id] || '').trim(),
      song: song,
      note: String(values[i][cols.note] || '').trim(),
      url: url,
      suggestedBy: String(values[i][cols.suggestedBy] || '').trim(),
      createdAt: formatTimestamp_(values[i][cols.createdAt])
    });
  }
  out.sort(function (a, b) {
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  return out.slice(0, 50);
}

function suggestSong_(payload) {
  var song = String(payload.song || '').trim().replace(/\s+/g, ' ');
  var note = String(payload.note || '').trim();
  var url = optionalHttpUrl_(payload.url);
  var suggestedBy = String(payload.suggestedBy || payload.name || '').trim().replace(/\s+/g, ' ');
  if (!song) throw new Error('A song title is required.');
  if (song.length > 80) throw new Error('Song titles can be up to 80 characters.');
  if (note.length > 120) throw new Error('Notes can be up to 120 characters.');
  if (!suggestedBy) suggestedBy = 'Guest';
  if (suggestedBy.length > 40) throw new Error('Names can be up to 40 characters.');

  var id = Utilities.getUuid();
  var createdAt = new Date();
  appendSongSuggestion_(id, song, note, suggestedBy, createdAt, url);
  if (suggestedBy !== 'Guest') upsertRoster_(suggestedBy);
  return { ok: true, id: id, song: song, note: note, url: url, suggestedBy: suggestedBy };
}

function appendSongSuggestion_(id, song, note, suggestedBy, createdAt, url) {
  var sheet = getSheet_('SongSuggestions');
  migrateSongSuggestionsHeaders_();
  var cols = songSuggestionColumns_(sheet);
  var width = Math.max(sheet.getLastColumn(), SONG_SUGGESTIONS_HEADERS.length);
  if (cols.url >= 0) width = Math.max(width, cols.url + 1);
  var row = [];
  for (var i = 0; i < width; i++) row.push('');
  row[cols.id] = id;
  row[cols.song] = song;
  row[cols.note] = note;
  row[cols.suggestedBy] = suggestedBy;
  row[cols.createdAt] = createdAt;
  if (cols.url >= 0) row[cols.url] = url;
  sheet.appendRow(row);
}

function setSongOfTheMonth_(payload) {
  var title = String(payload.title || '').trim().replace(/\s+/g, ' ');
  var url = String(payload.url || '').trim();
  var note = String(payload.note || '').trim();
  if (!title) throw new Error('A song title is required.');
  if (title.length > 80) throw new Error('Song titles can be up to 80 characters.');
  if (note.length > 120) throw new Error('Notes can be up to 120 characters.');
  if (url) url = requireHttpUrl_(url);

  var sheet = getSheet_('Settings');
  var values = sheet.getDataRange().getValues();
  var updatedAt = new Date();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0] || '').trim() === SONG_OF_THE_MONTH_KEY) {
      sheet.getRange(i + 1, 1, 1, 5).setValues([[SONG_OF_THE_MONTH_KEY, title, url, note, updatedAt]]);
      return { ok: true, title: title, url: url, note: note };
    }
  }
  sheet.appendRow([SONG_OF_THE_MONTH_KEY, title, url, note, updatedAt]);
  return { ok: true, title: title, url: url, note: note };
}

function readSetlists_() {
  var sheet = getSheet_('Setlists');
  var values = sheet.getDataRange().getValues();
  var out = {};
  for (var i = 1; i < values.length; i++) {
    var date = formatDate_(values[i][0]);
    if (!date) continue;
    out[date] = {
      date: date,
      text: String(values[i][1] || ''),
      pdfUrl: String(values[i][2] || '').trim(),
      pdfFileId: String(values[i][3] || '').trim(),
      pdfName: String(values[i][4] || '').trim(),
      updatedAt: formatTimestamp_(values[i][5])
    };
  }
  return out;
}

function findSetlistRow_(sheet, date) {
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (formatDate_(values[i][0]) === date) return i + 1;
  }
  return -1;
}

function writeSetlistRow_(date, text, pdfUrl, pdfFileId, pdfName) {
  var sheet = getSheet_('Setlists');
  var row = findSetlistRow_(sheet, date);
  var updatedAt = new Date();
  var values = [date, text, pdfUrl, pdfFileId, pdfName, updatedAt];
  if (row > 0) sheet.getRange(row, 1, 1, 6).setValues([values]);
  else sheet.appendRow(values);
}

function currentSetlist_(date) {
  return readSetlists_()[date] || { date: date, text: '', pdfUrl: '', pdfFileId: '', pdfName: '', updatedAt: '' };
}

function saveSetlistText_(payload) {
  var date = normalizeDate_(payload.date);
  if (!date) throw new Error('A valid service date is required.');
  var text = String(payload.text == null ? '' : payload.text);
  if (text.length > MAX_SETLIST_TEXT) throw new Error('Setlist text can be up to 20,000 characters.');
  var current = currentSetlist_(date);
  writeSetlistRow_(date, text, current.pdfUrl || '', current.pdfFileId || '', current.pdfName || '');
  return { ok: true, date: date };
}

function uploadSetlistPdf_(payload) {
  var date = normalizeDate_(payload.date);
  if (!date) throw new Error('A valid service date is required.');
  var fileName = sanitizePdfName_(payload.fileName);
  var base64Data = String(payload.base64Data || '').trim();
  if (!base64Data) throw new Error('A PDF file is required.');
  if (base64Data.slice(0, 5) === 'data:') {
    var comma = base64Data.indexOf(',');
    if (comma !== -1) base64Data = base64Data.slice(comma + 1);
  }
  var bytes;
  try {
    bytes = Utilities.base64Decode(base64Data);
  } catch (err) {
    throw new Error('The PDF upload could not be decoded.');
  }
  if (!bytes || bytes.length < 5) throw new Error('That PDF file is empty.');
  if (bytes.length > MAX_PDF_BYTES) throw new Error('PDF files can be up to 10 MB.');
  if (!isPdfBytes_(bytes)) throw new Error('Only PDF files can be uploaded.');

  var current = currentSetlist_(date);
  var folder = getSetlistFolder_();
  var blob = Utilities.newBlob(bytes, 'application/pdf', fileName);
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  if (current.pdfFileId) trashDriveFile_(current.pdfFileId);
  writeSetlistRow_(date, current.text || '', file.getUrl(), file.getId(), fileName);
  return { ok: true, date: date, pdfUrl: file.getUrl(), pdfFileId: file.getId(), pdfName: fileName };
}

function removeSetlistPdf_(payload) {
  var date = normalizeDate_(payload.date);
  if (!date) throw new Error('A valid service date is required.');
  var current = currentSetlist_(date);
  if (current.pdfFileId) trashDriveFile_(current.pdfFileId);
  writeSetlistRow_(date, current.text || '', '', '', '');
  return { ok: true, date: date };
}

function getSetlistFolder_() {
  var folders = DriveApp.getFoldersByName(SETLIST_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(SETLIST_FOLDER_NAME);
}

function trashDriveFile_(fileId) {
  fileId = String(fileId || '').trim();
  if (!fileId) return;
  try {
    DriveApp.getFileById(fileId).setTrashed(true);
  } catch (err) {}
}

function sanitizePdfName_(name) {
  var raw = String(name || 'setlist.pdf').trim().replace(/[\\\/:*?"<>|]+/g, '-');
  if (!raw) raw = 'setlist.pdf';
  if (!/\.pdf$/i.test(raw)) raw += '.pdf';
  if (raw.length > 120) raw = raw.slice(0, 116) + '.pdf';
  return raw;
}

function pdfByte_(bytes, index) {
  var value = bytes[index];
  return value < 0 ? value + 256 : value;
}

function isPdfBytes_(bytes) {
  return pdfByte_(bytes, 0) === 0x25 &&
    pdfByte_(bytes, 1) === 0x50 &&
    pdfByte_(bytes, 2) === 0x44 &&
    pdfByte_(bytes, 3) === 0x46;
}

function requireHttpUrl_(url) {
  var raw = String(url || '').trim();
  if (raw.length > 500) throw new Error('That link is too long.');
  if (!/^https?:\/\//i.test(raw)) {
    throw new Error('Song links must start with http:// or https://.');
  }
  return raw;
}

function optionalHttpUrl_(url) {
  var raw = String(url || '').trim();
  if (!raw) return '';
  return requireHttpUrl_(raw);
}

function safeStoredHttpUrl_(url) {
  var raw = String(url || '').trim();
  if (!raw || raw.length > 500) return '';
  if (!/^https?:\/\//i.test(raw)) return '';
  return raw;
}

function upsertRoster_(name) {
  name = String(name || '').trim();
  if (!name) return;
  var sheet = getSheet_('Roster');
  var values = sheet.getDataRange().getValues();
  var key = normalizeName_(name);
  for (var i = 1; i < values.length; i++) {
    if (normalizeName_(values[i][0]) === key) {
      sheet.getRange(i + 1, 1, 1, 2).setValues([[name, new Date()]]);
      return;
    }
  }
  sheet.appendRow([name, new Date()]);
}

function normalizeRole_(role) {
  var raw = String(role || '').trim().toLowerCase();
  for (var i = 0; i < SIGNUP_ROLES.length; i++) {
    if (SIGNUP_ROLES[i].toLowerCase() === raw) return SIGNUP_ROLES[i];
  }
  return '';
}

function normalizeName_(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeDate_(value) {
  var formatted = formatDate_(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(formatted)) return '';
  return formatted;
}

function formatDate_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  var parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return '';
}

function formatTimestamp_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return value.toISOString();
  }
  return String(value || '');
}

function output_(obj, callback) {
  var json = JSON.stringify(obj);
  if (callback && /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(callback))) {
    return ContentService.createTextOutput(String(callback) + '(' + json + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}
