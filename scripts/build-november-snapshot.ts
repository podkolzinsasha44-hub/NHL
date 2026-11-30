/** Rebuild the dated career snapshot from the original world and cached league/source responses. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { goalieAttrs, skaterAttrs } from '../src/engine/gen';
import { seedState, useState_ } from '../src/engine/rng';
import { emptyGoalie, emptySkater } from '../src/engine/stats';
import { emptyRecord } from '../src/engine/standings';
import { ageOn, calcOvr, clamp, daysBetween, W_POS } from '../src/engine/util';
import { KHL_CLUBS } from '../src/engine/khlData';
import type { Contract, GoalieLine, LeagueId, Pos, SnapshotScore, StatLine } from '../src/engine/types';
import type { WorldJson } from '../src/engine/world';

const [basePath, sourceDir, outputPath] = process.argv.slice(2);
assert(basePath && sourceDir && outputPath, 'Pass the October baseline, the snapshot source directory, and the output path.');
const date = '2026-11-30';
const seasonTag = '2026-27';
const world: WorldJson = JSON.parse(readFileSync(basePath, 'utf8'));
assert(!world.opening, 'Use the preseason world as the baseline, before November adjustments.');
const opening: NonNullable<WorldJson['opening']> = { records: {}, khl: [], dead: [] };
const read = (name: string) => JSON.parse(readFileSync(join(sourceDir, name + '.json'), 'utf8'));
const optional = (name: string) => {
  try { return read(name); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
};
const pages = (prefix: string) => readdirSync(sourceDir).filter((file) => file.startsWith(prefix) && file.endsWith('.json')).sort().map((file) => read(file.slice(0, -5)));
const key = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '');
const nameKey = (fn: string, ln: string) => key(fn) + ':' + key(ln);
const players = new Map(world.players.map((p) => [p.id, p]));
const previousByName = new Map(world.players.map((p) => [p.bd + ':' + nameKey(p.fn, p.ln), p]));
const teamIndices = new Map(world.teams.map((team, index) => [team.id, index]));
const khlIds = new Set(KHL_CLUBS.map((team) => team.id));
const khlTeam: Record<number, string> = { 30: 'MMG', 26: 'LOK', 36: 'NFT', 16: 'CSK', 40: 'AKB', 44: 'SKA', 22: 'TRP', 32: 'SYU', 56: 'AVT', 46: 'BAR', 315: 'SHA', 8: 'DMS', 18: 'SPR', 10: 'AVG', 38: 'DMN', 42: 'SEV', 28: 'TRK', 12: 'AMR', 61: 'ADM', 24: 'SIB', 105: 'LAD', 113: 'SCH' };
const country: Record<string, string> = {
  Russia: 'RUS', Canada: 'CAN', Belarus: 'BLR', USA: 'USA', 'United States': 'USA', Kazakhstan: 'KAZ',
  Slovakia: 'SVK', Sweden: 'SWE', Netherlands: 'NLD', China: 'CHN', Norway: 'NOR', Czechia: 'CZE',
  'Czech Republic': 'CZE', Finland: 'FIN', Latvia: 'LVA', Switzerland: 'CHE', Germany: 'DEU', Austria: 'AUT',
  Denmark: 'DNK', Slovenia: 'SVN', Ukraine: 'UKR', France: 'FRA', Italy: 'ITA', Uzbekistan: 'UZB',
  Kyrgyzstan: 'KGZ', Armenia: 'ARM',
};
const nhlStats = ['skater-summary-', 'goalie-summary-'].flatMap((prefix) => {
  const reports = pages(prefix);
  const rows = reports.flatMap((page) => page.data);
  assert(rows.length && new Set(rows.map((p) => p.playerId)).size === rows.length && rows.length === reports[0].total, `Incomplete ${prefix}`);
  return rows;
});
const nhlExtra = new Map<number, any>(pages('skater-realtime-').flatMap((page) => page.data.map((row: any) => [row.playerId, row])));
assert.equal(nhlExtra.size, nhlStats.filter((row) => row.positionCode != null).length);
const pastNhl = new Map<number, any>(['skater-career', 'goalie-career'].flatMap((file) =>
  read(file).map((row: any) => [row.playerId, row])));
const nhlRoster = new Map<number, any>();
const allNhlGames = new Map<number, any>();
const nhlClubNumber = new Map<string, number>();
for (const team of teamIndices.keys()) {
  const roster = read('roster-' + team);
  for (const p of [...roster.forwards, ...roster.defensemen, ...roster.goalies]) {
    assert(!nhlRoster.has(p.id), `Duplicate NHL roster entry ${p.id}`);
    nhlRoster.set(p.id, { ...p, team });
  }
  for (const g of read('schedule-' + team).games) {
    if (g.gameType !== 2) continue;
    nhlClubNumber.set(g.homeTeam.abbrev, g.homeTeam.id);
    nhlClubNumber.set(g.awayTeam.abbrev, g.awayTeam.id);
    const previous = allNhlGames.get(g.id);
    if (!previous || !['OFF', 'FINAL'].includes(previous.gameState)) allNhlGames.set(g.id, g);
  }
}
function recordResult(day: string, home: string, away: string, score: SnapshotScore) {
  function add(team: string, gf: number, ga: number, isHome: boolean) {
    const rec = opening.records[team] ??= emptyRecord();
    const won = gf > ga;
    const overtime = score[2];
    const result = won ? 'W' : overtime ? 'O' : 'L';
    rec.gp++;
    rec.gf += gf;
    rec.ga += ga;
    rec.w += Number(won);
    rec.l += Number(result === 'L');
    rec.otl += Number(result === 'O');
    rec.pts += won ? 2 : result === 'O' ? 1 : 0;
    rec.rw += Number(won && !overtime);
    rec.row += Number(won && overtime !== 'SO');
    rec.hw += Number(isHome && won);
    rec.hl += Number(isHome && result === 'L');
    rec.hotl += Number(isHome && result === 'O');
    rec.l10.push(result);
    if (rec.l10.length > 10) rec.l10.shift();
    const code = result === 'O' ? 'OT' : result;
    const last = rec.streak.match(/^(W|L|OT)(\d+)$/);
    rec.streak = code + (last?.[1] === code ? Number(last[2]) + 1 : 1);
  }
  assert(day <= date && score[0] !== score[1] && score.every((v, i) => i === 2 || Number.isInteger(v)), `Invalid final on ${day}: ${home}–${away}`);
  add(home, score[0], score[1], true);
  add(away, score[1], score[0], false);
}

const nhlGames = [...allNhlGames.values()].sort((a, b) => a.gameDate.localeCompare(b.gameDate) || a.id - b.id);
assert.equal(nhlGames.length, 32 * 84 / 2);
world.meta.seasonStart = nhlGames[0].gameDate;
world.schedule = nhlGames.map((g) => {
  const [home, away] = [g.homeTeam.abbrev, g.awayTeam.abbrev];
  const h = teamIndices.get(home), a = teamIndices.get(away);
  assert(h !== undefined && a !== undefined);
  const game: WorldJson['schedule'][number] = [daysBetween(world.meta.seasonStart, g.gameDate), h, a];
  if (g.gameDate <= date && ['OFF', 'FINAL'].includes(g.gameState)) {
    const period = g.gameOutcome.lastPeriodType;
    const score: SnapshotScore = [g.homeTeam.score, g.awayTeam.score, period === 'OT' || period === 'SO' ? period : null];
    game.push(score);
    recordResult(g.gameDate, home, away, score);
  } else assert(g.gameDate >= date, `Missing NHL final ${g.id}`);
  return game;
});
const standings = read('standings').standings;
assert.equal(standings.length, 32);
const teamReports = ['team-summary-0', 'team-powerplay', 'team-penaltykill'].map((name) =>
  new Map<number, any>(read(name).data.map((row: any) => [row.teamId, row])));
for (const t of standings) {
  const id = t.teamAbbrev.default;
  const rec = opening.records[id];
  assert.deepEqual([rec.gp, rec.w, rec.l, rec.otl, rec.pts, rec.gf, rec.ga, rec.rw, rec.row],
    [t.gamesPlayed, t.wins, t.losses, t.otLosses, t.points, t.goalFor, t.goalAgainst, t.regulationWins, t.regulationPlusOtWins], id);
  const clubNumber = nhlClubNumber.get(id)!;
  const [summary, powerplay, penaltykill] = teamReports.map((report) => report.get(clubNumber));
  assert([summary, powerplay, penaltykill].every((report) => report?.gamesPlayed === rec.gp), `NHL team statistics date mismatch for ${id}`);
  Object.assign(rec, {
    sf: Math.round(summary.shotsForPerGame * rec.gp), sa: Math.round(summary.shotsAgainstPerGame * rec.gp),
    ppo: powerplay.ppOpportunities, ppg: powerplay.powerPlayGoalsFor, pko: penaltykill.timesShorthanded, pkga: penaltykill.ppGoalsAgainst,
  });
}
const khlDay = (g: any) => new Date((g.start_at_day + 3 * 3600) * 1000).toISOString().slice(0, 10);
const khlGames = pages('events-').flatMap((rows) => rows.map((row: any) => row.event))
  .sort((a, b) => khlDay(a).localeCompare(khlDay(b)) || a.event_start_at - b.event_start_at || a.khl_id - b.khl_id);
assert.equal(khlGames.length, 22 * 68 / 2);
assert.equal(new Set(khlGames.map((g) => g.khl_id)).size, khlGames.length);
for (const g of khlGames) {
  const day = khlDay(g), home = khlTeam[g.team_a.id], away = khlTeam[g.team_b.id];
  assert(home && away);
  const row: typeof opening.khl[number] = [day, home, away];
  if (day <= date && g.game_state_key === 'finished') {
    const [hs, as] = g.score.split(':').map(Number);
    const score: SnapshotScore = [hs, as, g.scores.bullitt ? 'SO' : g.scores.overtime ? 'OT' : null];
    row.push(score);
    recordResult(day, home, away, score);
  } else assert(day >= date, `Missing KHL final ${g.khl_id}`);
  opening.khl.push(row);
}

function baseAttrs(pos: Pos, ovr: number, id: number) {
  useState_(seedState(id));
  return pos === 'G' ? goalieAttrs(ovr) : skaterAttrs(pos, ovr);
}
const originalPlayers = [...players.values()];
type WorldPlayer = WorldJson['players'][number];
function nhlPlayer(id: number, row: any, stats?: any): WorldPlayer {
  const profile = optional('profile-' + id) ?? {};
  const pos = (row?.positionCode ?? profile.position ?? stats?.positionCode ?? 'G') as Pos;
  const base = pos === 'G' ? 73 : 71;
  const player: WorldPlayer = {
    id, pos, sh: row?.shootsCatches ?? profile.shootsCatches ?? stats?.shootsCatches ?? 'L',
    fn: row?.firstName.default ?? profile.firstName?.default,
    ln: row?.lastName.default ?? profile.lastName?.default,
    bd: row?.birthDate ?? profile.birthDate,
    ctry: row?.birthCountry ?? profile.birthCountry,
    ht: row?.heightInCentimeters ?? profile.heightInCentimeters,
    wt: row?.weightInKilograms ?? profile.weightInKilograms,
    num: row?.sweaterNumber ?? profile.sweaterNumber ?? null,
    img: row?.headshot ?? profile.headshot ?? null,
    team: row?.team ?? profile.currentTeamAbbrev ?? null, lg: 'NHL', st: row ? 'NHL' : 'AHL',
    ovr: base, pot: base + 5, r: baseAttrs(pos, base, id), c: null, tr: [],
  };
  assert(player.fn && player.ln && player.bd && player.ctry && player.ht && player.wt, `Missing official NHL profile for ${id}`);
  if (profile.draftDetails) {
    const d = profile.draftDetails;
    player.dr = { y: d.year, r: d.round, p: d.overallPick, t: d.teamAbbrev };
  }
  players.set(id, player);
  return player;
}
for (const [id, row] of nhlRoster) {
  const p = players.get(id) ?? nhlPlayer(id, row);
  if (p.lg === 'KHL') { p.c = null; delete p.rights; }
  Object.assign(p, { team: row.team, st: 'NHL', lg: 'NHL', num: row.sweaterNumber ?? p.num, img: row.headshot });
}
for (const p of originalPlayers) {
  if (p.team && teamIndices.has(p.team) && p.st === 'NHL' && !nhlRoster.has(p.id)) p.st = p.c ? 'AHL' : 'FA';
  if (p.st === 'FA' && p.team && teamIndices.has(p.team)) p.team = null;
  if (p.ltir) delete p.ltir;
  // The baseline can have the first few KHL games in its reference history; opening stats replace them.
  if (p.h?.some((h) => h[0] === 20262027)) p.h = p.h.filter((h) => h[0] !== 20262027);
}
for (const row of nhlStats) {
  const p = players.get(row.playerId) ?? nhlPlayer(row.playerId, null, row);
  const extra = nhlExtra.get(row.playerId);
  const career = pastNhl.get(row.playerId);
  p.car = career ? p.pos === 'G'
    ? { gp: career.gamesPlayed, w: career.wins, so: career.shutouts }
    : { gp: career.gamesPlayed, g: career.goals, a: career.assists, p: career.points }
    : undefined;
  const stats: StatLine = p.pos === 'G'
    ? { ...emptyGoalie(), gp: row.gamesPlayed, gs: row.gamesStarted, w: row.wins, l: row.losses, otl: row.otLosses ?? 0,
      sa: row.shotsAgainst, ga: row.goalsAgainst, so: row.shutouts, toi: Math.round(row.timeOnIce) }
    : { ...emptySkater(), gp: row.gamesPlayed, g: row.goals, a: row.assists, pts: row.points, pm: row.plusMinus, pim: row.penaltyMinutes,
      sog: row.shots, ppg: row.ppGoals, ppp: row.ppPoints, gwg: row.gameWinningGoals, toi: Math.round(row.timeOnIcePerGame * row.gamesPlayed),
      hits: extra?.gamesPlayed === row.gamesPlayed ? extra.hits : 0, blk: extra?.gamesPlayed === row.gamesPlayed ? extra.blockedShots : 0 };
  p.openingStats = { ...p.openingStats, NHL: stats };
}

const khlProfiles = new Map<number, any>(pages('players-').flatMap((rows) => rows
  .filter(({ player }: any) => player.khl_id > 0).map(({ player }: any) => [player.khl_id, player])));
const khlRosterRows = read('khl-rosters').map(({ player }: any) => player)
  .filter((player: any) => player.khl_id > 0 && khlTeam[player.team?.id]);
const khlRoster = new Map<number, string>(khlRosterRows.map((player: any) => [player.khl_id, khlTeam[player.team.id]]));
assert(khlProfiles.size >= 750 && khlRoster.size >= 750);
const khlSeen = new Set<number>();
let unresolvedKhl = 0;
for (const [id, row] of new Map<number, any>([...khlRosterRows.map((player: any) => [player.khl_id, player]), ...khlProfiles])) {
  const rawId = 7_000_000 + id;
  const names = row.name.trim().split(/\s+/).filter((name: string) => !/^[A-Z]\.$/.test(name));
  const fn = names.pop() ?? '';
  const ln = names.join(' ');
  const bd = row.birthday ? new Date((row.birthday + 12 * 3600) * 1000).toISOString().slice(0, 10) : undefined;
  const pMatch = players.get(rawId) ?? (bd ? previousByName.get(bd + ':' + nameKey(fn, ln)) : originalPlayers.find((p) =>
    nameKey(p.fn, p.ln) === nameKey(fn, ln) && Math.abs(ageOn(p.bd, date) - (row.age ?? 100)) <= 1));
  const team = khlRoster.get(id);
  const source = Object.fromEntries((row.stats ?? []).map((s: any) => [s.id, s.val ?? 0]));
  const pos: Pos = row.role === 'goaltender' ? 'G' : row.role === 'defensemen' ? 'D'
    : pMatch && pMatch.pos !== 'D' && pMatch.pos !== 'G' ? pMatch.pos : (source.fow ?? 0) > (source.gp ?? 1) * 2 ? 'C' : row.stick === 'r' ? 'R' : 'L';
  let p = pMatch;
  if (!p) {
    if (!bd || !country[row.country] || !fn || !ln || !row.height || !row.weight) { if (team) unresolvedKhl++; continue; }
    const ovr = (source.gp ?? 0) >= 10 ? 67 : 60;
    p = {
      id: rawId, fn, ln, pos, sh: row.stick === 'r' ? 'R' : 'L', bd, ctry: country[row.country],
      ht: row.height, wt: row.weight, num: row.shirt_number ?? null, img: row.image ?? null,
      team: null, st: 'FA', lg: 'KHL', ovr, pot: ovr + (ageOn(bd, date) <= 23 ? 8 : 2),
      r: baseAttrs(pos, ovr, rawId), c: null, tr: [],
    };
    players.set(rawId, p);
  }
  if (team && !nhlRoster.has(p.id)) {
    if (p.dr && p.team && teamIndices.has(p.team) && !p.c) p.rights ??= p.team;
    const differentRole = (p.pos === 'G') !== (pos === 'G');
    if (differentRole) p.r = baseAttrs(pos, p.ovr, p.id);
    Object.assign(p, { team, st: 'NHL', lg: 'KHL', c: null, pos, num: row.shirt_number ?? p.num, img: row.image ?? p.img });
    khlSeen.add(p.id);
  }
  const gp = source.gp ?? row.gp ?? 0;
  if (!gp || (p.pos === 'G') !== (pos === 'G')) continue;
  const stats: StatLine = pos === 'G'
    ? { ...emptyGoalie(), gp, w: source.w ?? 0, l: source.l ?? 0, sa: (source.sv ?? 0) + (source.ga ?? 0),
      ga: source.ga ?? 0, so: source.so ?? 0, toi: Math.round((source.toi ?? 0) * 60) }
    : { ...emptySkater(), gp, g: source.g ?? row.g ?? 0, a: source.a ?? row.a ?? 0,
      pts: source.pts ?? row.pts ?? (row.g ?? 0) + (row.a ?? 0), pm: source.pm ?? row.pm ?? 0,
      pim: source.pim ?? 0, toi: Math.round((source.toi_avg != null ? source.toi_avg * 60 : row.toi_avg ?? 0) * gp) };
  p.openingStats = { ...p.openingStats, KHL: stats };
}
for (const p of originalPlayers) if (p.team && khlIds.has(p.team) && !khlSeen.has(p.id)) {
  p.team = null; p.c = null; p.st = 'FA';
}
assert(unresolvedKhl <= 30, `Too many incomplete KHL profiles: ${unresolvedKhl}`);

function ratePlayers(lg: LeagueId) {
  for (const group of ['F', 'D', 'G'] as const) {
    const cohort = [...players.values()].filter((p) => {
      const row = p.openingStats?.[lg];
      const playingHere = lg === 'NHL' ? p.lg !== 'KHL' : p.lg === 'KHL' || !p.team;
      return playingHere && row && row.gp >= (group === 'G' ? 3 : 5) && (p.pos === 'G' ? 'G' : p.pos === 'D' ? 'D' : 'F') === group;
    });
    let saves = 0, shots = 0;
    if (group === 'G') for (const p of cohort) {
      const row = p.openingStats![lg] as GoalieLine;
      shots += row.sa;
      saves += row.sa - row.ga;
    }
    const avgSave = shots ? saves / shots : 0.9;
    const entries = cohort.map((p) => {
      const row = p.openingStats![lg]!;
      if ('sa' in row) {
        const observed = (row.sa - row.ga + avgSave * 300) / (row.sa + 300);
        return { p, score: (observed - avgSave) * 100 + Math.min(row.toi / 3600, 24) * 0.035, weight: row.sa / (row.sa + 320) };
      }
      const minutes = row.toi / 60 / row.gp;
      const productivity = (row.g * 1.15 + row.a * 0.85) / row.gp;
      const role = minutes * (group === 'D' ? 0.055 : 0.026);
      const shotRate = Math.min(row.sog / row.gp, 5) * 0.035;
      const differential = clamp(row.pm / row.gp, -1, 1) * (group === 'D' ? 0.16 : 0.08);
      return { p, score: productivity + role + shotRate + differential, weight: row.gp / (row.gp + 28) };
    }).sort((a, b) => a.score - b.score || a.p.id - b.p.id);
    const prior = cohort.map((p) => p.ovr).sort((a, b) => a - b);
    for (const [index, { p, weight }] of entries.entries()) {
      if (!weight) continue;
      const delta = clamp(Math.round((prior[index] - p.ovr) * weight * 0.65), -6, 6);
      if (!delta) continue;
      const keys = p.pos === 'G' ? ['po', 'rf', 'rb', 'pk', 'cs', 'mn'] : Object.keys(W_POS[p.pos === 'C' ? 'C' : p.pos === 'D' ? 'D' : 'W']);
      const attrs = p.r as unknown as Record<string, number>;
      for (const name of keys) attrs[name] = clamp(attrs[name] + delta, 30, 99);
      p.ovr = calcOvr(p as Parameters<typeof calcOvr>[0]);
      p.pot = Math.max(p.pot, p.ovr);
    }
  }
}
ratePlayers('NHL');
ratePlayers('KHL');

const contractRows = read('contracts');
const cutter = contractRows.find((row: any) => row.contract_key === '8483445|ANA|2026-09');
const ostlund = contractRows.find((row: any) => row.contract_key === '8483500|BUF|2026-09');
// The NHLPA confirms Gauthier's $81M total. NHL.com confirms Östlund's extension starts next season.
if (cutter) Object.assign(cutter, { cap_hit_usd: 13_500_000, aav_usd: 13_500_000 });
if (ostlund) Object.assign(ostlund, { start_season: '2027-28', end_season: '2034-35' });
const contractSeasons = new Map<string, any>(read('contract_seasons').filter((s: any) => s.season === seasonTag).map((s: any) => [s.contract_key, s]));
const contractById = new Map<number, any[]>();
const contractByName = new Map<string, any[]>();
for (const row of contractRows) {
  if (row.signed_at && row.signed_at.slice(0, 10) > date || row.bought_out) continue;
  const map = row.player_id ? contractById : contractByName;
  const k = row.player_id || key(row.player_name);
  const bucket = (map as Map<string | number, any[]>).get(k) ?? [];
  bucket.push(row);
  (map as Map<string | number, any[]>).set(k, bucket);
}
const cap = world.meta.cap[world.meta.season];
const minSalary = world.meta.minSalary[world.meta.season];
const tier = (s?: string) => s && 'ABCDE'.includes(s) ? 'ABCDE'.indexOf(s) : 5;
function deal(p: WorldPlayer, row: any, season: string): Contract | undefined {
  const details = season === seasonTag ? contractSeasons.get(row.contract_key) : undefined;
  const aav = details?.cap_hit_usd ?? row.cap_hit_usd ?? details?.aav_usd ?? row.aav_usd;
  const y = Number(season.slice(0, 4));
  const last = Number((row.end_season ?? '').slice(0, 4));
  // Pre-existing deals can have a lower cap hit than the current minimum salary.
  if (!aav || aav < 750_000 || aav > cap * 0.2 || last < y || !last) return;
  const clause = details?.clause ?? '';
  const isElc = row.contract_type === 'ELC';
  return {
    aav, last, type: isElc ? 'ELC' : 'STD', clause: /\bNMC\b/i.test(clause) ? 'NMC' : /NTC|no.trade/i.test(clause) ? 'NTC' : null,
    exp: /RFA/i.test(row.expiry_status ?? '') || (!row.expiry_status && (isElc || ageOn(p.bd, `${last + 1}-07-01`) < 27)) ? 'RFA' : 'UFA',
    real: true, ...(row.one_way === false ? { twoWay: true } : {}),
    signed: row.signed_at ? Number(row.signed_at.slice(0, 4)) : Number(row.start_season?.slice(0, 4) ?? y),
  };
}
for (const p of players.values()) {
  if (!p.team || !teamIndices.has(p.team) || p.st !== 'NHL' && p.st !== 'AHL') continue;
  const rows = [...(contractById.get(p.id) ?? []), ...(contractByName.get(key(p.fn + ' ' + p.ln)) ?? [])]
    .sort((a, b) => (b.start_season ?? '').localeCompare(a.start_season ?? '') ||
      (b.signed_at ?? '').slice(0, 7).localeCompare((a.signed_at ?? '').slice(0, 7)) ||
      tier(a.best_tier) - tier(b.best_tier) || b.n_sources - a.n_sources);
  for (const row of rows) {
    if ((row.start_season ?? '') > seasonTag || !row.start_season && !contractSeasons.has(row.contract_key)) continue;
    const known = deal(p, row, seasonTag);
    if (!known) continue;
    if (!known.clause && p.c?.real && p.c.aav === known.aav && p.c.last === known.last) known.clause = p.c.clause;
    p.c = known;
    break;
  }
  p.c ??= { aav: minSalary, last: world.meta.season, type: 'STD', clause: null, exp: ageOn(p.bd, '2027-07-01') < 27 ? 'RFA' : 'UFA', real: false };
  for (const row of rows.filter((r) => r.start_season === '2027-28' && r.team === p.team)) {
    if (p.c.last !== 2026) break;
    const ext = deal(p, row, '2027-28');
    if (ext) { p.ext = ext; break; }
  }
}
for (const row of read('ltir')) {
  if (!row.active || row.season !== seasonTag || row.since > date) continue;
  const p = players.get(row.player_id);
  if (p && p.team === row.team && p.c && p.lg !== 'KHL') {
    p.st = 'NHL'; p.ltir = true;
  }
}
const charges = read('dead_cap').filter((row: any) => teamIndices.has(row.team) && row.season >= seasonTag
  && row.cap_hit_usd > 0 && (!row.event_date || row.event_date <= date));
const embedded = new Set<string>();
for (const row of charges) {
  const p = players.get(row.player_id);
  if (row.kind !== 'retained' || row.season !== seasonTag || !p?.c || !p.team || !teamIndices.has(p.team) || p.team === row.team) continue;
  const allSeasonsMatch = Array.from({ length: p.c.last - 2026 + 1 }, (_, idx) => 2026 + idx).every((year) =>
    charges.some((charge: any) => charge.kind === 'retained' && charge.team === row.team && charge.player_id === row.player_id
      && Number(charge.season.slice(0, 4)) === year && charge.cap_hit_usd === row.cap_hit_usd));
  if (!allSeasonsMatch) continue;
  (p.c.retainedBy ??= []).push({ team: row.team, amount: row.cap_hit_usd });
  embedded.add(row.team + ':' + row.player_id);
}
opening.dead = charges.filter((row: any) => row.kind !== 'retained' || !embedded.has(row.team + ':' + row.player_id))
  .map((row: any) => ({ team: row.team, season: Number(row.season.slice(0, 4)), amount: row.cap_hit_usd, name: row.player_name }));

world.players = [...players.values()];
world.meta.snapshot = date;
world.opening = opening;
for (const t of world.teams) {
  const hit = world.players.filter((p) => p.team === t.id && p.st === 'NHL').reduce((sum, p) => sum + (p.c?.aav ?? 0), 0);
  (t as typeof t & { capUsed: number }).capUsed = hit;
}
const currentNhl = world.players.filter((p) => p.team && teamIndices.has(p.team) && p.st === 'NHL');
console.log({
  nhlRoster: currentNhl.length, knownNhlContracts: currentNhl.filter((p) => p.c?.real).length,
  nhlStats: nhlStats.length, nhlFinals: world.schedule.filter((g) => g[3]).length,
  khlRoster: khlSeen.size, unresolvedKhl, khlFinals: opening.khl.filter((g) => g[3]).length,
  khlStats: world.players.filter((p) => p.openingStats?.KHL).length,
  deadCapEntries: opening.dead.length, reportedRetentions: embedded.size,
});
writeFileSync(outputPath, JSON.stringify(world) + '\n');
