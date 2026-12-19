/**
 * The Wrapped slides. Each one animates in on mount (the player remounts the
 * current slide on every visit) and reads only from WrappedData, which only
 * holds numbers derived from the user's own logs.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { FONTS, SPACING } from '../../constants/theme';
import { tmdbService } from '../../services/tmdbService';
import {
  MONTH_NAMES, MONTH_SHORT, WEEKDAY_NAMES, WrappedData, WrappedMovieHighlight, formatDayKey, formatNumber,
} from '../../services/WrappedService';
import { FadeImage } from '../FadeImage';
import { Burst, CountUp, GrowBar, KineticText, Rise, SPRING, useEntrance, useLoop, useReduceMotion } from './motion';

const WHITE = '#FFFFFF';
const SOFT = 'rgba(255,255,255,0.72)';
const FAINT = 'rgba(255,255,255,0.45)';
const GLASS = 'rgba(255,255,255,0.08)';
const GLASS_BORDER = 'rgba(255,255,255,0.14)';
const CONFETTI = ['#C8A555', '#2DD4A8', '#8B7CF6', '#EF6461', '#F7C948', '#FFFFFF'];

type IconName = React.ComponentProps<typeof Ionicons>['name'];
export type PosterMap = Record<number, string | null>;

const useScale = () => {
  const { width, height } = useWindowDimensions();
  const w = Math.min(width, 520);
  return { w, h: height, hero: Math.min(w * 0.26, 120) };
};

// ── Shared bits ──

const Overline: React.FC<{ text: string; color?: string; delay?: number }> = ({ text, color = SOFT, delay = 0 }) => (
  <Rise delay={delay} distance={14}>
    <Text style={[s.overline, { color }]}>{text}</Text>
  </Rise>
);

const Page: React.FC<{ children: React.ReactNode; center?: boolean }> = ({ children, center }) => (
  <View style={[s.page, center && s.pageCenter]} pointerEvents="box-none">{children}</View>
);

const Poster: React.FC<{ path: string | null; width: number; radius?: number; label?: string }> = ({ path, width, radius = 12, label }) => (
  <View style={[s.poster, { width, height: width * 1.5, borderRadius: radius }]} accessibilityLabel={label}>
    {path ? (
      <FadeImage source={tmdbService.getImageSource(path, 'w342')} style={StyleSheet.absoluteFill} showSkeleton={false} />
    ) : (
      <View style={[StyleSheet.absoluteFill, s.posterEmpty]}>
        <Ionicons name="film-outline" size={width * 0.3} color={FAINT} />
        {label ? <Text style={s.posterEmptyText} numberOfLines={3}>{label}</Text> : null}
      </View>
    )}
  </View>
);

const Fact: React.FC<{ icon: IconName; title: string; body: string; delay: number; tint: string }> = ({ icon, title, body, delay, tint }) => (
  <Rise delay={delay} from="right" style={s.fact}>
    <View style={[s.factIcon, { backgroundColor: tint + '33' }]}>
      <Ionicons name={icon} size={18} color={tint} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={s.factTitle}>{title}</Text>
      <Text style={s.factBody}>{body}</Text>
    </View>
  </Rise>
);

/** Columns that grow up from the baseline, one after another. */
const Columns: React.FC<{ values: number[]; labels: string[]; highlight: number | null; tint: string; height: number; delay?: number }> = ({
  values, labels, highlight, tint, height, delay = 0,
}) => {
  const max = Math.max(1, ...values);
  return (
    <View style={[s.columns, { height: height + 22 }]}>
      {values.map((v, i) => (
        <View key={i} style={s.columnWrap}>
          <Column fraction={v / max} delay={delay + i * 45} height={height} color={i === highlight ? tint : 'rgba(255,255,255,0.28)'} />
          <Text style={[s.columnLabel, i === highlight && { color: WHITE }]}>{labels[i]}</Text>
        </View>
      ))}
    </View>
  );
};

const Column: React.FC<{ fraction: number; delay: number; height: number; color: string }> = ({ fraction, delay, height, color }) => {
  const v = useEntrance(delay);
  const f = Number.isFinite(fraction) ? fraction : 0;
  const h = f > 0 ? Math.max(6, height * f) : 3;
  return (
    <View style={{ height, justifyContent: 'flex-end' }}>
      <Animated.View
        style={{
          height: h,
          borderRadius: 6,
          backgroundColor: f > 0 ? color : 'rgba(255,255,255,0.14)',
          transformOrigin: 'bottom',
          transform: [{ scaleY: v.interpolate({ inputRange: [0, 1], outputRange: [0.02, 1] }) }],
        }}
      />
    </View>
  );
};

// ── 1. Intro ──

const DropChar: React.FC<{ ch: string; delay: number; size: number; color: string }> = ({ ch, delay, size, color }) => {
  const v = useEntrance(delay, { damping: 11, stiffness: 120, mass: 1 });
  return (
    <Animated.Text
      style={[s.yearDigit, {
        fontSize: size, lineHeight: size * 1.05, color,
        opacity: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-size, 0] }) },
          { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-18deg', '0deg'] }) },
        ],
      }]}
    >
      {ch}
    </Animated.Text>
  );
};

