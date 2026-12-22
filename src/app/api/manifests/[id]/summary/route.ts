import { resolveInstanceId } from '@/app/actions/app-data';
import { NextRequest } from 'next/server';
import { scanFormRepo } from '@/app/repositories';
import { withRequestLogging } from '@/app/utils/request-logger';

export const GET = withRequestLogging(
  async function GET(request: NextRequest, { params }: { params: { id: string } }): Promise<Response> {
    const scanFormId = params.id;
    if (!scanFormId) {
      return new Response(JSON.stringify({ error: 'SCAN Form ID is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    try {
      const { searchParams } = new URL(request.url);
      const instanceId = await resolveInstanceId({
        signedInstance: request.headers.get('x-wix-instance') || undefined,
        accessToken: request.headers.get('authorization')?.replace(/^Bearer /i, ''),
        instanceId: searchParams.get('instanceId') ?? undefined,
      }).catch(() => null);
      if (!instanceId) return new Response(null, { status: 401 });

      const scanForm = await scanFormRepo.getScanFormById(instanceId, scanFormId);
      if (!scanForm || !scanForm.form_url) {
        return new Response(JSON.stringify({ error: 'SCAN Form document not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return Response.redirect(scanForm.form_url, 302);
    } catch (err: unknown) {
      const message = 'Document unavailable';
      return new Response(JSON.stringify({ error: message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  },
  { moduleName: 'api/manifests/[id]/summary' },
);
