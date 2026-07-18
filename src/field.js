// Геометрия поля (в метрах) и математические утилиты, общие для всех модулей.

export const FIELD = {
  W: 105,
  H: 68,
  GOAL_W: 7.32,
  GOAL_C: 34,
  GOAL_Y1: 34 - 7.32 / 2,
  GOAL_Y2: 34 + 7.32 / 2,
  BOX_D: 16.5,       // глубина штрафной
  BOX_HALF_W: 20.16, // полуширина штрафной
  SIX_D: 5.5,        // глубина вратарской
  SIX_HALF_W: 9.16,
  PEN_SPOT: 11,
  CIRCLE_R: 9.15,
};

// 1 игровая минута = 2.5 реальных секунды → матч длится ~4 минуты
export const SECONDS_PER_MINUTE = 2.5;

export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function rnd(a = 1, b) {
  return b === undefined ? Math.random() * a : a + Math.random() * (b - a);
}

export function pick(arr) {
  return arr[(Math.random() * arr.length) | 0];
}

// Расстояние от точки (ox,oy) до отрезка (ax,ay)-(bx,by)
export function segDist(ax, ay, bx, by, ox, oy) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return dist(ax, ay, ox, oy);
  let t = ((ox - ax) * dx + (oy - ay) * dy) / len2;
  t = clamp(t, 0, 1);
  return dist(ax + dx * t, ay + dy * t, ox, oy);
}