export const IntroSlide: React.FC<{
  d: WrappedData; accent: string; years: number[]; onPickYear: (y: number) => void;
}> = ({ d, accent, years, onPickYear }) => {
  const { w } = useScale();
  const pulse = useLoop(2200);
  const size = Math.min(w * 0.3, 150);
  return (
    <Page center>
      <Overline text="Sidetrack Wrapped" delay={100} color={accent} />
      <View style={s.yearRow} accessible accessibilityLabel={String(d.year)}>
        {String(d.year).split('').map((ch, i) => (
          <DropChar key={i} ch={ch} delay={250 + i * 110} size={size} color={WHITE} />
        ))}
      </View>
      <KineticText
        text={d.isPartialYear ? 'Your year in movies & TV, so far.' : 'Your year in movies & TV.'}
        style={s.introLine}
        delay={800}
        center
      />
      <Rise delay={1300}>
        <Text style={s.introSub}>{formatNumber(d.totalLogs)} logs. Let's see what they say about you.</Text>
      </Rise>
      {years.length > 1 && (
        <Rise delay={1500} style={s.yearChips}>
          {years.map(y => (
            <TouchableOpacity
              key={y}
              onPress={() => { Haptics.selectionAsync().catch(() => {}); onPickYear(y); }}
              style={[s.yearChip, y === d.year && { backgroundColor: WHITE }]}
              accessibilityRole="button"
              accessibilityState={{ selected: y === d.year }}
              accessibilityLabel={`Show ${y}`}
            >
              <Text style={[s.yearChipText, y === d.year && { color: '#07070B' }]}>{y}</Text>
            </TouchableOpacity>
          ))}
        </Rise>
      )}
      <Animated.View style={[s.tapHint, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.9] }) }]}>
        <Text style={s.tapHintText}>Tap to begin</Text>
        <Ionicons name="chevron-forward" size={14} color={WHITE} />
      </Animated.View>
    </Page>
  );
};

// ── 2. Big numbers ──

export const NumbersSlide: React.FC<{ d: WrappedData; accent: string }> = ({ d, accent }) => {
  const { w } = useScale();
  const [burst, setBurst] = useState(false);
  return (
    <Page>
      <Overline text="The big numbers" color={accent} />
      <KineticText text="This year you spent" style={s.lead} delay={150} />
      <View style={s.bigNumberWrap}>
        <CountUp
          value={d.hours}
          delay={600}
          duration={1600}
          format={formatNumber}
          style={[s.bigNumber, { fontSize: Math.min(w * 0.34, 150), color: accent }]}
          onDone={() => { if (d.hours > 0) { setBurst(true); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); } }}
        />
        {burst && <Burst colors={CONFETTI} />}
      </View>
      <Rise delay={900}>
        <Text style={s.bigUnit}>{d.hours === 1 ? 'hour' : 'hours'} watching</Text>
      </Rise>
      <Rise delay={2000}>
        <Text style={s.body}>
          {d.days >= 1 ? `That's ${d.days} full days of screen time.` : d.hours > 0 ? 'A cosy start. Plenty of year left in you.' : 'Runtime data was missing for these logs, so no hours yet.'}
        </Text>
      </Rise>
      <View style={s.tiles}>
        <Rise delay={2200} style={s.tile}>
          <Ionicons name="film" size={20} color={accent} />
          <CountUp value={d.uniqueMovies} delay={2300} duration={900} style={s.tileNumber} />
          <Text style={s.tileLabel}>{d.uniqueMovies === 1 ? 'movie' : 'movies'}</Text>
          {d.movieLogs > d.uniqueMovies && <Text style={s.tileSub}>{d.movieLogs} watches</Text>}
        </Rise>
        <Rise delay={2350} style={s.tile}>
          <Ionicons name="tv" size={20} color={accent} />
          <CountUp value={d.episodeLogs} delay={2450} duration={900} style={s.tileNumber} />
          <Text style={s.tileLabel}>{d.episodeLogs === 1 ? 'episode' : 'episodes'}</Text>
          {d.uniqueShows > 0 && <Text style={s.tileSub}>across {d.uniqueShows} show{d.uniqueShows === 1 ? '' : 's'}</Text>}
        </Rise>
      </View>
      {d.missingRuntimeLogs > 0 && (
        <Rise delay={2700}>
          <Text style={s.footnote}>{d.missingRuntimeLogs} log{d.missingRuntimeLogs === 1 ? '' : 's'} had no runtime, so {d.missingRuntimeLogs === 1 ? 'it adds' : 'they add'} no hours.</Text>
        </Rise>
      )}
    </Page>
  );
};

// ── 3. Genres ──

const GENRE_COLORS = ['#EF6461', '#F7C948', '#2DD4A8', '#8B7CF6', '#5BA8FF'];

