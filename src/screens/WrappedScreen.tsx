/**
 * Sidetrack Wrapped — a story-style year in review.
 *
 * Reads the diary straight from the store (no async stats load), builds the
 * year's WrappedData, and plays only the slides the data can honestly fill:
 * no genres → no genre slide, fewer than 3 ratings → no rating slide, etc.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Platform, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { FONTS, SPACING } from '../constants/theme';
import { useAppStore } from '../store/appStore';
import { tmdbService } from '../services/tmdbService';
import {
  availableWrappedYears, buildWrapped, defaultWrappedYear, wrappedShareText, WrappedData,
} from '../services/WrappedService';
import { AuroraBackground, Palette } from '../components/wrapped/AuroraBackground';
import { MotionContext, Rise } from '../components/wrapped/motion';
import { StorySlide, StoryPlayer, useStory } from '../components/wrapped/StoryPlayer';
import {
  GenresSlide, IntroSlide, NumbersSlide, PersonaSlide, PosterMap, RatingsSlide, RewatchSlide, RhythmSlide,
  SummarySlide, TopMovieSlide, TopShowSlide,
} from '../components/wrapped/slides';

interface WrappedScreenProps {
  onClose: () => void;
}

const P: Record<string, Palette> = {
  intro: ['#0B0820', '#3B1D8F', '#C8A555'],
  numbers: ['#03120D', '#0E5E4B', '#2DD4A8'],
  genres: ['#170617', '#7A1F5C', '#EF6461'],
  movie: ['#120D04', '#6B4E12', '#C8A555'],
  show: ['#050B1A', '#1D3A8A', '#5BA8FF'],
  rhythm: ['#140A02', '#8A3B0E', '#F7A44C'],
  ratings: ['#0A0A14', '#3B2E8F', '#8B7CF6'],
  rewatch: ['#0E0820', '#4B2FA8', '#8B7CF6'],
  summary: ['#07070B', '#2A2350', '#C8A555'],
};

/** Show posters aren't stored on episode logs: fetch them (cached) for the top shows. */
const useShowPosters = (data: WrappedData | null): PosterMap => {
  const currentlyWatching = useAppStore(s => s.currentlyWatching);
  const ids = useMemo(() => (data?.topShows ?? []).map(s => s.seriesId), [data]);
  const results = useQueries({
    queries: ids.map(id => ({
      queryKey: ['tv', id],
      queryFn: () => tmdbService.getTVShowDetails(id),
      staleTime: Infinity,
      retry: false,
    })),
  });
  return useMemo(() => {
    const map: PosterMap = {};
    ids.forEach((id, i) => {
      const fetched = (results[i]?.data as { poster_path?: string | null } | null | undefined)?.poster_path;
      const known = currentlyWatching.find(c => c.seriesId === id)?.posterPath;
      map[id] = fetched ?? known ?? null;
    });
    return map;
    // results is a new array each render; key off the poster values instead.
  }, [ids, currentlyWatching, results.map(r => (r.data as { poster_path?: string } | null | undefined)?.poster_path).join('|')]);
};

export const WrappedScreen: React.FC<WrappedScreenProps> = ({ onClose }) => {
  const movies = useAppStore(s => s.watchedMovies);
  const episodes = useAppStore(s => s.watchedEpisodes);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  const years = useMemo(() => availableWrappedYears(movies, episodes), [movies, episodes]);
  const [year, setYear] = useState(() => defaultWrappedYear(years));
  const data = useMemo(() => (years.length ? buildWrapped(year, movies, episodes) : null), [year, years, movies, episodes]);
  const posters = useShowPosters(data);
  const motion = useMemo(() => ({ reduceMotion }), [reduceMotion]);
  const slides = useMemo(
    () => (data && data.totalLogs > 0 ? buildDeck(data, years, setYear, posters, onClose) : []),
    [data, years, posters, onClose],
  );

  return (
    <MotionContext.Provider value={motion}>
      <View style={styles.overlay}>
        {slides.length > 0 ? (
          <StoryPlayer key={year} title={`Wrapped ${year}`} onClose={onClose} slides={slides} />
        ) : (
          <EmptyWrapped onClose={onClose} />
        )}
      </View>
    </MotionContext.Provider>
  );
};

