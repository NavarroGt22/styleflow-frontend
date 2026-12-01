'use client'

import { useMemo, useState } from 'react'
import { BriefcaseBusiness, Megaphone, MessageCircle, Webhook } from 'lucide-react'
import { getSessionUser } from '@/lib/auth'
import type { AdminTabProps } from '@/lib/admin/types'
import AdminMarketingTab from './AdminMarketingTab'
import AdminMyWhatsAppTab from './AdminMyWhatsAppTab'

type CrmSubTab = 'marketing' | 'webhook' | 'meu-whatsapp'

export default function AdminCrmTab(props: AdminTabProps & { salonSlug?: string }) {
  const lightMode = props.lightMode
  const sessionUser = getSessionUser()
  const isOwner = sessionUser?.role === 'OWNER' || sessionUser?.role === 'SUPER_ADMIN'
  const canOpenMyWhatsApp =
    isOwner ||
    sessionUser?.role === 'PROFESSIONAL' ||
    Boolean(sessionUser?.professionalProfile)

  const subTabs = useMemo(() => {
    const items: { id: CrmSubTab; label: string; icon: typeof Megaphone }[] = []
    if (isOwner) {
      items.push(
        { id: 'marketing', label: 'Marketing', icon: Megaphone },
        { id: 'webhook', label: 'Webhook', icon: Webhook },
      )
    }
    if (canOpenMyWhatsApp) {
      items.push({ id: 'meu-whatsapp', label: 'WhatsApp', icon: MessageCircle })
    }
    return items
  }, [isOwner, canOpenMyWhatsApp])

  const [crmSubTab, setCrmSubTab] = useState<CrmSubTab>(() =>
    isOwner ? 'marketing' : 'meu-whatsapp',
  )

  const activeSubTab = subTabs.some((t) => t.id === crmSubTab)
    ? crmSubTab
    : subTabs[0]?.id ?? 'meu-whatsapp'

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-start gap-3">
        <div
          className={`grid size-10 place-items-center rounded-xl ${
            lightMode ? 'bg-indigo-50 text-indigo-700' : 'bg-indigo-950/40 text-indigo-300'
          }`}
        >
          <BriefcaseBusiness className="size-5" />
        </div>
        <div>
          <h3 className={`text-base font-bold sm:text-lg ${lightMode ? 'text-slate-900' : 'text-white'}`}>
            CRM
          </h3>
          <p className={`mt-1 text-xs sm:text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            {isOwner
              ? 'Marketing, webhook n8n/Evolution e o WhatsApp do seu perfil profissional.'
              : 'WhatsApp do seu perfil — instance e preferências do remetente.'}
          </p>
        </div>
      </div>

      {subTabs.length > 1 ? (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {subTabs.map((tab) => {
            const Icon = tab.icon
            const active = activeSubTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCrmSubTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25'
                    : lightMode
                      ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Icon className="size-3.5" />
                {tab.label}
              </button>
            )
          })}
        </div>
      ) : null}

      {activeSubTab === 'meu-whatsapp' ? (
        <AdminMyWhatsAppTab {...props} embedded />
      ) : (
        <AdminMarketingTab
          {...props}
          crmPanel={activeSubTab === 'webhook' ? 'webhook' : 'marketing'}
          hideOuterHeader
        />
      )}
    </div>
  )
}
