import { extraLogos } from './extra-logos.js';

// Only these bundled files can be requested. Subscription titles stay on device.
const services = {
  antigravity: ['antigravity', 'anti gravity'],
  codex: ['codex', 'kodeks'],
  claude: ['claude', 'cloud code', 'cloud ai', 'anthropic'],
  grokbot: ['grokbot', 'grok bot'],
  grok: ['grok', 'supergrok', 'xai'],
  openai: ['openai', 'chatgpt', 'chat gpt'],
  gemini: ['gemini'],
  perplexity: ['perplexity'],
  copilot: ['copilot'],
  cursor: ['cursor'],
  deepseek: ['deepseek'],
  openclaw: ['openclaw', 'clawdbot'],
  duolingo: ['duolingo', 'duo lingo'],
  netflix: ['netflix'],
  spotify: ['spotify'],
  notion: ['notion'],
  'one.google': ['google one', 'google 1'],
  figma: ['figma'],
  dropbox: ['dropbox'],
  youtube: ['youtube', 'yt premium'],
  icloud: ['icloud', 'i cloud'],
  disneyplus: ['disney', 'disneyplus'],
  primevideo: ['prime video', 'amazon prime', 'primevideo'],
  'music.apple': ['apple music'],
  apple: ['apple'],
  github: ['github'],
  canva: ['canva'],
  max: ['hbo', 'blutv'],
  exxen: ['exxen'],
  adobe: ['adobe', 'creative cloud'],
  twitch: ['twitch'],
};

export const serviceIcons = Object.keys(services).map(key => 'icons/services/' + key + '.png');

export function serviceKey(title) {
  const words = ' ' + title.toLowerCase().replaceAll('ı', 'i').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
  const tokens = words.trim().split(' ');
  for (let i = 0; i < tokens.length; i++) {
    let key = '';
    for (const part of tokens.slice(i, i + 4)) {
      key += part;
      if (Object.hasOwn(extraLogos, key)) return key;
    }
  }
  if (words.includes(' chess com ')) return 'chessdotcom';
  if (words.includes(' booking com ')) return 'bookingdotcom';
  for (const [key, aliases] of Object.entries(services)) {
    if (aliases.some(alias => words.includes(' ' + alias + ' '))) return key;
  }
  if (words.includes(' max ')) return 'max';
  if (words.trim() === 'cloud') return 'claude';
}
