import React, { useMemo } from 'react';

interface RangeSliderProps {
  id?: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  bufferedValue?: number;
  valueText?: string;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  className?: string;
  trackColor?: string;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  id,
  label,
  min,
  max,
  step = 0.1,
  value,
  bufferedValue,
  valueText,
  onChange,
  onCommit,
  className = '',
  trackColor,
}) => {
  const safeMax = max > min ? max : min + 1;
  const clamped = Math.max(min, Math.min(safeMax, value));
  const bufferPct = useMemo(() => {
    if (bufferedValue === undefined || !Number.isFinite(bufferedValue)) return '0%';
    const pct = ((Math.max(min, Math.min(safeMax, bufferedValue)) - min) / (safeMax - min)) * 100;
    return `${pct.toFixed(2)}%`;
  }, [bufferedValue, min, safeMax]);

  const style = {
    '--attr-min': String(min),
    '--attr-max': String(safeMax),
    '--control-value': String(clamped),
    '--buffer-pct': bufferPct,
    ...(trackColor ? { '--slider-track-color': trackColor } : {}),
  } as React.CSSProperties;

  return (
    <input
      id={id}
      type="range"
      min={min}
      max={safeMax}
      step={step}
      value={clamped}
      aria-label={label}
      aria-valuetext={valueText}
      style={style}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
      onKeyUp={(e) => {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
          onCommit?.(Number((e.target as HTMLInputElement).value));
        }
      }}
      className={`sg-slider ${className}`}
    />
  );
};
