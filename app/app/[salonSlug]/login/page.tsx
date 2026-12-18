import ClientAuthPage from '@/components/client/ClientAuthPage'
import { fetchSalonPublicBranding } from '@/lib/client/salon-branding'

type Props = { params: Promise<{ salonSlug: string }> }

export default async function ClientLoginPage({ params }: Props) {
  const { salonSlug } = await params
  const initialBranding = await fetchSalonPublicBranding(salonSlug)

  return <ClientAuthPage mode="login" initialBranding={initialBranding} />
}
