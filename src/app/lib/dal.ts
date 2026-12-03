import 'server-only'
import { cookies } from 'next/headers'
import { decrypt } from '@/app/lib/session'
import { cache } from 'react'
import prisma from '@/app/lib/db'
import { ensureHrResignedSynced } from '@/app/lib/activeEmployees'
import { SessionPayload } from '@/app/lib/definitions'
import { redirect } from 'next/navigation'

const DEBUG_DAL = process.env.DEBUG_DAL === 'true'

export const verifySession = cache(async () => {
  let cookie: string | undefined
  let session: SessionPayload | null = null
  try {
    cookie = (await cookies()).get('session')?.value
    session = await decrypt(cookie)
  } catch (err) {
    console.error('[dal] verifySession decrypt error', err)
  }

  if (DEBUG_DAL) {
    console.log('[dal] verifySession', { hasCookie: !!cookie, userId: session?.userId })
  }

  if (!session || !session.userId) {
    return { isAuth: false, userId: null }
  }

  return { isAuth: true, userId: session.userId }
})

export const getUser = cache(async () => {
  const session = await verifySession()
  if (!session.isAuth) return null

  await ensureHrResignedSynced()

  let user = null;
  let hasDbError = false;

  // Attempt to fetch user with automatic retries for transient pool/network delays
  const maxAttempts = 3;
  const retryDelaysMs = [250, 750];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      user = await prisma.user.findUnique({
        where: {
          id: session.userId as string,
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          employeeId: true,
          isActive: true,
          employeeSale: true,
          phoneNumber: true,
        },
      })
      hasDbError = false;
      break;
    } catch (error: unknown) {
      hasDbError = true;
      const errMessage = error instanceof Error ? error.message : String(error);
      console.error(`[dal] getUser error (attempt ${attempt}/${maxAttempts}):`, errMessage)
      if (attempt < maxAttempts) {
        const delayMs = retryDelaysMs[attempt - 1] ?? 500;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  // If a transient database connection error occurred, do NOT destroy the user's session!
  if (hasDbError) {
    console.warn('[dal] getUser aborted due to database connection error; session retained');
    return null;
  }

  if (!user || !user.isActive) {
    if (DEBUG_DAL) {
      console.log('[dal] getUser not found or inactive', { userId: session.userId })
    }
    // Clear invalid session cookie to prevent infinite redirect loop
    redirect('/api/auth/logout')
  }

  if (DEBUG_DAL) {
    console.log('[dal] getUser found', { id: user.id, email: user.email })
  }
  return user
})
