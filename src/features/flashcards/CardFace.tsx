import { Star } from 'lucide-react';
import type { StudyCard } from '../../types';
import { cn } from '../../lib/utils';
import { StarButton } from '../../components/study-ui';

function textSize(text: string): string {
  if (text.length > 400) return 'text-base sm:text-lg';
  if (text.length > 220) return 'text-lg sm:text-xl';
  if (text.length > 90) return 'text-xl sm:text-2xl';
  return 'text-2xl sm:text-4xl';
}

export const CARD_CLASS =
  'flex flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-10 dark:border-slate-800 dark:bg-slate-900';

/** One side of a card. Without onStar it is a picture of the card: the one below, or one on its way out. */
export function Face({
  card,
  side,
  front,
  starred,
  isReview,
  onStar,
}: {
  card: StudyCard;
  side: 'front' | 'back';
  front: 'term' | 'definition';
  starred: boolean;
  isReview: boolean;
  onStar?: () => void;
}) {
  const isTerm = (side === 'front') === (front === 'term');
  const text = isTerm ? card.term : card.definition;
  return (
    <>
      <div className="card-rim flex items-start justify-between">
        <span className="card-side text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400 uppercase">{isTerm ? 'Term' : 'Definition'}</span>
        {onStar ? (
          <StarButton starred={starred} label={card.term} onToggle={onStar} className="card-star -mt-2 -mr-2" />
        ) : (
          <span className={cn('card-star -mt-2 -mr-2 inline-flex size-11 items-center justify-center sm:size-9', starred ? 'text-warning-500' : 'text-slate-500 dark:text-slate-400')}>
            <Star className={cn('size-5', starred && 'fill-current')} />
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col items-center justify-center py-4 text-center">
        <p
          dir="auto"
          className={cn('card-text max-w-full font-medium break-words whitespace-pre-line text-slate-900 dark:text-white', textSize(text))}
          data-testid={onStar && `flashcard-${side}`}
        >
          {text}
        </p>
        {side === 'back' && front === 'term' && card.example && (
          <p className="mt-4 max-w-xl text-sm text-slate-500 italic dark:text-slate-400">{card.example}</p>
        )}
      </div>
      <div className="card-rim flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span className="truncate">{isReview ? card.setTitle : ''}</span>
        {side === 'back' && card.sourcePage ? (
          <span>Page {card.sourcePage}</span>
        ) : side === 'front' ? (
          <span>
            <span className="pointer-coarse:hidden">Click or press Space to flip</span>
            <span className="hidden pointer-coarse:inline">Tap to flip</span>
          </span>
        ) : null}
      </div>
    </>
  );
}
