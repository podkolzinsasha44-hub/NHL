import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { useEffect, useId, useState } from 'react';
import type { League, Player, Team } from '../../engine/types';
import { ATTR_SHORT, flag, moneyOf, POS_RU, tierOf, TIER_RU, TRAIT_RU, type Tier } from '../format';
import { TeamLogo } from './media';

const RARITY_COLOR: Record<Tier, string> = {
  base: '#aab4c3',
  bronze: '#d8a583',
  silver: '#c4d2e3',
  gold: '#edca77',
  elite: '#e7aa68',
  epic: '#bea6db',
  legend: '#93cadb',
  mythic: '#e7d4a0',
};

/** NHL headshots are transparent cut-outs (head to chest); other photos are framed portraits. */
const isCutout = (src: string) => /assets\.nhle\.com\/mugs/.test(src);
const CUT_FADE = 'linear-gradient(180deg, #000 74%, transparent 100%)';

/** Tilt from the finger, and on iPhone from the gyroscope once the player allows motion access. */
function useTilt(interactive: boolean) {
  const mx = useMotionValue(0), my = useMotionValue(0);
  const [gyro, setGyro] = useState(false);
  useEffect(() => {
    if (!gyro) return;
    const on = (e: DeviceOrientationEvent) => {
      mx.set(Math.max(-1, Math.min(1, (e.gamma ?? 0) / 25)));
      my.set(Math.max(-1, Math.min(1, ((e.beta ?? 45) - 45) / 25)));
    };
    window.addEventListener('deviceorientation', on);
    return () => window.removeEventListener('deviceorientation', on);
  }, [gyro, mx, my]);
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive || gyro) return;
    const b = e.currentTarget.getBoundingClientRect();
    mx.set(((e.clientX - b.left) / b.width) * 2 - 1);
    my.set(((e.clientY - b.top) / b.height) * 2 - 1);
  };
  const reset = () => { if (!gyro) { mx.set(0); my.set(0); } };
  const enableGyro = async () => {
    if (!interactive || gyro || typeof DeviceOrientationEvent === 'undefined') return;
    const req = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    try {
      if (typeof req === 'function') { if ((await req()) === 'granted') setGyro(true); }
      else setGyro(true);
    } catch { /* motion access denied: finger tilt still works */ }
  };
  return { mx, my, onMove, reset, enableGyro };
}

