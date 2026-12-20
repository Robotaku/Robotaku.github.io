import type { BotLevel, BotSpeed, PlayerConfig, Settings } from './types';

export const STORAGE_KEY = 'shogi-multi:settings:v1';

/** 席の色(Okabe-Ito系。色だけに頼らず頭文字も表示する)。席番号 0=下 1=左 2=上 3=右 */
export const SEAT_COLORS = [
  { label: 'あお', hex: '#0072B2', text: '#ffffff' },
  { label: 'あか', hex: '#D55E00', text: '#ffffff' },
  { label: 'みどり', hex: '#009E73', text: '#ffffff' },
  { label: 'きいろ', hex: '#E69F00', text: '#1a1a1a' },
] as const;
export const SEAT_NAMES = ['下', '左', '上', '右'] as const;

export function autoName(players: PlayerConfig[], index: number): string {
  const kind = players[index].kind;
  const n = players.slice(0, index + 1).filter((p) => p.kind === kind).length;
  return kind === 'bot' ? `Bot${n}` : `プレイヤー${n}`;
}
export const displayName = (players: PlayerConfig[], index: number) =>
  players[index].name.trim() || autoName(players, index);

export function defaultSettings(): Settings {
  return {
    count: 3,
    players: [
      { name: '', kind: 'human' },
      { name: '', kind: 'bot' },
      { name: '', kind: 'bot' },
      { name: '', kind: 'bot' },
    ],
    shuffle: true,
    botLevel: 'normal',
    botSpeed: 'normal',
  };
}

const LEVELS: BotLevel[] = ['easy', 'normal'];
const SPEEDS: BotSpeed[] = ['normal', 'fast', 'instant'];

/** 保存データなど信頼できない入力から、必ず有効な設定を作る */
export function sanitizeSettings(input: unknown): Settings {
  const d = defaultSettings();
  if (!input || typeof input !== 'object') return d;
  const o = input as Record<string, unknown>;
  const players = d.players.map((def, i) => {
    const p = Array.isArray(o.players) ? (o.players[i] as Record<string, unknown> | undefined) : undefined;
    return {
      name: typeof p?.name === 'string' ? p.name.slice(0, 12) : def.name,
      kind: p?.kind === 'human' || p?.kind === 'bot' ? p.kind : def.kind,
    } as PlayerConfig;
  });
  const count = o.count === 4 ? 4 : 3;
  if (!players.slice(0, count).some((p) => p.kind === 'human')) players[0].kind = 'human';
  return {
    count,
    players,
    shuffle: typeof o.shuffle === 'boolean' ? o.shuffle : d.shuffle,
    botLevel: LEVELS.includes(o.botLevel as BotLevel) ? (o.botLevel as BotLevel) : d.botLevel,
    botSpeed: SPEEDS.includes(o.botSpeed as BotSpeed) ? (o.botSpeed as BotSpeed) : d.botSpeed,
  };
}

export function loadSettings(storage: Storage | null): Settings {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    return raw ? sanitizeSettings(JSON.parse(raw)) : defaultSettings();
  } catch {
    return defaultSettings();
  }
}
export function saveSettings(storage: Storage | null, s: Settings): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // 保存できなくても遊べる
  }
}
