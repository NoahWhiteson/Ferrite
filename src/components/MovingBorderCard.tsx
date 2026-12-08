import { cn } from "@/lib/utils";
import { motion } from "motion/react";
import type { ReactNode } from "react";

type Props = {
  active?: boolean;
  destructive?: boolean;
  /** Green animated border for plan approval cards. */
  plan?: boolean;
  className?: string;
  innerClassName?: string;
  children: ReactNode;
};

export function MovingBorderCard({
  active = false,
  destructive = false,
  plan = false,
  className,
  innerClassName,
  children,
}: Props) {
  return (
    <div
      className={cn(
        "moving-border-card",
        active && "moving-border-card--active",
        destructive && "moving-border-card--destructive",
        plan && "moving-border-card--plan",
        className,
      )}
    >
      {active ? (
        <motion.div
          className="moving-border-card__rotor"
          aria-hidden
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 2.2, ease: "linear" }}
        />
      ) : null}
      <div className={cn("moving-border-card__inner", innerClassName)}>
        {children}
      </div>
    </div>
  );
}