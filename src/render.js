// Отрисовка: стадион с трибунами, поле, игроки, мяч, эффекты
// (конфетти, вспышки, тряска камеры, баннеры событий).

import { FIELD, clamp, rnd, pick } from './field.js';

const MARG = 4; // метров запаса вокруг поля под трибуны

export class Renderer {
  constructor(canvas, teams) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.teams = teams;
    this.scale = 6;
    this.cssW = 0;
    this.cssH = 0;
    this.particles = [];
    this.tapPulses = [];
    this.trail = [];
    this.flash = 0;
    this.shake = 0;
    this.banner = null;
    this.bg = null;
    this.crowdDots = null;
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const aspect = (FIELD.W + MARG * 2) / (FIELD.H + MARG * 2);
    let w = parent.clientWidth;
    let h = w / aspect;
    const maxH = window.innerHeight * 0.62;
    if (h > maxH) { h = maxH; w = h * aspect; }
    const dpr = window.devicePixelRatio || 1;
    this.cssW = w; this.cssH = h;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.dpr = dpr;
    this.scale = w / (FIELD.W + MARG * 2);
    this._buildBackground();
  }

  fx(x) { return (x + MARG) * this.scale; }
  fy(y) { return (y + MARG) * this.scale; }

  toField(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left) / this.scale - MARG,
      y: (clientY - r.top) / this.scale - MARG,
    };
  }

  _buildBackground() {
    const s = this.scale;
    const bg = document.createElement('canvas');
    bg.width = this.canvas.width;
    bg.height = this.canvas.height;
    const c = bg.getContext('2d');
    c.scale(this.dpr, this.dpr);

    // трибуны
    c.fillStyle = '#0d1430';
    c.fillRect(0, 0, this.cssW, this.cssH);
    if (!this.crowdDots) {
      this.crowdDots = [];
      const palette = ['#3a4470', '#4a3a5f', '#5a4a3a', '#31425f', '#6b2f38',
        this.teams[0].color, this.teams[1].color, '#c9a13b'];
      for (let i = 0; i < 1400; i++) {
        // нормированные координаты в полосе трибун
        const edge = (Math.random() * 4) | 0;
        const t = Math.random(), d = Math.random();
        this.crowdDots.push({ edge, t, d, c: pick(palette), r: rnd(0.6, 1.4) });
      }
    }
    for (const dot of this.crowdDots) {
      let x, y;
      const band = MARG * 0.82;
      if (dot.edge === 0) { x = dot.t * (FIELD.W + MARG * 2) - MARG; y = -MARG + dot.d * band; }
      else if (dot.edge === 1) { x = dot.t * (FIELD.W + MARG * 2) - MARG; y = FIELD.H + MARG - dot.d * band; }
      else if (dot.edge === 2) { x = -MARG + dot.d * band; y = dot.t * FIELD.H; }
      else { x = FIELD.W + MARG - dot.d * band; y = dot.t * FIELD.H; }
      c.fillStyle = dot.c;
      c.globalAlpha = 0.55;
      c.beginPath();
      c.arc(this.fx(x), this.fy(y), dot.r * s * 0.14, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    // газон с полосами
    const stripes = 12;
    for (let i = 0; i < stripes; i++) {
      c.fillStyle = i % 2 ? '#157036' : '#1a7d3f';
      c.fillRect(this.fx((FIELD.W / stripes) * i), this.fy(0), (FIELD.W / stripes) * s + 1, FIELD.H * s);
    }

    // разметка
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = Math.max(1.5, s * 0.18);
    c.strokeRect(this.fx(0), this.fy(0), FIELD.W * s, FIELD.H * s);
    c.beginPath();
    c.moveTo(this.fx(FIELD.W / 2), this.fy(0));
    c.lineTo(this.fx(FIELD.W / 2), this.fy(FIELD.H));
    c.stroke();
    c.beginPath();
    c.arc(this.fx(FIELD.W / 2), this.fy(FIELD.H / 2), FIELD.CIRCLE_R * s, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(this.fx(FIELD.W / 2), this.fy(FIELD.H / 2), s * 0.35, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.fill();

    for (const side of [0, 1]) {
      const x0 = side === 0 ? 0 : FIELD.W;
      const dir = side === 0 ? 1 : -1;
      // штрафная и вратарская
      c.strokeRect(
        this.fx(side === 0 ? 0 : FIELD.W - FIELD.BOX_D), this.fy(FIELD.GOAL_C - FIELD.BOX_HALF_W),
        FIELD.BOX_D * s, FIELD.BOX_HALF_W * 2 * s,
      );
      c.strokeRect(
        this.fx(side === 0 ? 0 : FIELD.W - FIELD.SIX_D), this.fy(FIELD.GOAL_C - FIELD.SIX_HALF_W),
        FIELD.SIX_D * s, FIELD.SIX_HALF_W * 2 * s,
      );
      // точка пенальти и дуга
      c.beginPath();
      c.arc(this.fx(x0 + dir * FIELD.PEN_SPOT), this.fy(FIELD.GOAL_C), s * 0.3, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      const a = 0.93;
      if (side === 0) c.arc(this.fx(FIELD.PEN_SPOT), this.fy(FIELD.GOAL_C), FIELD.CIRCLE_R * s, -a, a);
      else c.arc(this.fx(FIELD.W - FIELD.PEN_SPOT), this.fy(FIELD.GOAL_C), FIELD.CIRCLE_R * s, Math.PI - a, Math.PI + a);
      c.stroke();
      // угловые дуги
      for (const cy of [0, FIELD.H]) {
        c.beginPath();
        c.arc(this.fx(x0), this.fy(cy), s, 0, Math.PI * 2);
        c.stroke();
      }
      // ворота с сеткой
      const gx = side === 0 ? -2.2 : FIELD.W;
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(this.fx(gx), this.fy(FIELD.GOAL_Y1), 2.2 * s, FIELD.GOAL_W * s);
      c.strokeStyle = 'rgba(255,255,255,0.5)';
      c.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        c.beginPath();
        c.moveTo(this.fx(gx + (2.2 / 4) * i), this.fy(FIELD.GOAL_Y1));
        c.lineTo(this.fx(gx + (2.2 / 4) * i), this.fy(FIELD.GOAL_Y2));
        c.stroke();
      }
      for (let i = 0; i <= 6; i++) {
        c.beginPath();
        c.moveTo(this.fx(gx), this.fy(FIELD.GOAL_Y1 + (FIELD.GOAL_W / 6) * i));
        c.lineTo(this.fx(gx + 2.2), this.fy(FIELD.GOAL_Y1 + (FIELD.GOAL_W / 6) * i));
        c.stroke();
      }
      c.strokeStyle = 'rgba(255,255,255,0.9)';
      c.lineWidth = Math.max(2, s * 0.22);
      c.beginPath();
      c.moveTo(this.fx(side === 0 ? 0 : FIELD.W), this.fy(FIELD.GOAL_Y1));
      c.lineTo(this.fx(side === 0 ? 0 : FIELD.W), this.fy(FIELD.GOAL_Y2));
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.85)';
      c.lineWidth = Math.max(1.5, s * 0.18);
    }

    this.bg = bg;
  }

  onEvent(ev, eng) {
    switch (ev.type) {
      case 'goal': {
        const team = this.teams[ev.team];
        this._confetti(eng.ball.x, eng.ball.y, [team.color, '#f5c542', '#ffffff']);
        this.flash = 0.5;
        this.shake = 6;
        this._setBanner(ev.ownGoal ? '⚽ АВТОГОЛ!' : '⚽ ГОООЛ!', 2.6, '#f5c542');
        break;
      }
      case 'post':
        this.shake = 4;
        this._setBanner('💥 Штанга!', 1.2, '#ffffff');
        break;
      case 'save':
        this.flash = 0.15;
        break;
      case 'offside':
        this._setBanner('🚩 Офсайд', 1.4, '#ffffff');
        break;
      case 'corner':
        this._setBanner('Угловой', 1.1, '#ffffff');
        break;
      case 'halftime':
        this._setBanner('⏸ Перерыв', 2.2, '#ffffff');
        break;
      case 'fulltime':
        this._setBanner('🏁 Матч окончен!', 3.0, '#f5c542');
        break;
      case 'kickoff':
        if (ev.first) this._setBanner('🏆 Финал ЧМ-2026', 2.2, '#f5c542');
        break;
    }
  }

  addTapPulse(x, y, ok) {
    this.tapPulses.push({ x, y, age: 0, ok });
  }

  _setBanner(text, dur, color) {
    this.banner = { text, color, ttl: dur, dur };
  }

  _confetti(x, y, colors) {
    for (let i = 0; i < 130; i++) {
      const ang = rnd(0, Math.PI * 2);
      const sp = rnd(6, 26);
      this.particles.push({
        x, y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - rnd(4, 12),
        c: pick(colors),
        rot: rnd(0, Math.PI * 2),
        vr: rnd(-6, 6),
        ttl: rnd(1.6, 3.2),
      });
    }
  }

  draw(eng, dt) {
    const c = this.ctx;
    const s = this.scale;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (this.shake > 0.1) {
      c.translate(rnd(-this.shake, this.shake) * 0.5, rnd(-this.shake, this.shake) * 0.5);
      this.shake *= Math.exp(-4 * dt);
    }

    if (this.bg) c.drawImage(this.bg, 0, 0, this.cssW, this.cssH);

    // след мяча
    const b = eng.ball;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 14) this.trail.push({ x: b.x, y: b.y, ttl: 0.25 });
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const t = this.trail[i];
      t.ttl -= dt;
      if (t.ttl <= 0) { this.trail.splice(i, 1); continue; }
      c.globalAlpha = t.ttl * 2.4;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(this.fx(t.x), this.fy(t.y), s * 0.32 * (t.ttl * 4), 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    // игроки
    const showNames = this.cssW > 640;
    for (const p of eng.players) {
      const team = this.teams[p.team];
      const px = this.fx(p.x), py = this.fy(p.y);
      const r = s * 1.05;
      const boosted = eng.time < p.boostUntil;

      c.fillStyle = 'rgba(0,0,0,0.3)';
      c.beginPath();
      c.ellipse(px + r * 0.15, py + r * 0.3, r * 0.95, r * 0.55, 0, 0, Math.PI * 2);
      c.fill();

      if (boosted) {
        const pulse = 0.6 + 0.4 * Math.sin(eng.time * 6);
        c.strokeStyle = `rgba(245,197,66,${0.5 + 0.4 * pulse})`;
        c.lineWidth = 2.5;
        c.beginPath();
        c.arc(px, py, r * (1.35 + 0.15 * pulse), 0, Math.PI * 2);
        c.stroke();
      }

      c.fillStyle = p.role === 'GK' ? team.gkColor : team.color;
      c.strokeStyle = 'rgba(0,0,0,0.35)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(px, py, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      c.fillStyle = p.role === 'GK' ? '#0c1222' : team.textColor;
      c.font = `700 ${Math.max(8, r * 0.95)}px system-ui, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(p.number), px, py + 0.5);

      if (showNames) {
        c.fillStyle = 'rgba(255,255,255,0.78)';
        c.font = `600 ${Math.max(8, s * 0.85)}px system-ui, sans-serif`;
        c.fillText(p.name, px, py + r * 2.1);
      }
    }

    // мяч
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath();
    c.ellipse(this.fx(b.x) + s * 0.12, this.fy(b.y) + s * 0.22, s * 0.5, s * 0.3, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#222';
    c.lineWidth = 1;
    c.beginPath();
    c.arc(this.fx(b.x), this.fy(b.y), s * 0.48, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    // пульс от тапа
    for (let i = this.tapPulses.length - 1; i >= 0; i--) {
      const t = this.tapPulses[i];
      t.age += dt;
      if (t.age > 0.6) { this.tapPulses.splice(i, 1); continue; }
      const k = t.age / 0.6;
      c.strokeStyle = t.ok ? `rgba(245,197,66,${1 - k})` : `rgba(255,255,255,${0.5 * (1 - k)})`;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(this.fx(t.x), this.fy(t.y), s * (1 + k * 4), 0, Math.PI * 2);
      c.stroke();
    }

    // конфетти
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.ttl -= dt;
      if (pt.ttl <= 0) { this.particles.splice(i, 1); continue; }
      pt.vy += 22 * dt;
      pt.vx *= Math.exp(-0.8 * dt);
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rot += pt.vr * dt;
      c.save();
      c.translate(this.fx(pt.x), this.fy(pt.y));
      c.rotate(pt.rot);
      c.globalAlpha = clamp(pt.ttl, 0, 1);
      c.fillStyle = pt.c;
      c.fillRect(-s * 0.25, -s * 0.15, s * 0.5, s * 0.3);
      c.restore();
    }
    c.globalAlpha = 1;

    // вспышка
    if (this.flash > 0.01) {
      c.fillStyle = `rgba(255,255,255,${this.flash * 0.6})`;
      c.fillRect(0, 0, this.cssW, this.cssH);
      this.flash *= Math.exp(-3 * dt);
    }

    // баннер события
    if (this.banner) {
      this.banner.ttl -= dt;
      if (this.banner.ttl <= 0) this.banner = null;
      else {
        const bn = this.banner;
        const k = 1 - bn.ttl / bn.dur;
        const pop = 1 + 0.25 * Math.max(0, 1 - k * 6);
        const alpha = bn.ttl < 0.4 ? bn.ttl / 0.4 : 1;
        c.save();
        c.translate(this.cssW / 2, this.cssH * 0.42);
        c.scale(pop, pop);
        c.globalAlpha = alpha;
        c.font = `900 ${Math.max(22, this.cssW * 0.055)}px system-ui, sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.lineWidth = 7;
        c.strokeStyle = 'rgba(0,0,0,0.65)';
        c.strokeText(bn.text, 0, 0);
        c.fillStyle = bn.color;
        c.fillText(bn.text, 0, 0);
        c.restore();
      }
    }
  }
}
