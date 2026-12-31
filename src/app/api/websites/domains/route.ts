import { z } from 'zod';
import { parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { canReadExports } from '@/permissions/export';
import { getWebsiteDomains } from '@/queries/sql/exports/getWebsiteDomains';
import { exportPagingParams, toExportPage } from '@/queries/sql/exports/paging';

const schema = z.object(exportPagingParams);

export async function GET(request: Request) {
  const { auth, query, error } = await parseRequest(request, schema);
  if (error) return error();
  if (!(await canReadExports(auth))) return unauthorized();

  const { after, limit } = query;

  const response = json(toExportPage(await getWebsiteDomains(after, limit), limit));
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
