// Ядро симуляции: физика мяча, владение, удары, офсайды, угловые,
// фазы матча (кикофф, перерыв, стандарты) и счёт.
// Модуль не трогает DOM — его можно гонять и в Node (см. тесты).

import { FIELD, SECONDS_PER_MINUTE, dist, clamp, rnd, pick } from './field.js';
import { updateAI } from './ai.js';

const FROZEN_PHASES = new Set(['kickoff', 'goal', 'halftime', 'corner', 'freekick', 'goalkick', 'throwin']);

export class MatchEngine {
  constructor(teamsData, onEvent) {
    this.onEvent = onEvent || (() => {});
    this.time = 0;      // внутреннее время движка, сек (идёт всегда после старта)
    this.clock = 0;     // игровое время матча, сек
    this.half = 1;
    this.score = [0, 0];
    this.excitement = 0.3;
    this.kickoffTeam = 0;
    this.lastPassFrom = null;

    this.teams = teamsData.map((t, i) => ({
      ...t,
      index: i,
      dir: i === 0 ? 1 : -1, // 0-я команда в 1-м тайме атакует вправо
      tactic: { kind: null, until: 0 },
    }));

    this.players = [];
    this.playerById = new Map();
    for (const team of this.teams) {
      team.players = team.squad.map((p, j) => ({
        ...p,
        team: team.index,
        id: team.index * 100 + j,
        x: 0, y: 0, vx: 0, vy: 0,
        targetX: 0, targetY: 0,
        boostUntil: 0, boostCooldownUntil: 0,
        beatenUntil: 0, kickLockUntil: 0,
        decideAt: 0, tackleAt: 0,
        offsideFlag: false,
      }));
      team.players.forEach(p => this.playerById.set(p.id, p));
      this.players.push(...team.players);
    }

    this.ball = {
      x: FIELD.W / 2, y: FIELD.H / 2, vx: 0, vy: 0,
      damp: 1.0, owner: null, lastTouch: null, flight: null,
    };

    this.stats = {
      possession: [0.001, 0.001],
      shots: [0, 0], onTarget: [0, 0],
      corners: [0, 0], offsides: [0, 0], saves: [0, 0],
    };

    this.phase = { name: 'prestart', until: 0, data: null };
    this._resetFormation(null);
  }

  // ---------- публичный API ----------

  get minute() {
    return Math.min(90, Math.floor(this.clock / SECONDS_PER_MINUTE) + 1);
  }

  start() {
    this.kickoffTeam = Math.random() < 0.5 ? 0 : 1;
    this._kickoff(this.kickoffTeam);
    this.emit({ type: 'kickoff', team: this.kickoffTeam, first: true });
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    const ph = this.phase.name;
    if (ph === 'prestart' || ph === 'fulltime') return;
    this.time += dt;
    if (ph !== 'halftime' && ph !== 'goal') this.clock += dt;

    if (this.half === 1 && ph === 'running' && this.clock >= 45 * SECONDS_PER_MINUTE) {
      this._halftime();
    } else if (this.half === 2 && ph === 'running' && this.clock >= 90 * SECONDS_PER_MINUTE) {
      this._fulltime();
      return;
    }

    updateAI(this, dt);
    this._movePlayers(dt);
    this._ballTick(dt);
    this._phaseTick();

    if (this.ball.owner) this.stats.possession[this.ball.owner.team] += dt;
    this._updateExcitement(dt);
  }

  // Тактический буст всей команды: 'attack' | 'press' | 'defense', 12 сек
  applyTeamBoost(teamIdx, kind) {
    const team = this.teams[teamIdx];
    team.tactic = { kind, until: this.time + 12 };
    this.emit({ type: 'teamboost', team: teamIdx, kind });
  }