export function PlayerCard({ p, L, width = 260, interactive = true }: { p: Player; L: League; width?: number; interactive?: boolean }) {
  const t = p.team ? L.teams[p.team] : null;
  const tier = tierOf(p.ovr);
  const color = RARITY_COLOR[tier];
  const { mx, my, onMove, reset, enableGyro } = useTilt(interactive);
  const rx = useSpring(useTransform(my, [-1, 1], [4, -4]), { stiffness: 190, damping: 24 });
  const ry = useSpring(useTransform(mx, [-1, 1], [-5, 5]), { stiffness: 190, damping: 24 });
  const attrs = p.pos === 'G' ? ['po', 'rf', 'rb', 'cs', 'mn', 'pk'] : ['sk', 'sh', 'pa', 'ha', 'oi', 'di'];
  const ratings = p.r as unknown as Record<string, number>;
  const playerMonth = p.awards.some((award) => award.startsWith('potm:') && monthsAgo(award.slice(5), L.date) <= 1);

  return (
    <div className="mx-auto max-w-full" style={{ width, perspective: 900 }} onPointerMove={onMove} onPointerLeave={reset} onPointerUp={reset} onClick={enableGyro}>
      <motion.article style={{ rotateX: rx, rotateY: ry, borderTopColor: color }} className="overflow-hidden rounded-xl border border-divider border-t-[3px] bg-surface">
        <div className="relative min-h-[145px] aspect-[1.54] overflow-hidden" style={{ backgroundColor: 'color-mix(in oklab, ' + (t?.primary ?? '#304669') + ' 38%, #1a2331)' }}>
          <div className="absolute inset-y-0 right-0 w-4/5"><CardPhoto p={p} t={t} /></div>
          <div className="absolute left-3 top-3 flex flex-col items-start">
            <div className="num text-[42px] leading-none" style={{ color }}>{p.ovr}</div>
            <div className="text-[13px] text-ink mt-1.5">{POS_RU[p.pos]} · {flag(p.ctry)}</div>
            {t && <TeamLogo id={t.id} size={29} className="mt-2" />}
          </div>
          {p.num != null && <span className="num absolute right-3 top-2 text-[19px] text-ink/75">#{p.num}</span>}
        </div>
        <div className="px-3 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-display text-[22px] leading-none">{p.fn} {p.ln}</span>
            <span className="mt-0.5 text-[11px] text-right" style={{ color }}>{TIER_RU[tier]}</span>
          </div>
          {playerMonth && <p className="text-[11px] text-gold mt-1.5">Игрок месяца</p>}
          {p.tr.length > 0 && <p className="text-[11px] text-muted mt-1.5">{p.tr.slice(0, 3).map((trait) => TRAIT_RU[trait]?.name).filter(Boolean).join(' · ')}</p>}
          <dl className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1 border-y border-divider py-2 text-[11px] text-muted">
            {attrs.map((attr) => (
              <div key={attr} className="flex items-baseline justify-between gap-1">
                <dt>{ATTR_SHORT[attr]}</dt><dd className="num text-[15px] leading-none text-ink">{ratings[attr]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[11px] text-muted">{p.c ? moneyOf(L, p.team, p.c.aav) + ' до ' + (p.c.last + 1) : 'Без контракта'}</p>
        </div>
      </motion.article>
    </div>
  );
}

/** Player photo inside the card: cut-out, framed portrait, or a jersey bust when there is no photo. */
function CardPhoto({ p, t }: { p: Player; t: Team | null }) {
  const [err, setErr] = useState(false);
  if (!p.img || err) return <JerseyBust p={p} t={t} />;
  if (isCutout(p.img)) {
    return (
      <img
        src={p.img}
        alt=""
        draggable={false}
        onError={() => setErr(true)}
        className="absolute inset-0 w-full h-full object-contain object-bottom"
        style={{ maskImage: CUT_FADE, WebkitMaskImage: CUT_FADE }}
      />
    );
  }
  const mask = 'linear-gradient(180deg, #000 58%, transparent 97%), linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%)';
  return (
    <img
      src={p.img}
      alt=""
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setErr(true)}
      className="absolute inset-0 w-full h-full object-cover object-top"
      style={{ maskImage: mask, WebkitMaskImage: mask, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' }}
    />
  );
}

/** No photo: a player bust in the club's jersey with his number. */
function JerseyBust({ p, t }: { p: Player; t: Team | null }) {
  const c1 = t?.primary ?? '#2b3a55', c2 = t?.secondary ?? '#ffffff', c3 = t?.accent ?? '#7fd3ff';
  const id = `jb${p.id}${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 200 200" className="absolute inset-0 w-full h-full" preserveAspectRatio="xMidYMax meet">
      <defs>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a4254" />
          <stop offset="1" stopColor="#1b2130" />
        </linearGradient>
        <linearGradient id={`${id}j`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="1" stopColor={`color-mix(in oklab, ${c1} 60%, #000)`} />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="66" rx="30" ry="35" fill={`url(#${id}h)`} />
      <path d="M86 96 L114 96 L116 116 L84 116 Z" fill="#1b2130" />
      <path d="M22 200 C24 150 44 124 80 114 L100 126 L120 114 C156 124 176 150 178 200 Z" fill={`url(#${id}j)`} />
      <path d="M80 114 L100 126 L120 114 L124 120 L100 136 L76 120 Z" fill={c2} opacity="0.85" />
      <path d="M30 162 C60 150 140 150 170 162 L170 172 C140 160 60 160 30 172 Z" fill={c2} opacity="0.55" />
      <path d="M30 172 C60 160 140 160 170 172 L170 176 C140 165 60 165 30 176 Z" fill={c3} opacity="0.7" />
      {p.num != null && (
        <text x="100" y="184" textAnchor="middle" fontSize="34" fontFamily="Oswald Variable, Oswald, sans-serif" fontWeight="700" fill={c2} fillOpacity="0.9">{p.num}</text>
      )}
    </svg>
  );
}

function monthsAgo(ym: string, date: string) {
  const [y, m] = ym.split('-').map(Number);
  const [y2, m2] = date.slice(0, 7).split('-').map(Number);
  return (y2 - y) * 12 + (m2 - m);
}

export function MiniCard({ p, L, onClick }: { p: Player; L: League; onClick?: () => void }) {
  const t = p.team ? L.teams[p.team] : null;
  const tier = tierOf(p.ovr);
  const Tile = onClick ? 'button' : 'div';
  return (
    <Tile onClick={onClick} className="press relative w-full overflow-hidden rounded-xl border border-divider border-t-2 text-left" style={{ borderTopColor: RARITY_COLOR[tier] }}>
      <div className="relative aspect-square bg-surface">
        <div className="absolute inset-y-0 right-0 w-[86%]"><CardPhoto p={p} t={t} /></div>
        <span className="num absolute left-2 top-1 text-[21px] text-ink" style={{ color: RARITY_COLOR[tier] }}>{p.ovr}</span>
      </div>
      <div className="px-2 py-1.5 bg-bg">
        <div className="text-[10px] text-muted truncate">{POS_RU[p.pos]} · {TIER_RU[tier]}</div>
        <div className="font-display text-[14px] truncate">{p.ln}</div>
      </div>
    </Tile>
  );
}

export function RinkToken({ p, L, w = 64 }: { p: Player; L: League; w?: number }) {
  const t = p.team ? L.teams[p.team] : null;
  const color = RARITY_COLOR[tierOf(p.ovr)];
  return (
    <div className="relative overflow-hidden rounded-xl border bg-surface" style={{ width: w, height: w * 1.32, borderColor: color }}>
      <div className="absolute inset-x-0 top-[12%] bottom-[21%]"><CardPhoto p={p} t={t} /></div>
      <span className="absolute left-1 top-0.5 num leading-none" style={{ color, fontSize: w * 0.28 }}>{p.ovr}</span>
      <div className="absolute inset-x-0 bottom-0 bg-bg px-0.5 py-0.5 text-center font-display text-ink truncate leading-tight" style={{ fontSize: Math.max(11, w * 0.18) }}>{p.ln}</div>
    </div>
  );
}
