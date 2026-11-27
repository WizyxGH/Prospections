import { useState } from "react";
import { formatCompanyName, getAvatarColors, getEntityDomain, getInitials } from "@/lib/radar";
import { cn } from "@/lib/utils";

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
  const [imgError, setImgError] = useState(false);

  const nameStr = isClient ? formatCompanyName(name || company) : name || company || "Contact";
  const initials = getInitials(nameStr);
  const colors = getAvatarColors(nameStr);
  const domain = getEntityDomain({ website, company, name, linkedin, linkedin_url });

  const imgSrc =
    !isClient && (photo_url || avatar_url)
      ? photo_url || avatar_url
      : domain
        ? `https://unavatar.io/${encodeURIComponent(domain)}?fallback=https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}%26sz=64`
        : null;

  return (
    <div
      className={cn(
        "relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden border text-xs font-semibold shadow-2xs",
        isClient ? "rounded-lg" : "rounded-full",
        className
      )}
      style={
        !imgSrc || imgError
          ? { backgroundColor: colors.bg, color: colors.text, borderColor: colors.border }
          : { backgroundColor: "#ffffff" }
      }
    >
      {imgSrc && !imgError ? (
        <img
          src={imgSrc}
          alt={nameStr}
          loading="lazy"
          onError={() => setImgError(true)}
          className="h-full w-full object-contain p-1"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}
