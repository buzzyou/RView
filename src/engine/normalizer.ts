import { pinyin } from 'pinyin-pro';
import type { EngineOptions } from '../types';

export interface NormalizedToken {
  char: string;
  pinyin: string;
  rawStart: number;
  rawEnd: number;
}

export interface NormalizedResult {
  text: string;
  tokens: NormalizedToken[];
  pinyins: string[];
}

const DIGIT_MAP: Record<string, string> = {
  '0': '零',
  '1': '一',
  '2': '二',
  '3': '三',
  '4': '四',
  '5': '五',
  '6': '六',
  '7': '七',
  '8': '八',
  '9': '九',
};

/**
 * 口语水词表（按长度降序排列，防止短词先替换留下碎片）
 * 严禁包含“不、非、无、没有”等否定词
 */
export const FILLER_WORDS: readonly string[] = [
  '怎么说呢',
  '反正就是',
  '就是说',
  '我觉得',
  '好像是',
  '大概是',
  '那个',
  '就是',
  '然后',
  '嗯',
  '啊',
  '呃',
];

/** 判断字符是否为需要保留的有效字符（汉字、字母、数字） */
const VALID_CHAR_RE = /[\u4e00-\u9fff0-9a-zA-Z]/;
const ZH_CHAR_RE = /[\u4e00-\u9fff]/;

/**
 * 将 1~3 位整数转为中文读法（如 11 -> 十一, 20 -> 二十, 100 -> 一百）
 */
function numberToChineseReading(numStr: string): string {
  const n = Number.parseInt(numStr, 10);
  if (Number.isNaN(n) || n < 0 || n >= 1000) {
    return digitByDigit(numStr);
  }
  if (n < 10) return DIGIT_MAP[String(n)];
  if (n < 20) {
    return n === 10 ? '十' : `十${DIGIT_MAP[String(n % 10)]}`;
  }
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `${DIGIT_MAP[String(tens)]}十${ones === 0 ? '' : DIGIT_MAP[String(ones)]}`;
  }
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (rest === 0) return `${DIGIT_MAP[String(hundreds)]}百`;
  if (rest < 10) return `${DIGIT_MAP[String(hundreds)]}百零${DIGIT_MAP[String(rest)]}`;
  const tens = Math.floor(rest / 10);
  const ones = rest % 10;
  return `${DIGIT_MAP[String(hundreds)]}百${DIGIT_MAP[String(tens)]}十${ones === 0 ? '' : DIGIT_MAP[String(ones)]}`;
}

function digitByDigit(numStr: string): string {
  return numStr
    .split('')
    .map((d) => DIGIT_MAP[d] ?? d)
    .join('');
}

/** 紧跟在 2~3 位数字后、通常按中文序数/基数读出的量词或单位 */
const READING_SUFFIX_RE = /^[届大周个条次项位倍分百千万亿]/;

interface RawCharItem {
  char: string;
  rawStart: number;
  rawEnd: number;
}

/**
 * 第一步：符号清洗（去除中英文标点与空白符），保留每个字符在原文中的位置
 */
function stripPunctuationWithSpans(raw: string): RawCharItem[] {
  const result: RawCharItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (VALID_CHAR_RE.test(ch)) {
      result.push({ char: ch, rawStart: i, rawEnd: i + 1 });
    }
  }
  return result;
}

/**
 * 第二步：数字归一化
 * - 4 位年份或普通编号：逐位转为中文数字（1935 -> 一九三五，1898 -> 一八九八）
 * - 2~3 位数字后接“届/大/周/个/条/次”等：转为中文读法（11届 -> 十一届，20大 -> 二十大）
 */
function normalizeNumbersWithSpans(items: RawCharItem[]): RawCharItem[] {
  const result: RawCharItem[] = [];
  let i = 0;

  while (i < items.length) {
    if (/[0-9]/.test(items[i].char)) {
      let j = i;
      let numStr = '';
      while (j < items.length && /[0-9]/.test(items[j].char)) {
        numStr += items[j].char;
        j++;
      }
      const rawStart = items[i].rawStart;
      const rawEnd = items[j - 1].rawEnd;
      const nextChar = j < items.length ? items[j].char : '';

      let converted: string;
      if (numStr.length >= 2 && numStr.length <= 3 && READING_SUFFIX_RE.test(nextChar)) {
        converted = numberToChineseReading(numStr);
      } else {
        converted = digitByDigit(numStr);
      }

      for (const ch of converted) {
        result.push({ char: ch, rawStart, rawEnd });
      }
      i = j;
    } else {
      result.push(items[i]);
      i++;
    }
  }

  return result;
}

