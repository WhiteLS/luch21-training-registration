# СКЦ «Луч 21» — визуальный обзор расписания тренировок

Одностраничное статическое приложение (React 18 + TypeScript + Vite) по спецификации
`docs/specs/LUCH21-001-schedule-overview-map/spec.md`.

Страница показывает схему зала с 13 щитами (секции A и B) и свободными слотами на выбранную
дату. Данные запрашиваются напрямую из публичных методов CRM-формы Битрикс24
(`booking.api_v1.CrmForm.PublicForm.*`). Собственного сервера и базы данных нет; ПДн не
собираются, внешние скрипты и аналитика не подключаются. Запись выполняется только в исходной
CRM-форме клуба: `https://b24-8b193p.bitrix24site.ru/crm_form_dd14s/`.

## Команды

```bash
npm install
npm run dev        # локальная разработка
npm run typecheck  # проверка типов TypeScript
npm test           # тесты Vitest + Testing Library (jsdom)
npm run build      # tsc --noEmit && vite build -> dist/
npm run preview    # локальный просмотр production-сборки
```

Требуется Node.js 18+.

## Конфигурация

`src/config.ts`:

- `BITRIX_BASE_URL`, `BITRIX_ACTION_PREFIX` — точка входа публичных методов Битрикс24;
- `CRM_FORM_ID = '38'`, `CRM_FORM_SEC = 'iyty7u'` — публичные идентификаторы формы из `loader_38.js`
  (spec §4.1, A-10);
- `CRM_FORM_URL` — ссылка на CRM-форму клуба;
- `RESOURCE_IDS` — 26 `resourceId` из таблицы маппинга §4.5 (имена ресурсов не парсятся);
- `REQUEST_TIMEOUT_MS = 10_000`, `SLOT_STEP_MAX_MIN = 30`, `TOAST_DURATION_MS = 5_000`,
  `SLOT_CLICK_LOCK_MS = 1_000`.

Запросы выполняются «простым» CORS-запросом: `POST` с телом `URLSearchParams`
(`application/x-www-form-urlencoded`), без пользовательских заголовков (preflight `OPTIONS` не
отправляется). Успех определяется по `status === "success"` в JSON-конверте ответа.

## Раскладка зала

`public/data/room-layout.json`:

- `image` — путь к изображению схемы зала относительно `public/`;
- `shields[]` — 13 меток: `shieldNumber` (1–13, уникальный), `xPct`/`yPct` (0–100),
  `chipSide` (`LEFT` | `RIGHT` | `TOP` | `BOTTOM`);
- `sections[]` — 26 секций: `shieldNumber` + `index` (`A` | `B`) → `resourceId` (уникальный).

Файл читается при загрузке страницы и валидируется (`src/domain/layout.ts`). Некорректные
записи игнорируются с сообщением в консоль, соответствующий щит попадает в резервный список
карточек (spec §8 п.23). Если файл недоступен, используется встроенная резервная копия
`DEFAULT_ROOM_LAYOUT`.

### Изображение схемы

Исходный файл «План зала» от заказчика в репозиторий не передан, поэтому в
`public/img/room-plan.svg` размещена векторная схема-заглушка (13 пронумерованных щитов,
вид сверху, размер 1200×2000). Чтобы заменить её фактическим планом:

1. положить файл в `public/img/room-plan.jpg` (WebP/JPEG, ≤ 400 КБ);
2. в `public/data/room-layout.json` указать `"image": "img/room-plan.jpg"` и при необходимости
   уточнить `xPct`/`yPct` меток;
3. при отличии пропорций обновить `ROOM_PLAN_WIDTH` / `ROOM_PLAN_HEIGHT` в
   `src/components/RoomPlan.tsx`.

## Архитектура

