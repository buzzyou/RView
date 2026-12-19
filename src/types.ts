export interface TrapWord {
  word: string;
  warning: string;
}

export interface ScoringPoint {
  point_id: string;
  text: string;
  /** 二维数组：外层 AND（所有组需命中），内层 OR（组内任一同义词命中即可） */
  anchors: string[][];
  trap_words?: TrapWord[];
}

export interface Card {
  id: string;
  subject: string;
  chapter?: string;
  tags?: string[];
  question: string;
  scoring_points: ScoringPoint[];
  /** 间隔复习阶梯：0 -> 1天, 1 -> 3天, 2 -> 7天, 3 -> 14天 */
  interval_step: number;
  next_review_at: number;
  created_at: number;
  updated_at: number;
}

export type BasePointStatus = 'HIT' | 'MISSED' | 'TRAP';
export type PointStatus = BasePointStatus | 'MANUAL_HIT';

export interface TextSpan {
  start: number;
  end: number;
  text: string;
}

export interface TriggeredTrap {
  word: string;
  warning: string;
  spans: TextSpan[];
}

export interface PointEvaluation {
  point_id: string;
  text: string;
  status: PointStatus;
  original_status: BasePointStatus;
  triggered_trap?: TriggeredTrap;
  matched_anchors: string[];
  missing_anchor_groups: string[][];
}

export interface TrapHighlightSpan extends TextSpan {
  point_id: string;
  word: string;
  warning: string;
}

export interface CardEvaluation {
  raw_transcript: string;
  normalized_text: string;
  point_results: PointEvaluation[];
  trap_spans: TrapHighlightSpan[];
  score_rate: number;
}

export interface ReviewLog {
  id?: number;
  card_id: string;
  timestamp: number;
  missed_point_ids: string[];
  trap_triggered: boolean;
  is_manual_override: boolean;
  raw_transcript: string;
  score_rate: number;
}

export interface EngineOptions {
  /** 南方口音容错（l/n 不分），默认关闭 */
  fuzzyLN?: boolean;
}

export interface StudyTimeStats {
  totalSeconds: number;
  todayDate: string;
  todaySeconds: number;
}

export interface ExportPayload {
  version: number;
  exported_at: string;
  cards: Card[];
  review_logs: ReviewLog[];
  study_time?: StudyTimeStats;
}
