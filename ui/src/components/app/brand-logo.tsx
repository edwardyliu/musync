import * as React from 'react'

import { cn } from '@/lib/utils'

interface BrandLogoProps {
  className?: string
  /** `tile` renders the full rounded app icon; `mark` renders only the sync + note glyph. */
  variant?: 'tile' | 'mark'
  /** Decorative by default (paired with a "MuSync" text label). Set false when standalone. */
  decorative?: boolean
}

/**
 * MuSync brand mark (orbital sync arcs framing a sculpted beamed musical note).
 * Mirrors `public/icon.svg` using `useId()`-scoped `<defs>` so multiple instances on the
 * same page never collide on SVG gradient IDs.
 */
export function BrandLogo({ className, variant = 'tile', decorative = true }: BrandLogoProps) {
  const uid = React.useId().replace(/:/g, '')
  const id = (name: string) => `musync-${name}-${uid}`

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      className={cn('h-8 w-8 shrink-0', className)}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'MuSync'}
    >
      <defs>
        {variant === 'tile' && (
          <>
            <linearGradient
              id={id('bg-base')}
              x1="0"
              y1="0"
              x2="512"
              y2="512"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#1b2242" />
              <stop offset="52%" stopColor="#101322" />
              <stop offset="100%" stopColor="#090b14" />
            </linearGradient>
            <radialGradient
              id={id('bg-glow')}
              cx="256"
              cy="244"
              r="244"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#6091ff" stopOpacity="0.28" />
              <stop offset="50%" stopColor="#6366f1" stopOpacity="0.09" />
              <stop offset="100%" stopColor="#10121a" stopOpacity="0" />
            </radialGradient>
            <radialGradient
              id={id('bg-bloom-tr')}
              cx="378"
              cy="134"
              r="186"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>
            <radialGradient
              id={id('bg-bloom-bl')}
              cx="134"
              cy="382"
              r="186"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#818cf8" stopOpacity="0.15" />
              <stop offset="100%" stopColor="#818cf8" stopOpacity="0" />
            </radialGradient>
            <linearGradient
              id={id('rim-sheen')}
              x1="256"
              y1="0"
              x2="256"
              y2="512"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.14" />
              <stop offset="50%" stopColor="#818cf8" stopOpacity="0.06" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.03" />
            </linearGradient>
          </>
        )}
        <linearGradient
          id={id('arc-top')}
          x1="86"
          y1="224"
          x2="426"
          y2="176"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#818cf8" />
          <stop offset="52%" stopColor="#6091ff" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
        <linearGradient
          id={id('arc-bottom')}
          x1="426"
          y1="288"
          x2="86"
          y2="336"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="52%" stopColor="#6091ff" />
          <stop offset="100%" stopColor="#818cf8" />
        </linearGradient>
        <linearGradient
          id={id('note-fill')}
          x1="256"
          y1="150"
          x2="256"
          y2="344"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#dbeafe" />
        </linearGradient>
      </defs>
      {variant === 'tile' && (
        <g>
          <rect width="512" height="512" rx="116" fill={`url(#${id('bg-base')})`} />
          <rect width="512" height="512" rx="116" fill={`url(#${id('bg-glow')})`} />
          <rect width="512" height="512" rx="116" fill={`url(#${id('bg-bloom-tr')})`} />
          <rect width="512" height="512" rx="116" fill={`url(#${id('bg-bloom-bl')})`} />
          <path
            d="M116 0H396A116 116 0 0 1 512 116V396A116 116 0 0 1 396 512H116A116 116 0 0 1 0 396V116A116 116 0 0 1 116 0Z M116 4H396A112 112 0 0 1 508 116V396A112 112 0 0 1 396 508H116A112 112 0 0 1 4 396V116A112 112 0 0 1 116 4Z"
            fill={`url(#${id('rim-sheen')})`}
            fillRule="evenodd"
          />
        </g>
      )}
      <g>
        <path
          d="M112.2 225.4 A15 15 0 0 1 82.9 219.2 A177 177 0 0 1 399.2 152 L406.5 148.8 Q413.3 145.9 413.2 153.2 L412.8 203.1 Q412.7 211.1 406.1 206.5 L366.2 179 Q360 174.7 367.2 172.3 L374.9 169.6 A147 147 0 0 0 112.2 225.4 Z"
          fill={`url(#${id('arc-top')})`}
        />
        <path
          d="M399.8 286.6 A15 15 0 0 1 429.1 292.8 A177 177 0 0 1 112.8 360 L105.5 363.2 Q98.7 366.1 98.8 358.8 L99.2 308.9 Q99.3 300.9 105.9 305.5 L145.8 333 Q152 337.3 144.8 339.7 L137.1 342.4 A147 147 0 0 0 399.8 286.6 Z"
          fill={`url(#${id('arc-bottom')})`}
        />
        <path
          d="M216 311.8 L216 192 Q216 178 229.7 175.2 L320.3 156.8 Q334 154 334 168 L334 291.8 L310 291.8 L310 200.9 Q310 192.9 302.2 194.5 L247.8 205.5 Q240 207.1 240 215.1 L240 311.8 Z"
          fill={variant === 'tile' ? `url(#${id('note-fill')})` : 'currentColor'}
        />
        <path
          d="M176.3 324.2 A33 25 -18 1 0 239.1 303.8 A33 25 -18 1 0 176.3 324.2 Z"
          fill={variant === 'tile' ? `url(#${id('note-fill')})` : 'currentColor'}
        />
        <path
          d="M270.3 304.2 A33 25 -18 1 0 333.1 283.8 A33 25 -18 1 0 270.3 304.2 Z"
          fill={variant === 'tile' ? `url(#${id('note-fill')})` : 'currentColor'}
        />
      </g>
    </svg>
  )
}
