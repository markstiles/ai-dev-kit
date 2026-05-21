import { parseArgs, runGlobalElementsAlignment } from './global-elements-core.mjs';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { outFile } = await runGlobalElementsAlignment({
    locale: args.locale,
    html: args.html,
    pageNodeId: args['page-node-id'],
    reportFileName: args['report-file'],
    siteRoot: args['site-root'],
  });

  console.log(`Global alignment report written to ${outFile}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});