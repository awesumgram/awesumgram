# Changesets

This folder is managed by [changesets](https://github.com/changesets/changesets).

To record a change for the next release, run:

```bash
bun changeset
```

…and follow the prompts. Commit the generated `.changeset/*.md` file with your
PR. On merge to `main`, the release workflow opens a "Version Packages" PR;
merging that publishes the bumped packages to npm.
