import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export type TrackerCardStyle = 'classic' | 'four-color';
type CardStyleContext = { style: TrackerCardStyle; setStyle?: (style: TrackerCardStyle) => void };
const Context = createContext<CardStyleContext | undefined>(undefined);
export const TRACKER_CARD_STYLE_KEY = 'vinpoker.tracker.card-style';
const changeEvent = 'vinpoker:tracker-card-style';
let memoryStyle: TrackerCardStyle = 'four-color';

function readStyle(): TrackerCardStyle {
  try {
    const saved = localStorage.getItem(TRACKER_CARD_STYLE_KEY);
    return saved === 'classic' ? 'classic' : 'four-color';
  } catch { return memoryStyle; }
}
function subscribe(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(changeEvent, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(changeEvent, callback);
  };
}
function saveStyle(style: TrackerCardStyle) {
  memoryStyle = style;
  try { localStorage.setItem(TRACKER_CARD_STYLE_KEY, style); } catch { /* Restricted storage: keep session choice. */ }
  window.dispatchEvent(new Event(changeEvent));
}

export function useTrackerCardStyle() { return useContext(Context); }

export function TrackerInputCardProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value={{ style: 'four-color' }}>{children}</Context.Provider>;
}

export function TrackerViewerCardProvider({ children }: { children: ReactNode }) {
  const inherited = useTrackerCardStyle();
  const style = useSyncExternalStore(subscribe, readStyle, () => 'four-color' as const);
  return <Context.Provider value={inherited ?? { style, setStyle: saveStyle }}>{children}</Context.Provider>;
}

export function TrackerCardStyleToggle({ iconOnly = false }: { iconOnly?: boolean } = {}) {
  const context = useTrackerCardStyle();
  const { t } = useTranslation();
  if (!context?.setStyle) return null;
  if (iconOnly) {
    const fourColor = context.style === 'four-color';
    const label = t('trackerCards.fourColor');
    return <button type="button" className="lotus-deck-toggle" aria-label={label}
      title={t('trackerCards.deck') + ' · ' + t(fourColor ? 'trackerCards.fourColor' : 'trackerCards.classic')}
      aria-pressed={fourColor} onClick={() => context.setStyle?.(fourColor ? 'classic' : 'four-color')}>
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M7.8 19.6 6 20a2 2 0 0 1-2.4-1.5L1.3 6.7a2 2 0 0 1 1.6-2.3L12 2.6a2 2 0 0 1 2.3 1.6" />
        <g transform="rotate(10 15 13)">
          <rect x="9" y="5" width="12" height="16" rx="2" />
          <path d="M15 8.5 18.5 13 15 17.5 11.5 13Z" fill="currentColor" stroke="none" />
        </g>
      </svg>
    </button>;
  }
  return <div role="group" aria-label={t('trackerCards.deck')} className="inline-flex shrink-0 rounded-xl border border-border bg-card/70 p-0.5">
    {(['four-color', 'classic'] as const).map(style => <button key={style} type="button"
      aria-pressed={context.style === style} onClick={() => context.setStyle?.(style)}
      className={`min-h-11 rounded-lg px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${context.style === style ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground'}`}>
      {t(style === 'four-color' ? 'trackerCards.fourColor' : 'trackerCards.classic')}
    </button>)}
  </div>;
}
