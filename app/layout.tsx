import type { Metadata } from "next";
import "./globals.css";
import "./terminal.css";
import { TERMINAL_BOOT } from "@/hooks/use-terminal";

export const metadata: Metadata = {
  title: "AI Pulse — The state of AI, daily",
  description: "A private, local dashboard of AI compute spending, jobs by industry and the AI market.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The saved Terminal look is set on <html> before React loads, hence the hydration warning is expected there.
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{__html:TERMINAL_BOOT}}/></head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
