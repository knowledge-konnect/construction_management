import { createContext, useContext, useEffect } from 'react';

/**
 * Lets a detail page name itself in the breadcrumb and the browser tab title
 * (for example the project name instead of "Details"). Provided by Layout.
 */
export const PageLabelContext = createContext<(label: string | null) => void>(() => { });

export function usePageLabel(label?: string | null) {
  const setLabel = useContext(PageLabelContext);
  useEffect(() => {
    setLabel(label?.trim() || null);
    return () => setLabel(null);
  }, [label, setLabel]);
}
