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

/** Branding público do salão (SSR / OG / favicon). */
export async function fetchSalonPublicBranding(
  salonSlug: string,
): Promise<SalonPublicBranding | null> {
  const slug = salonSlug.toLowerCase().trim()
  const base = apiBase()
  if (!slug || !base) return null

  try {
    const res = await fetch(`${base}/api/v1/tenants/public-branding/${encodeURIComponent(slug)}`, {
      headers: { Accept: 'application/json' },
      next: { revalidate: 120 },
    })
    if (!res.ok) return null
    return (await res.json()) as SalonPublicBranding
  } catch {
    return null
  }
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
      default: title,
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
