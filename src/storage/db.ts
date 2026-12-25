import Dexie, { type Table } from 'dexie';
import { createDemoCards, SEED_VERSION } from '../data/demoCards';
import type { Card, CardEvaluation, ExportPayload, ReviewLog, StudyTimeStats } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;
const SEED_VERSION_KEY = 'shengyi_seed_version';
const STUDY_TIME_KEY = 'shengyi_study_time_v1';
/** 间隔复习天数阶梯：全对按 1 -> 3 -> 7 -> 14 天递增 */
export const INTERVAL_DAYS = [1, 3, 7, 14] as const;

export function getLocalDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadStudyTime(): StudyTimeStats {
  const today = getLocalDateKey();
  try {
    const raw = localStorage.getItem(STUDY_TIME_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudyTimeStats>;
      const totalSeconds = typeof parsed.totalSeconds === 'number' && parsed.totalSeconds >= 0 ? parsed.totalSeconds : 0;
      const todaySeconds =
        parsed.todayDate === today && typeof parsed.todaySeconds === 'number' && parsed.todaySeconds >= 0
          ? parsed.todaySeconds
          : 0;
      return { totalSeconds, todayDate: today, todaySeconds };
    }
  } catch {
    // ignore storage errors
  }
  return { totalSeconds: 0, todayDate: today, todaySeconds: 0 };
}

export function saveStudyTime(stats: StudyTimeStats): void {
  try {
    localStorage.setItem(STUDY_TIME_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

class RViewDatabase extends Dexie {
  cards!: Table<Card, string>;
  review_logs!: Table<ReviewLog, number>;

  constructor() {
    super('RViewFlashcardDB');
    this.version(1).stores({
      cards: 'id, subject, next_review_at, updated_at',
      review_logs: '++id, card_id, timestamp',
    });
  }
}

export const db = new RViewDatabase();

/**
 * 初始化数据库：
 * - 首次启动直接写入内置题库
 * - 若内置题库版本升级，采用无损合并：保留已有卡片的复习进度（interval_step / next_review_at / created_at）与用户自建卡片，
 *   仅同步更新内置卡片的题目、采分点、标签及新增卡片
 */
export async function ensureSeeded(): Promise<void> {
  const count = await db.cards.count();
  const savedVersion = typeof localStorage !== 'undefined' ? localStorage.getItem(SEED_VERSION_KEY) : null;

  if (count === 0) {
    await db.cards.bulkPut(createDemoCards());
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SEED_VERSION_KEY, SEED_VERSION);
    }
    return;
  }

  if (savedVersion !== SEED_VERSION) {
    const isSameSeries = savedVersion?.startsWith('2026-g8-his-dao-full-');
    await db.transaction('rw', db.cards, async () => {
      if (!isSameSeries) {
        // 旧版早期题库（如旧地理/生物）直接切换为新版完整题库
        await db.cards.clear();
        await db.cards.bulkPut(createDemoCards());
        return;
      }

      const existingCards = await db.cards.toArray();
      const existingById = new Map(existingCards.map((c) => [c.id, c]));
      const now = Date.now();
      const seedCards = createDemoCards(now);

      const mergedSeedCards: Card[] = seedCards.map((seed) => {
        const old = existingById.get(seed.id);
        if (!old) return seed;
        return {
          ...seed,
          interval_step: old.interval_step,
          next_review_at: old.next_review_at,
          created_at: old.created_at,
          updated_at: now,
        };
      });

      await db.cards.bulkPut(mergedSeedCards);
    });
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SEED_VERSION_KEY, SEED_VERSION);
    }
  }
}

export async function getAllCards(): Promise<Card[]> {
  return db.cards.orderBy('next_review_at').toArray();
}

export async function getCardReviewLogs(cardId: string): Promise<ReviewLog[]> {
  return db.review_logs.where('card_id').equals(cardId).reverse().sortBy('timestamp');
}

export async function getAllReviewLogs(): Promise<ReviewLog[]> {
  return db.review_logs.orderBy('timestamp').reverse().toArray();
}

/**
 * 记录一次翻卡复习结果，并更新卡片的间隔复习时间：
 * - 存在漏点或触发雷区词：interval_step 重置为 0，next_review_at 设为 1 天后
 * - 全部命中（含人工修正为 MANUAL_HIT）：按 1 -> 3 -> 7 -> 14 天递增
 */
