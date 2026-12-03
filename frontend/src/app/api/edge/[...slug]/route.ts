import { NextRequest, NextResponse } from 'next/server';

export const maxDuration = 60;

const ALLOWED_PREFIXES = new Set([
  'activities',
  'gallery',
  'resources',
  'volunteer-forms',
  'users/public',
  'forms/schema',
]);

function isAllowedSlug(slugParts: string[]): boolean {
  if (!slugParts || slugParts.length === 0) return false;
  const joined = slugParts.join('/');
  if (ALLOWED_PREFIXES.has(joined)) return true;
  if (slugParts[0] === 'activities' && slugParts.length === 2) return true;
  if (slugParts[0] === 'gallery' && slugParts.length === 2) return true;
  if (slugParts[0] === 'forms' && slugParts[1] === 'schema' && slugParts.length === 3) return true;
  return false;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string[] }> }
) {
  const { slug } = await context.params;
  if (!isAllowedSlug(slug)) {
    return NextResponse.json({ message: 'Not allowed' }, { status: 403 });
  }

  const backendApiBase =
    process.env.NEXT_PUBLIC_API_URL || 'https://nss-vit-website.onrender.com/api';
  const targetUrl = `${backendApiBase.replace(/\/+$/, '')}/${slug.join('/')}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 50000);

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
      next: { revalidate: 30 },
    });

    if (!res.ok) {
      return NextResponse.json(
        { message: 'Upstream temporarily unavailable' },
        { status: res.status }
      );
    }

    const data = await res.json();
    return NextResponse.json(data, {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=600',
      },
    });
  } catch {
    return NextResponse.json(
      { message: 'Backend is waking up' },
      { status: 504 }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