export const GenresSlide: React.FC<{ d: WrappedData; accent: string }> = ({ d, accent }) => {
  const top = d.genres[0];
  const maxShare = Math.max(0.0001, ...d.genres.map(g => g.share));
  return (
    <Page>
      <Overline text="Your top genres" color={accent} />
      <KineticText text={`${top.name} ran your year.`} style={s.headline} delay={150} />
      <Rise delay={500}>
        <Text style={s.body}>It showed up in {Math.round(top.share * 100)}% of everything you logged.</Text>
      </Rise>
      <View style={s.genreList}>
        {d.genres.map((g, i) => (
          <Rise key={g.name} delay={800 + i * 160} from="left" style={s.genreRow}>
            <Text style={[s.genreRank, { color: GENRE_COLORS[i] }]}>{i + 1}</Text>
            <View style={{ flex: 1, gap: 6 }}>
              <View style={s.genreHead}>
                <Text style={s.genreName}>{g.name}</Text>
                <CountUp value={Math.round(g.share * 100)} delay={900 + i * 160} duration={900} format={n => `${n}%`} style={s.genrePct} />
              </View>
              <GrowBar fraction={g.share / maxShare} color={GENRE_COLORS[i]} delay={900 + i * 160} height={i === 0 ? 16 : 10} />
            </View>
          </Rise>
        ))}
      </View>
      {d.distinctGenres > d.genres.length && (
        <Rise delay={1900}>
          <Text style={s.footnote}>Plus {d.distinctGenres - d.genres.length} more genre{d.distinctGenres - d.genres.length === 1 ? '' : 's'} along the way.</Text>
        </Rise>
      )}
    </Page>
  );
};

// ── 4. Top movie: fan of posters + flip card ──

const FanPoster: React.FC<{ m: WrappedMovieHighlight; i: number; n: number; width: number }> = ({ m, i, n, width }) => {
  const v = useEntrance(250 + i * 70, { damping: 13, stiffness: 110, mass: 1 });
  const center = (n - 1) / 2;
  const offset = i - center;
  return (
    <Animated.View
      style={[s.fanItem, {
        opacity: v.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] }),
        transform: [
          { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, offset * width * 0.62] }) },
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, Math.abs(offset) * 14 + 22] }) },
          { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${offset * 9}deg`] }) },
          { scale: 0.78 },
        ],
      }]}
    >
      <Poster path={m.posterPath} width={width} label={m.title} />
    </Animated.View>
  );
};

const FlipPoster: React.FC<{ m: WrappedMovieHighlight; width: number; accent: string }> = ({ m, width, accent }) => {
  const reduce = useReduceMotion();
  const enter = useEntrance(650, { damping: 12, stiffness: 90, mass: 1 });
  const flip = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const [back, setBack] = useState(false);
  const float = useLoop(5000);

  const toggle = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const to = back ? 0 : 1;
    setBack(!back);
    if (reduce) { flip.setValue(to); return; }
    Animated.spring(flip, { toValue: to, useNativeDriver: true, damping: 14, stiffness: 120 }).start();
  };
  const squeeze = (to: number) => Animated.spring(press, { toValue: to, useNativeDriver: true, ...SPRING }).start();

  const frontRot = flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  const backRot = flip.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] });
  const frontOpacity = flip.interpolate({ inputRange: [0, 0.5, 0.51, 1], outputRange: [1, 1, 0, 0] });
  const backOpacity = flip.interpolate({ inputRange: [0, 0.5, 0.51, 1], outputRange: [0, 0, 1, 1] });
  const h = width * 1.5;

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPress={toggle}
      onPressIn={() => squeeze(0.95)}
      onPressOut={() => squeeze(1)}
      accessibilityRole="button"
      accessibilityLabel={`${m.title}. ${back ? 'Showing details' : 'Showing poster'}`}
      accessibilityHint="Flips the card"
    >
      <Animated.View
        style={{
          width, height: h,
          opacity: enter.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
          transform: [
            { perspective: 900 },
            { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [-5, 5] }) },
            { rotateY: enter.interpolate({ inputRange: [0, 1], outputRange: ['-95deg', '0deg'] }) },
            { scale: Animated.multiply(press, enter.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] })) },
          ],
        }}
      >
        <Animated.View style={[s.flipFace, { opacity: frontOpacity, transform: [{ perspective: 900 }, { rotateY: frontRot }] }]}>
          <Poster path={m.posterPath} width={width} radius={16} label={m.title} />
        </Animated.View>
        <Animated.View style={[s.flipFace, s.flipBack, { borderColor: accent, opacity: backOpacity, transform: [{ perspective: 900 }, { rotateY: backRot }] }]}>
          <Text style={s.flipTitle} numberOfLines={3}>{m.title}</Text>
          {m.rating !== null && <Stars value={m.rating} size={18} color={accent} />}
          <View style={s.flipRow}><Ionicons name="repeat" size={14} color={SOFT} /><Text style={s.flipText}>Watched {m.times}× this year</Text></View>
          {m.liked && <View style={s.flipRow}><Ionicons name="heart" size={14} color="#E74C6F" /><Text style={s.flipText}>You liked it</Text></View>}
          {m.releaseYear && <View style={s.flipRow}><Ionicons name="calendar" size={14} color={SOFT} /><Text style={s.flipText}>Released {m.releaseYear}</Text></View>}
        </Animated.View>
      </Animated.View>
    </TouchableOpacity>
  );
};

const Stars: React.FC<{ value: number; size: number; color: string; delay?: number; pop?: boolean }> = ({ value, size, color, delay = 0, pop }) => (
  <View style={s.stars} accessibilityLabel={`${value} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map(i => {
      const name: IconName = value >= i ? 'star' : value >= i - 0.5 ? 'star-half' : 'star-outline';
      const icon = <Ionicons name={name} size={size} color={value >= i - 0.5 ? color : FAINT} />;
      return pop ? <Rise key={i} from="zoom" delay={delay + i * 110}>{icon}</Rise> : <View key={i}>{icon}</View>;
    })}
  </View>
);

