// Firestore 전체를 JSON 파일로 내려받는다(무료 Spark 요금제에서도 쓸 수 있는 백업).
//   운영: npm run backup -- --prod      → backups/backup-YYYYMMDD-HHMMSS.json
// 최근 BACKUP_KEEP개(기본 30)만 남긴다.
import fs from 'node:fs';
import path from 'node:path';
import { db, root } from './_firebase-admin.js';

const ser = (v) => {
  if (v?.toDate) return { __ts: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(ser);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)]));
  return v;
};

async function dumpCollection(col) {
  const out = {};
  for (const d of (await col.get()).docs) {
    const subs = {};
    for (const sc of await d.ref.listCollections()) subs[sc.id] = await dumpCollection(sc);
    out[d.id] = { data: ser(d.data()), ...(Object.keys(subs).length ? { collections: subs } : {}) };
  }
  return out;
}

const dump = { exportedAt: new Date().toISOString(), collections: {} };
for (const col of await db.listCollections()) dump.collections[col.id] = await dumpCollection(col);

const dir = path.join(root, 'backups');
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const file = path.join(dir, `backup-${stamp}.json`);
fs.writeFileSync(file, JSON.stringify(dump, null, 1));
console.log(`✔ 백업했습니다: ${path.relative(root, file)}`);

const keep = Number(process.env.BACKUP_KEEP) || 30;
const files = fs.readdirSync(dir).filter((f) => /^backup-.*\.json$/.test(f)).sort();
for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.unlinkSync(path.join(dir, f));
process.exit(0);
