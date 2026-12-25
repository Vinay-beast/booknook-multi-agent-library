/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                ink: '#28241f',
                muted: '#665f56',
                line: '#e2dcd3',
                brand: {
                    gold: '#a07830',
                    bronze: '#795416',
                    rust: '#993e21',
                    deep: '#793017',
                    paper: '#faf8f4',
                    panel: '#fff',
                    soft: '#f4efe7',
                    border: '#e2dcd3',
                }
            },
            fontFamily: {
                display: ['"Inter Variable"', 'sans-serif'],
                body: ['"Inter Variable"', 'sans-serif'],
                serif: ['"Inter Variable"', 'sans-serif'],
                sans: ['"Inter Variable"', 'sans-serif'],
            },
            animation: {
                'fade-in': 'fadeIn 0.3s ease-in-out',
            },
            keyframes: {
                fadeIn: { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
            }
        },
    },
    plugins: [],
}
