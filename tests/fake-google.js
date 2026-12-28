// A small stand-in for the Google services the script uses, so it can run outside Google.
const fs = require('fs'), crypto = require('crypto'), path = require('path');
module.exports = function (tz = 'America/New_York') {
  const isObj = v => v instanceof Date;
  class Range {
    constructor(sh, r, c, nr = 1, nc = 1) {
      if (!(r >= 1 && c >= 1 && nr >= 1 && nc >= 1) || r + nr - 1 > sh.rows || c + nc - 1 > sh.cols) throw new Error(`Bad range ${sh.name} ${r},${c},${nr},${nc}`);
      Object.assign(this, { sh, r, c, nr, nc });
    }
    getSheet() { return this.sh; }
    each(f) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) f(this.r + i, this.c + j, i, j); return this; }
    getValues() { const o = []; this.each((r, c, i, j) => { (o[i] ??= [])[j] = this.sh.cells[r + ',' + c] ?? ''; }); return o; }
    setValues(v) {
      if (v.length !== this.nr || v.some(x => x.length !== this.nc)) throw new Error(`Size mismatch in ${this.sh.name}`);
      return this.each((r, c, i, j) => this.put(r, c, v[i][j]));
    }
    setValue(v) { return this.each((r, c) => this.put(r, c, v)); }
    put(r, c, v) {
      if (v === undefined || v === null || (typeof v === 'number' && !isFinite(v))) throw new Error('Bad value ' + v);
      if (typeof v === 'string' && v[0] === '=') throw new Error('Formula written: ' + v);
      if (v === '') delete this.sh.cells[r + ',' + c]; else this.sh.cells[r + ',' + c] = isObj(v) ? new Date(v) : v;
    }
    insertCheckboxes() { return this.each((r, c) => { if (this.sh.cells[r + ',' + c] !== true) this.sh.cells[r + ',' + c] = false; }); }
    clearContent() { return this.each((r, c) => { delete this.sh.cells[r + ',' + c]; }); }
    protect() { return { setDescription() { return this; }, setWarningOnly() { return this; } }; }
  }
  for (const m of ['setFontWeight', 'setBackground', 'setFontColor', 'setWrap', 'setNumberFormat', 'setDataValidation']) Range.prototype[m] = function () { return this; };
  class Sheet {
    constructor(name) { Object.assign(this, { name, cells: {}, rows: 1000, cols: 26 }); }
    getName() { return this.name; }
    getRange(...a) { return new Range(this, ...a); }
    getLastRow() { return Math.max(0, ...Object.keys(this.cells).map(k => +k.split(',')[0])); }
    getMaxRows() { return this.rows; }
    insertRowsAfter(_, n) { this.rows += n; }
    setFrozenRows() {} setFrozenColumns() {} setColumnWidth() {}
  }
  const sheets = [new Sheet('Sheet1')];
  const ss = { getSheets: () => sheets, getSheetByName: n => sheets.find(s => s.name === n) || null, insertSheet: n => { const s = new Sheet(n); sheets.push(s); return s; }, getSpreadsheetTimeZone: () => tz };
  const builder = { requireValueInList() { return this; }, setAllowInvalid() { return this; }, build() { return {}; } };
  const props = {}, cache = {};
  const local = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  const parse = s => { let ms = Date.parse(s + 'Z'); for (let i = 0; i < 2; i++) ms += Date.parse(s + 'Z') - Date.parse(local(ms) + 'Z'); return new Date(ms); };
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {}, newDataValidation: () => builder },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperties: o => Object.assign(props, o) }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    Utilities: { getUuid: () => crypto.randomUUID(), computeHmacSha256Signature: (v, k) => [...crypto.createHmac('sha256', k).update(v).digest()].map(b => b > 127 ? b - 256 : b), formatDate: d => local(d.getTime()), parseDate: parse },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) }
  };
  const src = fs.readFileSync(path.join(__dirname, '../google/Code.gs'), 'utf8');
  const script = new Function(...Object.keys(g), 'module', src + ';return {setup,refresh,onEdit,storePassword,doPost,compute,shiurCredits,testCredits,lateDeduction};')(...Object.values(g));
  return { ...script, ss, cache, parse, post: body => JSON.parse(script.doPost({ postData: { contents: JSON.stringify(body) } }).text) };
};
