/**
 * Hand a backup to the OS. Native: the system share sheet (save to Files,
 * Drive, email…). Web: a .json download, since react-native-web has no Share.
 */
import { Platform, Share } from 'react-native';
import { StorageProvider } from './StorageProvider';
import { backupFileName, serializeBackup, summarize, BackupSummary } from './BackupService';

export const exportBackup = async (): Promise<{ shared: boolean; summary: BackupSummary }> => {
  const backup = await StorageProvider.exportUserData();
  const json = serializeBackup(backup);
  const summary = summarize(backup.data);
  const fileName = backupFileName();

  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { shared: true, summary };
  }

  const result = await Share.share({ title: fileName, message: json });
  return { shared: result.action !== Share.dismissedAction, summary };
};
