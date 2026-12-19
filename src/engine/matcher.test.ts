import { describe, expect, it } from 'vitest';
import { createDemoCards } from '../data/demoCards';
import { evaluateCard, toggleManualOverride } from './matcher';
import { normalizeText } from './normalizer';
import type { ScoringPoint } from '../types';

const RENDA_POINTS: ScoringPoint[] = [
  {
    point_id: 'p1',
    text: '人民代表大会制度是我国的根本政治制度',
    anchors: [['人民代表大会制度'], ['根本政治制度']],
    trap_words: [
      {
        word: '基本政治制度',
        warning: '人民代表大会制度是根本政治制度，不是基本政治制度。',
      },
    ],
  },
];

const WUXU_POINTS: ScoringPoint[] = [
  {
    point_id: 'p1',
    text: '1898年的戊戌变法',
    anchors: [['戊戌变法'], ['1898']],
  },
  {
    point_id: 'p2',
    text: '是一场资产阶级改良运动',
    anchors: [['资产阶级改良运动']],
  },
];

describe('核心比对引擎：5 大验收测试用例', () => {
  it('用例 1：同音专有名词 —— “无须变法是一八九八年的资产阶级改良运动” 全部 HIT', () => {
    const res = evaluateCard('无须变法是一八九八年的资产阶级改良运动', {
      scoring_points: WUXU_POINTS,
    });
    expect(res.point_results.map((p) => p.status)).toEqual(['HIT', 'HIT']);
    expect(res.score_rate).toBe(1);
  });

  it('用例 2：水词干扰 —— “嗯那个人民代表大会制度就是我国的那个根本政治制度啊” HIT', () => {
    const res = evaluateCard('嗯那个人民代表大会制度就是我国的那个根本政治制度啊', {
      scoring_points: RENDA_POINTS,
    });
    expect(res.point_results[0].status).toBe('HIT');
    expect(res.score_rate).toBe(1);
  });

  it('用例 3：雷区词拦截 —— “人民代表大会制度是我国的基本政治制度” 触发 TRAP 并返回辨析提示', () => {
    const transcript = '人民代表大会制度是我国的基本政治制度';
    const res = evaluateCard(transcript, {
      scoring_points: RENDA_POINTS,
    });
    expect(res.point_results[0].status).toBe('TRAP');
    expect(res.point_results[0].triggered_trap?.warning).toContain('根本政治制度');
    expect(res.trap_spans.length).toBe(1);
    expect(transcript.slice(res.trap_spans[0].start, res.trap_spans[0].end)).toBe('基本政治制度');
  });

  it('用例 4：口误自纠 —— “是基本政治制度不对是根本政治制度” 解除拦截并判定 HIT', () => {
    const points: ScoringPoint[] = [
      {
        point_id: 'p1',
        text: '根本政治制度',
        anchors: [['根本政治制度']],
        trap_words: [
          {
            word: '基本政治制度',
            warning: '人民代表大会制度是根本政治制度，不是基本政治制度。',
          },
        ],
      },
    ];
    const res = evaluateCard('是基本政治制度不对是根本政治制度', {
      scoring_points: points,
    });
    expect(res.point_results[0].status).toBe('HIT');
    expect(res.trap_spans.length).toBe(0);
  });

  it('用例 5：漏点标红 —— 只背出第 1 个采分点、漏掉第 2 个，p1 为 HIT，p2 为 MISSED', () => {
    const res = evaluateCard('戊戌变法发生在1898年', {
      scoring_points: WUXU_POINTS,
    });
    expect(res.point_results[0].point_id).toBe('p1');
    expect(res.point_results[0].status).toBe('HIT');
    expect(res.point_results[1].point_id).toBe('p2');
    expect(res.point_results[1].status).toBe('MISSED');
    expect(res.score_rate).toBe(0.5);
  });
});

