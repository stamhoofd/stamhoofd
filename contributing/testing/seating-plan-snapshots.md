# Screenshots of seating plans

Halls that associations built have to look the same after every change of our code. `seatingPlanSnapshots.test.ts` in `frontend/app/dashboard/src/views/dashboard/webshop/edit/seating` imports every exported plan of the `fixtures` folder, draws it like customers see it and compares it with the approved images in the `snapshots` folder. A difference makes the test fail, also in CI.

## When the test fails

The error names three images: the approved one, the new one and the difference in red. In CI they are in the `different-screenshots` artifact. Run the test locally with:

```bash
pnpm stam test components seatingPlanSnapshots
```

- You did not want to change the hall: fix the code.
- You did: approve the new images, look at every one of them and commit them together with the change. The pull request shows the old and new image next to each other.

```bash
pnpm stam test components seatingPlanSnapshots --update
```

The letters in the images are thicker than in the app: macOS and Linux draw the edge of a letter differently, so the test covers it with an outline.

## Add a plan

1. Export the plan in the dashboard and place the `.plan` file in `fixtures`. This repository is public: only use invented halls, never the plan of an association.
2. Run the test with `--update` and check the new images.

If the plan uses a field that is not released yet (`...NextVersion`), the `version` in its `plan.json` is the number of the next release. When there is a release before your change is merged, that number is taken and the test no longer reads the new field: raise the `version` to `ReleasedVersion + 1` again before you merge.

Keep existing files that are merged as they are. They also prove that a plan that was exported with an older version can still be imported. Do not export them again with a newer version, but add another file.
