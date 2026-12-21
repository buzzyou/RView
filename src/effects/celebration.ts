export type SoundEffectType = 'seed' | 'leaf' | 'bloom' | 'flame';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain: number,
  type: OscillatorType = 'sine'
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * 纯 Web Audio 合成极轻微音效（零外部音频文件，无震动）
 */
export function playSoundEffect(effect: SoundEffectType, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (effect === 'seed') {
      // 柔和的木质“咚~”小芽破土音
      playTone(ctx, 440, 0, 0.14, 0.06, 'triangle');
      playTone(ctx, 554.37, 0.07, 0.16, 0.05, 'sine');
      return;
    }

    if (effect === 'leaf') {
      // 明快轻盈的双音上扬（长叶 / 添柴）
      playTone(ctx, 523.25, 0, 0.14, 0.06, 'sine');
      playTone(ctx, 659.25, 0.08, 0.18, 0.065, 'sine');
      return;
    }

    if (effect === 'bloom') {
      // 满分叮咚三和弦 + 轻脆盖章感
      playTone(ctx, 523.25, 0, 0.18, 0.065, 'sine');
      playTone(ctx, 659.25, 0.07, 0.2, 0.065, 'sine');
      playTone(ctx, 783.99, 0.14, 0.26, 0.07, 'sine');
      playTone(ctx, 1046.5, 0.22, 0.34, 0.055, 'triangle');
      return;
    }

    // 'flame'：连胜火苗升级 / 逆袭开花，更闪亮的欢快琶音
    playTone(ctx, 587.33, 0, 0.16, 0.06, 'sine');
    playTone(ctx, 739.99, 0.06, 0.18, 0.065, 'sine');
    playTone(ctx, 880, 0.12, 0.22, 0.07, 'sine');
    playTone(ctx, 1174.66, 0.19, 0.36, 0.065, 'triangle');
    playTone(ctx, 1479.98, 0.26, 0.34, 0.04, 'sine');
  } catch {
    // 忽略浏览器自动播放限制等异常
  }
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vRot: number;
  shape: 'rect' | 'circle' | 'star';
  opacity: number;
}

const CONFETTI_COLORS = [
  '#F59E0B', // 暖琥珀
  '#10B981', // 嫩芽绿
  '#F472B6', // 樱花粉
  '#6366F1', // 靛蓝
  '#FB7185', // 珊瑚红
  '#38BDF8', // 晴空蓝
  '#FBBF24', // 星光金
];

let activeConfettiRaf: number | null = null;
let activeConfettiCanvas: HTMLCanvasElement | null = null;

/**
 * 轻量 Canvas 彩纸撒花庆祝（不遮挡点击，约 1.8 秒自然消散）
 */
export function launchConfetti(intensity: 'normal' | 'super' = 'normal'): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  // 清理上一次尚未结束的撒花
  if (activeConfettiRaf !== null) {
    window.cancelAnimationFrame(activeConfettiRaf);
    activeConfettiRaf = null;
  }
  if (activeConfettiCanvas) {
    activeConfettiCanvas.remove();
    activeConfettiCanvas = null;
  }

  const canvas = document.createElement('canvas');
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '60';

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);

  document.body.appendChild(canvas);
  activeConfettiCanvas = canvas;

  const count = intensity === 'super' ? 76 : 46;
  const particles: ConfettiParticle[] = [];
  const shapes: ConfettiParticle['shape'][] = ['rect', 'rect', 'circle', 'star'];

  for (let i = 0; i < count; i++) {
    const fromLeft = i % 2 === 0;
    const originX = fromLeft ? w * (0.15 + Math.random() * 0.25) : w * (0.6 + Math.random() * 0.25);
    const originY = h * (0.28 + Math.random() * 0.14);
    const angle = fromLeft
      ? -Math.PI * (0.22 + Math.random() * 0.34)
      : -Math.PI * (0.44 + Math.random() * 0.34);
    const speed = (intensity === 'super' ? 6.5 : 5.2) + Math.random() * 6.5;

    particles.push({
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.5,
      size: 5 + Math.random() * 5.5,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      rotation: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.24,
      shape: shapes[i % shapes.length],
      opacity: 1,
    });
  }

  const startTime = performance.now();
  const maxDuration = intensity === 'super' ? 2100 : 1700;

  const tick = (now: number) => {
    const elapsed = now - startTime;
    ctx.clearRect(0, 0, w, h);

    let alive = 0;
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.22; // 轻盈重力
      p.vx *= 0.985;
      p.rotation += p.vRot;

      if (elapsed > maxDuration * 0.55) {
        p.opacity = Math.max(0, 1 - (elapsed - maxDuration * 0.55) / (maxDuration * 0.45));
      }

      if (p.opacity <= 0.02 || p.y > h + 30) continue;
      alive += 1;

      ctx.save();
      ctx.globalAlpha = p.opacity;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;

      if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
      } else if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 4角小星光
        const r = p.size * 0.6;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          ctx.lineTo(Math.cos(a + Math.PI / 4) * (r * 0.38), Math.sin(a + Math.PI / 4) * (r * 0.38));
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (alive > 0 && elapsed < maxDuration) {
      activeConfettiRaf = window.requestAnimationFrame(tick);
    } else {
      canvas.remove();
      if (activeConfettiCanvas === canvas) {
        activeConfettiCanvas = null;
      }
      activeConfettiRaf = null;
    }
  };

  activeConfettiRaf = window.requestAnimationFrame(tick);
}