export const TopMovieSlide: React.FC<{ d: WrappedData; accent: string }> = ({ d, accent }) => {
  const { w } = useScale();
  const m = d.topMovie!;
  const heroW = Math.min(w * 0.46, 210);
  const others = d.topMovies.slice(1);
  return (
    <Page center>
      <Overline text={m.rating !== null ? 'Your highest-rated movie' : 'Your movie of the year'} color={accent} />
      <View style={[s.fanStage, { height: heroW * 1.5 + 40 }]}>
        {others.map((o, i) => <FanPoster key={o.movieId} m={o} i={i < others.length / 2 ? i : i + 1} n={others.length + 1} width={heroW * 0.8} />)}
        <FlipPoster m={m} width={heroW} accent={accent} />
        <Burst colors={CONFETTI} delay={1100} count={18} spread={150} />
      </View>
      <KineticText text={m.title} style={s.movieTitle} delay={1100} center />
      <Rise delay={1400} style={{ alignItems: 'center', gap: 6 }}>
        {m.rating !== null ? <Stars value={m.rating} size={22} color={accent} pop delay={1400} /> : null}
        <Text style={s.bodyCenter}>
          {m.times > 1 ? `You watched it ${m.times} times this year.` : m.liked ? 'One watch, and you hit like.' : 'Your standout pick.'}
        </Text>
      </Rise>
      <Rise delay={2200}>
        <Text style={s.hint}>Tap the poster to flip it</Text>
      </Rise>
    </Page>
  );
};

// ── 5. Top show ──

