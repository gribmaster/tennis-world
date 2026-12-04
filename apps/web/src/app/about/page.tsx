import type { Metadata } from 'next';
import { AppShell } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { AboutPage } from '@/features/static-pages';
import { getViewerAuthState } from '@/lib/session.server';

// About page (`/about`) — a static marketing screen (Feature 29). Resolves the
// footer "Company → About" link.
//
// SERVER component, presentational only. There is NO repository boundary here: the
// page copy is feature-local page chrome (see features/static-pages), NOT domain
// data, so this page imports no repository and no `@tennis/mock-data`.
//
// NOT `overHero` — matching the prototype, content (including the hero photo) starts
// below the fixed 72px header rather than under a transparent header.

export const metadata: Metadata = {
  title: 'About — The Tennis Map',
  description:
    'The Tennis Map is a curated atlas of the world’s most beautiful tennis courts — a guide to atmosphere, light, and place.',
};

export default async function AboutRoute() {
  const { signedIn, isMember } = await getViewerAuthState();
  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <AboutPage />
    </AppShell>
  );
}
