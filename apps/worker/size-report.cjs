const { execFileSync } = require('child_process');
const path = require('path');
const WRANGLER = path.join(__dirname, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const DB = 'music-core-db';
function q(sql) {
  const out = execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', DB, '--remote', '--json', '--command', sql], {
    cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 200 * 1024 * 1024,
  });
  const parsed = JSON.parse(out.trim());
  const obj = Array.isArray(parsed) ? parsed[0] : parsed;
  return obj.results || [];
}
function quote(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }
(async () => {
  const tables = q("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").map(r => r.name);
  const rows = [];
  for (const t of tables) {
    try {
      const cols = q('PRAGMA table_info(' + quote(t) + ')').map(r => r.name);
      if (!cols.length) continue;
      const expr = cols.map(c => 'COALESCE(LENGTH(' + quote(c) + '),0)').join('+');
      const res = q('SELECT COUNT(*) AS cnt, SUM(' + expr + ') AS bytes FROM ' + quote(t));
      rows.push({ table: t, cnt: Number(res[0].cnt), bytes: Number(res[0].bytes) || 0 });
    } catch (e) {
      rows.push({ table: t, cnt: -1, bytes: -1 });
    }
  }
  rows.sort((a, b) => b.bytes - a.bytes);
  const total = rows.filter(r => r.bytes >= 0).reduce((s, r) => s + r.bytes, 0);
  console.log('TABLE'.padEnd(22) + 'ROWS'.padStart(8) + 'BYTES'.padStart(11) + '  SHARE');
  for (const r of rows) {
    if (r.bytes < 0) { console.log(r.table.padEnd(22) + '  (no access)'); continue; }
    console.log(r.table.padEnd(22) + String(r.cnt).padStart(8) + String(r.bytes).padStart(11) + '  ' + (r.bytes / total * 100).toFixed(1) + '%');
  }
  console.log('------------------------------------------------');
  console.log('content total ~ ' + total + ' bytes');

  // —— 列级明细：定位每张表里占比较大的内容列 ——
  console.log('\n=== 列级明细（TOP 表，按列字节排序） ===');
  for (const r of rows.slice(0, 8)) {
    if (r.bytes <= 0) continue;
    const t = r.table;
    const cols = q('PRAGMA table_info(' + quote(t) + ')').map(c => c.name);
    const detail = [];
    for (const c of cols) {
      const res = q('SELECT COALESCE(SUM(LENGTH(' + quote(c) + ')),0) AS b FROM ' + quote(t));
      const b = Number(res[0].b) || 0;
      if (b > 0) detail.push({ c, b });
    }
    detail.sort((a, b) => b.b - a.b);
    console.log('\n[' + t + '] ' + r.bytes + ' bytes / ' + r.cnt + ' rows');
    for (const d of detail)
      console.log('  ' + d.c.padEnd(22) + String(d.b).padStart(9) + ' bytes  ' + (d.b / r.bytes * 100).toFixed(1) + '%');
  }
})().catch(e => { console.error(e); process.exit(1); });
