import { Open_Sans, Work_Sans } from 'next/font/google';
import '@/styles/globals.css';

const openSans = Open_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-open-sans',
});

const workSans = Work_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-work-sans',
});

export const metadata = {
  title: 'HSF Project | Join. Connect. Grow.',
  description:
    'Human Service Forum - Professional community for human services.',
};

import Navbar from "@/components/layout/Navbar";
import AuthProvider from "@/components/auth/AuthProvider";
import MessagingDock from "@/components/messaging/MessagingDock";
import PushAccountSync from "@/components/notifications/PushAccountSync";
import TutorialHost from "@/components/tutorial/TutorialHost";
import ApplicationUpdateBanners from "@/components/applications/ApplicationUpdateBanners";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${openSans.variable} ${workSans.variable}`}>
      <body className="bg-[#F8FAFC] text-[#0F172A] antialiased">
        <AuthProvider>
          <PushAccountSync />
          <Navbar />
          <ApplicationUpdateBanners />
          {children}
          <MessagingDock />
          <TutorialHost />
        </AuthProvider>
      </body>
    </html>
  );
}
