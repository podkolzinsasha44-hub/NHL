import { useEffect, useMemo, useState } from 'react';
import { useL, useGame } from '../../store/game';
import { useNav } from '../../store/nav';
import { Screen, Icon, Sheet } from '../components/shell';
import { Button, Card, cx, Meter, Pill, SectionTitle } from '../components/kit';
import { TeamLogo } from '../components/media';
import { Sparkline } from '../components/charts';
import { daysBetween } from '../../engine/util';
import { SimDock } from './SimOverlay';
import { dateLong, dateShort, dow, money, phaseLabel, recordStr, seasonLabel } from '../format';
import { nextUserGame } from '../../engine/season';
import { placeInConference, placeInDivision } from '../../engine/standings';
import { DIV_NAMES } from '../../engine/standings';
import { gameWinProb, oddsFor } from '../../engine/projection';
import { CUP_RU, userLg, userPhase } from '../../engine/leagues';
import { capSummary } from '../../engine/contracts';
import { unreadCount } from '../../engine/news';
import { assistantTips } from '../assistant';
import { NewsItem } from './News';
import { Term } from '../components/Term';
import type { Message } from '../../engine/types';
import { MessageView } from './Inbox';

export function Office() {
  const L = useL();
  const nav = useNav();
  const t = L.teams[L.user];
  const ng = nextUserGame(L);
  const ph = userPhase(L);
  const khl = userLg(L) === 'KHL';
  const odds = useMemo(() => (ph === 'regular' || ph === 'preseason' || ph === 'playoffs' ? oddsFor(L, L.user, 250) : null), [L.date, ph, L.trades.length, L.user]); // eslint-disable-line react-hooks/exhaustive-deps
  const cap = capSummary(L, L.user);
  const tips = assistantTips(L).slice(0, 3);
  const unread = L.inbox.filter((m) => !m.read).slice(0, 3);
  const [msg, setMsg] = useState<Message | null>(null);
  const lastGame = L.lastUserGame ? L.games.find((g) => g.id === L.lastUserGame && g.played) : null;
  const lastWin = lastGame && (lastGame.h === L.user ? (lastGame.hs ?? 0) > (lastGame.as ?? 0) : (lastGame.as ?? 0) > (lastGame.hs ?? 0));
  const my = odds?.[L.user];
  useEffect(() => {
    if (!my || ph !== 'regular') return;
    const h = L.oddsHist ?? [];
    const last = h[h.length - 1];
    if (!last || daysBetween(last[0], L.date) >= 7) {
      useGame.getState().act((L) => { (L.oddsHist ??= []).push([L.date, my.po, my.cup]); if (L.oddsHist.length > 40) L.oddsHist.shift(); });
    }
  }, [L.date]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Screen
      title="Офис GM"
      subtitle={dateLong(L.date)}
      className="!max-w-[760px]"
      right={
        <button onClick={() => nav.push('inbox')} className="press relative w-11 h-11 flex items-center justify-center rounded-full glass" aria-label="Входящие">
          <Icon name="mail" size={21} />
          {unreadCount(L) > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-bad text-[11px] font-semibold flex items-center justify-center">{unreadCount(L)}</span>}
        </button>
      }
    >
      <section className="flex items-center gap-3 py-4">
        <TeamLogo id={t.id} size={60} />
        <div className="min-w-0">
          <div className="text-[12px] text-muted">{phaseLabel(L)} · {seasonLabel(L.season)}</div>
          <h1 className="font-display uppercase text-[30px] leading-none mt-1 truncate">{t.short}</h1>
          <div className="text-[13px] text-muted mt-1.5">
            <span className="num text-ink text-[15px]">{recordStr(t)}</span> · {t.rec.pts} оч. · {khl ? (placeInConference(L, t.id) + '-е место на ' + (t.conf === 'W' ? 'Западе' : 'Востоке')) : (placeInDivision(L, t.id) + '-е место, ' + DIV_NAMES[t.div])}
          </div>
        </div>
      </section>

      {/* Next game */}
      {ng && (ph === 'regular' || ph === 'playoffs' || ph === 'preseason') ? (
        <NextGameCard />
      ) : (
        <PhaseCard />
      )}

      {my && (
        <section className="mt-4 border-y border-divider py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <h2 className="text-[15px] font-semibold">Прогноз сезона</h2>
            <span className="text-[11px] text-faint">250 симуляций</span>
          </div>
          <dl className="grid grid-cols-3 gap-3 mt-2">
            <div>
              <dt className="text-[12px] text-muted">Плей-офф</dt>
              <dd className="num text-[24px]">{Math.round(my.po * 100)}%</dd>
            </div>
            <div>
              <dt className="text-[12px] text-muted">{khl ? CUP_RU.KHL : 'Кубок'}</dt>
              <dd className="num text-[24px]">{Math.round(my.cup * 100)}%</dd>
            </div>
            <div>
              <dt className="text-[12px] text-muted">{ph === 'playoffs' ? 'Финал' : 'Очки'}</dt>
              <dd className="num text-[24px]">{ph === 'playoffs' ? Math.round(my.final * 100) + '%' : '≈' + Math.round(my.pts)}</dd>
            </div>
          </dl>
          {(L.oddsHist?.length ?? 0) >= 3 && (
            <div className="mt-2">
              <div className="text-[12px] text-muted mb-1">Шанс выхода в плей-офф по неделям</div>
              <Sparkline values={L.oddsHist!.slice(-14).map((x) => Math.round(x[1] * 100))} width={Math.min(330, window.innerWidth - 64)} height={38} />
            </div>
          )}
        </section>
      )}

      {/* Last game */}
      {lastGame && (
        <button className="press glass rounded-xl mt-3 w-full px-3 py-2.5 text-left" onClick={() => nav.openModal('match', { id: lastGame.id })}>
          <div className="flex justify-between gap-2 text-[12px] text-muted">
            <span>Последний матч</span>
            <span>{dateShort(lastGame.day)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <TeamLogo id={lastGame.h} size={26} />
            <div className="num text-[24px]">{lastGame.hs}<span className="text-muted mx-1">:</span>{lastGame.as}</div>
            <TeamLogo id={lastGame.a} size={26} />
            {lastGame.ot && <Pill>{lastGame.ot}</Pill>}
            <Pill className="ml-auto" color={lastWin ? '#3ddc97' : '#ff5a5f'}>{lastWin ? 'Победа' : 'Поражение'}</Pill>
          </div>
        </button>
      )}

      {/* Assistant */}
      {L.settings.assistant && tips.length > 0 && (
        <>
          <SectionTitle>Задачи клуба</SectionTitle>
          <div className="flex flex-col gap-2">
            {tips.map((tip) => (
              <Card key={tip.id} className={cx('flex gap-3 items-start', tip.level === 'bad' && 'border-bad/30', tip.level === 'warn' && 'border-warn/25')}>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[15px]">{tip.title}</div>
                  <div className="text-[13.5px] text-muted mt-0.5">{tip.text}</div>
                  {tip.action && (
                    <button className="press mt-2 text-[13.5px] font-semibold accent-text" onClick={() => nav.go(tip.action!.tab, tip.action!.route, tip.action!.params)}>
                      {tip.action.label} →
                    </button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Owner + cap */}
      <div className="grid grid-cols-2 gap-2 mt-3">
        <Card onClick={() => nav.go('more', 'career')}>
          <div className="text-[11px] uppercase tracking-wider text-muted">Владелец</div>
          <div className="num text-[24px] leading-tight">{L.owner.trust}<span className="text-[13px] text-muted">/100</span></div>
          <Meter value={L.owner.trust} className="mt-1.5" color={L.owner.trust < 30 ? '#ff5a5f' : L.owner.trust < 55 ? '#ffb547' : '#3ddc97'} />
          <div className="text-[11.5px] text-muted mt-1.5 line-clamp-2">{L.owner.goalText}</div>
          <div className="text-[11.5px] text-muted mt-1">Заполняемость: {Math.round(70 + t.fans * 0.3)}%</div>
        </Card>
        <Card onClick={() => nav.go('more', 'finance')}>
          <div className="text-[11px] uppercase tracking-wider text-muted"><Term k="cap">Под потолком</Term></div>
          <div className={cx('num text-[24px] leading-tight', cap.space < 0 && 'text-bad')}>{money(cap.space)}</div>
          <Meter value={cap.hit} max={cap.cap} className="mt-1.5" color={cap.space < 0 ? '#ff5a5f' : undefined} />
          <div className="text-[11.5px] text-muted mt-1.5">{money(cap.hit)} из {money(cap.cap, 1)} · {cap.contracts}/50 контр.</div>
        </Card>
      </div>

      {/* Inbox */}
      {unread.length > 0 && (
        <>
          <SectionTitle right={<button className="text-[13px] accent-text press" onClick={() => nav.push('inbox')}>Все</button>}>Входящие</SectionTitle>
          <Card pad={false} className="overflow-hidden">
            {unread.map((m, i) => (
              <div key={m.id} onClick={() => { m.read = true; setMsg(m); useGame.getState().touch(); }} className={cx('press px-4 py-3 flex gap-3 active:bg-white/5', i && 'border-t hairline')}>
                <div className="w-2 h-2 rounded-full accent-bg mt-2 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12px] text-muted truncate">{m.from}</div>
                  <div className="font-semibold text-[15px] truncate">{m.title}</div>
                </div>
              </div>
            ))}
          </Card>
        </>
      )}

      {/* News */}
      <SectionTitle right={<button className="text-[13px] accent-text press" onClick={() => nav.push('news')}>Лента</button>}>Новости и соцсети</SectionTitle>
      <div className="flex flex-col gap-2">
        {L.news.slice(0, 6).map((n) => <NewsItem key={n.id} n={n} />)}
      </div>
      <Sheet open={!!msg} onClose={() => setMsg(null)} title={msg?.title}>
        {msg && <MessageView m={msg} onClose={() => setMsg(null)} />}
      </Sheet>
      <SimDock />
    </Screen>
  );
}

function NextGameCard() {
  const L = useL();
  const nav = useNav();
  const g = nextUserGame(L)!;
  const home = g.h === L.user;
  const p = gameWinProb(L, g.h, g.a, !!g.series);
  const pUser = home ? p : 1 - p;
  const rival = L.rivals.some(([a, b]) => (a === g.h && b === g.a) || (a === g.a && b === g.h));
  const series = g.series ? (g.lg === 'KHL' ? L.khl?.playoffs : L.playoffs)?.series.find((s) => s.id === g.series) : null;
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[13px] text-muted">
        <span>{series ? `${g.lg === 'KHL' ? 'Кубок Гагарина' : 'Плей-офф'} · матч ${series.wHi + series.wLo + 1}` : g.special === 'classic' ? 'Winter Classic' : 'Следующий матч'}</span>
        <span>{dow(g.day)}, {dateShort(g.day)}</span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 mt-3">
        <div className="flex flex-col items-center min-w-0">
          <TeamLogo id={g.h} size={52} />
          <div className="font-display uppercase text-[14px] mt-1.5 max-w-full truncate">{L.teams[g.h].short}</div>
          <div className="text-[11.5px] text-white/60">{recordStr(L.teams[g.h])}</div>
        </div>
        <div className="flex flex-col items-center">
          <div className="font-display text-[13px] text-white/60 uppercase tracking-widest">{home ? 'дома' : 'в гостях'}</div>
          <div className="num text-[34px] leading-none mt-1">{Math.round(pUser * 100)}%</div>
          <div className="text-[11px] text-white/60 mt-0.5">шанс победы</div>
          {series && <div className="mt-1.5 num text-[14px]">{L.teams[series.hi].short} {series.wHi}–{series.wLo} {L.teams[series.lo].short}</div>}
          {rival && !series && <div className="mt-1.5"><Pill color="#ff5a5f">Дерби</Pill></div>}
        </div>
        <div className="flex flex-col items-center min-w-0">
          <TeamLogo id={g.a} size={52} />
          <div className="font-display uppercase text-[14px] mt-1.5 max-w-full truncate">{L.teams[g.a].short}</div>
          <div className="text-[11.5px] text-white/60">{recordStr(L.teams[g.a])}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-4">
        <Button size="sm" variant="primary" full onClick={() => useGame.getState().simulate('game', undefined, { watch: true })} icon={<Icon name="eye" size={16} />}>Смотреть матч</Button>
        <Button size="sm" full onClick={() => nav.go('roster')} icon={<Icon name="roster" size={16} />}>Звенья</Button>
      </div>
    </Card>
  );
}

function PhaseCard() {
  const L = useL();
  const nav = useNav();
  const khl = userLg(L) === 'KHL';
  // KHL clubs skip the NHL draft; their summer market is the same July 1 free agency.
  const ph = khl ? (L.phase === 'freeagency' ? 'freeagency' : userPhase(L) === 'preseason' ? 'preseason' : userPhase(L) === 'offseason' ? 'offseason' : userPhase(L)) : L.phase;
  let title = '', text = '', cta: { label: string; go: () => void } | null = null;
  if (khl && ph === 'preseason') {
    title = 'Предсезонка КХЛ'; text = `Регулярный чемпионат стартует ${dateLong(L.khl!.seasonStart)}.`;
  } else if (!khl && (ph === 'draft' || (ph === 'offseason' && L.date.slice(5) < '06-26' && L.draft && !L.draft.done))) {
    title = ph === 'draft' ? 'Идёт драфт' : 'Предстоящий драфт'; text = ph === 'draft' ? 'Откройте драфт, чтобы сделать выбор.' : `Драфт ${L.draft?.year} состоится 26 июня. Составьте список проспектов.`;
    cta = { label: ph === 'draft' ? 'В драфт-рум' : 'Драфт-центр', go: () => nav.go('more', ph === 'draft' ? 'draftRoom' : 'draft') };
  } else if (ph === 'freeagency') {
    title = `Свободные агенты · день ${L.fa?.day ?? 1}`; text = 'Можно предложить контракты игрокам без клуба.';
    cta = { label: 'К рынку', go: () => nav.go('market', 'market', { tab: 'fa' }) };
  } else if (ph === 'offseason') {
    title = 'Межсезонье'; text = L.date.slice(5) < '07-01' ? 'Свободные агенты выходят на рынок 1 июля.' : 'Тренировочный лагерь начнётся 1 сентября.';
    cta = { label: L.date.slice(5) < '07-01' ? 'Продления' : 'Рынок', go: () => nav.go('market', 'market', { tab: L.date.slice(5) < '07-01' ? 'ext' : 'fa' }) };
  } else if (ph === 'preseason') {
    title = 'Предсезонка'; text = `Сезон стартует ${dateLong(L.seasonStart)}.`;
  } else {
    title = 'Сезон завершён'; text = '';
  }
  return (
    <Card>
      <div className="flex-1 min-w-0">
        <div className="font-display uppercase text-[19px] tracking-wide">{title}</div>
        {text && <div className="text-[13.5px] text-muted mt-0.5">{text}</div>}
        {cta && <Button size="sm" variant="primary" className="mt-3" onClick={cta.go}>{cta.label}</Button>}
      </div>
    </Card>
  );
}
