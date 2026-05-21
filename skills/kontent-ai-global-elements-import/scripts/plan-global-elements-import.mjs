import { generateGlobalElementsImportPlan, parseArgs } from './global-elements-core.mjs';

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { outFile } = await generateGlobalElementsImportPlan({
    locale: args.locale,
    html: args.html,
    pageNodeId: args['page-node-id'],
    planFileName: args['plan-file'],
    siteRoot: args['site-root'],
  });

  console.log(`Global import plan written to ${outFile}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});