/**
 * WrappedService — turns the diary into the data behind Sidetrack Wrapped.
 *
 * Pure and synchronous: every number here is derived from what the user
 * actually logged (watchedDate, runtime, rating, genres, rewatch, liked,
 * review, releaseDate). Nothing is invented: when a metric can't be computed
 * (no ratings, no runtimes, no genres…) it comes back null/0 and the slide
 * that needs it is skipped.
 *
 * Every log counts in totals and hours (rewatches included); `rewatches`
 * only counts logs the user explicitly flagged as a rewatch.
 */
import { WatchedEpisode, WatchedMovie } from '../types';

// ── Types ──

export type PersonaId =
  | 'fresh' | 'binge' | 'critic' | 'comfort' | 'fan' | 'hopper' | 'weekend' | 'cinephile' | 'balanced'
  | 'scifi' | 'horror' | 'comedy' | 'drama' | 'animation' | 'docs' | 'action' | 'romance' | 'crime';

export interface WrappedPersona {
  id: PersonaId;
  title: string;
  tagline: string;
  /** The stat that earned it, phrased for the slide. */
  reason: string;
  icon: string; // Ionicons name
  /** Background palette for the persona slide. */
  palette: [string, string, string];
}

export interface WrappedMovieHighlight {
  movieId: number;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  rating: number | null;
  liked: boolean;
  times: number;
  releaseYear: number | null;
  lastWatched: string;
}

export interface WrappedShowHighlight {
  seriesId: number;
  name: string;
  episodes: number;
  uniqueEpisodes: number;
  minutes: number;
  stillPath: string | null;
}

export interface WrappedRatings {
  count: number;
  /** 0–5, one decimal. */
  average: number;
  /** Logs per star bucket: index 0 = ★1 … index 4 = ★5 (half stars round up). */
  buckets: number[];
  /** 0–100, how generous the average is. */
  generosity: number;
  label: string;
  blurb: string;
}

export interface WrappedData {
  year: number;
  /** True while the year is still running (the deck says "so far"). */
  isPartialYear: boolean;
  totalLogs: number;
  movieLogs: number;
  uniqueMovies: number;
  episodeLogs: number;
  uniqueShows: number;
  minutes: number;
  hours: number;
  /** minutes / 1440, one decimal. */
  days: number;
  /** Logs without a runtime — they count, but add no time. */
  missingRuntimeLogs: number;
  rewatches: number;
  mostRewatched: { title: string; times: number; kind: 'movie' | 'show'; posterPath: string | null } | null;
  genres: { name: string; count: number; share: number }[];
  distinctGenres: number;
  persona: WrappedPersona;
  topMovie: WrappedMovieHighlight | null;
  /** Up to 5, best first — for the poster fan. */
  topMovies: WrappedMovieHighlight[];
  topShow: WrappedShowHighlight | null;
  topShows: WrappedShowHighlight[];
  /** Logs per month, Jan..Dec. */
  months: number[];
  busiestMonth: { index: number; count: number } | null;
  /** Logs per weekday, Sun..Sat. */
  weekdays: number[];
  busiestWeekday: { index: number; count: number } | null;
  weekendShare: number;
  streak: { days: number; start: string; end: string } | null;
  biggestDay: { date: string; count: number } | null;
  ratings: WrappedRatings | null;
  favoriteDecade: { decade: number; count: number } | null;
  likes: number;
  reviews: number;
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTH_SHORT = MONTH_NAMES.map(m => m.slice(0, 3));
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ── Date helpers (local calendar days) ──

const parse = (iso: string): Date | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Days since epoch for a local calendar day (DST-proof). */
const dayNumber = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};

/** Years that have at least one log, newest first. */
export const availableWrappedYears = (movies: WatchedMovie[], episodes: WatchedEpisode[]): number[] => {
  const years = new Set<number>();
  for (const e of [...movies, ...episodes]) {
    const d = parse(e.watchedDate);
    if (d) years.add(d.getFullYear());
  }
  return [...years].sort((a, b) => b - a);
};

/** The current year if it has logs, otherwise the most recent year that does. */
export const defaultWrappedYear = (years: number[], now: Date = new Date()): number =>
  years.includes(now.getFullYear()) ? now.getFullYear() : years[0] ?? now.getFullYear();

// ── Genres ──

