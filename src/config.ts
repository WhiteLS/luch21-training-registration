/**
 * Конфигурация сайта «Обзор расписания СКЦ «Луч 21»».
 * Публичные идентификаторы CRM-формы взяты из loader_38.js (см. spec §4.1 A-10).
 */

export const BITRIX_BASE_URL = 'https://luch21.bitrix24.ru/bitrix/services/main/ajax.php';
export const BITRIX_ACTION_PREFIX = 'booking.api_v1.CrmForm.PublicForm.';

export const CRM_FORM_ID = '38';
export const CRM_FORM_SEC = 'iyty7u';
export const CRM_FORM_URL = 'https://b24-8b193p.bitrix24site.ru/crm_form_dd14s/';

export const CLUB_TIMEZONE = 'Europe/Moscow';
export const CLUB_TIMEZONE_LABEL = 'Время клуба (МСК)';

/** Длительность стандартного слота по умолчанию, мин (используется до получения getResources). */
export const FALLBACK_SLOT_SIZE_MIN = 150;
/** Максимальный шаг сетки слотов, мин (шаг = min(slotSize, 30)). */
export const SLOT_STEP_MAX_MIN = 30;
/** Если до округлённого старта слота не больше 3 минут — берётся следующий шаг. */
export const SLOT_START_MIN_GAP_MS = 3 * 60 * 1000;
/** Таймаут одного запроса к Битрикс24, мс. */
export const REQUEST_TIMEOUT_MS = 10_000;
/** Максимальный размер батча ids[] для getWorkingTime / getOccupancy. */
export const MAX_IDS_BATCH = 200;
/** Время показа тоста после клика по слоту, мс. */
export const TOAST_DURATION_MS = 5_000;
/** Блокировка повторного клика по чипу, мс. */
export const SLOT_CLICK_LOCK_MS = 1_000;
/** Окно фильтра по времени: слоты в пределах ±30 минут от выбранного времени. */
export const TIME_FILTER_WINDOW_MIN = 30;
/** Шаг выбора времени в фильтре, мин (17:00, 17:30, 18:00 …). */
export const TIME_FILTER_STEP_MIN = 30;
/** Доступный диапазон времени в фильтре (первый и последний возможный старт слота). */
export const TIME_FILTER_MIN_TIME = '09:00';
export const TIME_FILTER_MAX_TIME = '20:30';

export const LAYOUT_PATH = 'data/room-layout.json';

/** 13 щитов × 2 секции = 26 ресурсов (spec §4.5, маппинг по resourceId). */
export const SHIELD_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const;

export const RESOURCE_IDS = [
  38, 40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62, 64, 66, 70, 72, 74, 76, 78, 80, 82, 160, 162, 164,
  168,
] as const;

export const TEXT = {
  title: 'Он-лайн запись на тренировку. СКЦ Луч 21',
  subtitle: 'Выберите дату и свободное время на схеме — запись откроется в форме клуба.',
  loading: 'Загружаем расписание…',
  empty:
    'На выбранную дату свободного времени нет. Выберите другую дату или откройте форму записи.',
  error: 'Не удалось загрузить расписание. Откройте форму записи или попробуйте позже.',
  retry: 'Повторить',
  openForm: 'Открыть форму записи',
  noTime: 'нет времени',
  noTimeInRange: 'нет в это время',
  noData: 'нет данных',
  timeFilterLabel: 'Желаемое время (МСК)',
  timeFilterAny: 'Любое время',
  timeFilterReset: 'Сбросить',
  timeFilterHintEmpty: `Выберите время с ${TIME_FILTER_MIN_TIME} до ${TIME_FILTER_MAX_TIME} (шаг ${TIME_FILTER_STEP_MIN} мин, МСК) — останутся слоты в пределах ±${TIME_FILTER_WINDOW_MIN} мин. «Любое время» показывает всё расписание.`,
  timeFilterHintActive: `Показаны слоты в пределах ±${TIME_FILTER_WINDOW_MIN} мин от выбранного времени.`,
  filterEmpty: `В выбранное время (±${TIME_FILTER_WINDOW_MIN} мин) свободных слотов нет. Выберите другое время или сбросьте фильтр.`,
  planAlt: 'План зала СКЦ Луч 21: 13 щитов',
  planUnavailable: 'Схема зала недоступна — свободное время показано списком.',
  toastSuffix: 'откроется форма записи',
} as const;
