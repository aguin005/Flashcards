import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';
import { Textarea } from './primitives';

// Measuring from JS forces a page layout for every box, which is slow on large sets.
const sizedByCss = CSS.supports('field-sizing', 'content');

/** Textarea that grows with its content. */
export function AutoTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || sizedByCss) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value]);
  return <Textarea ref={ref} rows={1} {...props} className={`field-sizing-content resize-none overflow-hidden ${props.className ?? ''}`} />;
}
