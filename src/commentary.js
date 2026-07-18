// Генератор текстовых комментариев по событиям матча.
// Возвращает { text, important } или null (мелкие события троттлятся).

import { pick } from './field.js';

let lastMinorAt = 0;

function scoreStr(ev, teams) {
  const s = ev.score;
  return `${teams[0].short} ${s[0]}:${s[1]} ${teams[1].short}`;
}

export function commentFor(ev, teams) {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const minorOk = now - lastMinorAt > 2500;

  switch (ev.type) {
    case 'kickoff': {
      if (!ev.first) return null;
      const t = teams[ev.team].name;
      return {
        important: false,
        text: pick([
          `▶️ Финальный матч ЧМ-2026 начался! ${t} разыгрывает мяч с центра.`,
          `▶️ Судья даёт свисток — финал начинается! Первое касание за командой «${t}».`,
        ]),
      };
    }
    case 'goal': {
      const p = ev.scorer.name;
      const sc = scoreStr(ev, teams);
      if (ev.ownGoal) {
        return { important: true, text: `⚽ Невероятно! ${p} срезает мяч в собственные ворота... ${sc}!` };
      }
      if (ev.assist) {
        return {
          important: true,
          text: pick([
            `⚽ ГОООЛ! ${ev.assist.name} отдаёт, ${p} завершает — ${sc}!`,
            `⚽ Комбинация ${ev.assist.name} → ${p}, и мяч в сетке! ${sc}!`,
          ]),
        };
      }
      return {
        important: true,
        text: pick([
          `⚽ ГОООООЛ! ${p} на ${ev.minute}-й минуте! ${sc}!`,
          `⚽ ${p} расстреливает ворота — стадион взрывается! ${sc}!`,
          `⚽ Какой удар! ${p} не оставляет шансов вратарю. ${sc}!`,
        ]),
      };
    }
    case 'save': {
      return {
        important: true,
        text: pick([
          `🧤 ${ev.gk.name} тащит после удара ${ev.shooter.name}! Фантастический сейв!`,
          `🧤 Какой сейв ${ev.gk.name}! ${ev.shooter.name} уже праздновал...`,
          `🧤 ${ev.shooter.name} бил наверняка, но ${ev.gk.name} на месте!`,
        ]),
      };
    }
    case 'shot': {
      if (!minorOk || Math.random() < 0.4) return null;
      lastMinorAt = now;
      return {
        important: false,
        text: pick([
          `${ev.player.name} решается на удар!`,
          `Удар в исполнении ${ev.player.name}...`,
          `${ev.player.name} прикладывается по мячу!`,
        ]),
      };
    }
    case 'post': {
      return { important: true, text: `💥 ШТАНГА! ${ev.player.name} в сантиметрах от гола!` };
    }
    case 'miss': {
      if (!minorOk) return null;
      lastMinorAt = now;
      return {
        important: false,
        text: pick([
          `${ev.player.name} промахивается — мяч летит мимо ворот.`,
          `Неточно! ${ev.player.name} огорчённо качает головой.`,
        ]),
      };
    }
    case 'offside': {
      return {
        important: false,
        text: pick([
          `🚩 Офсайд у ${ev.player.name}. Боковой поднимает флажок.`,
          `🚩 ${ev.player.name} выскочил раньше времени — положение «вне игры».`,
        ]),
      };
    }
    case 'corner': {
      const t = teams[ev.team].name;
      return {
        important: false,
        text: pick([
          `Угловой у команды «${t}». Все большие идут в штрафную!`,
          `${t} подаёт угловой — опасный момент назревает.`,
        ]),
      };
    }
    case 'tackle': {
      if (!minorOk || Math.random() < 0.65) return null;
      lastMinorAt = now;
      return {
        important: false,
        text: pick([
          `${ev.player.name} чисто накрывает ${ev.victim.name} — мяч отобран!`,
          `Отличный отбор в исполнении ${ev.player.name}!`,
        ]),
      };
    }
    case 'halftime': {
      const s = ev.score;
      return {
        important: true,
        text: `⏸ Перерыв. ${teams[0].short} ${s[0]}:${s[1]} ${teams[1].short}. Команды уходят в раздевалки.`,
      };
    }
    case 'fulltime': {
      const s = ev.score;
      const res = s[0] === s[1]
        ? 'Ничья в основное время!'
        : `Чемпион мира — ${teams[s[0] > s[1] ? 0 : 1].name}! 🏆`;
      return {
        important: true,
        text: `🏁 Финальный свисток! ${teams[0].short} ${s[0]}:${s[1]} ${teams[1].short}. ${res}`,
      };
    }
    case 'teamboost': {
      const t = teams[ev.team].name;
      const mode = { attack: 'идти вперёд', press: 'включить прессинг', defense: 'сушить игру' }[ev.kind];
      return { important: false, text: `📣 Тренер «${t}» требует ${mode}!` };
    }
    case 'playerboost': {
      return { important: false, text: `🔥 ${ev.player.name} ловит кураж — трибуны скандируют его имя!` };
    }
    default:
      return null;
  }
}
