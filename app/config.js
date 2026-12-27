// Change these if you move the packs to another place.
export const CONFIG = {
  // Lists of approved packs. Later entries fill in for earlier ones that can't be reached.
  packIndexes: ['https://natureglass.github.io/remasters-packs/index.json', new URL('../demo/packs/index.json', import.meta.url).href],
  codeUrl: 'https://github.com/natureglass/remasters',
  packsUrl: 'https://github.com/natureglass/remasters-packs',
};