  // Персональный буст игрока рядом с точкой тапа (координаты поля)
  boostPlayerAt(fx, fy) {
    let best = null, bestD = 3.5;
    for (const p of this.players) {
      const d = dist(p.x, p.y, fx, fy);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (!best || this.time < best.boostCooldownUntil) return null;
    best.boostUntil = this.time + 10;
    best.boostCooldownUntil = this.time + 30;
    this.emit({ type: 'playerboost', player: best });
    return best;
  }

  effRating(p, key) {
    let v = p.ratings[key];
    if (this.time < p.boostUntil) v += 10;
    const t = this.teams[p.team].tactic;
    if (t.kind && this.time < t.until) {
      if (t.kind === 'attack' && (key === 'shot' || key === 'pass')) v += 6;
      if ((t.kind === 'press' || t.kind === 'defense') && key === 'defense') v += 8;
    }
    return Math.min(99, v);
  }

  maxSpeed(p) {
    let ms = 4.9 + (this.effRating(p, 'speed') / 100) * 3.0;
    if (this.time < p.boostUntil) ms *= 1.26;
    if (this.ball.owner === p) ms *= 0.88;
    // форварды без мяча постоянно спринтуют за движением линии обороны
    else if (p.role === 'FW') ms *= 1.12;
    const t = this.teams[p.team].tactic;
    if (t.kind === 'press' && this.time < t.until && this.ball.owner && this.ball.owner.team !== p.team) ms *= 1.1;
    return ms;
  }

  activeTactic(team) {
    return team.tactic.kind && this.time < team.tactic.until ? team.tactic.kind : null;
  }

  nearestOpponentDist(p) {
    let best = Infinity;
    for (const o of this.teams[1 - p.team].players) {
      const d = dist(p.x, p.y, o.x, o.y);
      if (d < best) best = d;
    }
    return best;
  }

  nearestPlayerOf(teamIdx, x, y, filter) {
    let best = null, bestD = Infinity;
    for (const p of this.teams[teamIdx].players) {
      if (filter && !filter(p)) continue;
      const d = dist(p.x, p.y, x, y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  emit(ev) {
    if (ev.minute === undefined) ev.minute = this.minute;
    this.onEvent(ev);
  }

  // ---------- действия с мячом (вызывает AI) ----------

  pass(from, to, opts = {}) {
    const b = this.ball;
    b.owner = null;
    from.kickLockUntil = this.time + 0.6;
    b.lastTouch = from;
    this.lastPassFrom = from;

    const d0 = Math.max(dist(from.x, from.y, to.x, to.y), 1);
    let tx, ty;
    if (opts.throughLead) {
      // разрезающий пас — в свободную зону перед адресатом
      const dirT = this.teams[from.team].dir;
      tx = to.x + dirT * opts.throughLead;
      ty = to.y + rnd(-2, 2);
    } else {
      const lead = clamp(d0 * 0.15, 1, 6);
      const tsp = Math.hypot(to.vx, to.vy);
      tx = to.x + (tsp > 0.5 ? (to.vx / tsp) * lead : 0);
      ty = to.y + (tsp > 0.5 ? (to.vy / tsp) * lead : 0);
    }

    const acc = this.effRating(from, 'pass') / 100;
    const err = (1 - acc) * d0 * 0.18 * (opts.restart ? 0.5 : 1);
    tx += rnd(-err, err);
    ty += rnd(-err, err);

    b.x = from.x; b.y = from.y;
    const dd = Math.max(dist(from.x, from.y, tx, ty), 1);
    b.damp = dd > 25 ? 0.75 : 1.0;
    // разрезающий пас летит точно в зону, обычный — с запасом на приём
    const overshoot = opts.throughLead ? 1.05 : 1.25;
    const speed = clamp(dd * b.damp * overshoot, 10, opts.throughLead ? 26 : 28);
    b.vx = ((tx - from.x) / dd) * speed;
    b.vy = ((ty - from.y) / dd) * speed;

    if (!opts.restart && this.phase.name === 'running') this._flagOffsides(from);
  }

  clearBall(p) {
    const b = this.ball;
    const dir = this.teams[p.team].dir;
    // вынос из-под прессинга у своих ворот иногда блокируют — угловой
    const ownX = dir === 1 ? p.x : FIELD.W - p.x;
    if (ownX < 14 && Math.random() < 0.18) {
      this._corner(1 - p.team, p.y);
      return;
    }
    b.owner = null;
    p.kickLockUntil = this.time + 0.6;
    b.lastTouch = p;
    b.x = p.x; b.y = p.y;
    b.damp = 0.7;
    b.vx = dir * rnd(15, 21);
    b.vy = rnd(-8, 8);
    this._clearOffsideFlags();
  }

  stealBall(p) {
    const prev = this.ball.owner;
    this.ball.owner = p;
    this.ball.flight = null;
    this.ball.lastTouch = p;
    this.lastPassFrom = null;
    this._clearOffsideFlags();
    p.decideAt = this.time + rnd(0.2, 0.45);
    return prev;
  }

  shoot(p) {
    const team = this.teams[p.team];
    const gx = team.dir === 1 ? FIELD.W : 0;
    const gk = this.teams[1 - p.team].players.find(q => q.role === 'GK');
    const d = dist(p.x, p.y, gx, FIELD.GOAL_C);
    const press = this.nearestOpponentDist(p) < 2.2 ? 0.14 : 0;
    const sh = this.effRating(p, 'shot') / 100;
    const gkR = this.effRating(gk, 'defense') / 100;
    const defTactic = this.activeTactic(this.teams[1 - p.team]) === 'defense' ? 0.06 : 0;

    const pOn = clamp(0.5 + sh * 0.45 - d * 0.011 - press, 0.15, 0.92);
    const pGoal = clamp(0.54 + sh * 0.5 - d * 0.016 - gkR * 0.34 - defTactic, 0.08, 0.75);

    this.stats.shots[p.team]++;

    // часть ударов блокируют защитники — рикошет уходит на угловой
    if (press > 0 && Math.random() < 0.22) {
      this.emit({ type: 'shot', team: p.team, player: p });
      this._corner(p.team, p.y);
      return;
    }

    let outcome;
    if (Math.random() < pOn) {
      this.stats.onTarget[p.team]++;
      outcome = Math.random() < pGoal ? 'goal' : 'save';
    } else {
      outcome = Math.random() < 0.18 ? 'post' : 'miss';
    }

    let ty;
    if (outcome === 'goal') ty = FIELD.GOAL_C + (Math.random() < 0.5 ? -1 : 1) * rnd(0.8, 3.2);
    else if (outcome === 'save') ty = FIELD.GOAL_C + rnd(-2.6, 2.6);
    else if (outcome === 'post') ty = Math.random() < 0.5 ? FIELD.GOAL_Y1 + 0.1 : FIELD.GOAL_Y2 - 0.1;
    else ty = FIELD.GOAL_C + (Math.random() < 0.5 ? -1 : 1) * rnd(4.4, 8);

    const b = this.ball;
    b.owner = null;
    p.kickLockUntil = this.time + 0.8;
    b.lastTouch = p;
    const dd = Math.max(dist(p.x, p.y, gx, ty), 1);
    const spd = clamp(16 + sh * 14, 18, 30);
    b.damp = 0.25;
    b.vx = ((gx - p.x) / dd) * spd;
    b.vy = ((ty - p.y) / dd) * spd;
    b.flight = { kind: 'shot', outcome, shooter: p, targetX: gx, targetY: ty, dir: team.dir, gk };
    gk.targetY = clamp(ty, FIELD.GOAL_Y1, FIELD.GOAL_Y2);

    this.excitement = Math.min(1, this.excitement + 0.25);
    this.emit({ type: 'shot', team: p.team, player: p });
  }

  // ---------- внутренняя механика ----------

  _setPhase(name, dur, data = null) {
    this.phase = { name, until: dur ? this.time + dur : 0, data };
    if (name !== 'running') this._clearOffsideFlags();
  }

  _resetFormation(kickoffTeamIdx) {
    for (const team of this.teams) {
      for (const p of team.players) {
        const hx = Math.min(p.home.x, 49); // все в своей половине
        const hy = p.home.y;
        p.x = team.dir === 1 ? hx : FIELD.W - hx;
        p.y = team.dir === 1 ? hy : FIELD.H - hy;
        p.vx = p.vy = 0;
        p.targetX = p.x; p.targetY = p.y;
        p.offsideFlag = false;
      }
    }
    const b = this.ball;
    b.x = FIELD.W / 2; b.y = FIELD.H / 2;
    b.vx = b.vy = 0; b.owner = null; b.flight = null;
    if (kickoffTeamIdx !== null) {
      const team = this.teams[kickoffTeamIdx];
      const striker = team.players.find(p => p.role === 'FW') || team.players[team.players.length - 1];
      striker.x = FIELD.W / 2 - team.dir * 1.2;
      striker.y = FIELD.H / 2;
      striker.targetX = striker.x; striker.targetY = striker.y;
    }
  }

  _kickoff(teamIdx) {
    this._resetFormation(teamIdx);
    this._setPhase('kickoff', 1.4, { team: teamIdx });
  }

  _halftime() {
    this.clock = 45 * SECONDS_PER_MINUTE;
    this._setPhase('halftime', 3.4);
    this.emit({ type: 'halftime', score: [...this.score], minute: 45 });
  }

  _fulltime() {
    this._setPhase('fulltime', 0);
    this.emit({ type: 'fulltime', score: [...this.score], stats: this.stats, minute: 90 });
  }

  _goal(scorer, ownGoal = false) {
    const team = ownGoal ? 1 - scorer.team : scorer.team;
    this.score[team]++;
    let assist = null;
    if (!ownGoal && this.lastPassFrom && this.lastPassFrom.team === team && this.lastPassFrom !== scorer) {
      assist = this.lastPassFrom;
    }
    this.excitement = 1;
    this.emit({
      type: 'goal', team, scorer, assist, ownGoal,
      score: [...this.score],
    });
    const b = this.ball;
    b.owner = null; b.flight = null; b.vx = b.vy = 0;
    this._setPhase('goal', 3.2, { concede: 1 - team, scorer });
  }

  _corner(attackTeam, ySide) {
    this.stats.corners[attackTeam]++;
    const atk = this.teams[attackTeam];
    const dirA = atk.dir;
    const gx = dirA === 1 ? FIELD.W : 0;
    const cx = dirA === 1 ? FIELD.W - 0.4 : 0.4;
    const cy = ySide < FIELD.H / 2 ? 0.4 : FIELD.H - 0.4;

    const b = this.ball;
    b.x = cx; b.y = cy; b.vx = b.vy = 0;
    b.owner = null; b.flight = null;

    const outfield = atk.players.filter(p => p.role !== 'GK');
    const taker = outfield.reduce((a, c) => (c.ratings.pass > a.ratings.pass ? c : a));
    const headers = outfield
      .filter(p => p !== taker)
      .sort((a, c) => c.ratings.shot - a.ratings.shot)
      .slice(0, 4);

    const targets = {};
    targets[taker.id] = { x: cx + (dirA === 1 ? -0.8 : 0.8), y: cy < FIELD.H / 2 ? cy + 0.8 : cy - 0.8 };
    const spots = [
      { x: gx - dirA * 6, y: 30.5 },
      { x: gx - dirA * 10, y: 34 },
      { x: gx - dirA * 7, y: 37.5 },
      { x: gx - dirA * 12, y: 30 },
    ];
    headers.forEach((p, i) => { targets[p.id] = spots[i]; });

    const def = this.teams[1 - attackTeam];
    const defOut = def.players.filter(p => p.role !== 'GK').sort((a, c) => c.ratings.defense - a.ratings.defense);
    defOut.slice(0, 4).forEach((p, i) => {
      const s = spots[i];
      targets[p.id] = { x: s.x + dirA * 1.6, y: s.y + rnd(-1, 1) };
    });
    defOut.slice(4, 6).forEach((p, i) => {
      targets[p.id] = { x: gx - dirA * 17.5, y: 30 + i * 8 };
    });
    const defGk = def.players.find(p => p.role === 'GK');
    targets[defGk.id] = { x: gx - dirA * 1.2, y: FIELD.GOAL_C };

    this._setPhase('corner', 2.4, { team: attackTeam, taker: taker.id, headers: headers.map(p => p.id), targets, cx, cy });
    this.emit({ type: 'corner', team: attackTeam });
    this.excitement = Math.min(1, this.excitement + 0.15);
  }

  _goalKick(teamIdx) {
    const team = this.teams[teamIdx];
    const gk = team.players.find(p => p.role === 'GK');
    gk.x = team.dir === 1 ? 5.5 : FIELD.W - 5.5;
    gk.y = FIELD.GOAL_C;
    gk.vx = gk.vy = 0;
    const b = this.ball;
    b.owner = gk; b.flight = null; b.vx = b.vy = 0;
    b.lastTouch = gk;
    this._setPhase('goalkick', 1.2, { team: teamIdx });
  }

  _throwIn(teamIdx, x, y) {
    const b = this.ball;
    b.x = clamp(x, 2, FIELD.W - 2);
    b.y = y < FIELD.H / 2 ? 0.8 : FIELD.H - 0.8;
    b.vx = b.vy = 0; b.owner = null; b.flight = null;
    this._setPhase('throwin', 0.9, { team: teamIdx });
  }

  _freeKick(teamIdx, x, y) {
    const b = this.ball;
    b.x = clamp(x, 3, FIELD.W - 3);
    b.y = clamp(y, 3, FIELD.H - 3);
    b.vx = b.vy = 0; b.owner = null; b.flight = null;
    this._setPhase('freekick', 1.6, { team: teamIdx });
  }

  _phaseTick() {
    const ph = this.phase;
    if (!ph.until || this.time < ph.until) return;
    switch (ph.name) {
      case 'kickoff': {
        const teamIdx = ph.data.team;
        const taker = this.nearestPlayerOf(teamIdx, this.ball.x, this.ball.y);
        this.ball.owner = taker;
        this.ball.lastTouch = taker;
        const mate = this.nearestPlayerOf(teamIdx, taker.x, taker.y, q => q !== taker && q.role === 'MF')
          || this.nearestPlayerOf(teamIdx, taker.x, taker.y, q => q !== taker && q.role !== 'GK');
        this._setPhase('running', 0);
        this.pass(taker, mate, { restart: true });
        break;
      }
      case 'goal':
        this._kickoff(ph.data.concede);
        break;
      case 'halftime': {
        this.half = 2;
        for (const t of this.teams) t.dir *= -1;
        this._kickoff(1 - this.kickoffTeam);
        break;
      }
      case 'corner': {
        const taker = this.playerById.get(ph.data.taker);
        taker.x = ph.data.cx; taker.y = ph.data.cy;
        this.ball.x = ph.data.cx; this.ball.y = ph.data.cy;
        this.ball.owner = taker;
        const targetId = pick(ph.data.headers);
        const target = this.playerById.get(targetId);
        this._setPhase('running', 0);
        this.pass(taker, target, { restart: true });
        break;
      }
      case 'goalkick': {
        const teamIdx = ph.data.team;
        const gk = this.ball.owner || this.teams[teamIdx].players.find(p => p.role === 'GK');
        const long = Math.random() < 0.5;
        const mate = long
          ? this.nearestPlayerOf(teamIdx, FIELD.W / 2, this.ball.y, q => q.role === 'MF' || q.role === 'FW')
          : this.nearestPlayerOf(teamIdx, gk.x, gk.y, q => q !== gk && q.role === 'DF');
        this._setPhase('running', 0);
        this.pass(gk, mate || this.teams[teamIdx].players[1], { restart: true });
        break;
      }
      case 'throwin': {
        const teamIdx = ph.data.team;
        const taker = this.nearestPlayerOf(teamIdx, this.ball.x, this.ball.y, q => q.role !== 'GK');
        taker.x = this.ball.x; taker.y = this.ball.y;
        taker.vx = taker.vy = 0;
        this.ball.owner = taker;
        this.ball.lastTouch = taker;
        taker.decideAt = this.time + 0.3;
        this._setPhase('running', 0);
        break;
      }
      case 'freekick': {
        const teamIdx = ph.data.team;
        const taker = this.nearestPlayerOf(teamIdx, this.ball.x, this.ball.y, q => q.role !== 'GK');
        taker.x = this.ball.x; taker.y = this.ball.y;
        taker.vx = taker.vy = 0;
        this.ball.owner = taker;
        this.ball.lastTouch = taker;
        const mate = this.nearestPlayerOf(teamIdx, taker.x, taker.y, q => q !== taker && q.role !== 'GK');
        this._setPhase('running', 0);
        this.pass(taker, mate, { restart: true });
        break;
      }
    }
  }

  _movePlayers(dt) {
    for (const p of this.players) {
      const ms = this.maxSpeed(p) * (this.time < p.beatenUntil ? 0.55 : 1);
      const dx = p.targetX - p.x, dy = p.targetY - p.y;
      const d = Math.hypot(dx, dy);
      let dvx = 0, dvy = 0;
      if (d > 0.3) {
        dvx = (dx / d) * ms;
        dvy = (dy / d) * ms;
      }
      const a = 10 * dt;
      p.vx += clamp(dvx - p.vx, -a, a);
      p.vy += clamp(dvy - p.vy, -a, a);
      p.x = clamp(p.x + p.vx * dt, -1, FIELD.W + 1);
      p.y = clamp(p.y + p.vy * dt, -1, FIELD.H + 1);
    }
    // лёгкое расталкивание, чтобы игроки не сливались в кучу
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i], c = this.players[j];
        const dx = c.x - a.x, dy = c.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < 1.3 && d > 0.001) {
          const push = ((1.3 - d) / d) * 0.5;
          a.x -= dx * push * 0.5; a.y -= dy * push * 0.5;
          c.x += dx * push * 0.5; c.y += dy * push * 0.5;
        }
      }
    }
  }