```
src/
  config.ts                  конфигурация и тексты §4.6
  api/bitrixClient.ts        вызовы публичных методов Битрикс24 (fetch POST, таймаут 10 с)
  api/errors.ts              BitrixApiError (network/timeout/aborted/invalid/api/http)
  domain/time.ts             Europe/Moscow: границы дня, окно getWorkingTime, форматирование
  domain/slots.ts            алгоритм свободных слотов §6.1
  domain/resources.ts        разбор getResources (только id/slotSize/slotRanges)
  domain/dates.ts            даты переключателя: рабочие дни ∪ дата по умолчанию
  domain/layout.ts           валидация room-layout.json и резервная раскладка
  state/ScheduleStore.ts     состояния LOADING/DATE_LOADING/READY/ERROR/EMPTY, кэш и гонки дат
  hooks/                     useSchedule (useSyncExternalStore), useRoomLayout, useMediaQuery
  components/                DateSwitcher, RoomPlan, ShieldSection, ShieldCard, баннеры, тост
  App.tsx                    экран «Обзор расписания» (маршрут /)
```

Особенности реализации:

- Расчёт слотов полностью повторяет §6.1: шаг `min(slotSize, 30)` = 30 мин, длительность
  150 мин; границы дня — в часовом поясе из `slotRanges` (`Europe/Moscow`); прошедшие старты
  исключаются, старт в пределах 3 минут от округлённого сдвигается на следующий шаг; при
  пересечении занятости дополнительно проверяются кандидаты «начало занятости − 150 мин» и
  «конец занятости».
- Переключение дат: `getOccupancy` кэшируется в памяти по дате; повторный выбор даты не
  отправляет запрос; устаревшие ответы при быстром переключении игнорируются (токен запроса и
  `AbortController`). Если дата вне загруженного окна `getWorkingTime`, окно перезагружается
  для месяца даты.
- Клик по чипу: копирует «Щит 5A, 18.12.2026, 11:30» в буфер обмена (если доступно),
  показывает тост на 5 секунд и открывает CRM-форму в новой вкладке. Повторный клик в течение
  1 секунды игнорируется.
- Колесо мыши над строкой доступного времени прокручивает чипы горизонтально: вниз — вправо,
  вверх — влево (если строка переполнена по ширине). Вне области доступного времени, а также на
  карточках с переносом чипов работает обычная вертикальная прокрутка страницы.
- Отказ загрузки изображения или некорректные записи раскладки → резервный список карточек
  щитов 1–13. На экране `< 900 px` схема показывается без наложенных блоков, чипы выводятся
  карточками под схемой.

## Деплой на GitHub Pages

`vite.config.ts` берёт `base` из переменной окружения `VITE_BASE` (по умолчанию `/`).
Для project site: `VITE_BASE=/<repo>/ npm run build`. Workflow
`.github/workflows/deploy.yml` собирает и публикует `dist/` на GitHub Pages при push в
`main`/`master` (base подставляется из имени репозитория).

## Тесты

`npm test` запускает Vitest (jsdom, Testing Library):

- `src/domain/time.test.ts` — часовой пояс Europe/Moscow, окно `getWorkingTime`, даты;
- `src/domain/slots.test.ts` — алгоритм слотов §6.1 (свободный день, щит 13, округление
  текущего времени, занятость и дополнительные кандидаты, переход через полночь);
- `src/domain/resources.test.ts` — разбор `getResources`, `room-layout.json` (включая §8 п.23);
- `src/api/bitrixClient.test.ts` — формат запросов, простой CORS POST, обработка ошибок,
  таймаут и отмена;
- `src/state/ScheduleStore.test.ts` — состояния страницы, ошибки и повтор, кэш дат, гонки,
  перезагрузка окна `getWorkingTime`, частичный отказ;
- `src/hooks/useRoomLayout.test.tsx`, `src/utils/url.test.ts` — загрузка/отказ `room-layout.json`,
  резервная раскладка, `resolveAssetUrl` с `VITE_BASE`;
- `src/App.test.tsx` — сценарии AC-1…AC-14 (загрузка, клик по чипу, буфер обмена, ошибки,
  пустое состояние, отказ изображения, узкий экран, некорректные записи layout).

Геометрия адаптива (отсутствие горизонтальной прокрутки на 360×640, зона нажатия чипа ≥ 44×44
CSS px, отсутствие наложения блоков секций на схему при ширине ≥ 900 px) проверяется вручную в
браузере через `npm run preview` / DevTools device toolbar: jsdom не вычисляет layout.
