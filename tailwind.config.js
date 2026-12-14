/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        chess: {
          dark: '#0f172a',
          panel: '#1e293b',
          accent: '#22c55e',
          danger: '#ef4444',
          warn: '#f59e0b',
          brilliant: '#a855f7',
          great: '#3b82f6',
          board: '#769656',
          boardDark: '#eeeed2'
        }
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
        sans: ['Inter', 'system-ui', 'sans-serif']
      }
    },
  },
  plugins: [],
}
