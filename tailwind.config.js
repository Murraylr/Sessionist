/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class', // PRD §9.8: light/dark theme (P1).
  content: ['./src/**/*.{html,tsx,ts}'],
  theme: {
    extend: {
      colors: {
        // Placeholder brand palette — refine before public listing.
        brand: {
          DEFAULT: '#2563eb',
          fg: '#ffffff',
        },
      },
    },
  },
  plugins: [],
};
