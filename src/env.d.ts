// The staged site's settings, which astro.config.mjs provides to the components (src/data/site.json).
declare module 'virtual:umccr/site' {
  const site: import('../scripts/lib/site.ts').StagedSite;
  export default site;
}
