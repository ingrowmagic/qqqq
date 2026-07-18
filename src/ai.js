// Поведение игроков: позиционирование по схеме, прессинг, решения
// владельца мяча (пас / удар / дриблинг / вынос), отборы и вратарь.

import { FIELD, dist, clamp, rnd, segDist } from './field.js';

export function updateAI(eng, dt) {
  const ph = eng.phase.name;
  if (ph === 'corner' || ph === 'freekick' || ph === 'goalkick' || ph === 'throwin') {
    restartTargets(eng);
    return;
  }
  if (ph === 'kickoff' || ph === 'halftime') {
    holdTargets(eng);
    return;
  }
  if (ph === 'goal') {
    celebrateTargets(eng);
    return;
  }

  for (const team of eng.teams) assignTeamTargets(eng, team);
  const owner = eng.ball.owner;
  if (owner) ownerBrain(eng, owner);
  else looseBallChase(eng);
  tryTackles(eng);
}

// Абсолютные координаты из «атакующих» (свои ворота у x=0)
function mirror(team, x, y) {
  return team.dir === 1 ? { x, y } : { x: FIELD.W - x, y: FIELD.H - y };
}

function secondLastLine(eng, team) {
  const def = eng.teams[1 - team.index];
  const xs = def.players
    .map(p => (team.dir === 1 ? p.x : FIELD.W - p.x))
    .sort((a, c) => c - a);
  return xs[1] ?? 52.5;
}

function ballStopPoint(eng) {
  const b = eng.ball;
  const k = Math.max(b.damp, 0.2);
  return {
    x: clamp(b.x + b.vx / k, 1, FIELD.W - 1),
    y: clamp(b.y + b.vy / k, 1, FIELD.H - 1),
  };
}

function assignTeamTargets(eng, team) {
  const b = eng.ball;
  // пока мяч в полёте, «владение» наследуется от последнего касания —
  // иначе линии проваливаются к базовой схеме при каждой перепасовке
  const possTeam = b.owner ? b.owner.team : b.lastTouch ? b.lastTouch.team : -1;
  const hasBall = possTeam === team.index;
  const oppHasBall = possTeam !== -1 && possTeam !== team.index;
  const tactic = eng.activeTactic(team);
  const dir = team.dir;
  const bx = dir === 1 ? b.x : FIELD.W - b.x;
  const by = dir === 1 ? b.y : FIELD.H - b.y;

  let pressers = [];
  if (oppHasBall && b.owner) {
    const n = tactic === 'press' ? 3 : 2;
    pressers = team.players
      .filter(p => p.role !== 'GK')
      .sort((a, c) => dist(a.x, a.y, b.x, b.y) - dist(c.x, c.y, b.x, b.y))
      .slice(0, n);
  }

  for (const p of team.players) {
    if (p === b.owner) continue;
    if (p.role === 'GK') { gkTarget(eng, team, p); continue; }

    if (pressers.includes(p)) {
      const o = b.owner;
      p.targetX = clamp(o.x + o.vx * 0.25, 1, FIELD.W - 1);
      p.targetY = clamp(o.y + o.vy * 0.25, 1, FIELD.H - 1);
      continue;
    }

    let shift = (bx - 52.5) * 0.3;
    if (hasBall) shift += 8;
    else if (oppHasBall) shift -= 4;
    if (tactic === 'attack' && hasBall) shift += 7;
    if (tactic === 'defense') shift -= hasBall ? 4 : 6;

    let hx = clamp(p.home.x + shift, 3, 101);
    let hy = clamp(p.home.y + (by - FIELD.H / 2) * 0.22, 3, FIELD.H - 3);

    // линия обороны: защитники держат ~15 м перед мячом, но не пятятся
    // глубже линии штрафной — у неё встречают атаку (кроме тактики «оборона»)
    if (p.role === 'DF' && oppHasBall && tactic !== 'defense') {
      hx = clamp(Math.max(hx, bx - 15), 12, 48);
    }

    // форварды всегда «висят» на линии офсайда: при владении бегут под неё,
    // без мяча остаются наверху под контратаку; «покачивание» иногда
    // заводит их за линию — отсюда офсайды
    if (p.role === 'FW' && !pressers.includes(p)) {
      const line = secondLastLine(eng, team);
      const wobble = Math.sin(eng.time * 0.7 + p.id * 1.7) * 3.0;
      if (hasBall) {
        hx = clamp(Math.max(hx, line - 0.3 + wobble), 3, 101);
        // в финальной трети смещаются к центру под удар
        if (hx > 75) hy += (34 - hy) * 0.4;
      } else if (oppHasBall) {
        hx = clamp(Math.min(Math.max(hx, line - 6), line - 0.5 + wobble), 3, 101);
      }
    }

    const abs = mirror(team, hx, hy);
    p.targetX = abs.x;
    p.targetY = abs.y;
  }
}

