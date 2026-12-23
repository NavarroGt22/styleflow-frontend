export type AdminTab =
  | 'services'
  | 'agenda'
  | 'cancelados'
  | 'financeiro'
  | 'equipe'
  | 'estoque'
  | 'fila'
  | 'expediente'
  | 'salao'
  | 'clientes'
  | 'crm'
  | 'assinaturas'
  | 'ajuda'

export type Product = {
  id: string
  name: string
  price: number
  costPrice?: number | null
  stockQuantity: number
  minStockAlert: number
  isActive: boolean
  isReward?: boolean
  description?: string | null
  deletedAt?: string | null
  soldQuantity?: number
  revenue?: number
  costTotal?: number
  profit?: number
}

export type Service = {
  id: string
  name: string
  category: string
  duration: number
  price: number
  active: boolean
  description?: string | null
  /** Serviços são individuais: barbeiros que oferecem este corte. */
  professionalNames?: string[]
  professionalIds?: string[]
  /** Se o barbeiro logado oferece este corte. */
  isMine?: boolean
  /** Pode ser contratado sozinho. */
  standaloneAllowed?: boolean
  /** Pode aparecer como adicional. */
  addonAllowed?: boolean
  /** Componentes do combo (vínculos explícitos). */
  comboItemServiceIds?: string[]
  /** Hosts que habilitam este serviço como adicional. */
  addonHostServiceIds?: string[]
  /** Adicional fixo: aparece automaticamente em todos os cortes. */
  isDefaultCutAddon?: boolean
}

export type ProfessionalAttendanceMode = 'INHERIT' | 'SCHEDULE' | 'QUEUE'
export type EffectiveAttendanceMode = 'SCHEDULE' | 'QUEUE'

export type MyProfessionalProfile = {
  id: string
  name: string
  workStart: string
  workEnd: string
  /** Preferência do barbeiro: herda o salão, força agenda ou força fila. */
  attendanceMode?: ProfessionalAttendanceMode
  /** Resultado após aplicar a preferência ao padrão do salão. */
  effectiveMode?: EffectiveAttendanceMode
  /** Padrão atual do estabelecimento (Meu Salão). */
  salonQueueMode?: boolean
  /** @deprecated Preferir attendanceMode / effectiveMode. */
  queueMode?: boolean
  commissionRate?: number
  /** false = ainda usa o horário do salão como ponto de partida. */
  hasCustomHours: boolean
  /** Expediente por dia deste barbeiro: { "1": { open, close } }. */
  dayHours: Record<string, { open: string; close: string }>
  bookingCalendarMode: 'WEEK' | 'TODAY'
  salon: {
    id: string
    name: string
    openTime?: string | null
    closeTime?: string | null
    dayHours?: Record<string, { open: string; close: string }>
    closedDayMessage?: string | null
    bookingCalendarMode: 'WEEK' | 'TODAY'
    bookingMaxDaysAhead: number
  }
}

export type Appointment = {
  id: string
  status: string
  startTime: string
  endTime?: string | null
  professionalId?: string
  customerId?: string | null
  couponId?: string | null
  discountPercent?: number | null
  discountAmount?: number | null
  quotedPrice?: number | null
  customer?: { id?: string; user?: { name?: string; phone?: string } }
  service?: { name?: string; price?: number }
  /** Itens do atendimento (multi-serviço). Legado pode vir vazio. */
  items?: Array<{
    id?: string
    name: string
    unitPrice: number
    durationMinutes: number
    kind?: string
    coveredBySubscription?: boolean
  }>
  professional?: { id?: string; user?: { name?: string } }
  /** Preenchido quando o PIX do serviço já foi registrado. null = ainda não pago. */
  paidAt?: string | null
  coveredBySubscription?: boolean
  paymentMode?: 'STORE' | 'PIX' | 'CARD' | string | null
  paymentStatus?: 'NONE' | 'AWAITING' | 'PAID' | 'EXPIRED' | string | null
  financialRecord?: { paymentMethod?: string | null } | null
  /** Total devido em centavos (listagem agenda). */
  paymentTotalCents?: number
  /** Já recebido líquido em centavos. */
  paymentReceivedCents?: number
  /** Saldo a receber em centavos. */
  paymentBalanceCents?: number
  /** Situação derivada: UNPAID | PARTIAL | PAID | AWAITING | EXPIRED | COVERED */
  paymentSituation?: 'UNPAID' | 'PARTIAL' | 'PAID' | 'AWAITING' | 'EXPIRED' | 'COVERED' | string
}

export type CanceledAppointmentsResult = {
  date: string
  /** Dono/super admin pode escolher de qual profissional quer ver; funcionário vê só o dele. */
  canSelectProfessional: boolean
  professionalId: string | null
  items: (Appointment & { professionalId?: string })[]
}

