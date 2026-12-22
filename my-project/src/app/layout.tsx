import type { Metadata } from "next";
import { Besley, Public_Sans } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "@/components/theme-provider";

const titleFont = Besley({ subsets: ["latin"], variable: "--font-title" });
const textFont = Public_Sans({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-text" });

export const metadata: Metadata = {
  title: "Jazz Coach",
  description: "Your daily saxophone practice coach",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={cn("h-full", "antialiased", titleFont.variable, textFont.variable, "font-sans")}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
