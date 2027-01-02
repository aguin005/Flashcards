import { createContext, useContext } from 'react';

/** The study screen as it lies over Home after the top card was pulled out of the pile. */
export interface PileLayer {
  /** The card that was pulled out: the round starts with it. */
  first: string | undefined;
  /** False while the screen is still growing out of the pile, or waits below it unseen. */
  active: boolean;
  /** The card is on its way back into the pile. */
  closing: boolean;
  /** Tells the pile which card is on top now, or that the round is over. */
  onCard: (id: string | null) => void;
  /** Puts the card back and shows Home. */
  close: () => void;
  scroller: () => HTMLElement | null;
}

export const PileLayerContext = createContext<PileLayer | null>(null);

/** Null on every other way to study: then the page is a page of its own. */
export const usePileLayer = () => useContext(PileLayerContext);
