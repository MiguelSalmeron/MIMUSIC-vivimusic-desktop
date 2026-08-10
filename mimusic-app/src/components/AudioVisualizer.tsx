import { useEffect, useRef } from "react";

type Props = {
  active: boolean;
  accent?: string;
  secondary?: string;
  /** Number of bars */
  bars?: number;
  className?: string;
};

/**
 * Lightweight faux visualizer (CSS/canvas). Real WebAudio isn't available
 * because playback runs in MPV/Rust — this reacts to play/pause with organic
 * motion and album colors for a premium feel without audio graph access.
 */
export function AudioVisualizer({
  active,
  accent = "rgba(255,255,255,0.55)",
  secondary = "rgba(255,255,255,0.25)",
  bars = 36,
  className = "",
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levels = useRef<Float32Array>(new Float32Array(bars));
  const targets = useRef<Float32Array>(new Float32Array(bars));
  const raf = useRef(0);
  const t0 = useRef(performance.now());

  useEffect(() => {
    levels.current = new Float32Array(bars);
    targets.current = new Float32Array(bars);
  }, [bars]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0.current) / 1000;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;

      // organic targets
      for (let i = 0; i < bars; i++) {
        if (active) {
          const n =
            0.35 +
            0.35 * Math.sin(t * 2.4 + i * 0.45) +
            0.25 * Math.sin(t * 4.1 + i * 1.1) +
            0.15 * Math.sin(t * 7.3 + i * 0.2);
          // occasional "hits"
          const hit = Math.sin(t * 1.7 + i * 0.08) > 0.92 ? 0.25 : 0;
          targets.current[i] = Math.max(0.08, Math.min(1, n + hit));
        } else {
          targets.current[i] = 0.06 + 0.04 * Math.sin(t * 0.6 + i);
        }
        // ease toward target
        const speed = active ? 8 : 3;
        levels.current[i] +=
          (targets.current[i] - levels.current[i]) * Math.min(1, dt * speed);
      }

      ctx.clearRect(0, 0, w, h);
      const gap = 2;
      const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
      const mid = h * 0.55;

      for (let i = 0; i < bars; i++) {
        const level = levels.current[i];
        const bh = Math.max(2, level * h * 0.85);
        const x = i * (barW + gap);
        const y = mid - bh / 2;

        const g = ctx.createLinearGradient(x, y, x, y + bh);
        g.addColorStop(0, accent);
        g.addColorStop(1, secondary);
        ctx.fillStyle = g;
        const r = Math.min(3, barW / 2);
        roundRect(ctx, x, y, barW, bh, r);
        ctx.fill();
      }

      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf.current);
      ro.disconnect();
    };
  }, [active, accent, secondary, bars]);

  return (
    <canvas
      ref={canvasRef}
      className={`audio-viz ${className} ${active ? "on" : "off"}`}
      aria-hidden
    />
  );
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
