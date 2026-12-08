type Props = {
  linesAdded?: number;
  linesRemoved?: number;
  className?: string;
};

export function ToolLineDiff({
  linesAdded = 0,
  linesRemoved = 0,
  className = "",
}: Props) {
  const add = linesAdded > 0 ? linesAdded : 0;
  const rm = linesRemoved > 0 ? linesRemoved : 0;
  if (add === 0 && rm === 0) return null;

  return (
    <span className={`tool-line-diff${className ? ` ${className}` : ""}`}>
      {add > 0 ? (
        <span className="tool-line-diff__add">+{add}</span>
      ) : null}
      {rm > 0 ? (
        <span className="tool-line-diff__rm">-{rm}</span>
      ) : null}
    </span>
  );
}

export function showsLineDiff(
  kind: string,
  linesAdded?: number,
  linesRemoved?: number,
): boolean {
  if (kind !== "edit" && kind !== "create") return false;
  return (linesAdded ?? 0) > 0 || (linesRemoved ?? 0) > 0;
}