import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Archive, Compass, Filter, Inbox, Search, Settings, Star } from "lucide-react";
import { SlidingNumber } from "@/components/animate-ui/primitives/texts/sliding-number";
import { cn } from "@/lib/utils";
import type { MainView } from "@/types";

interface NavbarProps {
  activeView: MainView;
  onSelectView: (view: MainView) => void;
  totalFavs: number;
}

export function Navbar({ activeView, onSelectView, totalFavs }: NavbarProps) {
  const [mobileMeta, setMobileMeta] = useState({ count: 0, open: false, searchOpen: false, archive: false });
  useEffect(() => {
    const onMeta = (e: Event) => {
      const det = (e as CustomEvent<{ count?: number; open?: boolean; searchOpen?: boolean; archive?: boolean }>).detail;
      if (det) {
        setMobileMeta({
          count: det.count || 0,
          open: Boolean(det.open),
          searchOpen: Boolean(det.searchOpen),
          archive: Boolean(det.archive),
        });
      }
    };
    window.addEventListener("mobile-filter-state", onMeta);
    return () => window.removeEventListener("mobile-filter-state", onMeta);
  }, []);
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
          <button
            type="button"
            id="brand-btn-search"
            onClick={() => onSelectView("search")}
            className="flex items-center gap-2.5 rounded-lg font-semibold tracking-tight text-foreground transition-opacity hover:opacity-80 cursor-pointer"
            title="Retour à la recherche"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Compass className="h-4 w-4" />
            </span>
            <span className="text-base">Prospections</span>
          </button>

          <nav className="hidden items-center gap-1 rounded-xl bg-muted/70 p-1 md:flex">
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

          <button
            type="button"
            id="mnav-settings"
            title="Paramètres"
            aria-label="Paramètres"
            onClick={() => onSelectView("settings")}
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-full transition-colors md:hidden",
              isSettingsActive ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Mobile Floating Bottom Navbar (Style Beeper : [Filtres] [Inbox | Archive | Favoris] [Recherche]) */}
      <div
        aria-label="Navigation mobile"
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 md:hidden"
      >
        <button
          type="button"
          id="mnav-filters"
          title="Filtres"
          aria-label="Filtres"
          onClick={() => {
            onSelectView("search");
            window.dispatchEvent(new CustomEvent("open-mobile-filters"));
          }}
          className={cn(
            "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border/80 bg-background/90 shadow-lg backdrop-blur-xl transition-colors",
            activeView === "search" && mobileMeta.open
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Filter className="h-4 w-4" />
          {mobileMeta.count > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground tabular-nums shadow-xs">
              {mobileMeta.count}
            </span>
          )}
        </button>

        <nav className="flex items-center gap-1 rounded-full border border-border/80 bg-background/90 p-1 shadow-lg backdrop-blur-xl">
          <button
            type="button"
            id="mnav-inbox"
            title="Boîte de réception (Annonces)"
            aria-label="Boîte de réception"
            onClick={() => {
              onSelectView("search");
              window.dispatchEvent(new CustomEvent("set-mobile-view", { detail: { mode: "inbox" } }));
            }}
            className={cn(
              "relative flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors",
              activeView === "search" && !mobileMeta.archive ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {activeView === "search" && !mobileMeta.archive && (
              <motion.span
                layoutId="mobile-nav-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full bg-primary shadow-sm"
              />
            )}
            <Inbox className="relative z-10 h-4 w-4" />
          </button>

          <button
            type="button"
            id="mnav-archive"
            title="Annonces écartées / archivées"
            aria-label="Archives"
            onClick={() => {
              onSelectView("search");
              window.dispatchEvent(new CustomEvent("set-mobile-view", { detail: { mode: "archive" } }));
            }}
            className={cn(
              "relative flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors",
              activeView === "search" && mobileMeta.archive ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {activeView === "search" && mobileMeta.archive && (
              <motion.span
                layoutId="mobile-nav-pill"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-full bg-primary shadow-sm"
              />
            )}
            <Archive className="relative z-10 h-4 w-4" />
          </button>

          <button
            type="button"
            id="mnav-favs"
            title="Favoris"
            aria-label="Favoris"
            onClick={() => onSelectView("favs")}
            className={cn(
              "relative flex h-9 items-center gap-1 rounded-full px-3.5 text-xs font-medium transition-colors",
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
            <span className="relative z-10 flex items-center gap-1">
              <Star className="h-4 w-4" />
              {totalFavs > 0 && (
                <span
                  className={cn(
                    "rounded-full px-1 py-0.5 text-[10px] font-semibold tabular-nums",
                    activeView === "favs" ? "bg-white/20 text-white" : "bg-muted text-foreground"
                  )}
                >
                  {totalFavs}
                </span>
              )}
            </span>
          </button>
        </nav>

        <button
          type="button"
          id="mnav-search"
          title="Rechercher"
          aria-label="Rechercher"
          onClick={() => {
            onSelectView("search");
            window.dispatchEvent(new CustomEvent("focus-mobile-search"));
          }}
          className={cn(
            "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border/80 bg-background/90 shadow-lg backdrop-blur-xl transition-colors",
            activeView === "search" && mobileMeta.searchOpen
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Search className="h-4 w-4" />
        </button>
      </div>
    </>
  );
}
