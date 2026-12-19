import { RefObject, useEffect } from 'react';
import { FlatList } from 'react-native';

type Tab = 'Explore' | 'Watchlist' | 'Log' | 'You';
type Scrollable = Pick<FlatList, 'scrollToOffset'> | { scrollTo: (to: { y: number; animated: boolean }) => void };

const lists = new Map<Tab, RefObject<Scrollable | null>>();

/** Let a tap on the already active tab scroll this screen's main list to the top. */
export const useScrollToTop = (tab: Tab, ref: RefObject<Scrollable | null>) => {
  useEffect(() => {
    lists.set(tab, ref);
    return () => { lists.delete(tab); };
  }, [tab, ref]);
};

export const scrollTabToTop = (tab: Tab) => {
  const list = lists.get(tab)?.current;
  if (!list) return;
  if ('scrollToOffset' in list) list.scrollToOffset({ offset: 0, animated: true });
  else list.scrollTo({ y: 0, animated: true });
};
