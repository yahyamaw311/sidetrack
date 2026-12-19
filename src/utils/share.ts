import { Platform, Share } from 'react-native';

export type ShareResult = 'shared' | 'dismissed' | 'copied' | 'failed';

/** Open the system share sheet; on web without one, copy to the clipboard. */
export const shareText = async (message: string, title?: string): Promise<ShareResult> => {
  try {
    const { action } = await Share.share({ title, message });
    return action === Share.dismissedAction ? 'dismissed' : 'shared';
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return 'dismissed'; // web share sheet closed
  }
  const clipboard = Platform.OS === 'web' && typeof navigator !== 'undefined'
    ? (navigator as { clipboard?: { writeText: (text: string) => Promise<void> } }).clipboard
    : undefined;
  if (!clipboard) return 'failed';
  try {
    await clipboard.writeText(message);
    return 'copied';
  } catch {
    return 'failed';
  }
};

/** "Heat (1995)" and its TMDB page. */
export const titleShareText = (type: 'movie' | 'tv', id: number, name: string, year: string | null): string =>
  `${name}${year ? ` (${year})` : ''}\nhttps://www.themoviedb.org/${type}/${id}`;
