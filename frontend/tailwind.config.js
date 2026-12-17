/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Phase 5 palette (Option A "Clinical Teal", owner-approved
        // 2026-12-10) — APP UI ONLY. Frozen print sheets hard-code
        // #1e3a5f/#24527f/slate and use none of these tokens, so
        // redefining them cannot restyle printed output (snapshots gate).
        // `navy` keeps its name for the 12 existing usages; values are the
        // deep-teal sidebar ramp (900 = sidebar #0A2E2A).
        navy: {
          900: '#0A2E2A',
          800: '#0D3B35',
          700: '#125046',
        },
        medical: {
          50: '#EFFAF7',
          100: '#D7F2EB',
          200: '#B2E4DA',
          300: '#7FD1C3',
          400: '#42B3A2',
          500: '#17937F',
          600: '#0F766E',
          700: '#0C5F58',
          800: '#0A4A44',
          900: '#07332E',
        },
      },
    },
  },
  plugins: [],
};
