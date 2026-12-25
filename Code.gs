// Nexa V Pro -> Google Sheets
// 1) Change SECRET below  2) Deploy > New deployment > Web app
//    Execute as: Me, Who has access: Anyone  3) Paste the /exec URL into Nexa V
const SECRET = 'change-this-password';
const COLS = ['id','date','agent','name','phone','need','summary','outcome','sentiment','followUp','status','orders','appointments','messages','notes','seconds','transcript'];

function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (d.secret !== SECRET) return ContentService.createTextOutput('denied');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName('Nexa V Pro');
    if (!sh) { sh = ss.insertSheet('Nexa V Pro'); sh.appendRow(COLS); sh.setFrozenRows(1); }
    // the leading ' stops text from becoming a formula
    const row = COLS.map(k => "'" + String(d[k] === undefined ? '' : d[k]).slice(0, 45000));
    const found = sh.createTextFinder(String(d.id)).matchEntireCell(true).findNext();
    if (found && found.getColumn() === 1) sh.getRange(found.getRow(), 1, 1, COLS.length).setValues([row]);
    else sh.appendRow(row);
  } finally { lock.releaseLock(); }
  return ContentService.createTextOutput('ok');
}