  _stickBall(owner) {
    const b = this.ball;
    const sp = Math.hypot(owner.vx, owner.vy);
    const ux = sp > 0.1 ? owner.vx / sp : this.teams[owner.team].dir;
    const uy = sp > 0.1 ? owner.vy / sp : 0;
    b.x = owner.x + ux * 0.7;
    b.y = owner.y + uy * 0.7;
    b.vx = owner.vx; b.vy = owner.vy;
    b.lastTouch = owner;
  }

  _ballTick(dt) {
    const b = this.ball;
    if (FROZEN_PHASES.has(this.phase.name) && !b.flight) {
      if (b.owner) this._stickBall(b.owner);
      else { b.vx = b.vy = 0; }
      return;
    }
    if (b.owner) {
      this._stickBall(b.owner);
      this._checkBounds();
      return;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const damp = Math.exp(-b.damp * dt);
    b.vx *= damp; b.vy *= damp;
    if (b.flight) {
      this._flightTick();
      return;
    }
    this._checkBounds();
    if (this.phase.name === 'running') this._tryControl();
  }

  _tryControl() {
    const b = this.ball;
    const sp = Math.hypot(b.vx, b.vy);
    const receiverTeam = b.lastTouch ? b.lastTouch.team : -1;
    let best = null, bestD = Infinity;
    for (const p of this.players) {
      if (this.time < p.kickLockUntil) continue;
      const isGK = p.role === 'GK';
      // адресат паса принимает мяч легче, чем перехватывающий соперник
      const own = p.team === receiverTeam;
      const r = isGK ? 2.2 : own ? 1.4 : 0.8;
      if (sp > (isGK ? 18 : own ? 16 : 11)) continue;
      const d = dist(p.x, p.y, b.x, b.y);
      if (d < r && d < bestD) { bestD = d; best = p; }
    }
    if (best) this._gainPossession(best);
  }

  _gainPossession(p) {
    if (p.offsideFlag && this.phase.name === 'running') {
      this.stats.offsides[p.team]++;
      this.emit({ type: 'offside', team: p.team, player: p });
      this._freeKick(1 - p.team, p.x, p.y);
      return;
    }
    const b = this.ball;
    b.owner = p;
    b.flight = null;
    b.lastTouch = p;
    this._clearOffsideFlags();
    p.decideAt = this.time + (p.role === 'GK' ? 0.8 : rnd(0.15, 0.4));
  }

  _flightTick() {
    const b = this.ball;
    const f = b.flight;
    const crossed = f.dir === 1 ? b.x >= f.targetX - 0.2 : b.x <= f.targetX + 0.2;
    const slow = Math.hypot(b.vx, b.vy) < 4;
    if (!crossed && !slow) return;
    b.flight = null;
    if (slow && !crossed) return; // удар «умер» по пути — обычный живой мяч

    switch (f.outcome) {
      case 'goal':
        this._goal(f.shooter);
        break;
      case 'save': {
        const gk = f.gk;
        this.stats.saves[gk.team]++;
        this.emit({ type: 'save', team: gk.team, gk, shooter: f.shooter });
        this.excitement = Math.min(1, this.excitement + 0.2);
        gk.x = f.targetX - f.dir * 1.8;
        gk.y = clamp(f.targetY, FIELD.GOAL_Y1, FIELD.GOAL_Y2);
        gk.vx = gk.vy = 0;
        if (Math.random() < 0.55) {
          // мяч зафиксирован
          b.owner = gk;
          b.lastTouch = gk;
          this._clearOffsideFlags();
          gk.decideAt = this.time + 0.9;
        } else if (Math.random() < 0.4) {
          this._corner(f.shooter.team, b.y);
        } else {
          // отбил перед собой
          b.x = f.targetX - f.dir * rnd(3, 6);
          b.y = clamp(f.targetY + rnd(-5, 5), 2, FIELD.H - 2);
          b.vx = -f.dir * rnd(6, 10);
          b.vy = rnd(-6, 6);
          b.damp = 1.2;
          b.lastTouch = gk;
        }
        break;
      }
      case 'post':
        this.emit({ type: 'post', player: f.shooter });
        this.excitement = Math.min(1, this.excitement + 0.25);
        b.x = f.targetX - f.dir * 0.6;
        b.y = f.targetY;
        b.vx = -f.dir * rnd(8, 12);
        b.vy = rnd(-5, 5);
        b.damp = 1.0;
        break;
      case 'miss':
        this.emit({ type: 'miss', player: f.shooter });
        // иногда мяч уходит за лицевую через рикошет от защитника — угловой
        if (Math.random() < 0.3) this._corner(f.shooter.team, b.y);
        else this._goalKick(1 - f.shooter.team);
        break;
    }
  }

  _checkBounds() {
    const b = this.ball;
    if (b.y < 0 || b.y > FIELD.H) {
      const outTeam = b.lastTouch ? b.lastTouch.team : 0;
      if (b.owner) b.owner = null;
      this._throwIn(1 - outTeam, b.x, b.y);
      return;
    }
    if (b.x < 0 || b.x > FIELD.W) {
      const side = b.x < 0 ? 0 : 1; // 0 — левая лицевая, 1 — правая
      // команда, чьи ворота на этой линии
      const defTeam = this.teams.find(t => (t.dir === 1 ? 0 : 1) === side).index;
      const attackTeam = 1 - defTeam;
      if (b.y > FIELD.GOAL_Y1 && b.y < FIELD.GOAL_Y2 && b.lastTouch) {
        // мяч закатился в ворота (дриблинг/рикошет)
        if (b.owner) b.owner = null;
        const scorer = b.lastTouch;
        this._goal(scorer, scorer.team === defTeam);
        return;
      }
      if (b.owner) b.owner = null;
      if (b.lastTouch && b.lastTouch.team === defTeam) this._corner(attackTeam, b.y);
      else this._goalKick(defTeam);
    }
  }

  _flagOffsides(passer) {
    const team = this.teams[passer.team];
    const def = this.teams[1 - passer.team];
    const dir = team.dir;
    const xs = def.players
      .map(p => (dir === 1 ? p.x : FIELD.W - p.x))
      .sort((a, c) => c - a);
    const line = xs[1] ?? 52.5;
    const bx = dir === 1 ? this.ball.x : FIELD.W - this.ball.x;
    for (const p of team.players) {
      if (p === passer) continue;
      const px = dir === 1 ? p.x : FIELD.W - p.x;
      p.offsideFlag = px > 52.5 && px > bx && px > line + 0.2;
    }
  }

  _clearOffsideFlags() {
    for (const p of this.players) p.offsideFlag = false;
  }

  _updateExcitement(dt) {
    const b = this.ball;
    const nearBox = Math.min(b.x, FIELD.W - b.x) < 22 ? 0.25 : 0;
    const target = 0.3 + nearBox;
    this.excitement += (target - this.excitement) * Math.min(1, dt * 0.8);
  }
}
