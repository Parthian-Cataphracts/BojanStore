import { redirect } from 'next/navigation';
import { requireAdminSession } from '@/lib/auth/server';
import { firstOpenPath, reachesSection } from '@/lib/permissions';

// Redirects, so there is nothing to prerender and the session has to be read
// per request.
export const dynamic = 'force-dynamic';

/**
 * The reports section has no page of its own — it opens on the sales report.
 *
 * `/reports` was reachable only as the help panel's section key and from a
 * typed address, and resolved to no route, so both the link check and anyone
 * who tried it landed on nothing. It sends an operator who can see reports to
 * the sales report and everyone else to the first screen that is theirs, the
 * same rule the dashboard uses.
 */
export default async function ReportsIndexPage() {
  const session = await requireAdminSession();
  const grants = session.sections?.length ? session.sections : null;
  redirect(reachesSection(grants, 'reports') ? '/reports/sales' : firstOpenPath(grants));
}
