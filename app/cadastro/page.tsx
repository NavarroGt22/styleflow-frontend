import type { Metadata } from 'next'
import AdminSignupForm from '@/components/admin/AdminSignupForm'

export const metadata: Metadata = {
  title: 'Teste grátis por 7 dias',
  description: 'Crie sua barbearia no MeuCorteJá e teste o plano Pro grátis por 7 dias, sem cartão.',
}

export default function CadastroPage() {
  return <AdminSignupForm />
}
