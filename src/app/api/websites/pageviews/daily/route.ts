import { z } from 'zod';
import { parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { canReadExports } from '@/permissions/export';
import { getDailyPageviews } from '@/queries/sql/exports/getDailyPageviews';
import { exportPagingParams, toExportPage } from '@/queries/sql/exports/paging';

const DAY = 86_400_000;

const schema = z.object({
  ...exportPagingParams,
  // A day in UTC. One that is not over yet is refused, so that nobody stores
  // the count of half a day as if it were the whole.
  day: z.iso.date().refine(day => Date.parse(day) + DAY <= Date.now(), 'This day is not over yet.'),
});

export async function GET(request: Request) {
  const { auth, query, error } = await parseRequest(request, schema);
  if (error) return error();
  if (!(await canReadExports(auth))) return unauthorized();

  const { day, after, limit } = query;
  const startDate = new Date(day);
  const endDate = new Date(startDate.getTime() + DAY);
  const data = await getDailyPageviews(startDate, endDate, after, limit);

  const response = json({ day, ...toExportPage(data, limit) });
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
