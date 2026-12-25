import { LEVELS as BUILDINGS } from "../games/quarter-turn/quarterLevels.js";
import { LEVELS as SIGN_LEVELS } from "../games/signwright/signwrightLevels.js";
import { TOKENS } from "./tokens.js";

const DECKS = {
  tetris: '<i class="stick"></i><i class="btn-dot"></i><i class="btn-dot"></i>',
  "alien-shooter": '<i class="stick"></i><i class="btn-dot"></i><i class="btn-dot"></i><i class="btn-dot"></i>',
  chess: '<i class="clock"><b></b><b></b></i>',
  tidewall: '<i class="stick"></i><i class="btn-dot"></i>',
  "glide-hockey": '<i class="trackball"></i><i class="btn-dot"></i>',
  signwright: '<i class="stick"></i><i class="btn-dot"></i>',
  "quarter-turn": '<i class="btn-dot"></i><i class="trackball"></i><i class="btn-dot"></i>'
};

const LEVEL_SETS = Object.freeze({
  signwright: { record: "signwright", levels: SIGN_LEVELS, noun: "levels" },
  "quarter-turn": { record: "quarterTurn", levels: BUILDINGS, noun: "buildings" }
});

export function formatStatsBadge(id, stats) {
  if (id === "tetris") {
    const { highScore, bestLines, bestSprintMs } = stats.tetris;
    const sprint = bestSprintMs ? ` · Sprint ${formatSprint(bestSprintMs)}` : "";
    return `Best <strong>${highScore.toLocaleString()}</strong> · ${bestLines} lines${sprint}`;
  }
  if (id === "alien-shooter") {
    return `Best <strong>${stats.alien.highScore.toLocaleString()}</strong> · Wave ${stats.alien.bestWave}`;
  }
  if (id === "tidewall") {
    return `Best <strong>${stats.tidewall.bestDistance.toLocaleString()} m</strong> · ${stats.tidewall.bestFloats} floats`;
  }
  if (id === "glide-hockey") return `<strong>${stats.hockey.wins}W</strong> / ${stats.hockey.losses}L vs AI`;
  if (id in LEVEL_SETS) {
    // Saved data may still name levels that no longer exist; count only current ones.
    const { record, levels, noun } = LEVEL_SETS[id];
    const solved = levels.filter((level) => level.id in stats[record]).length;
    return `<strong>${solved}</strong> of ${levels.length} ${noun} solved`;
  }
  const { wins, draws, losses } = stats.chess;
  return `<strong>${wins}W</strong> / ${draws}D / ${losses}L vs AI`;
}

export function formatSprint(ms) {
  const totalTenths = Math.floor(ms / 100);
  const minutes = Math.floor(totalTenths / 600);
  const seconds = Math.floor((totalTenths % 600) / 10);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${totalTenths % 10}`;
}

function renderToken(token, earned, gameTitle) {
  const hidden = token.secret && !earned;
  return `
    <li class="token${earned ? " is-earned" : ""}">
      <span class="token-coin${earned ? " is-earned" : ""}" aria-hidden="true">${hidden ? "?" : token.stamp}</span>
      <span class="token-text">
        <strong>${hidden ? "Secret token" : token.name}</strong>
        <small>${hidden ? `Hidden somewhere in ${gameTitle}` : token.goal}${earned ? '<span class="sr-only"> (earned)</span>' : ""}</small>
      </span>
    </li>`;
}

export function renderHubHtml({ games, stats, tokens, muteButton, settingsButton }) {
  const cabinets = games.map((game) => `
    <article class="cabinet" data-game="${game.id}">
      <header class="cab-marquee">
        <h2 class="cab-title">${game.title}</h2>
        <kbd class="cab-key" aria-label="Shortcut key ${game.key}">${game.key}</kbd>
      </header>
      <div class="cab-bezel">
        <canvas class="cab-screen" data-attract="${game.id}" width="320" height="240" role="img" aria-label="${game.demoLabel}"></canvas>
      </div>
      <div class="cab-deck" aria-hidden="true">${DECKS[game.id]}</div>
      <div class="cab-body">
        <p class="cab-desc">${game.description}</p>
        <p class="cab-stats" data-stats-for="${game.id}">${formatStatsBadge(game.id, stats)}</p>
        <button type="button" class="launch-btn" data-launch="${game.id}">${game.ctaLabel}</button>
      </div>
      <div class="cab-shadow" aria-hidden="true"></div>
    </article>`).join("");

  const earnedCount = tokens.count();
  const titles = new Map(games.map((game) => [game.id, game.title]));
  const tokenMachine = `
    <aside class="cabinet cab-tokens" aria-label="Token machine">
      <header class="cab-marquee"><h2 class="cab-title">Tokens</h2></header>
      <div class="cab-bezel">
        <div class="token-rack" aria-hidden="true">${TOKENS.map((token) =>
          `<i${tokens.has(token.id) ? ' class="is-earned"' : ""}></i>`).join("")}</div>
      </div>
      <div class="cab-deck" aria-hidden="true"><i class="coin-slot"></i></div>
      <div class="cab-body">
        <p class="cab-desc">Every machine pays out for something clever.</p>
        <p class="cab-stats"><strong>${earnedCount}</strong> of ${TOKENS.length} earned</p>
        <a class="launch-btn" href="#token-title">How to earn them</a>
      </div>
      <div class="cab-shadow" aria-hidden="true"></div>
    </aside>`;
  return `
    <section class="hub-screen" data-screen="hub" aria-label="After Hours Arcade game hub">
      <header class="hub-header">
        <div>
          <h1 class="hub-title">After Hours Arcade</h1>
          <p class="hub-tagline">Seven machines, lights low, no coins needed.</p>
        </div>
        <div class="hub-header-actions">${muteButton}${settingsButton}</div>
      </header>
      <div class="games-grid">${cabinets}${tokenMachine}</div>
      <section class="token-tray" aria-labelledby="token-title">
        <header>
          <h2 id="token-title">Token tray</h2>
          <p>${earnedCount} of ${TOKENS.length} earned</p>
        </header>
        <ul>${TOKENS.map((token) => renderToken(token, tokens.has(token.id), titles.get(token.game))).join("")}</ul>
      </section>
      <footer class="hub-footer">Scores, tokens and settings stay in this browser.</footer>
    </section>`;
}
