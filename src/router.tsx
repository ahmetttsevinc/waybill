import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

const subscribe = (f: () => void) => { addEventListener('popstate', f); return () => removeEventListener('popstate', f); };
export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname);
export function go(to: string, replace = false) {
  if (to === location.pathname) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  dispatchEvent(new PopStateEvent('popstate'));
}
/** An ordinary link that skips the page load for plain left clicks. */
export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={to} {...rest} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); go(to); if (!to.startsWith('/app/inbox/')) scrollTo(0, 0);
  }} />;
}
