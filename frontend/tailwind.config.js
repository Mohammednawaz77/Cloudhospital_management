/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          900: '#0B1F3A',
          800: '#102A4C',
          700: '#173A67',
        },
        medical: {
          50: '#EFF6FF',
          100: '#DBEAFE',
          500: '#1D6FE8',
          600: '#1558C0',
          700: '#114496',
        },
      },
    },
  },
  plugins: [],
};
