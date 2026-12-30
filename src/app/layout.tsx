import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./console.css";

export const metadata: Metadata = {
  title: "Adremai · enquanto você vive, seu cofundador trabalha",
  description: "Ambiente de desenvolvimento do Adremai (versão de teste, agentes simulados).",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#121310", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full">
      <body className="min-h-full bg-paper text-ink">{children}</body>
    </html>
  );
}
