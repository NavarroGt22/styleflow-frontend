import { ImageResponse } from 'next/og'
import { fetchSalonPublicBranding } from '@/lib/client/salon-branding'

export const runtime = 'nodejs'
export const revalidate = 120

type Ctx = { params: Promise<{ salonSlug: string }> }

/** Card Open Graph 1200×630 — título/logo da barbearia no preview do WhatsApp. */
export async function GET(_req: Request, ctx: Ctx) {
  const { salonSlug } = await ctx.params
  const branding = await fetchSalonPublicBranding(salonSlug)
  const title = branding?.brandName || branding?.salonName || 'Barbearia'
  const subtitle = branding?.description?.slice(0, 120) || 'Agendamento e fila online'
  const accent = branding?.primaryColor || '#d5a85c'
  const logo = branding?.logoUrl || branding?.faviconUrl || null
  const hero = branding?.heroImageUrl || null

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          padding: 64,
          background: hero
            ? `#0b0d0e`
            : `linear-gradient(145deg, #0b0d0e 0%, ${accent}55 55%, #0b0d0e 100%)`,
          position: 'relative',
          color: 'white',
          fontFamily: 'sans-serif',
        }}
      >
        {hero ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={hero}
            alt=""
            width={1200}
            height={630}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity: 0.45,
            }}
          />
        ) : null}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(180deg, rgba(11,13,14,0.15) 0%, rgba(11,13,14,0.92) 78%)',
          }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 28, position: 'relative' }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logo}
              alt=""
              width={120}
              height={120}
              style={{
                width: 120,
                height: 120,
                borderRadius: 28,
                objectFit: 'cover',
                border: '3px solid rgba(255,255,255,0.35)',
              }}
            />
          ) : (
            <div
              style={{
                width: 120,
                height: 120,
                borderRadius: 28,
                background: accent,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 52,
                fontWeight: 700,
                color: '#0b0d0e',
              }}
            >
              {title.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 860 }}>
            <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.05 }}>{title}</div>
            <div style={{ marginTop: 14, fontSize: 28, color: 'rgba(255,255,255,0.78)', lineHeight: 1.3 }}>
              {subtitle}
            </div>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  )
}