export const TopShowSlide: React.FC<{ d: WrappedData; accent: string; posters: PosterMap }> = ({ d, accent, posters }) => {
  const { w } = useScale();
  const show = d.topShow!;
  const posterPath = posters[show.seriesId] ?? null;
  const float = useLoop(6000);
  const enter = useEntrance(300, { damping: 12, stiffness: 100, mass: 1 });
  const pw = Math.min(w * 0.4, 180);
  const hours = Math.round(show.minutes / 60);
  return (
    <Page>
      <Overline text="Your show of the year" color={accent} />
      <View style={s.showHero}>
        <Animated.View
          style={{
            opacity: enter,
            transform: [
              { perspective: 800 },
              { translateY: float.interpolate({ inputRange: [0, 1], outputRange: [-6, 6] }) },
              { rotate: enter.interpolate({ inputRange: [0, 1], outputRange: ['-20deg', '-4deg'] }) },
              { rotateY: float.interpolate({ inputRange: [0, 1], outputRange: ['-8deg', '8deg'] }) },
              { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
            ],
          }}
        >
          {posterPath ? (
            <Poster path={posterPath} width={pw} radius={14} label={show.name} />
          ) : show.stillPath ? (
            <View style={[s.poster, { width: pw * 1.35, height: pw * 0.76, borderRadius: 14 }]}>
              <FadeImage source={tmdbService.getImageSource(show.stillPath, 'w500')} style={StyleSheet.absoluteFill} showSkeleton={false} />
            </View>
          ) : (
            <Poster path={null} width={pw} radius={14} label={show.name} />
          )}
        </Animated.View>
        <View style={{ flex: 1, gap: 4 }}>
          <CountUp value={show.episodes} delay={700} duration={1200} style={[s.showNumber, { color: accent }]} />
          <Rise delay={900}><Text style={s.bigUnit}>episodes</Text></Rise>
        </View>
      </View>
      <KineticText text={show.name} style={s.headline} delay={1100} />
      <Rise delay={1500}>
        <Text style={s.body}>
          {hours > 0 ? `About ${formatNumber(hours)} hour${hours === 1 ? '' : 's'} together. ` : ''}
          {show.uniqueEpisodes < show.episodes
            ? `${show.uniqueEpisodes} different episodes, some more than once.`
            : 'No other show came close.'}
        </Text>
      </Rise>
      {d.topShows.length > 1 && (
        <View style={s.runnerUps}>
          <Rise delay={1900}><Text style={s.smallCaps}>Runners-up</Text></Rise>
          {d.topShows.slice(1).map((r, i) => (
            <Rise key={r.seriesId} delay={2050 + i * 140} from="right" style={s.runnerRow}>
              <Text style={s.runnerRank}>#{i + 2}</Text>
              <Text style={s.runnerName} numberOfLines={1}>{r.name}</Text>
              <Text style={s.runnerCount}>{r.episodes} ep{r.episodes === 1 ? '' : 's'}</Text>
            </Rise>
          ))}
        </View>
      )}
    </Page>
  );
};

// ── 6. Rhythm ──

export const RhythmSlide: React.FC<{ d: WrappedData; accent: string }> = ({ d, accent }) => {
  const { w } = useScale();
  const bm = d.busiestMonth;
  const wd = d.busiestWeekday;
  return (
    <Page>
      <Overline text="Your watching rhythm" color={accent} />
      <KineticText text={bm ? `${MONTH_NAMES[bm.index]} was your month.` : 'Your year, month by month.'} style={s.headline} delay={150} />
      {bm && (
        <Rise delay={450}>
          <Text style={s.body}>{bm.count} log{bm.count === 1 ? '' : 's'} in {MONTH_NAMES[bm.index]} alone.</Text>
        </Rise>
      )}
      <Columns values={d.months} labels={MONTH_SHORT.map(m => m[0])} highlight={bm?.index ?? null} tint={accent} height={Math.min(w * 0.36, 150)} delay={600} />
      <View style={s.facts}>
        {wd && (
          <Fact icon="calendar" tint={accent} delay={1400} title={`${WEEKDAY_NAMES[wd.index]}s`} body={`Your go-to day, with ${wd.count} log${wd.count === 1 ? '' : 's'}.`} />
        )}
        {d.streak && d.streak.days >= 2 && (
          <Fact icon="flame" tint="#EF6461" delay={1600} title={`${d.streak.days}-day streak`} body={`Something every day from ${formatDayKey(d.streak.start)} to ${formatDayKey(d.streak.end)}.`} />
        )}
        {d.biggestDay && d.biggestDay.count >= 2 && (
          <Fact icon="flash" tint="#F7C948" delay={1800} title={`${d.biggestDay.count} in one day`} body={`Your biggest day was ${formatDayKey(d.biggestDay.date)}.`} />
        )}
      </View>
    </Page>
  );
};

// ── 7. Ratings ──

const Meter: React.FC<{ value: number; delay: number }> = ({ value, delay }) => {
  const v = useEntrance(delay, { damping: 12, stiffness: 70, mass: 1 });
  const [w, setW] = useState(0);
  const x = (Math.max(0, Math.min(100, value)) / 100) * w;
  return (
    <View style={s.meterWrap}>
      <View style={s.meterTrack} onLayout={e => setW(e.nativeEvent.layout.width)}>
        <LinearGradient colors={['#EF6461', '#F7C948', '#2DD4A8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        <Animated.View style={[s.meterKnob, { transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-11, x - 11] }) }] }]} />
      </View>
      <View style={s.meterLabels}>
        <Text style={s.meterLabel}>Tough crowd</Text>
        <Text style={s.meterLabel}>Generous</Text>
      </View>
    </View>
  );
};

export const RatingsSlide: React.FC<{ d: WrappedData; accent: string }> = ({ d, accent }) => {
  const { w } = useScale();
  const r = d.ratings!;
  return (
    <Page>
      <Overline text="Your rating personality" color={accent} />
      <View style={s.ratingTop}>
        <CountUp value={r.average} decimals={1} delay={300} duration={1300} style={[s.ratingNumber, { fontSize: Math.min(w * 0.24, 110), color: accent }]} />
        <View style={{ gap: 6 }}>
          <Text style={s.ratingOutOf}>/ 5 average</Text>
          <Stars value={Math.round(r.average * 2) / 2} size={20} color={accent} pop delay={500} />
          <Text style={s.footnote}>across {r.count} rating{r.count === 1 ? '' : 's'}</Text>
        </View>
      </View>
      <KineticText text={r.label + '.'} style={s.headline} delay={1300} />
      <Rise delay={1600}><Text style={s.body}>{r.blurb}</Text></Rise>
      <Rise delay={1800}><Meter value={r.generosity} delay={2000} /></Rise>
      <Columns values={r.buckets} labels={['★1', '★2', '★3', '★4', '★5']} highlight={r.buckets.indexOf(Math.max(...r.buckets))} tint={accent} height={Math.min(w * 0.2, 80)} delay={2300} />
      {d.favoriteDecade && (
        <Fact icon="time" tint={accent} delay={2700} title={`The ${d.favoriteDecade.decade}s`} body={`Your favourite era, with ${d.favoriteDecade.count} movie${d.favoriteDecade.count === 1 ? '' : 's'} released then.`} />
      )}
    </Page>
  );
};

// ── 8. Rewatches ──

export const RewatchSlide: React.FC<{ d: WrappedData; accent: string }> = ({ d, accent }) => {
  const spin = useEntrance(200, { damping: 10, stiffness: 60, mass: 1 });
  const { w } = useScale();
  const mr = d.mostRewatched;
  return (
    <Page center>
      <Overline text="Comfort watches" color={accent} />
      <Animated.View
        style={[s.rewatchIcon, { borderColor: accent, transform: [
          { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['-360deg', '0deg'] }) },
          { scale: spin.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
        ] }]}
      >
        <Ionicons name="repeat" size={44} color={accent} />
      </Animated.View>
      <CountUp value={d.rewatches} delay={600} duration={1000} style={[s.bigNumber, { fontSize: Math.min(w * 0.3, 130), color: WHITE }]} />
      <KineticText text={d.rewatches === 1 ? 'time you went back for more.' : 'times you went back for more.'} style={s.introLine} delay={900} center />
      {mr && (
        <Rise delay={1500} style={s.rewatchCard}>
          {mr.posterPath ? <Poster path={mr.posterPath} width={48} radius={8} /> : <Ionicons name={mr.kind === 'movie' ? 'film' : 'tv'} size={28} color={accent} />}
          <View style={{ flex: 1 }}>
            <Text style={s.smallCaps}>Most rewatched</Text>
            <Text style={s.factTitle} numberOfLines={2}>{mr.title}</Text>
            <Text style={s.factBody}>{mr.times} rewatch{mr.times === 1 ? '' : 'es'}{mr.kind === 'show' ? ' of its episodes' : ''}</Text>
          </View>
        </Rise>
      )}
    </Page>
  );
};

// ── 9. Persona ──

export const PersonaSlide: React.FC<{ d: WrappedData }> = ({ d }) => {
  const p = d.persona;
  const accent = p.palette[2];
  const pop = useEntrance(500, { damping: 9, stiffness: 110, mass: 1 });
  const ring = useLoop(2600);
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => { setBurst(true); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); }, 900);
    return () => clearTimeout(t);
  }, []);
  return (
    <Page center>
      <Overline text="Your viewer persona" color={accent} />
      <Rise delay={150}><Text style={s.bodyCenter}>After all that, you are…</Text></Rise>
      <View style={s.personaIconStage}>
        <Animated.View style={[s.personaRing, { borderColor: accent, opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }] }]} />
        <Animated.View
          style={[s.personaIcon, { backgroundColor: accent + '33', borderColor: accent, transform: [
            { scale: pop },
            { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['-120deg', '0deg'] }) },
          ] }]}
        >
          <Ionicons name={p.icon as IconName} size={54} color={accent} />
        </Animated.View>
        {burst && <Burst colors={[accent, WHITE, '#C8A555']} count={30} spread={190} />}
      </View>
      <KineticText text={p.title} style={s.personaTitle} delay={900} stagger={110} center />
      <Rise delay={1500}><Text style={s.bodyCenter}>{p.tagline}</Text></Rise>
      <Rise delay={1800} style={[s.reasonChip, { borderColor: accent + '88' }]}>
        <Ionicons name="sparkles" size={14} color={accent} />
        <Text style={s.reasonText}>{p.reason}</Text>
      </Rise>
    </Page>
  );
};

