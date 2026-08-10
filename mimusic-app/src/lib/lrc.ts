export interface WordSpan {
  time: number;
  text: string;
}

export interface LrcLine {
  time: number;
  text: string;
  words?: WordSpan[];
}

/** Parse LRC text (line-level and optional word-level timestamps). */
export function parseLrc(lrcText: string): LrcLine[] {
  const lines = lrcText.split("\n");
  const result: LrcLine[] = [];
  const lineTimeRegex = /\[(\d+):(\d+)(?:\.(\d+))?\]/g;
  const wordTimeRegex = /<(\d+):(\d+)(?:\.(\d+))?>/g;

  for (let line of lines) {
    line = line.trim();
    if (!line) continue;

    lineTimeRegex.lastIndex = 0;
    const lineMatches: { time: number; raw: string }[] = [];
    let match;
    while ((match = lineTimeRegex.exec(line)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, "0").slice(0, 3), 10) : 0;
      lineMatches.push({ time: minutes * 60 + seconds + ms / 1000, raw: match[0] });
    }

    if (lineMatches.length === 0) continue;

    let remaining = line;
    for (const m of lineMatches) {
      remaining = remaining.replace(m.raw, "");
    }
    remaining = remaining.trim();

    wordTimeRegex.lastIndex = 0;
    const wordMatches: { time: number; raw: string; index: number }[] = [];
    while ((match = wordTimeRegex.exec(remaining)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const ms = match[3] ? parseInt(match[3].padEnd(3, "0").slice(0, 3), 10) : 0;
      wordMatches.push({
        time: minutes * 60 + seconds + ms / 1000,
        raw: match[0],
        index: match.index,
      });
    }

    let words: WordSpan[] | undefined;
    let plainText = remaining;

    if (wordMatches.length > 0) {
      words = [];
      let cleanText = remaining;
      for (const wm of wordMatches) {
        cleanText = cleanText.replace(wm.raw, "");
      }
      const textParts = cleanText.trim().split(/\s+/);
      for (let i = 0; i < textParts.length; i++) {
        const wTime =
          wordMatches[i]?.time ??
          wordMatches[wordMatches.length - 1]?.time ??
          lineMatches[0].time;
        words.push({ time: wTime, text: textParts[i] });
      }
      plainText = textParts.join(" ");
    }

    for (const lm of lineMatches) {
      result.push({ time: lm.time, text: plainText, words });
    }
  }

  return result.sort((a, b) => a.time - b.time);
}

/** Active line index for a given playback position (seconds). */
export function activeLrcIndex(lines: LrcLine[], position: number): number {
  return lines.findIndex((line, i) => {
    const nextLine = lines[i + 1];
    return position >= line.time && (!nextLine || position < nextLine.time);
  });
}