export type Professional = {
  id: string
  userId?: string
  commissionRate: number
  workStart: string
  workEnd: string
  /** Minutos extras depois do atendimento. 0 = sem preparação. */
  prepMinutes?: number
  /** Preferência INHERIT | SCHEDULE | QUEUE (quando a API enviar). */
  attendanceMode?: ProfessionalAttendanceMode | string
  queueMode?: boolean
  isActive?: boolean
  /** false = Atendimento (não aparece no booking). */
  bookable?: boolean
  user?: { id?: string; name?: string; email?: string; phone?: string | null; role?: string }
}

export type FinancialScope = 'SALON' | 'PROFESSIONAL'

export type FinancialSummary = {
  period: { from: string; to: string }
  professionalId: string | null
  scope: FinancialScope
  services: {
    gross: number
    /** Soma das taxas Mercado Pago (PIX/cartão online). Loja = 0. */
    gatewayFees?: number
    /** Bruto − taxas gateway (antes da comissão do barbeiro). */
    netAfterGateway?: number
    net: number
    commission: number
    commissionRate: number | null
    appointments: number
  }
  /** "N/P" no app: venda de produto do estoque, fora do serviço. */
  products: { revenue: number; quantity: number }
  expenses: number
  subscriptions?: {
    gross: number
    gatewayFees: number
    net: number
    count: number
  }
  /**
   * Métricas de caixa do período (por occurredAt).
   * Recebido ≠ lucro — gateway fees ficam em services/subscriptions.
   */
  cash?: {
    totalReceived: number
    refundsSum: number
    receivedMinusRefunds: number
    partialCount: number
    activeBalanceDue: number
    basis: {
      movementDateField: 'occurredAt'
      period: { from: string; to: string }
    }
  }
}

export type FinancialDailyPoint = {
  day: number
  date: string
  appointments: number
  gross: number
  net: number
  products: number
  /** Quem cortou no dia (balanço geral do salão). */
  barbers?: Array<{ name: string; appointments: number; gross: number }>
}

export type FinancialDailySeries = {
  month: string
  professionalId: string | null
  days: FinancialDailyPoint[]
}

export type FinancialServiceRow = {
  serviceId: string | null
  name: string
  category: string | null
  count: number
  gross: number
  gatewayFees?: number
  professionalId?: string | null
  professionalName?: string | null
}

export type FinancialServicesReport = {
  period: { from: string; to: string }
  professionalId: string | null
  services: FinancialServiceRow[]
  categories: { category: string; count: number; gross: number }[]
  byProfessional?: Array<{ professionalId: string; name: string; count: number; gross: number }>
}

export type FinancialDashboard = {
  totalRevenue: number
  totalCommissions: number
  netProfit: number
  completedCuts?: number
  period?: { from: string | null; to: string | null }
  recentRecords: Array<{
    id: string
    amount: number
    isExpense: boolean
    createdAt: string
    paymentMethod?: string
    gatewayFeeAmount?: number
    netAmount?: number | null
    gatewayFeeLabel?: string | null
    description?: string | null
    appointment?: {
      service?: { name?: string }
      professional?: { user?: { name?: string } }
    }
    productSale?: {
      product?: { name?: string }
      professional?: { user?: { name?: string } }
    }
  }>
}

export type AdminTabProps = {
  salonId?: string
  lightMode?: boolean
  ownerUserId?: string
  salonSlug?: string
  /** `fila` ainda é aceito e redireciona para Funcionamento (`expediente`). */
  initialSalonSubTab?: 'general' | 'temas' | 'expediente' | 'comissao' | 'fila'
  onNavigateTab?: (tab: AdminTab, options?: { salonSubTab?: 'general' | 'temas' | 'expediente' | 'comissao' | 'fila' }) => void
  /** Abre o painel Meu Link (modalidade individual do barbeiro). */
  onOpenMyLink?: () => void
}

export type QueueWhatsAppDispatchEvent = 'QUEUE_POSITION' | 'QUEUE_NEXT' | 'QUEUE_CALLED'

/** Histórico recente de avisos WhatsApp da sessão (embutido no GET da fila). */
export type QueueWhatsAppDispatch = {
  entryId: string
  event: QueueWhatsAppDispatchEvent | string
  waitingPosition: number
  ok: boolean
  unavailableReason?: string | null
  createdAt: string
  toPhoneMasked?: string | null
}