/**
 * 第三步：口语水词过滤（按长度降序匹配，严禁误删否定词）
 */
function filterFillersWithSpans(items: RawCharItem[]): RawCharItem[] {
  const fullText = items.map((item) => item.char).join('');
  const result: RawCharItem[] = [];
  let i = 0;

  while (i < items.length) {
    let matchedLen = 0;
    for (const filler of FILLER_WORDS) {
      if (fullText.startsWith(filler, i)) {
        matchedLen = filler.length;
        break;
      }
    }
    if (matchedLen > 0) {
      i += matchedLen;
    } else {
      result.push(items[i]);
      i++;
    }
  }

  return result;
}

/**
 * 对单个无声调拼音做模糊音归一化：
 * - 平翘舌统一：zh/ch/sh -> z/c/s
 * - 前后鼻音统一：iang/uang/ang/eng/ing -> ian/uan/an/en/in
 * - 边鼻音开关（可选）：l -> n
 */
export function normalizeSyllable(syllable: string, options: EngineOptions = {}): string {
  let s = syllable.toLowerCase().trim();
  if (!s) return s;

  // 1. 平翘舌统一
  if (s.startsWith('zh')) {
    s = 'z' + s.slice(2);
  } else if (s.startsWith('ch')) {
    s = 'c' + s.slice(2);
  } else if (s.startsWith('sh')) {
    s = 's' + s.slice(2);
  }

  // 2. 前后鼻音统一（先长后短）
  if (s.endsWith('iang')) {
    s = s.slice(0, -4) + 'ian';
  } else if (s.endsWith('uang')) {
    s = s.slice(0, -4) + 'uan';
  } else if (s.endsWith('ang')) {
    s = s.slice(0, -3) + 'an';
  } else if (s.endsWith('eng')) {
    s = s.slice(0, -3) + 'en';
  } else if (s.endsWith('ing')) {
    s = s.slice(0, -3) + 'in';
  }

  // 3. 边鼻音容错（l/n 不分）
  if (options.fuzzyLN && s.startsWith('l')) {
    s = 'n' + s.slice(1);
  }

  return s;
}

/**
 * 第四步：转为无声调拼音 + 模糊音映射，保持与字符数组严格 1:1 对齐
 * 对连续汉字分段调用 pinyin-pro，兼顾多音字上下文准确性与索引对齐
 */
function attachPinyin(items: RawCharItem[], options: EngineOptions): NormalizedToken[] {
  const tokens: NormalizedToken[] = [];
  let i = 0;

  while (i < items.length) {
    if (ZH_CHAR_RE.test(items[i].char)) {
      let j = i;
      let zhRun = '';
      while (j < items.length && ZH_CHAR_RE.test(items[j].char)) {
        zhRun += items[j].char;
        j++;
      }
      const pyArr = pinyin(zhRun, { toneType: 'none', type: 'array', v: true });
      for (let k = 0; k < zhRun.length; k++) {
        const rawPy = pyArr[k] ?? zhRun[k];
        tokens.push({
          char: items[i + k].char,
          pinyin: normalizeSyllable(rawPy, options),
          rawStart: items[i + k].rawStart,
          rawEnd: items[i + k].rawEnd,
        });
      }
      i = j;
    } else {
      const ch = items[i].char.toLowerCase();
      tokens.push({
        char: items[i].char,
        pinyin: ch,
        rawStart: items[i].rawStart,
        rawEnd: items[i].rawEnd,
      });
      i++;
    }
  }

  return tokens;
}

/**
 * 完整的口语去噪与拼音归一化管线
 */
export function normalizeText(raw: string, options: EngineOptions = {}): NormalizedResult {
  const step1 = stripPunctuationWithSpans(raw);
  const step2 = normalizeNumbersWithSpans(step1);
  const step3 = filterFillersWithSpans(step2);
  const tokens = attachPinyin(step3, options);

  return {
    text: tokens.map((t) => t.char).join(''),
    tokens,
    pinyins: tokens.map((t) => t.pinyin),
  };
}
