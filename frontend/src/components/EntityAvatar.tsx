import { useEffect, useMemo, useState } from "react";
import { formatCompanyName, getAvatarColors, getEntityDomain, getInitials } from "@/lib/radar";
import { cn } from "@/lib/utils";
import { apiUrl } from "@/lib/api";

interface EntityAvatarProps {
  name?: string;
  company?: string;
  website?: string;
  linkedin?: string;
  linkedin_url?: string;
  photo_url?: string;
  avatar_url?: string;
  isClient?: boolean;
  className?: string;
}

export function EntityAvatar({
  name,
  company,
  website,
  linkedin,
  linkedin_url,
  photo_url,
  avatar_url,
  isClient = true,
  className,
}: EntityAvatarProps) {
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const nameStr = isClient ? formatCompanyName(name || company) : name || company || "Contact";
  const initials = getInitials(nameStr);
  const colors = getAvatarColors(nameStr);
  const domain = getEntityDomain({ website, company, name, linkedin, linkedin_url });

  const candidates = useMemo(() => {
    const list: string[] = [];
    if (!isClient && (photo_url || avatar_url)) {
      list.push((photo_url || avatar_url) as string);
    } else if (domain) {
      list.push(
        `https://unavatar.io/${encodeURIComponent(domain)}?fallback=false`,
        `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
        `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`
      );
    } else if (isClient && nameStr && !["Entreprise", "Contact", "—", "-"].includes(nameStr)) {
      list.push(apiUrl(`/api/company-logo?name=${encodeURIComponent(nameStr)}`));
      if (photo_url || avatar_url) {
        list.push((photo_url || avatar_url) as string);
      }
    }
    return list;
  }, [isClient, photo_url, avatar_url, domain, nameStr]);

  const candidatesKey = candidates.join("|");
  useEffect(() => {
    setCandidateIdx(0);
    setLoadedSrc(null);
  }, [candidatesKey]);

  const imgSrc = candidateIdx < candidates.length ? candidates[candidateIdx] : null;
  const isLoaded = Boolean(imgSrc && loadedSrc === imgSrc);

  return (
    <div
      className={cn(
        "relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden border text-xs font-semibold shadow-2xs",
        isLoaded && "p-1.5",
        isClient ? "rounded-lg" : "rounded-full",
        className
      )}
      style={
        !isLoaded
          ? { backgroundColor: colors.bg, color: colors.text, borderColor: colors.border }
          : { backgroundColor: "#ffffff" }
      }
    >
      {!isLoaded && <span>{initials}</span>}
      {imgSrc && (
        <img
          key={imgSrc}
          src={imgSrc}
          alt={nameStr}
          decoding="async"
          onLoad={(e) => {
            const w = e.currentTarget.naturalWidth;
            const isGenericGoogleGlobe = imgSrc.includes("google.com/s2/favicons") && w <= 16;
            if (w > 0 && !isGenericGoogleGlobe) {
              setLoadedSrc(imgSrc);
            } else {
              setLoadedSrc(null);
              setCandidateIdx((prev) => (prev < candidates.length ? prev + 1 : prev));
            }
          }}
          onError={() => {
            setLoadedSrc(null);
            setCandidateIdx((prev) => (prev < candidates.length ? prev + 1 : prev));
          }}
          className={cn(
            "max-h-full max-w-full rounded-xs object-contain",
            isLoaded ? "opacity-100" : "pointer-events-none absolute opacity-0"
          )}
        />
      )}
    </div>
  );
}
