import type {
  BasePointStatus,
  Card,
  CardEvaluation,
  EngineOptions,
  PointEvaluation,
  PointStatus,
  ScoringPoint,
  TextSpan,
  TrapHighlightSpan,
} from '../types';
import { normalizeText, type NormalizedResult } from './normalizer';

interface MatchOccurrence {
  startIdx: number;
  endIdx: number; // inclusive token index in student's normalized tokens
}

/**
 * 查找所有 100% 连续一致的子序列匹配位置（字符完全一致 OR 归一化拼音完全一致）
 */
function findExactOccurrences(
  student: NormalizedResult,
  target: NormalizedResult
): MatchOccurrence[] {
  const m = target.tokens.length;
  const n = student.tokens.length;
  if (m === 0 || m > n) return [];

  const matches: MatchOccurrence[] = [];

  for (let i = 0; i <= n - m; i++) {
    let charExact = true;
    let pyExact = true;
    for (let j = 0; j < m; j++) {
      if (student.tokens[i + j].char !== target.tokens[j].char) {
        charExact = false;
      }
      if (student.pinyins[i + j] !== target.pinyins[j]) {
        pyExact = false;
      }
      if (!charExact && !pyExact) break;
    }
    if (charExact || pyExact) {
      matches.push({ startIdx: i, endIdx: i + m - 1 });
    }
  }

  return matches;
}

/**
 * 计算两个字符串数组的最长公共子序列（LCS）长度，用于长词顺序一致的重合率判定
 */
