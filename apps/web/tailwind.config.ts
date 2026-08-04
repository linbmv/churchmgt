import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef8f4',
          100: '#d7efe5',
          500: '#238465',
          600: '#176b52',
          700: '#125441',
          900: '#0d3028',
        },
        accent: '#d99132',
        ink: '#1f2937',
        canvas: '#f5f7f6',
      },
      fontFamily: {
        sans: [
          'Inter',
          'PingFang SC',
          'Microsoft YaHei',
          'Noto Sans CJK SC',
          'system-ui',
          'sans-serif',
        ],
      },
      fontSize: {
        standard: ['var(--font-size-standard)', { lineHeight: '1.6' }],
        large: ['var(--font-size-large)', { lineHeight: '1.6' }],
        'extra-large': ['var(--font-size-extra-large)', { lineHeight: '1.6' }],
      },
      minHeight: {
        touch: 'var(--touch-target-size)',
      },
      minWidth: {
        touch: 'var(--touch-target-size)',
      },
    },
  },
  plugins: [],
} satisfies Config;
