// Точка входа: связывает движок, рендер, звук, комментарии и DOM-интерфейс.

import { TEAMS } from './teams.js';
import { MatchEngine } from './engine.js';
import { Renderer } from './render.js';
import { StadiumAudio } from './audio.js';
import { commentFor } from './commentary.js';

const $ = sel => document.querySelector(sel);

const highlights = [];
const audio = new StadiumAudio();
let started = false;

const eng = new MatchEngine(TEAMS, onEvent);
const renderer = new Renderer($('#pitch'), TEAMS);

// ---------- события матча ----------

function onEvent(ev) {
  renderer.onEvent(ev, eng);

  const comment = commentFor(ev, TEAMS);
  if (comment && comment.text) addFeedLine(comment.text, comment.important);

  switch (ev.type) {
    case 'goal':
      audio.whistle(1);
      audio.goalRoar();
      recordHighlight(ev, '⚽', ev.ownGoal
        ? `Автогол: ${ev.scorer.name} — ${ev.score[0]}:${ev.score[1]}`
        : `Гол: ${ev.scorer.name} (${TEAMS[ev.team].short})${ev.assist ? `, ассист — ${ev.assist.name}` : ''} — ${ev.score[0]}:${ev.score[1]}`);
      break;
    case 'save':
      audio.cheer();
      recordHighlight(ev, '🧤', `Сейв ${ev.gk.name} после удара ${ev.shooter.name}`);
      break;
    case 'post':
      audio.cheer();
      recordHighlight(ev, '💥', `${ev.player.name}: штанга!`);
      break;
    case 'shot':
      audio.thump();
      break;
    case 'offside':
      audio.whistle(1);
      recordHighlight(ev, '🚩', `Офсайд: ${ev.player.name} (${TEAMS[ev.team].short})`);
      break;
    case 'corner':
      recordHighlight(ev, '🎯', `Угловой (${TEAMS[ev.team].short})`);
      break;
    case 'halftime':
      audio.whistle(2);
      break;
    case 'kickoff':
      if (ev.first) audio.whistle(1);
      break;
    case 'fulltime':
      audio.whistle(3);
      showFullTime(ev);
      break;
  }
}

function recordHighlight(ev, icon, text) {
  highlights.push({ minute: ev.minute, type: ev.type, icon, text });
}

// ---------- лента комментариев ----------

function addFeedLine(text, important) {
  const feed = $('#feed');
  const line = document.createElement('div');
  line.className = `line${important ? ' hot' : ''}`;
  line.textContent = text;
  feed.prepend(line);
  while (feed.children.length > 6) feed.removeChild(feed.lastChild);
}

// ---------- табло ----------

function updateScoreboard() {
  $('#score').textContent = `${eng.score[0]} : ${eng.score[1]}`;
  const ph = eng.phase.name;
  let label;
  if (ph === 'prestart') label = 'Финал ЧМ-2026';
  else if (ph === 'halftime') label = 'Перерыв';
  else if (ph === 'fulltime') label = 'Матч окончен';
  else if (ph === 'goal') label = `${eng.minute}' · ГОЛ!`;
  else label = `${eng.minute}' · ${eng.half === 1 ? '1-й' : '2-й'} тайм`;
  $('#clock').textContent = label;
}

// ---------- финальный экран ----------

function showFullTime(ev) {
  const s = ev.score;
  $('#ftScore').textContent = `${TEAMS[0].flag} ${s[0]} : ${s[1]} ${TEAMS[1].flag}`;
  const winner = s[0] === s[1] ? null : TEAMS[s[0] > s[1] ? 0 : 1];
  $('#ftTitle').textContent = winner ? `🏆 ${winner.name} — чемпион мира!` : '🤝 Ничья в основное время';

  const st = ev.stats;
  const posSum = st.possession[0] + st.possession[1];
  const pos0 = Math.round((st.possession[0] / posSum) * 100);
  const rows = [
    ['Владение', `${pos0}%`, `${100 - pos0}%`],
    ['Удары (в створ)', `${st.shots[0]} (${st.onTarget[0]})`, `${st.shots[1]} (${st.onTarget[1]})`],
    ['Угловые', st.corners[0], st.corners[1]],
    ['Офсайды', st.offsides[0], st.offsides[1]],
    ['Сейвы', st.saves[0], st.saves[1]],
  ];
  $('#ftStats').innerHTML = rows
    .map(([k, a, b]) => `<div class="stat"><span>${a}</span><em>${k}</em><span>${b}</span></div>`)
    .join('');

  // хайлайты: голы и штанги всегда, дальше сейвы, офсайды, угловые — до 12 позиций
  const prio = { goal: 0, post: 1, save: 2, offside: 3, corner: 4 };
  const list = [...highlights]
    .sort((a, b) => (prio[a.type] ?? 9) - (prio[b.type] ?? 9))
    .slice(0, 12)
    .sort((a, b) => a.minute - b.minute);
  $('#ftHighlights').innerHTML = list.length
    ? list.map(h => `<div class="hl"><b>${h.minute}'</b> ${h.icon} ${h.text}</div>`).join('')
    : '<div class="hl">Матч прошёл без ярких моментов — бывает и такое.</div>';

  $('#ftOverlay').classList.remove('hidden');
}

// ---------- кнопки бустов ----------

const COOLDOWN = 25;
const cooldowns = { attack: 0, press: 0, defense: 0 };
const boostLabels = { attack: '⚡ Атака', press: '🔥 Прессинг', defense: '🛡 Оборона' };

document.querySelectorAll('button.boost').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!started) return;
    const kind = btn.dataset.kind;
    const now = performance.now() / 1000;
    if (now < cooldowns[kind]) return;
    cooldowns[kind] = now + COOLDOWN;
    eng.applyTeamBoost(Number($('#boostTeam').value), kind);
  });
});

function updateBoostButtons() {
  const now = performance.now() / 1000;
  document.querySelectorAll('button.boost').forEach(btn => {
    const kind = btn.dataset.kind;
    const left = cooldowns[kind] - now;
    if (left > 0) {
      btn.disabled = true;
      btn.textContent = `${boostLabels[kind]} (${Math.ceil(left)}с)`;
    } else {
      btn.disabled = !started;
      btn.textContent = boostLabels[kind];
    }
  });
}

// ---------- тап по игроку ----------

$('#pitch').addEventListener('pointerdown', e => {
  if (!started) return;
  const f = renderer.toField(e.clientX, e.clientY);
  const p = eng.boostPlayerAt(f.x, f.y);
  renderer.addTapPulse(f.x, f.y, !!p);
});

// ---------- старт и перезапуск ----------

$('#btnStart').addEventListener('click', () => {
  audio.init();
  $('#startOverlay').classList.add('hidden');
  started = true;
  eng.start();
});

$('#btnReplay').addEventListener('click', () => location.reload());

// ---------- главный цикл ----------

let lastT = performance.now();
function loop(t) {
  const dt = Math.min((t - lastT) / 1000, 0.1);
  lastT = t;
  if (started) eng.update(dt);
  renderer.draw(eng, dt);
  audio.update(eng.excitement);
  updateScoreboard();
  updateBoostButtons();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
