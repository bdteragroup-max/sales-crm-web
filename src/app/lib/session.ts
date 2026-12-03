import 'server-only'
import { SignJWT, jwtVerify } from 'jose'
import { cookies, headers } from 'next/headers'
import { SessionPayload } from '@/app/lib/definitions'

const secretKey = process.env.SESSION_SECRET
const encodedKey = new TextEncoder().encode(secretKey)

async function shouldUseSecureCookie(): Promise<boolean> {
  if (process.env.COOKIE_SECURE === 'true') return true
  if (process.env.COOKIE_SECURE === 'false') return false

  try {
    const reqHeaders = await headers()
    const forwardedProto = reqHeaders.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
    if (forwardedProto === 'https') return true
    if (forwardedProto === 'http') return false

    const origin = reqHeaders.get('origin')?.toLowerCase()
    if (origin?.startsWith('https://')) return true
    if (origin?.startsWith('http://')) return false

    const referer = reqHeaders.get('referer')?.toLowerCase()
    if (referer?.startsWith('https://')) return true
    if (referer?.startsWith('http://')) return false
  } catch {
    // headers() unavailable outside an active request context
  }

  return process.env.NODE_ENV === 'production' && Boolean(process.env.VERCEL)
}

export async function encrypt(payload: SessionPayload, expiresIn: string | number = '7d') {
  return new SignJWT(payload as any)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(encodedKey)
}

export async function decrypt(session: string | undefined = '') {
  try {
    const { payload } = await jwtVerify(session, encodedKey, {
      algorithms: ['HS256'],
    })
    return payload as unknown as SessionPayload
  } catch (error) {
    // Session verification failed or no session provided
    return null
  }
}

export async function createSession(userId: string) {
  // Use a short expiry for JWT payload
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  const session = await encrypt({ userId, expiresAt })
  const cookieStore = await cookies()
  const isSecure = await shouldUseSecureCookie()

  cookieStore.set('session', session, {
    httpOnly: true,
    secure: isSecure,
    // Intentionally omitting 'expires' makes it a "Session Cookie"
    // which automatically deletes itself when the browser is closed.
    sameSite: 'lax',
    path: '/',
  })
}

export async function updateSession() {
  const session = (await cookies()).get('session')?.value
  const payload = await decrypt(session)

  if (!session || !payload) {
    return null
  }

  const cookieStore = await cookies()
  const isSecure = await shouldUseSecureCookie()
  cookieStore.set('session', session, {
    httpOnly: true,
    secure: isSecure,
    // Intentionally omitting 'expires' to keep it as a Session Cookie
    sameSite: 'lax',
    path: '/',
  })
}

export async function deleteSession() {
  const cookieStore = await cookies()
  cookieStore.delete('session')
}

export async function refreshSession(expiresIn: string | number = '7d') {
  const sessionCookie = (await cookies()).get('session')?.value
  const payload = await decrypt(sessionCookie)
  
  if (!sessionCookie || !payload || !payload.userId) {
    return { success: false, error: 'No active session' }
  }

  const expiresAt = new Date(Date.now() + (expiresIn === '2h' ? 2 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000))
  const newSession = await encrypt({ userId: payload.userId, expiresAt }, expiresIn)
  
  const cookieStore = await cookies()
  const isSecure = await shouldUseSecureCookie()
  cookieStore.set('session', newSession, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    path: '/',
  })
  
  return { success: true }
}
