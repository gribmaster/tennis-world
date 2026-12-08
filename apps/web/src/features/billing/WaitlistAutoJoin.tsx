'use client';

// WaitlistAutoJoin — the tiny client island `/map?notify=<slug>` renders for
// the ONE coming-soon edition matching `notify` (TASK_96), in place of that
// card's normal `WaitlistButton`. On mount it joins once (via
// `WaitlistButton`'s `autoJoin`), shows the confirmation state on that card,
// then strips the query string so a refresh/share of the URL doesn't re-fire
// the join. `/map`'s own `page.tsx` performs NO write during render — this
// island is the only place the mutation happens, client-side, after hydration.
//
// A signed-out visitor is never routed to THIS component at all (TASK_97
// carry-over B) — `/map`'s `ComingSoonCard` only renders `WaitlistAutoJoin`
// when the viewer is signed in; a guest sees the plain `WaitlistButton`
// instead, so no request and no redirect fire merely from landing on the URL.

import { useRouter } from 'next/navigation';
import { WaitlistButton } from './WaitlistButton';

export interface WaitlistAutoJoinProps {
  slug: string;
  name: string;
  initialWaitlisted: boolean;
  className?: string;
}

export function WaitlistAutoJoin({ slug, name, initialWaitlisted, className }: WaitlistAutoJoinProps) {
  const router = useRouter();
  return (
    <WaitlistButton
      slug={slug}
      name={name}
      initialWaitlisted={initialWaitlisted}
      className={className}
      autoJoin
      onAutoJoinSettled={() => router.replace('/map')}
    />
  );
}
