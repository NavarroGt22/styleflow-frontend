'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Eye, EyeOff, Link2, Scissors } from 'lucide-react'
import { setSession, type SessionUser } from '@/lib/auth'
import { BillingApiError, signup } from '@/lib/admin/billing'
import { PRODUCT_DOMAIN, PRODUCT_NAME_UPPER } from '@/lib/brand'
import AdminPageShell from './AdminPageShell'

type Field = 'salonName' | 'ownerName' | 'phone' | 'email' | 'password'
type FieldErrors = Partial<Record<Field, string>>

const FIELDS: readonly Field[] = ['salonName', 'ownerName', 'phone', 'email', 'password']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD = 8

const inputBase =
  'h-12 w-full rounded-xl border bg-[#142035] px-4 text-base text-white outline-none transition-colors placeholder:text-slate-500 focus:ring-1 sm:text-sm'

function inputClass(hasError: boolean) {
  return `${inputBase} ${
    hasError
      ? 'border-rose-400/80 focus:border-rose-400 focus:ring-rose-400'
      : 'border-slate-600 focus:border-[#D4B77A] focus:ring-[#D4B77A]'
  }`
}

const labelClass = 'mb-2 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'

function slugifySalonName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
}

function formatPhoneInput(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 11)
  if (digits.length === 0) return ''
  if (digits.length <= 2) return `(${digits}`
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
}

type FormValues = Record<Field, string>

function validate(values: FormValues): FieldErrors {
  const errors: FieldErrors = {}
  if (values.salonName.trim().length < 2) errors.salonName = 'Informe o nome da barbearia.'
  else if (!slugifySalonName(values.salonName)) errors.salonName = 'Use letras ou números no nome.'
  if (values.ownerName.trim().split(/\s+/).filter(Boolean).length < 2) {
    errors.ownerName = 'Informe nome e sobrenome.'
  }
  const phoneDigits = values.phone.replace(/\D/g, '')
  if (phoneDigits.length < 10 || phoneDigits.length > 11) errors.phone = 'Informe o WhatsApp com DDD.'
  if (!EMAIL_RE.test(values.email.trim())) errors.email = 'Informe um e-mail válido.'
  if (values.password.length < MIN_PASSWORD) errors.password = `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`
  return errors
}

/** VALIDATION_ERROR: aceita details em lista ({ path, message }) ou objeto { campo: mensagem }. */
function serverFieldErrors(details: unknown): FieldErrors {
  const errors: FieldErrors = {}
  const assign = (key: unknown, message: unknown) => {
    if (typeof key === 'string' && (FIELDS as readonly string[]).includes(key) && typeof message === 'string') {
      errors[key as Field] ??= message
    }
  }
  if (Array.isArray(details)) {
    for (const item of details as { path?: unknown; field?: unknown; message?: unknown }[]) {
      const key = Array.isArray(item?.path) ? item.path[0] : item?.field
      assign(key, item?.message)
    }
  } else if (details && typeof details === 'object') {
    for (const [key, message] of Object.entries(details as Record<string, unknown>)) {
      assign(key, Array.isArray(message) ? message[0] : message)
    }
  }
  return errors
}

