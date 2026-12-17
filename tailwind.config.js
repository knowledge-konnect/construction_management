/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#FAF8F4',
        surface: '#FFFFFF',
        'surface-soft': '#F1EEE7',
        'surface-alt': '#F6F3ED',
        'surface-muted': '#ECE8DF',
        navy: '#1E2A32',
        primary: '#8C6B38',
        'primary-hover': '#73572D',
        'primary-fg': '#73572D',
        'primary-soft': '#F3EFE7',
        border: '#D8D2C4',
        'border-control': '#928D80',
        text: '#1E2A32',
        'text-secondary': '#5E6870',
        'text-muted': '#5E6870',
        success: '#27835D',
        warning: '#B7791F',
        danger: '#B54747',
        info: '#3F6F8F',
        slate: {
          50: '#F1EEE7', 100: '#ECE8DF', 200: '#D8D2C4', 300: '#C5BEAF',
          400: '#5E6870', 500: '#5E6870', 600: '#526069', 700: '#3D4A52',
          800: '#2C3941', 900: '#1E2A32',
        },
        emerald: { 50: '#EAF4EE', 200: '#B8D8C7', 600: '#226C4E', 700: '#226C4E' },
        amber: { 50: '#F8F0E1', 200: '#E5D0A7', 600: '#79500F', 700: '#79500F' },
        red: { 50: '#F8EDED', 200: '#E5BDBD', 400: '#B54747', 600: '#973A3A', 700: '#973A3A' },
        blue: { 50: '#EAF0F4', 200: '#C1D2DE', 600: '#3F6F8F', 700: '#345D78', 800: '#345D78' },
      },
      boxShadow: {
        soft: '0 10px 24px rgba(30, 42, 50, 0.05)',
        card: '0 8px 22px rgba(30, 42, 50, 0.06)',
        modal: '0 24px 60px rgba(23, 33, 39, 0.18)',
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'sans-serif'],
      },
      // Radius follows the two CSS variables in index.css, so one edit there restyles every card and control.
      borderRadius: {
        xl: 'var(--radius-control)',
        '2xl': 'var(--radius-card)',
      },
    },
  },
  plugins: [],
};
