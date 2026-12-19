import React, { useEffect } from 'react';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { useAppStore } from '../store/appStore';

export const NetworkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const setIsOfflineStore = useAppStore(s => s.setIsOffline);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      // null means "not known yet" (reported first on every launch): treating it as
      // offline made the app start with stale data and flash the offline banner.
      const offline = state.isConnected === false || state.isInternetReachable === false;
      setIsOfflineStore(offline);
    });
    return () => unsubscribe();
  }, [setIsOfflineStore]);

  return <>{children}</>;
};
