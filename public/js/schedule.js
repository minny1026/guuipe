/**
 * 리그전(풀리그) 대진표 — 원형 순환 방식(circle method).
 * n팀이면 각 팀이 다른 모든 팀과 한 번씩, 라운드마다 한 경기씩 치른다.
 * 팀 수가 홀수면 라운드마다 한 팀이 쉰다.
 * @param {number} n 팀 수
 * @returns {{round:number, seq:number, home:number, away:number}[]} 팀 인덱스(0부터) 기준
 */
export function roundRobin(n) {
  if (n < 2) return [];
  const ids = [...Array(n).keys()];
  if (n % 2) ids.push(-1); // 쉬는 자리
  const m = ids.length;
  const out = [];
  let arr = ids.slice();
  for (let r = 0; r < m - 1; r++) {
    let seq = 0;
    for (let i = 0; i < m / 2; i++) {
      const a = arr[i];
      const b = arr[m - 1 - i];
      if (a === -1 || b === -1) continue;
      // 홈/원정이 한쪽으로 쏠리지 않게 번갈아 배치
      const [home, away] = (r + i) % 2 === 0 ? [a, b] : [b, a];
      out.push({ round: r + 1, seq: ++seq, home, away });
    }
    arr = [arr[0], arr[m - 1], ...arr.slice(1, m - 1)];
  }
  return out;
}
