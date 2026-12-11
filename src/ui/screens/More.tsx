import { useL } from '../../store/game';
import { useNav } from '../../store/nav';
import { Chevron, SectionTitle } from '../components/kit';
import { Screen } from '../components/shell';
import { achievementsFor } from '../../engine/achievements';
import { isGM, isNhlGM, proPlayer } from '../../engine/leagues';
import type { League } from '../../engine/types';

type Show = 'all' | 'gm' | 'nhl' | 'pro';
const TILES: { route: string; title: string; sub: (L: League) => string; show?: Show }[] = [
  { route: 'draft', title: 'Драфт', sub: (L) => (L.draft && !L.draft.done ? `Драфт ${L.draft.year}` : `Драфт ${L.season + 1}`), show: 'nhl' },
  { route: 'intl', title: 'Сборные', sub: (L) => L.intl?.current?.name ?? 'ЧМ и Олимпиада' },
  { route: 'finance', title: 'Финансы', sub: () => 'Зарплаты и потолок', show: 'gm' },
  { route: 'staff', title: 'Штаб', sub: (L) => `Тренер ${L.teams[L.user].coach.name.split(' ').slice(-1)[0]}`, show: 'gm' },
  { route: 'career', title: 'Карьера', sub: (L) => (isGM(L) ? `Доверие ${L.owner.trust}/100` : `${L.pro?.log.length ?? 0} сез. · рейтинг ${proPlayer(L)?.ovr ?? '—'}`) },
  { route: 'history', title: 'История', sub: (L) => `${L.history.length} сез.` },
  { route: 'achievements', title: 'Достижения', sub: (L) => { const a = achievementsFor(L); return `${a.filter((x) => L.achievements[x.id]).length}/${a.length}`; } },
  { route: 'album', title: 'Альбом', sub: (L) => `${L.album.length} карточек`, show: 'gm' },
  { route: 'compare', title: 'Сравнение', sub: () => 'Сравнить показатели' },
  { route: 'watch', title: 'Избранное', sub: (L) => `${L.watch.length} игроков` },
  { route: 'search', title: 'Поиск игроков', sub: (L) => `${Object.keys(L.players).length} в базе` },
  { route: 'glossary', title: 'Словарь', sub: () => 'Термины и правила' },
  { route: 'settings', title: 'Настройки', sub: () => 'Сохранения, звук, режимы' },
];

const GROUPS = [
  { title: 'Клуб и лига', routes: ['draft', 'intl', 'finance', 'staff', 'career'] },
  { title: 'Игроки', routes: ['search', 'compare', 'watch'] },
  { title: 'Архив и игра', routes: ['history', 'achievements', 'album', 'glossary', 'settings'] },
];

const visible = (L: League, s: Show = 'all') => (s === 'all' ? true : s === 'gm' ? isGM(L) : s === 'nhl' ? isNhlGM(L) : !isGM(L));

export function MoreScreen() {
  const L = useL();
  const push = useNav((s) => s.push);
  return (
    <Screen title="Ещё" large>
      <div className="md:grid md:grid-cols-3 md:gap-6">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <SectionTitle>{group.title}</SectionTitle>
            <div className="border-y border-divider divide-y divide-divider">
              {group.routes.map((route) => TILES.find((entry) => entry.route === route)!)
                .filter((entry) => visible(L, entry.show))
                .map((entry) => (
                  <button key={entry.route} onClick={() => push(entry.route)} className="press flex min-h-14 w-full items-center gap-3 py-2 px-1 text-left">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium">{entry.title}</div>
                      <div className="text-[12px] text-muted truncate">{entry.sub(L)}</div>
                    </div>
                    <Chevron />
                  </button>
                ))}
            </div>
          </section>
        ))}
      </div>
    </Screen>
  );
}
