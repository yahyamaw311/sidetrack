export const CONFIG = {
  LAYOUT: {
    ANDROID_STATUS_BAR_HEIGHT: 44,
    // Deprecated: use useSafeAreaInsets() from react-native-safe-area-context instead
    SAFE_AREA_PADDING_TOP: 0,
    BACKDROP_HEIGHT_RATIO_LOW: 0.35,
    BACKDROP_HEIGHT_RATIO_HIGH: 0.55,
    SPOTLIGHT_WIDTH_RATIO: 0.75,
    TRAILER_ASPECT_RATIO: 0.52,
    TAB_BAR_HEIGHT_IOS: 28,
    TAB_BAR_HEIGHT_ANDROID: 12,
    TAB_BAR_FULL_HEIGHT: 120,
    OVERLAY_Z_INDEX: 50,
    ROUND_BORDER_RADIUS: 999,
    ACTIVE_OPACITY: 0.7,
    ACTIVE_OPACITY_CARD: 0.8,
    ICON_SIZE: { xs: 12, s: 16, m: 20, l: 24, xl: 36, xxl: 48 },
    // Deprecated: use useSafeAreaInsets() from react-native-safe-area-context instead
    MODAL_PADDING_TOP: 0,
  },
  TIMING: {
    DEBOUNCE_DELAY: 500,
    SET_TIMEOUT_DELAY_SHORT: 50,
    DETAIL_CLOSE_DURATION: 150,
    ANIMATION_SPRING_DAMPING: 28,
    ANIMATION_SPRING_STIFFNESS: 400,
    ANIMATION_SPRING_MASS: 0.6,
    PULL_TO_REFRESH_DELAY: 300,
    SNACKBAR_DURATION: 2200,
    ERROR_NOTIFY_DELAY: 3000,
  },
  LIMITS: {
    SEARCH_HISTORY_LIMIT: 10,
    /** Shortest query that is searched ("Up" and "It" are real titles). */
    MIN_SEARCH_LENGTH: 2,
    CACHE_MAX_ENTRIES: 100,
    TRENDING_SLICE_LIMIT: 12,
    SPOTLIGHT_LIMIT: 8,
    MAX_CONCURRENT_API_CALLS: 3,
  },
  API: {
    CACHE_TTL_MS: 5 * 60 * 1000,
    TMDB_IMAGE_BASE: 'https://image.tmdb.org/t/p/',
  },
};

/** TMDB movie genres offered as browse chips on Explore. */
export const BROWSE_GENRES: { id: number; name: string }[] = [
  { id: 28, name: 'Action' },
  { id: 12, name: 'Adventure' },
  { id: 16, name: 'Animation' },
  { id: 35, name: 'Comedy' },
  { id: 80, name: 'Crime' },
  { id: 99, name: 'Documentary' },
  { id: 18, name: 'Drama' },
  { id: 10751, name: 'Family' },
  { id: 14, name: 'Fantasy' },
  { id: 36, name: 'History' },
  { id: 27, name: 'Horror' },
  { id: 9648, name: 'Mystery' },
  { id: 10749, name: 'Romance' },
  { id: 878, name: 'Sci-Fi' },
  { id: 53, name: 'Thriller' },
  { id: 10752, name: 'War' },
];

