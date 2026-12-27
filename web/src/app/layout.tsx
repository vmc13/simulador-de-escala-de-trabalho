import type { Metadata } from "next";
import { Geist_Mono, Rethink_Sans } from "next/font/google";
import { Shell } from "@/components/shell";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const rethink = Rethink_Sans({ variable: "--font-rethink", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// O título da aba muda com a página: quem escreve é o Shell.
export const metadata: Metadata = {
  description: "Escalas de trabalho dentro da lei, para qualquer equipe",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${rethink.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TooltipProvider delay={300}><Shell>{children}</Shell></TooltipProvider>
        <Toaster richColors position="bottom-right" mobileOffset={{ bottom: 72 }} />
      </body>
    </html>
  );
}
