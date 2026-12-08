import { getInitials } from "./settingsAccount";

type Props = {
  name: string;
  avatarDataUrl: string | null;
  size?: "sm" | "lg";
};

export function UserAvatar({ name, avatarDataUrl, size = "sm" }: Props) {
  const initials = getInitials(name);

  return (
    <span
      className={`user-avatar user-avatar--${size}${avatarDataUrl ? " user-avatar--image" : ""}`}
      aria-hidden
    >
      {avatarDataUrl ? (
        <img src={avatarDataUrl} alt="" className="user-avatar__img" />
      ) : initials ? (
        <span className="user-avatar__initials">{initials}</span>
      ) : null}
    </span>
  );
}