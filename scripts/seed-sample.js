// 예시 대회 만들기: 6학년 배드민턴(1~4반 × A~D 리그)
//   에뮬레이터: npm run seed      운영: npm run seed -- --prod
import { FieldValue } from 'firebase-admin/firestore';
import { db } from './_firebase-admin.js';
import { planTournament, validateTournamentCreate } from '../public/js/state.js';

const slug = 'badminton-6';
const v = validateTournamentCreate({
  title: '6학년 배드민턴 리그전',
  subtitle: 'A·B·C·D 리그 승점을 합친 반별 종합 순위',
  teams: ['1반', '2반', '3반', '4반'],
  leagues: ['A', 'B', 'C', 'D'].map((c) => ({ code: c, name: `${c}리그` })),
  status: 'live',
}).value;

const ref = db.doc(`tournaments/${slug}`);
if ((await ref.get()).exists) {
  console.log(`예시 대회가 이미 있습니다: /t/${slug}`);
  process.exit(0);
}
const now = FieldValue.serverTimestamp();
await ref.set({ ...planTournament(v), createdAt: now, updatedAt: now }); // 경기는 대회 문서 안 matches 맵
console.log(`✔ 예시 대회를 만들었습니다: /t/${slug}`);
process.exit(0);