const GENRE_ALIASES: Record<string, string> = {
  'Science Fiction': 'Sci-Fi',
  'Sci-Fi & Fantasy': 'Sci-Fi',
  'Action & Adventure': 'Action',
  'War & Politics': 'War',
  'TV Movie': 'TV Movie',
};
const canonicalGenre = (g: string) => GENRE_ALIASES[g] ?? g;

const GENRE_PERSONAS: Record<string, Omit<WrappedPersona, 'reason'>> = {
  'Sci-Fi': { id: 'scifi', title: 'The Sci-Fi Explorer', tagline: 'Other worlds, other timelines. Earth is overrated.', icon: 'planet', palette: ['#030A1C', '#123B8C', '#2DD4A8'] },
  Horror: { id: 'horror', title: 'The Fearless One', tagline: 'Lights off, volume up. Jump scares work on other people.', icon: 'skull', palette: ['#0D0204', '#5C0A14', '#EF6461'] },
  Comedy: { id: 'comedy', title: 'The Laugh Chaser', tagline: 'If it doesn’t make you laugh, why watch it?', icon: 'happy', palette: ['#140D02', '#8A5A0E', '#F7C948'] },
  Drama: { id: 'drama', title: 'The Drama Devotee', tagline: 'Big feelings, slow burns, and the occasional ugly cry.', icon: 'rose', palette: ['#12040C', '#5E1747', '#E74C6F'] },
  Animation: { id: 'animation', title: 'The Animation Aficionado', tagline: 'Every frame drawn with care, and you noticed.', icon: 'color-palette', palette: ['#06081A', '#3A2D9C', '#F78FB3'] },
  Documentary: { id: 'docs', title: 'The Truth Seeker', tagline: 'Real stories beat made-up ones, most of the time.', icon: 'earth', palette: ['#03120C', '#145A3E', '#7BE0B5'] },
  Action: { id: 'action', title: 'The Adrenaline Junkie', tagline: 'Explosions, chases and one-liners. Pure fuel.', icon: 'flash', palette: ['#140604', '#7A250E', '#F7A44C'] },
  Romance: { id: 'romance', title: 'The Hopeless Romantic', tagline: 'You’re here for the slow burn and the happy ending.', icon: 'heart', palette: ['#14040A', '#6B1238', '#FF8FA3'] },
  Crime: { id: 'crime', title: 'The Case Cracker', tagline: 'You guessed the twist. You always guess the twist.', icon: 'search', palette: ['#05070D', '#1F2A44', '#C8A555'] },
  Thriller: { id: 'crime', title: 'The Case Cracker', tagline: 'Edge of the seat is your natural habitat.', icon: 'search', palette: ['#05070D', '#1F2A44', '#C8A555'] },
  Mystery: { id: 'crime', title: 'The Case Cracker', tagline: 'You guessed the twist. You always guess the twist.', icon: 'search', palette: ['#05070D', '#1F2A44', '#C8A555'] },
};

// ── Ratings ──

const ratingPersonality = (avg: number): { label: string; blurb: string } => {
  if (avg >= 4.25) return { label: 'Generous', blurb: 'You hand out stars like candy, and honestly? Good for you.' };
  if (avg >= 3.5) return { label: 'Warm', blurb: 'You know a good time when you see one.' };
  if (avg >= 2.75) return { label: 'Balanced', blurb: 'Fair, measured, impossible to impress cheaply.' };
  return { label: 'Tough crowd', blurb: 'Stars are earned, not given. Directors fear you.' };
};

// ── Main ──

const round1 = (n: number) => Math.round(n * 10) / 10;

export const buildWrapped = (
  year: number,
  allMovies: WatchedMovie[],
  allEpisodes: WatchedEpisode[],
  now: Date = new Date(),
): WrappedData => {
  const inYear = <T extends { watchedDate: string }>(list: T[]) =>
    list.filter(e => parse(e.watchedDate)?.getFullYear() === year);
  return summarize(year, inYear(allMovies), inYear(allEpisodes), now);
};

/**
 * The viewer persona across every log ever made — the same rules as Wrapped,
 * so the You tab and Wrapped always speak the same language.
 */
export const allTimePersona = (movies: WatchedMovie[], episodes: WatchedEpisode[]): WrappedPersona =>
  summarize(null, movies.filter(e => parse(e.watchedDate)), episodes.filter(e => parse(e.watchedDate)), new Date()).persona;

