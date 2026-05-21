import { getAvailableDiscoveryLocales, runGlobalElementsAlignment, parseArgs } from './global-elements-core.mjs';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const locales = getAvailableDiscoveryLocales({ siteRoot: args['site-root'] });

  if (locales.length === 0) {
    throw new Error('No exported about-us.html samples found under locales/*/html');
  }

  for (const locale of locales) {
    const { outFile } = await runGlobalElementsAlignment({
      locale,
      siteRoot: args['site-root'],
    });
    console.log(`Global alignment report written to ${outFile}`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});