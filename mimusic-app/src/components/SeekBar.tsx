import { useCallback, useRef, useState } from "react";
import { fmt } from "./SongRow";

type Props = {
  position: number;
  duration: number;
  onSeek: (secs: number) => void;
  /** CSS color for the fill (defaults to accent var) */
  accent?: string;
  /** Visual variant */
  variant?: "bar" | "expanded";
  className?: string;
};

/**
 * Progress bar with click, drag-scrub, and hover time preview.
 */
export function SeekBar({
  position,
  duration,
  onSeek,
  accent,
  variant = "bar",
  className = "",
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const [dragPct, setDragPct] = useState<number | null>(null);

  const pctFromEvent = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }, []);

  const displayPct =
    dragPct != null
      ? dragPct * 100
      : duration > 0
        ? (position / duration) * 100
        : 0;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    const ratio = pctFromEvent(e.clientX);
    setDragPct(ratio);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ratio = pctFromEvent(e.clientX);
    setHoverPct(ratio);
    if (dragging.current) setDragPct(ratio);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    const ratio = pctFromEvent(e.clientX);
    setDragPct(null);
    onSeek(ratio * duration);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  };

  const onPointerLeave = () => {
    if (!dragging.current) setHoverPct(null);
  };

  const previewRatio = dragPct ?? hoverPct;
  const showPreview = previewRatio != null && duration > 0;
  const isExpanded = variant === "expanded";

  return (
    <div
      className={`seek-bar ${isExpanded ? "seek-bar--ep" : "seek-bar--player"} ${className}`}
      ref={trackRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={onPointerLeave}
      role="slider"
      aria-valuemin={0}
      aria-valuemax={duration || 0}
      aria-valuenow={dragPct != null ? dragPct * duration : position}
      tabIndex={0}
      onKeyDown={(e) => {
        if (duration <= 0) return;
        const step = e.shiftKey ? 10 : 5;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onSeek(Math.min(duration, position + step));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onSeek(Math.max(0, position - step));
        } else if (e.key === "Home") {
          e.preventDefault();
          onSeek(0);
        } else if (e.key === "End") {
          e.preventDefault();
          onSeek(duration);
        }
      }}
    >
      <div className="seek-bar-track">
        <div
          className="seek-bar-fill"
          style={{
            width: `${displayPct}%`,
            ...(accent ? { background: accent } : {}),
          }}
        >
          <div className="seek-bar-thumb" style={accent ? { background: accent } : undefined} />
        </div>
        {showPreview && (
          <div
            className="seek-bar-preview"
            style={{ left: `${previewRatio! * 100}%` }}
          >
            {fmt(previewRatio! * duration)}
          </div>
        )}
      </div>
    </div>
  );
}
