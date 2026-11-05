import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "高校体测管理系统",
  description: "基于《国家学生体质健康标准（2014 年修订）》大学部分的班级体测管理工具",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F8FAFC",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
      {/* 首帧前定主题，避免刷新时闪一下 */}
      <script
        id="theme-init"
        dangerouslySetInnerHTML={{
          __html:
            "(function(){var t=null;var login=location.pathname.replace(/\\/$/,'')==='/login';try{t=localStorage.getItem('theme')}catch(e){}if(t!=='light'&&t!=='dark'&&login){t='light';try{localStorage.setItem('theme',t)}catch(e){}}document.documentElement.classList.toggle('light',t==='light')})()",
        }}
      />
{children}</body>
    </html>
  );
}
