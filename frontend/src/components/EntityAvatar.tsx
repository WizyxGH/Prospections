import { useState } from "react";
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

  const nameStr = isClient ? formatCompanyName(name || company) : name || company || "Contact";
  const initials = getInitials(nameStr);
  const colors = getAvatarColors(nameStr);
  const domain = getEntityDomain({ website, company, name, linkedin, linkedin_url });

  const candidates: string[] = [];
  if (!isClient && (photo_url || avatar_url)) {
    candidates.push((photo_url || avatar_url) as string);
  } else if (domain) {
    candidates.push(
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`,
      `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`,
      `https://unavatar.io/${encodeURIComponent(domain)}`
    );
  } else if (isClient && nameStr && !["Entreprise", "Contact", "—", "-"].includes(nameStr)) {
    candidates.push(apiUrl(`/api/company-logo?name=${encodeURIComponent(nameStr)}`));
  }

  const imgSrc = candidateIdx < candidates.length ? candidates[candidateIdx] : null;

  return (
    <div
      className={cn(
        "relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden border text-xs font-semibold shadow-2xs",
        imgSrc && "p-1.5",
        isClient ? "rounded-lg" : "rounded-full",
        className
      )}
      style={
        !imgSrc
          ? { backgroundColor: colors.bg, color: colors.text, borderColor: colors.border }
          : { backgroundColor: "#ffffff" }
      }
    >
      {imgSrc ? (
        <img
          key={imgSrc}
          src={imgSrc}
          alt={nameStr}
          loading="lazy"
          onError={() => setCandidateIdx((prev) => prev + 1)}
          className="max-h-full max-w-full rounded-xs object-contain"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}
