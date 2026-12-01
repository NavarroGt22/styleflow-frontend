export type ProfessionalAttendanceMode = 'INHERIT' | 'SCHEDULE' | 'QUEUE'
export type EffectiveAttendanceMode = 'SCHEDULE' | 'QUEUE'

/** Espelho do backend: preferência explícita prevalece; INHERIT segue o salão. */
export function resolveEffectiveAttendanceMode(
  professional: { attendanceMode?: ProfessionalAttendanceMode | string | null } | null | undefined,
  salon: { queueMode?: boolean | null } | null | undefined,
): EffectiveAttendanceMode {
  const pref = professional?.attendanceMode ?? 'INHERIT'
  if (pref === 'SCHEDULE') return 'SCHEDULE'
  if (pref === 'QUEUE') return 'QUEUE'
  return salon?.queueMode ? 'QUEUE' : 'SCHEDULE'
}

export function isEffectiveQueueMode(
  professional: { attendanceMode?: ProfessionalAttendanceMode | string | null } | null | undefined,
  salon: { queueMode?: boolean | null } | null | undefined,
): boolean {
  return resolveEffectiveAttendanceMode(professional, salon) === 'QUEUE'
}