// ── 10. Summary card ──

export const SummarySlide: React.FC<{
  d: WrappedData; posters: PosterMap; onShare: () => void; onReplay: () => void; onClose: () => void; shareNote: string | null;
}> = ({ d, posters, onShare, onReplay, onClose, shareNote }) => {
  const { w } = useScale();
  const float = useLoop(6000);
  const shimmer = useRef(new Animated.Value(0)).current;
  const reduce = useReduceMotion();
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(1400),
      Animated.timing(shimmer, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(shimmer, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [shimmer, reduce]);

  const cardW = Math.min(w - SPACING.l * 2, 400);
  const collage = [
    ...d.topMovies.map(m => ({ key: `m${m.movieId}`, path: m.posterPath, label: m.title })),
    ...d.topShows.map(sh => ({ key: `s${sh.seriesId}`, path: posters[sh.seriesId] ?? null, label: sh.name })),
  ].filter(c => c.path).slice(0, 6);
  const pw = (cardW - SPACING.m * 2 - 8 * 2) / 3;
  const stats: { label: string; value: string }[] = [
    { label: 'Hours', value: formatNumber(d.hours) },
    { label: 'Movies', value: formatNumber(d.uniqueMovies) },
    { label: 'Episodes', value: formatNumber(d.episodeLogs) },
    { label: 'Top genre', value: d.genres[0]?.name ?? '—' },
  ];

  return (
    <Page center>
      <Animated.View style={{ transform: [{ translateY: float.interpolate({ inputRange: [0, 1], outputRange: [-4, 4] }) }] }}>
        <Rise from="zoom" delay={100} style={[s.card, { width: cardW }]}>
          <LinearGradient colors={['#1A1A25', '#0B0B12']} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={[d.persona.palette[1] + 'AA', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <View style={s.cardHeader}>
            <View>
              <Text style={s.cardOverline}>Sidetrack Wrapped</Text>
              <Text style={s.cardYear}>{d.year}{d.isPartialYear ? ' so far' : ''}</Text>
            </View>
            <View style={[s.cardPersona, { borderColor: d.persona.palette[2] }]}>
              <Ionicons name={d.persona.icon as IconName} size={14} color={d.persona.palette[2]} />
              <Text style={s.cardPersonaText} numberOfLines={1}>{d.persona.title}</Text>
            </View>
          </View>

          {collage.length > 0 && (
            <View style={s.collage}>
              {collage.map((c, i) => (
                <Rise key={c.key} from="zoom" delay={300 + i * 90} style={{ transform: [{ rotate: `${(i % 2 ? 1 : -1) * 2}deg` }] }}>
                  <Poster path={c.path} width={pw} radius={8} label={c.label} />
                </Rise>
              ))}
            </View>
          )}

          <View style={s.cardStats}>
            {stats.map((st, i) => (
              <Rise key={st.label} delay={800 + i * 90} style={s.cardStat}>
                <Text style={s.cardStatValue} numberOfLines={1}>{st.value}</Text>
                <Text style={s.cardStatLabel}>{st.label}</Text>
              </Rise>
            ))}
          </View>
          {(d.topMovie || d.topShow) && (
            <Rise delay={1200} style={s.cardTops}>
              {d.topMovie && <Text style={s.cardTop} numberOfLines={1}><Text style={s.cardTopKey}>Top movie  </Text>{d.topMovie.title}</Text>}
              {d.topShow && <Text style={s.cardTop} numberOfLines={1}><Text style={s.cardTopKey}>Top show  </Text>{d.topShow.name}</Text>}
            </Rise>
          )}

          <Animated.View
            pointerEvents="none"
            style={[s.shimmer, { transform: [{ translateX: shimmer.interpolate({ inputRange: [0, 1], outputRange: [-cardW, cardW * 1.5] }) }, { rotate: '20deg' }] }]}
          >
            <LinearGradient colors={['transparent', 'rgba(255,255,255,0.14)', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        </Rise>
      </Animated.View>

      <Rise delay={1400} style={s.actions}>
        <TouchableOpacity style={s.primaryBtn} onPress={onShare} accessibilityRole="button" accessibilityLabel="Share your Wrapped">
          <Ionicons name="share-social" size={18} color="#07070B" />
          <Text style={s.primaryBtnText}>Share</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.ghostBtn} onPress={onReplay} accessibilityRole="button" accessibilityLabel="Watch your Wrapped again">
          <Ionicons name="refresh" size={18} color={WHITE} />
        </TouchableOpacity>
        <TouchableOpacity style={s.ghostBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel="Done">
          <Ionicons name="checkmark" size={20} color={WHITE} />
        </TouchableOpacity>
      </Rise>
      {shareNote && <Text style={s.footnote}>{shareNote}</Text>}
    </Page>
  );
};

// ── Styles ──

const s = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: SPACING.l, gap: SPACING.m, justifyContent: 'center', alignSelf: 'center', width: '100%', maxWidth: 560 },
  pageCenter: { alignItems: 'center' },
  overline: { fontFamily: FONTS.bodySemiBold, fontSize: 12, letterSpacing: 2.2, textTransform: 'uppercase' },
  lead: { fontFamily: FONTS.heading, fontSize: 24, lineHeight: 30, color: WHITE },
  headline: { fontFamily: FONTS.display, fontSize: 34, lineHeight: 40, letterSpacing: -0.8, color: WHITE },
  body: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 23, color: SOFT },
  bodyCenter: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 23, color: SOFT, textAlign: 'center' },
  footnote: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 17, color: FAINT, textAlign: 'center' },
  hint: { fontFamily: FONTS.bodyMedium, fontSize: 12, color: FAINT },
  smallCaps: { fontFamily: FONTS.bodySemiBold, fontSize: 11, letterSpacing: 1.6, textTransform: 'uppercase', color: FAINT },

  yearRow: { flexDirection: 'row' },
  yearDigit: { fontFamily: FONTS.display, letterSpacing: -4 },
  introLine: { fontFamily: FONTS.heading, fontSize: 22, lineHeight: 28, color: WHITE, textAlign: 'center' },
  introSub: { fontFamily: FONTS.body, fontSize: 15, color: SOFT, textAlign: 'center' },
  yearChips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: SPACING.s },
  yearChip: { paddingHorizontal: 16, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER },
  yearChipText: { fontFamily: FONTS.heading, fontSize: 14, color: WHITE },
  tapHint: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: SPACING.xl },
  tapHintText: { fontFamily: FONTS.bodySemiBold, fontSize: 13, color: WHITE, letterSpacing: 0.5 },

  bigNumberWrap: { alignSelf: 'flex-start' },
  bigNumber: { fontFamily: FONTS.display, letterSpacing: -4, includeFontPadding: false },
  bigUnit: { fontFamily: FONTS.heading, fontSize: 22, color: WHITE, marginTop: -SPACING.s },
  tiles: { flexDirection: 'row', gap: SPACING.s, marginTop: SPACING.s },
  tile: { flex: 1, padding: SPACING.m, borderRadius: 20, backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER, gap: 2 },
  tileNumber: { fontFamily: FONTS.display, fontSize: 40, lineHeight: 46, color: WHITE, marginTop: 6 },
  tileLabel: { fontFamily: FONTS.bodySemiBold, fontSize: 14, color: WHITE },
  tileSub: { fontFamily: FONTS.body, fontSize: 12, color: FAINT },

  genreList: { gap: SPACING.m, marginTop: SPACING.s },
  genreRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.m },
  genreRank: { fontFamily: FONTS.display, fontSize: 30, width: 28 },
  genreHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  genreName: { fontFamily: FONTS.heading, fontSize: 18, color: WHITE },
  genrePct: { fontFamily: FONTS.bodySemiBold, fontSize: 13, color: SOFT },

  poster: { overflow: 'hidden', backgroundColor: '#1C1B26', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)', shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  posterEmpty: { alignItems: 'center', justifyContent: 'center', padding: 8, gap: 6 },
  posterEmptyText: { fontFamily: FONTS.bodySemiBold, fontSize: 11, color: SOFT, textAlign: 'center' },
  fanStage: { width: '100%', alignItems: 'center', justifyContent: 'center' },
  fanItem: { position: 'absolute' },
  flipFace: { ...StyleSheet.absoluteFillObject, backfaceVisibility: 'hidden' },
  flipBack: { borderRadius: 16, borderWidth: 1.5, backgroundColor: '#12121A', padding: SPACING.m, gap: SPACING.s, justifyContent: 'center' },
  flipTitle: { fontFamily: FONTS.display, fontSize: 20, lineHeight: 24, color: WHITE },
  flipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flipText: { fontFamily: FONTS.bodyMedium, fontSize: 13, color: SOFT },
  movieTitle: { fontFamily: FONTS.display, fontSize: 30, lineHeight: 36, color: WHITE, textAlign: 'center' },
  stars: { flexDirection: 'row', gap: 2 },

  showHero: { flexDirection: 'row', alignItems: 'center', gap: SPACING.l, marginVertical: SPACING.s },
  showNumber: { fontFamily: FONTS.display, fontSize: 76, lineHeight: 80, letterSpacing: -3 },
  runnerUps: { gap: 8, marginTop: SPACING.s },
  runnerRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.s, padding: 12, borderRadius: 14, backgroundColor: GLASS },
  runnerRank: { fontFamily: FONTS.display, fontSize: 16, color: FAINT, width: 28 },
  runnerName: { flex: 1, fontFamily: FONTS.heading, fontSize: 15, color: WHITE },
  runnerCount: { fontFamily: FONTS.bodyMedium, fontSize: 13, color: SOFT },

  columns: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: SPACING.s },
  columnWrap: { flex: 1, alignItems: 'stretch', gap: 6 },
  columnLabel: { fontFamily: FONTS.bodySemiBold, fontSize: 10, color: FAINT, textAlign: 'center' },
  facts: { gap: SPACING.s, marginTop: SPACING.s },
  fact: { flexDirection: 'row', alignItems: 'center', gap: SPACING.m, padding: 12, borderRadius: 16, backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER },
  factIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  factTitle: { fontFamily: FONTS.heading, fontSize: 16, color: WHITE },
  factBody: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 18, color: SOFT },

  ratingTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.m },
  ratingNumber: { fontFamily: FONTS.display, letterSpacing: -3 },
  ratingOutOf: { fontFamily: FONTS.heading, fontSize: 16, color: WHITE },
  meterWrap: { gap: 6 },
  meterTrack: { height: 10, borderRadius: 5, overflow: 'visible', justifyContent: 'center' },
  meterKnob: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: WHITE, borderWidth: 4, borderColor: '#07070B' },
  meterLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  meterLabel: { fontFamily: FONTS.bodyMedium, fontSize: 11, color: FAINT },

  rewatchIcon: { width: 96, height: 96, borderRadius: 48, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(139,124,246,0.15)' },
  rewatchCard: { flexDirection: 'row', alignItems: 'center', gap: SPACING.m, padding: SPACING.m, borderRadius: 18, backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER, alignSelf: 'stretch' },

  personaIconStage: { width: 160, height: 160, alignItems: 'center', justifyContent: 'center', marginVertical: SPACING.s },
  personaRing: { position: 'absolute', width: 130, height: 130, borderRadius: 65, borderWidth: 2 },
  personaIcon: { width: 120, height: 120, borderRadius: 60, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  personaTitle: { fontFamily: FONTS.display, fontSize: 40, lineHeight: 46, letterSpacing: -1, color: WHITE, textAlign: 'center' },
  reasonChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, backgroundColor: GLASS },
  reasonText: { fontFamily: FONTS.bodySemiBold, fontSize: 13, color: WHITE },

  card: { borderRadius: 26, overflow: 'hidden', padding: SPACING.m, gap: SPACING.m, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: SPACING.s },
  cardOverline: { fontFamily: FONTS.bodySemiBold, fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', color: '#C8A555' },
  cardYear: { fontFamily: FONTS.display, fontSize: 30, lineHeight: 34, color: WHITE, letterSpacing: -1 },
  cardPersona: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5, maxWidth: '55%' },
  cardPersonaText: { fontFamily: FONTS.bodySemiBold, fontSize: 11, color: WHITE, flexShrink: 1 },
  collage: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  cardStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cardStat: { width: '48%', flexGrow: 1, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.06)' },
  cardStatValue: { fontFamily: FONTS.display, fontSize: 22, color: WHITE },
  cardStatLabel: { fontFamily: FONTS.bodyMedium, fontSize: 11, color: FAINT, textTransform: 'uppercase', letterSpacing: 1 },
  cardTops: { gap: 4 },
  cardTop: { fontFamily: FONTS.bodySemiBold, fontSize: 13, color: WHITE },
  cardTopKey: { fontFamily: FONTS.bodyMedium, color: FAINT },
  shimmer: { position: 'absolute', top: -100, bottom: -100, width: 90 },
  actions: { flexDirection: 'row', gap: SPACING.s, marginTop: SPACING.m, alignItems: 'center' },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, paddingHorizontal: 28, borderRadius: 25, backgroundColor: WHITE },
  primaryBtnText: { fontFamily: FONTS.heading, fontSize: 16, color: '#07070B' },
  ghostBtn: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: GLASS, borderWidth: 1, borderColor: GLASS_BORDER },
});
