import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SocialHub",
  description: "Planeje, agende e analise suas redes sociais",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body className="antialiased">{children}</body>
    </html>
  );
}
