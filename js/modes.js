// 三种玩法、每日固定掉落顺序、成就。只有规则，不碰画面，方便在 Node 里直接测试

export const MODES = {
  classic: { id: 'classic', icon: '🐾', name: '经典', desc: '慢慢合，罐子满了才结束。' },
  daily: { id: 'daily', icon: '📅', name: '每日挑战', desc: '每天一套固定的掉落顺序，所有人都一样，比谁分高。' },
  rush: { id: 'rush', icon: '⏱️', name: '三分钟冲刺', desc: '只有三分钟，连击越多越划算。', limit: 180 },
};

export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

// 同一天、同一个序号，永远得到同一个 0~1 的数。这样读档、撤回以后顺序都不会变
export function seededAt(key, index) {
  let h = 2166136261;
  const s = `${key}#${index}`;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function clockText(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const freshStats = () => ({ games: 0, drops: 0, merges: 0, multi: 0, maxCombo: 0, undos: 0, rushBest: 0, dailyDays: 0, lastDaily: '', earned: [] });

export function cleanStats(raw) {
  const base = freshStats();
  if (!raw || typeof raw !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (typeof base[k] === 'number') base[k] = Math.max(0, Math.floor(Number(raw[k]) || 0));
  }
  base.lastDaily = typeof raw.lastDaily === 'string' ? raw.lastDaily : '';
  base.earned = Array.isArray(raw.earned) ? raw.earned.filter((id) => ACHIEVEMENTS.some((a) => a.id === id)) : [];
  return base;
}

// value 返回当前进度，goal 是要到多少
export const ACHIEVEMENTS = [
  { id: 'merge100', icon: '🧶', name: '揉团子的手', text: '累计合成 100 次', goal: 100, value: (s) => s.merges },
  { id: 'merge1000', icon: '🏭', name: '麻薯流水线', text: '累计合成 1000 次', goal: 1000, value: (s) => s.merges },
  { id: 'combo10', icon: '🔥', name: '停不下来', text: '打出 10 连击', goal: 10, value: (s) => s.maxCombo },
  { id: 'combo25', icon: '🌋', name: '罐子在冒烟', text: '打出 25 连击', goal: 25, value: (s) => s.maxCombo },
  { id: 'multi10', icon: '✨', name: '三个一起抱', text: '三球以上同消 10 次', goal: 10, value: (s) => s.multi },
  { id: 'score2000', icon: '🥈', name: '两千分俱乐部', text: '单局达到 2000 分', goal: 2000, value: (s, x) => x.best },
  { id: 'score5000', icon: '🥇', name: '五千分俱乐部', text: '单局达到 5000 分', goal: 5000, value: (s, x) => x.best },
  { id: 'emperor', icon: '👑', name: '本尊驾到', text: '合出一只胖胖本尊', goal: 1, value: (s, x) => x.emperors },
  { id: 'rush1000', icon: '⏱️', name: '三分钟热度', text: '冲刺模式拿到 1000 分', goal: 1000, value: (s) => s.rushBest },
  { id: 'daily3', icon: '📅', name: '天天来报到', text: '在 3 个不同的日子玩每日挑战', goal: 3, value: (s) => s.dailyDays },
];

// 返回这一次新达成的成就，并记进 stats.earned
export function claim(stats, extra) {
  const got = ACHIEVEMENTS.filter((a) => !stats.earned.includes(a.id) && a.value(stats, extra) >= a.goal);
  for (const a of got) stats.earned.push(a.id);
  return got;
}
