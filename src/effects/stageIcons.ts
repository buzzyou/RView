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

const STAGE_SVG_MAP: Record<StageVisualKind, string> = {
  // 🌰 记忆种子
  seed: `
    <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12" aria-hidden="true">
      <ellipse cx="32" cy="54" rx="18" ry="4.5" fill="#DFC7A5" opacity="0.7"/>
      <path d="M32 14 C20 18 17 34 22 44 C26 51 38 51 42 44 C47 34 44 18 32 14 Z" fill="#C98A4B" stroke="#5C3D22" stroke-width="3" stroke-linejoin="round"/>
      <path d="M23 23 Q32 18 41 23 Q38 14 32 13 Q26 14 23 23 Z" fill="#8C5A2B" stroke="#5C3D22" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M32 13 Q34 8 38 7" fill="none" stroke="#5C3D22" stroke-width="2.8" stroke-linecap="round"/>
      <ellipse cx="27" cy="34" rx="3" ry="6" transform="rotate(-14 27 34)" fill="#E9B97E" opacity="0.7"/>
      <path d="M50 15 L52 19 L56 21 L52 23 L50 27 L48 23 L44 21 L48 19 Z" fill="#F59E0B"/>
    </svg>
  `,

  // 🌱 种子入土发芽
  sprout: `
    <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12" aria-hidden="true">
      <ellipse cx="32" cy="53" rx="22" ry="6" fill="#C99E72"/>
      <ellipse cx="32" cy="52" rx="16" ry="3.5" fill="#B08154" opacity="0.6"/>
      <path d="M32 51 Q31 35 32 23" fill="none" stroke="#3D8B48" stroke-width="4" stroke-linecap="round"/>
      <path d="M32 33 C12 29 10 13 26 16 C31 17 32 24 32 33 Z" fill="#6FD17A" stroke="#2F6F38" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M32 30 C52 26 54 10 38 13 C33 14 32 22 32 30 Z" fill="#92E29B" stroke="#2F6F38" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M26 23 Q22 21 19 20" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.65"/>
      <circle cx="51" cy="34" r="2.5" fill="#34D399"/>
      <circle cx="13" cy="36" r="2" fill="#FBBF24"/>
    </svg>
  `,

  // 🌿 抽枝长叶
  leaf: `
    <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12" aria-hidden="true">
      <ellipse cx="32" cy="55" rx="20" ry="5" fill="#C99E72" opacity="0.85"/>
      <path d="M32 53 Q30 34 32 14" fill="none" stroke="#2F7D3B" stroke-width="4" stroke-linecap="round"/>
      <!-- 下层双叶 -->
      <path d="M31 41 C13 40 10 27 24 29 C29 30 31 35 31 41 Z" fill="#5CC469" stroke="#276330" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M32 39 C50 38 53 25 39 27 C34 28 32 33 32 39 Z" fill="#7AD885" stroke="#276330" stroke-width="2.6" stroke-linejoin="round"/>
      <!-- 上层嫩叶 -->
      <path d="M32 25 C15 21 15 8 28 11 C31 12 32 18 32 25 Z" fill="#7AD885" stroke="#276330" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M32 23 C49 19 49 6 36 9 C33 10 32 16 32 23 Z" fill="#A2EAAB" stroke="#276330" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M52 14 L54 18 L58 20 L54 22 L52 26 L50 22 L46 20 L50 18 Z" fill="#F59E0B"/>
    </svg>
  `,

  // 🌷 含苞待放
  bud: `
    <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12" aria-hidden="true">
      <ellipse cx="32" cy="56" rx="18" ry="4.5" fill="#C99E72" opacity="0.8"/>
      <path d="M32 54 Q32 40 32 28" fill="none" stroke="#2F7D3B" stroke-width="4" stroke-linecap="round"/>
      <path d="M32 46 C15 44 13 31 25 34 C29 35 32 40 32 46 Z" fill="#6FD17A" stroke="#276330" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M32 45 C49 43 51 30 39 33 C35 34 32 39 32 45 Z" fill="#8AE094" stroke="#276330" stroke-width="2.5" stroke-linejoin="round"/>
      <!-- 饱满花苞 -->
      <path d="M32 10 C22 16 20 28 28 32 L36 32 C44 28 42 16 32 10 Z" fill="#FB7185" stroke="#9F1239" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M32 11 C27 17 27 27 32 32 C37 27 37 17 32 11 Z" fill="#FDA4AF"/>
      <path d="M25 31 Q32 35 39 31" fill="none" stroke="#2F7D3B" stroke-width="3" stroke-linecap="round"/>
      <path d="M13 16 L15 19 L18 21 L15 23 L13 26 L11 23 L8 21 L11 19 Z" fill="#FBBF24"/>
    </svg>
  `,

  // 🌸 满分开花（大朵笑脸小红花！）
  bloom: `
    <svg viewBox="0 0 64 64" class="w-12 h-12 sm:w-14 sm:h-14" aria-hidden="true">
      <!-- 绿叶托底 -->
      <path d="M24 44 C12 46 10 56 22 55 C26 54 28 49 24 44 Z" fill="#6FD17A" stroke="#276330" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M40 44 C52 46 54 56 42 55 C38 54 36 49 40 44 Z" fill="#8AE094" stroke="#276330" stroke-width="2.4" stroke-linejoin="round"/>
      <!-- 五瓣大樱粉花瓣 -->
      <g fill="#FF8FA3" stroke="#B83B5E" stroke-width="2.4">
        <circle cx="32" cy="17" r="10.5"/>
        <circle cx="46" cy="27" r="10.5"/>
        <circle cx="41" cy="43" r="10.5"/>
        <circle cx="23" cy="43" r="10.5"/>
        <circle cx="18" cy="27" r="10.5"/>
      </g>
      <!-- 花瓣内层柔和粉光 -->
      <g fill="#FFB3C1">
        <circle cx="32" cy="20" r="6.5"/>
        <circle cx="43" cy="28" r="6.5"/>
        <circle cx="39" cy="40" r="6.5"/>
        <circle cx="25" cy="40" r="6.5"/>
        <circle cx="21" cy="28" r="6.5"/>
      </g>
      <!-- 暖黄大花心 + 开心笑脸 -->
      <circle cx="32" cy="31" r="10.5" fill="#FDE047" stroke="#CA8A04" stroke-width="2.4"/>
      <circle cx="28.5" cy="29.5" r="1.6" fill="#713F12"/>
      <circle cx="35.5" cy="29.5" r="1.6" fill="#713F12"/>
      <path d="M28.5 33.5 Q32 37 35.5 33.5" fill="none" stroke="#713F12" stroke-width="2" stroke-linecap="round"/>
      <!-- 闪亮小星星 -->
      <path d="M54 10 L55.8 13.5 L59.5 15 L55.8 16.5 L54 20 L52.2 16.5 L48.5 15 L52.2 13.5 Z" fill="#F59E0B"/>
      <path d="M10 12 L11.5 15 L14.5 16.2 L11.5 17.4 L10 20.4 L8.5 17.4 L5.5 16.2 L8.5 15 Z" fill="#34D399"/>
    </svg>
  `,

  // 🔥 复习火苗加热
  flame: `
    <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12" aria-hidden="true">
      <ellipse cx="32" cy="56" rx="18" ry="4.5" fill="#FED7AA" opacity="0.85"/>
      <path d="M32 9 C42 20 50 28 48 41 C47 49 40 55 32 55 C22 55 15 48 16 38 C17 29 22 25 25 21 C25 26 27 27 29 24 C30 18 30 13 32 9 Z" fill="#FB923C" stroke="#C2410C" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M33 25 C39 32 42 38 40 45 C39 50 36 53 32 53 C27 53 23 49 24 43 C24 38 28 34 33 25 Z" fill="#FDE047"/>
      <path d="M52 14 L53.8 17.5 L57.5 19 L53.8 20.5 L52 24 L50.2 20.5 L46.5 19 L50.2 17.5 Z" fill="#F59E0B"/>
    </svg>
  `,

  // 🔥🔥 高连胜超级旺火
  flame_hot: `
    <svg viewBox="0 0 64 64" class="w-12 h-12 sm:w-14 sm:h-14" aria-hidden="true">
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
    <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12" aria-hidden="true">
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
    <svg viewBox="0 0 64 64" class="w-11 h-11 sm:w-12 sm:h-12" aria-hidden="true">
      <circle cx="32" cy="34" r="20" fill="#FEF3C7" opacity="0.85"/>
      <path d="M32 12 L36.5 25.5 L50 30 L36.5 34.5 L32 48 L27.5 34.5 L14 30 L27.5 25.5 Z" fill="#F59E0B" stroke="#B45309" stroke-width="2.4" stroke-linejoin="round"/>
      <circle cx="32" cy="30" r="5" fill="#FEF9C3"/>
      <path d="M49 14 L50.8 17.5 L54.5 19 L50.8 20.5 L49 24 L47.2 20.5 L43.5 19 L47.2 17.5 Z" fill="#FB923C"/>
      <circle cx="17" cy="46" r="3" fill="#FBBF24"/>
    </svg>
  `,
};

export function renderStageVisualSvg(kind: StageVisualKind): string {
  return STAGE_SVG_MAP[kind];
}