export async function recordReviewResult(
  card: Card,
  evaluation: CardEvaluation,
  now = Date.now()
): Promise<{ updatedCard: Card; log: ReviewLog }> {
  const missedPointIds = evaluation.point_results
    .filter((p) => p.status === 'MISSED' || p.status === 'TRAP')
    .map((p) => p.point_id);
  const trapTriggered = evaluation.point_results.some((p) => p.status === 'TRAP');
  const isManualOverride = evaluation.point_results.some((p) => p.status === 'MANUAL_HIT');

  const isPerfect = missedPointIds.length === 0 && !trapTriggered;

  let nextStep: number;
  let daysUntilNext: number;

  if (!isPerfect) {
    nextStep = 0;
    daysUntilNext = INTERVAL_DAYS[0];
  } else {
    const currentStep = Math.max(0, Math.min(card.interval_step ?? 0, INTERVAL_DAYS.length - 1));
    daysUntilNext = INTERVAL_DAYS[currentStep];
    nextStep = Math.min(currentStep + 1, INTERVAL_DAYS.length - 1);
  }

  const updatedCard: Card = {
    ...card,
    interval_step: nextStep,
    next_review_at: now + daysUntilNext * DAY_MS,
    updated_at: now,
  };

  const log: ReviewLog = {
    card_id: card.id,
    timestamp: now,
    missed_point_ids: missedPointIds,
    trap_triggered: trapTriggered,
    is_manual_override: isManualOverride,
    raw_transcript: evaluation.raw_transcript,
    score_rate: evaluation.score_rate,
  };

  await db.transaction('rw', db.cards, db.review_logs, async () => {
    await db.cards.put(updatedCard);
    const id = await db.review_logs.add(log);
    log.id = id;
  });

  return { updatedCard, log };
}

/**
 * 导出全部题库与复习日志为 JSON
 */
export async function exportAllData(): Promise<ExportPayload> {
  const [cards, review_logs] = await Promise.all([db.cards.toArray(), db.review_logs.toArray()]);
  return {
    version: 1,
    exported_at: new Date().toISOString(),
    cards,
    review_logs,
    study_time: loadStudyTime(),
  };
}

function normalizeImportedCard(raw: Partial<Card>, idx: number, now: number): Card {
  if (!raw.question || !Array.isArray(raw.scoring_points) || raw.scoring_points.length === 0) {
    throw new Error(`第 ${idx + 1} 张卡片缺少 question 或 scoring_points`);
  }
  return {
    id: raw.id && typeof raw.id === 'string' ? raw.id : `import-${now}-${idx}`,
    subject: raw.subject && typeof raw.subject === 'string' ? raw.subject : '未分类',
    chapter: raw.chapter,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
    question: raw.question,
    scoring_points: raw.scoring_points,
    interval_step: typeof raw.interval_step === 'number' ? raw.interval_step : 0,
    next_review_at: typeof raw.next_review_at === 'number' ? raw.next_review_at : now,
    created_at: typeof raw.created_at === 'number' ? raw.created_at : now,
    updated_at: now,
  };
}

/**
 * 导入 JSON（支持完整备份格式 `{ cards, review_logs }`，也支持纯卡片数组 `Card[]`）
 */
export async function importData(
  jsonText: string,
  mode: 'merge' | 'overwrite'
): Promise<{ cardCount: number; logCount: number }> {
  const parsed: unknown = JSON.parse(jsonText);
  const now = Date.now();

  let rawCards: Partial<Card>[] = [];
  let rawLogs: ReviewLog[] = [];
  let importedStudyTime: StudyTimeStats | undefined;

  if (Array.isArray(parsed)) {
    rawCards = parsed as Partial<Card>[];
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Partial<ExportPayload>;
    if (Array.isArray(obj.cards)) {
      rawCards = obj.cards;
    }
    if (Array.isArray(obj.review_logs)) {
      rawLogs = obj.review_logs;
    }
    if (obj.study_time && typeof obj.study_time.totalSeconds === 'number') {
      importedStudyTime = obj.study_time;
    }
  } else {
    throw new Error('JSON 格式不支持：请提供卡片数组或导出备份文件');
  }

  if (rawCards.length === 0) {
    throw new Error('未在 JSON 中找到有效的卡片数据');
  }

  const cards = rawCards.map((c, idx) => normalizeImportedCard(c, idx, now));

  await db.transaction('rw', db.cards, db.review_logs, async () => {
    if (mode === 'overwrite') {
      await db.cards.clear();
      await db.review_logs.clear();
    }
    await db.cards.bulkPut(cards);
    if (rawLogs.length > 0) {
      const sanitizedLogs = rawLogs.map(({ id: _ignored, ...rest }) => rest);
      await db.review_logs.bulkAdd(sanitizedLogs);
    }
  });

  if (importedStudyTime) {
    if (mode === 'overwrite') {
      saveStudyTime(importedStudyTime);
    } else {
      const current = loadStudyTime();
      saveStudyTime({
        todayDate: current.todayDate,
        todaySeconds: Math.max(current.todaySeconds, importedStudyTime.todayDate === current.todayDate ? importedStudyTime.todaySeconds : 0),
        totalSeconds: Math.max(current.totalSeconds, importedStudyTime.totalSeconds),
      });
    }
  }

  return { cardCount: cards.length, logCount: rawLogs.length };
}

/**
 * 重置为内置 6 道演示题
 */
export async function resetDemoData(): Promise<void> {
  await db.transaction('rw', db.cards, db.review_logs, async () => {
    await db.cards.clear();
    await db.review_logs.clear();
    await db.cards.bulkAdd(createDemoCards());
  });
}
