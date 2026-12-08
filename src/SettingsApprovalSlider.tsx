import {
  useCallback,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  APPROVAL_STRICTNESS_NOTCHES,
  nextNotch,
  snapApprovalStrictness,
  type ApprovalStrictnessLevel,
  type ApprovalStrictnessMeta,
} from "./approvalStrictnessLevels";

type Props = {
  value: number;
  onChange: (next: ApprovalStrictnessLevel) => void;
  ariaLabel: string;
  disabled?: boolean;
  meta: Record<ApprovalStrictnessLevel, ApprovalStrictnessMeta>;
};

export function SettingsApprovalSlider({
  value,
  onChange,
  ariaLabel,
  disabled = false,
  meta,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const level = snapApprovalStrictness(value);
  const min = APPROVAL_STRICTNESS_NOTCHES[0]!;
  const max = APPROVAL_STRICTNESS_NOTCHES[APPROVAL_STRICTNESS_NOTCHES.length - 1]!;
  const ratio = max === min ? 0 : (level - min) / (max - min);

  const valueFromPointer = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return level;
      const rect = track.getBoundingClientRect();
      const w = rect.width;
      if (w <= 0) return level;
      const x = Math.min(w, Math.max(0, clientX - rect.left));
      return snapApprovalStrictness(min + (x / w) * (max - min));
    },
    [level, max, min],
  );

  const onTrackPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.button !== 0) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onChange(valueFromPointer(e.clientX));
  };

  const onTrackPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || !draggingRef.current) return;
    onChange(valueFromPointer(e.clientX));
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChange(nextNotch(level, -1));
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChange(nextNotch(level, 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(min);
    } else if (e.key === "End") {
      e.preventDefault();
      onChange(max);
    }
  };

  const thumbSize = 32;
  const trackInset = 2;
  const trackHeight = thumbSize + trackInset * 2;
  const thumbLeft = `calc(${trackInset}px + (100% - ${trackHeight}px) * ${ratio})`;
  const fillWidth = `calc(${trackInset}px + (100% - ${trackHeight}px) * ${ratio} + ${thumbSize}px)`;

  return (
    <div className="settings-approval-slider__control">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        className={`settings-approval-slider__track${disabled ? " settings-approval-slider__track--disabled" : ""}`}
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={level}
        aria-valuetext={meta[level].title}
        aria-disabled={disabled}
        onKeyDown={onKeyDown}
        onPointerDown={onTrackPointerDown}
        onPointerMove={onTrackPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <span
          className="settings-approval-slider__fill"
          style={{ width: fillWidth }}
          aria-hidden
        />
        <span
          className="settings-approval-slider__thumb"
          style={{ left: thumbLeft }}
          aria-hidden
        />
      </div>

      <div
        className="settings-approval-slider__segments"
        role="group"
        aria-label="Approval level"
      >
        {APPROVAL_STRICTNESS_NOTCHES.map((notch) => {
          const active = notch === level;
          return (
            <button
              key={notch}
              type="button"
              className={`settings-approval-slider__segment${
                active ? " settings-approval-slider__segment--active" : ""
              }`}
              title={meta[notch].summary}
              disabled={disabled}
              onClick={() => onChange(notch)}
            >
              {meta[notch].title}
            </button>
          );
        })}
      </div>

      <p className="settings-approval-slider__active" aria-live="polite">
        <span className="settings-approval-slider__active-title">
          {meta[level].title}
        </span>
        <span className="settings-approval-slider__active-summary">
          {meta[level].summary}
        </span>
      </p>
    </div>
  );
}