import { getScoreBadgeTone } from "@/lib/radar";
import { cn } from "@/lib/utils";
import { SlidingNumber } from "@/components/animate-ui/primitives/texts/sliding-number";

interface ScoreBadgeProps {
  score?: number;
  title?: string;
  className?: string;
}

export function ScoreBadge({ score = 0, title, className }: ScoreBadgeProps) {
  const num = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  return (
    <div
      title={title || `Score d'adéquation : ${num}/100`}
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-[13px] font-semibold tabular-nums transition-colors",
        getScoreBadgeTone(num),
        className
      )}
    >
      <SlidingNumber number={num} />
    </div>
  );
}
