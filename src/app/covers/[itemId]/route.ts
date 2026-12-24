import { NextResponse } from 'next/server'
import { getSupabaseAnonKey, getSupabaseUrl } from '@/shared/utils/supabase/env'

/**
 * Same-origin cover proxy.
 *
 * Why this exists instead of pointing `<img src>` straight at the Supabase
 * edge function:
 *
 *  - The edge function answers 302 and the storage bucket it redirects to
 *    serves `cache-control: private, no-cache`, so the browser revalidated
 *    every cover on every cold load (one extra round trip per cover).
 *  - The edge function is a serverless cold start of its own; when it was
 *    cold, covers took ~700ms instead of the ~40ms a CDN hit costs.
 *
 * This route fetches the bytes once, then answers with an immutable
 * Cache-Control. The URL is content-addressed (`ts` is bumped by the
 * `updated_at` cover trigger whenever the art changes), so an infinite TTL
 * is safe: new art is a new URL. Vercel's CDN caches the response at the
 * edge, and the service worker keeps a copy in the browser.
 *
 * Covers are public art (the storage bucket is public and the endpoint
 * requires no auth), so this route intentionally sits outside the
 * session-refresh proxy.
 */
export const dynamic = 'force-dynamic'

const IMMUTABLE = 'public, max-age=31536000, immutable, s-maxage=31536000'
const ITEM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export async function GET(request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await params
  if (!ITEM_ID_PATTERN.test(itemId)) {
    return new NextResponse('Invalid item id', { status: 400 })
  }

  const ts = new URL(request.url).searchParams.get('ts') ?? '0'
  const supabaseUrl = getSupabaseUrl()
  if (!supabaseUrl) {
    return new NextResponse('Cover service unavailable', { status: 503 })
  }

  // `force` is deliberately not forwarded: a cache miss here must never
  // trigger a metadata-provider re-query (and risk persisting the terminal
  // "missing" sentinel) — the browser-side retry only needs fresh bytes.
  const upstreamUrl = `${supabaseUrl}/functions/v1/api/items/${itemId}/cover?ts=${encodeURIComponent(ts)}`

  const headers: Record<string, string> = { Accept: 'image/*' }
  const anonKey = getSupabaseAnonKey()
  if (anonKey) headers.apikey = anonKey

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)

  try {
    const upstream = await fetch(upstreamUrl, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
      cache: 'no-store',
    })

    if (!upstream.ok || !upstream.body) {
      // Short negative cache: the client retries with a cache-busting `cb`
      // parameter, which is a distinct URL and bypasses this entry.
      return new NextResponse(null, {
        status: upstream.status === 404 ? 404 : 502,
        headers: { 'Cache-Control': 'public, max-age=30, s-maxage=30' },
      })
    }

    const contentType = upstream.headers.get('content-type') ?? 'image/jpeg'
    if (!contentType.startsWith('image/')) {
      return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=30' } })
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': IMMUTABLE,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return new NextResponse(null, {
      status: 504,
      headers: { 'Cache-Control': 'public, max-age=15', 'Retry-After': '30' },
    })
  } finally {
    clearTimeout(timeout)
  }
}
