import { ROLES } from '@/lib/constants';
import type { Auth } from '@/lib/types';

/**
 * Who may read the exports across all websites: an admin, or a view-only user
 * whose id is in EXPORT_USER_IDS (comma separated). That covers the pageviews
 * per day, the list of websites, the landing funnel and what one visitor did.
 *
 * The other calls across websites need an admin, who can also delete them. A
 * program that only reads numbers should not hold such a login. Any role other
 * than view-only is refused even when it is listed, so the setting never hands
 * the exports to a login that can change something.
 */
export async function canReadExports({ user }: Auth) {
  if (user?.isAdmin) {
    return true;
  }

  if (user?.role !== ROLES.viewOnly) {
    return false;
  }

  const ids = (process.env.EXPORT_USER_IDS ?? '').split(',').map(id => id.trim());

  return ids.includes(user.id);
}
