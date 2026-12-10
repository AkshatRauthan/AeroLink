import { NextRequest, NextResponse } from 'next/server';

const DATAGEN_URL = process.env.DATAGEN_URL || 'http://127.0.0.1:7900';
const DATAGEN_ADMIN_KEY = process.env.DATAGEN_ADMIN_KEY || 'dev-admin-key';

async function proxy(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const targetPath = `/${path.join('/')}`;
  const search = req.nextUrl.search || '';
  const url = `${DATAGEN_URL}${targetPath}${search}`;

  const headers = new Headers();
  headers.set('X-Admin-Key', DATAGEN_ADMIN_KEY);
  const contentType = req.headers.get('content-type');
  if (contentType) headers.set('Content-Type', contentType);

  const body =
    req.method !== 'GET' && req.method !== 'HEAD' ? await req.text() : undefined;

  try {
    const res = await fetch(url, {
      method: req.method,
      headers,
      body,
      cache: 'no-store',
    });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: {
        'Content-Type': res.headers.get('content-type') || 'application/json',
      },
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
