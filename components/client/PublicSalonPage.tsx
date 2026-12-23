'use client'

import { useState, useEffect, useRef, useMemo } from 'react';
import { toast } from '@/lib/client/toast';
import { useParams, useRouter } from 'next/navigation';
import { Clock, AlertCircle, Check, CheckCircle, CreditCard, Gift, QrCode, Store } from 'lucide-react';
import { secureFetch as fetch } from '@/lib/client/api';
import { useTenantBranding, useTenantDocumentTitle, useTenantFavicon, type TenantBranding } from '@/lib/client/useTenant';
import { PRODUCT_NAME, PRODUCT_NAME_UPPER } from '@/lib/brand';
import { apiUrl, wsUrl } from '@/lib/client/config';
import { isCustomDomainHost } from '@/lib/client/domains';
import {
  brandingToTenant,
  type SalonPublicBranding,
} from '@/lib/client/salon-branding';
import { getClientGeolocation } from '@/lib/client/geolocation';
import BookingDateTimePicker from '@/components/client/BookingDateTimePicker';
import {
  ClientSalonBlocked,
  ClientSalonError,
  ClientSalonLoading,
  SALON_UNAVAILABLE_MESSAGE,
  clientBrandStyles,
} from '@/components/client/ClientSalonShell';
import { ClientTopBar } from '@/components/client/ClientTopBar';
import ClientProfileSheet from '@/components/client/ClientProfileSheet';
import ClientPlansSheet from '@/components/client/ClientPlansSheet';
import { BookingHero } from '@/components/client/booking/BookingHero';
import {
  BookingPaymentPending,
  type PendingPaymentInfo,
} from '@/components/client/booking/BookingPaymentPending';
import { DynamicQueueSection } from '@/components/client/queue/DynamicQueueSection';
import type { QueueSession } from '@/components/client/queue/types';
import { readClientSession, setSalonCache } from '@/lib/client/salon-cache';
import {
  clearPendingPaymentStorage,
  readPendingPaymentStorage,
  writePendingPaymentStorage,
} from '@/lib/client/pending-payment-storage';
import { useConfirm } from '@/components/admin/ui/useConfirm';
import {
  compositionSelectionIssue,
  isPrimaryBookableOption,
  isUnofferableAddon,
  type BookingServiceOption,
} from '@/lib/client/appointment-items';
import { isCutLikeService } from '@/lib/admin/service-helpers';
import { isEffectiveQueueMode } from '@/lib/admin/attendance-mode';

type ClientPaymentMode = 'STORE' | 'PIX' | 'CARD';
type PaymentCollectMode = 'FULL' | 'DEPOSIT_50';

type OfferSlot = { time: string; available: boolean; startTime?: string; endTime?: string };

/** Mesma regra do backend: dueNow = floor(totalCents/2). */
function quoteCollect(totalReais: number, mode: PaymentCollectMode) {
  const totalCents = Math.max(0, Math.round(Number(totalReais) * 100));
  if (mode === 'FULL') {
    return {
      dueNowCents: totalCents,
      remainderCents: 0,
      dueNow: totalCents / 100,
      remainder: 0,
    };
  }
  const dueNowCents = Math.floor(totalCents / 2);
  const remainderCents = totalCents - dueNowCents;
  return {
    dueNowCents,
    remainderCents,
    dueNow: dueNowCents / 100,
    remainder: remainderCents / 100,
  };
}

const GENERIC_DEPOSIT_POLICY =
  'Cancelamento ou falta: a entrada pode não ser reembolsada, conforme a política do salão. Em caso de dúvida, fale com a barbearia.';

type AvailabilityQuote = {
  totalPrice: number | null
  durationMinutes: number | null
  error: string | null
}

type CoverageQuote = {
  covered?: boolean
  partial?: boolean
  reason?: string
  subscriptionName?: string
  items?: Array<{ serviceId: string; covered?: boolean; reason?: string }>
}

const PAY_WITH_PLAN_NOTICE =
  'Sua assinatura não cobre este horário. Você pode agendar pagando.'

const COVERAGE_REASON_COPY: Record<string, string> = {
  WEEKDAY_NOT_COVERED: PAY_WITH_PLAN_NOTICE,
  WEEKLY_LIMIT: PAY_WITH_PLAN_NOTICE,
  NO_BALANCE: PAY_WITH_PLAN_NOTICE,
  NO_COMPANION_BALANCE: 'Sem saldo de acompanhante neste ciclo — este corte será cobrado.',
  PROFESSIONAL_NOT_COVERED: PAY_WITH_PLAN_NOTICE,
  OUTSIDE_CYCLE: PAY_WITH_PLAN_NOTICE,
}

const FORCE_PAY_REASONS = new Set([
  'WEEKDAY_NOT_COVERED',
  'WEEKLY_LIMIT',
  'NO_BALANCE',
  'PROFESSIONAL_NOT_COVERED',
  'OUTSIDE_CYCLE',
])

function coverageNoticeMessages(quote: CoverageQuote | null): string[] {
  if (!quote) return []
  const messages: string[] = []
  const push = (reason?: string) => {
    if (!reason) return
    const copy = COVERAGE_REASON_COPY[reason]
    if (copy && !messages.includes(copy)) messages.push(copy)
  }
  if (quote.reason && quote.reason !== 'OK' && quote.reason !== 'PARTIAL') push(quote.reason)
  for (const item of quote.items ?? []) {
    if (
      item.reason === 'WEEKLY_LIMIT' ||
      item.reason === 'NO_BALANCE' ||
      item.reason === 'NO_COMPANION_BALANCE'
    ) {
      push(item.reason)
    }
  }
  return messages
}

/** Cobertura total/parcial usa assinatura; motivos de exclusão forçam pagamento (useSubscription=false). */
function shouldUseSubscription(quote: CoverageQuote | null): boolean {
  if (!quote) return false
  if (quote.covered) return true
  if (quote.partial) return true
  if (quote.reason && FORCE_PAY_REASONS.has(quote.reason)) return false
  return false
}

function uncoveredItemLabel(reason?: string): string | null {
  if (reason === 'WEEKLY_LIMIT') return 'Limite semanal'
  if (reason === 'NO_COMPANION_BALANCE') return 'Sem saldo de acompanhante'
  return null
}

/** Com acompanhante, o corte vai na frente: o backend usa o índice 0 no pool de acompanhante. */
function isCompanionCutService(item: BookingServiceOption): boolean {
  const probe = {
    category: item.category || '',
    isDefaultCutAddon: item.isDefaultCutAddon,
  }
  if (isCutLikeService({ ...probe, name: item.name })) return true
  if (item.catalogName && item.catalogName !== item.name) {
    return isCutLikeService({ ...probe, name: item.catalogName })
  }
  return false
}

function serviceIdsWithCompanionCutFirst(services: BookingServiceOption[], useCompanionCut: boolean): string[] {
  const ids = services.map((item) => String(item.id)).filter(Boolean)
  if (!useCompanionCut || services.length < 2) return ids
  const cutIndex = services.findIndex((item) => isCompanionCutService(item))
  if (cutIndex <= 0) return ids
  const ordered = [services[cutIndex], ...services.filter((_, index) => index !== cutIndex)]
  return ordered.map((item) => String(item.id)).filter(Boolean)
}

function benefitAvailableCount(row?: {
  granted?: number
  reserved?: number
  consumed?: number
  forfeited?: number
}): number {
  if (!row) return 0
  return Math.max(
    0,
    Number(row.granted || 0) - Number(row.reserved || 0) - Number(row.consumed || 0) - Number(row.forfeited || 0),
  )
}

function localDateTimeParts(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  const date = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return { date, time }
}

const isCustomDomain = isCustomDomainHost();

function GuestLoginRedirect({ loginPath }: { loginPath: string }) {
  const router = useRouter()
  useEffect(() => {
    router.replace(loginPath)
  }, [loginPath, router])
  return <ClientSalonLoading message="Abrindo agendamento..." />
}