describe('引擎边界与鲁棒性测试', () => {
  it('严禁误删否定词（不、非、无、没有）', () => {
    const norm = normalizeText('嗯，这不对，并不是没有原因，而是非暴力');
    expect(norm.text).toContain('不');
    expect(norm.text).toContain('没有');
    expect(norm.text).toContain('非');
    expect(norm.text).not.toContain('嗯');
  });

  it('数字归一化：4位年份逐位转、届次按中文读法转', () => {
    expect(normalizeText('1935年遵义会议').text).toBe('一九三五年遵义会议');
    expect(normalizeText('11届三中全会').text).toBe('十一届三中全会');
    expect(normalizeText('20大精神').text).toBe('二十大精神');
  });

  it('平翘舌与前后鼻音模糊容错 + 南方口音 l/n 开关控制', () => {
    const points: ScoringPoint[] = [
      {
        point_id: 'p1',
        text: '社会主义市场经济',
        anchors: [['社会主义'], ['市场经济']],
      },
    ];
    // 平翘舌 + 前后鼻音：sè huì zǔ yì / sì cǎn jīn jì
    const resFuzzy = evaluateCard('色会祖义和四产金济', { scoring_points: points });
    expect(resFuzzy.point_results[0].status).toBe('HIT');

    // l/n 容错开关测试：南方 -> 蓝方
    const lnPoint: ScoringPoint[] = [
      {
        point_id: 'p1',
        text: '南方谈话',
        anchors: [['南方']],
      },
    ];
    const offRes = evaluateCard('蓝方谈话', { scoring_points: lnPoint }, { fuzzyLN: false });
    expect(offRes.point_results[0].status).toBe('MISSED');

    const onRes = evaluateCard('蓝方谈话', { scoring_points: lnPoint }, { fuzzyLN: true });
    expect(onRes.point_results[0].status).toBe('HIT');
  });

  it('含标点与水词时，雷区词原文区间定位仍然精准', () => {
    const transcript = '嗯，我觉得那个，人民代表大会制度就是我国的、基本政治制度啊！';
    const res = evaluateCard(transcript, { scoring_points: RENDA_POINTS });
    expect(res.point_results[0].status).toBe('TRAP');
    expect(res.trap_spans.length).toBe(1);
    const span = res.trap_spans[0];
    expect(transcript.slice(span.start, span.end)).toBe('基本政治制度');
  });

  it('人工修正 MANUAL_HIT 能实时重算得分率并清除雷区红线', () => {
    const res = evaluateCard('人民代表大会制度是我国的基本政治制度', {
      scoring_points: RENDA_POINTS,
    });
    expect(res.score_rate).toBe(0);
    expect(res.trap_spans.length).toBe(1);

    const overridden = toggleManualOverride(res, 'p1');
    expect(overridden.point_results[0].status).toBe('MANUAL_HIT');
    expect(overridden.score_rate).toBe(1);
    expect(overridden.trap_spans.length).toBe(0);

    // 再次点击恢复原状态
    const reverted = toggleManualOverride(overridden, 'p1');
    expect(reverted.point_results[0].status).toBe('TRAP');
    expect(reverted.score_rate).toBe(0);
  });
});

describe('八上历史与道法全量题库自检', () => {
  const cards = createDemoCards(0);

  it('题库仅包含历史与道法两科（不含生物/地理），且 ID 唯一、分类与标签完整', () => {
    expect(cards.length).toBeGreaterThanOrEqual(120);
    const ids = new Set(cards.map((c) => c.id));
    expect(ids.size).toBe(cards.length);

    const subjects = new Set(cards.map((c) => c.subject));
    expect(subjects.has('历史')).toBe(true);
    expect(subjects.has('道法')).toBe(true);
    expect(subjects.has('地理')).toBe(false);
    expect(subjects.has('生物')).toBe(false);

    for (const card of cards) {
      expect(card.chapter && card.chapter.length > 0).toBe(true);
      expect(card.tags && card.tags.length > 0).toBe(true);
      expect(card.scoring_points.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('所有卡片用标准答案朗读均能 100% HIT 且不误触发雷区词', () => {
    const failures: string[] = [];
    for (const card of cards) {
      const standardAnswer = card.scoring_points.map((p) => p.text).join('，');
      const res = evaluateCard(standardAnswer, card);
      if (res.score_rate !== 1) {
        const bad = res.point_results
          .filter((p) => p.status !== 'HIT')
          .map((p) => `${p.point_id}:${p.status}${p.triggered_trap ? `(${p.triggered_trap.word})` : ''}`);
        failures.push(`[${card.id}] ${card.question} -> ${bad.join(', ')}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
