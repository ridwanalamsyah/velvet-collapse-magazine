import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Header } from "./Header";
import { Footer } from "./Footer";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname]);
  return null;
}

export function Layout() {
  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <ScrollToTop />
      <Header />
      {/* min-h keeps the footer below the fold while a page is still loading,
          so it doesn't jump down (CLS) once content arrives. */}
      <main id="main-content" tabIndex={-1} className="flex-1 min-h-[100svh]">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
