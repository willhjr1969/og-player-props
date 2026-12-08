// Fetches today's player prop lines from The Odds API and writes data/props.json.
// Runs in GitHub Actions; the key comes from the ODDS_API_KEY repository secret and never reaches the browser.
import { writeFileSync } from "node:fs";
const KEY = process.env.ODDS_API_KEY;
if (!KEY) { console.log("ODDS_API_KEY secret not set; skipping."); process.exit(0); }
const FLOOR = +(process.env.CREDIT_FLOOR || 300);       // stop when this few credits remain
const MAX_EVENTS = +(process.env.MAX_EVENTS || 10);     // per league per run
const HOURS_AHEAD = +(process.env.HOURS_AHEAD || 14);
const SPORTS = {
  NBA:   ["basketball_nba",        ["player_points","player_rebounds","player_assists","player_points_rebounds_assists"]],
  NFL:   ["americanfootball_nfl",  ["player_pass_yds","player_pass_tds","player_rush_yds","player_reception_yds","player_receptions"]],
  NHL:   ["icehockey_nhl",         ["player_points","player_goals","player_assists"]],
  NCAAB: ["basketball_ncaab",      ["player_points","player_rebounds","player_assists"]],
  NCAAF: ["americanfootball_ncaaf",["player_pass_yds","player_pass_tds","player_rush_yds","player_reception_yds","player_receptions"]],
};
const STAT = { player_points:{NHL:"P",_:"PTS"}, player_rebounds:"REB", player_assists:{NHL:"A",_:"AST"}, player_points_rebounds_assists:"PRA",
  player_pass_yds:"PYD", player_pass_tds:"PTD", player_rush_yds:"RYD", player_reception_yds:"RECYD", player_receptions:"REC", player_goals:"G" };
const statOf = (mk, lg) => { const s = STAT[mk]; return typeof s == "string" ? s : s?.[lg] || s?._; };
let left = Infinity;
const get = async url => {
  const r = await fetch(url);
  const rem = r.headers.get("x-requests-remaining"); if (rem != null) left = +rem;
  if (!r.ok) throw new Error(`${r.status} ${url.replace(KEY, "***")}`);
  return r.json();
};
const out = { updated: new Date().toISOString(), source: "The Odds API", lines: [] };
const now = Date.now();
for (const [lg, [sport, markets]] of Object.entries(SPORTS)) {
  let events;
  try { events = await get(`https://api.the-odds-api.com/v4/sports/${sport}/events?apiKey=${KEY}`); }
  catch (e) { console.log(lg, e.message); continue; }
  events = events.filter(e => { const t = new Date(e.commence_time) - now; return t > 0 && t < HOURS_AHEAD * 36e5; }).slice(0, MAX_EVENTS);
  for (const ev of events) {
    if (left - markets.length < FLOOR) { console.log("Credit floor reached; stopping."); break; }
    let d;
    try { d = await get(`https://api.the-odds-api.com/v4/sports/${sport}/events/${ev.id}/odds?apiKey=${KEY}&regions=us&oddsFormat=american&markets=${markets.join(",")}`); }
    catch (e) { console.log(lg, e.message); continue; }
    const bk = (d.bookmakers || []).find(b => b.key == "draftkings") || (d.bookmakers || []).find(b => b.key == "fanduel") || (d.bookmakers || [])[0];
    if (!bk) continue;
    for (const mk of bk.markets || []) {
      const stat = statOf(mk.key, lg); if (!stat) continue;
      const byName = {};
      for (const o of mk.outcomes || []) (byName[o.description] ||= []).push(o);
      for (const [name, os] of Object.entries(byName)) {
        const ov = os.find(o => o.name == "Over"), un = os.find(o => o.name == "Under" && o.point == ov?.point);
        if (ov && un) out.lines.push({ lg, name, stat, line: +ov.point, over: +ov.price, under: +un.price, book: bk.title, start: ev.commence_time });
      }
    }
  }
}
out.creditsLeft = isFinite(left) ? left : null;
writeFileSync("data/props.json", JSON.stringify(out));
console.log(`Wrote ${out.lines.length} lines. Credits left: ${out.creditsLeft}`);
