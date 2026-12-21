import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { fetchSalonPublicBranding, salonBrandingMetadata } from '@/lib/client/salon-branding'

type Props = {
  children: React.ReactNode
  params: Promise<{ salonSlug: string }>
}

/** Garante OG/favicon no link /login (é o que mais compartilham no WhatsApp). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { salonSlug } = await params
  const branding = await fetchSalonPublicBranding(salonSlug)
  if (!branding) return {}

  const h = await headers()
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim()
  const meta = salonBrandingMetadata(branding, {
    host,
    path: `/app/${branding.salonSlug}/login`,
  })

  return {
    ...meta,
    title: { absolute: branding.brandName },
  }
}

export default function SalonLoginLayout({ children }: Props) {
  return children
}
