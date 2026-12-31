import "./globals.css";
import { Cormorant_Garamond, Montserrat } from "next/font/google";
import { CartProvider } from "./CartContext";
import Script from "next/script";
import ToastContainer from "./components/Toast";
import WhatsAppFloat from "./components/WhatsAppFloat";

// Site fonts. globals.css decides where each one is used.
const bodyFont = Montserrat({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

// Don't list separate weights here: the build fails on the file links Google returns for them.
const headingFont = Cormorant_Garamond({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

export const metadata = {
  title: "SoulSeam Official",
  description: "Premium fashion with a positive impact.",
  icons: {
    icon: "/logo3.jpg",
  },
};

export default function RootLayout({ children }) {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": "SoulSeam Official",
    "url": "https://www.soulseamofficial.com",
    "logo": "https://www.soulseamofficial.com/logo3.jpg",
  };

  return (
    <html
      lang="en"
      className={`${bodyFont.variable} ${headingFont.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(structuredData),
          }}
        />
      </head>
      <body suppressHydrationWarning>
        
        {/* Razorpay Script */}
        <Script
          src="https://checkout.razorpay.com/v1/checkout.js"
          strategy="afterInteractive"
        />

        <CartProvider>
          {children}
          <ToastContainer />
          <WhatsAppFloat />
        </CartProvider>

      </body>
    </html>
  );
}
