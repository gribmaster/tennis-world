import type { Metadata } from 'next';
import { AppShell } from '@/components/layout';
import { navViewerFrom } from '@/components/layout/nav-items';
import { LegalPage, privacyContent } from '@/features/static-pages';
import { getViewerAuthState } from '@/lib/session.server';

// Privacy page (`/privacy`) — a static, sectioned legal screen (Feature 29).
// Resolves the footer "Company → Privacy" link.
//
// SERVER component, presentational only. There is NO repository boundary here: the
// legal copy is feature-local page chrome (see features/static-pages/legal-content),
// NOT domain data, so this page imports no repository and no `@tennis/mock-data`.
//
// ⚠️ The copy is PLACEHOLDER legal text — to be replaced with counsel-reviewed
// language before launch (the page's own intro paragraph says so).

export const metadata: Metadata = {
  title: 'Privacy Policy — The Tennis Map',
  description:
    'How The Tennis Map collects, uses, and protects your information. Placeholder copy — not final legal text.',
};

export default async function PrivacyRoute() {
  const { signedIn, isMember } = await getViewerAuthState();
  return (
    <AppShell viewer={navViewerFrom({ signedIn, isMember })}>
      <LegalPage content={privacyContent} />
    </AppShell>
  );
}
