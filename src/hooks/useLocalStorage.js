// useLocalStorage — React state synced to localStorage.
import { useCallback, useState } from 'react';
import { storageGet, storageSet } from '../utils/storage.js';

export default function useLocalStorage(key, initialValue) {
  const [value, setValue] = useState(() => storageGet(key, initialValue));
  const set = useCallback((v) => {
    setValue((cur) => {
      const next = typeof v === 'function' ? v(cur) : v;
      storageSet(key, next);
      return next;
    });
  }, [key]);
  return [value, set];
}
