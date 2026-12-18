import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { PRODUCT_NAME } from '@/lib/brand'
import { fetchSalonPublicBranding, salonBrandingMetadata } from '@/lib/client/salon-branding'

type Props = {
  children: React.ReactNode
  params: Promise<{ salonSlug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { salonSlug } = await params
  const branding = await fetchSalonPublicBranding(salonSlug)
  if (!branding) {
    return {
      title: PRODUCT_NAME,
      description: 'Agendamento e gestão para barbearias e salões.',
    }
  }

  const h = await headers()
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim()

  return salonBrandingMetadata(branding, {
    host,
    path: `/app/${branding.salonSlug}`,
  })
}

export default async function SalonSlugLayout({ children, params }: Props) {
  const { salonSlug } = await params
  const branding = await fetchSalonPublicBranding(salonSlug)
  const accent = branding?.primaryColor || '#d5a85c'

  return (
    <>
      {/* Cor da marca no primeiro paint — evita flash dourado/MeuCorteJá */}
      <style
        dangerouslySetInnerHTML={{
          __html: `:root{--brand:${accent};--brand-primary:${accent};}`,
        }}
      />
      {children}
    </>
  )
}
