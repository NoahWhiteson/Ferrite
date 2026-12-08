import { cn } from "@/lib/utils";
import tabFollowUpIcon from "./assets/tab-follow-up.png";

type Props = {
  className?: string;
};

export function TabKeycap({ className }: Props) {
  return (
    <img
      src={tabFollowUpIcon}
      alt=""
      className={cn("tab-follow-up-icon", className)}
      aria-hidden
      draggable={false}
    />
  );
}