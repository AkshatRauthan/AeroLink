import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  createSessionToken,
  isAdminRequest,
  verifyAdminKey,
} from '@/lib/admin-auth';

export async function GET(req: NextRequest) {
  return NextResponse.json({
    authenticated: isAdminRequest(req),
  });
}

export async function POST(req: NextRequest) {
  let body: { key?: string } = {};
  try {
    body = (await req.json()) as { key?: string };
  } catch {
    return NextResponse.json(
      { authenticated: false, error: 'Invalid request body' },
      { status: 400 },
    );
  }

  const key = typeof body.key === 'string' ? body.key : '';
  if (!verifyAdminKey(key)) {
    return NextResponse.json(
      { authenticated: false, error: 'Invalid admin key' },
      { status: 401 },
    );
  }

  const token = createSessionToken();
  const res = NextResponse.json({ authenticated: true });
  res.cookies.set(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 12 * 60 * 60,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(ADMIN_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}
