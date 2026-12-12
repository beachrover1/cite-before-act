import lumenstack from './lumenstack.mjs';
import quietharbor from './quietharbor.mjs';
import brightpath from './brightpath.mjs';

export const FIXTURES = { lumenstack, quietharbor, brightpath };
export const demoList = () => Object.values(FIXTURES).map((f) => ({ slug: f.slug, name: f.input.name, domain: f.input.domain, tagline: f.tagline, expects: f.expects, profile: f.input.profile }));