export default function PublicSalonPage({
  initialBranding = null,
}: {
  initialBranding?: SalonPublicBranding | null
}) {
  const params = useParams<{ salonSlug?: string }>();
  const salonSlug = params?.salonSlug;
  const router = useRouter();
  const ssrTenant = initialBranding ? brandingToTenant(initialBranding) : null
  const [data, setData] = useState<any>(() =>
    ssrTenant
      ? {
          tenant: ssrTenant,
          salon: {
            id: initialBranding?.salonId,
            name: initialBranding?.salonName,
            slug: initialBranding?.salonSlug,
          },
        }
      : null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [billingLocked, setBillingLocked] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(() => readClientSession());
  const [profileOpen, setProfileOpen] = useState(false);
  const [loyalty, setLoyalty] = useState<any>(null);

  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined' ? localStorage.getItem('theme') !== 'light' : true,
  );
  // Diálogo "Você tem certeza?" dentro do app (window.confirm falha em PWA instalado)
  const { confirm: confirmDialogAsk, confirmDialog } = useConfirm(!isDark);

  useEffect(() => {
    const root = document.documentElement
    if (isDark) {
      root.classList.add('dark')
      document.body.classList.add('bg-[#0b0d0e]', 'text-white')
      document.body.classList.remove('bg-slate-50', 'text-slate-900')
      localStorage.setItem('theme', 'dark')
    } else {
      root.classList.remove('dark')
      document.body.classList.remove('bg-[#0b0d0e]', 'text-white')
      document.body.classList.add('bg-slate-50', 'text-slate-900')
      localStorage.setItem('theme', 'light')
    }
  }, [isDark])

  // States para Agendamento Comercial
  const [services, setServices] = useState<any[]>([]);
  const [professionals, setProfessionals] = useState<any[]>([]);
  const [selectedServices, setSelectedServices] = useState<BookingServiceOption[]>([]);
  const selectedService = selectedServices[0] ?? null;
  const selectedServiceIds = useMemo(
    () => selectedServices.map((item) => String(item.id)).filter(Boolean),
    [selectedServices],
  );
  const [compatibleAddons, setCompatibleAddons] = useState<BookingServiceOption[]>([]);
  const [availabilityQuote, setAvailabilityQuote] = useState<AvailabilityQuote>({
    totalPrice: null,
    durationMinutes: null,
    error: null,
  });
  const [plansOpen, setPlansOpen] = useState(false);
  const [subscriptionQuote, setSubscriptionQuote] = useState<CoverageQuote | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [subscriptionTick, setSubscriptionTick] = useState(0);
  const [useCompanionCut, setUseCompanionCut] = useState(false);
  const [companionName, setCompanionName] = useState('');
  const [mySubscription, setMySubscription] = useState<{
    name: string;
    endsAt: string | null;
    weekdays: number[];
    allowsCompanionCuts: boolean;
    companionAvailable: number;
    benefits: Array<{ name: string; available: number }>;
  } | null>(null);
  const companionAvailable = Math.max(0, mySubscription?.companionAvailable ?? 0);
  const companionCutActive = Boolean(
    mySubscription?.allowsCompanionCuts && useCompanionCut && companionAvailable > 0,
  );
  const bookingServiceIds = useMemo(
    () => serviceIdsWithCompanionCutFirst(selectedServices, companionCutActive),
    [selectedServices, companionCutActive],
  );
  const [blockedServiceIds, setBlockedServiceIds] = useState<string[]>([]);
  const [selectedProfessional, setSelectedProfessional] = useState<any>(null);
  const [lastProfessionalId, setLastProfessionalId] = useState<string | null>(null);
  const appliedLastProfessional = useRef(false);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTime, setSelectedTime] = useState<string>('');

  // States para Fila Dinâmica do Cliente
  const [activeQueueSession, setActiveQueueSession] = useState<any>(null);
  const [isJoinModalOpen, setIsJoinModalOpen] = useState(false);
  const [selectedQueueService, setSelectedQueueService] = useState<any>(null);
  const [joinQueueLoading, setJoinQueueLoading] = useState(false);
  const [joinQueueError, setJoinQueueError] = useState<string | null>(null);
  const [joinQueueSuccess, setJoinQueueSuccess] = useState<boolean>(false);

  const displayServices = (() => {
    const fromSession = (activeQueueSession?.services ?? []).filter((s: any) => s.isActive !== false)
    if (fromSession.length > 0) return fromSession
    return services.filter((s: any) => s.isActive !== false)
  })()

  const [timeSlots, setTimeSlots] = useState<OfferSlot[]>([]);
  const [loadingBookingData, setLoadingBookingData] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsRefreshKey, setSlotsRefreshKey] = useState(0);

  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState<any>(null);
  const [paymentMode, setPaymentMode] = useState<ClientPaymentMode | null>(null);
  const [paymentCollectMode, setPaymentCollectMode] = useState<PaymentCollectMode>('FULL');
  const [pendingPayment, setPendingPayment] = useState<PendingPaymentInfo | null>(null);
  /** AWAITING no servidor enquanto o usuário está no formulário (botão Concluir transação). */
  const [resumeHint, setResumeHint] = useState<{
    appointmentId: string;
    method: 'PIX' | 'CARD';
    expiresAt: string;
  } | null>(null);
  const [resumeLoading, setResumeLoading] = useState(false);
  const pendingRestoreSalonRef = useRef<string | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    name: string;
    percentOff: number;
    discountAmount: number;
    quotedPrice: number;
    originalPrice: number;
  } | null>(null);

  const { brandName, primaryColor: tenantColor, logoUrl, faviconUrl } = useTenantBranding(
    data?.tenant,
    {
      salonContext: Boolean(salonSlug),
      fallbackBrandName: initialBranding?.brandName || initialBranding?.salonName || '',
    },
  );
  useTenantFavicon(faviconUrl || logoUrl || null);
  useTenantDocumentTitle(brandName);
  // A cor do link é só desta página; sem ela, cai na cor da marca do tenant
  const primaryColor =
    (data?.salon?.bookingPrimaryColor as string | undefined) ||
    tenantColor ||
    initialBranding?.primaryColor ||
    undefined;

  useEffect(() => {
    const sessionUser = readClientSession();
    if (sessionUser) setCurrentUser(sessionUser);
  }, []);

  useEffect(() => {
    const salonId = data?.salon?.id;
    if (!currentUser || !salonId || !sessionStorage.getItem('client_token')) {
      setLoyalty(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(apiUrl(`/loyalty/me?salonId=${encodeURIComponent(salonId)}`));
        if (!res.ok) return;
        const payload = await res.json();
        if (!cancelled) setLoyalty(payload);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUser, data?.salon?.id]);

  const handleLogout = () => {
    sessionStorage.removeItem('client_token');
    sessionStorage.removeItem('client_user');
    sessionStorage.removeItem('client_refreshToken');
    setCurrentUser(null);
    setLoyalty(null);
    setSelectedServices([]);
    setCompatibleAddons([]);
    setSelectedProfessional(null);
    setSelectedDate('');
    setSelectedTime('');
    setBookingSuccess(null);
    const loginPath = salonSlug ? `/app/${salonSlug}/login` : '/login';
    router.replace(loginPath);
  };

  const compositionIssue = useMemo(
    () => compositionSelectionIssue(selectedServices),
    [selectedServices],
  );

  // Remove da seleção serviços que não têm como ser contratados (adicional sem liberação).
  useEffect(() => {
    if (!selectedServices.some((item) => isUnofferableAddon(item))) return;
    setSelectedServices((current) => current.filter((item) => !isUnofferableAddon(item)));
  }, [selectedServices]);

  const getServiceDisplayInfo = () => {
    if (!selectedServices.length) return null;
    const catalogPrice = selectedServices.reduce((sum, item) => sum + Number(item.price || 0), 0);
    const catalogDuration = selectedServices.reduce((sum, item) => sum + Number(item.duration || 0), 0);
    return {
      name: selectedServices.map((item) => item.name).join(' + '),
      // Prefere totais oficiais do availability; catálogo só como preview imediato.
      price: availabilityQuote.totalPrice != null ? availabilityQuote.totalPrice : catalogPrice,
      duration:
        availabilityQuote.durationMinutes != null
          ? availabilityQuote.durationMinutes
          : catalogDuration,
    };
  };

  const toggleSelectedService = (service: BookingServiceOption) => {
    setSelectedTime('');
    setPaymentMode(null);
    setSelectedServices((current) => {
      const removing = current.some((item) => item.id === service.id);
      const next = removing
        ? current.filter((item) => item.id !== service.id)
        : current.some((item) => item.id === service.id)
          ? current
          : [...current, service];
      const issue = compositionSelectionIssue(next);
      if (issue && removing) {
        setBookingError(issue);
      } else if (!issue) {
        setBookingError(null);
      }
      return next;
    });
  };

  const displayService = getServiceDisplayInfo();

  const fetchPublicQueue = async () => {
    try {
      const fetchUrl = salonSlug
        ? apiUrl(`/queue/public/${salonSlug}`)
        : apiUrl('/queue/public');
      const res = await fetch(fetchUrl, {
        headers: {
          'X-Custom-Host': window.location.host,
        },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 402 || body.code === 'BILLING_LOCKED') {
          setBillingLocked(true);
          setError(SALON_UNAVAILABLE_MESSAGE);
          return;
        }
        if (res.status === 404) {
          throw new Error('Fila pública ou estabelecimento não disponível.');
        }
        throw new Error(body.error || 'Erro ao carregar a fila de atendimento.');
      }
      const json = await res.json();
      setData(json);
      setSalonCache(salonSlug, json);
      setBillingLocked(false);
      setError(null);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Erro de conexão.');
    } finally {
      setLoading(false);
    }
  };

  const fetchPublicQueueRef = useRef(fetchPublicQueue);
  fetchPublicQueueRef.current = fetchPublicQueue;

  useEffect(() => {
    fetchPublicQueue();
  }, [salonSlug]);

  // Polling: mais rápido enquanto espera a fila abrir (barbeiro ativou e cliente já está na página)
  useEffect(() => {
    if (!data?.salon?.id) return;
    const waitingForQueue =
      Boolean(data?.salon?.queueMode) && !(Array.isArray(data?.queues) && data.queues.length > 0);
    const ms = waitingForQueue ? 5000 : data?.salon?.queueMode ? 12000 : 20000;
    const interval = window.setInterval(() => {
      void fetchPublicQueueRef.current();
    }, ms);
    return () => window.clearInterval(interval);
  }, [data?.salon?.id, data?.salon?.queueMode, data?.queues?.length, salonSlug]);

  // Voltou para a aba: atualiza na hora (evita “preciso dar F5”)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchPublicQueueRef.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    const tenant = data?.tenant as TenantBranding | undefined;
    const salon = data?.salon;
    if (tenant || salon) {
      const brandName = tenant?.customBrandName || tenant?.name || salon?.name;
      document.title = `Agendamento - ${brandName}`;
    }
  }, [data?.tenant, data?.salon]);

  // Carregar profissionais + catálogo. Serviços do booking vêm do profissional escolhido.
  useEffect(() => {
    if (data?.salon) {
      const fetchBookingData = async () => {
        setLoadingBookingData(true);
        try {
          const pRes = await fetch(apiUrl(`/professionals/${data.salon.id}`));
          let pJson = [];
          if (pRes.ok) pJson = await pRes.json();
          setProfessionals(pJson);

          // Catálogo do salão só como fallback legado; booking filtra pelo profissional.
          const sRes = await fetch(apiUrl(`/services/${data.salon.id}`));
          let sJson = [];
          if (sRes.ok) sJson = await sRes.json();
          setServices(sJson);
        } catch (err) {
          console.error("Erro ao buscar dados de agendamento:", err);
        } finally {
          setLoadingBookingData(false);
        }
      };
      
      fetchBookingData();
    }
  }, [data?.salon?.id, currentUser]);

  useEffect(() => {
    const token = sessionStorage.getItem('client_token');
    if (!token || !data?.salon?.id || !currentUser) {
      setBlockedServiceIds([]);
      setMySubscription(null);
      return;
    }
    let cancelled = false;
    fetch(apiUrl(`/subscriptions/me?salonId=${encodeURIComponent(data.salon.id)}`), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        const subscription = json?.subscription;
        if (subscription?.status !== 'ACTIVE') {
          setBlockedServiceIds([]);
          setMySubscription(null);
          return;
        }
        const ids = subscription.snapshotBlockedServiceIds;
        setBlockedServiceIds(Array.isArray(ids) ? ids : []);
        const cycles = Array.isArray(subscription.cycles) ? subscription.cycles : [];
        const now = Date.now();
        const openCycles = cycles.filter((row: { status?: string }) => row.status === 'OPEN');
        const cycle = openCycles.find((row: { startsAt?: string; endsAt?: string }) => {
          const start = new Date(row.startsAt || 0).getTime();
          const end = new Date(row.endsAt || 0).getTime();
          return start <= now && now < end;
        }) || [...openCycles].sort(
          (a: { startsAt?: string }, b: { startsAt?: string }) =>
            new Date(a.startsAt || 0).getTime() - new Date(b.startsAt || 0).getTime(),
        )[0] || cycles[0];
        const items = Array.isArray(subscription.snapshotItems) ? subscription.snapshotItems : [];
        const cycleBenefits = Array.isArray(cycle?.benefits) ? cycle.benefits : [];
        const benefits = items
          .filter((item: { serviceId: string }) => item.serviceId !== '__COMPANION__')
          .map((item: { serviceId: string; serviceName?: string; quantity?: number }) => {
            const benefit = cycleBenefits.find((row: { serviceId: string }) => row.serviceId === item.serviceId);
            const available = benefit ? benefitAvailableCount(benefit) : Number(item.quantity) || 0;
            return { name: item.serviceName || 'Serviço', available: Math.max(0, available) };
          });
        const allowsCompanionCuts = subscription.snapshotAllowsCompanionCuts === true;
        let companionAvailableCount = 0;
        if (allowsCompanionCuts) {
          const companion = cycleBenefits.find(
            (row: { serviceId?: string; kind?: string }) =>
              row.serviceId === '__COMPANION__' || row.kind === 'COMPANION',
          );
          companionAvailableCount = benefitAvailableCount(companion);
          benefits.push({ name: 'Acompanhante', available: companionAvailableCount });
        }
        setMySubscription({
          name: subscription.snapshotName,
          endsAt: cycle?.endsAt || null,
          weekdays: Array.isArray(subscription.snapshotCoveredWeekdays) ? subscription.snapshotCoveredWeekdays : [],
          allowsCompanionCuts,
          companionAvailable: companionAvailableCount,
          benefits,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setBlockedServiceIds([]);
          setMySubscription(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [data?.salon?.id, currentUser, subscriptionTick]);

  const bookingServicesForProfessional = useMemo(() => {
    if (!selectedProfessional) return [];
    const linked = (selectedProfessional.services || [])
      .filter((ps: any) => ps.isActive !== false && ps.service && ps.service.isActive !== false && !ps.service.deletedAt)
      .map((ps: any) => ({
        id: ps.service.id,
        name: ps.customName || ps.service.name,
        catalogName: ps.service.name,
        price: ps.customPrice != null ? ps.customPrice : ps.service.price,
        duration: ps.customDuration != null ? ps.customDuration : ps.service.duration,
        isActive: true,
        serviceId: ps.serviceId,
        standaloneAllowed: ps.service.standaloneAllowed !== false,
        addonAllowed: ps.service.addonAllowed === true,
        isDefaultCutAddon: ps.service.isDefaultCutAddon === true,
        comboItemServiceIds: Array.isArray(ps.service.comboItemServiceIds)
          ? ps.service.comboItemServiceIds.map(String)
          : [],
        addonHostServiceIds: Array.isArray(ps.service.addonHostServiceIds)
          ? ps.service.addonHostServiceIds.map(String)
          : [],
        category: ps.service.category ?? null,
      }))
      .filter((service: BookingServiceOption) => !blockedServiceIds.includes(service.id))
      .filter((service: BookingServiceOption) => !isUnofferableAddon(service));
    if (linked.length > 0) return linked;

    // Fallback: barbeiro dono sem vínculo ainda — usa catálogo público do salão.
    if (selectedProfessional.isOwnerBarber && Array.isArray(services) && services.length > 0) {
      return services
        .filter((s: any) => s && s.isActive !== false && !s.deletedAt)
        .map((s: any) => ({
          id: s.id,
          name: s.name,
          catalogName: s.name,
          price: s.price,
          duration: s.duration,
          isActive: true,
          serviceId: s.id,
          standaloneAllowed: s.standaloneAllowed !== false,
          addonAllowed: s.addonAllowed === true,
          isDefaultCutAddon: s.isDefaultCutAddon === true,
          comboItemServiceIds: Array.isArray(s.comboItemServiceIds)
            ? s.comboItemServiceIds.map(String)
            : [],
          addonHostServiceIds: Array.isArray(s.addonHostServiceIds)
            ? s.addonHostServiceIds.map(String)
            : [],
          category: s.category ?? null,
        }))
        .filter((service: BookingServiceOption) => !blockedServiceIds.includes(service.id))
        .filter((service: BookingServiceOption) => !isUnofferableAddon(service));
    }
    return [];
  }, [selectedProfessional, services, blockedServiceIds]);

  const primaryBookingServices = useMemo(
    () => bookingServicesForProfessional.filter((s: BookingServiceOption) => isPrimaryBookableOption(s)),
    [bookingServicesForProfessional],
  );

  // Cada barbeiro tem o próprio expediente e o próprio calendário no app.
  const bookingWeekdaysForProfessional = useMemo<number[]>(() => {
    const fromPro = selectedProfessional?.openWeekdays;
    if (Array.isArray(fromPro) && fromPro.length) return fromPro;
    const fromSalon = data?.salon?.openWeekdays;
    if (Array.isArray(fromSalon) && fromSalon.length) return fromSalon;
    return [1, 2, 3, 4, 5, 6];
  }, [selectedProfessional, data?.salon?.openWeekdays]);

  const bookingCalendarModeForProfessional = useMemo<'WEEK' | 'TODAY'>(() => {
    const fromPro = selectedProfessional?.bookingCalendarMode;
    if (fromPro === 'TODAY' || fromPro === 'WEEK') return fromPro;
    return data?.salon?.bookingCalendarMode === 'TODAY' ? 'TODAY' : 'WEEK';
  }, [selectedProfessional, data?.salon?.bookingCalendarMode]);

  const selectedProInQueueMode = useMemo(
    () => isEffectiveQueueMode(selectedProfessional, data?.salon),
    [selectedProfessional, data?.salon?.queueMode, selectedProfessional?.attendanceMode],
  );

  const queuesForSelectedProfessional = useMemo(() => {
    const list = (data?.queues ?? []) as QueueSession[];
    if (!selectedProfessional?.id) return [];
    return list.filter((q) => q.professionalId === selectedProfessional.id);
  }, [data?.queues, selectedProfessional?.id]);

  const publicQueuesEffective = useMemo(() => {
    const list = (data?.queues ?? []) as QueueSession[];
    if (!professionals.length) return list;
    return list.filter((q) => {
      if (q.professionalId) {
        const pro = professionals.find((p) => p.id === q.professionalId);
        if (pro) return isEffectiveQueueMode(pro, data?.salon);
      }
      if (q.attendanceMode === 'SCHEDULE') return false;
      if (q.attendanceMode === 'QUEUE') return true;
      return Boolean(data?.salon?.queueMode);
    });
  }, [data?.queues, data?.salon, professionals]);

  const lastProfessionalStorageKey = data?.salon?.id && currentUser?.id
    ? `sf_last_pro_${data.salon.id}_${currentUser.id}`
    : null;

  // Pré-seleciona o último barbeiro do cliente
  useEffect(() => {
    appliedLastProfessional.current = false;
  }, [data?.salon?.id, currentUser?.id]);

  useEffect(() => {
    if (!professionals.length || !data?.salon?.id || !currentUser || appliedLastProfessional.current) return;

    const applyLastProfessional = async () => {
      let preferredId: string | null = null;

      if (lastProfessionalStorageKey) {
        preferredId = localStorage.getItem(lastProfessionalStorageKey);
      }

      const token = sessionStorage.getItem('client_token');
      if (token) {
        try {
          const res = await fetch(
            apiUrl(`/appointments/last-professional?salonId=${data.salon.id}`),
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (res.ok) {
            const json = await res.json();
            if (json.professionalId) preferredId = json.professionalId;
          }
        } catch {
          // mantém fallback do localStorage
        }
      }

      if (!preferredId) return;

      setLastProfessionalId(preferredId);
      const match = professionals.find((p) => p.id === preferredId);
      if (match) {
        setSelectedProfessional(match);
        appliedLastProfessional.current = true;
      }
    };

    applyLastProfessional();
  }, [professionals, data?.salon?.id, currentUser, lastProfessionalStorageKey]);


  // Horários calculados no backend (duração + preparação + grade)
  useEffect(() => {
    if (!data?.salon?.id || !selectedProfessional || !selectedDate || !selectedServiceIds.length) {
      setTimeSlots([]);
      setAvailabilityQuote({ totalPrice: null, durationMinutes: null, error: null });
      return;
    }
    if (compositionIssue) {
      setTimeSlots([]);
      setAvailabilityQuote({ totalPrice: null, durationMinutes: null, error: compositionIssue });
      return;
    }
    let cancelled = false;
    const load = async () => {
      setLoadingSlots(true);
      try {
        const params = new URLSearchParams({
          salonId: data.salon.id,
          professionalId: selectedProfessional.id,
          date: selectedDate,
          serviceIds: selectedServiceIds.join(','),
        });
        const res = await fetch(apiUrl(`/appointments/availability?${params.toString()}`));
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          const message =
            typeof json?.error === 'string'
              ? json.error
              : 'Seleção de serviços inválida para este horário.';
          if (!cancelled) {
            setTimeSlots([]);
            setAvailabilityQuote({ totalPrice: null, durationMinutes: null, error: message });
            setBookingError(message);
          }
          return;
        }
        if (!cancelled) {
          setTimeSlots(Array.isArray(json.slots) ? json.slots : []);
          setAvailabilityQuote({
            totalPrice: json.totalPrice != null ? Number(json.totalPrice) : null,
            durationMinutes: json.durationMinutes != null ? Number(json.durationMinutes) : null,
            error: null,
          });
        }
      } catch (err) {
        console.error('Erro ao buscar horários:', err);
        if (!cancelled) {
          setTimeSlots([]);
          setAvailabilityQuote({
            totalPrice: null,
            durationMinutes: null,
            error: 'Não foi possível carregar os horários.',
          });
        }
      } finally {
        if (!cancelled) setLoadingSlots(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [
    data?.salon?.id,
    selectedProfessional?.id,
    selectedDate,
    selectedServiceIds.join(','),
    slotsRefreshKey,
    compositionIssue,
  ]);

  useEffect(() => {
    if (!data?.salon?.id || !selectedProfessional?.id || !selectedServiceIds.length || compositionIssue) {
      setCompatibleAddons([]);
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams({
      salonId: data.salon.id,
      professionalId: selectedProfessional.id,
      serviceIds: selectedServiceIds.join(','),
    });
    fetch(apiUrl(`/appointments/compatible-addons?${params.toString()}`))
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        const addons = Array.isArray(json.addons) ? json.addons : [];
        setCompatibleAddons(
          addons
            .map((addon: any) => ({
              id: String(addon.id),
              name: addon.name,
              catalogName: addon.name,
              price: Number(addon.price || 0),
              duration: Number(addon.duration || 0),
              standaloneAllowed: addon.standaloneAllowed !== false,
              addonAllowed: addon.addonAllowed === true,
              isDefaultCutAddon: addon.isDefaultCutAddon === true,
              comboItemServiceIds: Array.isArray(addon.comboItemServiceIds)
                ? addon.comboItemServiceIds.map(String)
                : [],
              addonHostServiceIds: Array.isArray(addon.addonHostServiceIds)
                ? addon.addonHostServiceIds.map(String)
                : [],
              category: addon.category ?? null,
            }))
            .filter((addon: BookingServiceOption) => !isUnofferableAddon(addon)),
        );
      })
      .catch(() => {
        if (!cancelled) setCompatibleAddons([]);
      });
    return () => {
      cancelled = true;
    };
  }, [data?.salon?.id, selectedProfessional?.id, selectedServiceIds.join(','), compositionIssue]);

  useEffect(() => {
    const token = sessionStorage.getItem('client_token');
    if (!token || !data?.salon?.id || !selectedProfessional?.id || !selectedServiceIds.length || !selectedDate || !selectedTime) {
      setSubscriptionQuote(null);
      setCoverageLoading(false);
      return;
    }
    const chosen = timeSlots.find((slot) => slot.time === selectedTime && slot.available);
    const startTime = chosen?.startTime || new Date(`${selectedDate}T${selectedTime}:00`).toISOString();
    let cancelled = false;
    setCoverageLoading(true);
    const params = new URLSearchParams({
      salonId: data.salon.id,
      serviceIds: bookingServiceIds.join(','),
      professionalId: selectedProfessional.id,
      startTime,
    });
    if (companionCutActive) params.set('useCompanionCut', 'true');
    fetch(apiUrl(`/subscriptions/coverage?${params.toString()}`), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        setSubscriptionQuote(json);
        if (json?.covered) setAppliedCoupon(null);
      })
      .catch(() => {
        if (!cancelled) setSubscriptionQuote(null);
      })
      .finally(() => {
        if (!cancelled) setCoverageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [data?.salon?.id, selectedProfessional?.id, bookingServiceIds.join(','), selectedDate, selectedTime, timeSlots, companionCutActive]);

  const quotedBookingPrice = (service: { price: number } | null | undefined) =>
    appliedCoupon?.quotedPrice ?? service?.price ?? 0;

  const salonIdForPay = data?.salon?.id as string | undefined;

  const applyPendingPayment = (info: PendingPaymentInfo) => {
    setPendingPayment(info);
    setResumeHint(null);
    if (salonIdForPay) writePendingPaymentStorage(salonIdForPay, info);
  };

  const dropPendingPayment = () => {
    setPendingPayment(null);
    setResumeHint(null);
    if (salonIdForPay) clearPendingPaymentStorage(salonIdForPay);
  };

  const clearBookingForm = () => {
    setSelectedServices([]);
    setCompatibleAddons([]);
    setSelectedProfessional(null);
    setSelectedDate('');
    setSelectedTime('');
    setPaymentMode(null);
    setPaymentCollectMode('FULL');
    setCouponCode('');
    setAppliedCoupon(null);
    setUseCompanionCut(false);
    setCompanionName('');
  };

  const allowOnlineDeposit50 = Boolean(data?.salon?.allowOnlineDeposit50);
  const requireOnlineDeposit = Boolean(data?.salon?.requireOnlineDeposit);
  const paymentCollectModes: PaymentCollectMode[] = Array.isArray(data?.salon?.paymentCollectModes)
    ? (data.salon.paymentCollectModes as PaymentCollectMode[]).filter(
        (m): m is PaymentCollectMode => m === 'FULL' || m === 'DEPOSIT_50'
      )
    : allowOnlineDeposit50
      ? ['FULL', 'DEPOSIT_50']
      : ['FULL'];
  const depositPolicyText =
    (typeof data?.salon?.depositPolicyText === 'string' && data.salon.depositPolicyText.trim()) ||
    (typeof data?.salon?.bookingDepositPolicy === 'string' && data.salon.bookingDepositPolicy.trim()) ||
    GENERIC_DEPOSIT_POLICY;

  useEffect(() => {
    if (!paymentCollectModes.includes(paymentCollectMode)) {
      setPaymentCollectMode('FULL');
    }
  }, [paymentCollectModes.join(','), paymentCollectMode]);

  useEffect(() => {
    if (requireOnlineDeposit && paymentMode === 'STORE') {
      setPaymentMode(null);
    }
  }, [requireOnlineDeposit, paymentMode]);

  /** Reabre tela de pagamento a partir de um AWAITING (storage ou API). */
  const openPendingFromAppointment = async (opts: {
    appointmentId: string;
    method: 'PIX' | 'CARD';
    expiresAt?: string | null;
    serviceName?: string;
    professionalName?: string;
    date?: string;
    time?: string;
    price?: number;
    totalPrice?: number;
    remainderPrice?: number;
    collectMode?: PaymentCollectMode;
    qrCode?: string | null;
    copiaECola?: string;
    paymentUrl?: string;
  }): Promise<boolean> => {
    const token = sessionStorage.getItem('client_token');
    if (!token) return false;

    let qrCode = opts.qrCode ?? null;
    let copiaECola = opts.copiaECola;
    let paymentUrl = opts.paymentUrl;
    let expiresAt = opts.expiresAt || '';

    const needsPayPayload =
      (opts.method === 'PIX' && !(qrCode || copiaECola)) ||
      (opts.method === 'CARD' && !paymentUrl);

    if (needsPayPayload || !expiresAt) {
      const payRes = await fetch(apiUrl(`/appointments/${opts.appointmentId}/pay`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ method: opts.method }),
      });
      const payJson = await payRes.json().catch(() => ({}));
      if (!payRes.ok) {
        if (payJson.code === 'PAYMENT_EXPIRED' || payRes.status === 410) {
          if (salonIdForPay) clearPendingPaymentStorage(salonIdForPay);
          setResumeHint(null);
          return false;
        }
        throw new Error(payJson.error || 'Não foi possível reabrir o pagamento.');
      }
      qrCode = payJson.qrCode ?? qrCode;
      copiaECola = payJson.copiaECola ?? copiaECola;
      paymentUrl = payJson.paymentUrl ?? paymentUrl;
      expiresAt = payJson.expiresAt || expiresAt;
    }

    if (!expiresAt || new Date(expiresAt).getTime() <= Date.now()) {
      if (salonIdForPay) clearPendingPaymentStorage(salonIdForPay);
      setResumeHint(null);
      return false;
    }

    applyPendingPayment({
      appointmentId: opts.appointmentId,
      method: opts.method,
      qrCode,
      copiaECola,
      paymentUrl,
      expiresAt,
      serviceName: opts.serviceName || 'Serviço',
      professionalName: opts.professionalName || 'Profissional',
      date: opts.date || '',
      time: opts.time || '',
      price: Number(opts.price ?? 0),
      totalPrice: opts.totalPrice,
      remainderPrice: opts.remainderPrice,
      collectMode: opts.collectMode,
    });
    return true;
  };

  // F5 / retorno: restaura AWAITING (storage + API) ou deixa “Concluir transação”
  useEffect(() => {
    const salonId = data?.salon?.id as string | undefined;
    if (!currentUser || !salonId || !sessionStorage.getItem('client_token')) return;
    if (pendingRestoreSalonRef.current === salonId) return;
    pendingRestoreSalonRef.current = salonId;

    let cancelled = false;
    (async () => {
      const token = sessionStorage.getItem('client_token') || '';
      const hintFromPending = (p: any, mode: 'PIX' | 'CARD') => {
        const expRaw = p.paymentExpiresAt;
        const expiresAt =
          typeof expRaw === 'string' ? expRaw : expRaw ? new Date(expRaw).toISOString() : '';
        if (!expiresAt || new Date(expiresAt).getTime() <= Date.now()) return;
        setResumeHint({ appointmentId: p.id, method: mode, expiresAt });
      };

      try {
        const cached = readPendingPaymentStorage(salonId);
        if (cached) {
          const stRes = await fetch(
            apiUrl(`/appointments/${cached.appointmentId}/payment-status`),
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (stRes.ok) {
            const st = await stRes.json();
            const status = String(st.paymentStatus || '').toUpperCase();
            const exp = st.paymentExpiresAt || cached.expiresAt;
            if (status === 'PAID' || status === 'PARTIAL') {
              clearPendingPaymentStorage(salonId);
            } else if (
              status === 'AWAITING' &&
              exp &&
              new Date(exp).getTime() > Date.now()
            ) {
              if (cancelled) return;
              const ok = await openPendingFromAppointment({
                ...cached,
                expiresAt: exp,
              });
              if (!ok && !cancelled) {
                setResumeHint({
                  appointmentId: cached.appointmentId,
                  method: cached.method,
                  expiresAt: exp,
                });
              }
              return;
            } else {
              clearPendingPaymentStorage(salonId);
            }
          } else {
            clearPendingPaymentStorage(salonId);
          }
        }

        const res = await fetch(
          apiUrl(`/appointments/me/pending-payment?salonId=${encodeURIComponent(salonId)}`),
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const p = json.pending;
        if (!p?.id) return;

        const mode = String(p.paymentMode || '').toUpperCase();
        if (mode !== 'PIX' && mode !== 'CARD') return;
        const exp = p.paymentExpiresAt;
        if (!exp || new Date(exp).getTime() <= Date.now()) return;

        const { date, time } = p.startTime
          ? localDateTimeParts(p.startTime)
          : { date: '', time: '' };
        const expiresAt = typeof exp === 'string' ? exp : new Date(exp).toISOString();

        if (cancelled) return;
        const ok = await openPendingFromAppointment({
          appointmentId: p.id,
          method: mode,
          expiresAt,
          serviceName: p.service?.name,
          professionalName: p.professional?.name,
          date,
          time,
          price: p.amount ?? p.quotedPrice ?? p.service?.price ?? 0,
          totalPrice: p.quotedTotal,
          remainderPrice: p.remainderAmount ?? 0,
          collectMode:
            p.paymentCollectMode === 'DEPOSIT_50' || p.paymentCollectMode === 'FULL'
              ? p.paymentCollectMode
              : undefined,
        });
        if (!ok && !cancelled) hintFromPending(p, mode);
      } catch {
        /* ignore restore errors */
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once per salon+login
  }, [currentUser, data?.salon?.id]);

  // Se o usuário está no formulário e ainda há AWAITING, oferece concluir
  useEffect(() => {
    if (pendingPayment || !salonIdForPay || !currentUser) return;
    if (resumeHint) return;
    const token = sessionStorage.getItem('client_token');
    if (!token) return;

    let cancelled = false;
    (async () => {
      try {
        const cached = readPendingPaymentStorage(salonIdForPay);
        if (
          cached &&
          new Date(cached.expiresAt).getTime() > Date.now()
        ) {
          if (!cancelled) {
            setResumeHint({
              appointmentId: cached.appointmentId,
              method: cached.method,
              expiresAt: cached.expiresAt,
            });
          }
          return;
        }
        const res = await fetch(
          apiUrl(`/appointments/me/pending-payment?salonId=${encodeURIComponent(salonIdForPay)}`),
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok || cancelled) return;
        const json = await res.json();
        const p = json.pending;
        if (!p?.id) return;
        const mode = String(p.paymentMode || '').toUpperCase();
        if (mode !== 'PIX' && mode !== 'CARD') return;
        const exp = p.paymentExpiresAt;
        const expiresAt = typeof exp === 'string' ? exp : exp ? new Date(exp).toISOString() : '';
        if (!expiresAt || new Date(expiresAt).getTime() <= Date.now()) return;
        if (!cancelled) {
          setResumeHint({ appointmentId: p.id, method: mode, expiresAt });
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pendingPayment, salonIdForPay, currentUser, resumeHint]);

  const handleConcludeTransaction = async () => {
    if (!salonIdForPay || resumeLoading) return;
    setResumeLoading(true);
    setBookingError(null);
    try {
      const token = sessionStorage.getItem('client_token');
      if (!token) throw new Error('Entre na conta para concluir o pagamento.');

      const cached = readPendingPaymentStorage(salonIdForPay);
      const res = await fetch(
        apiUrl(`/appointments/me/pending-payment?salonId=${encodeURIComponent(salonIdForPay)}`),
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Não foi possível buscar o pagamento pendente.');

      const p = json.pending;
      if (!p?.id) {
        clearPendingPaymentStorage(salonIdForPay);
        setResumeHint(null);
        throw new Error('Não há pagamento pendente. Escolha o horário de novo.');
      }

      const mode = String(p.paymentMode || cached?.method || '').toUpperCase();
      if (mode !== 'PIX' && mode !== 'CARD') {
        throw new Error('Forma de pagamento pendente inválida.');
      }
      const { date, time } = p.startTime
        ? localDateTimeParts(p.startTime)
        : { date: cached?.date || '', time: cached?.time || '' };

      const ok = await openPendingFromAppointment({
        appointmentId: p.id,
        method: mode,
        expiresAt:
          (typeof p.paymentExpiresAt === 'string'
            ? p.paymentExpiresAt
            : p.paymentExpiresAt
              ? new Date(p.paymentExpiresAt).toISOString()
              : null) || cached?.expiresAt,
        serviceName: p.service?.name || cached?.serviceName,
        professionalName: p.professional?.name || cached?.professionalName,
        date,
        time,
        price: p.amount ?? p.quotedPrice ?? p.service?.price ?? cached?.price ?? 0,
        totalPrice: p.quotedTotal ?? cached?.totalPrice,
        remainderPrice: p.remainderAmount ?? cached?.remainderPrice ?? 0,
        collectMode:
          p.paymentCollectMode === 'DEPOSIT_50' || p.paymentCollectMode === 'FULL'
            ? p.paymentCollectMode
            : cached?.collectMode,
        qrCode: cached?.appointmentId === p.id ? cached?.qrCode ?? null : null,
        copiaECola: cached?.appointmentId === p.id ? cached?.copiaECola : undefined,
        paymentUrl: cached?.appointmentId === p.id ? cached?.paymentUrl : undefined,
      });
      if (!ok) throw new Error('O tempo do pagamento esgotou. Escolha o horário de novo.');
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Erro ao reabrir o pagamento.');
    } finally {
      setResumeLoading(false);
    }
  };

  const handlePaymentExpired = () => {
    dropPendingPayment();
    setBookingSuccess(null);
    setSelectedTime('');
    setPaymentMode(null);
    setBookingError(null);
    setSlotsRefreshKey((k) => k + 1);
  };

  /** Cancela hold e volta às 3 opções (mantém serviço/pro/data/horário). */
  const handlePaymentChangeMethod = () => {
    const snap = pendingPayment;
    dropPendingPayment();
    setBookingSuccess(null);
    setPaymentMode(null);
    setBookingError(null);
    if (snap?.time) setSelectedTime(snap.time);
    if (snap?.date) setSelectedDate(snap.date);
    setSlotsRefreshKey((k) => k + 1);
  };

  /** Cancela hold e volta ao início do fluxo de agendamento. */
  const handlePaymentAbort = () => {
    dropPendingPayment();
    setBookingSuccess(null);
    setBookingError(null);
    clearBookingForm();
    setSlotsRefreshKey((k) => k + 1);
  };

  const handlePaymentPaid = (info?: PendingPaymentInfo | null) => {
    const paid = info || pendingPayment;
    if (!paid) return;
    setBookingSuccess({
      appointment: { id: paid.appointmentId },
      service: {
        name: paid.serviceName,
        price: paid.totalPrice ?? paid.price,
      },
      professional: { user: { name: paid.professionalName } },
      date: paid.date,
      time: paid.time,
      paidOnline: true,
      paidNow: paid.price,
      remainderPrice: paid.remainderPrice ?? 0,
      collectMode: paid.collectMode,
    });
    dropPendingPayment();
    clearBookingForm();
  };

  // Agendar horário (loja) ou iniciar pagamento online (Pix/cartão)
  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isEffectiveQueueMode(selectedProfessional, data?.salon)) {
      setBookingError('Este profissional atende por fila dinâmica. Entre na fila dele abaixo.');
      return;
    }
    if (!selectedServices.length || !selectedProfessional || !selectedDate || !selectedTime) {
      setBookingError('Escolha pelo menos um serviço e complete o agendamento.');
      return;
    }
    if (compositionIssue) {
      setBookingError(compositionIssue);
      return;
    }
    if (availabilityQuote.error) {
      setBookingError(availabilityQuote.error);
      return;
    }
    const coveredNow = Boolean(subscriptionQuote?.covered);
    const useSubscription = shouldUseSubscription(subscriptionQuote);
    if (!coveredNow && !paymentMode) {
      setBookingError(
        requireOnlineDeposit
          ? 'Escolha Pix ou cartão para pagar a entrada.'
          : 'Escolha como deseja pagar: Pix, cartão ou na loja.'
      );
      return;
    }
    if (!coveredNow && requireOnlineDeposit && paymentMode === 'STORE') {
      setBookingError('Este salão exige depósito online. Escolha Pix ou cartão.');
      return;
    }
    if (
      !coveredNow &&
      paymentCollectMode === 'DEPOSIT_50' &&
      !paymentCollectModes.includes('DEPOSIT_50')
    ) {
      setBookingError('Depósito de 50% não está disponível neste salão.');
      return;
    }

    setBookingLoading(true);
    setBookingError(null);
    setBookingSuccess(null);
    dropPendingPayment();

    const token = sessionStorage.getItem('client_token');
    if (!token) {
      setBookingError('Você precisa estar autenticado para realizar um agendamento.');
      setBookingLoading(false);
      return;
    }

    const chosen = timeSlots.find((slot) => slot.time === selectedTime && slot.available);
    const start = chosen?.startTime
      ? new Date(chosen.startTime)
      : new Date(`${selectedDate}T${selectedTime}:00`);
    const duration =
      availabilityQuote.durationMinutes != null
        ? availabilityQuote.durationMinutes
        : selectedServices.reduce((sum, item) => sum + Number(item.duration || 0), 0);
    const prep = Number(selectedProfessional?.prepMinutes) || 0;
    const end = chosen?.endTime
      ? new Date(chosen.endTime)
      : new Date(start.getTime() + (duration + prep) * 60000);
    const catalogTotal =
      availabilityQuote.totalPrice != null
        ? availabilityQuote.totalPrice
        : selectedServices.reduce((sum, item) => sum + Number(item.price || 0), 0);
    const price = appliedCoupon?.quotedPrice ?? catalogTotal;
    const collectForBooking: PaymentCollectMode =
      coveredNow || paymentMode === 'STORE' ? 'FULL' : paymentCollectMode;
    const quote = quoteCollect(Number(price) || 0, collectForBooking);

    // Fonte da verdade de preço/duração é o backend; enviamos só IDs + janela do slot.
    const payload: Record<string, unknown> = {
      salonId: data.salon.id,
      professionalId: selectedProfessional.id,
      serviceIds: bookingServiceIds,
      serviceId: bookingServiceIds[0],
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      paymentMode: coveredNow ? 'STORE' : paymentMode,
      paymentCollectMode: collectForBooking,
      useSubscription,
    };
    if (companionCutActive) {
      payload.useCompanionCut = true;
      const trimmedCompanion = companionName.trim();
      if (trimmedCompanion) payload.companionName = trimmedCompanion;
    }
    if (appliedCoupon?.code && !coveredNow) {
      payload.couponCode = appliedCoupon.code;
    }

    try {
      const res = await fetch(apiUrl('/appointments'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const json = await res.json();

      if (!res.ok) {
        if (json.code === 'DEPOSIT_REQUIRED' || res.status === 409) {
          throw new Error(
            json.error || 'Este salão exige depósito online. Escolha Pix ou cartão.'
          );
        }
        if (json.code === 'DEPOSIT_NOT_ALLOWED') {
          throw new Error(json.error || 'Depósito de 50% não está disponível neste salão.');
        }
        throw new Error(json.error || 'Erro ao realizar o agendamento. Tente outro horário.');
      }

      const appointment = json.appointment;
      if (!appointment?.id) {
        throw new Error('Agendamento criado sem identificador. Tente novamente.');
      }

      if (lastProfessionalStorageKey && selectedProfessional?.id) {
        localStorage.setItem(lastProfessionalStorageKey, selectedProfessional.id);
        setLastProfessionalId(selectedProfessional.id);
      }

      // Pagar na loja: horário marcado na hora
      if (coveredNow || paymentMode === 'STORE') {
        const successName = selectedServices.map((item) => item.name).join(' + ');
        setBookingSuccess({
          appointment,
          service: { id: selectedServiceIds[0], name: successName, price: coveredNow ? 0 : price },
          professional: selectedProfessional,
          date: selectedDate,
          time: selectedTime,
          paidOnline: false,
          coveredBySubscription: coveredNow,
        });
        if (coveredNow) setSubscriptionTick((value) => value + 1);
        clearBookingForm();
        return;
      }

      // Pix / cartão: gera cobrança (amountDueNowCents no backend) — AWAITING ainda não é pago.
      const payRes = await fetch(apiUrl(`/appointments/${appointment.id}/pay`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ method: paymentMode }),
      });
      let payJson: any = {};
      try {
        payJson = await payRes.json();
      } catch {
        payJson = {};
      }

      if (!payRes.ok) {
        if (payJson.code === 'PAYMENT_EXPIRED') {
          setSelectedTime('');
          setPaymentMode(null);
          throw new Error('O tempo esgotou. Escolha o horário de novo.');
        }
        if (payJson.code === 'GATEWAY_UNAVAILABLE') {
          throw new Error(
            'Pagamento online indisponível neste salão (gateway/token). Fale com a barbearia.'
          );
        }
        throw new Error(
          payJson.error ||
            payJson.detail ||
            `Não foi possível iniciar o pagamento (${payRes.status}).`
        );
      }

      const dueNow =
        appointment.amountDueNowCents != null
          ? appointment.amountDueNowCents / 100
          : quote.dueNow;
      const remainder =
        appointment.quotedTotalCents != null && appointment.amountDueNowCents != null
          ? (appointment.quotedTotalCents - appointment.amountDueNowCents) / 100
          : quote.remainder;

      applyPendingPayment({
        appointmentId: appointment.id,
        method: paymentMode as 'PIX' | 'CARD',
        qrCode: payJson.qrCode ?? null,
        copiaECola: payJson.copiaECola,
        paymentUrl: payJson.paymentUrl,
        expiresAt: payJson.expiresAt || appointment.paymentExpiresAt,
        serviceName: selectedServices.map((item) => item.name).join(' + '),
        professionalName: selectedProfessional.user.name,
        date: selectedDate,
        time: selectedTime,
        price: dueNow,
        totalPrice: Number(price) || dueNow,
        remainderPrice: remainder,
        collectMode: collectForBooking,
      });
      // Mantém data/serviço; só remove o horário da seleção para não parecer “fantasma” se expirar
      setSelectedTime('');
    } catch (err: any) {
      console.error(err);
      setBookingError(err.message || 'Ocorreu um erro.');
    } finally {
      setBookingLoading(false);
    }
  };

  const handleJoinQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQueueSession || !selectedQueueService) {
      setJoinQueueError('Por favor, selecione um serviço.');
      return;
    }

    setJoinQueueLoading(true);
    setJoinQueueError(null);

    const token = sessionStorage.getItem('client_token');
    if (!token) {
      setJoinQueueError('Você precisa estar autenticado para entrar na fila.');
      setJoinQueueLoading(false);
      return;
    }

    try {
      const body: { serviceId: string; lat?: number; lng?: number } = {
        serviceId: selectedQueueService.id,
      };

      if (salon?.queueGeofenceRequired) {
        setJoinQueueError('Obtendo sua localização…');
        const coords = await getClientGeolocation();
        body.lat = coords.lat;
        body.lng = coords.lng;
        setJoinQueueError(null);
      }

      const res = await fetch(apiUrl(`/queue/${activeQueueSession.sessionId}/join`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(body)
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json.error || 'Erro ao entrar na fila.');
      }

      setJoinQueueSuccess(true);
      setSelectedQueueService(null);
      
      // Fecha o modal após 1.5s para exibir o visual de sucesso
      setTimeout(() => {
        setIsJoinModalOpen(false);
        setJoinQueueSuccess(false);
        setActiveQueueSession(null);
      }, 1500);

      // Atualiza a fila
      fetchPublicQueue();
    } catch (err: any) {
      console.error(err);
      setJoinQueueError(err.message || 'Ocorreu um erro.');
    } finally {
      setJoinQueueLoading(false);
    }
  };

  const handleLeaveQueue = async (sessionId: string) => {
    const ok = await confirmDialogAsk({
      message: 'Tem certeza que deseja sair desta fila de atendimento? Você perde a sua posição.',
      confirmLabel: 'Sim, sair da fila',
      cancelLabel: 'Continuar na fila',
    });
    if (!ok) return;

    const token = sessionStorage.getItem('client_token');
    if (!token) return;

    try {
      const res = await fetch(apiUrl(`/queue/${sessionId}/leave`), {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error || 'Erro ao sair da fila.');
      }

      // Atualiza a fila
      fetchPublicQueue();
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || 'Erro de conexão.');
    }
  };

  // WebSocket com reconnect — fila abre no admin e o cliente vê sem F5
  useEffect(() => {
    const salonId = data?.salon?.id;
    if (!salonId) return;

    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | undefined;
    let retry = 0;

    const connect = () => {
      if (closed) return;
      const token =
        typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('client_token') : null;
      const params = new URLSearchParams({ salonId });
      if (token) params.set('token', token);
      const socket = new WebSocket(wsUrl(`/ws/queue?${params.toString()}`));
      ws = socket;

      socket.onopen = () => {
        retry = 0;
        void fetchPublicQueueRef.current();
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          const type = msg.type || msg.event;
          if (
            type === 'QUEUE_UPDATED' ||
            type === 'SESSION_OPENED' ||
            type === 'SESSION_CLOSED'
          ) {
            void fetchPublicQueueRef.current();
          }
        } catch (err) {
          console.error('Erro ao processar mensagem WS:', err);
        }
      };

      socket.onclose = () => {
        if (closed) return;
        const delay = Math.min(1000 * 2 ** retry, 15000);
        retry += 1;
        retryTimer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        try {
          socket.close();
        } catch {
          /* ignore */
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }, [data?.salon?.id]);

  if (loading) {
    return (
      <ClientSalonLoading
        accent={primaryColor || initialBranding?.primaryColor || '#d5a85c'}
        message={
          brandName
            ? `Abrindo ${brandName}...`
            : 'Carregando painel...'
        }
      />
    );
  }

  if (billingLocked) {
    return <ClientSalonBlocked />;
  }

  if (error || !data) {
    return (
      <ClientSalonError
        accent={primaryColor || '#d5a85c'}
        error={error || 'Não foi possível encontrar a fila de atendimento para este estabelecimento.'}
        onRetry={() => {
          setLoading(true);
          fetchPublicQueue();
        }}
      />
    );
  }

  const { salon, queues } = data;
  const tenantSalons: Array<{ id: string; name: string; slug: string }> = data?.tenantSalons ?? [];

  const unitPicker = tenantSalons.length > 1 && (
    <div className="max-w-lg mx-auto mb-6 px-4">
      <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400 mb-2">
        Escolha a unidade
      </label>
      <select
        value={salon.slug}
        onChange={(e) => {
          const next = e.target.value;
          if (isCustomDomain) {
            router.push(`/${next}`);
          } else {
            router.push(`/app/${next}`);
          }
        }}
        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm font-medium"
      >
        {tenantSalons.map((unit) => (
          <option key={unit.id} value={unit.slug}>{unit.name}</option>
        ))}
      </select>
    </div>
  );

  if (!salon.queueMode) {
    if (!currentUser) {
      const loginPath = salonSlug ? `/app/${salonSlug}/login` : '/login';
      // Sem vitrine interna: visitante vai direto para login/cadastro
      return <GuestLoginRedirect loginPath={loginPath} />
    }

    const brand = primaryColor || '#d5a85c';

    return (
      <div
        className={`min-h-screen px-4 py-8 transition-colors duration-300 sm:px-6 ${
          isDark ? 'bg-[#0b0d0e] text-slate-100' : 'bg-slate-50 text-slate-900'
        }`}
      >
        {unitPicker}
        {primaryColor ? <style>{clientBrandStyles(primaryColor)}</style> : null}
        <div className="mx-auto max-w-6xl">
          <ClientTopBar
            currentUser={currentUser}
            brandColor={brand}
            isDark={isDark}
            onToggleTheme={() => setIsDark(!isDark)}
            onLogout={handleLogout}
            onOpenProfile={() => setProfileOpen(true)}
            onOpenPlans={() => setPlansOpen(true)}
            salonSlug={salonSlug}
            subscriberName={mySubscription?.name}
          />

          <ClientProfileSheet
            open={profileOpen}
            onClose={() => setProfileOpen(false)}
            brandColor={brand}
            isDark={isDark}
            salonId={data?.salon?.id}
            currentUser={currentUser}
            onUserUpdated={(user) => setCurrentUser(user)}
            allowClientCancel={data?.salon?.bookingAllowClientCancel !== false}
            cancelMinMinutes={Number(data?.salon?.bookingCancelMinMinutes) || 0}
            allowClientReschedule={data?.salon?.bookingAllowClientReschedule !== false}
          />
          <ClientPlansSheet
            open={plansOpen}
            onClose={() => setPlansOpen(false)}
            salonId={data?.salon?.id}
            salonName={data?.salon?.name}
            isDark={isDark}
          />

          <BookingHero
            brandName={brandName}
            salonName={salon.name}
            salonAddress={salon.address}
            logoUrl={logoUrl}
            brandColor={brand}
            mode="booking"
          />

          {data?.salon?.bookingLinkEnabled === false ? (
            <div className="mx-auto mb-4 max-w-xl rounded-xl border border-amber-500/40 bg-amber-50 p-4 text-center text-xs font-bold leading-relaxed text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
              O agendamento online está desativado no momento. Fale com a barbearia para marcar seu horário.
            </div>
          ) : null}

          {data?.salon?.bookingExtraText ? (
            <div className="mx-auto mb-4 max-w-xl rounded-xl border border-slate-200 bg-white p-3 text-center text-xs font-medium leading-relaxed text-slate-600 dark:border-white/10 dark:bg-[#1a1816] dark:text-slate-300">
              {data.salon.bookingExtraText}
            </div>
          ) : null}

          {currentUser ? (
            /* WIZARD DE AGENDAMENTO COMERCIAL (LOGADO) */
            bookingSuccess ? (
              /* CARD DE AGENDAMENTO CONFIRMADO */
              <div className="mx-auto max-w-md animate-fade-in rounded-2xl border border-emerald-500/30 bg-white p-8 text-center shadow-xl dark:bg-[#1a1816]">
                <div
                  className={`mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 shadow-md dark:text-emerald-400 ${
                    data?.salon?.bookingSuccessGif === false ? '' : 'animate-bounce'
                  }`}
                >
                  <CheckCircle size={32} />
                </div>
                <h2 className="mb-2 text-2xl font-black text-slate-900 dark:text-white">Reserva Confirmada!</h2>
                <p className="mb-6 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  {bookingSuccess.coveredBySubscription
                    ? 'Horário marcado na sua assinatura. Este atendimento não gera cobrança.'
                    : bookingSuccess.paidOnline
                      ? bookingSuccess.remainderPrice > 0
                        ? 'Entrada confirmada. Seu horário está reservado — o restante você paga no salão.'
                        : 'Pagamento confirmado. Seu horário foi marcado com sucesso.'
                      : 'Seu horário foi agendado com sucesso. Pague na loja no dia do atendimento.'}
                </p>

                <div className="mb-6 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-left dark:border-white/10 dark:bg-black/30">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="uppercase tracking-wider text-slate-500">Serviço</span>
                    <span className="text-slate-800 dark:text-slate-200">{bookingSuccess.service.name}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="uppercase tracking-wider text-slate-500">Profissional</span>
                    <span className="text-slate-800 dark:text-slate-200">{bookingSuccess.professional.user.name}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="uppercase tracking-wider text-slate-500">Data</span>
                    <span className="text-slate-800 dark:text-slate-200">{new Date(bookingSuccess.date + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="uppercase tracking-wider text-slate-500">Horário</span>
                    <span className="text-sm client-accent-text">{bookingSuccess.time}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-xs font-bold dark:border-white/10">
                    <span className="uppercase tracking-wider text-slate-500">
                      {bookingSuccess.paidOnline && bookingSuccess.remainderPrice > 0
                        ? 'Total'
                        : 'Valor'}
                    </span>
                    <span className="text-sm font-black client-accent-text">
                      {bookingSuccess.coveredBySubscription
                        ? 'Incluso na assinatura'
                        : `R$ ${Number(bookingSuccess.service.price).toFixed(2)}`}
                    </span>
                  </div>
                  {bookingSuccess.paidOnline && bookingSuccess.remainderPrice > 0 ? (
                    <>
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="uppercase tracking-wider text-slate-500">Pago agora</span>
                        <span className="text-sm font-black client-accent-text">
                          R$ {Number(bookingSuccess.paidNow ?? 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="uppercase tracking-wider text-slate-500">Restante no salão</span>
                        <span className="text-sm font-black text-slate-800 dark:text-slate-200">
                          R$ {Number(bookingSuccess.remainderPrice).toFixed(2)}
                        </span>
                      </div>
                    </>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => setBookingSuccess(null)}
                  className="w-full cursor-pointer rounded-xl border-none py-3.5 text-sm font-extrabold text-[#111] shadow-lg transition-all active:scale-95"
                  style={{ backgroundColor: brand }}
                >
                  Novo Agendamento
                </button>
              </div>
            ) : pendingPayment ? (
              <BookingPaymentPending
                pending={pendingPayment}
                brand={brand}
                onPaid={handlePaymentPaid}
                onExpired={handlePaymentExpired}
                onChangeMethod={handlePaymentChangeMethod}
                onAbort={handlePaymentAbort}
              />
            ) : (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_minmax(240px,280px)]">
                <div className="order-1 space-y-3.5 lg:order-none">

                  {mySubscription ? (
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-50 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/5">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-2 text-[9px] font-bold tracking-[0.14em] text-emerald-800 dark:text-emerald-200/80">
                          <CheckCircle className="h-3.5 w-3.5" />
                          VOCÊ É ASSINANTE
                        </h3>
                        <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                          Ativa
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{mySubscription.name}</p>
                      <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {mySubscription.endsAt
                          ? `Ciclo até ${new Date(mySubscription.endsAt).toLocaleDateString('pt-BR')}`
                          : 'Assinatura ativa'}
                        {mySubscription.weekdays.length
                          ? ` · ${mySubscription.weekdays
                              .map((day) => ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][day])
                              .filter(Boolean)
                              .join(', ')}`
                          : ''}
                      </p>
                      {mySubscription.benefits.length ? (
                        <ul className="mt-2 space-y-1">
                          {mySubscription.benefits.map((benefit) => (
                            <li key={benefit.name} className="text-xs text-slate-700 dark:text-slate-200">
                              {benefit.name}: {benefit.available}{' '}
                              {benefit.available === 1 ? 'disponível' : 'disponíveis'} neste ciclo
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {mySubscription.allowsCompanionCuts ? (
                        <div className="mt-3 space-y-2 border-t border-emerald-500/20 pt-3">
                          {companionAvailable > 0 ? (
                            <>
                              <label className="flex items-start gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                                <input
                                  type="checkbox"
                                  checked={useCompanionCut}
                                  onChange={(event) => {
                                    setUseCompanionCut(event.target.checked);
                                    setSubscriptionQuote(null);
                                    setPaymentMode(null);
                                    setBookingError(null);
                                  }}
                                  className="mt-0.5 h-4 w-4 accent-[var(--brand,#d5a85c)]"
                                />
                                <span>
                                  Levar acompanhante (usa 1 corte de acompanhamento)
                                  {` · ${companionAvailable} disponível${companionAvailable === 1 ? '' : 'eis'}`}
                                </span>
                              </label>
                              {useCompanionCut ? (
                                <input
                                  value={companionName}
                                  onChange={(event) => setCompanionName(event.target.value.slice(0, 80))}
                                  placeholder="Nome do acompanhante (opcional)"
                                  maxLength={80}
                                  className="h-10 w-full rounded-lg border border-emerald-500/30 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[var(--brand,#d5a85c)] dark:border-emerald-500/30 dark:bg-[#0b0d0e] dark:text-white"
                                />
                              ) : null}
                            </>
                          ) : (
                            <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                              Sem saldo de acompanhamento neste ciclo. Acompanhante só pagando (Pix, cartão ou loja).
                            </p>
                          )}
                        </div>
                      ) : null}
                      <p className="mt-2 text-[11px] leading-relaxed text-emerald-800 dark:text-emerald-200">
                        No dia e no profissional cobertos, você só confirma o horário. Sem Pix, cartão ou pagamento na loja.
                      </p>
                    </div>
                  ) : null}

                  {loyalty ? (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/5">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-2 text-[9px] font-bold tracking-[0.14em] text-amber-800 dark:text-amber-200/80">
                          <Gift className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300" />
                          SEUS CORTES &amp; PRÊMIOS
                        </h3>
                        {loyalty.availableCount > 0 ? (
                          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                            {loyalty.availableCount} disponível{loyalty.availableCount > 1 ? 'is' : ''}
                          </span>
                        ) : null}
                      </div>
                      <p className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
                        {loyalty.completedCuts} corte{loyalty.completedCuts === 1 ? '' : 's'}
                        <span className="ml-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          ({loyalty.loyaltyResetMode === 'MONTHLY' ? 'reinicia todo mês' : 'acúmulo infinito'})
                        </span>
                      </p>
                      {loyalty.rewards?.length ? (
                        <div className="space-y-2">
                          {loyalty.rewards.map((reward: any) => {
                            const pct = Math.min(
                              100,
                              Math.round((reward.progressInCycle / reward.cutsRequired) * 100),
                            );
                            return (
                              <div key={reward.rewardId} className="rounded-lg border border-amber-200/80 bg-white p-2.5 dark:border-slate-700 dark:bg-[#1d2a3e]/80">
                                <div className="mb-1.5 flex items-center justify-between gap-2">
                                  <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">{reward.title}</p>
                                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    {reward.progressInCycle}/{reward.cutsRequired}
                                  </span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-amber-100 dark:bg-slate-800">
                                  <div className="h-full rounded-full bg-amber-400" style={{ width: `${pct}%` }} />
                                </div>
                                {reward.description ? (
                                  <p className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">{reward.description}</p>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Nenhum prêmio configurado pelo salão ainda.</p>
                      )}
                    </div>
                  ) : null}
                  
                  {/* SELEÇÃO DE PROFISSIONAL (1º — serviços são individuais) */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#1a1816]">
                    <h3 className="mb-3 flex items-center gap-2 text-[9px] font-bold tracking-[0.14em] text-slate-500 dark:text-slate-400">
                      <span className="client-accent-text">1</span> SELECIONE O PROFISSIONAL
                    </h3>
                    {loadingBookingData ? (
                      <div className="flex justify-center py-8">
                        <div
                          className="h-8 w-8 animate-spin rounded-full border-4 border-t-transparent"
                          style={{ borderColor: brand, borderTopColor: 'transparent' }}
                        />
                      </div>
                    ) : professionals.length === 0 ? (
                      <p className="text-sm font-medium italic text-slate-500 dark:text-slate-400">Nenhum profissional disponível no momento.</p>
                    ) : (
                      <div className="space-y-3">
                        <select
                          value={selectedProfessional?.id ?? ''}
                          onChange={(e) => {
                            const pro = professionals.find((p) => p.id === e.target.value) ?? null;
                            setSelectedProfessional(pro);
                            setSelectedServices([]);
                            setCompatibleAddons([]);
                            setSelectedTime('');
                            setSelectedDate('');
                            setPaymentMode(null);
                            setBookingError(null);
                          }}
                          className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-900 outline-none focus:ring-1 dark:border-white/10 dark:bg-black/30 dark:text-white"
                          style={{ '--tw-ring-color': brand } as React.CSSProperties}
                        >
                          <option value="" disabled>Selecione um profissional...</option>
                          {professionals.map((p) => {
                            const byQueue = isEffectiveQueueMode(p, data?.salon)
                            return (
                            <option key={p.id} value={p.id}>
                              {p.user.name}
                              {lastProfessionalId === p.id ? ' (seu barbeiro habitual)' : ''}
                              {byQueue ? ' — fila dinâmica' : ` — ${p.workStart} às ${p.workEnd}`}
                            </option>
                            )
                          })}
                        </select>

                        {selectedProfessional && lastProfessionalId === selectedProfessional.id && (
                          <p className="flex items-center gap-1.5 text-xs font-bold client-accent-text">
                            Seu último barbeiro — já selecionado para você
                          </p>
                        )}
                        {selectedProInQueueMode ? (
                          <p className="rounded-lg border border-amber-500/30 bg-amber-50 px-3 py-2 text-[11px] font-medium leading-relaxed text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                            Este profissional atende por <strong>fila dinâmica</strong> (sem hora marcada). Use a fila
                            dele abaixo para entrar sem escolher horário.
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* SELEÇÃO DE SERVIÇOS (multi + adicionais) — só agenda com horário */}
                  {!selectedProInQueueMode ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#1a1816]">
                    <h3 className="mb-3 flex items-center justify-between gap-2 text-[9px] font-bold tracking-[0.14em] text-slate-500 dark:text-slate-400">
                      <span><span className="client-accent-text">2</span> MONTE SEU ATENDIMENTO</span>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          setPlansOpen(true)
                        }}
                        className="relative rounded-full bg-indigo-500 px-3 py-1.5 text-[10px] font-black uppercase tracking-wide text-white shadow-md shadow-indigo-500/40"
                      >
                        <span className="absolute inset-0 animate-ping rounded-full bg-indigo-400 opacity-50" />
                        <span className="relative">Planos de cortes</span>
                      </button>
                    </h3>
                    {!selectedProfessional ? (
                      <p className="text-sm font-medium italic text-slate-500 dark:text-slate-400">
                        Escolha o profissional primeiro para ver os serviços dele.
                      </p>
                    ) : loadingBookingData ? (
                      <div className="flex justify-center py-8">
                        <div
                          className="h-8 w-8 animate-spin rounded-full border-4 border-t-transparent"
                          style={{ borderColor: brand, borderTopColor: 'transparent' }}
                        />
                      </div>
                    ) : primaryBookingServices.length === 0 ? (
                      <p className="text-sm font-medium italic text-slate-500 dark:text-slate-400">
                        {blockedServiceIds.length > 0
                          ? 'Os serviços deste profissional ficam indisponíveis enquanto sua assinatura estiver ativa.'
                          : 'Este profissional ainda não tem serviços cadastrados.'}
                      </p>
                    ) : (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {primaryBookingServices.map((s: any) => {
                            const selected = selectedServices.some((item) => item.id === s.id);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => toggleSelectedService(s)}
                                className={`relative rounded-lg border p-3 text-left transition-colors ${
                                  selected
                                    ? 'ring-1'
                                    : 'border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-white/10 dark:bg-black/20 dark:hover:border-white/20'
                                }`}
                                style={selected ? { borderColor: brand, boxShadow: `0 0 0 1px ${brand}40` } : undefined}
                              >
                                {selected ? (
                                  <Check className="absolute right-2 top-2 h-3 w-3 client-accent-text" />
                                ) : null}
                                <h4 className="pr-5 text-sm font-bold text-slate-900 dark:text-white">{s.name}</h4>
                                <div className="mt-2 flex items-center justify-between text-[10px] font-bold">
                                  <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                    <Clock size={10} />
                                    {s.duration} min
                                  </span>
                                  <span className="client-accent-text">R$ {Number(s.price).toFixed(2)}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {selectedServices.length > 0 && compatibleAddons.length > 0 ? (
                          <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-white/10">
                            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
                              Adicionar outros serviços
                            </p>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {compatibleAddons
                                .filter((addon) => !selectedServiceIds.includes(String(addon.id)))
                                .map((addon) => (
                                  <button
                                    key={addon.id}
                                    type="button"
                                    onClick={() => toggleSelectedService(addon)}
                                    className="relative rounded-lg border border-dashed border-slate-300 bg-slate-50/80 p-3 text-left transition-colors hover:border-slate-400 dark:border-white/15 dark:bg-black/15"
                                  >
                                    <h4 className="pr-5 text-sm font-bold text-slate-900 dark:text-white">{addon.name}</h4>
                                    <div className="mt-2 flex items-center justify-between text-[10px] font-bold">
                                      <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                        <Clock size={10} />
                                        {addon.duration} min
                                      </span>
                                      <span className="client-accent-text">R$ {Number(addon.price).toFixed(2)}</span>
                                    </div>
                                  </button>
                                ))}
                            </div>
                          </div>
                        ) : null}

                        {selectedServices.length > 0 ? (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-black/20">
                            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                              Selecionados
                            </p>
                            <ul className="space-y-1.5">
                              {selectedServices.map((item) => (
                                <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                                  <span className="min-w-0 truncate font-semibold text-slate-800 dark:text-slate-200">
                                    {item.name}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleSelectedService(item)}
                                    className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-rose-600"
                                  >
                                    Remover
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Escolha um ou mais serviços. O corte não é obrigatório.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  ) : null}

                  {/* SELEÇÃO DE DATA E HORÁRIO */}
                  {!selectedProInQueueMode ? (
                  <BookingDateTimePicker
                    brandColor={primaryColor || '#d5a85c'}
                    openWeekdays={bookingWeekdaysForProfessional}
                    closedDayMessage={
                      data?.salon?.closedDayMessage ||
                      'Neste dia o barbeiro está de folga. Escolha outro dia para o corte.'
                    }
                    daysToShow={
                      bookingCalendarModeForProfessional === 'TODAY'
                        ? 1
                        : // "Semana toda" são 7 dias; o limite de agendamento só encurta a tira
                          Math.min(7, Math.max(Number(data?.salon?.bookingMaxDaysAhead) || 45, 1))
                    }
                    selectedDate={selectedDate}
                    onSelectDate={(value) => {
                      setSelectedDate(value);
                      setSelectedTime('');
                      setPaymentMode(null);
                    }}
                    selectedTime={selectedTime}
                    onSelectTime={(value) => {
                      setSelectedTime(value);
                      setPaymentMode(null);
                      setBookingError(null);
                      // No mobile o resumo fica abaixo do calendário — leva até o pagamento
                      if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
                        window.setTimeout(() => {
                          document.getElementById('booking-payment-options')?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          })
                        }, 80)
                      }
                    }}
                    timeSlots={timeSlots}
                    loadingSlots={loadingSlots}
                    disabled={!selectedProfessional || !selectedServices.length}
                  />
                  ) : null}

                </div>

                <aside className="order-2 min-w-0 lg:order-none" id="booking-resumo">
                  <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 lg:sticky lg:top-[4.5rem] lg:z-30 dark:border-white/10 dark:bg-[#1a1816]">
                    <h3 className="mb-4 border-b border-slate-100 pb-3 text-[10px] font-bold uppercase tracking-widest client-accent-text dark:border-white/10">
                      {selectedProInQueueMode ? 'FILA DINÂMICA' : 'RESUMO DA RESERVA'}
                    </h3>
                    {selectedProInQueueMode ? (
                      <div className="space-y-3 text-sm">
                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          Sem horário marcado: entre na fila do barbeiro abaixo quando ela estiver aberta.
                        </p>
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {selectedProfessional?.user?.name || 'Profissional'}
                        </p>
                      </div>
                    ) : (
                    <>
                    
                    {(bookingError || compositionIssue || availabilityQuote.error) && (
                      <div className="p-3 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-950/30 rounded-xl text-xs text-red-600 dark:text-red-400 font-bold mb-4 leading-relaxed">
                        {bookingError || compositionIssue || availabilityQuote.error}
                      </div>
                    )}

                    <div className="space-y-3.5 text-sm mb-6">
                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Serviços</span>
                        {selectedServices.length ? (
                          <ul className="space-y-2">
                            {selectedServices.map((item) => {
                              const quoteItem = subscriptionQuote?.items?.find((row) => row.serviceId === item.id);
                              const coveredItem = Boolean(subscriptionQuote?.covered || quoteItem?.covered);
                              const reasonLabel = coveredItem ? null : uncoveredItemLabel(quoteItem?.reason);
                              return (
                                <li
                                  key={item.id}
                                  className="flex items-start justify-between gap-3 text-xs font-medium leading-snug text-slate-800 dark:text-slate-200"
                                >
                                  <span className="min-w-0 text-left">{item.name}</span>
                                  <span className="shrink-0 text-right">
                                    <span
                                      className={`block text-[10px] font-bold uppercase tracking-wide ${
                                        coveredItem
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'client-accent-text'
                                      }`}
                                    >
                                      {coveredItem ? 'Incluso' : `A pagar R$ ${Number(item.price).toFixed(2)}`}
                                    </span>
                                    {reasonLabel ? (
                                      <span className="mt-0.5 block text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-300">
                                        {reasonLabel}
                                      </span>
                                    ) : null}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <span className="block text-right font-medium leading-snug text-slate-800 dark:text-slate-200">Não selecionado</span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Duração</span>
                        <span className="block text-right font-medium text-slate-800 dark:text-slate-200">{displayService ? `${displayService.duration} min` : '-'}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Profissional</span>
                        <span className="block text-right font-medium leading-snug text-slate-800 dark:text-slate-200">{selectedProfessional ? selectedProfessional.user.name : 'Não selecionado'}</span>
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Data</span>
                        <span className="block text-right font-medium text-slate-800 dark:text-slate-200">
                          {selectedDate ? new Date(selectedDate + 'T00:00:00').toLocaleDateString('pt-BR') : 'Não selecionada'}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Horário</span>
                        <span className="block text-right text-base font-bold text-[var(--brand,#d5a85c)]">{selectedTime || 'Não selecionado'}</span>
                      </div>
                      <div className="space-y-1 border-t border-slate-100 pt-3 dark:border-white/10">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Total</span>
                        <span className="block text-right text-xl font-bold client-accent-text">
                          {subscriptionQuote?.covered
                            ? 'Incluso'
                            : `R$ ${
                                displayService
                                  ? Number(
                                      appliedCoupon?.quotedPrice ??
                                        selectedServices.reduce((sum, item) => {
                                          const coveredItem = subscriptionQuote?.items?.find((row) => row.serviceId === item.id)?.covered;
                                          return coveredItem ? sum : sum + Number(item.price || 0);
                                        }, 0),
                                    ).toFixed(2)
                                  : '0,00'
                              }`}
                        </span>
                      </div>

                      {subscriptionQuote?.covered ? (
                        <div className="space-y-1 border-t border-slate-100 pt-3 dark:border-white/10">
                          <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                            Incluso na assinatura{subscriptionQuote.subscriptionName ? ` ${subscriptionQuote.subscriptionName}` : ''}. Sem cobrança.
                          </p>
                        </div>
                      ) : subscriptionQuote?.partial ? (
                        <div className="space-y-1 border-t border-slate-100 pt-3 dark:border-white/10">
                          <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
                            Assinatura cobre só parte dos itens. Veja acima o que está incluso e o que falta pagar.
                          </p>
                          {coverageNoticeMessages(subscriptionQuote).map((message) => (
                            <p key={message} className="text-xs text-amber-600 dark:text-amber-300">
                              {message}
                            </p>
                          ))}
                        </div>
                      ) : coverageLoading && mySubscription ? (
                        <p className="border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                          Conferindo se este horário entra na assinatura...
                        </p>
                      ) : mySubscription && !selectedTime ? (
                        <p className="border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                          Escolha o horário. Se o plano cobrir, você só confirma, sem cobrança.
                        </p>
                      ) : (
                      <>
                      <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-white/10">
                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Cupom</span>
                        <div className="flex min-w-0 items-stretch gap-2">
                          <input
                            value={couponCode}
                            onChange={(e) => {
                              setCouponCode(e.target.value)
                              setAppliedCoupon(null)
                            }}
                            placeholder="Código"
                            className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-[var(--brand,#d5a85c)] dark:border-white/10 dark:bg-[#0b0d0e] dark:text-white"
                          />
                          <button
                            type="button"
                            disabled={couponLoading || !couponCode.trim() || !displayService}
                            onClick={async () => {
                              if (!displayService || !data?.salon?.id) return
                              const token = sessionStorage.getItem('client_token')
                              if (!token) {
                                setBookingError('Entre na conta para aplicar o cupom.')
                                return
                              }
                              setCouponLoading(true)
                              setBookingError(null)
                              try {
                                const res = await fetch(apiUrl('/coupons/validate'), {
                                  method: 'POST',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${token}`,
                                  },
                                  body: JSON.stringify({
                                    salonId: data.salon.id,
                                    code: couponCode,
                                    // Base cobrável (itens não cobertos pela assinatura).
                                    servicePrice: selectedServices.reduce((sum, item) => {
                                      const coveredItem = subscriptionQuote?.items?.find(
                                        (row) => row.serviceId === item.id,
                                      )?.covered
                                      return coveredItem ? sum : sum + Number(item.price || 0)
                                    }, 0),
                                  }),
                                })
                                const json = await res.json()
                                if (!res.ok) throw new Error(json.error || 'Cupom inválido')
                                setAppliedCoupon(json)
                              } catch (err) {
                                setAppliedCoupon(null)
                                setBookingError(err instanceof Error ? err.message : 'Cupom inválido')
                              } finally {
                                setCouponLoading(false)
                              }
                            }}
                            className="h-10 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-xs font-bold uppercase tracking-wide text-[var(--brand,#d5a85c)] disabled:opacity-40 dark:border-white/15"
                          >
                            {couponLoading ? '...' : 'Aplicar'}
                          </button>
                        </div>
                        {appliedCoupon ? (
                          <p className="text-xs text-emerald-600 dark:text-emerald-400">
                            {appliedCoupon.code}: -{appliedCoupon.percentOff}% (−R$ {appliedCoupon.discountAmount.toFixed(2)})
                          </p>
                        ) : null}
                      </div>

                      {/* Pagamento só quando o horário não entra na assinatura */}
                      <div
                        id="booking-payment-options"
                        className="space-y-2 border-t border-slate-100 pt-3 dark:border-white/10"
                      >
                        {(() => {
                          const sidebarTotal = Number(
                            appliedCoupon?.quotedPrice ??
                              selectedServices.reduce((sum, item) => {
                                const coveredItem = subscriptionQuote?.items?.find(
                                  (row) => row.serviceId === item.id
                                )?.covered
                                return coveredItem ? sum : sum + Number(item.price || 0)
                              }, 0)
                          )
                          const sidebarQuote = quoteCollect(
                            sidebarTotal,
                            paymentCollectModes.includes(paymentCollectMode)
                              ? paymentCollectMode
                              : 'FULL'
                          )
                          return (
                            <>
                        {mySubscription && !selectedTime ? null : paymentCollectModes.includes(
                          'DEPOSIT_50'
                        ) ? (
                          <div className="space-y-2">
                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                              Quanto pagar agora?
                            </p>
                            <div
                              className={`grid grid-cols-2 gap-2 ${!selectedTime ? 'pointer-events-none opacity-45' : ''}`}
                              role="radiogroup"
                              aria-label="Valor a pagar agora"
                            >
                              {(
                                [
                                  {
                                    id: 'DEPOSIT_50' as const,
                                    label: 'Entrada 50%',
                                    hint: `R$ ${sidebarQuote.dueNow.toFixed(2)} agora`,
                                  },
                                  {
                                    id: 'FULL' as const,
                                    label: 'Valor total',
                                    hint: `R$ ${sidebarTotal.toFixed(2)}`,
                                  },
                                ] as const
                              ).map(({ id, label, hint }) => {
                                const active = paymentCollectMode === id
                                const shownHint =
                                  id === 'DEPOSIT_50'
                                    ? `R$ ${quoteCollect(sidebarTotal, 'DEPOSIT_50').dueNow.toFixed(2)} agora`
                                    : hint
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    disabled={!selectedTime}
                                    onClick={() => {
                                      setPaymentCollectMode(id)
                                      setBookingError(null)
                                    }}
                                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                                      active
                                        ? 'border-[var(--brand,#d5a85c)] bg-[color-mix(in_srgb,var(--brand,#d5a85c)_12%,transparent)]'
                                        : 'border-slate-200 hover:border-slate-300 dark:border-white/10 dark:hover:border-white/20'
                                    }`}
                                  >
                                    <span className="block text-sm font-bold text-slate-900 dark:text-white">
                                      {label}
                                    </span>
                                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                                      {shownHint}
                                    </span>
                                  </button>
                                )
                              })}
                            </div>
                            <div className="space-y-1 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-black/30">
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-500">Pagar agora</span>
                                <span className="font-bold client-accent-text">
                                  R$ {sidebarQuote.dueNow.toFixed(2)}
                                </span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-500">Restante no salão</span>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  R$ {sidebarQuote.remainder.toFixed(2)}
                                </span>
                              </div>
                            </div>
                            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                              {depositPolicyText}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-black/30">
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-500">Pagar agora</span>
                              <span className="font-bold client-accent-text">
                                R$ {sidebarTotal.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-500">Restante no salão</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                R$ 0,00
                              </span>
                            </div>
                          </div>
                        )}

                        {mySubscription && !selectedTime ? null : (
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                          Como deseja pagar?
                        </p>
                        )}
                        {coverageNoticeMessages(subscriptionQuote).map((message) => (
                          <p key={message} className="text-xs text-amber-600 dark:text-amber-300">
                            {message}
                          </p>
                        ))}

                        {resumeHint ? (
                          <button
                            type="button"
                            disabled={resumeLoading}
                            onClick={handleConcludeTransaction}
                            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--brand,#d5a85c)] bg-[color-mix(in_srgb,var(--brand,#d5a85c)_14%,transparent)] px-3 py-3 text-sm font-bold text-slate-900 transition active:scale-[0.98] disabled:opacity-50 dark:text-white"
                          >
                            {resumeLoading ? (
                              <>
                                <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                                Reabrindo…
                              </>
                            ) : (
                              'Concluir transação'
                            )}
                          </button>
                        ) : null}

                        {!selectedTime ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {mySubscription
                              ? 'Escolha o horário. Se o plano cobrir, você só confirma, sem cobrança.'
                              : requireOnlineDeposit
                                ? 'Escolha o horário acima para liberar Pix ou cartão (depósito online).'
                                : 'Escolha o horário acima para liberar Pix, cartão ou pagar na loja.'}
                          </p>
                        ) : null}
                        {mySubscription && !selectedTime ? null : (
                        <div
                          className={`grid gap-2 ${!selectedTime ? 'pointer-events-none opacity-45' : ''}`}
                          role="radiogroup"
                          aria-label="Forma de pagamento"
                        >
                          {(
                            [
                              {
                                id: 'PIX' as const,
                                label: 'Pix',
                                hint: 'QR Code · 30 min',
                                Icon: QrCode,
                                disabled: false,
                              },
                              {
                                id: 'CARD' as const,
                                label: 'Cartão',
                                hint: 'Crédito ou débito',
                                Icon: CreditCard,
                                disabled: false,
                              },
                              {
                                id: 'STORE' as const,
                                label: 'Pagar na loja',
                                hint: requireOnlineDeposit
                                  ? 'Indisponível — depósito online obrigatório'
                                  : 'Horário marcado agora',
                                Icon: Store,
                                disabled: requireOnlineDeposit,
                              },
                            ] as const
                          ).map(({ id, label, hint, Icon, disabled }) => {
                            const active = paymentMode === id
                            return (
                              <button
                                key={id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={!selectedTime || disabled}
                                onClick={() => {
                                  if (disabled) return
                                  setPaymentMode(id)
                                  setBookingError(null)
                                }}
                                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                                  disabled
                                    ? 'cursor-not-allowed border-slate-100 opacity-45 dark:border-white/5'
                                    : active
                                    ? 'border-[var(--brand,#d5a85c)] bg-[color-mix(in_srgb,var(--brand,#d5a85c)_12%,transparent)]'
                                    : 'border-slate-200 bg-transparent hover:border-slate-300 dark:border-white/10 dark:hover:border-white/20'
                                }`}
                              >
                                <span
                                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                    active
                                      ? 'text-[#111]'
                                      : 'bg-slate-100 text-slate-600 dark:bg-black/40 dark:text-slate-300'
                                  }`}
                                  style={active ? { backgroundColor: brand } : undefined}
                                >
                                  <Icon size={18} />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-sm font-bold text-slate-900 dark:text-white">
                                    {label}
                                  </span>
                                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                                    {hint}
                                  </span>
                                </span>
                                <span
                                  className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                                    active
                                      ? 'border-[var(--brand,#d5a85c)] bg-[var(--brand,#d5a85c)]'
                                      : 'border-slate-300 dark:border-white/25'
                                  }`}
                                />
                              </button>
                            )
                          })}
                        </div>
                        )}
                            </>
                          )
                        })()}
                      </div>
                      </>
                      )}
                    </div>

                    <button
                      onClick={handleSchedule}
                      disabled={
                        bookingLoading ||
                        coverageLoading ||
                        data?.salon?.bookingLinkEnabled === false ||
                        !selectedServices.length ||
                        Boolean(compositionIssue) ||
                        Boolean(availabilityQuote.error) ||
                        !selectedProfessional ||
                        !selectedDate ||
                        !selectedTime ||
                        (!subscriptionQuote?.covered && !paymentMode)
                      }
                      className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-none py-3.5 px-6 text-sm font-black uppercase tracking-wider text-[#111] shadow-lg transition-all duration-300 active:scale-95 disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none"
                      style={{ backgroundColor: brand }}
                    >
                      {bookingLoading ? (
                        <>
                          <div className="w-5 h-5 border-2 border-white rounded-full border-t-transparent animate-spin"></div>
                          <span>
                            {subscriptionQuote?.covered || paymentMode === 'STORE'
                              ? 'Confirmando...'
                              : 'Gerando pagamento...'}
                          </span>
                        </>
                      ) : (
                        <span>
                          {coverageLoading && mySubscription
                            ? 'Conferindo assinatura...'
                            : subscriptionQuote?.covered
                              ? 'Confirmar horário'
                              : paymentMode === 'PIX'
                                ? 'Pagar com Pix'
                                : paymentMode === 'CARD'
                                  ? 'Pagar com cartão'
                                  : paymentMode === 'STORE'
                                    ? 'Confirmar horário'
                                    : mySubscription && !selectedTime
                                      ? 'Escolha o horário'
                                      : 'Escolha a forma de pagamento'}
                        </span>
                      )}
                    </button>
                    </>
                    )}
                  </div>
                </aside>
              </div>
            )
          ) : null}

          {selectedProInQueueMode ? (
            <div className="mt-10" id="fila-do-profissional">
              <DynamicQueueSection
                queues={queuesForSelectedProfessional}
                brandColor={primaryColor || '#d5a85c'}
                brandName={brandName}
                currentUser={currentUser}
                salonSlug={salonSlug}
                onJoin={(queue) => {
                  setActiveQueueSession(queue);
                  setIsJoinModalOpen(true);
                  setJoinQueueError(null);
                }}
                onLeave={handleLeaveQueue}
              />
            </div>
          ) : null}

          {confirmDialog}

          {isJoinModalOpen && activeQueueSession ? (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md animate-fade-in">
              <div className="bg-white dark:bg-slate-800 rounded-2xl border border-indigo-200/50 dark:border-slate-700 shadow-2xl max-w-md w-full overflow-hidden animate-scale-up">
                <div className="p-6 bg-indigo-50/50 dark:bg-indigo-950/20 border-b border-gray-150 dark:border-slate-700 flex justify-between items-center">
                  <div>
                    <h3 className="text-lg font-black text-gray-950 dark:text-white">Entrar na Fila</h3>
                    <p className="text-xs text-indigo-600 dark:text-indigo-400 font-bold mt-0.5">
                      Profissional: {activeQueueSession.professionalName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsJoinModalOpen(false);
                      setActiveQueueSession(null);
                      setSelectedQueueService(null);
                    }}
                    className="text-gray-400 hover:text-gray-650 dark:hover:text-white transition-colors cursor-pointer border-none bg-transparent text-xl font-bold"
                  >
                    &times;
                  </button>
                </div>
                <form onSubmit={handleJoinQueue} className="p-6 space-y-6">
                  {joinQueueSuccess ? (
                    <div className="text-center py-6 animate-fade-in">
                      <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
                        <CheckCircle size={32} />
                      </div>
                      <h4 className="font-extrabold text-gray-900 dark:text-white text-lg">Entrada Confirmada!</h4>
                      <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                        Prepare-se, você foi inserido na fila com sucesso.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="text-xs font-black uppercase tracking-wider text-gray-400 dark:text-slate-500 block mb-3">
                          Selecione o Serviço desejado
                        </label>
                        {displayServices.length === 0 ? (
                          <p className="text-sm font-semibold text-gray-500 dark:text-slate-400 leading-relaxed">
                            Nenhum serviço disponível para este profissional.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 gap-2.5 max-h-60 overflow-y-auto pr-1">
                            {displayServices.map((s: any) => {
                              const isSelected = selectedQueueService?.id === s.id;
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  onClick={() => setSelectedQueueService(s)}
                                  className={`p-4 rounded-xl border text-left flex justify-between items-center transition-all cursor-pointer ${
                                    isSelected
                                      ? 'bg-indigo-50/70 border-indigo-500 dark:bg-indigo-950/40 dark:border-indigo-500 shadow-md shadow-indigo-500/10'
                                      : 'bg-slate-50/50 hover:bg-slate-100/50 border-gray-200 dark:bg-slate-900/30 dark:hover:bg-slate-900/60 dark:border-slate-700'
                                  }`}
                                >
                                  <div>
                                    <h5 className="font-bold text-gray-900 dark:text-white text-sm">{s.name}</h5>
                                    <span className="text-[11px] text-gray-500 dark:text-slate-400 font-semibold mt-0.5 block">
                                      Duração: {s.duration || 30} min
                                    </span>
                                  </div>
                                  <span
                                    className={`text-sm font-black block ${
                                      isSelected
                                        ? 'text-indigo-600 dark:text-indigo-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    R$ {Number(s.price).toFixed(2)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      {joinQueueError ? (
                        <div className="p-3.5 bg-red-50 dark:bg-red-950/20 text-red-500 border border-red-200/50 dark:border-red-900/30 rounded-xl text-xs font-bold leading-relaxed flex items-start gap-2">
                          <AlertCircle size={16} className="shrink-0 mt-0.5" />
                          <span>{joinQueueError}</span>
                        </div>
                      ) : null}
                      <div className="flex gap-3 pt-3 border-t border-gray-150 dark:border-slate-700/60">
                        <button
                          type="button"
                          onClick={() => {
                            setIsJoinModalOpen(false);
                            setActiveQueueSession(null);
                            setSelectedQueueService(null);
                          }}
                          className="flex-1 px-4 py-3 border border-gray-250 hover:border-gray-300 dark:border-slate-700 dark:hover:border-slate-600 text-gray-500 dark:text-slate-350 rounded-xl text-xs font-extrabold transition-colors cursor-pointer bg-transparent"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={joinQueueLoading || !selectedQueueService}
                          className="flex-1 px-4 py-3 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 disabled:from-gray-300 disabled:to-gray-400 disabled:text-gray-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-300 shadow-md shadow-indigo-500/20 disabled:shadow-none cursor-pointer border-none"
                        >
                          {joinQueueLoading ? 'Confirmando...' : 'Confirmar'}
                        </button>
                      </div>
                    </>
                  )}
                </form>
              </div>
            </div>
          ) : null}

          <footer className="mt-16 text-center">
            <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              Painel {PRODUCT_NAME_UPPER} • Todos os direitos reservados.
            </p>
          </footer>
        </div>
      </div>
    );
  }

  if (!salon.queueAllowClientView) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-800 p-8 rounded-2xl border border-gray-100 dark:border-slate-700 max-w-md w-full text-center shadow-xl">
          <div className="w-16 h-16 bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Clock size={32} />
          </div>
          <h2 className="text-xl font-black text-gray-900 dark:text-white mb-2">{salon.name}</h2>
          <p className="text-gray-500 dark:text-slate-400 text-sm leading-relaxed mb-4">
            A consulta pública de fila está desativada para este estabelecimento.
          </p>
          <p className="text-xs text-gray-400 dark:text-slate-500 leading-relaxed">
            Entre em contato direto com o salão para obter informações sobre seu atendimento.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen py-10 px-4 transition-colors duration-300 ${
        isDark ? 'bg-[#0b0d0e] text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {unitPicker}
      {primaryColor && <style>{clientBrandStyles(primaryColor)}</style>}
      <div className="max-w-4xl mx-auto">
        <ClientTopBar
          currentUser={currentUser}
          brandColor={primaryColor || '#d5a85c'}
          isDark={isDark}
          onToggleTheme={() => setIsDark(!isDark)}
          onLogout={handleLogout}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenPlans={() => setPlansOpen(true)}
          salonSlug={salonSlug}
          subscriberName={mySubscription?.name}
        />

        <ClientProfileSheet
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
          brandColor={primaryColor || '#d5a85c'}
          isDark={isDark}
          salonId={data?.salon?.id}
          currentUser={currentUser}
          onUserUpdated={(user) => setCurrentUser(user)}
          allowClientCancel={data?.salon?.bookingAllowClientCancel !== false}
          cancelMinMinutes={Number(data?.salon?.bookingCancelMinMinutes) || 0}
          allowClientReschedule={data?.salon?.bookingAllowClientReschedule !== false}
        />
        <ClientPlansSheet
          open={plansOpen}
          onClose={() => setPlansOpen(false)}
          salonId={data?.salon?.id}
          salonName={data?.salon?.name}
          isDark={isDark}
        />
        {confirmDialog}

        <DynamicQueueSection
          queues={publicQueuesEffective}
          brandColor={primaryColor || '#d5a85c'}
          brandName={brandName}
          currentUser={currentUser}
          salonSlug={salonSlug}
          onJoin={(queue) => {
            setActiveQueueSession(queue);
            setIsJoinModalOpen(true);
            setJoinQueueError(null);
          }}
          onLeave={handleLeaveQueue}
        />

        <footer className="mt-16 text-center">
          <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
            Painel {PRODUCT_NAME_UPPER} • Todos os direitos reservados.
          </p>
        </footer>

      </div>

      {/* MODAL PREMIUM ENTRAR NA FILA */}
      {isJoinModalOpen && activeQueueSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md animate-fade-in">
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-indigo-200/50 dark:border-slate-700 shadow-2xl max-w-md w-full overflow-hidden animate-scale-up">
            
            {/* HEADER DO MODAL */}
            <div className="p-6 bg-indigo-50/50 dark:bg-indigo-950/20 border-b border-gray-150 dark:border-slate-700 flex justify-between items-center">
              <div>
                <h3 className="text-lg font-black text-gray-950 dark:text-white">Entrar na Fila</h3>
                <p className="text-xs text-indigo-600 dark:text-indigo-400 font-bold mt-0.5">
                  Profissional: {activeQueueSession.professionalName}
                </p>
              </div>
              <button
                onClick={() => {
                  setIsJoinModalOpen(false);
                  setActiveQueueSession(null);
                  setSelectedQueueService(null);
                }}
                className="text-gray-400 hover:text-gray-650 dark:hover:text-white transition-colors cursor-pointer border-none bg-transparent text-xl font-bold"
              >
                &times;
              </button>
            </div>

            {/* CONTEÚDO DO MODAL */}
            <form onSubmit={handleJoinQueue} className="p-6 space-y-6">
              
              {joinQueueSuccess ? (
                <div className="text-center py-6 animate-fade-in">
                  <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
                    <CheckCircle size={32} />
                  </div>
                  <h4 className="font-extrabold text-gray-900 dark:text-white text-lg">Entrada Confirmada!</h4>
                  <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">Prepare-se, você foi inserido na fila com sucesso.</p>
                </div>
              ) : (
                <>
                  <div>
                    <label className="text-xs font-black uppercase tracking-wider text-gray-400 dark:text-slate-500 block mb-3">
                      Selecione o Serviço desejado
                    </label>
                    {salon?.queueGeofenceRequired ? (
                      <p className="mb-3 text-[11px] font-semibold leading-relaxed text-amber-700 dark:text-amber-300/90">
                        Esta fila exige GPS: ao confirmar, o celular pede localização. Você precisa estar a até{' '}
                        {salon.queueRadiusMeters ?? 250} m da barbearia.
                      </p>
                    ) : null}
                    {displayServices.length === 0 ? (
                      <p className="text-sm font-semibold text-gray-500 dark:text-slate-400 leading-relaxed">
                        Nenhum serviço disponível para este profissional.
                        {' '}
                        No painel admin, vincule serviços em <strong>Equipe</strong> ou cadastre em{' '}
                        <strong>Meus Serviços</strong>.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-2.5 max-h-60 overflow-y-auto pr-1">
                        {displayServices.map((s: any) => {
                          const isSelected = selectedQueueService?.id === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSelectedQueueService(s)}
                              className={`p-4 rounded-xl border text-left flex justify-between items-center transition-all cursor-pointer ${
                                isSelected 
                                  ? 'bg-indigo-50/70 border-indigo-500 dark:bg-indigo-950/40 dark:border-indigo-500 shadow-md shadow-indigo-500/10' 
                                  : 'bg-slate-50/50 hover:bg-slate-100/50 border-gray-200 dark:bg-slate-900/30 dark:hover:bg-slate-900/60 dark:border-slate-700'
                              }`}
                            >
                              <div>
                                  <h5 className="font-bold text-gray-900 dark:text-white text-sm">{s.name}</h5>
                                  <span className="text-[11px] text-gray-500 dark:text-slate-400 font-semibold mt-0.5 block">
                                    Duração: {s.duration || 30} min
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className={`text-sm font-black block ${isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                    R$ {s.price.toFixed(2)}
                                  </span>
                                  {isSelected && (
                                    <span className="inline-flex items-center justify-center w-4 h-4 bg-indigo-600 text-white rounded-full text-[9px] mt-1">
                                      <Check size={8} />
                                    </span>
                                  )}
                                </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {joinQueueError && (
                    <div className="p-3.5 bg-red-50 dark:bg-red-950/20 text-red-500 border border-red-200/50 dark:border-red-900/30 rounded-xl text-xs font-bold leading-relaxed flex items-start gap-2">
                      <AlertCircle size={16} className="shrink-0 mt-0.5" />
                      <span>{joinQueueError}</span>
                    </div>
                  )}

                  {/* BOTÕES DE AÇÃO */}
                  <div className="flex gap-3 pt-3 border-t border-gray-150 dark:border-slate-700/60">
                    <button
                      type="button"
                      onClick={() => {
                        setIsJoinModalOpen(false);
                        setActiveQueueSession(null);
                        setSelectedQueueService(null);
                      }}
                      className="flex-1 px-4 py-3 border border-gray-250 hover:border-gray-300 dark:border-slate-700 dark:hover:border-slate-600 text-gray-500 dark:text-slate-350 rounded-xl text-xs font-extrabold transition-colors cursor-pointer bg-transparent"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={joinQueueLoading || !selectedQueueService}
                      className="flex-1 px-4 py-3 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 disabled:from-gray-300 disabled:to-gray-400 disabled:text-gray-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-300 shadow-md shadow-indigo-500/20 hover:scale-105 active:scale-95 disabled:scale-100 disabled:shadow-none cursor-pointer border-none"
                    >
                      {joinQueueLoading ? 'Confirmando...' : 'Confirmar'}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
