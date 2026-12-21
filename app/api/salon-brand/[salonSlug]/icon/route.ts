import { readFile } from 'fs/promises'
import path from 'path'
import { NextResponse } from 'next/server'
import { fetchSalonPublicBrandingResult, parseDataUrl } from '@/lib/client/salon-branding'

export const runtime = 'nodejs'
export const revalidate = 120

async function defaultFavicon(): Promise<NextResponse> {
  try {
    const file = await readFile(path.join(process.cwd(), 'public', 'favicon.svg'))
    return new NextResponse(file, {
      headers: {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'public, max-age=300, s-maxage=120',
      },
    })
  } catch {
    return new NextResponse(null, { status: 404 })
  }
}

async function imageFromSrc(src: string): Promise<NextResponse | null> {
  if (src.startsWith('data:')) {
    const parsed = parseDataUrl(src)
    if (!parsed) return null
    return new NextResponse(new Uint8Array(parsed.buffer), {
      headers: {
        'Content-Type': parsed.contentType,
        'Cache-Control': 'public, max-age=3600, s-maxage=600',
      },
    })
  }

  if (src.startsWith('http://') || src.startsWith('https://')) {
    try {
      const res = await fetch(src, { next: { revalidate: 600 } })
      if (!res.ok) return null
      const buf = Buffer.from(await res.arrayBuffer())
      return new NextResponse(buf, {
        headers: {
          'Content-Type': res.headers.get('content-type') || 'image/png',
          'Cache-Control': 'public, max-age=3600, s-maxage=600',
        },
      })
    } catch {
      return null
    }
  }

  return null
}

type Ctx = { params: Promise<{ salonSlug: string }> }

/** Favicon HTTP do salão (WhatsApp/aba leem URL absoluta, não data:). */
export async function GET(_req: Request, ctx: Ctx) {
  const { salonSlug } = await ctx.params
  const { branding, source } = await fetchSalonPublicBrandingResult(salonSlug)
  const src = branding?.faviconUrl || branding?.logoUrl
  let res: NextResponse | null = null
  if (src) res = await imageFromSrc(src)
  if (!res) res = await defaultFavicon()
  res.headers.set('X-Brand-Source', source)
  return res
}
