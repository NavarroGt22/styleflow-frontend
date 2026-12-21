import { cache } from 'react'
import type { Metadata } from 'next'
import { PRODUCT_NAME } from '@/lib/brand'

export type SalonPublicBranding = {
  salonId: string
  salonSlug: string
  salonName: string
  brandName: string
  description: string
  logoUrl?: string | null
  faviconUrl?: string | null
  heroImageUrl?: string | null
  primaryColor?: string | null
  secondaryColor?: string | null
  tenantId?: string
  tenantSlug?: string
  tenantName?: string
  subdomain?: string
  customBrandName?: string | null
  historyText?: string | null
  lpSinceYear?: string | null
}

/** Converte branding público no formato usado pelos componentes client. */
export function brandingToTenant(branding: SalonPublicBranding) {
  return {
    id: branding.tenantId || '',
    name: branding.tenantName || branding.salonName || branding.brandName,
    slug: branding.tenantSlug || branding.salonSlug,
    subdomain: branding.subdomain || branding.tenantSlug || branding.salonSlug,
    logoUrl: branding.logoUrl,
    faviconUrl: branding.faviconUrl,
    primaryColor: branding.primaryColor || undefined,
    secondaryColor: branding.secondaryColor,
    customBrandName: branding.customBrandName || branding.brandName,
    historyText: branding.historyText,
    heroImageUrl: branding.heroImageUrl,
    lpSinceYear: branding.lpSinceYear,
  }
}

function apiBase() {
  return (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '')
}

/** SSR nunca pode ficar preso na API: sem resposta nesse prazo, a página renderiza sem marca. */
const BRANDING_TIMEOUT_MS = 3000

export type SalonBrandingResult = {
  branding: SalonPublicBranding | null
  /** api | no-config | timeout | http_<status> | error_<nome> */
  source: string
}

async function loadSalonPublicBranding(slug: string): Promise<SalonBrandingResult> {
  const base = apiBase()
  if (!slug || !base) return { branding: null, source: 'no-config' }

  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<SalonBrandingResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve({ branding: null, source: 'timeout' })
    }, BRANDING_TIMEOUT_MS)
  })

  const request = (async (): Promise<SalonBrandingResult> => {
    try {
      const res = await fetch(`${base}/api/v1/tenants/public-branding/${encodeURIComponent(slug)}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
      })
      if (!res.ok) return { branding: null, source: `http_${res.status}` }
      return { branding: (await res.json()) as SalonPublicBranding, source: 'api' }
    } catch (e) {
      const name = e instanceof Error ? (e.cause as { code?: string } | undefined)?.code || e.name : 'unknown'
      return { branding: null, source: `error_${name}` }
    }
  })()

  try {
    return await Promise.race([request, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Branding + origem do resultado. Uma chamada por request (layout + metadata + page). */
export const fetchSalonPublicBrandingResult = cache(
  (salonSlug: string): Promise<SalonBrandingResult> =>
    loadSalonPublicBranding(salonSlug.toLowerCase().trim()),
)

/** Branding público do salão (SSR / OG / favicon). */
export async function fetchSalonPublicBranding(
  salonSlug: string,
): Promise<SalonPublicBranding | null> {
  return (await fetchSalonPublicBrandingResult(salonSlug)).branding
}

function absoluteSiteUrl(host?: string | null) {
  const h = (host || '').split(',')[0].trim().split(':')[0].toLowerCase()
  if (h) return `https://${h}`
  const fallback = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL
  if (fallback) {
    return fallback.startsWith('http') ? fallback.replace(/\/$/, '') : `https://${fallback}`
  }
  return 'https://app.meucorteja.com'
}

/** Metadata SSR: título, descrição, favicon e Open Graph da barbearia. */
export function salonBrandingMetadata(
  branding: SalonPublicBranding,
  opts?: { host?: string | null; path?: string },
): Metadata {
  const site = absoluteSiteUrl(opts?.host)
  const path = opts?.path || `/app/${branding.salonSlug}`
  const pageUrl = `${site}${path.startsWith('/') ? path : `/${path}`}`
  const iconPath = `/api/salon-brand/${encodeURIComponent(branding.salonSlug)}/icon`
  const ogPath = `/api/salon-brand/${encodeURIComponent(branding.salonSlug)}/og`
  const title = branding.brandName || branding.salonName || PRODUCT_NAME
  const description = branding.description || `Agende em ${title}.`

  return {
    title: {
      absolute: title,
      template: `%s | ${title}`,
    },
    description,
    applicationName: title,
    metadataBase: new URL(site),
    icons: {
      icon: [{ url: iconPath }],
      shortcut: iconPath,
      apple: [{ url: iconPath }],
    },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      url: pageUrl,
      siteName: title,
      title,
      description,
      images: [
        {
          url: ogPath,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogPath],
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: 'black-translucent',
      title,
    },
  }
}

export function parseDataUrl(dataUrl: string): { contentType: string; buffer: Buffer } | null {
  const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$/i.exec(dataUrl)
  if (!match) return null
  try {
    return {
      contentType: match[1] || 'image/png',
      buffer: Buffer.from(match[2], 'base64'),
    }
  } catch {
    return null
  }
}
