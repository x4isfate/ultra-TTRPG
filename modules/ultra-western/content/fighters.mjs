/** Fighters of "The hostage at the ranch". Characteristics, cells and gear: sim-rules.md v3, chapter 10. */
const fighter = (id, name, side, chars, { domain = null, weapon = null, armor = null, cells, gear = [], text, level }) =>
  ({ id, name, side, chars, domain, weapon, armor, cells, gear, text, level });

/** Characteristics: physique, movement, attention, thinking, influence, will. */
export const FIGHTERS = [
  fighter("coul", "Шериф Коул", "heroes", [3, 1, 3, 1, 2, 2], {
    domain: ["lawman", 2], weapon: "sharps", cells: [50, 50, 50, 25, 25], gear: ["frag", "bandage"], level: "rare",
    text: "Двадцать лет носит звезду и ни разу не бросил заложника. Бьёт редко и издалека."
  }),
  fighter("may", "Помощница Мэй", "heroes", [2, 3, 3, 2, 1, 1], {
    domain: ["gunslinger", 2], weapon: "schofield", cells: [50, 50, 25, 25, 25], gear: ["syringe", "bandage"], level: "rare",
    text: "Самая быстрая в округе. Доберётся до столба раньше, чем банда поймёт, откуда стреляют."
  }),
  fighter("burk", "Охотник Бёрк", "heroes", [3, 2, 2, 2, 1, 2], {
    domain: ["hunter", 2], weapon: "shotgun", cells: [50, 50, 50, 50], gear: ["molotov", "bandage"], level: "rare",
    text: "Пришёл не за наградой: у Ривза его лошадь. Опасен в четырёх шагах."
  }),
  fighter("ann", "Энн Мэйсон", "hostage", [2, 1, 1, 2, 2, 2], {
    cells: [50, 50, 50, 25], level: "common",
    text: "Дочь мэра. Привязана к столбу перед домом, оружия нет."
  }),
  fighter("reeves", "Главарь Ривз", "gang", [2, 1, 2, 2, 2, 2], {
    domain: ["boss", 1], weapon: "winchester", cells: [50, 50, 50, 25], gear: ["syringe", "bandage"], level: "common",
    text: "Ждёт выкуп и не верит, что за Энн придут с оружием."
  }),
  fighter("duke", "Шулер Дюк", "gang", [1, 2, 2, 2, 2, 1], {
    domain: ["gambler", 1], weapon: "schofield", cells: [50, 50, 25, 25], gear: ["molotov"], level: "common",
    text: "Проиграл Ривзу год жизни и отрабатывает долг."
  }),
  fighter("hank", "Громила Хэнк", "gang", [2, 1, 1, 1, 1, 2], {
    domain: ["bruiser", 1], weapon: "shotgun", armor: "coat", cells: [50, 50, 50, 25], gear: ["frag"], level: "common",
    text: "Медленный, большой, в кожаном плаще. Подпускает вплотную."
  }),
  fighter("sam", "Бандит Сэм", "gang", [1, 1, 2, 1, 1, 1], {
    domain: ["cowboy", 1], weapon: "colt", cells: [50, 50, 50], gear: ["bandage"], level: "common",
    text: "Самый младший в банде. Стоит на крыльце и считает себя часовым."
  })
];
