# vendor

`kyros-tax/` holds the compiled tax package the app uses: the tax estimates, prepayments,
deadlines, expenses and the assistant, with the rule packs and holidays as data. It is
built from a separate private repository and is not committed here.

- **CI:** the app workflows copy it here (`.github/actions/kyros-tax`) from the repository named
  by the variable `KYROS_TAX_REPOSITORY`, with a read-only deploy key (secret
  `KYROS_TAX_DEPLOY_KEY`). Without them they skip the app build.
- **Locally:** with that repository checked out next to this one, run
  `npm run bundle:app` in its `tax/` folder and copy `tax/dist-app` to `app/vendor/kyros-tax`.

`vite.config.ts` stops with a clear message when the folder is missing.
