import { useEffect, useId, useRef, useState } from 'react';
import { useGame } from '../../store/game';
import { deleteSave, importFile, lastSaveId, listSaves, type SaveMeta } from '../../persistence/db';
import { Button, cx, Spinner } from '../components/kit';
import { Sheet, Icon } from '../components/shell';
import { TeamLogo } from '../components/media';
import { dateLong, seasonLabel } from '../format';
import { NewCareer } from './NewCareer';

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function Menu() {
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [mode, setMode] = useState<'menu' | 'new'>('menu');
  const [loadOpen, setLoadOpen] = useState(false);
  const loading = useGame((s) => s.loading);
  const snapshot = useGame((s) => s.world?.meta.snapshot);
  const open = useGame((s) => s.open);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    listSaves().then(setSaves).catch(() => setSaves([]));
    useGame.getState().loadWorld();
  }, []);
  const last = saves.find((s) => s.id === lastSaveId()) ?? saves[0];

  if (mode === 'new') return <NewCareer onBack={() => setMode('menu')} />;

  return (
    <div className="fixed inset-0 flex flex-col pt-safe pb-safe overflow-hidden">
      <div className="scroll flex-1 flex flex-col px-5 sm:px-8">
        <div className="my-auto w-full max-w-[500px] mx-auto py-6">
          <div className="relative overflow-hidden border-y border-divider py-8 pr-18">
            <div className="pointer-events-none absolute -right-7 top-1/2 -translate-y-1/2 opacity-20" aria-hidden="true">
              <CupMark size={170} />
            </div>
            <h1 className="relative font-display text-[clamp(52px,15vw,86px)] font-semibold tracking-tight leading-[0.95]">NHL GM</h1>
            <p className="relative text-muted text-[14px] mt-3">Симулятор генерального менеджера</p>
          </div>
          <div className="mt-5 flex flex-col gap-2.5">
            {last && (
              <button onClick={() => open(last.id)} className="press glass rounded-xl px-3 py-2.5 flex items-center gap-3 text-left">
                <TeamLogo id={last.team} size={44} />
                <div className="flex-1 min-w-0">
                  <div className="font-display uppercase tracking-wide text-[17px]">Продолжить</div>
                  <div className="text-[12.5px] text-muted truncate">{last.name} · {seasonLabel(last.season)} · {dateLong(last.date)}</div>
                </div>
                {loading ? <Spinner /> : <Icon name="play" size={18} className="accent-text" />}
              </button>
            )}
            <Button size="lg" variant={last ? "glass" : "primary"} full onClick={() => setMode('new')}>Новая карьера</Button>
            <div className="flex gap-2.5">
              {saves.length > 0 && <Button full onClick={() => setLoadOpen(true)}>Сохранения</Button>}
              <Button full onClick={() => fileRef.current?.click()}>Импорт файла</Button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const L = await importFile(f);
                  useGame.getState().setLeague(L);
                } catch (err) {
                  useGame.getState().toast((err as Error).message, 'bad');
                }
              }}
            />
          </div>
          {isIOS() && !isStandalone() && (
            <p className="text-[13px] text-muted mt-5">
              Для установки в Safari нажмите «Поделиться» <Icon name="share" size={14} className="inline" /> и выберите «На экран „Домой“».
            </p>
          )}
          <p className="mt-8 text-[12px] text-faint">
            Независимый фан-проект.{snapshot ? ' Данные на ' + snapshot.split('-').reverse().join('.') + '.' : ''}
          </p>
        </div>
      </div>

      <Sheet open={loadOpen} onClose={() => setLoadOpen(false)} title="Сохранения">
        <div className="flex flex-col gap-2">
          {saves.map((s) => (
            <div key={s.id} className="glass rounded-2xl p-3 flex items-center gap-3">
              <TeamLogo id={s.team} size={36} />
              <div className="flex-1 min-w-0" onClick={() => open(s.id)}>
                <div className="font-semibold text-[15px] truncate">{s.name}</div>
                <div className="text-[12px] text-muted">{seasonLabel(s.season)} · {dateLong(s.date)}{s.ironman ? ' · Железный человек' : ''}</div>
              </div>
              <Button size="sm" variant="primary" onClick={() => open(s.id)}>Открыть</Button>
              <button
                className={cx('press w-9 h-9 rounded-xl flex items-center justify-center text-bad')}
                onClick={async () => {
                  if (!confirm('Удалить сохранение? Это нельзя отменить.')) return;
                  await deleteSave(s.id);
                  setSaves(await listSaves());
                }}
                aria-label="Удалить"
              >
                <Icon name="close" size={18} />
              </button>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

export function CupMark({ size = 100 }: { size?: number }) {
  const gid = `cupg${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size * 1.05} viewBox="300 160 424 560" className="relative">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1c2" />
          <stop offset="0.45" stopColor="#e8c26a" />
          <stop offset="1" stopColor="#9c7425" />
        </linearGradient>
      </defs>
      <g fill={`url(#${gid})`}>
        <ellipse cx="512" cy="200" rx="150" ry="34" />
        <path d="M362 200 Q372 300 470 330 L470 360 L554 360 L554 330 Q652 300 662 200 Z" />
        <rect x="440" y="360" width="144" height="40" rx="10" />
        <rect x="410" y="404" width="204" height="70" rx="12" />
        <rect x="380" y="480" width="264" height="78" rx="12" />
        <rect x="350" y="564" width="324" height="86" rx="14" />
        <rect x="330" y="656" width="364" height="40" rx="12" />
      </g>
      <g fill="#0a1428" opacity="0.3">
        <rect x="410" y="436" width="204" height="5" />
        <rect x="380" y="516" width="264" height="5" />
        <rect x="350" y="604" width="324" height="5" />
      </g>
    </svg>
  );
}
