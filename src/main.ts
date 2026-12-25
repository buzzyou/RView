import './style.css';
import { createDemoCards } from './data/demoCards';
import { launchConfetti, playSoundEffect, type SoundEffectType } from './effects/celebration';
import {
  preloadStageStickers,
  renderStageVisualSvg,
  type StageVisualKind,
} from './effects/stageIcons';
import { evaluateCard, toggleManualOverride } from './engine/matcher';
import {
  ensureSeeded,
  exportAllData,
  getAllCards,
  getAllReviewLogs,
  getLocalDateKey,
  importData,
  INTERVAL_DAYS,
  loadStudyTime,
  recordReviewResult,
  resetDemoData,
  saveStudyTime,
} from './storage/db';
import type {
  Card,
  CardEvaluation,
  EngineOptions,
  ReviewLog,
  StudyTimeStats,
  TrapHighlightSpan,
} from './types';

type FilterMode = 'all' | string;
type GrowthStatusFilter = 'all' | 'water' | 'growing' | 'unstarted' | 'blooming';

type CardEnterAnim =
  | ''
  | 'anim-flip-in-forward'
  | 'anim-flip-in-back'
  | 'anim-card-from-stack'
  | 'anim-card-from-top';

interface AppState {
  cards: Card[];
  logs: ReviewLog[];
  filter: FilterMode;
  chapterFilter: string;
  statusFilter: GrowthStatusFilter;
  tagFilter: string;
  /** 本轮上滑跳过的陌生题 ID 队列（自动排到当前队列末尾） */
  deferredOrder: string[];
  currentIndex: number;
  side: 'front' | 'back';
  enterAnim: CardEnterAnim;
  transcript: string;
  evaluation: CardEvaluation | null;
  options: EngineOptions;
  studyTime: StudyTimeStats;
  soundEnabled: boolean;
  showCover: boolean;
  /** 当前会话连续全对数（用于火苗加热） */
  streakCount: number;
  /** 本次会话中已尝试过、点回正面重背的卡片（用于触发“逆袭开花”彩蛋） */
  retriedCardIds: string[];
  floatingBanner: BackEncouragementView | null;
  showDeckModal: boolean;
  showSettingsModal: boolean;
  showReportModal: boolean;
  toast: { text: string; actionLabel?: string; onAction?: () => void } | null;
}

const SETTINGS_KEY = 'rview_engine_options_v1';
const SOUND_KEY = 'rview_sound_enabled_v1';
const COVER_SEEN_KEY = 'rview_cover_seen_date_v1';
const SUBJECT_ORDER = ['历史', '道法'];
const KEY_POINTS_TAG = '背诵重点';
const KEY_POINTS_FILTER = '__key_points__';

function loadSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    if (raw !== null) return raw === 'true';
  } catch {
    // ignore storage errors
  }
  return true;
}

function saveSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
}

function shouldShowDailyCover(): boolean {
  try {
    return localStorage.getItem(COVER_SEEN_KEY) !== getLocalDateKey();
  } catch {
    return true;
  }
}

function markCoverSeenToday(): void {
  try {
    localStorage.setItem(COVER_SEEN_KEY, getLocalDateKey());
  } catch {
    // ignore storage errors
  }
}

function getSubjectBadgeStyle(subject: string): string {
  switch (subject) {
    case '历史':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case '道法':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function loadOptions(): EngineOptions {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EngineOptions>;
      return { fuzzyLN: Boolean(parsed.fuzzyLN) };
    }
  } catch {
    // ignore storage errors
  }
  return { fuzzyLN: false };
}

function saveOptions(options: EngineOptions): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(options));
  } catch {
    // ignore storage errors
  }
}

const state: AppState = {
  cards: [],
  logs: [],
  filter: 'all',
  chapterFilter: 'all',
  statusFilter: 'all',
  tagFilter: '',
  deferredOrder: [],
  currentIndex: 0,
  side: 'front',
  enterAnim: '',
  transcript: '',
  evaluation: null,
  options: loadOptions(),
  studyTime: loadStudyTime(),
  soundEnabled: loadSoundEnabled(),
  showCover: shouldShowDailyCover(),
  streakCount: 0,
  retriedCardIds: [],
  floatingBanner: null,
  showDeckModal: false,
  showSettingsModal: false,
  showReportModal: false,
  toast: null,
};

const IDLE_TIMEOUT_MS = 2 * 60 * 1000;
let lastActivityAt = Date.now();

function markUserActive(): void {
  lastActivityAt = Date.now();
}

