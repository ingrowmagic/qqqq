// Составы и индивидуальные рейтинги игроков (0–99).
// speed — максимальная скорость, pass — точность паса, shot — удар,
// defense — отбор (для вратаря — сейвы).
// home — позиция в схеме, в «атакующих» координатах: свои ворота у x=0.

export const TEAMS = [
  {
    id: 'ESP',
    name: 'Испания',
    short: 'ESP',
    flag: '🇪🇸',
    color: '#d81e2c',
    gkColor: '#23c4b3',
    textColor: '#ffffff',
    squad: [
      { name: 'Симон',      number: 23, role: 'GK', home: { x: 6,  y: 34 }, ratings: { speed: 50, pass: 62, shot: 20, defense: 88 } },
      { name: 'Карвахаль',  number: 2,  role: 'DF', home: { x: 22, y: 12 }, ratings: { speed: 78, pass: 82, shot: 58, defense: 86 } },
      { name: 'Кубарси',    number: 4,  role: 'DF', home: { x: 19, y: 26 }, ratings: { speed: 76, pass: 84, shot: 40, defense: 86 } },
      { name: 'Лапорт',     number: 14, role: 'DF', home: { x: 19, y: 42 }, ratings: { speed: 68, pass: 80, shot: 45, defense: 87 } },
      { name: 'Кукурелья',  number: 24, role: 'DF', home: { x: 22, y: 56 }, ratings: { speed: 80, pass: 78, shot: 52, defense: 84 } },
      { name: 'Родри',      number: 16, role: 'MF', home: { x: 36, y: 34 }, ratings: { speed: 71, pass: 94, shot: 76, defense: 88 } },
      { name: 'Педри',      number: 8,  role: 'MF', home: { x: 42, y: 22 }, ratings: { speed: 79, pass: 92, shot: 70, defense: 72 } },
      { name: 'Фабиан',     number: 20, role: 'MF', home: { x: 42, y: 46 }, ratings: { speed: 74, pass: 87, shot: 78, defense: 76 } },
      { name: 'Ямаль',      number: 19, role: 'FW', home: { x: 58, y: 10 }, ratings: { speed: 91, pass: 89, shot: 87, defense: 42 } },
      { name: 'Ойярсабаль', number: 10, role: 'FW', home: { x: 57, y: 34 }, ratings: { speed: 81, pass: 79, shot: 84, defense: 50 } },
      { name: 'Нико',       number: 17, role: 'FW', home: { x: 58, y: 58 }, ratings: { speed: 93, pass: 76, shot: 80, defense: 40 } },
    ],
  },
  {
    id: 'ARG',
    name: 'Аргентина',
    short: 'ARG',
    flag: '🇦🇷',
    color: '#a8d8f0',
    gkColor: '#f2a33c',
    textColor: '#12233d',
    squad: [
      { name: 'Мартинес',     number: 23, role: 'GK', home: { x: 6,  y: 34 }, ratings: { speed: 52, pass: 60, shot: 20, defense: 91 } },
      { name: 'Молина',       number: 26, role: 'DF', home: { x: 22, y: 12 }, ratings: { speed: 82, pass: 74, shot: 55, defense: 80 } },
      { name: 'Ромеро',       number: 13, role: 'DF', home: { x: 19, y: 26 }, ratings: { speed: 76, pass: 73, shot: 45, defense: 88 } },
      { name: 'Отаменди',     number: 19, role: 'DF', home: { x: 19, y: 42 }, ratings: { speed: 64, pass: 71, shot: 42, defense: 86 } },
      { name: 'Тальяфико',    number: 3,  role: 'DF', home: { x: 22, y: 56 }, ratings: { speed: 76, pass: 76, shot: 46, defense: 82 } },
      { name: 'Де Пауль',     number: 7,  role: 'MF', home: { x: 38, y: 14 }, ratings: { speed: 79, pass: 85, shot: 70, defense: 81 } },
      { name: 'Энцо',         number: 24, role: 'MF', home: { x: 36, y: 34 }, ratings: { speed: 75, pass: 89, shot: 74, defense: 80 } },
      { name: 'Мак Аллистер', number: 20, role: 'MF', home: { x: 38, y: 52 }, ratings: { speed: 74, pass: 87, shot: 77, defense: 77 } },
      { name: 'Месси',        number: 10, role: 'FW', home: { x: 58, y: 12 }, ratings: { speed: 81, pass: 96, shot: 93, defense: 32 } },
      { name: 'Альварес',     number: 9,  role: 'FW', home: { x: 57, y: 34 }, ratings: { speed: 84, pass: 79, shot: 85, defense: 62 } },
      { name: 'Лаутаро',      number: 22, role: 'FW', home: { x: 58, y: 56 }, ratings: { speed: 83, pass: 72, shot: 88, defense: 44 } },
    ],
  },
];
