import { useState } from 'react';
import { userTeam } from '../../engine/leagues';
import { useL } from '../../store/game';
import { useNav } from '../../store/nav';
import type { News } from '../../engine/types';
import { Screen } from '../components/shell';
import { Chips, cx, Empty, Pill } from '../components/kit';
import { TeamLogo } from '../components/media';
import { dateShort } from '../format';

const KIND_LABEL: Record<News['kind'], string> = {
  trade: 'Обмен', sign: 'Контракт', injury: 'Травма', game: 'Матч', award: 'Награда',
  draft: 'Драфт', rumor: 'Слухи', owner: 'Руководство', milestone: 'Рекорд',
  fa: 'Свободные агенты', league: 'Лига', social: 'Соцсети', suspension: 'Дисквалификация',
  retire: 'Завершение карьеры', achievement: 'Достижение',
};

export function NewsItem({ n }: { n: News }) {
  const L = useL();
  const nav = useNav();
  const [open, setOpen] = useState(false);
  if (n.kind === 'social') {
    return (
      <div className="border-b border-divider py-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-surface border border-divider flex items-center justify-center text-[15px] font-semibold" >{n.author?.[0]}</div>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold truncate">{n.author} <span className="text-muted font-normal">{n.handle}</span></div>
            <div className="text-[11.5px] text-faint">{dateShort(n.date)}</div>
          </div>
          {n.team && <TeamLogo id={n.team} size={22} />}
        </div>
        <div className="text-[14.5px] mt-2 leading-snug">{n.title}</div>
        <div className="text-[12px] text-muted mt-2">{n.likes?.toLocaleString('ru-RU')} отметок «Нравится»</div>
      </div>
    );
  }
  return (
    <div
      onClick={() => (n.players?.length === 1 ? nav.push('player', { id: n.players[0] }) : n.body ? setOpen(!open) : null)}
      className={cx('border-b border-divider py-3', (n.players?.length === 1 || n.body) && 'press cursor-pointer')}
    >
      <div className="flex gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap gap-x-2 gap-y-1 items-baseline text-[12px] text-muted mb-1">
            <span className={n.important ? 'accent-text font-semibold' : undefined}>{KIND_LABEL[n.kind]}</span>
            <time dateTime={n.date}>{dateShort(n.date)}</time>
            {n.grade && <Pill>{n.grade}</Pill>}
          </div>
          <div className="text-[15px] font-medium leading-snug">{n.title}</div>
          {n.body && (open || n.important) && <div className="text-[13px] text-muted mt-1.5 whitespace-pre-line">{n.body}</div>}
        </div>
        {n.team && L.teams[n.team] && <TeamLogo id={n.team} size={24} />}
      </div>
    </div>
  );
}

export function NewsScreen() {
  const L = useL();
  const [f, setF] = useState<'all' | 'mine' | 'social' | 'trade' | 'sign'>('all');
  const list = L.news.filter((n) => (f === 'all' ? true : f === 'mine' ? n.team === userTeam(L) || (!!L.pro && !!n.players?.includes(L.pro.pid)) : f === 'trade' ? n.kind === 'trade' : f === 'sign' ? n.kind === 'sign' || n.kind === 'fa' : n.kind === 'social'));
  return (
    <Screen title="Лента" subtitle="Новости лиги и соцсети">
      <Chips value={f} onChange={setF} options={[{ v: 'all', label: 'Всё' }, { v: 'mine', label: 'Мой клуб' }, { v: 'social', label: 'Соцсети' }, { v: 'trade', label: 'Обмены' }, { v: 'sign', label: 'Контракты' }]} />
      <div className="flex flex-col gap-2 mt-3">
        {list.length ? list.slice(0, 150).map((n) => <NewsItem key={n.id} n={n} />) : <Empty title="Новостей нет" />}
      </div>
    </Screen>
  );
}