function gkTarget(eng, team, gk) {
  const b = eng.ball;
  const ownGoalX = team.dir === 1 ? 0 : FIELD.W;
  if (!b.owner && !b.flight && dist(gk.x, gk.y, b.x, b.y) < 11 && Math.abs(b.x - ownGoalX) < 18) {
    gk.targetX = b.x;
    gk.targetY = b.y;
    return;
  }
  const out = clamp(dist(b.x, b.y, ownGoalX, FIELD.GOAL_C) * 0.12, 1.5, 10);
  gk.targetX = ownGoalX + team.dir * out;
  gk.targetY = clamp(FIELD.GOAL_C + (b.y - FIELD.GOAL_C) * 0.4, FIELD.GOAL_Y1 - 1, FIELD.GOAL_Y2 + 1);
}

function looseBallChase(eng) {
  const stop = ballStopPoint(eng);
  for (const team of eng.teams) {
    team.players
      .filter(p => p.role !== 'GK')
      .sort((a, c) => dist(a.x, a.y, stop.x, stop.y) - dist(c.x, c.y, stop.x, stop.y))
      .slice(0, 2)
      .forEach(p => { p.targetX = stop.x; p.targetY = stop.y; });
  }
}

function ownerBrain(eng, p) {
  if (eng.time < p.decideAt) return;
  p.decideAt = eng.time + rnd(0.25, 0.5);

  const team = eng.teams[p.team];
  const dir = team.dir;
  const gx = dir === 1 ? FIELD.W : 0;
  const gy = FIELD.GOAL_C;
  const dGoal = dist(p.x, p.y, gx, gy);
  const pressDist = eng.nearestOpponentDist(p);
  const pressured = pressDist < 2.4;
  const sh = eng.effRating(p, 'shot') / 100;
  const tactic = eng.activeTactic(team);

  // вратарь с мячом: только пас или вынос
  if (p.role === 'GK') {
    const best = bestPassOption(eng, p);
    if (best && best.score > 0) eng.pass(p, best.mate);
    else eng.clearBall(p);
    return;
  }

  // удар
  const shootRange = 24 + sh * 8 + (tactic === 'attack' ? 4 : 0);
  if (dGoal < shootRange) {
    let pShoot = clamp((1 - dGoal / shootRange) * (0.55 + sh * 0.6), 0.08, 0.95);
    if (dGoal < 14) pShoot += 0.35;
    if (Math.random() < pShoot) { eng.shoot(p); return; }
  }

  // пас; форварду у линии обороны — разрезающий, на ход
  const best = bestPassOption(eng, p);
  if (best && (best.score > 13 || (pressured && best.score > 2))) {
    const mx = dir === 1 ? best.mate.x : FIELD.W - best.mate.x;
    const through = best.mate.role === 'FW' && mx > 58 && Math.random() < 0.6;
    eng.pass(p, best.mate, through ? { throughLead: rnd(4, 9) } : undefined);
    return;
  }

  // вынос из своей трети под давлением
  const ownX = dir === 1 ? p.x : FIELD.W - p.x;
  if (pressured && ownX < 25 && Math.random() < 0.5) {
    eng.clearBall(p);
    return;
  }

  // дриблинг к воротам с лёгким смещением
  p.targetX = clamp(p.x + dir * 9, 1, FIELD.W - 1);
  p.targetY = clamp(p.y + (gy - p.y) * 0.15 + rnd(-4, 4), 1, FIELD.H - 1);
}

