/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        hand: ['"Patrick Hand"', '"Noto Sans Devanagari"', 'cursive'],
        marker: ['"Caveat"', '"Patrick Hand"', 'cursive'],
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
        deva: ['"Noto Sans Devanagari"', '"Plus Jakarta Sans"', 'sans-serif'],
      },
      colors: {
        paper: '#f3f2ea',
        note: '#fffef9',
        ink: '#1d1f21',
        muted: '#5c6066',
        highlight: '#f7d84a',
        mint: {
          DEFAULT: '#c9f0d8',
          deep: '#157f3d',
          soft: '#e8faef',
        },
        coral: {
          DEFAULT: '#fbd2d0',
          deep: '#cf2f25',
          soft: '#fef0ef',
        },
        sky: {
          DEFAULT: '#d0e6fc',
          deep: '#1c5ea8',
        },
        peach: {
          DEFAULT: '#fde0c5',
          deep: '#bd5709',
        },
        lavender: {
          DEFAULT: '#e3d8fb',
          deep: '#6138b8',
        },
      },
      boxShadow: {
        ink: '3px 3px 0px #1d1f21',
        'ink-sm': '2px 2px 0px #1d1f21',
        'ink-lg': '5px 5px 0px #1d1f21',
        paper: '0 6px 20px rgba(29, 31, 33, 0.08)',
      },
    },
  },
  plugins: [],
};
