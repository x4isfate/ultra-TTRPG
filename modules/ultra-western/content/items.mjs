/** Gear of the Western setting. Numbers: sim-rules.md v3, chapters 5, 8 and 9. */
const art = name => `modules/ultra-western/assets/items/${name}.svg`;
const base = name => `systems/ultra/assets/gear/${name}.svg`;

const weapon = (id, name, img, text, { damage, effective, ammo, twoHanded = false, feature = "" }) => ({
  id, name, type: "weapon", img: art(img),
  system: { description: `<p>${text}</p>`, damage, effective, ammo: { value: ammo, max: ammo }, twoHanded, feature, equipped: true }
});
const gear = (kind, name, text) => ({ id: kind, name, type: "gear", img: base(kind), system: { description: `<p>${text}</p>`, kind, quantity: 1 } });
const domain = (id, name, text) => ({ id, name, type: "domain", img: "icons/svg/book.svg", system: { description: `<p>${text}</p>`, level: 1, abilities: [] } });

export const WEAPONS = [
  weapon("winchester", "Винчестер", "winchester", "Рычажная винтовка. Достаёт через весь двор.", { damage: 80, effective: 20, ammo: 4, twoHanded: true }),
  weapon("colt", "Кольт", "colt", "Револьвер на каждый день.", { damage: 65, effective: 8, ammo: 3 }),
  weapon("shotgun", "Дробовик", "shotgun", "Два ствола. Вблизи страшнее всего, дальше восьми гексов бесполезен.", { damage: 95, effective: 4, ammo: 2, twoHanded: true }),
  weapon("sharps", "Шарпс", "sharps", "Тяжёлая однозарядная винтовка. Любит, когда стрелок стоит на месте.", { damage: 105, effective: 28, ammo: 1, twoHanded: true, feature: "brace" }),
  weapon("schofield", "Скофилд", "schofield", "Шестизарядный револьвер, из которого можно бить веером.", { damage: 50, effective: 7, ammo: 6, feature: "fan" })
];

export const ARMOR = [
  { id: "coat", name: "Кожаный плащ", type: "armor", img: art("coat"), system: { description: "<p>Толстая кожа гасит часть удара, пока не изорвётся.</p>", absorb: 10, durability: { value: 30, max: 30 }, equipped: true } }
];

export const GEAR = [
  gear("frag", "Осколочная граната", "Взрыв в радиусе одного гекса. Укрытие от него не спасает."),
  gear("molotov", "Коктейль Молотова", "Поджигает всех в радиусе одного гекса. Огонь лежит на земле два раунда."),
  gear("syringe", "Шприц", "Возвращает одну сгоревшую ячейку. Она становится пустой."),
  gear("bandage", "Бинт", "Заполняет одну пустую ячейку и останавливает кровотечение.")
];

/** Examples. Players and the GM make up their own domains, as in Vitruvium. */
export const DOMAINS = [
  domain("lawman", "Служитель закона", "Знает закон, умеет допросить, разнять драку и привести в суд живым."),
  domain("gunslinger", "Стрелок", "Рука быстрее мысли. Разбирается в револьверах и в людях, которые их носят."),
  domain("hunter", "Охотник", "Читает следы, ставит капканы, умеет ждать и подходить против ветра."),
  domain("boss", "Главарь", "Держит людей страхом и долей в добыче."),
  domain("gambler", "Шулер", "Карты, блеф, ловкие пальцы и привычка садиться лицом к двери."),
  domain("bruiser", "Громила", "Решает вопросы весом и кулаками."),
  domain("cowboy", "Ковбой", "Лошади, лассо, скот и ночёвки под открытым небом.")
];

export const ITEMS = [...WEAPONS, ...ARMOR, ...GEAR, ...DOMAINS];
