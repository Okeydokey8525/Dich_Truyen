const SESSION_STORAGE_KEY = 'readora-session-id'

const createId = (prefix: string) => {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `${prefix}-${uuid}`
}

export const getReadoraSessionId = () => {
  if (typeof window === 'undefined') return 'server-session'
  const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY)
  if (existing) return existing
  const sessionId = createId('session')
  window.sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId)
  return sessionId
}

export const createReadoraJobId = () => createId('job')

export const getReadoraRequestHeaders = (jobId: string) => ({
  'X-Readora-Session-Id': getReadoraSessionId(),
  'X-Readora-Job-Id': jobId,
})
