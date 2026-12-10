import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        brand: {
          50: "#F7F2FF",
          100: "#EFE3FF",
          200: "#DFC8FF",
          300: "#C59BFF",
          400: "#A866FA",
          500: "#8B3FD9",
          600: "#7A35AD",
          700: "#662D91",
          800: "#522178",
          900: "#3B1559",
          950: "#1B0B2E",
        },
        gold: {
          400: "#FFD633",
          500: "#FFCC00",
          600: "#EAB308",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(27, 11, 46, 0.04), 0 8px 24px -12px rgba(102, 45, 145, 0.12)",
      },
      keyframes: {
        fadeUp: {
          "0%": { opacity: "0", transform: "translateY(14px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-16px)" },
        },
      },
      animation: {
        "fade-up": "fadeUp 0.6s cubic-bezier(0.16, 1, 0.3, 1) both",
        float: "float 10s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
