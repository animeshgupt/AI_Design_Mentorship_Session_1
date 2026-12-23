// The YouTube IFrame API (loaded once, no dependency), and which recordings refuse to play here.
// Some videos only play on youtube.com: the player reports that with an error code, the app
// moves on to the next recording and remembers the video, so next time it's tried last.

export type YTPlayer = {
  playVideo(): void;
  pauseVideo(): void;
  cueVideoById(video: { videoId: string; startSeconds: number }): void; // ready to play, silent
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getPlayerState(): number; // 1 playing, 2 paused
  getDuration(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
};
type YTNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string;
      width?: string;
      height?: string;
      playerVars?: Record<string, number | string>;
      events?: { onReady?: () => void; onError?: (e: { data: number }) => void; onAutoplayBlocked?: () => void };
    }
  ) => YTPlayer;
};
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}
let ytApi: Promise<YTNamespace> | null = null;
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  ytApi ??= new Promise(resolve => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT!);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    // Offline: forget it, so the next tune tries again
    script.onerror = () => {
      ytApi = null;
      script.remove();
    };
    document.head.appendChild(script);
  });
  return ytApi;
}

/** Error codes for a video that can't play here: 2 bad id, 5 player error, 100 gone, 101/150 not on other sites. */
export const UNPLAYABLE_CODES = new Set([2, 5, 100, 101, 150]);

const KEY = 'jazz-coach:unplayable-videos';
function stored(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function markUnplayable(id: string) {
  try {
    const ids = stored().filter(x => x !== id);
    localStorage.setItem(KEY, JSON.stringify([...ids, id].slice(-200)));
  } catch {
    // Storage unavailable: it's just tried again next time
  }
}

/**
 * Recording indexes in the order to try them: ones with a video first, preferred ones (e.g. synced)
 * before the rest, and any that failed here before last.
 */
export function playableOrder(ids: (string | undefined)[], preferred: (i: number) => boolean = () => false): number[] {
  const failed = new Set(stored());
  const rank = (i: number) => (failed.has(ids[i]!) ? 2 : 0) + (preferred(i) ? 0 : 1);
  return ids
    .map((id, i) => ({ id, i }))
    .filter(x => x.id)
    .sort((a, b) => rank(a.i) - rank(b.i) || a.i - b.i)
    .map(x => x.i);
}