function formatDurationShort(totalSeconds: number): string {
  if (totalSeconds < 60) {
    return `${totalSeconds}秒`;
  }
  const mins = Math.floor(totalSeconds / 60);
  if (mins < 60) {
    return `${mins}分`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}时${remMins}分` : `${hrs}小时`;
}

function formatDurationDetailed(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) return `${hrs}小时${mins}分`;
  if (mins > 0) return `${mins}分${secs}秒`;
  return `${secs}秒`;
}

function startStudyTimer(): void {
  const activityEvents: (keyof WindowEventMap)[] = [
    'pointerdown',
    'keydown',
    'touchstart',
    'click',
  ];
  for (const ev of activityEvents) {
    window.addEventListener(ev, markUserActive, { passive: true });
  }

  let unsavedTicks = 0;
  window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - lastActivityAt > IDLE_TIMEOUT_MS) return;

    const today = getLocalDateKey();
    if (state.studyTime.todayDate !== today) {
      state.studyTime = {
        totalSeconds: state.studyTime.totalSeconds,
        todayDate: today,
        todaySeconds: 0,
      };
    }

    state.studyTime.todaySeconds += 1;
    state.studyTime.totalSeconds += 1;
    unsavedTicks += 1;

    // 直接更新顶栏时长文字，不触发整页重绘，避免打断输入法
    const badge = document.getElementById('study-time-badge');
    if (badge) {
      badge.textContent = `今日 ${formatDurationShort(state.studyTime.todaySeconds)}`;
    }

    // 每 5 秒落盘一次，减少写入频率
    if (unsavedTicks >= 5) {
      saveStudyTime(state.studyTime);
      unsavedTicks = 0;
    }
  }, 1000);

  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveStudyTime(state.studyTime);
    } else {
      markUserActive();
    }
  });

  window.addEventListener('beforeunload', () => {
    saveStudyTime(state.studyTime);
  });
}

let toastTimer: number | null = null;

function showToast(
  msg: string,
  action?: { label: string; onClick: () => void },
  durationMs = 2400
): void {
  state.toast = {
    text: msg,
    actionLabel: action?.label,
    onAction: action?.onClick,
  };
  render();
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    state.toast = null;
    render();
  }, durationMs);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getOrderedSubjects(): string[] {
  const unique = Array.from(new Set(state.cards.map((c) => c.subject)));
  return unique.sort((a, b) => {
    const ia = SUBJECT_ORDER.indexOf(a);
    const ib = SUBJECT_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b, 'zh-CN');
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

function getChaptersForCurrentSubject(): string[] {
  if (state.filter === 'all') return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const c of state.cards) {
    if (c.subject === state.filter && c.chapter && !seen.has(c.chapter)) {
      seen.add(c.chapter);
      list.push(c.chapter);
    }
  }
  return list;
}

/**
 * 判定单张卡片当前的植物成长阶段：
 * - water（💧 及时浇水）：曾全对开花，且已到复习时间（最优先、压力最小）
 * - growing（🌿 长叶中）：已开始练过，但尚未全对开花
 * - unstarted（🌰 还没发芽）：完全没开始练过的新题
 * - blooming（🌸 盛开中）：已全对开花，且仍在记忆稳固期内（暂无需复习）
 */
function getCardGrowthStatus(
  card: Card,
  now = Date.now()
): Exclude<GrowthStatusFilter, 'all'> {
  if (isCardPreviouslyMastered(card)) {
    return card.next_review_at <= now ? 'water' : 'blooming';
  }
  const hasPracticed = state.logs.some((log) => log.card_id === card.id);
  return hasPracticed ? 'growing' : 'unstarted';
}

/** 按学科 / 背诵重点 / 单元 / 标签筛选后的基础范围（不含成长状态筛选） */
function getScopedCards(): Card[] {
  let list = state.cards;

  if (state.filter !== 'all') {
    list = list.filter((c) => c.subject === state.filter);
    if (state.chapterFilter === KEY_POINTS_FILTER) {
      list = list.filter((c) => c.tags?.includes(KEY_POINTS_TAG));
    } else if (state.chapterFilter !== 'all') {
      list = list.filter((c) => c.chapter === state.chapterFilter);
    }
  }

  if (state.tagFilter) {
    list = list.filter((c) => c.tags?.includes(state.tagFilter));
  }

  return list;
}

function getFilteredCards(): Card[] {
  const now = Date.now();
  let list = getScopedCards();

  if (state.statusFilter !== 'all') {
    list = list.filter((c) => getCardGrowthStatus(c, now) === state.statusFilter);
  }

  // 把本轮上滑跳过的陌生题排到当前队列最后（保持跳过顺序）
  if (state.deferredOrder.length > 0) {
    const deferredIndex = new Map(state.deferredOrder.map((id, idx) => [id, idx]));
    const normalCards: Card[] = [];
    const deferredCards: Card[] = [];
    for (const card of list) {
      if (deferredIndex.has(card.id)) {
        deferredCards.push(card);
      } else {
        normalCards.push(card);
      }
    }
    deferredCards.sort((a, b) => (deferredIndex.get(a.id) ?? 0) - (deferredIndex.get(b.id) ?? 0));
    return [...normalCards, ...deferredCards];
  }

  return list;
}

function getCurrentCard(): Card | null {
  const list = getFilteredCards();
  if (list.length === 0) return null;
  if (state.currentIndex >= list.length) {
    state.currentIndex = 0;
  }
  return list[state.currentIndex] ?? null;
}

function formatReviewDue(nextReviewAt: number): { label: string; isDue: boolean } {
  const diff = nextReviewAt - Date.now();
  if (diff <= 0) {
    return { label: '待复习', isDue: true };
  }
  const days = Math.ceil(diff / (24 * 60 * 60 * 1000));
  return { label: `${days}天后`, isDue: false };
}

function renderTranscriptWithTrapWaves(raw: string, spans: TrapHighlightSpan[]): string {
  if (spans.length === 0) {
    return escapeHtml(raw);
  }

  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: TrapHighlightSpan[] = [];
  for (const s of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && s.start < prev.end) {
      if (s.end > prev.end) {
        prev.end = s.end;
      }
      continue;
    }
    merged.push({ ...s });
  }

  let html = '';
  let cursor = 0;
  for (const span of merged) {
    const start = Math.max(cursor, span.start);
    const end = Math.min(raw.length, span.end);
    if (start > cursor) {
      html += escapeHtml(raw.slice(cursor, start));
    }
    if (end > start) {
      html += `<mark class="trap-wave" title="${escapeHtml(span.warning)}">${escapeHtml(
        raw.slice(start, end)
      )}</mark>`;
      cursor = end;
    }
  }
  if (cursor < raw.length) {
    html += escapeHtml(raw.slice(cursor));
  }
  return html;
}

/** 在标准答案文本中标注采分点重点词，帮助快速抓主干并串联整句 */
function renderAnswerWithKeywords(
  text: string,
  anchors: string[][] | undefined,
  variant: 'default' | 'hit' | 'focus'
): string {
  if (!anchors || anchors.length === 0) {
    return escapeHtml(text);
  }

  const rawSpans: Array<{ start: number; end: number }> = [];
  for (const group of anchors) {
    const present = group.filter((kw) => kw.length > 0 && text.includes(kw));
    for (const kw of present) {
      // 同组内若已有更长词出现在答案中，跳过被其包含的短回退词（如「丰富多彩」覆盖「丰富」）
      if (present.some((other) => other !== kw && other.includes(kw))) {
        continue;
      }
      let from = 0;
      while (from < text.length) {
        const idx = text.indexOf(kw, from);
        if (idx === -1) break;
        rawSpans.push({ start: idx, end: idx + kw.length });
        from = idx + kw.length;
      }
    }
  }

  if (rawSpans.length === 0) {
    return escapeHtml(text);
  }

  rawSpans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const span of rawSpans) {
    const prev = merged[merged.length - 1];
    if (prev && span.start < prev.end) {
      if (span.end > prev.end) {
        prev.end = span.end;
      }
      continue;
    }
    merged.push({ ...span });
  }

  const variantClass =
    variant === 'hit'
      ? 'answer-kw-hit'
      : variant === 'focus'
      ? 'answer-kw-focus'
      : 'answer-kw-default';

  let html = '';
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      html += escapeHtml(text.slice(cursor, span.start));
    }
    html += `<mark class="answer-kw ${variantClass}">${escapeHtml(
      text.slice(span.start, span.end)
    )}</mark>`;
    cursor = span.end;
  }
  if (cursor < text.length) {
    html += escapeHtml(text.slice(cursor));
  }
  return html;
}

function getNextIntervalShort(card: Card, evaluation: CardEvaluation): string {
  const hasIssue = evaluation.point_results.some(
    (p) => p.status === 'MISSED' || p.status === 'TRAP'
  );
  if (hasIssue) {
    return '1天后巩固';
  }
  const step = Math.max(0, Math.min(card.interval_step ?? 0, INTERVAL_DAYS.length - 1));
  return `${INTERVAL_DAYS[step]}天后复习`;
}

function renderCardTags(tags?: string[]): string {
  if (!tags || tags.length === 0) return '';
  return `
    <div class="flex items-center gap-1.5 flex-wrap">
      ${tags
        .map((tag) => {
          const isKeyTag = tag === KEY_POINTS_TAG;
          const isActive = state.tagFilter === tag;
          const cls = isKeyTag
            ? isActive
              ? 'bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white font-bold shadow-sm ring-2 ring-[#CBE4A4]'
              : 'bg-gradient-to-r from-[#FFE79E] to-[#FFD56B] text-[#734200] border border-[#F0B429] font-bold shadow-xs hover:brightness-105'
            : isActive
              ? 'bg-[#6CA832] text-white shadow-xs'
              : 'bg-slate-100 text-slate-500 hover:bg-[#F1F8E6] hover:text-[#3F6F19]';
          return `
          <button
            type="button"
            data-tag="${escapeHtml(tag)}"
            class="px-2 py-0.5 rounded-md text-[11px] font-medium transition cursor-pointer ${cls}"
          >
            ${isKeyTag ? '⭐ ' : ''}#${escapeHtml(tag)}
          </button>
        `;
        })
        .join('')}
    </div>
  `;
}

const SEED_ZERO_ENCOURAGEMENTS = [
  '敢开口第一遍就已经赢了！记忆种子已经入土发芽，扫一眼下面关键词，趁热再背一遍就能抽枝长叶~',
  '种下第一颗种子啦！陌生题本来就要先“认个脸”，记住其中 1 个最短的关键词就稳稳起步了。',
  '开口试背是在给大脑埋记忆钩子，比干看书强两倍！趁热再背一遍，小芽立刻长大。',
];

const SEED_PARTIAL_ENCOURAGEMENTS = [
  '已经抓住了核心采分点，小苗长出新叶啦！把淡黄色那块补上就能满分开花~',
  '思路很对！再瞄一眼漏掉的那一小块，离第一次背熟只差临门一脚！',
  '进步肉眼可见！已经记住大半要点，趁热补齐马上开花结果。',
];

const SEED_BLOOM_ENCOURAGEMENTS = [
  '太稳了！全部采分点精准命中，这题从种子正式开花背熟，顺便点燃今日火苗！',
  '满分开花！表达清晰又准确，这颗记忆种子已经稳稳扎根啦！',
  '漂亮！关键得分点一个没漏，给自己盖个小红章，继续保持这个节奏！',
];

const FLAME_ZERO_ENCOURAGEMENTS = [
  '正常遗忘曲线啦！这题以前背熟过，大脑里其实留着底火，扫一眼关键词，趁热再背一遍马上重新烧旺！',
  '忘掉一点点很正常，正好趁现在重新引火！再开口背一遍，比第一次背牢得快得多。',
];

const FLAME_PARTIAL_ENCOURAGEMENTS = [
  '还记得核心思路！给小火苗添把柴，把淡黄色那块补上立刻重新烧旺！',
  '底子还在呢！只差一小块要点没完全想起，瞄一眼再背一遍就能把火苗拉满~',
];

const FLAME_PERFECT_ENCOURAGEMENTS = [
  '复习保温成功！记忆牢度再升一级，考场遇到这题稳稳拿满分！',
  '火力稳稳在线！隔了这么久依然一字不漏，这题已经刻进长期记忆啦！',
  '太丝滑了！复习一遍直接把火苗烧得更旺，继续保持连胜手感！',
];

const PERFECT_STAMPS = ['满分拿下', '一字不差', '考场稳过', '已背熟'];

const COVER_DAILY_QUOTES = [
  '每天开口背几句，知识就会像小芽一样悄悄长大。',
  '先种下第一遍的种子，剩下的交给时间和重复。',
  '不怕第一遍卡壳，敢开口背出声就是最好的开始。',
  '把每个考点种进脑海，慢慢浇灌就会开出满分小红花。',
];

function pickEncouragement(list: string[], seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return list[hash % list.length];
}

/** 判断该题是否曾经完整背熟过（决定走“种子成长”还是“火苗复习”） */
function isCardPreviouslyMastered(card: Card): boolean {
  if ((card.interval_step ?? 0) > 0) return true;
  return state.logs.some(
    (log) => log.card_id === card.id && log.score_rate >= 1 && !log.trap_triggered
  );
}

interface BackEncouragementView {
  mode: 'seed' | 'flame';
  visual: StageVisualKind;
  badgeBg: string;
  seedStageStep?: 1 | 2 | 3;
  iconAnim: string;
  title: string;
  tone: string;
  titleTone: string;
  text: string;
  stamp?: string;
  streakBadge?: string;
  isPerfect: boolean;
  isComeback: boolean;
  isDirectPeek: boolean;
  sound: SoundEffectType;
  confetti?: 'normal' | 'super';
}

function getBackEncouragement(
  card: Card,
  hasTranscript: boolean,
  hitCount: number,
  totalCount: number,
  trapCount: number
): BackEncouragementView {
  const masteredBefore = isCardPreviouslyMastered(card);
  const isPerfect = hitCount === totalCount && trapCount === 0;
  const isComeback = isPerfect && state.retriedCardIds.includes(card.id);
  const seed = `${card.id}-${state.logs.length}-${hitCount}-${state.streakCount}`;
  const trapHint = trapCount > 0 ? ' 🛡️ 顺手排掉一颗考场易混雷，考试不踩坑！' : '';

  // 1. 没开口直接翻卡看答案（未输入口述且未手动标对）
  if (!hasTranscript && hitCount === 0) {
    if (!masteredBefore) {
      return {
        mode: 'seed',
        visual: 'seed',
        badgeBg: 'bg-[#FFFDF7] border-amber-300',
        seedStageStep: 1,
        iconAnim: 'anim-sprout-pop',
        title: '领到一颗「记忆种子」',
        tone: 'bg-amber-50/90 border-2 border-amber-300/90 text-amber-950 shadow-xs',
        titleTone: 'text-amber-800',
        text: '先看一眼标准要点！点下方翻回去开口背出第一遍，就能把这颗种子种进土里发芽~',
        isPerfect: false,
        isComeback: false,
        isDirectPeek: true,
        sound: 'seed',
      };
    }
    return {
      mode: 'flame',
      visual: 'ember',
      badgeBg: 'bg-[#FFFDF7] border-orange-200',
      iconAnim: 'anim-sprout-pop',
      title: '唤醒记忆余温',
      tone: 'bg-orange-50/90 border-2 border-orange-200 text-orange-950 shadow-xs',
      titleTone: 'text-orange-800',
      text: '这题之前已经背熟过啦！正常遗忘曲线而已，扫一眼要点，翻回去开口背一遍马上重新点亮火苗 🔥',
      isPerfect: false,
      isComeback: false,
      isDirectPeek: true,
      sound: 'seed',
    };
  }

  // 2. 全对通关（100% 且无雷区）
  if (isPerfect) {
    const nextStreak = state.streakCount;
    const stamp = pickEncouragement(PERFECT_STAMPS, seed);
    const flameIcons = nextStreak >= 5 ? '🔥🔥🔥' : nextStreak >= 2 ? '🔥🔥' : '🔥';
    const streakBadge =
      nextStreak >= 5
        ? `${flameIcons} ${nextStreak} 连胜 · 火力全开`
        : nextStreak >= 2
        ? `${flameIcons} ${nextStreak} 连胜 · 持续加热`
        : '🔥 今日火苗已点燃';

    if (!masteredBefore) {
      return {
        mode: 'seed',
        visual: 'bloom',
        badgeBg: 'bg-white border-pink-300 shadow-xs',
        seedStageStep: 3,
        iconAnim: 'anim-sprout-pop',
        title: isComeback ? '⚡ 逆袭开花！全对通关！' : '满分开花！这题背熟啦！',
        tone:
          nextStreak >= 5
            ? 'bg-gradient-to-br from-emerald-50 via-pink-50/40 to-amber-50 border-2 border-amber-300 text-emerald-950 streak-glow'
            : 'bg-gradient-to-br from-emerald-50 to-pink-50/45 border-2 border-emerald-300 text-emerald-950 shadow-xs',
        titleTone: 'text-emerald-800',
        text: isComeback
          ? '刚刚还在种种子，转眼就全对开花！趁热再背一遍的效果太棒了！'
          : pickEncouragement(SEED_BLOOM_ENCOURAGEMENTS, seed),
        stamp,
        streakBadge,
        isPerfect: true,
        isComeback,
        isDirectPeek: false,
        sound: isComeback || nextStreak >= 3 ? 'flame' : 'bloom',
        confetti: isComeback || nextStreak >= 3 ? 'super' : 'normal',
      };
    }

    return {
      mode: 'flame',
      visual: nextStreak >= 3 ? 'flame_hot' : 'flame',
      badgeBg: 'bg-white border-orange-300 shadow-xs',
      iconAnim: 'anim-flame-flicker',
      title: isComeback
        ? '⚡ 复热成功！完美拿回！'
        : nextStreak >= 3
        ? `${nextStreak} 连胜！记忆火苗越烧越旺！`
        : '复习加热成功！记忆更牢了！',
      tone:
        nextStreak >= 5
          ? 'bg-gradient-to-br from-orange-50 via-amber-50 to-emerald-50 border-2 border-amber-400 text-amber-950 streak-glow'
          : 'bg-gradient-to-br from-emerald-50 to-amber-50/70 border-2 border-emerald-300 text-emerald-950 shadow-xs',
      titleTone: 'text-emerald-800',
      text: pickEncouragement(FLAME_PERFECT_ENCOURAGEMENTS, seed),
      stamp,
      streakBadge,
      isPerfect: true,
      isComeback,
      isDirectPeek: false,
      sound: 'flame',
      confetti: isComeback || nextStreak >= 3 ? 'super' : 'normal',
    };
  }

  // 3. 开口试背但 0 分
  if (hitCount === 0) {
    if (!masteredBefore) {
      return {
        mode: 'seed',
        visual: 'sprout',
        badgeBg: 'bg-white border-emerald-300',
        seedStageStep: 2,
        iconAnim: 'anim-sprout-pop',
        title: '种子入土发芽啦！',
        tone: 'bg-amber-50 border-2 border-amber-300 text-amber-950 shadow-xs',
        titleTone: 'text-amber-800',
        text: `${pickEncouragement(SEED_ZERO_ENCOURAGEMENTS, seed)}${trapHint}`,
        isPerfect: false,
        isComeback: false,
        isDirectPeek: false,
        sound: 'seed',
      };
    }
    return {
      mode: 'flame',
      visual: 'ember',
      badgeBg: 'bg-white border-orange-300',
      iconAnim: 'anim-sprout-pop',
      title: '余温尚在，重新引火！',
      tone: 'bg-orange-50 border-2 border-orange-300 text-orange-950 shadow-xs',
      titleTone: 'text-orange-800',
      text: `${pickEncouragement(FLAME_ZERO_ENCOURAGEMENTS, seed)}${trapHint}`,
      isPerfect: false,
      isComeback: false,
      isDirectPeek: false,
      sound: 'seed',
    };
  }

  // 4. 部分命中（背出一部分）
  const ratio = totalCount > 0 ? hitCount / totalCount : 0;
  if (!masteredBefore) {
    const isBud = ratio >= 0.6 && trapCount === 0;
    return {
      mode: 'seed',
      visual: isBud ? 'bud' : 'leaf',
      badgeBg: isBud ? 'bg-white border-rose-200' : 'bg-white border-emerald-300',
      seedStageStep: 2,
      iconAnim: 'anim-sprout-pop',
      title: isBud
        ? `含苞待放！已背对 ${hitCount}/${totalCount} 个要点`
        : `抽枝长叶啦！已背对 ${hitCount}/${totalCount} 个要点`,
      tone: 'bg-amber-50 border-2 border-amber-300 text-amber-950 shadow-xs',
      titleTone: 'text-amber-800',
      text: `${pickEncouragement(SEED_PARTIAL_ENCOURAGEMENTS, seed)}${trapHint}`,
      isPerfect: false,
      isComeback: false,
      isDirectPeek: false,
      sound: 'leaf',
    };
  }

  return {
    mode: 'flame',
    visual: 'candle',
    badgeBg: 'bg-white border-orange-300',
    iconAnim: 'anim-flame-flicker',
    title: `给小火苗添把柴！已记起 ${hitCount}/${totalCount} 个要点`,
    tone: 'bg-orange-50 border-2 border-orange-300 text-orange-950 shadow-xs',
    titleTone: 'text-orange-800',
    text: `${pickEncouragement(FLAME_PARTIAL_ENCOURAGEMENTS, seed)}${trapHint}`,
    isPerfect: false,
    isComeback: false,
    isDirectPeek: false,
    sound: 'leaf',
  };
}

let bannerTimer: number | null = null;
let bannerLeaveTimer: number | null = null;

function dismissFloatingBanner(immediate = false): void {
  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  if (bannerLeaveTimer !== null) {
    window.clearTimeout(bannerLeaveTimer);
    bannerLeaveTimer = null;
  }
  if (!state.floatingBanner) return;
  if (immediate) {
    state.floatingBanner = null;
    return;
  }
  const el = document.getElementById('floating-encouragement-banner');
  if (el) {
    el.classList.remove('anim-banner-drop');
    el.classList.add('anim-banner-leave');
    bannerLeaveTimer = window.setTimeout(() => {
      bannerLeaveTimer = null;
      state.floatingBanner = null;
      document.getElementById('floating-encouragement-wrap')?.remove();
    }, 210);
  } else {
    state.floatingBanner = null;
    render();
  }
}

function showFloatingBanner(view: BackEncouragementView, durationMs = 3400): void {
  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  if (bannerLeaveTimer !== null) {
    window.clearTimeout(bannerLeaveTimer);
    bannerLeaveTimer = null;
  }
  state.floatingBanner = view;
  bannerTimer = window.setTimeout(() => {
    dismissFloatingBanner(false);
  }, durationMs);
}

function renderFloatingBanner(): string {
  const b = state.floatingBanner;
  if (!b) return '';

  return `
    <div id="floating-encouragement-wrap" class="fixed top-2 left-1/2 -translate-x-1/2 z-[45] w-[calc(100%-1rem)] max-w-xl md:max-w-2xl pointer-events-none">
      <div
        id="floating-encouragement-banner"
        role="status"
        title="点击可立即收起"
        class="anim-banner-drop pointer-events-auto cursor-pointer relative rounded-3xl px-4 py-3 shadow-xl backdrop-blur-md ${b.tone}"
      >
        ${
          b.stamp
            ? `<div class="anim-stamp-slam pointer-events-none select-none absolute right-3.5 top-2.5 px-2 py-0.5 rounded-lg border-2 border-rose-500/85 text-rose-600 text-[11px] font-black tracking-wider bg-white/90 shadow-xs">
                 ${escapeHtml(b.stamp)}
               </div>`
            : ''
        }
        <div class="flex items-center gap-3">
          <!-- 超大破框手帐贴纸：醒目又立体 -->
          <div class="shrink-0 -ml-1.5 -my-2 flex items-center justify-center ${b.iconAnim}">
            ${renderStageVisualSvg(b.visual)}
          </div>
          <div class="min-w-0 flex-1 space-y-0.5">
            <div class="text-sm sm:text-base font-extrabold leading-snug ${
              b.stamp ? 'pr-16' : ''
            } ${b.titleTone}">
              ${escapeHtml(b.title)}
            </div>
            <p class="text-xs sm:text-[13px] font-medium leading-snug opacity-90 line-clamp-2">
              ${escapeHtml(b.text)}
            </p>
            ${
              b.streakBadge
                ? `<div class="pt-0.5">
                     <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/90 text-orange-700 border border-orange-200">
                       ${escapeHtml(b.streakBadge)}
                     </span>
                   </div>`
                : ''
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

function triggerBackFeedbackEffects(view: BackEncouragementView): void {
  playSoundEffect(view.sound, state.soundEnabled);
  if (view.confetti) {
    launchConfetti(view.confetti);
  }
}

function renderFront(card: Card, listLength: number): string {
  const subjectBadgeColor = getSubjectBadgeStyle(card.subject);
  const isDeferred = state.deferredOrder.includes(card.id);
  const hasDeferred = state.deferredOrder.length > 0;

  return `
    <section id="front-card" class="flashcard-shell ${state.enterAnim} relative bg-white rounded-3xl border border-slate-200/90 flex flex-col justify-between overflow-hidden will-change-transform">
      <!-- 上滑跳过视觉浮层 -->
      <div id="swipe-defer-hint" class="pointer-events-none opacity-0 absolute left-1/2 -translate-x-1/2 bottom-28 z-10 px-3.5 py-1.5 rounded-full bg-amber-500 text-white text-xs font-semibold shadow-md transition-opacity whitespace-nowrap">
        ↑ 松手留到最后
      </div>

      <!-- 卡片顶栏：极简一行 -->
      <div class="px-4 sm:px-6 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="shrink-0 px-2 py-0.5 text-[11px] font-semibold rounded-full border ${subjectBadgeColor}">
            ${escapeHtml(card.subject)}
          </span>
          ${
            isDeferred
              ? `<span class="shrink-0 px-1.5 py-0.5 text-[10px] font-semibold rounded-full bg-amber-100 text-amber-700">留后攻克</span>`
              : ''
          }
          ${
            card.chapter
              ? `<span class="text-xs text-slate-400 truncate">${escapeHtml(card.chapter)}</span>`
              : ''
          }
        </div>
        <div class="shrink-0 flex items-center gap-1 text-xs text-slate-500">
          <button id="btn-prev-card" type="button" aria-label="上一题" class="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-800 transition cursor-pointer">‹</button>
          <span class="font-semibold text-slate-700 tabular-nums min-w-[3.2rem] text-center">${state.currentIndex + 1} / ${listLength}</span>
          <button id="btn-next-card" type="button" aria-label="下一题" class="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-800 transition cursor-pointer">›</button>
        </div>
      </div>

      <!-- 卡片视觉核心：大号题目居中呈现 -->
      <div class="flex-1 px-5 sm:px-8 py-6 sm:py-9 flex flex-col justify-center gap-3.5">
        <h2 class="text-2xl sm:text-3xl md:text-[2rem] font-bold text-slate-900 leading-snug tracking-tight">
          ${escapeHtml(card.question)}
        </h2>
        <div class="flex items-center justify-between gap-2 flex-wrap">
          ${renderCardTags(card.tags)}
          <div class="flex items-center gap-1.5">
            ${
              hasDeferred
                ? `<button id="btn-restore-deferred" type="button" class="text-xs font-semibold text-[#3F6F19] bg-[#F1F8E6] hover:bg-[#E4F2CE] border border-[#CBE4A4] px-2.5 py-1 rounded-full transition cursor-pointer">
                     ↺ 找回跳过 (${state.deferredOrder.length})
                   </button>`
                : ''
            }
            <button id="btn-defer-card" type="button" class="text-[11px] text-slate-400 hover:text-amber-600 px-2 py-0.5 rounded-md hover:bg-amber-50 transition cursor-pointer">
              上滑留后 ↑
            </button>
          </div>
        </div>
      </div>

      <!-- 底部紧凑口述区 + 直接翻卡按钮 -->
      <div class="px-4 sm:px-6 pb-4 sm:pb-6 pt-2 space-y-2.5 bg-slate-50/50 border-t border-slate-100">
        <div class="relative">
          <textarea
            id="transcript-input"
            rows="2"
            placeholder="点此用输入法语音口述，或直接点下方翻卡看答案..."
            class="w-full rounded-2xl border border-slate-200 bg-white focus:border-[#7BB638] focus:ring-3 focus:ring-[#E5F4CE] px-3.5 py-2.5 pr-12 text-sm sm:text-base md:text-lg text-slate-800 leading-relaxed outline-none transition resize-none"
          >${escapeHtml(state.transcript)}</textarea>
          ${
            state.transcript.length > 0
              ? `<button id="btn-clear-text" type="button" class="absolute right-2.5 top-2.5 text-[11px] text-slate-400 hover:text-slate-600 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 transition cursor-pointer">清空</button>`
              : ''
          }
        </div>

        <button
          id="btn-flip-check"
          type="button"
          class="w-full py-3.5 px-6 rounded-2xl font-bold text-base bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white hover:brightness-105 active:scale-[0.99] shadow-md shadow-[#86BE3F]/30 transition cursor-pointer"
        >
          ${state.transcript.trim() ? '翻卡比对答案' : '翻转查看答案'}
        </button>
      </div>
    </section>
  `;
}

function renderBack(card: Card, evaluation: CardEvaluation, listLength: number): string {
  const hasTranscript = evaluation.raw_transcript.trim().length > 0;
  const scorePct = Math.round(evaluation.score_rate * 100);
  const hitCount = evaluation.point_results.filter(
    (p) => p.status === 'HIT' || p.status === 'MANUAL_HIT'
  ).length;
  const totalCount = evaluation.point_results.length;
  const trapCount = evaluation.point_results.filter((p) => p.status === 'TRAP').length;

  const scorePillStyle =
    scorePct === 100
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : 'text-amber-800 bg-amber-50 border-amber-200';

  const scorePillLabel =
    hitCount === 0 && trapCount === 0
      ? `先认个脸 (${hitCount}/${totalCount})`
      : `${scorePct}% (${hitCount}/${totalCount})`;

  const encouragement = getBackEncouragement(card, hasTranscript, hitCount, totalCount, trapCount);
  const totalAnswerChars = evaluation.point_results.reduce((sum, p) => sum + p.text.length, 0);
  const isDenseAnswer = totalCount >= 4 || totalAnswerChars >= 190;
  const answerTextClass = isDenseAnswer
    ? 'text-[15.5px] sm:text-[17px] md:text-[19px] lg:text-[20px] leading-normal md:leading-[1.45]'
    : 'text-[16px] sm:text-[18px] md:text-[21px] lg:text-[22px] leading-relaxed md:leading-[1.55]';
  const pointCardPadding = isDenseAnswer
    ? 'p-2.5 sm:p-3 md:px-4 md:py-2.5'
    : 'p-3 sm:p-3.5 md:px-4 md:py-3';
  const pointsListGap = isDenseAnswer ? 'space-y-2' : 'space-y-2.5';
  const anchorsByPointId = new Map(card.scoring_points.map((sp) => [sp.point_id, sp.anchors]));

  const pointsHtml = evaluation.point_results
    .map((pt, idx) => {
      const pointAnchors = anchorsByPointId.get(pt.point_id);

      // 未输入口述直接翻卡看答案时：中性卡片展示标准采分点，点右侧可一键标记“背对了”
      if (!hasTranscript && pt.status === 'MISSED') {
        return `
          <div class="rounded-2xl border border-slate-200 bg-white ${pointCardPadding} flex items-start justify-between gap-2.5 md:gap-3">
            <div class="space-y-1 flex-1 min-w-0">
              <div class="text-[11px] md:text-xs font-semibold text-slate-400">采分点 ${idx + 1}</div>
              <p class="${answerTextClass} font-medium text-slate-800">${renderAnswerWithKeywords(
                pt.text,
                pointAnchors,
                'default'
              )}</p>
            </div>
            <button
              type="button"
              data-toggle-point="${escapeHtml(pt.point_id)}"
              class="shrink-0 text-[11px] md:text-xs px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 font-medium transition cursor-pointer"
            >
              背对了
            </button>
          </div>
        `;
      }

      if (pt.status === 'HIT') {
        return `
          <div class="rounded-2xl border border-emerald-200 bg-emerald-50/80 ${pointCardPadding}">
            <div class="flex items-center gap-2 mb-1">
              <span class="px-1.5 py-0.5 text-[11px] md:text-xs font-semibold rounded bg-emerald-600 text-white">命中</span>
              <span class="text-[11px] md:text-xs text-emerald-700/80 font-medium">采分点 ${idx + 1}</span>
            </div>
            <p class="${answerTextClass} font-medium text-emerald-950">${renderAnswerWithKeywords(
              pt.text,
              pointAnchors,
              'hit'
            )}</p>
          </div>
        `;
      }

      if (pt.status === 'MANUAL_HIT') {
        return `
          <div class="rounded-2xl border border-teal-200 bg-teal-50/80 ${pointCardPadding} flex items-start justify-between gap-2.5 md:gap-3">
            <div class="space-y-1 flex-1 min-w-0">
              <div class="flex items-center gap-2">
                <span class="px-1.5 py-0.5 text-[11px] md:text-xs font-semibold rounded bg-teal-600 text-white">已掌握</span>
                <span class="text-[11px] md:text-xs text-teal-700/80 font-medium">采分点 ${idx + 1}</span>
              </div>
              <p class="${answerTextClass} font-medium text-teal-950">${renderAnswerWithKeywords(
                pt.text,
                pointAnchors,
                'hit'
              )}</p>
            </div>
            <button
              type="button"
              data-toggle-point="${escapeHtml(pt.point_id)}"
              class="shrink-0 text-[11px] md:text-xs px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg border border-teal-300 text-teal-700 hover:bg-teal-100 transition cursor-pointer"
            >
              撤销
            </button>
          </div>
        `;
      }

      if (pt.status === 'TRAP') {
        return `
          <div class="rounded-2xl border-2 border-orange-300 bg-orange-50/80 ${pointCardPadding} space-y-2">
            <div class="flex items-start justify-between gap-2.5 md:gap-3">
              <div class="space-y-1 flex-1 min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-1.5 py-0.5 text-[11px] md:text-xs font-semibold rounded bg-orange-500 text-white">易混辨析</span>
                  <span class="text-[11px] md:text-xs text-orange-800 font-medium">采分点 ${idx + 1}</span>
                  ${
                    pt.triggered_trap
                      ? `<span class="text-[11px] md:text-xs text-orange-800 bg-orange-100 px-1.5 py-0.5 rounded">刚才说了：${escapeHtml(
                          pt.triggered_trap.word
                        )}</span>`
                      : ''
                  }
                </div>
                <p class="${answerTextClass} font-medium text-slate-900">${renderAnswerWithKeywords(
                  pt.text,
                  pointAnchors,
                  'focus'
                )}</p>
              </div>
              <button
                type="button"
                data-toggle-point="${escapeHtml(pt.point_id)}"
                class="shrink-0 text-[11px] md:text-xs px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg border border-orange-300 bg-white text-orange-700 hover:bg-orange-100 font-medium transition cursor-pointer"
              >
                背对了
              </button>
            </div>
            ${
              pt.triggered_trap
                ? `<div class="rounded-xl bg-amber-50 border border-orange-200 px-3 py-1.5 text-xs md:text-sm text-slate-700 leading-relaxed">
                     <span class="font-bold text-orange-800">小提醒：</span>${escapeHtml(pt.triggered_trap.warning)}
                   </div>`
                : ''
            }
          </div>
        `;
      }

      // MISSED (with transcript) — 淡黄色温和提示，不写“漏背/漏词”，保留关键词提示
      const keywordChips = pt.missing_anchor_groups
        .map((g) => g[0])
        .filter(Boolean)
        .map(
          (kw) =>
            `<span class="inline-block px-1.5 py-0.5 rounded bg-amber-100/90 text-amber-900 font-semibold">${escapeHtml(
              kw
            )}</span>`
        )
        .join(' ');

      return `
        <div class="rounded-2xl border border-amber-200 bg-amber-50/70 ${pointCardPadding} flex items-start justify-between gap-2.5 md:gap-3">
          <div class="space-y-1 flex-1 min-w-0">
            <div class="flex items-center gap-2">
              <span class="px-1.5 py-0.5 text-[11px] md:text-xs font-semibold rounded bg-amber-200/80 text-amber-900">再记一下</span>
              <span class="text-[11px] md:text-xs text-amber-700/80 font-medium">采分点 ${idx + 1}</span>
            </div>
            <p class="${answerTextClass} font-medium text-slate-800">${renderAnswerWithKeywords(
              pt.text,
              pointAnchors,
              'focus'
            )}</p>
            ${
              keywordChips
                ? `<div class="flex items-center gap-1.5 flex-wrap text-xs md:text-sm text-amber-800 pt-0.5">
                     <span>关键词提示：</span>${keywordChips}
                   </div>`
                : ''
            }
          </div>
          <button
            type="button"
            data-toggle-point="${escapeHtml(pt.point_id)}"
            class="shrink-0 text-[11px] md:text-xs px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg border border-amber-300 bg-white text-amber-800 hover:bg-amber-100 font-medium transition cursor-pointer"
          >
            背对了
          </button>
        </div>
      `;
    })
    .join('');

  return `
    <section id="back-card" class="flashcard-shell ${state.enterAnim} bg-white rounded-3xl border border-slate-200/90 flex flex-col overflow-hidden will-change-transform">
      <!-- 背面顶栏：精简题目 + 小号正确率 -->
      <div class="px-4 sm:px-6 py-2.5 sm:py-3 border-b border-slate-100 bg-slate-50/70 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] md:text-xs text-slate-500 truncate">${escapeHtml(card.subject)} · ${state.currentIndex + 1}/${listLength}</span>
          ${
            hasTranscript || hitCount > 0
              ? `<span class="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] md:text-xs font-semibold ${scorePillStyle}">
                   ${scorePillLabel}
                 </span>`
              : `<span class="shrink-0 text-[11px] md:text-xs text-slate-400">标准答案对照</span>`
          }
        </div>
        <h2 class="text-base sm:text-lg md:text-xl font-bold text-slate-900 leading-snug">
          ${escapeHtml(card.question)}
        </h2>
      </div>

      <!-- 仅在有口述文本时展示原文区（节省首屏空间） -->
      ${
        hasTranscript
          ? `<div class="px-4 sm:px-6 py-2 border-b border-slate-100 bg-slate-50/35">
               <p class="text-xs sm:text-sm md:text-base text-slate-500 leading-snug break-words">
                 <span class="text-slate-400 mr-1">口述：</span>${renderTranscriptWithTrapWaves(
                   evaluation.raw_transcript,
                   evaluation.trap_spans
                 )}
               </p>
             </div>`
          : ''
      }

      <!-- 采分点对照区（鼓励改为顶部悬浮弹窗后，这里整屏清爽展示采分点，仅保留一行轻量进度条） -->
      <div class="flex-1 overflow-y-auto px-4 sm:px-6 py-2.5 sm:py-3 ${pointsListGap}">
        <div class="flex items-center justify-between gap-2 flex-wrap px-3 py-1.5 rounded-xl bg-slate-50/90 border border-slate-200/70 text-[11px] md:text-xs">
          ${
            encouragement.seedStageStep
              ? `<div class="inline-flex items-center gap-1 font-bold">
                   <span class="px-1.5 py-0.5 rounded-md ${
                     encouragement.seedStageStep >= 1
                       ? 'bg-amber-100 text-amber-900'
                       : 'text-slate-400'
                   }">🌰 种子</span>
                   <span class="text-slate-300">›</span>
                   <span class="px-1.5 py-0.5 rounded-md ${
                     encouragement.seedStageStep >= 2
                       ? 'bg-emerald-100 text-emerald-900'
                       : 'text-slate-400'
                   }">🌱 小苗</span>
                   <span class="text-slate-300">›</span>
                   <span class="px-1.5 py-0.5 rounded-md ${
                     encouragement.seedStageStep >= 3
                       ? 'bg-pink-100 text-rose-900'
                       : 'text-slate-400'
                   }">🌸 开花</span>
                 </div>`
              : `<span class="font-bold text-orange-700">${escapeHtml(encouragement.title)}</span>`
          }
          ${
            encouragement.streakBadge
              ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold bg-orange-50 text-orange-700 border border-orange-200">
                   ${escapeHtml(encouragement.streakBadge)}
                 </span>`
              : `<span class="text-slate-400 font-medium">${
                  encouragement.isDirectPeek ? '看完要点去开口背一遍吧' : '点击可标记背对了'
                }</span>`
          }
        </div>
        ${pointsHtml}
      </div>

      <!-- 卡片底部固定操作栏 -->
      <div class="px-4 sm:px-6 py-2.5 sm:py-3 border-t border-slate-100 bg-slate-50/70 flex items-center gap-2.5">
        <button
          id="btn-retry-card"
          type="button"
          class="px-4 py-2.5 sm:py-3 rounded-2xl font-semibold text-sm md:text-base transition cursor-pointer shrink-0 ${
            encouragement.isDirectPeek
              ? 'bg-amber-500 text-white hover:bg-amber-600 shadow-xs'
              : 'border border-slate-300 text-slate-700 bg-white hover:bg-slate-50'
          }"
        >
          ${
            encouragement.isDirectPeek
              ? encouragement.mode === 'seed'
                ? '🌰 去种下第一遍'
                : '🔥 去重新点亮'
              : hitCount === totalCount && trapCount === 0
              ? '翻回正面'
              : '趁热再背一遍'
          }
        </button>
        <button
          id="btn-save-next"
          type="button"
          class="flex-1 py-2.5 sm:py-3 px-4 rounded-2xl font-bold text-sm sm:text-base bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white hover:brightness-105 active:scale-[0.99] shadow-md shadow-[#86BE3F]/30 transition cursor-pointer"
        >
          下一题 · ${escapeHtml(getNextIntervalShort(card, evaluation))} →
        </button>
      </div>
    </section>
  `;
}

function renderDeckModal(): string {
  if (!state.showDeckModal) return '';

  const listItems = state.cards
    .map((c, idx) => {
      const due = formatReviewDue(c.next_review_at);
      const badgeStyle = getSubjectBadgeStyle(c.subject);
      return `
        <div class="p-3 rounded-xl border border-slate-200 hover:border-[#CBE4A4] hover:bg-[#F7FBF0] transition flex items-center justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 mb-1 flex-wrap">
              <span class="text-[11px] font-semibold px-1.5 py-0.5 rounded border ${badgeStyle}">${escapeHtml(
                c.subject
              )}</span>
              ${
                c.tags?.[0]
                  ? `<span class="text-[11px] text-slate-500">${escapeHtml(c.tags[0])}</span>`
                  : ''
              }
              <span class="text-[11px] ${due.isDue ? 'text-rose-600 font-medium' : 'text-slate-400'}">${
                due.label
              }</span>
            </div>
            <p class="text-sm font-medium text-slate-800 truncate">${escapeHtml(c.question)}</p>
          </div>
          <button
            type="button"
            data-jump-card="${idx}"
            class="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#F1F8E6] text-[#3F6F19] hover:bg-[#E4F2CE] cursor-pointer"
          >
            练习
          </button>
        </div>
      `;
    })
    .join('');

  return `
    <div id="modal-deck-backdrop" class="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div class="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <div class="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-sm sm:text-base font-bold text-slate-900">题库与备份（${state.cards.length} 题 · ${state.logs.length} 条记录）</h3>
          </div>
          <button id="btn-close-deck" type="button" class="text-xs text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg hover:bg-slate-100 cursor-pointer">关闭</button>
        </div>

        <div class="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center gap-2">
          <button id="btn-export-json" type="button" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#6CA832] text-white hover:bg-[#5A9225] transition cursor-pointer">
            导出 JSON
          </button>
          <label class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition cursor-pointer">
            导入（合并）
            <input id="input-import-merge" type="file" accept=".json,application/json" class="hidden" />
          </label>
          <label class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 transition cursor-pointer">
            导入（覆盖）
            <input id="input-import-overwrite" type="file" accept=".json,application/json" class="hidden" />
          </label>
          <button id="btn-reset-demo" type="button" class="ml-auto px-2.5 py-1.5 rounded-lg text-xs text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer">
            重置题库
          </button>
        </div>

        <div class="p-4 overflow-y-auto space-y-2 flex-1">
          ${listItems || '<p class="text-sm text-slate-400 text-center py-8">题库为空</p>'}
        </div>
      </div>
    </div>
  `;
}

interface SubjectStat {
  subject: string;
  totalCards: number;
  practicedCards: number;
  attempts: number;
  avgScorePct: number | null;
}

interface WeakCardStat {
  card: Card;
  cardIndex: number;
  attempts: number;
  trapCount: number;
  avgScorePct: number;
}

interface ReportStats {
  todayAttempts: number;
  todayAvgPct: number | null;
  totalAttempts: number;
  totalAvgPct: number | null;
  totalTrapTriggers: number;
  subjectStats: SubjectStat[];
  weakCards: WeakCardStat[];
}

function computeReportStats(): ReportStats {
  const todayKey = getLocalDateKey();
  const cardById = new Map<string, { card: Card; index: number }>();
  state.cards.forEach((c, idx) => cardById.set(c.id, { card: c, index: idx }));

  let todayAttempts = 0;
  let todayScoreSum = 0;
  let totalScoreSum = 0;
  let totalTrapTriggers = 0;

  const perCard = new Map<
    string,
    { attempts: number; scoreSum: number; trapCount: number }
  >();
  const perSubject = new Map<
    string,
    { attempts: number; scoreSum: number; cardIds: Set<string> }
  >();

  for (const log of state.logs) {
    const score = typeof log.score_rate === 'number' ? log.score_rate : 0;
    totalScoreSum += score;
    if (log.trap_triggered) totalTrapTriggers += 1;

    const logDate = getLocalDateKey(new Date(log.timestamp));
    if (logDate === todayKey) {
      todayAttempts += 1;
      todayScoreSum += score;
    }

    const prevCard = perCard.get(log.card_id) ?? { attempts: 0, scoreSum: 0, trapCount: 0 };
    prevCard.attempts += 1;
    prevCard.scoreSum += score;
    if (log.trap_triggered) prevCard.trapCount += 1;
    perCard.set(log.card_id, prevCard);

    const cardMeta = cardById.get(log.card_id);
    if (cardMeta) {
      const subj = cardMeta.card.subject;
      const prevSubj = perSubject.get(subj) ?? { attempts: 0, scoreSum: 0, cardIds: new Set<string>() };
      prevSubj.attempts += 1;
      prevSubj.scoreSum += score;
      prevSubj.cardIds.add(log.card_id);
      perSubject.set(subj, prevSubj);
    }
  }

  const subjects = getOrderedSubjects();
  const subjectStats: SubjectStat[] = subjects.map((subject) => {
    const totalCards = state.cards.filter((c) => c.subject === subject).length;
    const agg = perSubject.get(subject);
    return {
      subject,
      totalCards,
      practicedCards: agg ? agg.cardIds.size : 0,
      attempts: agg ? agg.attempts : 0,
      avgScorePct: agg && agg.attempts > 0 ? Math.round((agg.scoreSum / agg.attempts) * 100) : null,
    };
  });

  const weakCards: WeakCardStat[] = [];
  for (const [cardId, agg] of perCard.entries()) {
    const meta = cardById.get(cardId);
    if (!meta) continue;
    const avgScorePct = Math.round((agg.scoreSum / agg.attempts) * 100);
    if (avgScorePct < 100 || agg.trapCount > 0) {
      weakCards.push({
        card: meta.card,
        cardIndex: meta.index,
        attempts: agg.attempts,
        trapCount: agg.trapCount,
        avgScorePct,
      });
    }
  }
  weakCards.sort((a, b) => {
    if (b.trapCount !== a.trapCount) return b.trapCount - a.trapCount;
    if (a.avgScorePct !== b.avgScorePct) return a.avgScorePct - b.avgScorePct;
    return b.attempts - a.attempts;
  });

  return {
    todayAttempts,
    todayAvgPct: todayAttempts > 0 ? Math.round((todayScoreSum / todayAttempts) * 100) : null,
    totalAttempts: state.logs.length,
    totalAvgPct: state.logs.length > 0 ? Math.round((totalScoreSum / state.logs.length) * 100) : null,
    totalTrapTriggers,
    subjectStats,
    weakCards: weakCards.slice(0, 5),
  };
}

function buildShareReportText(stats: ReportStats): string {
  const today = getLocalDateKey();
  const lines: string[] = [
    `【声忆背诵报告 · ${today}】`,
    `今日背诵：${formatDurationDetailed(state.studyTime.todaySeconds)}（完成 ${stats.todayAttempts} 题${
      stats.todayAvgPct !== null ? `，正确率 ${stats.todayAvgPct}%` : ''
    }）`,
    `累计进度：${formatDurationDetailed(state.studyTime.totalSeconds)}（共 ${stats.totalAttempts} 题次${
      stats.totalAvgPct !== null ? `，综合正确率 ${stats.totalAvgPct}%` : ''
    }）`,
  ];

  const subjParts = stats.subjectStats
    .filter((s) => s.attempts > 0)
    .map((s) => `${s.subject} ${s.avgScorePct}%（已练 ${s.practicedCards}/${s.totalCards} 题）`);
  if (subjParts.length > 0) {
    lines.push(`分科表现：${subjParts.join(' ｜ ')}`);
  }

  if (stats.weakCards.length > 0) {
    const weakTitles = stats.weakCards
      .slice(0, 3)
      .map((w, i) => `${i + 1}. [${w.card.subject}] ${w.card.question}（${w.avgScorePct}%）`);
    lines.push(`重点待巩固：\n${weakTitles.join('\n')}`);
  } else if (stats.totalAttempts > 0) {
    lines.push('薄弱题：暂无，目前背过的题目全部掌握！');
  }

  return lines.join('\n');
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function renderReportModal(): string {
  if (!state.showReportModal) return '';

  const stats = computeReportStats();

  const subjectRows = stats.subjectStats
    .map((s) => {
      const pct = s.avgScorePct ?? 0;
      const barColor =
        s.subject === '历史'
          ? 'bg-amber-500'
          : s.subject === '道法'
          ? 'bg-emerald-500'
          : 'bg-indigo-500';
      return `
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded-full border font-semibold ${getSubjectBadgeStyle(s.subject)}">${escapeHtml(
                s.subject
              )}</span>
              <span class="text-slate-500">已背 ${s.practicedCards}/${s.totalCards} 题 · ${s.attempts} 次</span>
            </div>
            <span class="font-bold text-slate-800">${s.avgScorePct !== null ? `${s.avgScorePct}%` : '暂无记录'}</span>
          </div>
          <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full rounded-full ${barColor} transition-all" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  const weakListHtml =
    stats.weakCards.length > 0
      ? stats.weakCards
          .map(
            (w) => `
          <div class="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-2.5">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 mb-0.5 flex-wrap">
                <span class="text-[11px] font-semibold px-1.5 py-0.5 rounded border ${getSubjectBadgeStyle(
                  w.card.subject
                )}">${escapeHtml(w.card.subject)}</span>
                <span class="text-[11px] font-semibold text-rose-600">正确率 ${w.avgScorePct}%</span>
                ${
                  w.trapCount > 0
                    ? `<span class="text-[11px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-medium">踩雷 ${w.trapCount} 次</span>`
                    : ''
                }
              </div>
              <p class="text-xs sm:text-sm font-medium text-slate-800 truncate">${escapeHtml(w.card.question)}</p>
            </div>
            <button
              type="button"
              data-report-jump="${w.cardIndex}"
              class="shrink-0 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-[#6CA832] text-white hover:bg-[#5A9225] transition cursor-pointer"
            >
              去攻克
            </button>
          </div>
        `
          )
          .join('')
      : `<p class="text-xs text-slate-400 text-center py-5">${
          stats.totalAttempts === 0
            ? '完成第一道背诵并点「下一题」后，这里会自动汇总你的薄弱题。'
            : '太棒了，目前练习过的题目均已全部掌握！'
        }</p>`;

  return `
    <div id="modal-report-backdrop" class="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div class="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden">
        <!-- 标题栏 -->
        <div class="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 class="text-base font-bold text-slate-900">学习成果报告</h3>
            <p class="text-[11px] text-slate-400">本地实时统计 · 切后台自动暂停计时</p>
          </div>
          <button id="btn-close-report" type="button" class="text-xs text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg hover:bg-slate-100 cursor-pointer">关闭</button>
        </div>

        <div class="p-4 sm:p-5 overflow-y-auto space-y-5 flex-1">
          <!-- 4 张核心概览指标卡 -->
          <div class="grid grid-cols-2 gap-2.5">
            <div class="rounded-2xl bg-[#FFF6DD] border border-[#F8D98B] p-3.5">
              <div class="text-[11px] text-[#8C5808] font-medium">今日背诵时长</div>
              <div class="text-lg sm:text-xl font-extrabold text-[#573404] mt-0.5 tabular-nums">${formatDurationDetailed(
                state.studyTime.todaySeconds
              )}</div>
            </div>
            <div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5">
              <div class="text-[11px] text-slate-500 font-medium">累计总时长</div>
              <div class="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">${formatDurationDetailed(
                state.studyTime.totalSeconds
              )}</div>
            </div>
            <div class="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5">
              <div class="text-[11px] text-slate-500 font-medium">背诵题次</div>
              <div class="text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                今日 ${stats.todayAttempts} <span class="text-xs font-semibold text-slate-400">/ 累计 ${stats.totalAttempts}</span>
              </div>
            </div>
            <div class="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-3.5">
              <div class="text-[11px] text-emerald-700 font-medium">综合平均正确率</div>
              <div class="text-lg sm:text-xl font-extrabold text-emerald-950 mt-0.5 tabular-nums">
                ${stats.totalAvgPct !== null ? `${stats.totalAvgPct}%` : '—'}
                ${
                  stats.todayAvgPct !== null
                    ? `<span class="text-xs font-semibold text-emerald-600 ml-1">今日 ${stats.todayAvgPct}%</span>`
                    : ''
                }
              </div>
            </div>
          </div>

          <!-- 分学科正确率条 -->
          <div class="space-y-3">
            <h4 class="text-xs font-bold text-slate-700 tracking-wide">分学科正确率</h4>
            <div class="space-y-3">
              ${subjectRows}
            </div>
          </div>

          <!-- 高频易错 / 踩雷薄弱榜 -->
          <div class="space-y-2.5">
            <div class="flex items-center justify-between">
              <h4 class="text-xs font-bold text-slate-700 tracking-wide">薄弱 / 踩雷榜（Top 5）</h4>
              ${
                stats.totalTrapTriggers > 0
                  ? `<span class="text-[11px] text-rose-600 font-medium">累计触发雷区 ${stats.totalTrapTriggers} 次</span>`
                  : ''
              }
            </div>
            <div class="space-y-2">
              ${weakListHtml}
            </div>
          </div>
        </div>

        <!-- 底部一键复制战报 -->
        <div class="px-5 py-3 border-t border-slate-100 bg-slate-50/80 flex items-center justify-end gap-2">
          <button
            id="btn-copy-report"
            type="button"
            class="w-full py-2.5 px-4 rounded-xl text-sm font-bold bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white hover:brightness-105 transition cursor-pointer"
          >
            一键复制今日背诵战报
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderSettingsModal(): string {
  if (!state.showSettingsModal) return '';

  return `
    <div id="modal-settings-backdrop" class="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="text-base font-bold text-slate-900">比对与伴学设置</h3>
          <button id="btn-close-settings" type="button" class="text-xs text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg hover:bg-slate-100 cursor-pointer">关闭</button>
        </div>
        <div class="p-5 space-y-4">
          <label class="flex items-start justify-between gap-4 cursor-pointer">
            <div>
              <div class="text-sm font-semibold text-slate-800">鼓励微音效（撒花 / 盖章 / 发芽轻音）</div>
              <p class="text-xs text-slate-500 mt-0.5">
                默认开启。翻卡发芽、长叶或全对撒花时播放柔和的提示音，随时可静音。
              </p>
            </div>
            <input
              id="toggle-sound-enabled"
              type="checkbox"
              ${state.soundEnabled ? 'checked' : ''}
              class="mt-1 w-5 h-5 accent-[#6CA832] rounded cursor-pointer"
            />
          </label>

          <label class="flex items-start justify-between gap-4 cursor-pointer pt-2 border-t border-slate-100">
            <div>
              <div class="text-sm font-semibold text-slate-800">南方口音容错（l / n 不分）</div>
              <p class="text-xs text-slate-500 mt-0.5">
                默认关闭。开启后会将拼音声母 l 统一映射为 n，避免边鼻音口音导致采分点误杀。
              </p>
            </div>
            <input
              id="toggle-fuzzy-ln"
              type="checkbox"
              ${state.options.fuzzyLN ? 'checked' : ''}
              class="mt-1 w-5 h-5 accent-[#6CA832] rounded cursor-pointer"
            />
          </label>

          <div class="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-600 space-y-1">
            <div class="font-semibold text-slate-700">已默认启用的智能容错：</div>
            <div>• 平翘舌统一（zh/ch/sh → z/c/s）</div>
            <div>• 前后鼻音统一（ang/eng/ing → an/en/in）</div>
            <div>• 口语水词过滤（保留“不、非、无、没有”等否定词）</div>
            <div>• 雷区词口误自纠（先错后改自动解除拦截）</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderJournalCover(): string {
  if (!state.showCover) return '';

  const now = new Date();
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日 · ${weekdays[now.getDay()]}`;
  const dueCount = state.cards.filter((c) => c.next_review_at <= Date.now()).length;
  const masteredCount = state.cards.filter((c) => isCardPreviouslyMastered(c)).length;
  const todayKey = getLocalDateKey(now);
  const todayAttempts = state.logs.filter(
    (log) => getLocalDateKey(new Date(log.timestamp)) === todayKey
  ).length;
  const quote = pickEncouragement(COVER_DAILY_QUOTES, todayKey);

  return `
    <div id="journal-cover-overlay" class="fixed inset-0 z-50 journal-paper flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <div class="relative w-full max-w-md bg-[#FFFDF7] rounded-3xl border-2 border-[#E4D5BE] shadow-xl p-5 sm:p-7 space-y-5">
        <!-- 顶部日期手帐贴纸 -->
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#EDF5EE] text-[#3F7847] border border-[#C6DFC8]">
            🌱 声忆复习手帐
          </span>
          <span class="text-xs font-semibold text-[#8A735C] tabular-nums">${escapeHtml(dateLabel)}</span>
        </div>

        <!-- 手帐风发芽种子封面插画 -->
        <div class="rounded-2xl overflow-hidden border border-[#EAE0CE] bg-[#FDF8EE] shadow-xs">
          <img
            src="./cover-sprout.webp"
            alt="手帐风发芽小种子"
            class="w-full h-auto block"
          />
        </div>

        <!-- 标题与每日打气语 -->
        <div class="text-center space-y-1.5">
          <h2 class="text-xl sm:text-2xl font-extrabold text-[#4A3B32] tracking-tight">
            种下记忆种子，开口背出声
          </h2>
          <p class="text-xs sm:text-sm text-[#7B6552] leading-relaxed">
            ${escapeHtml(quote)}
          </p>
        </div>

        <!-- 3 个轻量手帐状态小贴纸 -->
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl bg-[#FFF6E5] border border-[#F0D9B5] py-2.5 px-2">
            <div class="text-[11px] font-medium text-[#9A6F3A]">待复习</div>
            <div class="text-lg font-extrabold text-[#5E4122] tabular-nums">${dueCount}</div>
          </div>
          <div class="rounded-2xl bg-[#EEF7EF] border border-[#C9E2CC] py-2.5 px-2">
            <div class="text-[11px] font-medium text-[#4A7D51]">已开花</div>
            <div class="text-lg font-extrabold text-[#2F5935] tabular-nums">${masteredCount}</div>
          </div>
          <div class="rounded-2xl bg-[#FFF6DD] border border-[#F8D98B] py-2.5 px-2">
            <div class="text-[11px] font-medium text-[#8C5808]">今日已背</div>
            <div class="text-lg font-extrabold text-[#573404] tabular-nums">${todayAttempts}</div>
          </div>
        </div>

        <!-- 开始背诵主按钮 -->
        <button
          id="btn-enter-study"
          type="button"
          class="w-full py-3.5 px-6 rounded-2xl font-bold text-base bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white hover:brightness-105 active:scale-[0.99] shadow-md shadow-[#86BE3F]/30 transition cursor-pointer"
        >
          ${todayAttempts === 0 ? '🌱 开启今日第一遍背诵' : '🔥 继续今天的背诵'}
        </button>
      </div>
    </div>
  `;
}

function render(): void {
  const app = document.getElementById('app');
  if (!app) return;

  const subjects = getOrderedSubjects();
  const now = Date.now();
  const chapters = getChaptersForCurrentSubject();
  const scopedCards = getScopedCards();
  const filtered = getFilteredCards();
  const currentCard = getCurrentCard();

  const statusCounts = {
    all: scopedCards.length,
    water: 0,
    growing: 0,
    unstarted: 0,
    blooming: 0,
  };
  for (const card of scopedCards) {
    statusCounts[getCardGrowthStatus(card, now)] += 1;
  }

  const filterButtons = [
    { key: 'all', label: `全部 ${state.cards.length}` },
    ...subjects.map((s) => ({
      key: s,
      label: `${s} ${state.cards.filter((c) => c.subject === s).length}`,
    })),
  ]
    .map(
      (f) => `
      <button
        type="button"
        data-filter="${escapeHtml(f.key)}"
        class="shrink-0 px-2.5 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
          state.filter === f.key
            ? 'bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white shadow-sm shadow-[#86BE3F]/30'
            : 'bg-white text-slate-600 border border-slate-200 hover:bg-[#F1F8E6] hover:border-[#CBE4A4] hover:text-[#3F6F19]'
        }"
      >
        ${escapeHtml(f.label)}
      </button>
    `
    )
    .join('');

  const keyPointsCount =
    state.filter !== 'all'
      ? state.cards.filter((c) => c.subject === state.filter && c.tags?.includes(KEY_POINTS_TAG)).length
      : 0;

  const keyPointsPill =
    keyPointsCount > 0
      ? `
      <button
        id="btn-key-points"
        type="button"
        class="shrink-0 px-2.5 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
          state.chapterFilter === KEY_POINTS_FILTER
            ? 'bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white shadow-sm shadow-[#86BE3F]/35 ring-2 ring-[#CBE4A4]/80'
            : 'bg-gradient-to-r from-[#FFE79E] to-[#FFD56B] text-[#734200] border border-[#F0B429] shadow-xs hover:brightness-105'
        }"
      >
        ⭐ 背诵重点 ${keyPointsCount}
      </button>
    `
      : '';

  // 紧凑单行单元下拉选择器，绝不占满手机上半屏
  const chapterSelect =
    chapters.length > 0
      ? `
      <select
        id="select-chapter"
        aria-label="选择单元"
        class="shrink-0 max-w-[165px] sm:max-w-[240px] truncate px-2.5 py-1 rounded-full text-xs font-medium bg-white border border-slate-200 text-slate-700 outline-none focus:border-[#7BB638] cursor-pointer"
      >
        <option value="all" ${state.chapterFilter === 'all' ? 'selected' : ''}>全部单元</option>
        ${
          keyPointsCount > 0
            ? `<option value="${KEY_POINTS_FILTER}" ${
                state.chapterFilter === KEY_POINTS_FILTER ? 'selected' : ''
              }>⭐ 背诵重点（${keyPointsCount}题）</option>`
            : ''
        }
        ${chapters
          .map(
            (ch) =>
              `<option value="${escapeHtml(ch)}" ${state.chapterFilter === ch ? 'selected' : ''}>${escapeHtml(
                ch
              )}</option>`
          )
          .join('')}
      </select>
    `
      : '';

  const activeTagPill = state.tagFilter
    ? `
      <span class="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F1F8E6] text-[#3F6F19] text-[11px] font-semibold border border-[#CBE4A4]">
        #${escapeHtml(state.tagFilter)}
        <button id="btn-clear-tag" type="button" class="hover:text-[#1B3B36] cursor-pointer">×</button>
      </span>
    `
    : '';

  const statusPills = (
    [
      {
        key: 'all' as const,
        label: `全部 ${statusCounts.all}`,
        idleClass: 'bg-white text-slate-600 border-slate-200 hover:bg-[#F1F8E6] hover:border-[#CBE4A4] hover:text-[#3F6F19]',
        emptyIdleClass: 'bg-white text-slate-400 border-slate-200',
      },
      {
        key: 'water' as const,
        label: `💧 及时浇水 ${statusCounts.water}`,
        idleClass: 'bg-[#EAF6FF] text-[#1D5E8A] border-[#B6DCF7] hover:bg-[#DCEFFE]',
        emptyIdleClass: 'bg-white/80 text-slate-400 border-slate-200/80 hover:bg-slate-50',
      },
      {
        key: 'growing' as const,
        label: `🌿 长叶中 ${statusCounts.growing}`,
        idleClass: 'bg-[#F1F8E6] text-[#3F6F19] border-[#CBE4A4] hover:bg-[#E5F2D2]',
        emptyIdleClass: 'bg-white/80 text-slate-400 border-slate-200/80 hover:bg-slate-50',
      },
      {
        key: 'unstarted' as const,
        label: `🌰 还没发芽 ${statusCounts.unstarted}`,
        idleClass: 'bg-[#FAF5EB] text-[#7A5B32] border-[#E6D6BC] hover:bg-[#F4EBD9]',
        emptyIdleClass: 'bg-white/80 text-slate-400 border-slate-200/80 hover:bg-slate-50',
      },
      {
        key: 'blooming' as const,
        label: `🌸 盛开中 ${statusCounts.blooming}`,
        idleClass: 'bg-[#FFF6DD] text-[#8C5808] border-[#F8D98B] hover:bg-[#FDECB8]',
        emptyIdleClass: 'bg-white/80 text-slate-400 border-slate-200/80 hover:bg-slate-50',
      },
    ] as const
  )
    .map((item) => {
      const isActive = state.statusFilter === item.key;
      const count = statusCounts[item.key];
      const cls = isActive
        ? 'bg-gradient-to-r from-[#86BE3F] to-[#5E9E2A] text-white border-transparent shadow-xs'
        : count > 0
          ? item.idleClass
          : item.emptyIdleClass;
      return `
      <button
        type="button"
        data-status-filter="${item.key}"
        class="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${cls}"
      >
        ${escapeHtml(item.label)}
      </button>
    `;
    })
    .join('');

  let mainContent = '';
  if (!currentCard) {
    const emptyStateMap: Record<
      GrowthStatusFilter,
      { title: string; desc: string; btnLabel: string }
    > = {
      all: {
        title: '当前筛选下没有匹配卡片',
        desc: '可以清除筛选或切换到「全部」继续练习。',
        btnLabel: '查看全部题目',
      },
      water: {
        title: '💧 今天的花儿都浇好水啦！',
        desc: '已开花的题都还在稳固期，可以去「🌿 长叶中」收尾，或在「🌰 还没发芽」里新种几颗种子～',
        btnLabel: '查看当前全部状态',
      },
      growing: {
        title: '🌿 暂时没有长叶中的半熟题啦',
        desc: '太棒了！可以去「🌰 还没发芽」开启新题，或者去「💧 及时浇水」巩固熟题。',
        btnLabel: '查看当前全部状态',
      },
      unstarted: {
        title: '🎉 这里的种子全都发芽啦！',
        desc: '当前范围里的每一道题你都已经开启过了，继续浇水冲刺全部盛开吧！',
        btnLabel: '查看当前全部状态',
      },
      blooming: {
        title: '🌸 还没有盛开中的小红花',
        desc: '完整背对一道题就能开出第一朵小红花，挑一题试试看吧！',
        btnLabel: '查看当前全部状态',
      },
    };
    const empty = emptyStateMap[state.statusFilter];
    mainContent = `
      <div class="flashcard-shell bg-white rounded-3xl border border-slate-200 p-8 flex flex-col items-center justify-center text-center space-y-3">
        <h2 class="text-lg font-bold text-slate-800">${escapeHtml(empty.title)}</h2>
        <p class="text-sm text-slate-500 max-w-xs">${escapeHtml(empty.desc)}</p>
        <button id="btn-show-all" type="button" class="mt-2 px-4 py-2 rounded-xl bg-[#6CA832] text-white text-sm font-semibold hover:bg-[#5A9225] cursor-pointer">
          ${escapeHtml(empty.btnLabel)}
        </button>
      </div>
    `;
  } else if (state.side === 'front' || !state.evaluation) {
    mainContent = renderFront(currentCard, filtered.length);
  } else {
    mainContent = renderBack(currentCard, state.evaluation, filtered.length);
  }

  app.innerHTML = `
    <div class="h-dvh flex flex-col overflow-hidden bg-slate-100/70">
      <!-- 紧凑顶栏（44px） -->
      <header class="shrink-0 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div class="max-w-2xl md:max-w-3xl lg:max-w-4xl mx-auto px-3.5 sm:px-5 h-11 flex items-center justify-between gap-2">
          <button
            id="btn-open-cover"
            type="button"
            title="查看今日复习手帐封面"
            class="flex items-center gap-2 hover:opacity-85 transition cursor-pointer"
          >
            <img src="./icon-sprout.webp" alt="声忆发芽种子" class="w-7 h-7 rounded-lg border border-amber-200/80 object-cover" />
            <h1 class="text-sm font-bold text-slate-900 tracking-wide">声忆</h1>
          </button>

          <div class="flex items-center gap-1.5">
            ${
              state.streakCount > 0
                ? `<span
                     title="当前连续全对火苗"
                     class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-50 text-orange-700 border border-orange-200 tabular-nums"
                   >
                     <span class="anim-flame-flicker">🔥</span>${state.streakCount}
                   </span>`
                : ''
            }
            <button
              id="study-time-badge"
              type="button"
              title="点击查看累计背诵时长"
              class="px-2 py-1 rounded-full text-[11px] font-semibold bg-[#FFF6DD] text-[#8C5808] border border-[#F8D98B] hover:bg-[#FDECB8] transition cursor-pointer tabular-nums"
            >
              今日 ${formatDurationShort(state.studyTime.todaySeconds)}
            </button>
            <button
              id="btn-open-deck"
              type="button"
              class="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              题库
            </button>
            <button
              id="btn-open-settings"
              type="button"
              class="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              设置
            </button>
          </div>
        </div>
      </header>

      <!-- 紧凑双行筛选条：上行选范围（学科/重点/单元），下行选成长阶段（及时浇水/长叶中/还没发芽/盛开中） -->
      <div class="shrink-0 max-w-2xl md:max-w-3xl lg:max-w-4xl w-full mx-auto px-3.5 sm:px-5 pt-2 pb-1.5 space-y-1.5">
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          ${filterButtons}
          ${keyPointsPill}
          ${chapterSelect}
          ${activeTagPill}
        </div>
        <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          ${statusPills}
        </div>
      </div>

      <!-- 主闪卡舞台：填满剩余视口高度，一屏看全不下拉，带实体卡叠层次 -->
      <main class="flex-1 min-h-0 max-w-2xl md:max-w-3xl lg:max-w-4xl w-full mx-auto px-3.5 sm:px-5 pb-5 sm:pb-6 pt-1 flex flex-col">
        <div class="card-stage flex-1 min-h-0 flex flex-col">
          ${mainContent}
        </div>
      </main>
    </div>

    ${renderFloatingBanner()}
    ${renderJournalCover()}
    ${renderDeckModal()}
    ${renderSettingsModal()}
    ${renderReportModal()}

    ${
      state.toast
        ? `<div class="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-2xl bg-slate-900/95 text-white text-xs font-medium shadow-lg flex items-center gap-3 whitespace-nowrap">
             <span>${escapeHtml(state.toast.text)}</span>
             ${
               state.toast.actionLabel
                 ? `<button id="btn-toast-action" type="button" class="px-2.5 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-bold hover:bg-amber-300 transition cursor-pointer">${escapeHtml(
                     state.toast.actionLabel
                   )}</button>`
                 : ''
             }
           </div>`
        : ''
    }
  `;

  state.enterAnim = '';
  bindEvents();
}

let isAnimatingTransition = false;

function animateFlipOut(
  elementId: string,
  direction: 'forward' | 'back',
  onComplete: () => void
): void {
  if (isAnimatingTransition) return;
  const el = document.getElementById(elementId);
  if (!el) {
    onComplete();
    return;
  }
  isAnimatingTransition = true;
  el.style.transition = 'transform 135ms ease-in, opacity 135ms ease-in';
  const deg = direction === 'forward' ? -88 : 88;
  el.style.transform = `rotateY(${deg}deg) scale(0.96)`;
  el.style.opacity = '0.55';
  window.setTimeout(() => {
    isAnimatingTransition = false;
    onComplete();
  }, 135);
}

function animateCardFlyOut(
  cardEl: HTMLElement | null,
  direction: 'up' | 'down',
  onComplete: () => void
): void {
  if (isAnimatingTransition) return;
  if (!cardEl) {
    onComplete();
    return;
  }
  isAnimatingTransition = true;
  if (direction === 'up') {
    cardEl.style.transition = 'transform 200ms cubic-bezier(0.32, 0, 0.67, 0), opacity 200ms ease-in';
    cardEl.style.transform = 'translateY(-115%) scale(0.92) rotate(-2.5deg)';
    cardEl.style.opacity = '0';
  } else {
    cardEl.style.transition = 'transform 165ms ease-in, opacity 165ms ease-in';
    cardEl.style.transform = 'translateY(80px) scale(0.94)';
    cardEl.style.opacity = '0.15';
  }
  window.setTimeout(() => {
    isAnimatingTransition = false;
    onComplete();
  }, direction === 'up' ? 200 : 165);
}

function resetCardInput(): void {
  dismissFloatingBanner(true);
  state.side = 'front';
  state.transcript = '';
  state.evaluation = null;
}

function deferCurrentCard(): void {
  const list = getFilteredCards();
  const card = getCurrentCard();
  if (!card || list.length <= 1) {
    showToast('当前队列仅剩这一题啦');
    return;
  }

  // 把当前卡片移到 deferredOrder 队尾（若已在队列中则移至最后）
  state.deferredOrder = state.deferredOrder.filter((id) => id !== card.id);
  state.deferredOrder.push(card.id);

  // currentIndex 保持原地即可指向原本的下一张卡片；若原本就是最后一张则回卷到 0
  if (state.currentIndex >= list.length - 1) {
    state.currentIndex = 0;
  }
  resetCardInput();
  state.enterAnim = 'anim-card-from-stack';
  showToast(
    `已留到最后（待攻克 ${state.deferredOrder.length} 题）`,
    {
      label: '撤回',
      onClick: () => {
        animateCardFlyOut(document.getElementById('front-card'), 'down', () =>
          restoreLastDeferredCard()
        );
      },
    },
    4000
  );
}

function restoreLastDeferredCard(): void {
  const listBefore = getFilteredCards();
  if (listBefore.length === 0) return;

  // 优先找回当前筛选范围内最近一次上滑跳过的题
  const visibleIds = new Set(listBefore.map((c) => c.id));
  let restoredId: string | null = null;
  for (let i = state.deferredOrder.length - 1; i >= 0; i--) {
    if (visibleIds.has(state.deferredOrder[i])) {
      restoredId = state.deferredOrder[i];
      state.deferredOrder.splice(i, 1);
      break;
    }
  }

  if (restoredId) {
    const listAfter = getFilteredCards();
    const targetIdx = listAfter.findIndex((c) => c.id === restoredId);
    if (targetIdx !== -1) {
      state.currentIndex = targetIdx;
    }
    resetCardInput();
    state.enterAnim = 'anim-card-from-top';
    showToast('已找回刚才跳过的题');
    return;
  }

  // 若本轮尚未跳过任何题，下滑平滑回到上一题
  state.currentIndex = (state.currentIndex - 1 + listBefore.length) % listBefore.length;
  resetCardInput();
  state.enterAnim = 'anim-card-from-top';
  showToast('已回到上一题');
}

function bindSwipeToDefer(): void {
  const cardEl = document.getElementById('front-card');
  if (!cardEl) return;

  const deferHintEl = document.getElementById('swipe-defer-hint');
  let startX = 0;
  let startY = 0;
  let isTracking = false;
  let isVerticalUp = false;
  let deltaY = 0;

  cardEl.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      // 不干扰输入框文本滚动/光标拖动与按钮点击
      if (target && (target.tagName === 'TEXTAREA' || target.closest('button'))) {
        return;
      }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      deltaY = 0;
      isTracking = true;
      isVerticalUp = false;
      cardEl.style.transition = 'none';
    },
    { passive: true }
  );

  cardEl.addEventListener(
    'touchmove',
    (e) => {
      if (!isTracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      // 仅响应向上滑动，不拦截向下滑动，彻底避免与手机浏览器下拉刷新冲突
      if (!isVerticalUp) {
        if (dy < -12 && Math.abs(dy) > Math.abs(dx) * 1.2) {
          isVerticalUp = true;
        } else if (Math.abs(dx) > 12 || dy > 10) {
          isTracking = false;
          return;
        } else {
          return;
        }
      }

      if (dy < 0) {
        e.preventDefault();
        deltaY = Math.max(-160, dy);
        const progress = Math.abs(deltaY) / 160;
        const scale = (1 - progress * 0.035).toFixed(3);
        const tiltX = (-(deltaY / 160) * 6).toFixed(2);
        const rotZ = ((deltaY / 160) * 1.6).toFixed(2);
        cardEl.style.transform = `translateY(${deltaY}px) rotateX(${tiltX}deg) rotate(${rotZ}deg) scale(${scale})`;
        cardEl.style.opacity = String(Math.max(0.72, 1 - progress * 0.28));

        if (deferHintEl) {
          deferHintEl.style.opacity = deltaY < -38 ? '1' : '0';
        }
      }
    },
    { passive: false }
  );

  const finishSwipe = () => {
    if (!isTracking) return;
    isTracking = false;
    if (isVerticalUp && deltaY <= -58) {
      animateCardFlyOut(cardEl, 'up', () => deferCurrentCard());
      return;
    }
    cardEl.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease';
    cardEl.style.transform = '';
    cardEl.style.opacity = '';
    if (deferHintEl) deferHintEl.style.opacity = '0';
  };

  cardEl.addEventListener('touchend', finishSwipe, { passive: true });
  cardEl.addEventListener('touchcancel', finishSwipe, { passive: true });
}

function bindEvents(): void {
  // 点击顶部悬浮鼓励弹窗可立即收起
  document.getElementById('floating-encouragement-banner')?.addEventListener('click', () => {
    dismissFloatingBanner(false);
  });

  // 手帐封面：开始背诵 / 顶栏小鸟随时重开封面
  document.getElementById('btn-enter-study')?.addEventListener('click', () => {
    markCoverSeenToday();
    state.showCover = false;
    playSoundEffect('seed', state.soundEnabled);
    render();
  });
  document.getElementById('btn-open-cover')?.addEventListener('click', () => {
    state.showCover = true;
    render();
  });

  // Toast 内嵌快捷操作（如「撤回」）
  document.getElementById('btn-toast-action')?.addEventListener('click', () => {
    const fn = state.toast?.onAction;
    state.toast = null;
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    fn?.();
  });

  // 点击背诵时长徽章打开学习成果报告弹窗
  document.getElementById('study-time-badge')?.addEventListener('click', () => {
    state.showReportModal = true;
    render();
  });

  // 关闭报告弹窗
  document.getElementById('btn-close-report')?.addEventListener('click', () => {
    state.showReportModal = false;
    render();
  });
  document.getElementById('modal-report-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      state.showReportModal = false;
      render();
    }
  });

  // 报告薄弱题「去攻克」跳转
  document.querySelectorAll<HTMLButtonElement>('[data-report-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.reportJump);
      if (!Number.isNaN(idx)) {
        state.filter = 'all';
        state.chapterFilter = 'all';
        state.tagFilter = '';
        state.currentIndex = idx;
        state.showReportModal = false;
        resetCardInput();
        render();
      }
    });
  });

  // 一键复制今日战报
  document.getElementById('btn-copy-report')?.addEventListener('click', async () => {
    const text = buildShareReportText(computeReportStats());
    const ok = await copyTextSafely(text);
    showToast(ok ? '已复制今日背诵战报，可直接粘贴分享' : '复制失败，请手动截图分享');
  });

  // 上滑跳过 + 下滑找回手势与按钮
  bindSwipeToDefer();
  document.getElementById('btn-defer-card')?.addEventListener('click', () => {
    animateCardFlyOut(document.getElementById('front-card'), 'up', () => deferCurrentCard());
  });
  document.getElementById('btn-restore-deferred')?.addEventListener('click', () => {
    animateCardFlyOut(document.getElementById('front-card'), 'down', () => restoreLastDeferredCard());
  });
  // 学科筛选切换
  document.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.filter ?? 'all';
      if (next !== state.filter) {
        state.filter = next;
        state.chapterFilter = 'all';
        state.tagFilter = '';
        state.currentIndex = 0;
        resetCardInput();
        render();
      }
    });
  });

  // 成长阶段筛选切换（及时浇水 / 长叶中 / 还没发芽 / 盛开中）
  document.querySelectorAll<HTMLButtonElement>('[data-status-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = (btn.dataset.statusFilter ?? 'all') as GrowthStatusFilter;
      if (next !== state.statusFilter) {
        state.statusFilter = next;
        state.currentIndex = 0;
        resetCardInput();
        render();
      }
    });
  });

  // 历史/学科内「⭐ 背诵重点」一键切换
  document.getElementById('btn-key-points')?.addEventListener('click', () => {
    state.chapterFilter = state.chapterFilter === KEY_POINTS_FILTER ? 'all' : KEY_POINTS_FILTER;
    state.currentIndex = 0;
    resetCardInput();
    render();
  });

  // 单元下拉筛选切换
  const chapterSelect = document.getElementById('select-chapter') as HTMLSelectElement | null;
  chapterSelect?.addEventListener('change', () => {
    state.chapterFilter = chapterSelect.value;
    state.currentIndex = 0;
    resetCardInput();
    render();
  });

  // 标签筛选点击
  document.querySelectorAll<HTMLButtonElement>('[data-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.tag ?? '';
      state.tagFilter = state.tagFilter === tag ? '' : tag;
      state.currentIndex = 0;
      resetCardInput();
      render();
    });
  });

  document.getElementById('btn-clear-tag')?.addEventListener('click', () => {
    state.tagFilter = '';
    state.currentIndex = 0;
    resetCardInput();
    render();
  });

  // 空状态切换全部：若处于某个成长阶段筛选，优先仅清除成长阶段筛选以保留当前学科/重点范围
  document.getElementById('btn-show-all')?.addEventListener('click', () => {
    if (state.statusFilter !== 'all') {
      state.statusFilter = 'all';
    } else {
      state.filter = 'all';
      state.chapterFilter = 'all';
      state.tagFilter = '';
    }
    state.currentIndex = 0;
    resetCardInput();
    render();
  });

  // 文本框输入（输入法语音 / 手动编辑）
  const textarea = document.getElementById('transcript-input') as HTMLTextAreaElement | null;
  textarea?.addEventListener('input', () => {
    const hadText = state.transcript.trim().length > 0;
    state.transcript = textarea.value;
    const hasText = state.transcript.trim().length > 0;
    if (hadText !== hasText) {
      const btn = document.getElementById('btn-flip-check');
      if (btn) {
        btn.textContent = hasText ? '翻卡比对答案' : '翻转查看答案';
      }
      // 动态显示/隐藏清空按钮
      const clearBtn = document.getElementById('btn-clear-text');
      if (hasText && !clearBtn) {
        render();
        const el = document.getElementById('transcript-input') as HTMLTextAreaElement | null;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      }
    }
  });

  // 清空文本
  document.getElementById('btn-clear-text')?.addEventListener('click', () => {
    state.transcript = '';
    render();
    (document.getElementById('transcript-input') as HTMLTextAreaElement | null)?.focus();
  });

  // 翻卡核对（3D 实体翻转 + 种子/火苗鼓励动效与微音效）
  document.getElementById('btn-flip-check')?.addEventListener('click', () => {
    const card = getCurrentCard();
    if (!card) return;
    animateFlipOut('front-card', 'forward', () => {
      const evalRes = evaluateCard(state.transcript, card, state.options);
      state.evaluation = evalRes;
      state.side = 'back';
      state.enterAnim = 'anim-flip-in-forward';

      const hasTranscript = evalRes.raw_transcript.trim().length > 0;
      const hitCount = evalRes.point_results.filter(
        (p) => p.status === 'HIT' || p.status === 'MANUAL_HIT'
      ).length;
      const totalCount = evalRes.point_results.length;
      const trapCount = evalRes.point_results.filter((p) => p.status === 'TRAP').length;
      const isPerfect = hitCount === totalCount && trapCount === 0;

      if (isPerfect) {
        state.streakCount += 1;
      } else if (hasTranscript) {
        // 中途未全对时静默收起火苗，不给挫败提示
        state.streakCount = 0;
      }

      const feedback = getBackEncouragement(card, hasTranscript, hitCount, totalCount, trapCount);
      showFloatingBanner(feedback);
      render();
      triggerBackFeedbackEffects(feedback);
    });
  });

  // 上一题 / 下一题
  document.getElementById('btn-prev-card')?.addEventListener('click', () => {
    const list = getFilteredCards();
    if (list.length === 0) return;
    animateCardFlyOut(document.getElementById('front-card'), 'down', () => {
      state.currentIndex = (state.currentIndex - 1 + list.length) % list.length;
      resetCardInput();
      state.enterAnim = 'anim-card-from-top';
      render();
    });
  });

  document.getElementById('btn-next-card')?.addEventListener('click', () => {
    const list = getFilteredCards();
    if (list.length === 0) return;
    animateCardFlyOut(document.getElementById('front-card'), 'up', () => {
      state.currentIndex = (state.currentIndex + 1) % list.length;
      resetCardInput();
      state.enterAnim = 'anim-card-from-stack';
      render();
    });
  });

  // 人工修正（防误杀）：每次点「背对了」产生进步（长小苗/长叶/满分开花）都弹出鼓励
  document.querySelectorAll<HTMLButtonElement>('[data-toggle-point]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pointId = btn.dataset.togglePoint;
      const card = getCurrentCard();
      if (!pointId || !state.evaluation || !card) return;

      const prevHitCount = state.evaluation.point_results.filter(
        (p) => p.status === 'HIT' || p.status === 'MANUAL_HIT'
      ).length;
      const wasPerfect = state.evaluation.point_results.every(
        (p) => p.status === 'HIT' || p.status === 'MANUAL_HIT'
      );

      const nextEval = toggleManualOverride(state.evaluation, pointId);
      state.evaluation = nextEval;

      const hitCount = nextEval.point_results.filter(
        (p) => p.status === 'HIT' || p.status === 'MANUAL_HIT'
      ).length;
      const totalCount = nextEval.point_results.length;
      const trapCount = nextEval.point_results.filter((p) => p.status === 'TRAP').length;
      const isNowPerfect = hitCount === totalCount && trapCount === 0;

      if (!wasPerfect && isNowPerfect) {
        state.streakCount += 1;
      }

      if (hitCount > prevHitCount) {
        const feedback = getBackEncouragement(
          card,
          nextEval.raw_transcript.trim().length > 0,
          hitCount,
          totalCount,
          trapCount
        );
        showFloatingBanner(feedback);
        render();
        triggerBackFeedbackEffects(feedback);
        return;
      }
      render();
    });
  });

  // 翻回正面（3D 实体回翻；记录重背状态以支持“逆袭开花”彩蛋）
  document.getElementById('btn-retry-card')?.addEventListener('click', () => {
    const card = getCurrentCard();
    const shouldFocusInput =
      state.evaluation !== null && state.evaluation.raw_transcript.trim().length === 0;
    if (card && !state.retriedCardIds.includes(card.id)) {
      state.retriedCardIds.push(card.id);
    }
    animateFlipOut('back-card', 'back', () => {
      resetCardInput();
      state.enterAnim = 'anim-flip-in-back';
      render();
      if (shouldFocusInput) {
        (document.getElementById('transcript-input') as HTMLTextAreaElement | null)?.focus();
      }
    });
  });

  // 保存复习记录并下一题
  document.getElementById('btn-save-next')?.addEventListener('click', async () => {
    const card = getCurrentCard();
    if (!card || !state.evaluation) return;

    await recordReviewResult(card, state.evaluation);
    // 若该题之前被跳过留到最后，完成一次复习后移出待攻克队列
    state.deferredOrder = state.deferredOrder.filter((id) => id !== card.id);
    state.retriedCardIds = state.retriedCardIds.filter((id) => id !== card.id);
    await refreshFromDb();

    animateCardFlyOut(document.getElementById('back-card'), 'up', () => {
      const list = getFilteredCards();
      if (list.length > 0) {
        state.currentIndex = (state.currentIndex + 1) % list.length;
      } else {
        state.currentIndex = 0;
      }
      resetCardInput();
      state.enterAnim = 'anim-card-from-stack';
      showToast('已记录并切至下一题');
    });
  });

  // 打开/关闭题库弹窗
  document.getElementById('btn-open-deck')?.addEventListener('click', () => {
    state.showDeckModal = true;
    render();
  });
  document.getElementById('btn-close-deck')?.addEventListener('click', () => {
    state.showDeckModal = false;
    render();
  });
  document.getElementById('modal-deck-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      state.showDeckModal = false;
      render();
    }
  });

  // 从题库列表跳转卡片
  document.querySelectorAll<HTMLButtonElement>('[data-jump-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.jumpCard);
      if (!Number.isNaN(idx)) {
        state.filter = 'all';
        state.chapterFilter = 'all';
        state.tagFilter = '';
        state.currentIndex = idx;
        state.showDeckModal = false;
        resetCardInput();
        render();
      }
    });
  });

  // 导出 JSON
  document.getElementById('btn-export-json')?.addEventListener('click', async () => {
    const payload = await exportAllData();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shengyi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出全部题库与复习日志');
  });

  // 导入 JSON（合并 / 覆盖）
  const bindImport = (inputId: string, mode: 'merge' | 'overwrite') => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    input?.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = await importData(text, mode);
        await refreshFromDb();
        state.filter = 'all';
        state.chapterFilter = 'all';
        state.tagFilter = '';
        state.currentIndex = 0;
        state.showDeckModal = false;
        resetCardInput();
        showToast(
          `${mode === 'overwrite' ? '覆盖' : '合并'}导入成功：${res.cardCount} 张卡片${
            res.logCount > 0 ? `，${res.logCount} 条日志` : ''
          }`
        );
      } catch (err) {
        showToast(`导入失败：${err instanceof Error ? err.message : 'JSON 格式错误'}`);
      } finally {
        input.value = '';
      }
    });
  };
  bindImport('input-import-merge', 'merge');
  bindImport('input-import-overwrite', 'overwrite');

  // 重置内置题库
  document.getElementById('btn-reset-demo')?.addEventListener('click', async () => {
    if (!window.confirm('确定清空当前题库与日志，并恢复内置的八上历史/道法完整题库吗？')) return;
    await resetDemoData();
    await refreshFromDb();
    state.filter = 'all';
    state.chapterFilter = 'all';
    state.tagFilter = '';
    state.currentIndex = 0;
    state.showDeckModal = false;
    resetCardInput();
    showToast('已重置为历史/道法完整题库');
  });

  // 打开/关闭设置弹窗
  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    state.showSettingsModal = true;
    render();
  });
  document.getElementById('btn-close-settings')?.addEventListener('click', () => {
    state.showSettingsModal = false;
    render();
  });
  document.getElementById('modal-settings-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      state.showSettingsModal = false;
      render();
    }
  });

  // 鼓励微音效开关
  const soundToggle = document.getElementById('toggle-sound-enabled') as HTMLInputElement | null;
  soundToggle?.addEventListener('change', () => {
    state.soundEnabled = soundToggle.checked;
    saveSoundEnabled(state.soundEnabled);
    if (state.soundEnabled) {
      playSoundEffect('leaf', true);
    }
    showToast(state.soundEnabled ? '已开启鼓励微音效' : '已静音鼓励微音效');
  });

  // 南方口音容错开关
  const fuzzyLnToggle = document.getElementById('toggle-fuzzy-ln') as HTMLInputElement | null;
  fuzzyLnToggle?.addEventListener('change', () => {
    state.options = { ...state.options, fuzzyLN: fuzzyLnToggle.checked };
    saveOptions(state.options);
    const card = getCurrentCard();
    if (state.side === 'back' && card) {
      state.evaluation = evaluateCard(state.transcript, card, state.options);
      render();
    }
    showToast(fuzzyLnToggle.checked ? '已开启南方口音容错（l/n 不分）' : '已关闭南方口音容错');
  });
}

async function refreshFromDb(): Promise<void> {
  const [cards, logs] = await Promise.all([getAllCards(), getAllReviewLogs()]);
  state.cards = cards;
  state.logs = logs;
}

async function bootstrap(): Promise<void> {
  try {
    await ensureSeeded();
    await refreshFromDb();
  } catch {
    // 兼容部分手机浏览器在 file:// 下禁用 IndexedDB 的场景，自动降级为内存模式确保可正常打开
    state.cards = createDemoCards();
    state.logs = [];
  }
  preloadStageStickers();
  startStudyTimer();
  render();
}

void bootstrap();
