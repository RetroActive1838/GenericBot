const mineflayer = require('@wp2508/mineflayer');
const readline = require('readline');
const fs = require('fs');
const path = require('path');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const levelsPath = path.join(__dirname, 'levels.json');
let levels = {};
try { levels = JSON.parse(fs.readFileSync(levelsPath, 'utf8')); } catch (_) {}

const activeJails = new Map();
const activeTracks = new Map();
let bot;
let spyEnabled = config.commandSpy !== false;

function saveLevels() {
  fs.writeFileSync(levelsPath, JSON.stringify(levels, null, 2));
}
function getLevel(name) {
  return Number.isInteger(levels[name]) ? levels[name] : (config.defaultPermissionLevel || 0);
}
function sendTell(player, message) {
  if (!bot || !bot.entity) return;
  // Uses the server's /tell command; GenericBot must be allowed to execute it.
  bot.chat(`/tell ${player} ${message}`);
}
function stopJail(player) {
  const job = activeJails.get(player.toLowerCase());
  if (job) {
    clearInterval(job.timer);
    activeJails.delete(player.toLowerCase());
    console.log(`[JAIL] Stopped for ${player}.`);
  }
}
function startJail(player, intervalMs) {
  const minInterval = 1000;
  const maxDuration = Math.min(Number(config.jailMaxDurationMs) || 30000, 30000);
  if (!/^[A-Za-z0-9_]{1,16}$/.test(player)) {
    console.log('Usage: jail <player> <milliseconds> — enter a valid Minecraft username.');
    return;
  }
  if (!Number.isFinite(intervalMs) || !Number.isInteger(intervalMs) || intervalMs < minInterval) {
    console.log('Minimum jail interval is 1000 milliseconds (1 second).');
    return;
  }
  if (!bot || !bot.entity) {
    console.log('Bot is not connected.');
    return;
  }

  stopJail(player);
  const endAt = Date.now() + maxDuration;
  const sendOnce = () => {
    if (!bot || !bot.entity || Date.now() >= endAt) {
      stopJail(player);
      return;
    }
    sendTell(player, 'Internal Message Error');
  };
  sendOnce();
  const timer = setInterval(() => {
    if (Date.now() >= endAt || !bot || !bot.entity) {
      stopJail(player);
      return;
    }
    sendOnce();
  }, intervalMs);
  activeJails.set(player.toLowerCase(), { timer });
  console.log(`[JAIL] Sending "Internal Message Error" to ${player} every ${intervalMs} ms for up to ${maxDuration} ms.`);
}