export type QueueEntry = {
  id: string
  position: number
  status: string
  estimatedStart?: string | null
  actualStart?: string | null
  clientName?: string
  customerName?: string
  serviceName?: string
  serviceDuration?: number
  customer?: { user?: { name?: string; phone?: string } }
  service?: { name?: string; duration?: number; price?: number }
  appointment?: Appointment & {
    customer?: { user?: { name?: string; phone?: string } }
    service?: { name?: string; duration?: number; price?: number }
  }
}

export type SalonSettings = {
  id: string
  name: string
  slug: string
  phone?: string | null
  address?: string | null
  cep?: string | null
  latitude?: number | null
  longitude?: number | null
  queueRadiusMeters?: number
  openTime?: string
  closeTime?: string
  openWeekdays?: number[]
  /** Horário por dia: chave "0"…"6". Ausente = fechado naquele dia. */
  dayHours?: Record<string, { open: string; close: string }>
  closedDayMessage?: string | null
  bookingCalendarMode?: 'WEEK' | 'TODAY'
  bookingLinkEnabled?: boolean
  bookingMaxDaysAhead?: number
  bookingMinAdvanceMinutes?: number
  bookingAllowClientCancel?: boolean
  bookingAllowClientReschedule?: boolean
  bookingCancelMinMinutes?: number
  bookingSuccessGif?: boolean
  bookingExtraText?: string | null
  /** Texto do compartilhamento do "Meu link". Aceita {link} e {estabelecimento}. */
  bookingShareMessage?: string | null
  /** Cor só da página pública de agendamento; vazio usa a cor da marca do tenant. */
  bookingPrimaryColor?: string | null
  /** Minutos entre as opções de início. A duração do serviço é outra coisa. */
  bookingSlotIntervalMinutes?: number
  /** Permite cliente pagar entrada de 50% online no agendamento. */
  allowOnlineDeposit50?: boolean
  /** Exige pagamento online (bloqueia “pagar na loja”). Só faz sentido com allowOnlineDeposit50. */
  requireOnlineDeposit?: boolean
  /** Espelho público: ['FULL'] ou ['FULL','DEPOSIT_50']. */
  paymentCollectModes?: Array<'FULL' | 'DEPOSIT_50' | string>
  instagramUrl?: string | null
  queueMode?: boolean
  queueAutoAdvance?: boolean
  queueAllowClientView?: boolean
  queueNotifyClient?: boolean
  queueNotifyAhead?: number
  appointmentRemindMinutes?: number
  queueAllowSkip?: boolean
  queueSkipTimeoutMin?: number
  /** Horário (HH:MM) a partir do qual a fila aceita entradas. */
  queueOpenTime?: string | null
  /** Limite (HH:MM) para entrar na fila — não fecha a sessão sozinho. */
  queueEntryCutoffTime?: string | null
  /** Máx. de clientes WAITING (não conta em atendimento). null = ilimitado. */
  queueMaxWaiting?: number | null
  /** Layout da agenda admin: menu1 (produção) | menu2 (design). Só via banco. */
  adminAgendaLayout?: 'menu1' | 'menu2'
  whatsappTemplate?: string | null
  whatsappBookingTemplate?: string | null
  whatsappCancelSalonTemplate?: string | null
  whatsappCancelClientTemplate?: string | null
  whatsappRescheduleTemplate?: string | null
  whatsappPixChargeTemplate?: string | null
  whatsappPaymentConfirmedTemplate?: string | null
  autoMsgBookingEnabled?: boolean
  autoMsgPixChargeEnabled?: boolean
  autoMsgPaymentConfirmedEnabled?: boolean
  autoMsgCancelSalonEnabled?: boolean
  autoMsgCancelClientEnabled?: boolean
  autoMsgRescheduleEnabled?: boolean
  autoMsgQueuePositionEnabled?: boolean
  autoMsgQueueNextEnabled?: boolean
  autoMsgQueueCalledEnabled?: boolean
  autoMsgQueueJoinedEnabled?: boolean
  whatsappQueuePositionTemplate?: string | null
  whatsappQueueNextTemplate?: string | null
  whatsappQueueCalledTemplate?: string | null
  whatsappQueueJoinedTemplate?: string | null
  whatsappWinbackTemplate?: string | null
  whatsappWinbackEnabled?: boolean
  whatsappWinbackDays?: number
  whatsappGatewayUrl?: string | null
  whatsappGatewayToken?: string | null
  /** Instance Evolution padrão do salão (payload n8n quando o profissional herda). */
  whatsappEvolutionInstance?: string | null
  ownerId?: string
  productCommissionEnabled?: boolean
  productCommissionRate?: number
  loyaltyResetMode?: 'LIFETIME' | 'MONTHLY'
  /** E-mail PIX mascarado. Só o OWNER recebe este campo. Nunca é a chave em claro. */
  pixKeyEmailMasked?: string | null
  pixMerchantCity?: string | null
  pixChargeProvider?: 'MANUAL' | 'XGATE' | 'MERCADO_PAGO'
  tenant?: {
    id?: string
    name?: string
    slug?: string
    subdomain?: string | null
    clientDomain?: string | null
    customDomain?: string | null
    adminDomain?: string | null
    primaryColor?: string
    secondaryColor?: string | null
    customBrandName?: string | null
    historyText?: string | null
    logoUrl?: string | null
    heroImageUrl?: string | null
    faviconUrl?: string | null
    lpSinceYear?: number | null
    /** FREE | BASIC | PRO | ENTERPRISE. Automação WhatsApp só persiste em PRO/ENTERPRISE. */
    level?: string | null
  }
}

