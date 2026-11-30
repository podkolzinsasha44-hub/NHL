import { COACH_FIRST, COACH_LAST, OWNER_NAMES } from './names';
import { personality, devType } from './gen';
import { autoLines, emptyLines, teamPower } from './lines';
import { getState, hash01, int, pick, seedState, useState_ } from './rng';
import { emptyRecord } from './standings';
import type { Contract, Game, League, LeagueId, Player, Record_, Settings, SnapshotScore, StatLine, Team } from './types';
import { statKey } from './stats';
import { createProPlayer } from './pro';
import { initIntl } from './intl';
import { addDays, ageOn } from './util';
import { generateDraftClass } from './draft';
import { updateStrategies } from './ai';
import { ownerGoalFor } from './owner';
import { pushMsg, pushNews } from './news';
import { initKhl } from './khl';
import { isGM, leagueTeams, lgOf } from './leagues';
import { CUP_RU } from './leagues';

type WorldPlayer = Omit<Player, 'real' | 'morale' | 'form' | 'inj' | 'pers' | 'dev' | 'stats' | 'hist' | 'awards' | 'teams' | 'c'> & {
  c: Contract | null;
  ltir?: boolean;
  openingStats?: Partial<Record<LeagueId, StatLine>>;
};

export interface WorldJson {
  meta: {
    snapshot: string;
    season: number;
    seasonStart: string;
    cap: Record<number, number>;
    floor: Record<number, number>;
    minSalary: Record<number, number>;
    champion: string;
    rivals: [string, string][];
  };
  teams: (Omit<Team, 'lines' | 'rec' | 'strategy' | 'coach' | 'fans' | 'rel' | 'staff' | 'captain' | 'alts' | 'cups' | 'retired' | 'budget'> & { coach: number })[];
  schedule: [number, number, number, SnapshotScore?][];
  players: WorldPlayer[];
  opening?: {
    records: Record<string, Record_>;
    khl: [string, string, string, SnapshotScore?][];
    dead: League['dead'];
  };
}

function importScore(game: Game, score: SnapshotScore) {
  [game.hs, game.as, game.ot] = score;
  game.played = true;
}

// Stanley Cup titles through the 2025-26 season.
const CUPS: Record<string, number> = {
  MTL: 24, TOR: 13, DET: 11, BOS: 6, CHI: 6, EDM: 5, PIT: 5, NYI: 4, NYR: 4, NJD: 3, COL: 3, TBL: 3,
  FLA: 2, LAK: 2, PHI: 2, CAR: 2, ANA: 1, CGY: 1, DAL: 1, STL: 1, VGK: 1, WSH: 1,
};

export interface NewCareerOpts {
  /** Club to manage (NHL or KHL id). Ignored for a player career. */
  team: string;
  gmName: string;
  seed?: number;
  settings?: Partial<Settings>;
  /** Player career: the user creates a player instead of managing a club. */
  pro?: ProCreate;
  /** National team coached by the user (optional, GM careers). */
  nation?: string;
}

export interface ProCreate {
  fn: string;
  ln: string;
  pos: Player['pos'];
  ctry: string;
  /** Starting club (KHL or NHL id). */
  team: string;
  sh?: 'L' | 'R';
  num?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  difficulty: 'real',
  ironman: false,
  worldSize: 'standard',
  sound: false,
  autoLines: true,
  assistant: true,
  stopOnUserGames: false,
  watchGames: false,
  hideMedia: false,
};

