import type { Ref } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { usePileLayer } from './layer';

/** Leaves the study screen. Over Home it puts the card back into the pile instead of opening another page. */
export function BackLink({ to, ...rest }: LinkProps & { ref?: Ref<HTMLAnchorElement> }) {
  const layer = usePileLayer();
  if (!layer) return <Link to={to} {...rest} />;
  return (
    <Link
      to="/"
      {...rest}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        layer.close();
      }}
    />
  );
}