/** GET/PUT /professionals/me/whatsapp — null em flag/template = herdar o salão. */
export type ProfessionalWhatsAppMine = {
  professionalId?: string
  salonId?: string
  source: 'HERDAR_SALAO' | 'PROPRIO'
  whatsappNumber: string | null
  evolutionInstance: string | null
  templates: Partial<Record<string, string | null>>
  flags: Partial<Record<string, boolean | null>>
  salon: {
    whatsappEvolutionInstance: string | null
    whatsappGatewayUrl: string | null
    templates?: Partial<Record<string, string | null>>
  }
  effective: { source: string; instance: string; professionalId?: string } | null
  resolveError: string | null
  evolutionConfigured?: boolean
  /** A API devolve false até a Evolution confirmar a instance. */
  connected: boolean
}

export type ProfessionalWhatsAppUpdate = {
  source?: 'HERDAR_SALAO' | 'PROPRIO'
  whatsappNumber?: string | null
  evolutionInstance?: string | null
  whatsappBookingTemplate?: string | null
  whatsappQueuePositionTemplate?: string | null
  whatsappQueueNextTemplate?: string | null
  whatsappQueueCalledTemplate?: string | null
  whatsappQueueJoinedTemplate?: string | null
  autoMsgQueuePositionEnabled?: boolean | null
  autoMsgQueueNextEnabled?: boolean | null
  autoMsgQueueCalledEnabled?: boolean | null
  autoMsgQueueJoinedEnabled?: boolean | null
}

export type QueuePauseAppointment = {
  id: string
  status: string
  createdAt: string
  startTime?: string | null
  endTime?: string | null
}

/** Resposta de POST /queue/:sessionId/(close|reopen|pause|resume). */
export type QueueControlState = {
  message: string
  sessionId: string
  isOpen: boolean
  paused: boolean
  pausedAt: string | null
  pauseAppointmentId: string | null
  pauseAppointment: QueuePauseAppointment | null
}

export type QueueSession = {
  id: string
  status?: string
  date: string
  isOpen?: boolean
  paused?: boolean
  pausedAt?: string | null
  pauseAppointmentId?: string | null
  pauseAppointment?: QueuePauseAppointment | null
  entries?: QueueEntry[]
  professional?: { user?: { name?: string } }
  recentWhatsAppDispatches?: QueueWhatsAppDispatch[]
}

export type AdminDashboardProps = {
  /** Slug do salão da rota /admin/:slug — obrigatório; não existe salão padrão. */
  salonSlug: string
  brandName?: string
  unitName?: string
  ownerName?: string
  salonId?: string
  primaryColor?: string
  useMock?: boolean
}

export type LoyaltyRewardType = 'CUSTOM_TEXT' | 'FREE_CUT' | 'PRODUCT'

export type LoyaltyReward = {
  id: string
  title: string
  description?: string | null
  cutsRequired: number
  rewardType: LoyaltyRewardType
  productId?: string | null
  groupId?: string | null
  isActive: boolean
  product?: { id: string; name: string; stockQuantity: number; isReward?: boolean } | null
}

export type SalonCustomer = {
  id: string
  userId: string
  name: string
  email: string
  phone?: string | null
  isActive: boolean
  completedCuts: number
  /** Com quem o cliente já cortou (histórico completo), do que mais cortou para o menos. */
  barbers?: Array<{ professionalId: string; name: string; cuts: number }>
  groups?: Array<{ id: string; name: string; color: string }>
  availableRewards: Array<{
    earnId: string
    rewardId: string
    title: string
    rewardType: LoyaltyRewardType
    cutsAtEarn: number
    periodKey: string
  }>
}

export type CustomersListResponse = {
  loyaltyResetMode: 'LIFETIME' | 'MONTHLY'
  periodKey: string
  summary: {
    totalCustomers: number
    totalCutsInPeriod: number
    availableRewards: number
  }
  customers: SalonCustomer[]
}