/** Every metric for an already-filtered set of logs. `year` null = all time. */
const summarize = (
  year: number | null,
  movies: WatchedMovie[],
  episodes: WatchedEpisode[],
  now: Date,
): WrappedData => {
  const totalLogs = movies.length + episodes.length;

  // ── Time ──
  let minutes = 0;
  let missingRuntimeLogs = 0;
  for (const e of [...movies, ...episodes]) {
    const rt = typeof e.runtime === 'number' && e.runtime > 0 ? e.runtime : 0;
    if (rt === 0) missingRuntimeLogs++;
    minutes += rt;
  }

  // ── Calendar ──
  const months = new Array(12).fill(0);
  const weekdays = new Array(7).fill(0);
  const perDay = new Map<string, number>();
  for (const e of [...movies, ...episodes]) {
    const d = parse(e.watchedDate);
    if (!d) continue;
    months[d.getMonth()]++;
    weekdays[d.getDay()]++;
    const k = dayKey(d);
    perDay.set(k, (perDay.get(k) ?? 0) + 1);
  }
  const argmax = (arr: number[]) => {
    let best = -1;
    arr.forEach((v, i) => { if (v > 0 && (best === -1 || v > arr[best])) best = i; });
    return best === -1 ? null : { index: best, count: arr[best] };
  };
  const weekendShare = totalLogs > 0 ? (weekdays[0] + weekdays[6]) / totalLogs : 0;

  let biggestDay: WrappedData['biggestDay'] = null;
  for (const [date, count] of perDay) {
    if (!biggestDay || count > biggestDay.count || (count === biggestDay.count && date < biggestDay.date)) {
      biggestDay = { date, count };
    }
  }

  let streak: WrappedData['streak'] = null;
  const days = [...perDay.keys()].sort();
  if (days.length > 0) {
    let runStart = days[0];
    let best = { days: 1, start: days[0], end: days[0] };
    let run = 1;
    for (let i = 1; i < days.length; i++) {
      if (dayNumber(days[i]) - dayNumber(days[i - 1]) === 1) {
        run++;
      } else {
        run = 1;
        runStart = days[i];
      }
      if (run > best.days) best = { days: run, start: runStart, end: days[i] };
    }
    streak = best;
  }

  // ── Genres ──
  const genreCounts = new Map<string, number>();
  let logsWithGenres = 0;
  for (const e of [...movies, ...episodes]) {
    const gs = [...new Set((e.genres ?? []).map(canonicalGenre))];
    if (gs.length) logsWithGenres++;
    gs.forEach(g => genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1));
  }
  const genres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name, count]) => ({ name, count, share: logsWithGenres > 0 ? count / logsWithGenres : 0 }));

  // ── Movies ──
  const byMovie = new Map<number, WrappedMovieHighlight>();
  for (const m of movies) {
    const cur = byMovie.get(m.movieId);
    const released = parseInt((m.releaseDate || '').slice(0, 4), 10);
    if (!cur) {
      byMovie.set(m.movieId, {
        movieId: m.movieId,
        title: m.title,
        posterPath: m.posterPath ?? null,
        backdropPath: m.backdropPath ?? null,
        rating: m.rating,
        liked: !!m.liked,
        times: 1,
        releaseYear: Number.isFinite(released) ? released : null,
        lastWatched: m.watchedDate,
      });
    } else {
      cur.times++;
      cur.liked = cur.liked || !!m.liked;
      if (m.rating !== null && (cur.rating === null || m.rating > cur.rating)) cur.rating = m.rating;
      if (m.watchedDate > cur.lastWatched) cur.lastWatched = m.watchedDate;
      if (!cur.posterPath && m.posterPath) cur.posterPath = m.posterPath;
    }
  }
  const topMovies = [...byMovie.values()].sort((a, b) =>
    (b.rating ?? -1) - (a.rating ?? -1)
    || Number(b.liked) - Number(a.liked)
    || b.times - a.times
    || b.lastWatched.localeCompare(a.lastWatched),
  ).slice(0, 5);

  // ── Shows ──
  const byShow = new Map<number, WrappedShowHighlight & { eps: Set<number> }>();
  for (const e of episodes) {
    const cur = byShow.get(e.seriesId) ?? {
      seriesId: e.seriesId,
      name: e.seriesName || 'Untitled show',
      episodes: 0,
      uniqueEpisodes: 0,
      minutes: 0,
      stillPath: null,
      eps: new Set<number>(),
    };
    cur.episodes++;
    cur.eps.add(e.episodeId);
    cur.minutes += e.runtime && e.runtime > 0 ? e.runtime : 0;
    if (!cur.stillPath && e.stillPath) cur.stillPath = e.stillPath;
    if (e.seriesName && cur.name === 'Untitled show') cur.name = e.seriesName;
    byShow.set(e.seriesId, cur);
  }
  const topShows: WrappedShowHighlight[] = [...byShow.values()]
    .sort((a, b) => b.episodes - a.episodes || b.minutes - a.minutes || a.name.localeCompare(b.name))
    .slice(0, 3)
    .map(({ eps, ...s }) => ({ ...s, uniqueEpisodes: eps.size }));

  // ── Rewatches (flagged only) ──
  const rewatchMovies = movies.filter(m => m.rewatch);
  const rewatchEpisodes = episodes.filter(e => e.rewatch);
  const tally = new Map<string, NonNullable<WrappedData['mostRewatched']>>();
  rewatchMovies.forEach(m => {
    const k = `m${m.movieId}`;
    const cur = tally.get(k) ?? { title: m.title, times: 0, kind: 'movie' as const, posterPath: m.posterPath ?? null };
    tally.set(k, { ...cur, times: cur.times + 1 });
  });
  rewatchEpisodes.forEach(e => {
    const k = `s${e.seriesId}`;
    const cur = tally.get(k) ?? { title: e.seriesName || 'Untitled show', times: 0, kind: 'show' as const, posterPath: null };
    tally.set(k, { ...cur, times: cur.times + 1 });
  });
  const mostRewatched = [...tally.values()].sort((a, b) => b.times - a.times || a.title.localeCompare(b.title))[0] ?? null;
  const rewatches = rewatchMovies.length + rewatchEpisodes.length;

  // ── Ratings ──
  const rated = [...movies, ...episodes]
    .map(e => e.rating)
    .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r >= 0 && r <= 5);
  let ratings: WrappedRatings | null = null;
  if (rated.length > 0) {
    const average = round1(rated.reduce((s, r) => s + r, 0) / rated.length);
    const buckets = [0, 0, 0, 0, 0];
    rated.forEach(r => { buckets[Math.min(5, Math.max(1, Math.ceil(r))) - 1]++; });
    ratings = { count: rated.length, average, buckets, generosity: Math.round((average / 5) * 100), ...ratingPersonality(average) };
  }

  // ── Release decades (distinct movies) ──
  const decades = new Map<number, number>();
  byMovie.forEach(m => {
    if (m.releaseYear && m.releaseYear > 1870) {
      const d = Math.floor(m.releaseYear / 10) * 10;
      decades.set(d, (decades.get(d) ?? 0) + 1);
    }
  });
  const decadeTop = [...decades.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];

  const partial: Omit<WrappedData, 'persona'> = {
    year: year ?? now.getFullYear(),
    isPartialYear: year === null || year === now.getFullYear(),
    totalLogs,
    movieLogs: movies.length,
    uniqueMovies: byMovie.size,
    episodeLogs: episodes.length,
    uniqueShows: byShow.size,
    minutes,
    hours: Math.round(minutes / 60),
    days: round1(minutes / 1440),
    missingRuntimeLogs,
    rewatches,
    mostRewatched,
    genres,
    distinctGenres: genreCounts.size,
    topMovie: topMovies[0] ?? null,
    topMovies,
    topShow: topShows[0] ?? null,
    topShows,
    months,
    busiestMonth: argmax(months),
    weekdays,
    busiestWeekday: argmax(weekdays),
    weekendShare,
    streak,
    biggestDay,
    ratings,
    favoriteDecade: decadeTop ? { decade: decadeTop[0], count: decadeTop[1] } : null,
    likes: [...movies, ...episodes].filter(e => e.liked).length,
    reviews: [...movies, ...episodes].filter(e => (e.review ?? '').trim().length > 0).length,
  };

  return { ...partial, persona: pickPersona(partial) };
};