export function newCareer(world: WorldJson, o: NewCareerOpts): League {
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  useState_(seedState(seed));
  const season = world.meta.season;
  const start = world.meta.seasonStart;
  const L: League = {
    v: 1,
    seed,
    rng: getState(),
    season,
    date: world.opening ? world.meta.snapshot : addDays(start, -1),
    phase: world.opening ? 'regular' : 'preseason',
    seasonStart: start,
    regularEnd: start,
    deadline: firstFridayOfMarch(season + 1),
    mode: o.pro ? 'player' : 'gm',
    user: o.pro ? '' : o.team,
    gm: { name: o.gmName || 'GM', rep: 50, seasons: 0, cups: 0, hiredSeason: season, history: [], fired: false },
    owner: { name: pick(OWNER_NAMES), trust: 60, goal: 'playoffs', goalText: '', patience: 2, warnings: 0 },
    settings: { ...DEFAULT_SETTINGS, ...o.settings },
    teams: {},
    players: {},
    nextId: 9_000_000,
    games: [],
    nextGameId: 1,
    playoffs: null,
    picks: [],
    draft: null,
    fa: null,
    negotiations: {},
    news: [],
    inbox: [],
    nextMsgId: 1,
    offers: [],
    trades: [],
    history: [],
    achievements: {},
    scouting: { know: {}, scouts: [], board: [], sentThisWeek: 0 },
    watch: [],
    rivals: world.meta.rivals,
    meta: { cap: { ...world.meta.cap }, floor: { ...world.meta.floor }, minSalary: { ...world.meta.minSalary }, snapshot: world.meta.snapshot, champion: world.meta.champion },
    stops: [],
    album: [],
    flags: {},
    lotteryWins: {},
    dead: world.opening?.dead.map((charge) => ({ ...charge })) ?? [],
    tmpl: [],
    seasonLog: { trades: 0, signings: 0, spent: 0, userGames: { w: 0, l: 0 } },
  };

  // Teams
  for (const t of world.teams) {
    const coachName = `${pick(COACH_FIRST)} ${pick(COACH_LAST)}`;
    L.teams[t.id] = {
      ...t,
      conf: t.conf as 'E' | 'W',
      div: t.div as Team['div'],
      lines: emptyLines(),
      rec: emptyRecord(),
      strategy: 'bubble',
      coach: { name: coachName, rating: t.coach, style: pick(['offense', 'defense', 'balanced', 'development'] as const), age: int(42, 64), salary: int(15, 45) * 100_000 },
      fans: 60,
      rel: 50,
      staff: { med: 2, analytics: 2, scouting: 2 },
      captain: null,
      alts: [],
      cups: CUPS[t.id] ?? 0,
      retired: [],
      budget: 100,
    };
  }

  // Real players
  for (const w of world.players) {
    const { openingStats, ltir, ...profile } = w;
    const stats: Player['stats'] = {};
    for (const lg of ['NHL', 'KHL'] as const) {
      const line = openingStats?.[lg];
      if (line) stats[statKey(season, false, lg)] = { ...line };
    }
    const p: Player = {
      ...profile,
      r: { ...profile.r },
      real: true,
      morale: 70,
      form: 0,
      inj: null,
      pers: personality(w.id),
      dev: devType(w.id),
      stats,
      hist: [[season, w.ovr]],
      awards: [],
      teams: w.team ? [w.team] : [],
      c: w.c ? { ...w.c, retainedBy: w.c.retainedBy?.map((row) => ({ ...row })), signed: w.c.signed ?? season - 1 } : null,
      ext: w.ext ? { ...w.ext } : undefined,
    };
    if (ltir) {
      const days = 90 + Math.floor(hash01(w.id, 5) * 120);
      p.inj = { type: 'Длительная травма (LTIR)', days, total: days };
    }
    // Draft rights for unsigned prospects expire at 22 (new CBA) — at least one more season.
    if (p.team && !p.c && (p.st === 'JR' || p.st === 'NCAA' || p.st === 'EUR')) {
      const by = Number(p.bd.slice(0, 4));
      p.rightsUntil = Math.max(season, by + 21);
    }
    L.players[p.id] = p;
  }

  // Every player alive today is real (world.json); only future draft classes are generated.
  generateDraftClass(L, season + 1);

  // Draft picks for the next three drafts
  for (let y = season + 1; y <= season + 3; y++) {
    for (const t of leagueTeams(L, 'NHL').map((x) => x.id)) {
      for (let r = 1; r <= 7; r++) L.picks.push({ id: `${y}-${r}-${t}`, season: y, round: r, orig: t, owner: t });
    }
  }

  // Schedule
  const ids = world.teams.map((t) => t.id);
  L.tmpl = world.schedule.map(([d, h, a]) => [d, ids[h], ids[a]]);
  buildSeasonGames(L, start, false);
  const opening = world.opening;
  initKhl(L, opening?.khl[0]?.[0] ?? start, opening?.khl);
  if (opening) {
    for (const g of L.games) {
      const score = g.lg === 'KHL' ? undefined : world.schedule[g.id - 1][3];
      if (score) importScore(g, score);
      if (g.played) {
        L.teams[g.h].lastGame = g.day;
        L.teams[g.a].lastGame = g.day;
        if (g.h === L.user || g.a === L.user) L.lastUserGame = g.id;
      }
    }
    for (const [id, rec] of Object.entries(opening.records)) {
      L.teams[id].rec = { ...rec, l10: [...rec.l10] };
    }
  }
  if (o.pro) createProPlayer(L, o.pro);

  for (const t of Object.values(L.teams)) {
    autoLines(L, t);
    pickCaptain(L, t);
  }
  updateStrategies(L);
  initIntl(L, o.nation);
  if (!isGM(L)) {
    L.rng = getState();
    return L;
  }

  // Owner, scouting, intro messages
  const goal = ownerGoalFor(L, L.user);
  L.owner.goal = goal.goal;
  L.owner.goalText = goal.text;
  L.owner.patience = goal.goal === 'cup' || goal.goal === 'final' ? 1 : 2;
  L.scouting.scouts = [
    { name: `${pick(COACH_FIRST)} ${pick(COACH_LAST)}`, region: 'CHL', skill: int(55, 80) },
    { name: `${pick(COACH_FIRST)} ${pick(COACH_LAST)}`, region: 'EUR', skill: int(55, 80) },
    { name: `${pick(COACH_FIRST)} ${pick(COACH_LAST)}`, region: 'USA', skill: int(55, 80) },
  ];
  const ut = L.teams[L.user];
  for (const p of Object.values(L.players)) if (p.team === L.user) L.album.push(p.id);
  pushMsg(L, {
    from: `${L.owner.name}, владелец`,
    kind: 'owner',
    title: `Добро пожаловать в ${ut.name}`,
    body: `Рад видеть вас в роли генерального менеджера. Мои ожидания на сезон ${season}-${String((season + 1) % 100).padStart(2, '0')}: ${goal.text}. Решения за вами — но я буду следить за результатом.${L.settings.noFiring ? ' (Режим «без увольнения»: доверие влияет на отношения, но уволить вас я не смогу.)' : ''}`,
  });
  pushMsg(L, {
    from: 'Ассистент GM',
    kind: 'staff',
    title: 'С чего начать',
    body: 'Загляните во вкладку «Состав», чтобы увидеть звенья, и в «Рынок» — там обмены и свободные агенты. Большая кнопка «Продолжить» двигает время вперёд до следующего важного события. Если встретите незнакомый термин — нажмите на него или откройте «Ещё → Словарь».',
  });
  pushNews(L, { kind: 'league', title: opening ? 'Продолжается регулярный сезон' : `Стартует сезон ${season}-${String((season + 1) % 100).padStart(2, '0')}`, body: `Действующий обладатель Кубка Стэнли — ${L.teams[L.meta.champion]?.name ?? L.meta.champion}. Сезон впервые состоит из 84 матчей.` });
  if (lgOf(ut) === 'KHL') pushMsg(L, {
    from: 'Ассистент GM', kind: 'staff', title: 'Как устроена КХЛ',
    body: `68 матчей регулярки, 16 команд в плей-офф: первый раунд внутри конференций, дальше пары по местам в общей таблице. Потолок зарплат ₽950 млн, нижняя граница ₽525 млн, в заявке на матч — не больше 5 легионеров. Дедлайн обменов — 25 января. Цель — ${CUP_RU.KHL}.`,
  });
  L.rng = getState();
  return L;
}

