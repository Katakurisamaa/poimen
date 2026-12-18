import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

if (typeof process !== 'undefined' && process.env) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
}

export async function createClient(accessToken?: string) {
  const cookieStore = await cookies()
  const cleanToken = typeof accessToken === 'string' && accessToken.trim() ? accessToken.trim() : ''

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(cleanToken
        ? {
            global: {
              headers: {
                Authorization: `Bearer ${cleanToken}`,
              },
            },
          }
        : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // The `setAll` method was called from a Server Component.
            // This can be ignored if you have middleware refreshing
            // user sessions.
          }
        },
      },
    }
  )
}
