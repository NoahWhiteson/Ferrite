import { useCallback, useState, type ReactElement, type ReactNode } from "react";
import {
  Dropdown,
  type DropdownAlign,
  type DropdownPlacement,
  type DropdownTriggerProps,
} from "./Dropdown";

export type DropdownMenuTriggerProps = DropdownTriggerProps & {
  close: () => void;
};

type Props = {
  trigger: (props: DropdownMenuTriggerProps) => ReactElement;
  children: ReactNode;
  menuAriaLabel?: string;
  placement?: DropdownPlacement;
  align?: DropdownAlign;
  portal?: boolean;
  portalMatchAnchorWidth?: boolean;
  className?: string;
  menuClassName?: string;
};

export function DropdownMenu({
  trigger,
  children,
  menuAriaLabel,
  placement = "bottom",
  align = "start",
  portal = false,
  portalMatchAnchorWidth = false,
  className,
  menuClassName = "dropdown-context-menu",
}: Props) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <Dropdown
      className={className}
      menuClassName={menuClassName}
      placement={placement}
      align={align}
      portal={portal}
      portalMatchAnchorWidth={portalMatchAnchorWidth}
      open={open}
      onOpenChange={setOpen}
      trigger={(props) => trigger({ ...props, close })}
    >
      <ul
        role="menu"
        aria-label={menuAriaLabel}
        className="dropdown-menu-list"
        onClick={close}
      >
        {children}
      </ul>
    </Dropdown>
  );
}