export function firstFridayOfMarch(year: number) {
  for (let d = 1; d <= 7; d++) {
    const iso = `${year}-03-0${d}`;
    if (new Date(iso + 'T12:00:00Z').getUTCDay() === 5) return iso;
  }
  return `${year}-03-05`;
}

/** Creates regular-season games from the template. Later seasons flip home and away. */
export function buildSeasonGames(L: League, start: string, flip: boolean) {
  L.games = [];
  let last = start;
  for (const [d, h, a] of L.tmpl) {
    const day = addDays(start, d);
    if (day > last) last = day;
    L.games.push({ id: L.nextGameId++, day, h: flip ? a : h, a: flip ? h : a });
  }
  L.games.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : x.id - y.id));
  L.seasonStart = start;
  L.regularEnd = last;
  // Winter Classic on (or closest after) January 1st
  const wc = L.games.find((g) => g.day >= `${Number(start.slice(0, 4)) + 1}-01-01`);
  if (wc) wc.special = 'classic';
}

export function pickCaptain(L: League, t: Team) {
  const roster = Object.values(L.players).filter((p) => p.team === t.id && p.st === 'NHL' && p.pos !== 'G');
  const score = (p: Player) => p.pers.lead * 2 + p.ovr * 0.6 + ageOn(p.bd, L.date) * 0.8 + (p.tr.includes('leader') ? 10 : 0);
  roster.sort((a, b) => score(b) - score(a));
  t.captain = roster[0]?.id ?? null;
  t.alts = roster.slice(1, 3).map((p) => p.id);
}

export function seasonOfDate(iso: string) {
  const y = Number(iso.slice(0, 4));
  return iso.slice(5) >= '07-01' ? y : y - 1;
}

export function powerRanking(L: League) {
  return leagueTeams(L, 'NHL')
    .map((t) => ({ t, p: teamPower(L, t) }))
    .sort((a, b) => b.p - a.p);
}
