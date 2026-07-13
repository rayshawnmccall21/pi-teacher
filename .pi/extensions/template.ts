/**
 * Local Pi extension dev shim for pi-teacher.
 *
 * Pi auto-discovers `.pi/extensions/*.ts` for local development, giving zero-flag
 * `pi` startup and `/reload` hot-reload. It re-exports the production entry so
 * there is no double-registration: when the package is installed, Pi reads
 * `package.json#pi.extensions` instead of this shim.
 *
 * Note the `.js` specifier — required under NodeNext/bundler ESM resolution.
 *
 * @packageDocumentation
 */
export { default } from "../../extension.js";
