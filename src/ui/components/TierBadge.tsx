// Unified 8-Stage Tier Emblem (Unranked -> Bronze -> Silver -> Gold -> Platinum -> Diamond -> Master -> Grandmaster)

import {
  Award,
  Compass,
  Crown,
  Gem,
  Medal,
  Shield,
  Sparkles,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import type { TierName } from '../../domain/schema';
import { getTierDefinition } from '../../domain/ranking';

interface TierVisualStyle {
  icon: LucideIcon;
  containerClass: string;
  iconClass: string;
}

const TIER_STYLES: Record<TierName, TierVisualStyle> = {
  Unranked: {
    icon: Compass,
    containerClass:
      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
    iconClass: 'text-slate-500 dark:text-slate-400',
  },
  Bronze: {
    icon: Shield,
    containerClass:
      'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800/70',
    iconClass: 'text-amber-700 dark:text-amber-400',
  },
  Silver: {
    icon: Medal,
    containerClass:
      'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600',
    iconClass: 'text-slate-600 dark:text-slate-300',
  },
  Gold: {
    icon: Award,
    containerClass:
      'bg-yellow-50 text-yellow-900 border-yellow-300 dark:bg-yellow-950/50 dark:text-yellow-200 dark:border-yellow-700/70',
    iconClass: 'text-yellow-600 dark:text-yellow-400',
  },
  Platinum: {
    icon: Sparkles,
    containerClass:
      'bg-cyan-50 text-cyan-900 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-200 dark:border-cyan-700/70',
    iconClass: 'text-cyan-600 dark:text-cyan-400',
  },
  Diamond: {
    icon: Gem,
    containerClass:
      'bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-700/80',
    iconClass: 'text-blue-600 dark:text-blue-400',
  },
  Master: {
    icon: Crown,
    containerClass:
      'bg-violet-50 text-violet-900 border-violet-200 dark:bg-violet-950/60 dark:text-violet-200 dark:border-violet-700/80',
    iconClass: 'text-violet-600 dark:text-violet-400',
  },
  Grandmaster: {
    icon: Trophy,
    containerClass:
      'bg-gradient-to-r from-amber-50 via-rose-50 to-indigo-50 text-slate-900 border-amber-300 dark:from-amber-950/60 dark:via-rose-950/50 dark:to-indigo-950/60 dark:text-amber-100 dark:border-amber-600/70',
    iconClass: 'text-amber-600 dark:text-amber-300',
  },
};

export interface TierBadgeProps {
  tier: TierName;
  size?: 'sm' | 'md' | 'lg';
  showJapanese?: boolean;
  className?: string;
}

export function TierBadge({
  tier,
  size = 'md',
  showJapanese = false,
  className = '',
}: TierBadgeProps) {
  const style = TIER_STYLES[tier];
  const Icon = style.icon;
  const def = getTierDefinition(tier);

  const sizeClass =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] gap-1'
      : size === 'lg'
        ? 'px-3.5 py-1.5 text-sm gap-2'
        : 'px-2.5 py-1 text-xs gap-1.5';

  const iconSizeClass =
    size === 'sm' ? 'h-3 w-3' : size === 'lg' ? 'h-4.5 w-4.5' : 'h-3.5 w-3.5';

  const displayLabel = tier === 'Unranked' ? def.labelJa : tier;
  const shouldShowJapanese = showJapanese && tier !== 'Unranked';

  return (
    <span
      className={`inline-flex items-center font-semibold rounded-full border tracking-tight whitespace-nowrap ${style.containerClass} ${sizeClass} ${className}`}
    >
      <Icon className={`${iconSizeClass} shrink-0 ${style.iconClass}`} aria-hidden="true" />
      <span>{displayLabel}</span>
      {shouldShowJapanese && (
        <span className="opacity-75 font-medium text-[0.88em]">（{def.labelJa}）</span>
      )}
    </span>
  );
}
