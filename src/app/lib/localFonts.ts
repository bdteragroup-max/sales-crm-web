/**
 * Self-hosted font helper replacing `next/font/google` so Turbopack builds and dev server
 * never fail with `@vercel/turbopack-next/internal/font/google/font` resolution or network errors.
 */
export const sarabunFont = {
  className: 'font-sarabun',
  style: {
    fontFamily: "'Sarabun', 'TH Sarabun New', sans-serif",
  },
} as const;
