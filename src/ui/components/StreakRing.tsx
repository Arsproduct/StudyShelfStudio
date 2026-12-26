// Daily Goal Progress Ring + Streak Flame & Freeze Shield Indicator

import { motion } from 'motion/react';
import { Check, Flame, Shield } from 'lucide-react';
import { MAX_STREAK_FREEZES } from '../../domain/gamification';

export interface StreakRingProps {
  answered: number;
  goal: number;
  completed: boolean;
  currentStreak: number;
  freezesAvailable: number;
  streakAtRisk?: boolean;
  size?: number;
}

export function StreakRing({
  answered,
  goal,
  completed,
  currentStreak,
  freezesAvailable,
  streakAtRisk = false,
  size = 112,
}: StreakRingProps) {
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(1, Math.max(0, goal > 0 ? answered / goal : 0));
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <div className="flex items-center gap-4">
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
              <span className="h-6 w-6 rounded-full bg-success/15 text-success flex items-center justify-center mb-0.5">
                <Check className="h-4 w-4 stroke-[2.6]" />
              </span>
              <span className="text-xs font-bold text-success tabular-nums">
                {answered}/{goal}
              </span>
            </>
          ) : (
            <>
              <span className="text-xl font-bold text-ink leading-none tabular-nums">
                {answered}
              </span>
              <span className="text-[11px] font-medium text-ink-muted mt-0.5 tabular-nums">
                / {goal} 問
              </span>
            </>
          )}
        </div>
      </div>

      {/* Streak & Freeze Metrics */}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums border ${
              currentStreak > 0
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                : 'bg-elevated text-ink-muted border-border'
            }`}
          >
            <Flame
              className={`h-3.5 w-3.5 shrink-0 ${
                currentStreak > 0 ? 'text-amber-500 fill-amber-500/30' : 'text-ink-subtle'
              }`}
              aria-hidden="true"
            />
            <span>{currentStreak}日連続</span>
          </span>

          {streakAtRisk && currentStreak > 0 && (
            <span className="text-[11px] font-medium text-warning">
              今日解いて継続！
            </span>
          )}
        </div>

        {/* Streak Freeze Shields */}
        <div className="flex items-center gap-1.5 text-xs text-ink-muted">
          <span className="flex items-center gap-1" aria-label={`ストリークフリーズ ${freezesAvailable}個`}>
            {Array.from({ length: MAX_STREAK_FREEZES }, (_, idx) => {
              const active = idx < freezesAvailable;
              return (
                <Shield
                  key={idx}
                  className={`h-3.5 w-3.5 ${
                    active
                      ? 'text-sky-500 fill-sky-500/20'
                      : 'text-border-strong'
                  }`}
                  aria-hidden="true"
                />
              );
            })}
          </span>
          <span className="tabular-nums">
            フリーズ {freezesAvailable}/{MAX_STREAK_FREEZES}
          </span>
        </div>

        <p className="text-xs text-ink-muted leading-snug">
          {completed
            ? '今日の目標を達成しました！'
            : `あと ${Math.max(0, goal - answered)} 問で今日のリング完成`}
        </p>
      </div>
    </div>
  );
}
