/**
 * One-time move of browser storage written by earlier versions of the app.
 *
 * Saved keys used an older name as their prefix. They are now stored under "builderdocs.".
 * Without this step, everyone would be signed out and lose their unsaved drafts and numbering
 * the first time they open the new version. Each old entry is copied across (never over an
 * existing new one) and the old entry is removed. Safe to run on every start.
 *
 * This file is imported first in main.tsx so it runs before any other module reads storage.
 */
const LEGACY_PREFIX = 'sopan.';
const CURRENT_PREFIX = 'builderdocs.';

export function migrateLegacyStorage(storage: Storage | undefined = typeof localStorage === 'undefined' ? undefined : localStorage): void {
  if (!storage) return;
  try {
    const legacyKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(LEGACY_PREFIX)) legacyKeys.push(key);
    }
    for (const oldKey of legacyKeys) {
      const newKey = CURRENT_PREFIX + oldKey.slice(LEGACY_PREFIX.length);
      const value = storage.getItem(oldKey);
      if (value !== null && storage.getItem(newKey) === null) storage.setItem(newKey, value);
      storage.removeItem(oldKey);
    }
  } catch {
    // Storage can be blocked (private mode, quota). The app works without it, so ignore.
  }
}

migrateLegacyStorage();
