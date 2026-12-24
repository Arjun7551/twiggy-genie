import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie | Playful Food Discovery and Ordering",
  description:
    "AI food-commerce assistant with dietary awareness, live restaurant menus, and confirmed ordering.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-ivory text-forest selection:bg-saffron/30 selection:text-forest">
        {children}
      </body>
    </html>
  );
}