function bestPassOption(eng, p) {
  const team = eng.teams[p.team];
  const dir = team.dir;
  const opps = eng.teams[1 - p.team].players;
  const line = secondLastLine(eng, team);
  const bx = dir === 1 ? eng.ball.x : FIELD.W - eng.ball.x;
  let best = null;

  for (const m of team.players) {
    if (m === p) continue;
    const d0 = dist(p.x, p.y, m.x, m.y);
    if (d0 < 4 || d0 > 42) continue;
    if (m.role === 'GK' && d0 > 25) continue;

    const forward = dir * (m.x - p.x);
    let open = 12;
    let lane = 0;
    for (const o of opps) {
      open = Math.min(open, dist(o.x, o.y, m.x, m.y));
      if (segDist(p.x, p.y, m.x, m.y, o.x, o.y) < 2.2) lane += 10;
    }
    const mx = dir === 1 ? m.x : FIELD.W - m.x;
    const offsideRisk = mx > 52.5 && mx > bx && mx > line ? 6 : 0;

    let score = forward * 1.1 + open * 2.0 - lane - offsideRisk - Math.max(0, d0 - 25) * 0.6;
    if (m.role === 'FW') score += 4;
    if (m.role === 'GK') score -= 8;
    if (!best || score > best.score) best = { mate: m, score };
  }
  return best;
}

function tryTackles(eng) {
  const b = eng.ball;
  const owner = b.owner;
  if (!owner || eng.phase.name !== 'running') return;
  for (const p of eng.teams[1 - owner.team].players) {
    if (p.role === 'GK') continue;
    if (dist(p.x, p.y, owner.x, owner.y) > 1.5) continue;
    if (eng.time < p.tackleAt) continue;
    p.tackleAt = eng.time + 0.9;
    const defR = eng.effRating(p, 'defense');
    const ctrl = (eng.effRating(owner, 'pass') + eng.effRating(owner, 'speed')) / 2;
    const prob = clamp(0.12 + (defR - ctrl) * 0.004, 0.05, 0.4);
    if (Math.random() < prob) {
      const victim = owner;
      if (Math.random() < 0.5) {
        eng.stealBall(p);
      } else {
        b.owner = null;
        b.vx = rnd(-7, 7);
        b.vy = rnd(-7, 7);
        b.damp = 1.3;
        b.lastTouch = p;
        victim.kickLockUntil = eng.time + 0.4;
      }
      eng.emit({ type: 'tackle', player: p, victim });
      return;
    }
    p.beatenUntil = eng.time + 0.9;
  }
}

// ---------- цели в специальных фазах ----------

function restartTargets(eng) {
  const targets = eng.phase.data?.targets;
  for (const team of eng.teams) {
    for (const p of team.players) {
      if (p === eng.ball.owner) { p.targetX = p.x; p.targetY = p.y; continue; }
      const t = targets?.[p.id];
      if (t) {
        p.targetX = clamp(t.x, 1, FIELD.W - 1);
        p.targetY = clamp(t.y, 1, FIELD.H - 1);
      } else {
        const shift = ((eng.ball.x * (team.dir === 1 ? 1 : -1)) + (team.dir === 1 ? 0 : FIELD.W) - 52.5) * 0.2;
        const abs = mirror(team, clamp(p.home.x + shift, 3, 101), p.home.y);
        p.targetX = abs.x;
        p.targetY = abs.y;
      }
    }
  }
}

function holdTargets(eng) {
  for (const p of eng.players) {
    p.targetX = p.x;
    p.targetY = p.y;
  }
}

function celebrateTargets(eng) {
  const data = eng.phase.data;
  const scorer = data?.scorer;
  for (const team of eng.teams) {
    for (const p of team.players) {
      if (scorer && p.team === scorer.team && p !== scorer && p.role !== 'GK') {
        // бегут поздравлять автора гола
        const ang = (p.id % 7) * 0.9;
        p.targetX = clamp(scorer.x + Math.cos(ang) * 3, 2, FIELD.W - 2);
        p.targetY = clamp(scorer.y + Math.sin(ang) * 3, 2, FIELD.H - 2);
      } else if (scorer && p === scorer) {
        p.targetX = p.x; p.targetY = p.y;
      } else {
        const abs = mirror(team, Math.min(p.home.x, 49), p.home.y);
        p.targetX = abs.x;
        p.targetY = abs.y;
      }
    }
  }
}
