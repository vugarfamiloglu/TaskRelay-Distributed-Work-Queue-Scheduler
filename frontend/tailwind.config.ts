import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // "Mission control" palette — slate base, AMBER as primary accent.
        // Status colours track job lifecycle (queued/running/succeeded/failed/dead/cancelled).
        amber: {
          50: '#fffbeb', 100: '#fef3c7', 200: '#fde68a', 300: '#fcd34d',
          400: '#fbbf24', 500: '#f59e0b', 600: '#d97706', 700: '#b45309',
        },
      },
      fontFamily: {
        // IBM Plex — mono first; sans only for prose.
        mono: ['IBM Plex Mono', 'JetBrains Mono', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
        sans: ['IBM Plex Sans', 'Inter', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        // Smaller defaults — operator-tool density.
        xs: ['0.7rem', { lineHeight: '1rem' }],
        sm: ['0.8125rem', { lineHeight: '1.15rem' }],
        base: ['0.9rem', { lineHeight: '1.4' }],
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'slide-right': {
          '0%':   { transform: 'translateX(100%)', opacity: '0.5' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        'pulse-amber': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(245,158,11,0.7)' },
          '50%':      { boxShadow: '0 0 0 6px rgba(245,158,11,0)' },
        },
        'pulse-blue': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(59,130,246,0.7)' },
          '50%':      { boxShadow: '0 0 0 6px rgba(59,130,246,0)' },
        },
      },
      animation: {
        'fade-in':     'fade-in 0.2s ease-out both',
        'slide-right': 'slide-right 0.25s cubic-bezier(0.32, 0.72, 0.34, 1) both',
        'pulse-amber': 'pulse-amber 2s ease-out infinite',
        'pulse-blue':  'pulse-blue 1.6s ease-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