function connect() {
  console.log(`Connecting to ${config.host}:${config.port} as ${config.username}...`);
  bot = mineflayer.createBot({
    host: config.host,
    port: config.port,
    username: config.username,
    version: config.version,
    auth: config.auth || 'offline'
  });

  bot.once('login', () => console.log('[BOT] Logged in.'));
  bot.on('spawn', () => console.log('[BOT] Spawned in the world.'));
  bot.on('messagestr', (message) => {
    console.log(`[CHAT] ${message}`);
    if (spyEnabled) {
      const patterns = [
        /^([A-Za-z0-9_]{1,16}) issued server command:\s*(\/.+)$/i,
        /^([A-Za-z0-9_]{1,16}) executed command:\s*(\/.+)$/i,
        /^([A-Za-z0-9_]{1,16}):\s*(\/[A-Za-z].*)$/i
      ];
      for (const pattern of patterns) {
        const match = message.match(pattern);
        if (match) {
          console.log(`[COMMAND] ${match[1]}: ${match[2]}`);
          break;
        }
      }
    }
  });
  bot.on('whisper', (username, message) => {
    const parts = message.trim().split(/\s+/);
    const command = (parts.shift() || '').toLowerCase();
    if (command === 'help') {
      bot.whisper(username, 'Commands: help, creator, players, coords <player>, track [player], untrack, UnCMD, IdkCMD, gtfo, sybau');
    } else if (command === 'creator') {
      bot.whisper(username, 'Creator: Colliseum_ (aka 001c200x625) And HrOmance');
    } else if (command === 'players') {
      const names = Object.keys(bot.players || {});
      bot.whisper(username, `Players visible: ${names.length}`);
    } else if (command === 'coords') {
      const target = parts[0];
      const entity = target && bot.players[target] && bot.players[target].entity;
      if (!entity) bot.whisper(username, `Cannot see ${target || 'that player'}.`);
      else {
        const p = entity.position;
        bot.whisper(username, `${target}: X=${p.x.toFixed(1)} Y=${p.y.toFixed(1)} Z=${p.z.toFixed(1)}`);
      }
    } else if (command === 'track') {
      const level = getLevel(username);
      if (level <= 1) {
        activeTracks.set(username.toLowerCase(), username);
        bot.whisper(username, 'Tracking your coordinates. Use /tell GenericBot untrack to stop.');
      } else if (level === 2 && parts[0]) {
        activeTracks.set(username.toLowerCase(), parts[0]);
        bot.whisper(username, `Tracking ${parts[0]}. Use /tell GenericBot untrack to stop.`);
      } else {
        bot.whisper(username, 'Permission level 0-1: track. Permission level 2: track <player>.');
      }
    } else if (command === 'untrack') {
      activeTracks.delete(username.toLowerCase());
      bot.whisper(username, 'Tracking stopped.');
    }
  });

  const trackTimer = setInterval(() => {
    if (!bot || !bot.entity) return;
    for (const [requesterKey, target] of activeTracks.entries()) {
      const requester = requesterKey;
      const entity = bot.players[target] && bot.players[target].entity;
      if (!entity) {
        bot.whisper(requester, `Cannot currently see ${target}.`);
        continue;
      }
      const p = entity.position;
      bot.whisper(requester, `${target}: X=${p.x.toFixed(1)} Y=${p.y.toFixed(1)} Z=${p.z.toFixed(1)}`);
    }
  }, 3000);

  bot.on('end', () => {
    clearInterval(trackTimer);
    for (const [key, job] of activeJails.entries()) clearInterval(job.timer);
    activeJails.clear();
    activeTracks.clear();
    console.log('[BOT] Disconnected. Reconnecting in 10 seconds...');
    setTimeout(connect, 10000);
  });
  bot.on('error', err => console.log('[BOT ERROR]', err.message));
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('GenericBot v1.5.0 console ready. Type help for commands.');
rl.on('line', (line) => {
  const args = line.trim().split(/\s+/);
  const cmd = (args.shift() || '').toLowerCase();
  if (!cmd) return;
  if (cmd === 'help') {
    console.log('Commands: help, status, say <message>, level [player], setlevel <player> <0-4>, jail <player> <milliseconds>, unjail <player>, spy on|off, quit, meow, bagels');
  } else if (cmd === 'status') {
    console.log(bot && bot.entity ? `Connected as ${config.username}` : 'Not connected');
  } else if (cmd === 'say') {
    if (bot && bot.entity) bot.chat(args.join(' '));
    else console.log('Bot is not connected.');
  } else if (cmd === 'level') {
    if (args[0]) console.log(`${args[0]}: permission level ${getLevel(args[0])}`);
    else console.log(levels);
  } else if (cmd === 'setlevel') {
    const player = args[0], value = Number(args[1]);
    if (!player || !Number.isInteger(value) || value < 0 || value > 4) console.log('Usage: setlevel <player> <0-4>');
    else { levels[player] = value; saveLevels(); console.log(`Set ${player} to level ${value}.`); }
  } else if (cmd === 'jail') {
    if (args.length !== 2) console.log('Usage: jail <player> <milliseconds>');
    else startJail(args[0], Number(args[1]));
  } else if (cmd === 'unjail') {
    if (!args[0]) console.log('Usage: unjail <player>');
    else stopJail(args[0]);
  } else if (cmd === 'spy') {
    if (args[0] === 'on') { spyEnabled = true; console.log('Command spy enabled.'); }
    else if (args[0] === 'off') { spyEnabled = false; console.log('Command spy disabled.'); }
    else console.log('Usage: spy on|off');
  } else if (cmd === 'quit') {
    for (const job of activeJails.values()) clearInterval(job.timer);
    if (bot) bot.quit();
    process.exit(0);
  } else if (cmd === 'meow') {
   console.log('Your bot said Meow');
   console.log('Also this bot is created by Colliseum_(aka 001c200x625) And By - HrOmance');
   console.log(bot && bot.entity ? `And your bots name is -> ${config.username}` : 'Not connected');
  } else if (cmd === 'bagels') {
const people = Object.keys(bot.players || {});
console.log(`Players visible: ${people.length}`);

}

});


  
connect();
