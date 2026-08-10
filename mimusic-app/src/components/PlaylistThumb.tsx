import { useEffect, useMemo, useState } from "react";
import { ListMusic } from "lucide-react";

type Props = {
  thumbnail: string;
  fallbackThumbs?: string[];
  alt?: string;
  /** Extra class on the outer frame (e.g. playlist-card-thumb). */
  className?: string;
  children?: React.ReactNode;
};

function stableYoutubeThumb(src: string): string {
  return src.includes("/maxresdefault.")
    ? src.replace("/maxresdefault.", "/hqdefault.")
    : src;
}

/**
 * Playlist cover with graceful fallback:
 * 1) remote thumbnail URL
 * 2) mosaic of up to 4 cached item thumbs (on empty/error)
 * 3) ListMusic icon
 */
export function PlaylistThumb({
  thumbnail,
  fallbackThumbs = [],
  alt = "",
  className = "",
  children,
}: Props) {
  const candidates = useMemo(() => {
    const src = thumbnail.trim();
    if (!src) return [];
    if (src.includes("/maxresdefault.")) {
      const urls = [
        stableYoutubeThumb(src),
        src.replace("/maxresdefault.", "/mqdefault."),
        src.replace("/maxresdefault.", "/default."),
        src,
      ];
      return [...new Set(urls)];
    }
    const urls = [src];
    return [...new Set(urls)];
  }, [thumbnail]);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const thumbs = fallbackThumbs
    .filter((t) => !!t && t.trim() !== "")
    .map((t) => stableYoutubeThumb(t.trim()))
    .slice(0, 4);
  const currentRemote = candidates[candidateIndex] ?? "";
  const useRemote = !!currentRemote && !remoteFailed;

  useEffect(() => {
    setCandidateIndex(0);
    setRemoteFailed(false);
  }, [thumbnail]);

  return (
    <div className={`playlist-thumb ${className}`.trim()}>
      {useRemote ? (
        <img
          className="playlist-thumb-img"
          src={currentRemote}
          alt={alt}
          loading="lazy"
          onError={() => {
            if (candidateIndex + 1 < candidates.length) {
              setCandidateIndex((i) => i + 1);
            } else {
              setRemoteFailed(true);
            }
          }}
        />
      ) : thumbs.length > 0 ? (
        <div
          className={`playlist-thumb-mosaic mosaic-${Math.min(thumbs.length, 4)}`}
          aria-hidden
        >
          {thumbs.map((src, i) => (
            <img key={`${src}-${i}`} src={src} alt="" loading="lazy" />
          ))}
        </div>
      ) : (
        <div className="playlist-thumb-placeholder" aria-hidden>
          <ListMusic size={32} />
        </div>
      )}
      {children}
    </div>
  );
}
