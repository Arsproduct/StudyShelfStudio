// Daily Goal Progress Ring + Clean 2-Column Progress & Streak Readout

import { motion } from 'motion/react';
import { Check } from 'lucide-react';

export interface StreakRingProps {
  answered: number;
  goal: number;
  completed: boolean;
  currentStreak: number;
  /** Kept optional for call-site compatibility; no longer rendered as visual noise */
  freezesAvailable?: number;
  streakAtRisk?: boolean;
  size?: number;
}

export function StreakRing({
  answered,
  goal,
  completed,
  currentStreak,
  size = 96,
}: StreakRingProps) {
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(1, Math.max(0, goal > 0 ? answered / goal : 0));
  const strokeDashoffset = circumference * (1 - progress);
  const remaining = Math.max(0, goal - answered);

  return (
    <div className="flex items-center gap-4 sm:gap-5">
      {/* Animated SVG Ring */}
      <div
        className="relative shrink-0 flex items-center justify-center"
        style={{ width: size, height: size }}
        role="progressbar"
        aria-valuenow={answered}
        aria-valuemin={0}
        aria-valuemax={goal}
        aria-label={`今日の目標 ${answered} / ${goal}問`}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--color-border)"
            strokeWidth={strokeWidth}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={completed ? 'var(--color-success)' : 'var(--color-brand)'}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset }}
            transition={{ type: 'spring', stiffness: 90, damping: 18 }}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          {completed ? (
            <>
              <span className="h-5 w-5 rounded-full bg-success/15 text-success flex items-center justify-center mb-0.5">
                <Check className="h-3.5 w-3.5 stroke-[2.6]" aria-hidden="true" />
              </span>
              <span className="text-xs font-bold text-success tabular-nums leading-none">
                {answered}/{goal}
              </span>
            </>
          ) : (
            <>
              <span className="text-xl font-bold text-ink leading-none tabular-nums">
                {answered}
              </span>
              <span className="text-[11px] font-medium text-ink-muted mt-1 tabular-nums leading-none">
                / {goal} 問
              </span>
            </>
          )}
        </div>
      </div>

      {/* Symmetrical 2-Column Core Metrics: Today's Questions & Streak */}
      <div
        data-testid="streak-ring-metrics"
        className="min-w-0 flex-1 grid grid-cols-2 divide-x divide-border"
      >
        <div data-testid="mission-questions-col" className="pr-3 space-y-1 text-left">
          <div className="text-[11px] font-semibold text-ink-muted leading-4 whitespace-nowrap">
            今日の問題数
          </div>
          <div
            data-testid="mission-questions-value"
            className="flex items-baseline gap-1 tabular-nums whitespace-nowrap leading-none"
          >
            <span className="text-2xl font-extrabold text-ink leading-none">
              {answered}
            </span>
            <span className="text-xs font-semibold text-ink-muted">
              / {goal}問
            </span>
          </div>
          <div
            data-testid="mission-questions-sub"
            className={`text-[11px] font-semibold leading-4 whitespace-nowrap ${
              completed ? 'text-success' : 'text-ink-subtle'
            }`}
          >
            {completed ? '目標達成' : `あと ${remaining} 問`}
          </div>
        </div>

        <div data-testid="mission-streak-col" className="pl-3.5 space-y-1 text-left">
          <div className="text-[11px] font-semibold text-ink-muted leading-4 whitespace-nowrap">
            継続日数
          </div>
          <div
            data-testid="mission-streak-value"
            className="flex items-baseline tabular-nums whitespace-nowrap leading-none"
          >
            <span className="text-2xl font-extrabold text-ink leading-none">
              {currentStreak}
            </span>
            <span className="text-xs font-semibold text-ink-muted ml-0.5">日</span>
          </div>
          <div
            data-testid="mission-streak-sub"
            className="text-[11px] font-medium text-ink-subtle leading-4 whitespace-nowrap"
          >
            {currentStreak > 0 ? '継続中' : '今日から開始'}
          </div>
        </div>
      </div>
    </div>
  );
}
