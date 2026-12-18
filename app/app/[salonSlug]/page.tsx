import PublicSalonPage from '@/components/client/PublicSalonPage'
import { fetchSalonPublicBranding } from '@/lib/client/salon-branding'

type Props = { params: Promise<{ salonSlug: string }> }

export default async function ClientSalonPage({ params }: Props) {
  const { salonSlug } = await params
  const initialBranding = await fetchSalonPublicBranding(salonSlug)

  return <PublicSalonPage initialBranding={initialBranding} />
}