// ── Persona ──

const pct = (n: number) => `${Math.round(n * 100)}%`;

export const pickPersona = (d: Omit<WrappedData, 'persona'>): WrappedPersona => {
  const total = d.totalLogs;
  if (total < 3) {
    return {
      id: 'fresh', title: 'The Fresh Start', icon: 'sparkles',
      tagline: 'Every great diary starts with a few pages.',
      reason: total === 0 ? 'Nothing logged yet' : `${total} log${total === 1 ? '' : 's'} so far`,
      palette: ['#07070B', '#2A2350', '#C8A555'],
    };
  }
  if (d.episodeLogs / total >= 0.75 && d.topShow && d.topShow.episodes >= 8) {
    return {
      id: 'binge', title: 'The Binge Machine', icon: 'tv',
      tagline: '“Just one more episode” was a lie you told yourself a lot.',
      reason: `${d.topShow.episodes} episodes of ${d.topShow.name}`,
      palette: ['#050B1A', '#1D3A8A', '#5BA8FF'],
    };
  }
  if (d.ratings && d.ratings.count >= 5 && d.ratings.average <= 2.75) {
    return {
      id: 'critic', title: 'The Tough Critic', icon: 'glasses',
      tagline: 'Five stars? Earn them.',
      reason: `Average rating ${d.ratings.average.toFixed(1)} / 5`,
      palette: ['#0A0A14', '#2E2E52', '#B8B5AD'],
    };
  }
  if (d.rewatches >= 3 && d.rewatches / total >= 0.2) {
    return {
      id: 'comfort', title: 'The Comfort Rewatcher', icon: 'repeat',
      tagline: 'Why gamble on something new when you know what you love?',
      reason: `${d.rewatches} rewatches, ${pct(d.rewatches / total)} of your log`,
      palette: ['#0E0820', '#4B2FA8', '#8B7CF6'],
    };
  }
  const top = d.genres[0];
  if (top && top.share >= 0.35 && GENRE_PERSONAS[top.name]) {
    return { ...GENRE_PERSONAS[top.name], reason: `${top.name} in ${pct(top.share)} of your watches` };
  }
  if (d.ratings && d.ratings.count >= 5 && d.ratings.average >= 4.25) {
    return {
      id: 'fan', title: 'The Big-Hearted Fan', icon: 'heart-circle',
      tagline: 'You find something to love in almost everything.',
      reason: `Average rating ${d.ratings.average.toFixed(1)} / 5`,
      palette: ['#14040A', '#6B1238', '#FF8FA3'],
    };
  }
  if (d.distinctGenres >= 8) {
    return {
      id: 'hopper', title: 'The Genre Hopper', icon: 'shuffle',
      tagline: 'No comfort zone. Just vibes.',
      reason: `${d.distinctGenres} different genres`,
      palette: ['#0B0820', '#3B1D8F', '#F7A44C'],
    };
  }
  if (total >= 6 && d.weekendShare >= 0.6) {
    return {
      id: 'weekend', title: 'The Weekend Warrior', icon: 'sunny',
      tagline: 'Saturdays are sacred. So are Sundays.',
      reason: `${pct(d.weekendShare)} of your watches on weekends`,
      palette: ['#140A02', '#8A3B0E', '#F7C948'],
    };
  }
  if (d.movieLogs / total >= 0.7) {
    return {
      id: 'cinephile', title: 'The Cinephile', icon: 'film',
      tagline: 'Two hours, one story, no cliffhangers. Perfect.',
      reason: `${d.movieLogs} movies, ${pct(d.movieLogs / total)} of your log`,
      palette: ['#120D04', '#6B4E12', '#C8A555'],
    };
  }
  return {
    id: 'balanced', title: 'The Balanced Viewer', icon: 'git-compare',
    tagline: 'Movies on Friday, a series on Sunday. Best of both worlds.',
    reason: `${d.movieLogs} movies and ${d.episodeLogs} episodes`,
    palette: ['#05140F', '#0E5E4B', '#2DD4A8'],
  };
};

// ── Formatting helpers shared by the slides ──

export const formatNumber = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const formatDayKey = (key: string) => {
  const [, m, d] = key.split('-').map(Number);
  return `${MONTH_SHORT[m - 1]} ${d}`;
};

/** One shareable text summary of the year. */
export const wrappedShareText = (d: WrappedData) => {
  const lines = [
    `My ${d.year}${d.isPartialYear ? ' so far' : ''} on Sidetrack`,
    `${formatNumber(d.hours)} hour${d.hours === 1 ? '' : 's'} watched`,
    `${d.uniqueMovies} movie${d.uniqueMovies === 1 ? '' : 's'} · ${d.episodeLogs} episode${d.episodeLogs === 1 ? '' : 's'}`,
  ];
  if (d.genres[0]) lines.push(`Top genre: ${d.genres[0].name}`);
  if (d.topMovie) lines.push(`Top movie: ${d.topMovie.title}`);
  if (d.topShow) lines.push(`Top show: ${d.topShow.name}`);
  lines.push(`Persona: ${d.persona.title}`);
  return lines.join('\n');
};
