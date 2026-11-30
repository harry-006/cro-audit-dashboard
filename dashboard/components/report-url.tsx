'use client';

import { useSearchParams } from 'next/navigation';
import type { ComponentProps, MouseEvent } from 'react';
import { readView, viewHref, type View } from './report-logic';

/** Next keeps useSearchParams in step with the history API, so no router call is needed. */
export function go(href: string): void {
  const next = href === '?' ? window.location.pathname : href;
  if (new URL(next, window.location.href).href === window.location.href) return;
  window.history.pushState(null, '', next);
}

export function useReportUrl(): { view: View; href: (patch: Partial<View>) => string } {
  const params = useSearchParams();
  const current = params.toString();
  return { view: readView(params), href: (patch) => viewHref(current, patch) };
}

/** A real link that updates the view in place. Modified clicks keep their browser meaning. */
export function QueryLink({ href, onClick, ...rest }: ComponentProps<'a'> & { href: string }) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(href);
  }
  return <a {...rest} href={href} onClick={follow} />;
}
