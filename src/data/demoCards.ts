import historyRaw from './subjects/history.json';
import ethicsRaw from './subjects/ethics.json';
import type { Card, ScoringPoint } from '../types';

interface RawSeedCard {
  id: string;
  subject: string;
  chapter?: string;
  tags?: string[];
  question: string;
  scoring_points: ScoringPoint[];
}

export const SEED_VERSION = '2026-g8-his-dao-full-v1';

const ALL_RAW_CARDS: RawSeedCard[] = [
  ...(historyRaw as RawSeedCard[]),
  ...(ethicsRaw as RawSeedCard[]),
];

export function createDemoCards(now = Date.now()): Card[] {
  return ALL_RAW_CARDS.map((raw, idx) => ({
    id: raw.id,
    subject: raw.subject,
    chapter: raw.chapter,
    tags: raw.tags ?? [],
    question: raw.question,
    scoring_points: raw.scoring_points,
    interval_step: 0,
    // 略微错开时间戳以保持各科与课次顺序稳定
    next_review_at: now + idx,
    created_at: now,
    updated_at: now,
  }));
}
