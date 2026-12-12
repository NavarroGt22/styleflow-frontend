'use client'

import { useMemo, useState } from 'react'
import { BriefcaseBusiness, FileText, Megaphone, MessageCircle, Send, Webhook } from 'lucide-react'
import { getSessionUser } from '@/lib/auth'
import type { AdminTabProps } from '@/lib/admin/types'
import AdminMarketingTab from './AdminMarketingTab'
import AdminMessageTemplatesPanel from './AdminMessageTemplatesPanel'
import AdminMyWhatsAppTab from './AdminMyWhatsAppTab'
import AdminWhatsAppDispatchesPanel from './AdminWhatsAppDispatchesPanel'

type CrmSubTab = 'modelos' | 'marketing' | 'disparos' | 'webhook' | 'meu-whatsapp'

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
        { id: 'modelos', label: 'Modelos', icon: FileText },
        { id: 'marketing', label: 'Campanhas', icon: Megaphone },
        { id: 'disparos', label: 'Disparos', icon: Send },
        { id: 'webhook', label: 'Webhook', icon: Webhook },
      )
    } else if (canOpenMyWhatsApp) {
      // Profissional: WhatsApp fica na própria aba (dono vê dentro do Webhook)
      items.push({ id: 'meu-whatsapp', label: 'WhatsApp', icon: MessageCircle })
    }
    return items
  }, [isOwner, canOpenMyWhatsApp])

  const [crmSubTab, setCrmSubTab] = useState<CrmSubTab>(() =>
    isOwner ? 'modelos' : 'meu-whatsapp',
  )

  const activeSubTab = subTabs.some((t) => t.id === crmSubTab)
    ? crmSubTab
    : subTabs[0]?.id ?? 'meu-whatsapp'

  const brandActive = 'text-white shadow-md'
  const brandStyle = {
    background: 'var(--brand, #d5a85c)',
    boxShadow: '0 4px 14px color-mix(in srgb, var(--brand, #d5a85c) 28%, transparent)',
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-start gap-3">
        <div
          className="grid size-10 place-items-center rounded-xl text-white"
          style={{ background: 'var(--brand, #d5a85c)' }}
        >
          <BriefcaseBusiness className="size-5" />
        </div>
        <div>
          <h3 className={`text-base font-bold sm:text-lg ${lightMode ? 'text-slate-900' : 'text-white'}`}>
            CRM
          </h3>
          <p className={`mt-1 text-xs sm:text-sm ${lightMode ? 'text-slate-500' : 'text-slate-400'}`}>
            {isOwner
              ? 'Modelos, campanhas, disparos e conexão (webhook + WhatsApp).'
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
                    ? brandActive
                    : lightMode
                      ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
                style={active ? brandStyle : undefined}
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
      ) : activeSubTab === 'disparos' ? (
        <AdminWhatsAppDispatchesPanel salonId={props.salonId} lightMode={lightMode} />
      ) : activeSubTab === 'modelos' ? (
        <AdminMessageTemplatesPanel salonId={props.salonId} lightMode={lightMode} />
      ) : activeSubTab === 'webhook' ? (
        <div className="space-y-4 sm:space-y-5">
          <AdminMarketingTab {...props} crmPanel="webhook" hideOuterHeader />
          {canOpenMyWhatsApp ? <AdminMyWhatsAppTab {...props} embedded /> : null}
        </div>
      ) : (
        <AdminMarketingTab {...props} crmPanel="marketing" hideOuterHeader />
      )}
    </div>
  )
}
