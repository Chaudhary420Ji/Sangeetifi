import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/audioEngine';

interface AudioVisualizerProps {
  isPlaying: boolean;
  barCount?: number;
  height?: number;
  className?: string;
}

/**
 * 60fps GPU-composited audio-reactive frequency bars powered by AnalyserNode.
 * Gracefully shows a subtle ambient wave when the Web Audio graph isn't active yet.
 */
export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  isPlaying,
  barCount = 28,
  height = 28,
  className = '',
}) => {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const phaseRef = useRef(0);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      phaseRef.current += 0.08;
      const levels = isPlaying ? audioEngine.getFrequencyBars(barCount) : [];
      const hasSignal = levels.some((v) => v > 0.02);

      for (let i = 0; i < barCount; i += 1) {
        const el = barRefs.current[i];
        if (!el) continue;

        let val = 0.12;
        if (isPlaying) {
          if (hasSignal) {
            val = 0.12 + levels[i] * 0.88;
          } else {
            // Subtle organic fallback pulse while stream ramps up
            val = 0.18 + Math.abs(Math.sin(phaseRef.current + i * 0.45)) * 0.56;
          }
        }
        el.style.transform = `scaleY(${val.toFixed(3)})`;
      }

      if (isPlaying) {
        rafId = requestAnimationFrame(tick);
      }
    };

    tick();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, barCount]);

  return (
    <div
      aria-hidden="true"
      className={`flex items-end justify-center gap-[3px] ${className}`}
      style={{ height }}
    >
      {Array.from({ length: barCount }).map((_, idx) => (
        <span
          key={idx}
          ref={(el) => {
            barRefs.current[idx] = el;
          }}
          className="h-full flex-1 rounded-full bg-gradient-to-t from-[#F59E0B] via-[#FACC15] to-[#FFE047] opacity-85"
          style={{
            transform: 'scaleY(0.14)',
            transformOrigin: 'bottom',
            willChange: 'transform',
            maxWidth: '4px',
          }}
        />
      ))}
    </div>
  );
};
