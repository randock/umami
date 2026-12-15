import { z } from 'zod';
import { parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { canViewAllWebsites } from '@/permissions';
import { getLandingFunnel } from '@/queries/sql/reports/getLandingFunnel';

const schema = z.object({ days: z.enum(['1', '7', '30']).default('7') });

export async function GET(request: Request) {
  const { auth, query, error } = await parseRequest(request, schema);
  if (error) return error();
  if (!(await canViewAllWebsites(auth))) return unauthorized();

  const response = json(await getLandingFunnel(Number(query.days)));
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
