// The settings the game is built with (Vite's `import.meta.env`, on top of `vite/client`'s own).

interface ImportMetaEnv {
  /**
   * The game server's address, such as `https://random-racing-server.<subdomain>.workers.dev` (M8.8), with no
   * trailing slash. Set for a build by the environment variable of the same name: from the repository variable
   * `ROOM_SERVER` on GitHub Pages (`.github/workflows/pages.yml`), the preview's own address in `npm run preview`, and
   * the local server in `npm run hosted`. Undefined, or empty, when the build was given none.
   */
  readonly VITE_ROOM_SERVER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