function safeAdminPath(adminUrl: unknown, salonSlug: unknown): string {
  if (typeof adminUrl === 'string' && /^\/admin\/[^/?#]+/.test(adminUrl)) return adminUrl
  if (typeof salonSlug === 'string' && salonSlug) return `/admin/${encodeURIComponent(salonSlug)}`
  return '/login'
}

export default function AdminSignupForm() {
  const router = useRouter()
  const [values, setValues] = useState<FormValues>({
    salonName: '',
    ownerName: '',
    phone: '',
    email: '',
    password: '',
  })
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState('')
  const [emailInUse, setEmailInUse] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)

  const slug = slugifySalonName(values.salonName)

  const update = (field: Field, raw: string) => {
    const value = field === 'phone' ? formatPhoneInput(raw) : raw
    setValues((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => (current[field] ? { ...current, [field]: undefined } : current))
    if (field === 'email') setEmailInUse(false)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError('')
    setEmailInUse(false)

    const errors = validate(values)
    setFieldErrors(errors)
    const firstInvalid = FIELDS.find((field) => errors[field])
    if (firstInvalid) {
      document.getElementById(`signup-${firstInvalid}`)?.focus()
      return
    }

    setLoading(true)
    try {
      const data = await signup({
        salonName: values.salonName.trim(),
        ownerName: values.ownerName.trim().replace(/\s+/g, ' '),
        phone: values.phone.replace(/\D/g, ''),
        email: values.email.trim().toLowerCase(),
        password: values.password,
      })
      if (!data.token || !data.refreshToken || !data.user) {
        throw new Error('Resposta de cadastro inválida. Tente entrar com seu e-mail e senha.')
      }
      setSession(data.token, data.refreshToken, data.user as SessionUser)
      router.replace(safeAdminPath(data.adminUrl, data.salonSlug))
    } catch (err) {
      setLoading(false)
      if (err instanceof BillingApiError) {
        if (err.code === 'EMAIL_IN_USE' || err.status === 409) {
          setEmailInUse(true)
          setFieldErrors((current) => ({ ...current, email: 'Esse e-mail já tem conta.' }))
          document.getElementById('signup-email')?.focus()
          return
        }
        if (err.code === 'RATE_LIMITED' || err.status === 429) {
          setFormError('Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.')
          return
        }
        if (err.code === 'VALIDATION_ERROR' || err.status === 400) {
          const fromServer = serverFieldErrors(err.details)
          if (Object.keys(fromServer).length > 0) {
            setFieldErrors((current) => ({ ...current, ...fromServer }))
            return
          }
          setFormError(err.message || 'Confira os dados e tente novamente.')
          return
        }
      }
      setFormError(err instanceof Error ? err.message : 'Não foi possível criar sua barbearia.')
    }
  }

  const errorId = (field: Field) => (fieldErrors[field] ? `signup-${field}-error` : undefined)

  return (
    <AdminPageShell variant="premium" brandColor="#D4B77A">
      <main className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
        <div className="relative w-full max-w-md animate-[fade-in-up_700ms_ease-out_both]">
          <div className="mb-8 flex items-center gap-4">
            <div className="flex size-14 items-center justify-center rounded-xl bg-[#101B2D] text-[#D4B77A] shadow-lg shadow-black/20 ring-1 ring-[#D4B77A]/30">
              <Scissors className="size-6 -rotate-45" strokeWidth={1.5} />
            </div>
            <div>
              <p className="mb-1 text-[10px] font-semibold tracking-[0.3em] text-slate-400">{PRODUCT_NAME_UPPER}</p>
              <p className="font-serif text-xl tracking-wide text-white">Criar conta</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-700/80 bg-[#101B2D]/80 p-6 shadow-2xl shadow-black/30 backdrop-blur-md sm:p-8">
            <div className="mb-7">
              <h1 className="font-serif text-3xl leading-tight tracking-[-0.02em] text-[#F7F4EE] sm:text-4xl">
                Teste o MeuCorteJá por <span className="italic text-[#D4B77A]">7 dias</span>
              </h1>
              <p className="mt-3 text-sm leading-6 text-[#A8B2C1]">
                7 dias do plano Pro grátis, sem cartão. Você e mais 1 barbeiro.
              </p>
            </div>

            <form className="space-y-5" onSubmit={handleSubmit} noValidate>
              <div>
                <label htmlFor="signup-salonName" className={labelClass}>
                  Nome da barbearia
                </label>
                <input
                  id="signup-salonName"
                  name="organization"
                  autoComplete="organization"
                  value={values.salonName}
                  onChange={(event) => update('salonName', event.target.value)}
                  aria-invalid={Boolean(fieldErrors.salonName)}
                  aria-describedby={['signup-slug-preview', errorId('salonName')].filter(Boolean).join(' ')}
                  disabled={loading}
                  maxLength={80}
                  placeholder="Barbearia do Zé"
                  className={inputClass(Boolean(fieldErrors.salonName))}
                />
                <p id="signup-slug-preview" className="mt-2 flex items-center gap-1.5 text-xs text-[#A8B2C1]">
                  <Link2 className="size-3.5 shrink-0 text-[#8ABA94]" />
                  <span className="truncate">
                    Seu link: app.{PRODUCT_DOMAIN}/
                    <span className={slug ? 'font-semibold text-[#8ABA94]' : 'text-slate-500'}>
                      {slug || 'sua-barbearia'}
                    </span>
                  </span>
                </p>
                <FieldError id={errorId('salonName')} message={fieldErrors.salonName} />
              </div>

              <div>
                <label htmlFor="signup-ownerName" className={labelClass}>
                  Seu nome completo
                </label>
                <input
                  id="signup-ownerName"
                  name="name"
                  autoComplete="name"
                  value={values.ownerName}
                  onChange={(event) => update('ownerName', event.target.value)}
                  aria-invalid={Boolean(fieldErrors.ownerName)}
                  aria-describedby={errorId('ownerName')}
                  disabled={loading}
                  maxLength={100}
                  className={inputClass(Boolean(fieldErrors.ownerName))}
                />
                <FieldError id={errorId('ownerName')} message={fieldErrors.ownerName} />
              </div>

              <div>
                <label htmlFor="signup-phone" className={labelClass}>
                  WhatsApp
                </label>
                <input
                  id="signup-phone"
                  name="tel"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  value={values.phone}
                  onChange={(event) => update('phone', event.target.value)}
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={errorId('phone')}
                  disabled={loading}
                  placeholder="(11) 91234-5678"
                  className={inputClass(Boolean(fieldErrors.phone))}
                />
                <FieldError id={errorId('phone')} message={fieldErrors.phone} />
              </div>

              <div>
                <label htmlFor="signup-email" className={labelClass}>
                  E-mail
                </label>
                <input
                  id="signup-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={values.email}
                  onChange={(event) => update('email', event.target.value)}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={errorId('email')}
                  disabled={loading}
                  className={inputClass(Boolean(fieldErrors.email))}
                />
                {emailInUse ? (
                  <p id="signup-email-error" className="mt-2 text-xs text-rose-300" role="alert">
                    Esse e-mail já tem conta.{' '}
                    <Link href="/login" className="font-semibold text-[#D4B77A] underline underline-offset-2">
                      Entrar
                    </Link>
                  </p>
                ) : (
                  <FieldError id={errorId('email')} message={fieldErrors.email} />
                )}
              </div>

              <div>
                <label htmlFor="signup-password" className={labelClass}>
                  Senha
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    name="new-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={values.password}
                    onChange={(event) => update('password', event.target.value)}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={errorId('password') ?? 'signup-password-hint'}
                    disabled={loading}
                    minLength={MIN_PASSWORD}
                    className={`${inputClass(Boolean(fieldErrors.password))} pr-11`}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((value) => !value)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-white"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {fieldErrors.password ? (
                  <FieldError id={errorId('password')} message={fieldErrors.password} />
                ) : (
                  <p id="signup-password-hint" className="mt-2 text-xs text-slate-500">
                    Mínimo de {MIN_PASSWORD} caracteres.
                  </p>
                )}
              </div>

              {formError ? (
                <p className="text-sm text-rose-400" role="alert">
                  {formError}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#D4B77A] text-sm font-bold text-[#101B2D] shadow-lg shadow-black/20 transition-all hover:-translate-y-0.5 hover:brightness-110 disabled:pointer-events-none disabled:opacity-60"
              >
                {loading ? 'Criando sua barbearia...' : 'Criar minha barbearia'}
                {!loading ? (
                  <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                ) : null}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-[#A8B2C1]">
              <Link href="/login" className="font-semibold text-[#F7F4EE] underline-offset-4 hover:underline">
                Já tenho conta
              </Link>
            </p>
          </div>
        </div>
      </main>
    </AdminPageShell>
  )
}

function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="mt-2 text-xs text-rose-300">
      {message}
    </p>
  )
}
