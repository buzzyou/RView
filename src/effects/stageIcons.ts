export type StageVisualKind =
  | 'seed'
  | 'sprout'
  | 'leaf'
  | 'bud'
  | 'bloom'
  | 'flame'
  | 'flame_hot'
  | 'candle'
  | 'ember';

const STICKER_IMG_MAP: Partial<Record<StageVisualKind, { src: string; alt: string }>> = {
  seed: { src: './stickers/stage-seed.webp', alt: '记忆种子' },
  sprout: { src: './stickers/stage-sprout.webp', alt: '种子发芽' },
  leaf: { src: './stickers/stage-leaf.webp', alt: '抽枝长叶' },
  bud: { src: './stickers/stage-leaf.webp', alt: '茁壮成长' },
  bloom: { src: './stickers/stage-bloom.webp', alt: '满分开花' },
};

const PRELOAD_URLS = [
  './stickers/stage-seed.webp',
  './stickers/stage-sprout.webp',
  './stickers/stage-leaf.webp',
  './stickers/stage-bloom.webp',
];

/** 静默预加载 4 张轻量化 WebP 贴纸，确保首次翻卡 0 延迟秒出 */
export function preloadStageStickers(): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const url of PRELOAD_URLS) {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

const FLAME_SVG_MAP: Record<'flame' | 'flame_hot' | 'candle' | 'ember', string> = {
  // 🔥 复习火苗加热
  flame: `
    <svg viewBox="0 0 64 64" class="w-16 h-16 sm:w-[72px] sm:h-[72px]" aria-hidden="true">
      <ellipse cx="32" cy="56" rx="18" ry="4.5" fill="#FED7AA" opacity="0.85"/>
      <path d="M32 9 C42 20 50 28 48 41 C47 49 40 55 32 55 C22 55 15 48 16 38 C17 29 22 25 25 21 C25 26 27 27 29 24 C30 18 30 13 32 9 Z" fill="#FB923C" stroke="#C2410C" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M33 25 C39 32 42 38 40 45 C39 50 36 53 32 53 C27 53 23 49 24 43 C24 38 28 34 33 25 Z" fill="#FDE047"/>
      <path d="M52 14 L53.8 17.5 L57.5 19 L53.8 20.5 L52 24 L50.2 20.5 L46.5 19 L50.2 17.5 Z" fill="#F59E0B"/>
    </svg>
  `,

  // 🔥🔥 高连胜超级旺火
  flame_hot: `
    <svg viewBox="0 0 64 64" class="w-[70px] h-[70px] sm:w-[78px] sm:h-[78px]" aria-hidden="true">
      <ellipse cx="32" cy="57" rx="22" ry="5" fill="#FDBA74" opacity="0.8"/>
      <path d="M32 6 C45 18 54 27 51 42 C49 51 41 56 32 56 C21 56 13 49 14 38 C15 28 21 23 24 18 C24 23 27 24 29 20 C30 14 30 10 32 6 Z" fill="#F97316" stroke="#9A3412" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M33 21 C41 29 45 36 43 45 C42 50 37 54 32 54 C26 54 21 49 22 42 C23 36 27 31 33 21 Z" fill="#FACC15"/>
      <path d="M33 34 C37 38 38 43 37 47 C36 50 34 52 32 52 C29 52 27 49 28 45 C28 42 30 39 33 34 Z" fill="#FFFBEB"/>
      <path d="M12 14 L14 18 L18 20 L14 22 L12 26 L10 22 L6 20 L10 18 Z" fill="#F59E0B"/>
      <path d="M53 12 L55 16 L59 18 L55 20 L53 24 L51 20 L47 18 L51 16 Z" fill="#EF4444"/>
    </svg>
  `,

  // 🕯️ 添柴加温（复习部分命中）
  candle: `
    <svg viewBox="0 0 64 64" class="w-16 h-16 sm:w-[72px] sm:h-[72px]" aria-hidden="true">
      <ellipse cx="32" cy="55" rx="18" ry="4.5" fill="#FDE68A" opacity="0.8"/>
      <rect x="23" y="33" width="18" height="21" rx="5" fill="#FFFBEB" stroke="#B45309" stroke-width="2.6"/>
      <path d="M23 39 Q28 43 32 39 Q36 42 41 38" fill="none" stroke="#F59E0B" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="32" y1="33" x2="32" y2="28" stroke="#78350F" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M32 10 C38 16 40 22 38 27 C37 30 35 31 32 31 C29 31 27 30 26 27 C24 22 26 16 32 10 Z" fill="#FB923C" stroke="#C2410C" stroke-width="2.4"/>
      <path d="M32 18 C35 21 35 25 34 28 C33 29 31 29 30 28 C29 25 29 21 32 18 Z" fill="#FDE047"/>
      <circle cx="48" cy="20" r="2.5" fill="#FBBF24"/>
      <circle cx="16" cy="24" r="2" fill="#FB923C"/>
    </svg>
  `,

  // ✨ 余温引火（复习遗忘/唤醒）
  ember: `
    <svg viewBox="0 0 64 64" class="w-16 h-16 sm:w-[72px] sm:h-[72px]" aria-hidden="true">
      <circle cx="32" cy="34" r="20" fill="#FEF3C7" opacity="0.85"/>
      <path d="M32 12 L36.5 25.5 L50 30 L36.5 34.5 L32 48 L27.5 34.5 L14 30 L27.5 25.5 Z" fill="#F59E0B" stroke="#B45309" stroke-width="2.4" stroke-linejoin="round"/>
      <circle cx="32" cy="30" r="5" fill="#FEF9C3"/>
      <path d="M49 14 L50.8 17.5 L54.5 19 L50.8 20.5 L49 24 L47.2 20.5 L43.5 19 L47.2 17.5 Z" fill="#FB923C"/>
      <circle cx="17" cy="46" r="3" fill="#FBBF24"/>
    </svg>
  `,
};

export function renderStageVisualSvg(kind: StageVisualKind): string {
  const sticker = STICKER_IMG_MAP[kind];
  if (sticker) {
    return `<img src="${sticker.src}" alt="${sticker.alt}" class="w-20 h-20 sm:w-[88px] sm:h-[88px] object-contain drop-shadow-md select-none" />`;
  }
  return FLAME_SVG_MAP[kind as 'flame' | 'flame_hot' | 'candle' | 'ember'];
}