/** Pick the slides this year's data can fill, in story order. */
const buildDeck = (
  d: WrappedData,
  years: number[],
  setYear: (y: number) => void,
  posters: PosterMap,
  onClose: () => void,
): StorySlide[] => {
  const slides: StorySlide[] = [];
  const add = (key: string, label: string, palette: Palette, duration: number | null, render: () => React.ReactNode) =>
    slides.push({ key, label, palette, duration, render });

  add('intro', `Sidetrack Wrapped ${d.year}. ${d.totalLogs} logs.`, P.intro, 6000,
    () => <IntroSlide d={d} accent={P.intro[2]} years={years} onPickYear={setYear} />);
  add('numbers', `${d.hours} hours watched. ${d.uniqueMovies} movies, ${d.episodeLogs} episodes.`, P.numbers, 8500,
    () => <NumbersSlide d={d} accent={P.numbers[2]} />);
  if (d.genres.length > 0) {
    add('genres', `Top genre: ${d.genres[0].name}.`, P.genres, 8000, () => <GenresSlide d={d} accent={P.genres[2]} />);
  }
  if (d.topMovie) {
    add('movie', `Top movie: ${d.topMovie.title}.`, P.movie, 9000, () => <TopMovieSlide d={d} accent={P.movie[2]} />);
  }
  if (d.topShow) {
    add('show', `Top show: ${d.topShow.name}, ${d.topShow.episodes} episodes.`, P.show, 8500,
      () => <TopShowSlide d={d} accent={P.show[2]} posters={posters} />);
  }
  if (d.totalLogs >= 5 && d.busiestMonth) {
    add('rhythm', 'Your watching rhythm.', P.rhythm, 8500, () => <RhythmSlide d={d} accent={P.rhythm[2]} />);
  }
  if (d.ratings && d.ratings.count >= 3) {
    add('ratings', `Average rating ${d.ratings.average} out of 5. ${d.ratings.label}.`, P.ratings, 9500,
      () => <RatingsSlide d={d} accent={P.ratings[2]} />);
  }
  if (d.rewatches > 0) {
    add('rewatch', `${d.rewatches} rewatches.`, P.rewatch, 7500, () => <RewatchSlide d={d} accent={P.rewatch[2]} />);
  }
  if (d.totalLogs >= 3) {
    add('persona', `Your persona: ${d.persona.title}. ${d.persona.tagline}`, d.persona.palette, 8000, () => <PersonaSlide d={d} />);
  }
  add('summary', `Summary of your ${d.year}.`, P.summary, null, () => <SummaryWithControls d={d} posters={posters} onClose={onClose} />);
  return slides;
};

const SummaryWithControls: React.FC<{ d: WrappedData; posters: PosterMap; onClose: () => void }> = ({ d, posters, onClose }) => {
  const { goTo } = useStory();
  const [note, setNote] = useState<string | null>(null);
  const share = useCallback(async () => {
    const message = wrappedShareText(d);
    const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
      { clipboard?: { writeText: (t: string) => Promise<void> } } | undefined;
    try {
      await Share.share({ title: `My ${d.year} on Sidetrack`, message });
      return;
    } catch {
      // Web without a share sheet, or the user's browser blocked it: fall back to the clipboard.
    }
    try {
      if (Platform.OS === 'web' && nav?.clipboard) {
        await nav.clipboard.writeText(message);
        setNote('Copied your summary to the clipboard');
        return;
      }
    } catch { /* fall through */ }
    setNote('Sharing isn\u2019t available here');
  }, [d]);
  return <SummarySlide d={d} posters={posters} onShare={share} onReplay={() => goTo(0)} onClose={onClose} shareNote={note} />;
};

const EmptyWrapped: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.empty}>
      <AuroraBackground palette={P.intro} />
      <TouchableOpacity onPress={onClose} style={[styles.close, { top: insets.top + SPACING.s }]} accessibilityRole="button" accessibilityLabel="Close">
        <Ionicons name="close" size={22} color="#fff" />
      </TouchableOpacity>
      <Rise from="zoom"><Ionicons name="sparkles" size={56} color="#C8A555" /></Rise>
      <Rise delay={150}><Text style={styles.emptyTitle}>Your Wrapped starts with one log</Text></Rise>
      <Rise delay={300}>
        <Text style={styles.emptyBody}>Log a movie or an episode and your year in review builds itself: hours, genres, top picks and your viewer persona.</Text>
      </Rise>
      <Rise delay={450}>
        <TouchableOpacity onPress={onClose} style={styles.emptyBtn} accessibilityRole="button">
          <Text style={styles.emptyBtnText}>Start logging</Text>
        </TouchableOpacity>
      </Rise>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 100, backgroundColor: '#050508' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xl, gap: SPACING.m },
  close: { position: 'absolute', right: SPACING.m, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
  emptyTitle: { fontFamily: FONTS.display, fontSize: 28, lineHeight: 34, color: '#fff', textAlign: 'center' },
  emptyBody: { fontFamily: FONTS.body, fontSize: 15, lineHeight: 22, color: 'rgba(255,255,255,0.72)', textAlign: 'center' },
  emptyBtn: { marginTop: SPACING.s, height: 48, paddingHorizontal: 28, borderRadius: 24, backgroundColor: '#fff', justifyContent: 'center' },
  emptyBtnText: { fontFamily: FONTS.heading, fontSize: 16, color: '#07070B' },
});
