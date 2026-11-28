import { motion } from "motion/react";
import { Compass, Search, Settings, Star } from "lucide-react";
import { SlidingNumber } from "@/components/animate-ui/primitives/texts/sliding-number";
import { cn } from "@/lib/utils";
import type { MainView } from "@/types";

interface NavbarProps {
  activeView: MainView;
  onSelectView: (view: MainView) => void;
  totalFavs: number;
}

export function Navbar({ activeView, onSelectView, totalFavs }: NavbarProps) {
  const isSettingsActive =
    activeView === "settings" ||
    activeView === "profile" ||
    activeView === "alerts" ||
    activeView === "notifications";
  return (
    <>
      {/* Desktop Top Header */}
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5 font-semibold tracking-tight text-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Compass className="h-4 w-4" />
            </span>
            <span className="text-base">Prospections</span>
          </div>

          <nav className="hidden items-center gap-1 rounded-xl bg-muted/70 p-1 md:flex">
            <button
              type="button"
              id="tab-btn-search"
              onClick={() => onSelectView("search")}
              className={cn(
                "relative flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
                activeView === "search" ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {activeView === "search" && (
                <motion.span
                  layoutId="desktop-nav-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-lg bg-background shadow-xs border border-border/60"
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Search className="h-3.5 w-3.5" />
                Recherche
              </span>
            </button>

            <button
              type="button"
              id="tab-btn-favs"
              onClick={() => onSelectView("favs")}
              className={cn(
                "relative flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors",
                activeView === "favs" ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {activeView === "favs" && (
                <motion.span
                  layoutId="desktop-nav-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-lg bg-background shadow-xs border border-border/60"
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                <span>Favoris</span>
                <span
                  id="b-total-favs"
                  className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary tabular-nums"
                >
                  <SlidingNumber number={totalFavs} />
                </span>
              </span>
            </button>

            <button
              type="button"
              id="tab-btn-settings"
              title="Paramètres"
              aria-label="Paramètres"
              onClick={() => onSelectView("settings")}
              className={cn(
                "relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors",
                isSettingsActive ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {isSettingsActive && (
                <motion.span
                  layoutId="desktop-nav-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-lg bg-background shadow-xs border border-border/60"
                />
              )}
              <Settings className="relative z-10 h-4 w-4" />
            </button>
          </nav>
        </div>
      </header>

      {/* Mobile Floating Bottom Navbar (Style Beeper) */}
      <nav
        aria-label="Navigation mobile"
        className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border/80 bg-background/85 p-1.5 shadow-lg backdrop-blur-xl md:hidden"
      >
        <button
          type="button"
          id="mnav-search"
          onClick={() => onSelectView("search")}
          className={cn(
            "relative flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium transition-colors",
            activeView === "search" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {activeView === "search" && (
            <motion.span
              layoutId="mobile-nav-pill"
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="absolute inset-0 rounded-full bg-primary shadow-sm"
            />
          )}
          <span className="relative z-10 flex items-center gap-1.5">
            <Search className="h-4 w-4" />
            <span>Recherche</span>
          </span>
        </button>

        <button
          type="button"
          id="mnav-favs"
          onClick={() => onSelectView("favs")}
          className={cn(
            "relative flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium transition-colors",
            activeView === "favs" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {activeView === "favs" && (
            <motion.span
              layoutId="mobile-nav-pill"
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="absolute inset-0 rounded-full bg-primary shadow-sm"
            />
          )}
          <span className="relative z-10 flex items-center gap-1.5">
            <Star className="h-4 w-4" />
            <span>Favoris</span>
            {totalFavs > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                  activeView === "favs" ? "bg-white/20 text-white" : "bg-muted text-foreground"
                )}
              >
                {totalFavs}
              </span>
            )}
          </span>
        </button>

        <button
          type="button"
          id="mnav-settings"
          title="Paramètres"
          aria-label="Paramètres"
          onClick={() => onSelectView("settings")}
          className={cn(
            "relative flex h-9 w-9 items-center justify-center rounded-full transition-colors",
            isSettingsActive ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {isSettingsActive && (
            <motion.span
              layoutId="mobile-nav-pill"
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className="absolute inset-0 rounded-full bg-primary shadow-sm"
            />
          )}
          <Settings className="relative z-10 h-4 w-4" />
        </button>
      </nav>
    </>
  );
}
