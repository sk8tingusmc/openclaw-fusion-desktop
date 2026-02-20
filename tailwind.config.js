/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'ubuntu-purple': '#300a24',
        'terminal-black': '#000000',
        'header-bg': '#0d1117',
        'header-border': '#21262d',
        'surface': '#161b22',
        'surface-hover': '#1c2128',
        'border-subtle': '#30363d',
        'text-primary': '#e6edf3',
        'text-secondary': '#8b949e',
        'text-muted': '#484f58',
      },
    },
  },
  plugins: [],
}
