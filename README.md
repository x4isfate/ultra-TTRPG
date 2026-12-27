# Ultra для Foundry VTT

Система Ultra: тактическая перестрелка на гексах поверх правил «ВИТРУВИЯ». Нужен Foundry VTT 14, проверялась под сборку 371.

Система в разработке. Сборка 0.2.0 проверена на имитации Foundry, до живого стола она ещё не дошла. Список проверки: [docs/first-run.md](docs/first-run.md).

## Что внутри

| Пакет | Папка | Что даёт |
|---|---|---|
| Система `ultra` | `system/` | Лист персонажа, бой на d100, ОД, укрытия с прочностью, фланг, ячейки Здоровья, травмы, гранаты, ИИ бойцов, журнал с правилами |
| Модуль `ultra-western` | `modules/ultra-western/` | Оружие, снаряжение, домены-примеры и готовый бой «Заложница на ранчо» |

Проверки вне боя, персонаж, домены и Вдохновение работают по «ВИТРУВИЮ». Его код лежит в `system/core/` и обновляется командой, руками его не правят.

## Установка архивами

Релизов пока нет. Архивы собирает `npm run build`, готовые лежат в последнем успешном запуске [Check](https://github.com/x4isfate/ultra-TTRPG/actions/workflows/check.yml), файл `ultra-foundry`.

1. Закрой мир в Foundry.
2. Открой папку данных Foundry. В Windows это обычно `%localappdata%\FoundryVTT\Data`, точный путь написан в настройках Foundry, поле User Data Path.
3. Распакуй `ultra.zip` в `Data/systems/ultra`, а `ultra-western.zip` в `Data/modules/ultra-western`.
4. Перезапусти Foundry, создай мир на системе Ultra, включи модуль «Ultra: Вестерн».
5. Мастеру в чат придёт карточка с готовым боем: «Открыть» → «Импортировать».

## Обновления «ВИТРУВИЯ»

```
npm run sync          # взять последний релиз x4isfate/vitruvium
npm run build         # собрать dist/
```

`tools/sync-core.mjs` копирует код, меняет в нём имя пакета на `ultra` и останавливается, если в «ВИТРУВИИ» появилось что-то, что он не умеет перенести. Раз в день это делает GitHub: при новом релизе он открывает запрос на слияние. Для этого в настройках репозитория, Actions → General, нужно разрешить Actions создавать запросы на слияние. Репозиторий «ВИТРУВИЯ» только читается.

## Разработка

```
npm ci
npm run lint          # синтаксис, шаблоны, переводы, манифесты
npm test              # правила и бой на имитации Foundry
npm run preview       # снимки окон и показа броска в браузере
npm run art           # перерисовать картинки вестерна
npm run build -- --data "C:/…/FoundryVTT/Data"   # собрать и сразу положить в Foundry
```

- Числа боя: `system/module/config.mjs`, блок `rules`. Журнал с правилами берёт их оттуда же.
- Чистые расчёты без Foundry: `system/module/rules/`. Их сверяет `tests/rules.test.mjs`, в том числе с движком симуляции на 400 выстрелах.
- Сеттинги добавляют статусы, травмы и действия через `CONFIG.ULTRA` в хуке `ultra.init`. Пример: `modules/ultra-western/module/western.mjs`.
- ИИ бойцов: `system/module/ai/`. `board.mjs` снимает сцену в гексах, `brain.mjs` выбирает действие, `runner.mjs` ведёт ход. Веса лежат в `CONFIG.ULTRA.ai`, цели сцены модуль добавляет в хуке `ultra.aiBoard`. `CONFIG.debug.ultraAi = true` пишет варианты в консоль.
- Показ броска: `system/module/fx/`.
- `system.json` и `module.json` создаёт `npm run manifest`, версия берётся из `package.json`.

## Авторы и лицензия

- Правила «ВИТРУВИЙ»: Георгий Воронин и команда проекта, [vitruvium.ru/rules](https://vitruvium.ru/rules). Beta 3.1 проходит открытое тестирование, авторы разрешили её распространять. Полный список авторов есть в журнале правил.
- Код системы [vitruvium](https://github.com/x4isfate/vitruvium) для Foundry: MIT, см. `system/core/LICENSE`.
- Код, правила, тексты и картинки Ultra: 4isfate, все права защищены, см. `LICENSE`.