function lcsLength(a: string[], b: string[]): number {
  const m = a.length;
  const n = b.length;
  const dp = new Array<number>(n + 1).fill(0);

  for (let i = 1; i <= m; i++) {
    let prev = 0;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev + 1;
      } else {
        dp[j] = Math.max(dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }

  return dp[n];
}

/**
 * 长词（>= 4 字）滑动窗口匹配：
 * 窗口长度 L（并兼容 L+1 / L+2 少量口语插字），窗口内顺序一致的音节重合率 >= 0.75 即命中
 */
function findFuzzyLongTermOccurrences(
  student: NormalizedResult,
  target: NormalizedResult,
  threshold = 0.75
): MatchOccurrence[] {
  const L = target.pinyins.length;
  const n = student.pinyins.length;
  if (L < 4 || n === 0) return [];

  const requiredMatches = Math.ceil(L * threshold);
  const windowSizes = [L, L + 1, L + 2].filter((w) => w <= n);
  if (windowSizes.length === 0 && n >= requiredMatches) {
    windowSizes.push(n);
  }

  const matches: MatchOccurrence[] = [];

  for (const winSize of windowSizes) {
    for (let i = 0; i <= n - winSize; i++) {
      const slice = student.pinyins.slice(i, i + winSize);
      const lcs = lcsLength(slice, target.pinyins);
      if (lcs / L >= threshold) {
        matches.push({ startIdx: i, endIdx: i + winSize - 1 });
      }
    }
    if (matches.length > 0) {
      break;
    }
  }

  return matches;
}

/**
 * 匹配单个锚点词条：
 * - 短词（<= 3 字）：100% 连续归一化拼音子序列
 * - 长词（>= 4 字）：先测 100% 连续子序列，未命中再用滑动窗口（重合率 >= 75%）
 */
function matchAnchorTerm(
  student: NormalizedResult,
  anchorTerm: string,
  options: EngineOptions
): MatchOccurrence[] {
  const target = normalizeText(anchorTerm, options);
  if (target.tokens.length === 0) return [];

  const exact = findExactOccurrences(student, target);
  if (exact.length > 0) return exact;

  if (target.tokens.length >= 4) {
    return findFuzzyLongTermOccurrences(student, target, 0.75);
  }

  return [];
}

/**
 * 将匹配到的归一化 token 区间映射回 rawTranscript 的原文区间
 */
function occurrenceToRawSpan(
  rawTranscript: string,
  student: NormalizedResult,
  occ: MatchOccurrence
): TextSpan {
  const start = student.tokens[occ.startIdx].rawStart;
  const end = student.tokens[occ.endIdx].rawEnd;
  return {
    start,
    end,
    text: rawTranscript.slice(start, end),
  };
}

/**
 * 评估单个采分点（含雷区词优先拦截与口误自纠机制）
 */
export function evaluateScoringPoint(
  rawTranscript: string,
  student: NormalizedResult,
  point: ScoringPoint,
  options: EngineOptions = {}
): PointEvaluation {
  // 1. 先检查全部 anchors 组的命中情况
  const matchedAnchors: string[] = [];
  const missingAnchorGroups: string[][] = [];
  let latestAnchorEndIdx = -1;

  for (const group of point.anchors) {
    let groupMatched = false;
    let groupBestTerm = '';
    let groupLatestEnd = -1;

    for (const term of group) {
      const occs = matchAnchorTerm(student, term, options);
      if (occs.length > 0) {
        groupMatched = true;
        const lastEnd = occs[occs.length - 1].endIdx;
        if (lastEnd > groupLatestEnd) {
          groupLatestEnd = lastEnd;
          groupBestTerm = term;
        }
      }
    }

    if (groupMatched) {
      matchedAnchors.push(groupBestTerm);
      if (groupLatestEnd > latestAnchorEndIdx) {
        latestAnchorEndIdx = groupLatestEnd;
      }
    } else {
      missingAnchorGroups.push(group);
    }
  }

  const allAnchorsHit = missingAnchorGroups.length === 0;

  // 2. 雷区词优先检测（不做长词模糊容错，需 100% 连续汉字或归一化拼音命中）
  const traps = point.trap_words ?? [];
  for (const trap of traps) {
    const trapNorm = normalizeText(trap.word, options);
    const trapOccs = findExactOccurrences(student, trapNorm);

    if (trapOccs.length > 0) {
      const latestTrapEndIdx = trapOccs[trapOccs.length - 1].endIdx;

      // 口误自纠机制：若正确词全部命中，且正确词最后出现的位置在雷区词之后，则解除拦截
      const isSelfCorrected = allAnchorsHit && latestAnchorEndIdx > latestTrapEndIdx;

      if (!isSelfCorrected) {
        const spans = trapOccs.map((occ) => occurrenceToRawSpan(rawTranscript, student, occ));
        const status: BasePointStatus = 'TRAP';
        return {
          point_id: point.point_id,
          text: point.text,
          status,
          original_status: status,
          triggered_trap: {
            word: trap.word,
            warning: trap.warning,
            spans,
          },
          matched_anchors: matchedAnchors,
          missing_anchor_groups: missingAnchorGroups,
        };
      }
    }
  }

  // 3. 常规采分点判定
  const status: BasePointStatus = allAnchorsHit ? 'HIT' : 'MISSED';
  return {
    point_id: point.point_id,
    text: point.text,
    status,
    original_status: status,
    matched_anchors: matchedAnchors,
    missing_anchor_groups: missingAnchorGroups,
  };
}

/**
 * 评估整张闪卡的口述结果
 */
export function evaluateCard(
  rawTranscript: string,
  card: Pick<Card, 'scoring_points'>,
  options: EngineOptions = {}
): CardEvaluation {
  const student = normalizeText(rawTranscript, options);
  const pointResults = card.scoring_points.map((point) =>
    evaluateScoringPoint(rawTranscript, student, point, options)
  );

  const trapSpans: TrapHighlightSpan[] = [];
  for (const res of pointResults) {
    if (res.status === 'TRAP' && res.triggered_trap) {
      for (const span of res.triggered_trap.spans) {
        trapSpans.push({
          ...span,
          point_id: res.point_id,
          word: res.triggered_trap.word,
          warning: res.triggered_trap.warning,
        });
      }
    }
  }

  // 按原文起始位置排序，便于前端高亮渲染
  trapSpans.sort((a, b) => a.start - b.start);

  const hitCount = pointResults.filter(
    (p) => p.status === 'HIT' || p.status === 'MANUAL_HIT'
  ).length;
  const scoreRate = pointResults.length > 0 ? hitCount / pointResults.length : 1;

  return {
    raw_transcript: rawTranscript,
    normalized_text: student.text,
    point_results: pointResults,
    trap_spans: trapSpans,
    score_rate: scoreRate,
  };
}

/**
 * 切换某采分点的人工修正状态（MANUAL_HIT <-> 原始状态）并重算得分率
 */
export function toggleManualOverride(
  evaluation: CardEvaluation,
  pointId: string
): CardEvaluation {
  const nextResults = evaluation.point_results.map((item) => {
    if (item.point_id !== pointId) return item;
    if (item.original_status === 'HIT') return item;
    const nextStatus: PointStatus =
      item.status === 'MANUAL_HIT' ? item.original_status : 'MANUAL_HIT';
    return {
      ...item,
      status: nextStatus,
    };
  });

  const hitCount = nextResults.filter(
    (p) => p.status === 'HIT' || p.status === 'MANUAL_HIT'
  ).length;
  const scoreRate = nextResults.length > 0 ? hitCount / nextResults.length : 1;

  // 若某个 TRAP 被人工修正为 MANUAL_HIT，不再在原文标红波浪线
  const activeTrapPointIds = new Set(
    nextResults.filter((p) => p.status === 'TRAP').map((p) => p.point_id)
  );
  const nextTrapSpans: TrapHighlightSpan[] = [];
  for (const res of nextResults) {
    if (activeTrapPointIds.has(res.point_id) && res.triggered_trap) {
      for (const span of res.triggered_trap.spans) {
        nextTrapSpans.push({
          ...span,
          point_id: res.point_id,
          word: res.triggered_trap.word,
          warning: res.triggered_trap.warning,
        });
      }
    }
  }
  nextTrapSpans.sort((a, b) => a.start - b.start);

  return {
    ...evaluation,
    point_results: nextResults,
    trap_spans: nextTrapSpans,
    score_rate: scoreRate,
  };
}
