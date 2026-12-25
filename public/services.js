// Only these bundled files can be requested. Subscription titles stay on device.
const services = {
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
  max: ['hbo', 'max', 'blutv'],
  exxen: ['exxen'],
  adobe: ['adobe', 'creative cloud'],
  twitch: ['twitch'],
};

export const serviceIcons = Object.keys(services).map(key => 'icons/services/' + key + '.png');

export function serviceKey(title) {
  const words = ' ' + title.toLowerCase().replaceAll('ı', 'i').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
  for (const [key, aliases] of Object.entries(services)) {
    if (aliases.some(alias => words.includes(' ' + alias + ' '))) return key;
  }
  if (words.trim() === 'cloud') return 'claude';
}
