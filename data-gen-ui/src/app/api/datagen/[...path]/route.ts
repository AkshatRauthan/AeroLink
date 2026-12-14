import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/admin-auth';

const DATAGEN_URL = process.env.DATAGEN_URL || 'http://127.0.0.1:7900';
const DATAGEN_ADMIN_KEY = process.env.DATAGEN_ADMIN_KEY || 'dev-admin-key';

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && !isAdminRequest(req)) {
    return NextResponse.json(
      { error: 'Admin authentication required. Enable Admin Mode to perform changes.' },
      { status: 401 },
    );
  }

  const { path } = await context.params;
  const targetPath = `/${path.join('/')}`;
  const search = req.nextUrl.search || '';
  const url = `${DATAGEN_URL}${targetPath}${search}`;

  const headers = new Headers();
  headers.set('X-Admin-Key', DATAGEN_ADMIN_KEY);
  const contentType = req.headers.get('content-type');
  if (contentType) headers.set('Content-Type', contentType);
  const ifNoneMatch = req.headers.get('if-none-match');
  if (ifNoneMatch) headers.set('If-None-Match', ifNoneMatch);

  const body =
    req.method !== 'GET' && req.method !== 'HEAD' ? await req.text() : undefined;

  try {
    const res = await fetch(url, {
      method: req.method,
      headers,
      body,
      cache: 'no-store',
    });
    const outHeaders = new Headers();
    outHeaders.set('Content-Type', res.headers.get('content-type') || 'application/json');
    const etag = res.headers.get('etag');
    if (etag) outHeaders.set('ETag', etag);
    const cacheCtrl = res.headers.get('cache-control');
    if (cacheCtrl) outHeaders.set('Cache-Control', cacheCtrl);

    if (res.status === 304) {
      return new NextResponse(null, { status: 304, headers: outHeaders });
    }
    if (outHeaders.get('content-type')?.includes('text/event-stream') && res.body) {
      outHeaders.set('Cache-Control', 'no-cache');
      return new NextResponse(res.body, {
        status: res.status,
        headers: outHeaders,
      });
    }
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: outHeaders,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Unable to reach data-gen service',
      },
      { status: 502 },
    );
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
